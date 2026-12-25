import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { z } from 'zod';
import {
  APP_CONFIG,
  getRazorpayMode,
  isDirectUpiConfigured,
  isEnvAdminConfigured,
  isRazorpayConfigured,
  isRazorpayWebhookConfigured,
} from './server/config.ts';
import { connectMongo, getMongoStatus } from './server/db/connect.ts';
import { COLLECTION_NAMES } from './server/models/index.ts';
import { POPULAR_CUISINES } from './server/db/seedData.ts';
import { Store } from './server/db/store.ts';
import {
  attachOptionalAuth,
  type AuthedRequest,
  requireAuth,
  requireRole,
} from './server/middleware/auth.ts';
import {
  calculateBill,
  calculateHaversineKm,
  hashOtp,
  hashPassword,
  signToken,
  verifyPassword,
} from './server/utils/auth.ts';
import { emitOrderUpdate, subscribeOrderEvents } from './server/utils/events.ts';
import { isCloudinaryConfigured, uploadImageToCloudinary } from './server/utils/cloudinary.ts';
import { isFcmConfigured, sendFcmPush } from './server/utils/fcm.ts';
import { isFast2SmsConfigured, sendFast2SmsOtp } from './server/utils/sms.ts';
import { isSmtpConfigured, sendVerificationOtpEmail, sendWelcomeEmail } from './server/utils/email.ts';
import { AdminStore } from './server/db/adminStore.ts';
import { ADMIN_PERMISSIONS, ADMIN_SUB_ROLES, OpsStore, hasAdminPermission } from './server/db/opsStore.ts';
import { RestaurantPortalStore, isWithinOperatingHours } from './server/db/restaurantPortalStore.ts';
import { DeliveryPortalStore, haversineKm } from './server/db/deliveryPortalStore.ts';
import {
  DEMO_ACCOUNT_CATALOG,
  areDemoAccountsEnabled,
  ensureDemoPreviewUsersAsync,
} from './server/db/demoPreviewUsers.ts';
import {
  createRateLimiter,
  isValidImageDataUri,
  sanitizeInputMiddleware,
  signStreamTicket,
  verifyStreamTicket,
} from './server/utils/security.ts';

async function notifyOrderChange(
  order: { id: string; userId: string; orderNumber: string; status: string } | null,
  title: string,
  body: string
) {
  if (!order) return;
  emitOrderUpdate(order.id, order);
  try {
    await Store.addNotification({ userId: order.userId, title, body, type: 'ORDER' });
  } catch {
    // non-fatal
  }
  try {
    if (isFcmConfigured()) {
      const tokens = await Store.getUserFcmTokens(order.userId);
      if (tokens.length > 0) {
        await sendFcmPush(tokens, {
          title,
          body,
          data: { orderId: order.id, orderNumber: order.orderNumber, status: order.status },
        });
      }
    }
  } catch {
    // non-fatal push failure
  }
}

async function notifyUsersByRole(
  roles: ('RESTAURANT_OWNER' | 'DELIVERY_PARTNER' | 'SUPER_ADMIN')[],
  title: string,
  body: string,
  type: 'ORDER' | 'PAYMENT' | 'SYSTEM' = 'ORDER',
  data?: Record<string, string>
) {
  try {
    const userIds = await Store.listUserIdsByRole(roles);
    await Promise.all(
      userIds.map(async (uid) => {
        try {
          await Store.addNotification({ userId: uid, title, body, type });
          if (isFcmConfigured()) {
            const tokens = await Store.getUserFcmTokens(uid);
            if (tokens.length > 0) {
              await sendFcmPush(tokens, { title, body, data });
            }
          }
        } catch {
          // non-fatal per-recipient error
        }
      })
    );
  } catch {
    // non-fatal broadcast error
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// =========================================================================
// AUTOMATED UPI PAYMENT SESSIONS & RAZORPAY WEBHOOK
// =========================================================================
interface RazorpayCheckoutSnapshot {
  ownerKey: string;
  userName: string;
  userPhone?: string;
  userRole: string;
  fulfillmentType: 'DELIVERY' | 'TAKEAWAY';
  contactlessDelivery: boolean;
  scheduledFor?: string;
  useLoyaltyPoints: boolean;
  loyaltyDiscount: number;
  address?: {
    label: string;
    recipientName: string;
    phone: string;
    fullAddress: string;
    landmark: string;
    deliveryInstructions: string;
    lat: number;
    lng: number;
  };
  restaurant: {
    id: string;
    name: string;
    slug: string;
    avgPrepTimeMins: number;
    address: { line1: string; city: string };
    location: { type: 'Point'; coordinates: [number, number] };
  };
  items: {
    foodItemId: string;
    name: string;
    isVeg: boolean;
    unitPrice: number;
    quantity: number;
    selectedCustomizations: { groupName: string; label: string; priceDelta: number }[];
    specialInstructions: string;
  }[];
  couponCode?: string | null;
  pricing: {
    subtotal: number;
    packagingFee: number;
    deliveryFee: number;
    platformFee: number;
    rainFee?: number;
    otherCharges?: number;
    otherChargesLabel?: string;
    taxAmount: number;
    discountAmount: number;
    grandTotal: number;
  };
}

interface UpiPaymentSession {
  paymentRef: string;
  userId: string;
  amount: number;
  amountPaise: number;
  currency: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
  gatewayMode: 'razorpay' | 'direct_upi' | 'admin_free';
  paymentMode?: 'test' | 'live';
  razorpayQrId?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  payerUpiId?: string;
  collectRequestedAt?: string;
  qrImageUrl?: string;
  upiUri: string;
  gatewayPaymentId?: string;
  verifiedAt?: string;
  verifiedVia?: 'SIGNATURE' | 'WEBHOOK' | 'POLL' | 'ADMIN';
  failureReason?: string;
  expiresAt: number;
  consumedOrderId?: string;
  confirmPromise?: Promise<any>;
  couponCode?: string | null;
  checkoutSnapshot?: RazorpayCheckoutSnapshot;
}

const upiSessions = new Map<string, UpiPaymentSession>();

function pruneExpiredUpiSessions() {
  const now = Date.now();
  for (const [ref, sess] of upiSessions.entries()) {
    if (now - sess.expiresAt > 60 * 60_000) {
      upiSessions.delete(ref);
    }
  }
}

function buildServerUpiUri(params: {
  merchantId: string;
  merchantName: string;
  amount: number;
  note: string;
}): string {
  const qs = new URLSearchParams({
    pa: params.merchantId,
    pn: params.merchantName,
    am: params.amount.toFixed(2),
    cu: 'INR',
    tr: params.note,
    tn: params.note,
  });
  return `upi://pay?${qs.toString()}`;
}

function razorpayAuthHeader(): string {
  return `Basic ${Buffer.from(`${APP_CONFIG.razorpay.keyId}:${APP_CONFIG.razorpay.keySecret}`).toString('base64')}`;
}

async function createRazorpayDynamicQr(params: {
  paymentRef: string;
  amountRupees: number;
  description: string;
  expiresAtUnix: number;
}): Promise<{ qrId: string; imageUrl: string }> {
  const res = await fetch('https://api.razorpay.com/v1/payments/qr_codes', {
    method: 'POST',
    headers: {
      Authorization: razorpayAuthHeader(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: 'upi_qr',
      name: APP_CONFIG.upi.merchantName || 'Khao Ji',
      usage: 'single_use',
      fixed_amount: true,
      payment_amount: Math.round(params.amountRupees * 100),
      description: params.description.slice(0, 100),
      close_by: params.expiresAtUnix,
      notes: { paymentRef: params.paymentRef },
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id || !data?.image_url) {
    throw new Error(data?.error?.description || 'Failed to generate Razorpay dynamic UPI QR.');
  }
  return { qrId: String(data.id), imageUrl: String(data.image_url) };
}

async function checkRazorpayQrPayment(
  qrId: string,
  expectedAmountRupees: number
): Promise<{ paid: boolean; paymentId?: string }> {
  const res = await fetch(`https://api.razorpay.com/v1/payments/qr_codes/${encodeURIComponent(qrId)}/payments`, {
    headers: { Authorization: razorpayAuthHeader() },
  });
  if (!res.ok) return { paid: false };
  const data: any = await res.json().catch(() => ({}));
  const items: any[] = Array.isArray(data?.items) ? data.items : [];
  const expectedPaise = Math.round(expectedAmountRupees * 100);
  const match = items.find(
    (p) =>
      (p.status === 'captured' || p.status === 'authorized') &&
      Number(p.amount) >= expectedPaise
  );
  if (!match) return { paid: false };
  const refId =
    match.acquirer_data?.rrn ||
    match.acquirer_data?.upi_transaction_id ||
    match.id;
  return { paid: true, paymentId: String(refId) };
}

function verifyRazorpayCheckoutSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string
): boolean {
  const secret = APP_CONFIG.razorpay.keySecret;
  if (!secret || !razorpayOrderId || !razorpayPaymentId || !signature) return false;
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const receivedBuf = Buffer.from(signature.trim(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

async function createRazorpayOrder(params: {
  paymentRef: string;
  amountPaise: number;
  currency?: string;
  notes?: Record<string, string>;
}): Promise<{ orderId: string; amount: number; currency: string; status: string }> {
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: razorpayAuthHeader(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: params.currency || 'INR',
      receipt: params.paymentRef.slice(0, 40),
      payment_capture: 1,
      notes: {
        paymentRef: params.paymentRef,
        ...(params.notes || {}),
      },
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    throw new Error(data?.error?.description || 'Failed to create Razorpay order.');
  }
  return {
    orderId: String(data.id),
    amount: Number(data.amount),
    currency: String(data.currency || 'INR'),
    status: String(data.status || 'created'),
  };
}

async function fetchRazorpayPaymentDetails(paymentId: string): Promise<{
  ok: boolean;
  status?: string;
  orderId?: string;
  amount?: number;
  currency?: string;
  method?: string;
  vpa?: string;
  email?: string;
  contact?: string;
  rrn?: string;
  errorDescription?: string;
}> {
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: razorpayAuthHeader() },
  });
  if (!res.ok) return { ok: false };
  const p: any = await res.json().catch(() => ({}));
  if (!p?.id) return { ok: false };
  return {
    ok: true,
    status: String(p.status || ''),
    orderId: p.order_id ? String(p.order_id) : undefined,
    amount: Number(p.amount || 0),
    currency: String(p.currency || 'INR'),
    method: p.method ? String(p.method) : undefined,
    vpa: p.vpa ? String(p.vpa) : undefined,
    email: p.email ? String(p.email) : undefined,
    contact: p.contact ? String(p.contact) : undefined,
    rrn:
      p.acquirer_data?.rrn ||
      p.acquirer_data?.upi_transaction_id ||
      String(p.id),
    errorDescription: p.error_description ? String(p.error_description) : undefined,
  };
}

async function checkRazorpayPaymentById(
  paymentId: string,
  expectedAmountRupees: number
): Promise<{ paid: boolean; failed?: boolean; paymentId?: string }> {
  const details = await fetchRazorpayPaymentDetails(paymentId);
  if (!details.ok) return { paid: false };
  const expectedPaise = Math.round(expectedAmountRupees * 100);
  if (
    (details.status === 'captured' || details.status === 'authorized') &&
    Number(details.amount || 0) >= expectedPaise
  ) {
    return { paid: true, paymentId: details.rrn || paymentId };
  }
  if (details.status === 'failed') return { paid: false, failed: true };
  return { paid: false };
}

async function confirmOrderFromVerifiedSession(
  sess: UpiPaymentSession,
  opts: {
    verifiedVia: 'SIGNATURE' | 'WEBHOOK' | 'POLL' | 'ADMIN';
    razorpayPaymentId?: string;
    method?: string;
    vpa?: string;
    email?: string;
    contact?: string;
    paymentStatus?: 'CAPTURED' | 'AUTHORIZED';
    webhookEventId?: string;
    rawEventType?: string;
  }
) {
  if (sess.consumedOrderId) {
    const existing = await Store.getOrderById(sess.consumedOrderId);
    if (existing) return existing;
  }
  if (sess.razorpayOrderId) {
    const existingByRzp = await Store.findOrderByRazorpayOrderId(sess.razorpayOrderId);
    if (existingByRzp) {
      sess.consumedOrderId = existingByRzp.id;
      return existingByRzp;
    }
  }
  if (sess.confirmPromise) {
    return sess.confirmPromise;
  }
  const snap = sess.checkoutSnapshot;
  if (!snap) return null;

  sess.confirmPromise = (async () => {
    try {
      const paymentMode = sess.paymentMode || getRazorpayMode() || 'test';
      const orderNumber = /^KJ-\d{6}-\d{3}$/.test(sess.paymentRef)
        ? sess.paymentRef
        : `KJ-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;
      const deliveryOtp =
        snap.fulfillmentType === 'DELIVERY' ? String(crypto.randomInt(1000, 9999)) : undefined;
      const rzpPayId = opts.razorpayPaymentId || sess.razorpayPaymentId;
      const effectiveRef = rzpPayId || sess.gatewayPaymentId || sess.paymentRef;
      const statusNote = `Razorpay UPI payment verified (${paymentMode.toUpperCase()} mode · ${opts.verifiedVia}, Ref: ${effectiveRef}). Order confirmed!`;

      const order = await Store.createOrder({
        orderNumber,
        userId: sess.userId,
        restaurantId: snap.restaurant.id,
        restaurantSnapshot: {
          name: snap.restaurant.name,
          slug: snap.restaurant.slug,
          address: `${snap.restaurant.address.line1}, ${snap.restaurant.address.city}`,
          phone: 'Kitchen contact',
          location: snap.restaurant.location,
        },
        fulfillmentType: snap.fulfillmentType,
        status: 'PLACED',
        statusHistory: [
          {
            status: 'PLACED',
            note: statusNote,
            at: new Date().toISOString(),
          },
        ],
        items: snap.items.map((it) => ({
          foodItemId: it.foodItemId,
          name: it.name,
          isVeg: it.isVeg,
          unitPrice: it.unitPrice,
          quantity: it.quantity,
          lineTotal: it.unitPrice * it.quantity,
          customizations: it.selectedCustomizations,
          specialInstructions: it.specialInstructions,
        })),
        addressSnapshot:
          snap.fulfillmentType === 'DELIVERY' && snap.address
            ? {
                label: snap.address.label,
                recipientName: snap.address.recipientName,
                phone: snap.address.phone,
                fullAddress: snap.address.fullAddress,
                landmark: snap.address.landmark,
                deliveryInstructions: snap.address.deliveryInstructions,
                location: { type: 'Point', coordinates: [snap.address.lng, snap.address.lat] },
              }
            : {
                label: 'Takeaway',
                recipientName: snap.userName,
                phone: snap.userPhone || '',
                fullAddress: `Pickup at ${snap.restaurant.name}`,
                landmark: snap.restaurant.address.line1,
                deliveryInstructions: '',
                location: snap.restaurant.location,
              },
        contactlessDelivery: snap.contactlessDelivery,
        scheduledFor: snap.scheduledFor,
        couponCode: snap.couponCode || undefined,
        pricing: snap.pricing,
        paymentMethod: 'RAZORPAY_UPI',
        paymentStatus: 'PAID',
        paymentMode,
        razorpayOrderId: sess.razorpayOrderId,
        razorpayPaymentId: rzpPayId,
        utrReference: effectiveRef,
        deliveryOtp,
        deliveryOtpHash: deliveryOtp ? hashOtp(deliveryOtp) : undefined,
        etaMinutes: snap.restaurant.avgPrepTimeMins + (snap.fulfillmentType === 'DELIVERY' ? 12 : 0),
      });

      sess.consumedOrderId = order.id;

      await Store.upsertPaymentTransaction({
        orderId: order.id,
        orderNumber: order.orderNumber,
        paymentRef: sess.paymentRef,
        userId: sess.userId,
        provider: 'RAZORPAY',
        mode: paymentMode,
        providerOrderId: sess.razorpayOrderId,
        providerPaymentId: rzpPayId,
        amountPaise: sess.amountPaise,
        currency: sess.currency || 'INR',
        status: opts.paymentStatus || 'CAPTURED',
        method: opts.method || 'upi',
        vpa: opts.vpa,
        email: opts.email,
        contact: opts.contact,
        verifiedVia: opts.verifiedVia,
        signatureVerified: opts.verifiedVia === 'SIGNATURE' || opts.verifiedVia === 'WEBHOOK',
        webhookEventId: opts.webhookEventId,
        rawEventType: opts.rawEventType,
        failureReason: undefined,
      }).catch((err) => {
        console.error('[Payment] Failed to persist verified transaction:', err?.message || err);
      });

      if (snap.couponCode) {
        await Store.incrementCouponUsage(snap.couponCode).catch(() => {});
      }
      if (snap.loyaltyDiscount > 0) {
        await AdminStore.adjustLoyaltyPoints(
          sess.userId,
          -snap.loyaltyDiscount,
          'REDEEM',
          `Redeemed on order ${order.orderNumber}`,
          order.id
        ).catch(() => {});
      }

      const userCart = await Store.getCart(snap.ownerKey);
      userCart.items = [];
      userCart.restaurantId = null;
      userCart.couponCode = null;
      await Store.saveCart(userCart).catch(() => {});

      await Store.addNotification({
        userId: sess.userId,
        title: `Order ${order.orderNumber} confirmed`,
        body: `Razorpay UPI payment of ₹${order.pricing.grandTotal} verified (${paymentMode.toUpperCase()} mode).`,
        type: 'ORDER',
      }).catch(() => {});

      await notifyUsersByRole(
        ['SUPER_ADMIN', 'RESTAURANT_OWNER'],
        `New Paid UPI Order ${order.orderNumber}`,
        `${order.restaurantSnapshot.name} · ₹${order.pricing.grandTotal} · Razorpay ${paymentMode.toUpperCase()} · Ref ${effectiveRef}`,
        'PAYMENT',
        { orderId: order.id, orderNumber: order.orderNumber }
      );

      emitOrderUpdate(order.id, order);
      return order;
    } finally {
      sess.confirmPromise = undefined;
    }
  })();

  return sess.confirmPromise;
}

async function createRazorpayUpiCollect(params: {
  paymentRef: string;
  amountRupees: number;
  upiId: string;
  email: string;
  contact: string;
}): Promise<{ orderId: string; paymentId: string }> {
  const amountPaise = Math.round(params.amountRupees * 100);
  const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: razorpayAuthHeader(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt: params.paymentRef.slice(0, 40),
      notes: { paymentRef: params.paymentRef, payerUpiId: params.upiId },
    }),
  });
  const orderData: any = await orderRes.json().catch(() => ({}));
  if (!orderRes.ok || !orderData?.id) {
    throw new Error(orderData?.error?.description || 'Unable to create Razorpay order for UPI collect.');
  }

  const payRes = await fetch('https://api.razorpay.com/v1/payments/create/upi', {
    method: 'POST',
    headers: {
      Authorization: razorpayAuthHeader(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      email: params.email,
      contact: params.contact,
      order_id: String(orderData.id),
      method: 'upi',
      upi: { flow: 'collect', vpa: params.upiId },
      notes: { paymentRef: params.paymentRef, payerUpiId: params.upiId },
    }),
  });
  const payData: any = await payRes.json().catch(() => ({}));
  const razorpayPaymentId = payData?.razorpay_payment_id || payData?.id;
  if (!payRes.ok || !razorpayPaymentId) {
    throw new Error(
      payData?.error?.description || 'Direct UPI collect request is not enabled on this Razorpay account.'
    );
  }
  return { orderId: String(orderData.id), paymentId: String(razorpayPaymentId) };
}

// Raw-body Razorpay webhook for instant HMAC-SHA256 verified auto-confirmation & transaction logging
app.post(
  '/api/payments/webhook/razorpay',
  express.raw({ type: 'application/json', limit: '256kb' }),
  async (req, res) => {
    const secret = APP_CONFIG.razorpay.webhookSecret;
    if (!secret) {
      res.status(503).json({ error: 'Razorpay webhook secret is not configured.' });
      return;
    }
    const sig = String(req.headers['x-razorpay-signature'] || '');
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    let event: any = null;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Malformed webhook payload.' });
      return;
    }

    const webhookEventId = String(req.headers['x-razorpay-event-id'] || '').trim() || undefined;
    if (webhookEventId) {
      const seen = await Store.findPaymentByWebhookEventId(webhookEventId);
      if (seen) {
        res.json({ received: true, duplicate: true });
        return;
      }
    }

    const eventName = String(event?.event || '');
    const qrId = event?.payload?.qr_code?.entity?.id || event?.payload?.payment?.entity?.qr_code_id;
    const paymentEntity = event?.payload?.payment?.entity;
    const orderEntity = event?.payload?.order?.entity;
    const rzpOrderId = paymentEntity?.order_id || orderEntity?.id;
    const rzpPaymentId = paymentEntity?.id ? String(paymentEntity.id) : undefined;
    const paymentRefFromNotes =
      paymentEntity?.notes?.paymentRef ||
      orderEntity?.notes?.paymentRef ||
      event?.payload?.qr_code?.entity?.notes?.paymentRef;
    const mode: 'test' | 'live' = getRazorpayMode() || 'test';

    let matchedSession: UpiPaymentSession | undefined;
    for (const sess of upiSessions.values()) {
      const matchesRef = paymentRefFromNotes && sess.paymentRef === String(paymentRefFromNotes);
      const matchesQr = qrId && sess.razorpayQrId === String(qrId);
      const matchesOrder = rzpOrderId && sess.razorpayOrderId === String(rzpOrderId);
      const matchesPayment = rzpPaymentId && sess.razorpayPaymentId === String(rzpPaymentId);
      if (matchesRef || matchesQr || matchesOrder || matchesPayment) {
        matchedSession = sess;
        break;
      }
    }

    try {
      if (
        eventName === 'qr_code.credited' ||
        eventName === 'payment.captured' ||
        eventName === 'payment.authorized' ||
        eventName === 'order.paid'
      ) {
        const displayRef = String(
          paymentEntity?.acquirer_data?.rrn ||
            paymentEntity?.acquirer_data?.upi_transaction_id ||
            rzpPaymentId ||
            `RZP-${Date.now()}`
        );
        const paidPaise = Number(paymentEntity?.amount || orderEntity?.amount_paid || 0);
        const txStatus: 'CAPTURED' | 'AUTHORIZED' =
          eventName === 'payment.authorized' ? 'AUTHORIZED' : 'CAPTURED';

        if (matchedSession) {
          const expectedPaise = matchedSession.amountPaise || Math.round(matchedSession.amount * 100);
          if (paidPaise > 0 && paidPaise < expectedPaise) {
            console.warn(
              `[Razorpay Webhook] Amount mismatch for ${matchedSession.paymentRef}: paid ${paidPaise} < expected ${expectedPaise}`
            );
            res.json({ received: true, ignored: 'amount_mismatch' });
            return;
          }

          matchedSession.status = 'PAID';
          matchedSession.razorpayPaymentId = rzpPaymentId || matchedSession.razorpayPaymentId;
          matchedSession.gatewayPaymentId = displayRef;
          matchedSession.verifiedAt = new Date().toISOString();
          matchedSession.verifiedVia = 'WEBHOOK';

          if (matchedSession.checkoutSnapshot && txStatus === 'CAPTURED') {
            await confirmOrderFromVerifiedSession(matchedSession, {
              verifiedVia: 'WEBHOOK',
              razorpayPaymentId: rzpPaymentId,
              method: paymentEntity?.method || 'upi',
              vpa: paymentEntity?.vpa || undefined,
              email: paymentEntity?.email || undefined,
              contact: paymentEntity?.contact || undefined,
              paymentStatus: txStatus,
              webhookEventId,
              rawEventType: eventName,
            });
          } else {
            await Store.upsertPaymentTransaction({
              paymentRef: matchedSession.paymentRef,
              orderId: matchedSession.consumedOrderId,
              userId: matchedSession.userId,
              provider: 'RAZORPAY',
              mode,
              providerOrderId: matchedSession.razorpayOrderId || (rzpOrderId ? String(rzpOrderId) : undefined),
              providerPaymentId: rzpPaymentId,
              amountPaise: paidPaise || expectedPaise,
              currency: String(paymentEntity?.currency || matchedSession.currency || 'INR'),
              status: txStatus,
              method: paymentEntity?.method || 'upi',
              vpa: paymentEntity?.vpa || undefined,
              email: paymentEntity?.email || undefined,
              contact: paymentEntity?.contact || undefined,
              verifiedVia: 'WEBHOOK',
              signatureVerified: true,
              webhookEventId,
              rawEventType: eventName,
            });
          }
        } else if (rzpOrderId) {
          // Handle webhook for an order already stored in DB (e.g. after server restart)
          const existingOrder = await Store.findOrderByRazorpayOrderId(String(rzpOrderId));
          if (existingOrder) {
            await Store.upsertPaymentTransaction({
              orderId: existingOrder.id,
              orderNumber: existingOrder.orderNumber,
              userId: existingOrder.userId,
              provider: 'RAZORPAY',
              mode,
              providerOrderId: String(rzpOrderId),
              providerPaymentId: rzpPaymentId,
              amountPaise: paidPaise || Math.round(existingOrder.pricing.grandTotal * 100),
              currency: String(paymentEntity?.currency || 'INR'),
              status: txStatus,
              method: paymentEntity?.method || 'upi',
              vpa: paymentEntity?.vpa || undefined,
              verifiedVia: 'WEBHOOK',
              signatureVerified: true,
              webhookEventId,
              rawEventType: eventName,
            });
            if (existingOrder.paymentStatus !== 'PAID' && txStatus === 'CAPTURED') {
              await Store.updateOrderStatus(
                existingOrder.id,
                existingOrder.status,
                `Razorpay webhook verified payment (${displayRef}).`,
                { paymentStatus: 'PAID', razorpayPaymentId: rzpPaymentId, utrReference: displayRef }
              );
            }
          }
        }
      } else if (eventName === 'payment.failed') {
        const reason = String(paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed');
        if (matchedSession && matchedSession.status === 'PENDING') {
          matchedSession.status = 'FAILED';
          matchedSession.failureReason = reason;
          await Store.upsertPaymentTransaction({
            paymentRef: matchedSession.paymentRef,
            userId: matchedSession.userId,
            provider: 'RAZORPAY',
            mode,
            providerOrderId: matchedSession.razorpayOrderId || (rzpOrderId ? String(rzpOrderId) : undefined),
            providerPaymentId: rzpPaymentId,
            amountPaise: Number(paymentEntity?.amount || matchedSession.amountPaise),
            currency: String(paymentEntity?.currency || 'INR'),
            status: 'FAILED',
            method: paymentEntity?.method || 'upi',
            vpa: paymentEntity?.vpa || undefined,
            verifiedVia: 'WEBHOOK',
            signatureVerified: true,
            webhookEventId,
            rawEventType: eventName,
            failureReason: reason,
          });
        }
      }
    } catch (err: any) {
      console.error('[Razorpay Webhook] Processing error:', err?.message || err);
      res.status(500).json({ error: 'Webhook processing failed.' });
      return;
    }

    res.json({ received: true });
  }
);

// Allow larger JSON body strictly on the authenticated image upload route (max 4 MB image -> ~5.5 MB base64)
app.post(
  '/api/media/upload',
  express.json({ limit: '6mb' }),
  requireAuth,
  async (req: AuthedRequest, res) => {
    if (!isCloudinaryConfigured()) {
      res.status(400).json({ error: 'Cloudinary credentials are not configured on the server.' });
      return;
    }
    const parsed = z
      .object({
        dataUri: z.string().min(20).max(6_000_000),
        folder: z.enum(['katora/restaurants', 'katora/dishes', 'katora/profiles']).default('katora/dishes'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid image upload payload.' });
      return;
    }
    const { dataUri, folder } = parsed.data;
    const imgCheck = isValidImageDataUri(dataUri);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error || 'Invalid image file.' });
      return;
    }
    if (
      folder !== 'katora/profiles' &&
      !['RESTAURANT_OWNER', 'SUPER_ADMIN'].includes(req.user!.role)
    ) {
      res.status(403).json({ error: 'Only restaurant owners or admins can upload menu/store photos.' });
      return;
    }
    try {
      const uploaded = await uploadImageToCloudinary(dataUri, folder);
      res.status(201).json(uploaded);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to upload image to Cloudinary.',
      });
    }
  }
);

app.use(express.json({ limit: '1mb' }));
app.use(sanitizeInputMiddleware);

// Baseline security headers (no X-Frame-Options so AI Studio preview iframe works smoothly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// Rate limiting (sliding window per IP)
app.use('/api', createRateLimiter({ name: 'api-global', windowMs: 60_000, max: 300 }));
app.use('/api/auth/login', createRateLimiter({ name: 'auth-login', windowMs: 60_000, max: 20 }));
app.use('/api/auth/register', createRateLimiter({ name: 'auth-register', windowMs: 60_000, max: 15 }));
app.use('/api/auth/otp', createRateLimiter({ name: 'auth-otp', windowMs: 60_000, max: 15 }));
app.use('/api/auth/forgot-password', createRateLimiter({ name: 'auth-forgot', windowMs: 60_000, max: 10 }));
app.use('/api/orders/checkout', createRateLimiter({ name: 'checkout', windowMs: 60_000, max: 20 }));
app.use('/api/payments/razorpay/order', createRateLimiter({ name: 'rzp-order', windowMs: 60_000, max: 20 }));
app.use('/api/payments/razorpay/verify', createRateLimiter({ name: 'rzp-verify', windowMs: 60_000, max: 30 }));

const getCartOwnerKey = (req: AuthedRequest): string => {
  if (req.user?.userId) return `user:${req.user.userId}`;
  const headerGuest = String(req.headers['x-guest-id'] || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (headerGuest && headerGuest.length >= 6) return `guest:${headerGuest.slice(0, 64)}`;
  return 'guest:default-session';
};

async function buildCartResponse(
  ownerKey: string,
  userLat?: number,
  userLng?: number,
  fulfillmentType: 'DELIVERY' | 'TAKEAWAY' = 'DELIVERY',
  userRole?: string
) {
  const cart = await Store.getCart(ownerKey);
  if (!cart.restaurantId || cart.items.length === 0) {
    return {
      restaurant: null,
      items: [],
      couponCode: null,
      coupon: null,
      bill: {
        subtotal: 0,
        packagingFee: 0,
        deliveryFee: 0,
        platformFee: 0,
        rainFee: 0,
        otherCharges: 0,
        otherChargesLabel: '',
        taxAmount: 0,
        discountAmount: 0,
        grandTotal: 0,
      },
      distanceKm: 0,
      serviceable: true,
      minOrderShortfall: 0,
    };
  }

  const restaurant = await Store.getRestaurantById(cart.restaurantId);
  if (!restaurant || restaurant.isBanned) {
    cart.items = [];
    cart.restaurantId = null;
    await Store.saveCart(cart);
    return buildCartResponse(ownerKey, userLat, userLng, fulfillmentType, userRole);
  }

  const distanceKm = calculateHaversineKm(
    userLat ?? APP_CONFIG.defaultCenter.lat,
    userLng ?? APP_CONFIG.defaultCenter.lng,
    restaurant.location.coordinates[1],
    restaurant.location.coordinates[0]
  );
  const serviceable = distanceKm <= restaurant.deliveryRadiusKm;

  const subtotal = cart.items.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
  const userIdForCoupon = ownerKey.startsWith('user:') ? ownerKey.slice(5) : undefined;
  const [couponCheck, feeConfig] = await Promise.all([
    cart.couponCode
      ? validateCouponForUser(cart.couponCode, subtotal, restaurant.id, userIdForCoupon, userRole)
      : Promise.resolve({ ok: false as const, coupon: null, error: '' }),
    AdminStore.getSettings(),
  ]);

  const validCoupon = couponCheck.ok ? couponCheck.coupon : null;

  const bill = calculateBill({
    subtotal,
    packagingFee: restaurant.packagingFee,
    baseDeliveryFee: restaurant.deliveryFee,
    distanceKm,
    fulfillmentType,
    feeConfig,
    coupon: validCoupon,
  });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      coverImage: restaurant.coverImage,
      deliveryRadiusKm: restaurant.deliveryRadiusKm,
      minOrderAmount: restaurant.minOrderAmount,
      avgPrepTimeMins: restaurant.avgPrepTimeMins,
      isOpen: restaurant.isOpen,
      address: restaurant.address,
      location: restaurant.location,
    },
    items: cart.items,
    couponCode: validCoupon?.code || null,
    coupon: validCoupon,
    bill,
    distanceKm,
    serviceable,
    minOrderShortfall: 0,
  };
}

// =========================================================================
// HEALTH & PLATFORM CONFIG
// =========================================================================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    brand: 'Khao Ji',
    database: getMongoStatus(),
    collectionsDefined: COLLECTION_NAMES.length,
    serviceArea: {
      city: APP_CONFIG.cityName,
      state: APP_CONFIG.stateName,
      country: APP_CONFIG.country,
      currency: APP_CONFIG.currency,
      currencySymbol: APP_CONFIG.currencySymbol,
      timezone: APP_CONFIG.timezone,
      center: APP_CONFIG.defaultCenter,
    },
    integrations: {
      mongodb: getMongoStatus().connected,
      directUpi: isDirectUpiConfigured(),
      razorpay: isRazorpayConfigured(),
      razorpayMode: getRazorpayMode(),
      razorpayWebhookConfigured: isRazorpayWebhookConfigured(),
      autoVerifyPayments: isRazorpayConfigured(),
      cloudinary: APP_CONFIG.cloudinary.configured,
      fcm: APP_CONFIG.fcm.configured,
      smsOtp: APP_CONFIG.sms.configured,
      smtp: isSmtpConfigured(),
      googleMaps: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY),
    },
    upi: isDirectUpiConfigured()
      ? {
          configured: true,
          merchantId: APP_CONFIG.upi.merchantId,
          merchantName: APP_CONFIG.upi.merchantName,
        }
      : {
          configured: false,
          merchantId: '',
          merchantName: APP_CONFIG.upi.merchantName,
        },
    fees: APP_CONFIG.fees,
  });
});

// Reverse-geocode GPS coordinates into a human-readable street/area/city label
app.get('/api/geo/reverse', createRateLimiter({ name: 'geo-reverse', windowMs: 60_000, max: 30 }), async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
    return;
  }

  const fallbackLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat.toFixed(6))}&lon=${encodeURIComponent(lng.toFixed(6))}&addressdetails=1&zoom=18`;
    const upstream = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'KhaoJi-FoodDelivery/1.0',
        Accept: 'application/json',
      },
    });
    clearTimeout(timeout);

    if (!upstream.ok) {
      res.json({
        label: fallbackLabel,
        street: '',
        houseNumber: '',
        landmark: '',
        city: APP_CONFIG.cityName,
        state: APP_CONFIG.stateName,
        pincode: '',
        formattedAddress: fallbackLabel,
      });
      return;
    }

    const data: any = await upstream.json().catch(() => ({}));
    const addr = data?.address || {};
    const houseNumber = String(addr.house_number || '').trim();
    const road = String(addr.road || addr.pedestrian || addr.residential || '').trim();
    const neighbourhood = String(
      addr.neighbourhood || addr.suburb || addr.quarter || addr.hamlet || addr.village || ''
    ).trim();
    const city = String(
      addr.city || addr.town || addr.county || addr.state_district || APP_CONFIG.cityName
    ).trim();
    const state = String(addr.state || APP_CONFIG.stateName).trim();
    const pincode = String(addr.postcode || '').trim();
    const landmark = String(addr.amenity || addr.building || addr.shop || '').trim();

    const streetParts = [road, neighbourhood].filter(Boolean);
    const street = streetParts.join(', ') || neighbourhood || city;
    const labelParts = [road || neighbourhood, city].filter(Boolean);
    const label = labelParts.join(', ') || String(data?.display_name || fallbackLabel).split(',').slice(0, 2).join(',').trim();
    const formattedAddress = String(data?.display_name || [houseNumber, street, city, state, pincode].filter(Boolean).join(', ')).trim();

    res.json({
      label: label || fallbackLabel,
      houseNumber,
      street,
      landmark,
      city,
      state,
      pincode,
      formattedAddress: formattedAddress || fallbackLabel,
    });
  } catch {
    res.json({
      label: fallbackLabel,
      street: '',
      houseNumber: '',
      landmark: '',
      city: APP_CONFIG.cityName,
      state: APP_CONFIG.stateName,
      pincode: '',
      formattedAddress: fallbackLabel,
    });
  }
});

// =========================================================================
// AUTHENTICATION & ACCOUNT
// =========================================================================
async function validateCouponForUser(
  code: string,
  subtotal: number,
  restaurantId?: string,
  userId?: string,
  userRole?: string
): Promise<{ ok: true; coupon: any } | { ok: false; coupon: null; error: string }> {
  const meta = await Store.findCouponMetaByCode(code);
  if (!meta || !meta.coupon.isActive) {
    return { ok: false, coupon: null, error: 'Coupon code is invalid or expired.' };
  }
  if (meta.coupon.adminOnly && userRole !== 'SUPER_ADMIN') {
    return { ok: false, coupon: null, error: 'This coupon is restricted to platform administrators.' };
  }
  const now = Date.now();
  if (new Date(meta.validFrom).getTime() > now) {
    return { ok: false, coupon: null, error: `Coupon ${meta.coupon.code} is not active yet.` };
  }
  if (new Date(meta.coupon.validUntil).getTime() < now) {
    return { ok: false, coupon: null, error: `Coupon ${meta.coupon.code} has expired.` };
  }
  if (!meta.coupon.adminOnly && meta.usedCount >= meta.usageLimit) {
    return { ok: false, coupon: null, error: `Coupon ${meta.coupon.code} has reached its usage limit.` };
  }
  if (subtotal < meta.coupon.minOrderAmount) {
    return {
      ok: false,
      coupon: null,
      error: `Add ₹${Math.max(1, Math.round(meta.coupon.minOrderAmount - subtotal))} more to use ${meta.coupon.code}.`,
    };
  }
  if (meta.coupon.restaurantId && restaurantId && meta.coupon.restaurantId !== restaurantId) {
    return { ok: false, coupon: null, error: 'This coupon is not valid for the selected restaurant.' };
  }
  if (meta.coupon.firstOrderOnly && userId) {
    const activeOrders = await Store.countUserActiveOrders(userId);
    if (activeOrders > 0) {
      return { ok: false, coupon: null, error: `${meta.coupon.code} is valid only on your first order.` };
    }
  }
  return { ok: true, coupon: meta.coupon };
}

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number').optional().or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  termsAccepted: z.literal(true, { message: 'Please accept the Terms & Conditions and Privacy Policy to continue.' }),
  policyVersion: z.string().trim().max(32).optional(),
  referralCode: z.string().trim().max(20).optional().or(z.literal('')),
  partnerApplication: z
    .object({
      type: z.enum(['RESTAURANT', 'DELIVERY']),
      businessName: z.string().trim().max(120).optional(),
      area: z.string().trim().min(2).max(120),
    })
    .optional(),
});

async function attachPartnerInfo(user: any) {
  const { passwordHash: _ph, ...safeUser } = user;
  let effectiveRole = user.role;
  let partnerInfo: {
    type: 'RESTAURANT' | 'DELIVERY';
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    businessName?: string;
  } | null = null;

  if (user.email) {
    const inquiry = await Store.findLatestInquiryByEmail(user.email);
    if (inquiry) {
      partnerInfo = {
        type: inquiry.type,
        status: inquiry.status,
        ...(inquiry.businessName ? { businessName: inquiry.businessName } : {}),
      };
      // Auto-heal role if a partner inquiry was approved while user.role remained CUSTOMER
      if (inquiry.status === 'APPROVED' && effectiveRole === 'CUSTOMER') {
        const expectedRole = inquiry.type === 'DELIVERY' ? 'DELIVERY_PARTNER' : 'RESTAURANT_OWNER';
        const promoted = await AdminStore.promoteUserByEmail(user.email, expectedRole);
        if (promoted) {
          effectiveRole = expectedRole;
          if (expectedRole === 'DELIVERY_PARTNER') {
            await AdminStore.ensureDeliveryPartnerProfile(user.id, { area: inquiry.area }).catch(() => {});
          }
        }
      }
    }
  }

  return { ...safeUser, role: effectiveRole, partnerInfo };
}

app.post('/api/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    return;
  }
  const { name, email, phone, password, referralCode, partnerApplication } = parsed.data;
  const normalizedEmail = email.trim().toLowerCase();
  if (isEnvAdminConfigured() && normalizedEmail === APP_CONFIG.admin.email) {
    res.status(409).json({ error: 'This email is reserved for the platform administrator.' });
    return;
  }
  if (partnerApplication) {
    if (!phone) {
      res.status(400).json({ error: 'A valid 10-digit Indian mobile number is required for partner accounts.' });
      return;
    }
    if (partnerApplication.type === 'RESTAURANT' && (!partnerApplication.businessName || partnerApplication.businessName.trim().length < 2)) {
      res.status(400).json({ error: 'Please enter your restaurant or kitchen name.' });
      return;
    }
  }
  const existing = await Store.findUserByEmail(normalizedEmail);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  if (phone) {
    const existingPhone = await Store.findUserByPhone(phone);
    if (existingPhone) {
      res.status(409).json({ error: 'This mobile number is already registered.' });
      return;
    }
  }

  const now = Date.now();
  // Prune expired pending registrations so stale entries don't linger in memory
  for (const [key, entry] of Object.entries(Store.pendingRegistrationStore)) {
    if (entry.expiresAt + 5 * 60_000 < now) delete Store.pendingRegistrationStore[key];
  }
  const prevPending = Store.pendingRegistrationStore[normalizedEmail];
  if (prevPending && prevPending.lastSentAt > 0 && now - prevPending.lastSentAt < 60_000) {
    const waitSec = Math.ceil((60_000 - (now - prevPending.lastSentAt)) / 1000);
    res.status(429).json({ error: `Please wait ${waitSec}s before requesting another verification code.` });
    return;
  }

  // Stage pending signup WITHOUT creating a database user until the 6-digit email OTP is verified
  const acceptedAt = new Date().toISOString();
  const code = String(crypto.randomInt(100000, 999999));
  Store.pendingRegistrationStore[normalizedEmail] = {
    name,
    email: normalizedEmail,
    phone: phone || undefined,
    passwordHash: hashPassword(password),
    role: 'CUSTOMER',
    ...(partnerApplication ? { partnerApplication } : {}),
    termsAcceptedAt: acceptedAt,
    privacyAcceptedAt: acceptedAt,
    policyVersion: parsed.data.policyVersion || '2026-01',
    referralCode: referralCode || undefined,
    codeHash: hashOtp(code),
    expiresAt: now + 10 * 60_000,
    attempts: 0,
    lastSentAt: now,
  };

  if (isSmtpConfigured()) {
    const mailRes = await sendVerificationOtpEmail(normalizedEmail, name, code);
    if (!mailRes.sent) {
      Store.pendingRegistrationStore[normalizedEmail].lastSentAt = 0;
      console.error('[SMTP] Verification email failed:', mailRes.error);
      res.status(200).json({
        requiresVerification: true,
        email: normalizedEmail,
        sent: false,
        message: `Verification email could not be sent yet (${mailRes.error || 'SMTP error'}). Your account has not been created — fix SMTP settings and click Resend code.`,
      });
      return;
    }
    res.status(200).json({
      requiresVerification: true,
      email: normalizedEmail,
      sent: true,
      message: `We sent a 6-digit verification code to ${normalizedEmail}. Your account will be created once verified.`,
    });
    return;
  }

  console.log(`[Email Verify Preview] ${normalizedEmail} code: ${code}`);
  res.status(200).json({
    requiresVerification: true,
    email: normalizedEmail,
    sent: false,
    message:
      'SMTP email is not configured yet. Add SMTP_HOST, SMTP_USER, and SMTP_PASS in Settings → Secrets to send real verification emails. Your account will be created once verified.',
    devPreviewCode: APP_CONFIG.nodeEnv !== 'production' ? code : undefined,
  });
});

// Verify 6-digit email verification code -> CREATE user (for new signups) & issue session token
app.post('/api/auth/email/verify', async (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email(),
      code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid verification code.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const pending = Store.pendingRegistrationStore[normalizedEmail];

  // Primary flow: new signup staged in pendingRegistrationStore (user does NOT exist in DB yet)
  if (pending) {
    if (pending.expiresAt < Date.now()) {
      res.status(400).json({
        error: 'Verification code expired. Please request a new code.',
      });
      return;
    }
    if (pending.attempts >= 5) {
      delete Store.pendingRegistrationStore[normalizedEmail];
      res.status(429).json({
        error: 'Too many invalid attempts. Please register again to get a new code.',
      });
      return;
    }
    const expected = Buffer.from(pending.codeHash, 'hex');
    const actual = Buffer.from(hashOtp(parsed.data.code), 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      pending.attempts += 1;
      res.status(400).json({ error: 'Incorrect verification code. Please try again.' });
      return;
    }

    // Single-use: remove pending signup immediately after OTP matches
    delete Store.pendingRegistrationStore[normalizedEmail];

    const existingEmail = await Store.findUserByEmail(normalizedEmail);
    if (existingEmail) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }
    if (pending.phone) {
      const existingPhone = await Store.findUserByPhone(pending.phone);
      if (existingPhone) {
        res.status(409).json({ error: 'This mobile number is already registered.' });
        return;
      }
    }

    let createdUser;
    try {
      createdUser = await Store.createUser({
        name: pending.name,
        email: normalizedEmail,
        phone: pending.phone,
        passwordHash: pending.passwordHash,
        role: 'CUSTOMER',
        isVerified: true,
        termsAcceptedAt: pending.termsAcceptedAt,
        privacyAcceptedAt: pending.privacyAcceptedAt,
        policyVersion: pending.policyVersion,
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        res.status(409).json({ error: 'An account with this email or mobile number already exists.' });
        return;
      }
      throw err;
    }

    if (pending.referralCode) {
      await AdminStore.recordReferralSignup(createdUser.id, pending.referralCode).catch(() => {});
    }

    // Atomically create the partner inquiry right after email verification so it can never be lost
    if (pending.partnerApplication && pending.phone) {
      const appInfo = pending.partnerApplication;
      const inq = await Store.addPartnerInquiry({
        type: appInfo.type,
        name: createdUser.name,
        businessName: appInfo.type === 'RESTAURANT' ? appInfo.businessName : undefined,
        phone: pending.phone,
        email: normalizedEmail,
        area: appInfo.area,
      }).catch(() => null);
      if (inq) {
        await notifyUsersByRole(
          ['SUPER_ADMIN'],
          `New ${appInfo.type === 'RESTAURANT' ? 'Restaurant' : 'Delivery'} Partner Request`,
          `${appInfo.businessName ? `${appInfo.businessName} · ` : ''}${createdUser.name} (${appInfo.area})`,
          'SYSTEM',
          { inquiryId: inq.id, type: appInfo.type }
        ).catch(() => {});
      }
    }

    if (isSmtpConfigured() && createdUser.email) {
      sendWelcomeEmail(createdUser.email, createdUser.name).catch(() => {});
    }
    const safeUser = await attachPartnerInfo(createdUser);
    const token = signToken({
      userId: safeUser.id,
      role: safeUser.role,
      name: safeUser.name,
      email: safeUser.email,
      phone: safeUser.phone,
      tokenVersion: Number(safeUser.tokenVersion || 0),
    });
    res.status(201).json({
      token,
      user: safeUser,
      partnerApplicationCreated: Boolean(pending.partnerApplication),
    });
    return;
  }

  // Backward-compatible flow for any pre-existing legacy unverified users in the database
  const record = Store.emailVerificationStore[normalizedEmail];
  if (!record || record.expiresAt < Date.now()) {
    res.status(400).json({
      error: 'Verification code expired or not found. Please request a new code.',
    });
    return;
  }
  if (record.attempts >= 5) {
    delete Store.emailVerificationStore[normalizedEmail];
    res.status(429).json({
      error: 'Too many invalid attempts. Please request a new verification code.',
    });
    return;
  }

  const expected = Buffer.from(record.codeHash, 'hex');
  const actual = Buffer.from(hashOtp(parsed.data.code), 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    record.attempts += 1;
    res.status(400).json({ error: 'Incorrect verification code. Please try again.' });
    return;
  }

  delete Store.emailVerificationStore[normalizedEmail];

  const existing = await Store.findUserByEmail(normalizedEmail);
  if (!existing) {
    res.status(404).json({ error: 'Account not found. Please register again.' });
    return;
  }
  if (existing.isSuspended) {
    res.status(403).json({
      error: `Account suspended${existing.banReason ? `: ${existing.banReason}` : '. Contact support.'}`,
    });
    return;
  }

  const verifiedUser = (await Store.setUserVerified(existing.id)) || { ...existing, isVerified: true };
  if (isSmtpConfigured() && verifiedUser.email) {
    sendWelcomeEmail(verifiedUser.email, verifiedUser.name).catch(() => {});
  }
  const safeUser = await attachPartnerInfo(verifiedUser);
  const token = signToken({
    userId: safeUser.id,
    role: safeUser.role,
    name: safeUser.name,
    email: safeUser.email,
    phone: safeUser.phone,
    tokenVersion: Number(safeUser.tokenVersion || 0),
  });
  res.json({ token, user: safeUser });
});

// Resend 6-digit email verification code (60s cooldown, neutral response when no pending signup or unverified account)
app.post('/api/auth/email/resend', async (req, res) => {
  const parsed = z.object({ email: z.string().trim().email() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const now = Date.now();
  const pending = Store.pendingRegistrationStore[normalizedEmail];
  const prevLegacy = Store.emailVerificationStore[normalizedEmail];
  const lastSentAt = pending?.lastSentAt || prevLegacy?.lastSentAt || 0;
  if (lastSentAt > 0 && now - lastSentAt < 60_000) {
    const waitSec = Math.ceil((60_000 - (now - lastSentAt)) / 1000);
    res.status(429).json({ error: `Please wait ${waitSec}s before requesting another code.` });
    return;
  }

  if (pending) {
    const code = String(crypto.randomInt(100000, 999999));
    pending.codeHash = hashOtp(code);
    pending.expiresAt = now + 10 * 60_000;
    pending.attempts = 0;
    pending.lastSentAt = now;

    if (isSmtpConfigured()) {
      const mailRes = await sendVerificationOtpEmail(normalizedEmail, pending.name, code);
      if (!mailRes.sent) {
        pending.lastSentAt = 0;
        console.error('[SMTP] Verification email resend failed:', mailRes.error);
        res.status(502).json({
          error: `Could not send verification email: ${mailRes.error || 'SMTP error'}.`,
        });
        return;
      }
      res.json({ sent: true, message: `New verification code sent to ${normalizedEmail}.` });
      return;
    }

    console.log(`[Email Verify Preview] ${normalizedEmail} code: ${code}`);
    res.json({
      sent: false,
      message:
        'SMTP email is not configured yet. Add SMTP_HOST, SMTP_USER, and SMTP_PASS in Settings → Secrets to send real verification emails.',
      devPreviewCode: APP_CONFIG.nodeEnv !== 'production' ? code : undefined,
    });
    return;
  }

  const user = await Store.findUserByEmail(normalizedEmail);
  if (!user || user.isVerified) {
    res.json({
      sent: true,
      message: 'If this email has a pending signup, a verification code has been sent.',
    });
    return;
  }

  const code = String(crypto.randomInt(100000, 999999));
  Store.emailVerificationStore[normalizedEmail] = {
    codeHash: hashOtp(code),
    expiresAt: now + 10 * 60_000,
    attempts: 0,
    lastSentAt: now,
  };

  if (isSmtpConfigured()) {
    const mailRes = await sendVerificationOtpEmail(normalizedEmail, user.name, code);
    if (!mailRes.sent) {
      Store.emailVerificationStore[normalizedEmail].lastSentAt = 0;
      console.error('[SMTP] Verification email resend failed:', mailRes.error);
      res.status(502).json({
        error: `Could not send verification email: ${mailRes.error || 'SMTP error'}.`,
      });
      return;
    }
    res.json({ sent: true, message: `New verification code sent to ${normalizedEmail}.` });
    return;
  }

  console.log(`[Email Verify Preview] ${normalizedEmail} code: ${code}`);
  res.json({
    sent: false,
    message:
      'SMTP email is not configured yet. Add SMTP_HOST, SMTP_USER, and SMTP_PASS in Settings → Secrets to send real verification emails.',
    devPreviewCode: APP_CONFIG.nodeEnv !== 'production' ? code : undefined,
  });
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password.' });
    return;
  }
  const normalizedEmail = parsed.data.email.trim().toLowerCase();

  // Configured env ADMIN_EMAIL + ADMIN_PASSWORD always overrides any fallback account
  if (isEnvAdminConfigured() && normalizedEmail === APP_CONFIG.admin.email) {
    const givenDigest = crypto.createHash('sha256').update(parsed.data.password).digest();
    const expectedDigest = crypto.createHash('sha256').update(APP_CONFIG.admin.password).digest();
    if (!crypto.timingSafeEqual(givenDigest, expectedDigest)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const adminUser = await Store.upsertEnvAdmin(
      APP_CONFIG.admin.email,
      hashPassword(APP_CONFIG.admin.password)
    );
    const token = signToken({
      userId: adminUser.id,
      role: adminUser.role,
      name: adminUser.name,
      email: adminUser.email,
      phone: adminUser.phone,
    });
    const { passwordHash: _ph, ...safeAdmin } = adminUser;
    res.json({ token, user: safeAdmin });
    return;
  }

  const user = await Store.findUserByEmail(normalizedEmail);
  if (user?.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    const waitMins = Math.max(1, Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 60_000));
    res.status(429).json({
      error: `Account temporarily locked due to repeated failed sign-in attempts. Try again in ${waitMins} min.`,
    });
    return;
  }
  if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
    if (user) {
      const lockInfo = await Store.recordFailedLogin(user.id, 5, 15 * 60_000);
      if (lockInfo.lockedUntil) {
        res.status(429).json({
          error: 'Too many failed attempts. Your account is temporarily locked for 15 minutes.',
        });
        return;
      }
    }
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (user.isSuspended) {
    res.status(403).json({
      error: `Account suspended${user.banReason ? `: ${user.banReason}` : '. Contact support.'}`,
    });
    return;
  }
  if (!user.isVerified && user.role !== 'SUPER_ADMIN') {
    res.status(403).json({
      error: 'Please verify your email address before signing in.',
      code: 'EMAIL_NOT_VERIFIED',
    });
    return;
  }
  await Store.clearFailedLogins(user.id);
  const safeUser = await attachPartnerInfo(user);
  const token = signToken({
    userId: safeUser.id,
    role: safeUser.role,
    name: safeUser.name,
    email: safeUser.email,
    phone: safeUser.phone,
    tokenVersion: Number(safeUser.tokenVersion || 0),
  });
  res.json({ token, user: safeUser });
});

// Demo sandbox accounts for dashboard inspection (Customer, Restaurant Owner, Delivery Partner only).
// Works in both local preview and deployed builds; set DISABLE_DEMO_ACCOUNTS=true to disable.
app.get('/api/auth/demo-availability', (_req, res) => {
  const available = areDemoAccountsEnabled();
  res.json({
    available,
    accounts: available ? DEMO_ACCOUNT_CATALOG : [],
  });
});

app.post('/api/auth/demo-session', async (req, res) => {
  if (!areDemoAccountsEnabled()) {
    res.status(404).json({ error: 'Demo accounts are disabled on this deployment.' });
    return;
  }
  const parsed = z
    .object({ role: z.enum(['CUSTOMER', 'RESTAURANT_OWNER', 'DELIVERY_PARTNER']) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose CUSTOMER, RESTAURANT_OWNER, or DELIVERY_PARTNER.' });
    return;
  }
  try {
    const user = await ensureDemoPreviewUsersAsync(parsed.data.role);
    if (!user) {
      res.status(404).json({ error: 'Demo accounts are unavailable.' });
      return;
    }
    const token = signToken({
      userId: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
      phone: user.phone,
      tokenVersion: Number(user.tokenVersion || 0),
    });
    const descriptor = DEMO_ACCOUNT_CATALOG.find((a) => a.key === parsed.data.role);
    const { passwordHash: _ph, ...safeUser } = user;
    res.json({
      token,
      user: safeUser,
      redirectTo: descriptor?.redirectTo || '/',
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to start demo session.',
    });
  }
});

// Phone OTP with rate limiting (60s cooldown)
app.post('/api/auth/otp/request', async (req, res) => {
  const parsed = z.object({ phone: z.string().trim().regex(/^[6-9]\d{9}$/) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
    return;
  }
  const phone = parsed.data.phone;
  const now = Date.now();
  const prev = Store.otpStore[phone];
  if (prev && now - prev.lastSentAt < 60_000) {
    const waitSec = Math.ceil((60_000 - (now - prev.lastSentAt)) / 1000);
    res.status(429).json({ error: `Please wait ${waitSec}s before requesting another OTP.` });
    return;
  }
  const code = String(crypto.randomInt(100000, 999999));
  Store.otpStore[phone] = {
    otpHash: hashOtp(code),
    expiresAt: now + 5 * 60_000,
    attempts: 0,
    lastSentAt: now,
  };

  if (isFast2SmsConfigured()) {
    const smsRes = await sendFast2SmsOtp(phone, code);
    if (!smsRes.sent) {
      delete Store.otpStore[phone];
      console.error('[Fast2SMS] OTP send failed:', smsRes.error);
      res.status(502).json({
        error: `Fast2SMS could not deliver OTP: ${smsRes.error || 'gateway rejected request'}.`,
      });
      return;
    }
    res.json({ sent: true, message: 'OTP sent to your mobile number via Fast2SMS.' });
    return;
  }
  // Transparent preview notice when SMS provider isn't configured yet
  console.log(`[OTP Preview] Mobile ${phone} verification code: ${code}`);
  res.json({
    sent: true,
    message: 'SMS gateway not configured — preview OTP generated.',
    devPreviewOtp: APP_CONFIG.nodeEnv !== 'production' ? code : undefined,
  });
});

// Forgot / Reset Password Flow (hashed SHA-256 single-use token, 30m TTL)
app.post('/api/auth/forgot-password', async (req, res) => {
  const parsed = z.object({ email: z.string().trim().email() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const rawToken = crypto.randomBytes(24).toString('hex');
  const exists = await AdminStore.setResetToken(email, rawToken);
  if (!exists) {
    // Do not leak whether email exists
    res.json({
      ok: true,
      message: 'If an account matches that email, a password reset code has been prepared.',
    });
    return;
  }
  const smtpReady = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  if (!smtpReady) {
    const isDev = APP_CONFIG.nodeEnv !== 'production';
    res.json({
      ok: true,
      message: isDev
        ? 'Email gateway (SMTP) is not configured yet. Use this one-time reset token below to complete your reset.'
        : 'Email gateway (SMTP) is not configured yet. Add SMTP_HOST and SMTP_USER in Settings → Secrets to send password reset emails.',
      ...(isDev ? { devResetToken: rawToken } : {}),
    });
    return;
  }
  res.json({ ok: true, message: 'Password reset instructions have been sent to your email.' });
});

app.post('/api/auth/reset-password', async (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email(),
      token: z.string().trim().min(10),
      newPassword: z.string().min(8, 'New password must be at least 8 characters').max(100),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    return;
  }
  const ok = await AdminStore.consumeResetToken(
    parsed.data.email,
    parsed.data.token,
    hashPassword(parsed.data.newPassword)
  );
  if (!ok) {
    res.status(400).json({ error: 'Reset token is invalid or expired. Request a new one.' });
    return;
  }
  res.json({ ok: true, message: 'Password updated successfully. You can sign in now.' });
});

app.post('/api/auth/otp/verify', async (req, res) => {
  const parsed = z
    .object({
      phone: z.string().trim().regex(/^[6-9]\d{9}$/),
      otp: z.string().trim().regex(/^\d{6}$/),
      name: z.string().trim().min(2).max(100).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid mobile number and 6-digit OTP.' });
    return;
  }
  const { phone, otp, name } = parsed.data;
  const record = Store.otpStore[phone];
  if (!record || record.expiresAt < Date.now()) {
    res.status(400).json({ error: 'OTP expired or not requested. Please request a new code.' });
    return;
  }
  if (record.attempts >= 5) {
    delete Store.otpStore[phone];
    res.status(429).json({ error: 'Too many invalid attempts. Please request a new OTP.' });
    return;
  }
  const expected = Buffer.from(record.otpHash, 'hex');
  const actual = Buffer.from(hashOtp(otp), 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    record.attempts += 1;
    res.status(400).json({ error: 'Incorrect OTP. Please try again.' });
    return;
  }
  delete Store.otpStore[phone];

  let user = await Store.findUserByPhone(phone);
  if (!user) {
    try {
      user = await Store.createUser({
        name: name || `Guest ${phone.slice(-4)}`,
        phone,
        role: 'CUSTOMER',
        isVerified: true,
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        user = await Store.findUserByPhone(phone);
      }
      if (!user) throw err;
    }
  }
  if (user.isSuspended) {
    res.status(403).json({
      error: `Account suspended${user.banReason ? `: ${user.banReason}` : '. Contact support.'}`,
    });
    return;
  }
  const token = signToken({
    userId: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    phone: user.phone,
    tokenVersion: Number(user.tokenVersion || 0),
  });
  const { passwordHash: _ph, ...safeUser } = user;
  res.json({ token, user: safeUser });
});

app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
  const user = await Store.findUserById(req.user!.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const safeUser = await attachPartnerInfo(user);
  const refreshedToken =
    safeUser.role !== req.user!.role
      ? signToken({
          userId: safeUser.id,
          role: safeUser.role,
          name: safeUser.name,
          email: safeUser.email,
          phone: safeUser.phone,
          tokenVersion: Number(safeUser.tokenVersion || 0),
        })
      : null;
  res.json({
    user: safeUser,
    ...(refreshedToken ? { token: refreshedToken } : {}),
  });
});

app.patch('/api/auth/profile', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(100).optional(),
      phone: z.string().trim().regex(/^[6-9]\d{9}$/).optional(),
      avatarUrl: safeImageUrlSchema.optional(),
      dateOfBirth: z.string().trim().max(20).optional(),
      notificationSettings: z
        .object({
          orderUpdates: z.boolean().optional(),
          promotions: z.boolean().optional(),
          securityAlerts: z.boolean().optional(),
          pushEnabled: z.boolean().optional(),
        })
        .optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update data.' });
    return;
  }
  const updated = await Store.updateUser(req.user!.userId, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const { passwordHash: _ph, ...safeUser } = updated;
  res.json({ user: safeUser });
});

app.post('/api/auth/deactivate', requireAuth, async (req: AuthedRequest, res) => {
  if (req.user!.role === 'SUPER_ADMIN') {
    res.status(400).json({ error: 'Super Admin accounts cannot be self-deactivated.' });
    return;
  }
  await AdminStore.setUserBan(req.user!.userId, true, 'Self-deactivated by user');
  await Store.incrementTokenVersion(req.user!.userId);
  res.json({ deactivated: true, message: 'Account deactivated. Contact support to reactivate.' });
});

app.post('/api/auth/logout-all', requireAuth, async (req: AuthedRequest, res) => {
  await Store.incrementTokenVersion(req.user!.userId);
  res.json({ signedOutAll: true, message: 'Signed out from all active devices.' });
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      currentPassword: z.string().min(1, 'Enter your current password.'),
      newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(100),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password update.' });
    return;
  }
  const user = await Store.findUserByIdWithPassword(req.user!.userId);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (!user.passwordHash || !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  const nextTv = await Store.updateUserPassword(user.id, hashPassword(parsed.data.newPassword));
  const token = signToken({
    userId: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    phone: user.phone,
    tokenVersion: nextTv,
  });
  res.json({ token, message: 'Password updated. All other sessions have been signed out.' });
});

app.get('/api/auth/export', requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.userId;
  const [user, addresses, orders, loyalty, tickets] = await Promise.all([
    Store.findUserById(userId),
    Store.listAddresses(userId),
    Store.listOrdersByUser(userId),
    AdminStore.getLoyaltySummary(userId),
    AdminStore.listTickets(userId),
  ]);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const { passwordHash: _ph, ...safeUser } = user;
  const safeOrders = orders.map(({ deliveryOtp: _o, deliveryOtpHash: _h, ...rest }) => rest);
  res.setHeader('Content-Disposition', 'attachment; filename="khao-ji-account-data.json"');
  res.json({
    exportedAt: new Date().toISOString(),
    account: safeUser,
    addresses,
    orders: safeOrders,
    loyalty,
    supportTickets: tickets,
  });
});

app.delete('/api/auth/account', requireAuth, async (req: AuthedRequest, res) => {
  await Store.deleteUser(req.user!.userId);
  res.json({ deleted: true });
});

// =========================================================================
// DISCOVERY, RESTAURANTS, DISHES & GLOBAL SEARCH
// =========================================================================
app.get('/api/restaurants', async (req, res) => {
  const q = req.query;
  const list = await Store.listRestaurants({
    cuisine: typeof q.cuisine === 'string' && q.cuisine ? q.cuisine : undefined,
    category: typeof q.category === 'string' && q.category ? q.category : undefined,
    pureVeg: q.pureVeg === 'true',
    veg: q.veg === 'true',
    nonVeg: q.nonVeg === 'true',
    minRating: q.minRating ? Number(q.minRating) : undefined,
    maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
    maxTime: q.maxTime ? Number(q.maxTime) : undefined,
    maxDistance: q.maxDistance ? Number(q.maxDistance) : undefined,
    hasOffer: q.hasOffer === 'true',
    openNow: q.openNow === 'true',
    search: typeof q.search === 'string' ? q.search : undefined,
    sort: typeof q.sort === 'string' ? q.sort : undefined,
    lat: q.lat ? Number(q.lat) : undefined,
    lng: q.lng ? Number(q.lng) : undefined,
  });
  res.json({
    restaurants: list,
    popularCuisines: POPULAR_CUISINES,
    databaseMode: getMongoStatus().mode,
  });
});

app.get('/api/restaurants/:slug', async (req, res) => {
  const lat = req.query.lat ? Number(req.query.lat) : undefined;
  const lng = req.query.lng ? Number(req.query.lng) : undefined;
  const detail = await Store.getRestaurantBySlug(req.params.slug, lat, lng);
  if (!detail) {
    res.status(404).json({ error: 'Restaurant not found.' });
    return;
  }
  res.json(detail);
});

app.get('/api/dishes/featured', async (req, res) => {
  const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 8));
  const dishes = await Store.listFeaturedDishes(limit);
  res.json({ dishes });
});

app.get('/api/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q : '';
  const result = await Store.searchGlobal(query);
  res.json(result);
});

// =========================================================================
// COUPONS
// =========================================================================
app.get('/api/coupons', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const all = await Store.listCoupons();
  const isAdmin = req.user?.role === 'SUPER_ADMIN';
  const coupons = isAdmin ? all : all.filter((c) => !c.adminOnly);
  res.json({ coupons });
});

app.post('/api/coupons/validate', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      code: z.string().trim().min(2).max(40),
      subtotal: z.number().min(0),
      restaurantId: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid coupon code.' });
    return;
  }
  const check = await validateCouponForUser(
    parsed.data.code,
    parsed.data.subtotal,
    parsed.data.restaurantId,
    req.user?.userId,
    req.user?.role
  );
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  res.json({ valid: true, coupon: check.coupon });
});

// =========================================================================
// CART (SERVER-COMPUTED BILLS)
// =========================================================================
app.get('/api/cart', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const ownerKey = getCartOwnerKey(req);
  const lat = req.query.lat ? Number(req.query.lat) : undefined;
  const lng = req.query.lng ? Number(req.query.lng) : undefined;
  const fulfillment = req.query.fulfillment === 'TAKEAWAY' ? 'TAKEAWAY' : 'DELIVERY';
  res.json(await buildCartResponse(ownerKey, lat, lng, fulfillment, req.user?.role));
});

const addCartItemSchema = z.object({
  restaurantId: z.string().min(1),
  foodItemId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
  selectedCustomizations: z
    .array(z.object({ groupName: z.string(), label: z.string(), priceDelta: z.number().min(0) }))
    .default([]),
  specialInstructions: z.string().max(250).default(''),
  replaceRestaurant: z.boolean().optional(),
});

app.post('/api/cart/items', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const parsed = addCartItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload.' });
    return;
  }
  const { restaurantId, foodItemId, quantity, selectedCustomizations, specialInstructions, replaceRestaurant } =
    parsed.data;

  const menuItem = await Store.getMenuItemById(foodItemId);
  if (!menuItem || !menuItem.isAvailable) {
    res.status(404).json({ error: 'This dish is currently unavailable.' });
    return;
  }
  if (menuItem.restaurantId !== restaurantId) {
    res.status(400).json({ error: 'Dish does not belong to the selected restaurant.' });
    return;
  }

  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);

  if (cart.restaurantId && cart.restaurantId !== restaurantId && cart.items.length > 0) {
    if (!replaceRestaurant) {
      res.status(409).json({
        error: 'Your cart has items from another kitchen. Replace cart to add this item?',
        code: 'DIFFERENT_RESTAURANT',
      });
      return;
    }
    cart.items = [];
    cart.couponCode = null;
  }

  // Always compute unit price server-side from authoritative menu & customization options
  const basePrice = menuItem.discountedPrice ?? menuItem.price;
  let validatedDelta = 0;
  const validatedCustoms: { groupName: string; label: string; priceDelta: number }[] = [];

  for (const sel of selectedCustomizations) {
    const group = menuItem.customizations.find((g) => g.name === sel.groupName);
    const opt = group?.options.find((o) => o.label === sel.label);
    if (group && opt) {
      validatedDelta += opt.priceDelta;
      validatedCustoms.push({ groupName: group.name, label: opt.label, priceDelta: opt.priceDelta });
    }
  }

  const customSig = validatedCustoms
    .map((c) => `${c.groupName}:${c.label}`)
    .sort()
    .join('|');
  const itemKey = `${foodItemId}__${customSig}`;
  const unitPrice = basePrice + validatedDelta;

  cart.restaurantId = restaurantId;
  const existing = cart.items.find((i) => i.itemKey === itemKey);
  if (existing) {
    existing.quantity = Math.min(20, existing.quantity + quantity);
    existing.unitPrice = unitPrice;
    if (specialInstructions) existing.specialInstructions = specialInstructions;
  } else {
    cart.items.push({
      itemKey,
      foodItemId,
      name: menuItem.name,
      imageUrl: menuItem.imageUrl,
      isVeg: menuItem.isVeg,
      unitPrice,
      quantity,
      selectedCustomizations: validatedCustoms,
      specialInstructions,
    });
  }

  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey, undefined, undefined, 'DELIVERY', req.user?.role));
});

app.patch('/api/cart/items/:itemKey', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ quantity: z.number().int().min(0).max(20) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quantity.' });
    return;
  }
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  const key = decodeURIComponent(req.params.itemKey);

  if (parsed.data.quantity === 0) {
    cart.items = cart.items.filter((i) => i.itemKey !== key);
  } else {
    const target = cart.items.find((i) => i.itemKey === key);
    if (!target) {
      res.status(404).json({ error: 'Cart item not found.' });
      return;
    }
    target.quantity = parsed.data.quantity;
  }
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey, undefined, undefined, 'DELIVERY', req.user?.role));
});

app.delete('/api/cart/items/:itemKey', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  const key = decodeURIComponent(req.params.itemKey);
  cart.items = cart.items.filter((i) => i.itemKey !== key);
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey, undefined, undefined, 'DELIVERY', req.user?.role));
});

app.post('/api/cart/coupon', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ code: z.string().trim().min(2).max(40) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid coupon code.' });
    return;
  }
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  const subtotal = cart.items.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
  const check = await validateCouponForUser(
    parsed.data.code,
    subtotal,
    cart.restaurantId || undefined,
    req.user?.userId,
    req.user?.role
  );
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  cart.couponCode = check.coupon.code;
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey, undefined, undefined, 'DELIVERY', req.user?.role));
});

app.delete('/api/cart/coupon', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  cart.couponCode = null;
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey, undefined, undefined, 'DELIVERY', req.user?.role));
});

app.delete('/api/cart', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  cart.items = [];
  cart.restaurantId = null;
  cart.couponCode = null;
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey, undefined, undefined, 'DELIVERY', req.user?.role));
});

// =========================================================================
// ADDRESSES
// =========================================================================
const addressSchema = z.object({
  label: z.enum(['Home', 'Work', 'Other']).default('Home'),
  recipientName: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian phone number'),
  houseNumber: z.string().trim().min(1).max(80),
  apartment: z.string().trim().max(100).default(''),
  floor: z.string().trim().max(40).default(''),
  street: z.string().trim().min(2).max(150),
  landmark: z.string().trim().max(150).default(''),
  city: z.string().trim().min(2).max(80).default(APP_CONFIG.cityName),
  state: z.string().trim().min(2).max(80).default(APP_CONFIG.stateName),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit Indian pincode'),
  deliveryInstructions: z.string().trim().max(250).default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  isDefault: z.boolean().default(false),
});

app.get('/api/addresses', requireAuth, async (req: AuthedRequest, res) => {
  const addresses = await Store.listAddresses(req.user!.userId);
  res.json({ addresses });
});

app.post('/api/addresses', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = addressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid address' });
    return;
  }
  const d = parsed.data;
  const created = await Store.createAddress({
    userId: req.user!.userId,
    label: d.label,
    recipientName: d.recipientName,
    phone: d.phone,
    houseNumber: d.houseNumber,
    apartment: d.apartment,
    floor: d.floor,
    street: d.street,
    landmark: d.landmark,
    city: d.city,
    state: d.state,
    pincode: d.pincode,
    deliveryInstructions: d.deliveryInstructions,
    location: { type: 'Point', coordinates: [d.lng, d.lat] },
    isDefault: d.isDefault,
  });
  res.status(201).json({ address: created });
});

app.patch('/api/addresses/:id', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = addressSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid address update.' });
    return;
  }
  const d = parsed.data;
  const patch: Record<string, unknown> = { ...d };
  if (typeof d.lat === 'number' && typeof d.lng === 'number') {
    patch.location = { type: 'Point', coordinates: [d.lng, d.lat] };
  }
  delete patch.lat;
  delete patch.lng;
  const updated = await Store.updateAddress(req.user!.userId, req.params.id, patch);
  if (!updated) {
    res.status(404).json({ error: 'Address not found.' });
    return;
  }
  res.json({ address: updated });
});

app.delete('/api/addresses/:id', requireAuth, async (req: AuthedRequest, res) => {
  const deleted = await Store.deleteAddress(req.user!.userId, req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Address not found.' });
    return;
  }
  res.json({ deleted: true });
});

// =========================================================================
// FAVORITES
// =========================================================================
app.get('/api/favorites', requireAuth, async (req: AuthedRequest, res) => {
  res.json(await Store.getFavorites(req.user!.userId));
});

app.post('/api/favorites/toggle', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      targetType: z.enum(['RESTAURANT', 'DISH']),
      targetId: z.string().min(1),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid favorite request.' });
    return;
  }
  const updated = await Store.toggleFavorite(
    req.user!.userId,
    parsed.data.targetType,
    parsed.data.targetId
  );
  res.json(updated);
});

// =========================================================================
// CHECKOUT (PAYMENT-FIRST DIRECT UPI ONLY — NO COD, NO MIN ORDER LIMIT)
// =========================================================================
const addressPayloadSchema = z.object({
  label: z.string().default('Home'),
  recipientName: z.string().trim().min(2),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian phone number'),
  fullAddress: z.string().trim().min(5),
  landmark: z.string().default(''),
  deliveryInstructions: z.string().default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const upiIntentSchema = z.object({
  fulfillmentType: z.enum(['DELIVERY', 'TAKEAWAY']).default('DELIVERY'),
  useLoyaltyPoints: z.boolean().default(false),
  address: addressPayloadSchema.optional(),
});

const checkoutSchema = z.object({
  fulfillmentType: z.enum(['DELIVERY', 'TAKEAWAY']).default('DELIVERY'),
  paymentMethod: z.enum(['RAZORPAY_UPI', 'DIRECT_UPI', 'COD', 'ADMIN_COUPON']).default('DIRECT_UPI'),
  utr: z
    .string()
    .trim()
    .regex(/^\d{12}$/, 'Enter a valid 12-digit numeric UPI UTR / reference number.')
    .optional(),
  paymentRef: z.string().trim().max(64).optional(),
  contactlessDelivery: z.boolean().default(false),
  useLoyaltyPoints: z.boolean().default(false),
  scheduledFor: z.string().optional(),
  address: addressPayloadSchema.optional(),
});

// Step 1: Validate cart, address, serviceability, and create an auto-verifiable UPI payment session (NO order created yet)
app.post('/api/payments/upi-intent', requireAuth, async (req: AuthedRequest, res) => {
  pruneExpiredUpiSessions();
  const parsed = upiIntentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment details.' });
    return;
  }

  const { fulfillmentType, useLoyaltyPoints, address } = parsed.data;
  if (fulfillmentType === 'DELIVERY' && !address) {
    res.status(400).json({ error: 'Please select or enter a delivery address.' });
    return;
  }

  const ownerKey = getCartOwnerKey(req);
  let cartState = await buildCartResponse(
    ownerKey,
    address?.lat,
    address?.lng,
    fulfillmentType,
    req.user!.role
  );
  if (cartState.items.length === 0 && typeof req.headers['x-guest-id'] === 'string') {
    const guestKey = `guest:${String(req.headers['x-guest-id']).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
    cartState = await buildCartResponse(
      guestKey,
      address?.lat,
      address?.lng,
      fulfillmentType,
      req.user!.role
    );
  }

  if (!cartState.restaurant || cartState.items.length === 0) {
    res.status(400).json({ error: 'Your cart is empty.' });
    return;
  }
  if (!cartState.restaurant.isOpen) {
    res.status(400).json({ error: 'This kitchen is currently closed.' });
    return;
  }
  if (fulfillmentType === 'DELIVERY' && !cartState.serviceable) {
    res.status(400).json({
      error: `Selected address is ${cartState.distanceKm} km away — outside this kitchen's ${cartState.restaurant.deliveryRadiusKm} km delivery zone.`,
    });
    return;
  }

  let loyaltyDiscount = 0;
  if (useLoyaltyPoints) {
    const userDoc = await Store.findUserById(req.user!.userId);
    const available = Math.max(0, Number(userDoc?.loyaltyPoints || 0));
    const cap = Math.floor(cartState.bill.subtotal * 0.2);
    loyaltyDiscount = Math.min(available, cap);
  }

  const payableAmount = Math.max(0, cartState.bill.grandTotal - loyaltyDiscount);
  const paymentRef = `KJ-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;
  const expiresAt = Date.now() + 15 * 60_000;
  const isAdminFree = payableAmount === 0 && req.user!.role === 'SUPER_ADMIN';

  if (!isAdminFree && !isRazorpayConfigured() && !isDirectUpiConfigured()) {
    res.status(400).json({
      error:
        'Payment gateway is not configured yet. Add RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (recommended for automatic QR verification) or MERCHANT_UPI_ID in Settings → Secrets.',
      code: 'UPI_NOT_CONFIGURED',
    });
    return;
  }

  let gatewayMode: 'razorpay' | 'direct_upi' | 'admin_free' = isAdminFree
    ? 'admin_free'
    : isRazorpayConfigured()
    ? 'razorpay'
    : 'direct_upi';
  let razorpayQrId: string | undefined;
  let qrImageUrl: string | undefined;
  let upiUri = '';

  if (gatewayMode === 'razorpay') {
    try {
      const qr = await createRazorpayDynamicQr({
        paymentRef,
        amountRupees: payableAmount,
        description: `Khao Ji order ${paymentRef} - ${cartState.restaurant.name}`,
        expiresAtUnix: Math.floor(expiresAt / 1000),
      });
      razorpayQrId = qr.qrId;
      qrImageUrl = qr.imageUrl;
    } catch {
      // Dynamic QR is optional (often disabled on fresh Razorpay Test Mode accounts).
      // Keep gatewayMode as 'razorpay' so Standard Razorpay Checkout (Orders API) works cleanly.
    }
  }

  if (gatewayMode === 'direct_upi') {
    upiUri = buildServerUpiUri({
      merchantId: APP_CONFIG.upi.merchantId,
      merchantName: APP_CONFIG.upi.merchantName,
      amount: payableAmount,
      note: paymentRef,
    });
  }

  const paymentMode = getRazorpayMode() || undefined;
  upiSessions.set(paymentRef, {
    paymentRef,
    userId: req.user!.userId,
    amount: payableAmount,
    amountPaise: Math.round(payableAmount * 100),
    currency: 'INR',
    status: isAdminFree ? 'PAID' : 'PENDING',
    gatewayMode,
    paymentMode: gatewayMode === 'razorpay' ? paymentMode : undefined,
    razorpayQrId,
    qrImageUrl,
    upiUri,
    gatewayPaymentId: isAdminFree ? `ADMIN-FREE-${paymentRef}` : undefined,
    verifiedAt: isAdminFree ? new Date().toISOString() : undefined,
    expiresAt,
    couponCode: cartState.couponCode || null,
  });

  res.json({
    paymentRef,
    payableAmount,
    loyaltyDiscount,
    couponCode: cartState.couponCode || null,
    bill: {
      ...cartState.bill,
      discountAmount: cartState.bill.discountAmount + loyaltyDiscount,
      grandTotal: payableAmount,
    },
    merchantId: APP_CONFIG.upi.merchantId,
    merchantName: APP_CONFIG.upi.merchantName,
    restaurantName: cartState.restaurant.name,
    gatewayMode,
    razorpayMode: gatewayMode === 'razorpay' ? paymentMode : null,
    qrImageUrl: qrImageUrl || null,
    upiUri,
    expiresAt: new Date(expiresAt).toISOString(),
    autoVerifySupported: gatewayMode === 'razorpay' || gatewayMode === 'admin_free',
  });
});

// =========================================================================
// RAZORPAY STANDARD CHECKOUT (UPI) — ORDER CREATION, VERIFICATION & LEDGER
// =========================================================================
app.post('/api/payments/razorpay/order', requireAuth, async (req: AuthedRequest, res) => {
  pruneExpiredUpiSessions();
  if (!isRazorpayConfigured()) {
    res.status(503).json({
      error: 'Razorpay is not configured yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings → Secrets.',
      code: 'RAZORPAY_NOT_CONFIGURED',
    });
    return;
  }

  const parsed = z
    .object({
      paymentRef: z.string().trim().min(4).max(64).optional(),
      fulfillmentType: z.enum(['DELIVERY', 'TAKEAWAY']).default('DELIVERY'),
      useLoyaltyPoints: z.boolean().default(false),
      contactlessDelivery: z.boolean().default(false),
      scheduledFor: z.string().optional(),
      address: addressPayloadSchema.optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Razorpay order request.' });
    return;
  }

  const { fulfillmentType, useLoyaltyPoints, contactlessDelivery, scheduledFor, address } = parsed.data;
  if (fulfillmentType === 'DELIVERY' && !address) {
    res.status(400).json({ error: 'Please select or enter a delivery address.' });
    return;
  }

  const ownerKey = getCartOwnerKey(req);
  let cartState = await buildCartResponse(
    ownerKey,
    address?.lat,
    address?.lng,
    fulfillmentType,
    req.user!.role
  );
  if (cartState.items.length === 0 && typeof req.headers['x-guest-id'] === 'string') {
    const guestKey = `guest:${String(req.headers['x-guest-id']).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
    cartState = await buildCartResponse(
      guestKey,
      address?.lat,
      address?.lng,
      fulfillmentType,
      req.user!.role
    );
  }

  if (!cartState.restaurant || cartState.items.length === 0) {
    res.status(400).json({ error: 'Your cart is empty.' });
    return;
  }
  if (!cartState.restaurant.isOpen) {
    res.status(400).json({ error: 'This kitchen is currently closed.' });
    return;
  }
  if (fulfillmentType === 'DELIVERY' && !cartState.serviceable) {
    res.status(400).json({
      error: `Selected address is ${cartState.distanceKm} km away — outside this kitchen's ${cartState.restaurant.deliveryRadiusKm} km delivery zone.`,
    });
    return;
  }

  const userDoc = await Store.findUserById(req.user!.userId);
  let loyaltyDiscount = 0;
  if (useLoyaltyPoints) {
    const available = Math.max(0, Number(userDoc?.loyaltyPoints || 0));
    const cap = Math.floor(cartState.bill.subtotal * 0.2);
    loyaltyDiscount = Math.min(available, cap);
  }

  const finalPricing =
    loyaltyDiscount > 0
      ? {
          ...cartState.bill,
          discountAmount: cartState.bill.discountAmount + loyaltyDiscount,
          grandTotal: Math.max(0, cartState.bill.grandTotal - loyaltyDiscount),
        }
      : cartState.bill;

  if (finalPricing.grandTotal <= 0) {
    res.status(400).json({
      error: 'Order total is ₹0 — use the free checkout option instead of Razorpay.',
    });
    return;
  }

  const amountPaise = Math.round(finalPricing.grandTotal * 100);
  if (amountPaise < 100) {
    res.status(400).json({ error: 'Razorpay requires a minimum payable amount of ₹1.00.' });
    return;
  }

  const mode: 'test' | 'live' = getRazorpayMode() || 'test';
  const existingSession = parsed.data.paymentRef ? upiSessions.get(parsed.data.paymentRef) : undefined;
  const canReuseSession = Boolean(
    existingSession &&
      existingSession.userId === req.user!.userId &&
      existingSession.status === 'PENDING' &&
      existingSession.razorpayOrderId &&
      existingSession.amountPaise === amountPaise &&
      Date.now() < existingSession.expiresAt
  );

  const paymentRef =
    canReuseSession && existingSession
      ? existingSession.paymentRef
      : parsed.data.paymentRef && /^KJ-\d{6}-\d{3}$/.test(parsed.data.paymentRef) && (!existingSession || existingSession.userId === req.user!.userId)
      ? parsed.data.paymentRef
      : `KJ-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;

  const checkoutSnapshot: RazorpayCheckoutSnapshot = {
    ownerKey,
    userName: req.user!.name,
    userPhone: userDoc?.phone || req.user!.phone,
    userRole: req.user!.role,
    fulfillmentType,
    contactlessDelivery,
    scheduledFor,
    useLoyaltyPoints: useLoyaltyPoints && loyaltyDiscount > 0,
    loyaltyDiscount,
    address,
    restaurant: {
      id: cartState.restaurant.id,
      name: cartState.restaurant.name,
      slug: cartState.restaurant.slug,
      avgPrepTimeMins: cartState.restaurant.avgPrepTimeMins,
      address: {
        line1: cartState.restaurant.address.line1,
        city: cartState.restaurant.address.city,
      },
      location: cartState.restaurant.location,
    },
    items: cartState.items.map((it) => ({
      foodItemId: it.foodItemId,
      name: it.name,
      isVeg: it.isVeg,
      unitPrice: it.unitPrice,
      quantity: it.quantity,
      selectedCustomizations: it.selectedCustomizations,
      specialInstructions: it.specialInstructions,
    })),
    couponCode: cartState.couponCode || null,
    pricing: finalPricing,
  };

  let rzpOrder: { orderId: string; amount: number; currency: string };
  if (canReuseSession && existingSession?.razorpayOrderId) {
    rzpOrder = {
      orderId: existingSession.razorpayOrderId,
      amount: existingSession.amountPaise,
      currency: existingSession.currency || 'INR',
    };
  } else {
    try {
      rzpOrder = await createRazorpayOrder({
        paymentRef,
        amountPaise,
        currency: 'INR',
        notes: {
          userId: req.user!.userId,
          restaurantName: cartState.restaurant.name.slice(0, 60),
          fulfillmentType,
          mode,
        },
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to create Razorpay order.',
      });
      return;
    }
  }

  const expiresAt = Date.now() + 15 * 60_000;
  upiSessions.set(paymentRef, {
    ...(existingSession || {}),
    paymentRef,
    userId: req.user!.userId,
    amount: finalPricing.grandTotal,
    amountPaise: rzpOrder.amount,
    currency: rzpOrder.currency,
    status: 'PENDING',
    gatewayMode: 'razorpay',
    paymentMode: mode,
    razorpayOrderId: rzpOrder.orderId,
    upiUri: existingSession?.upiUri || '',
    expiresAt,
    couponCode: cartState.couponCode || null,
    checkoutSnapshot,
  });

  await Store.upsertPaymentTransaction({
    paymentRef,
    userId: req.user!.userId,
    provider: 'RAZORPAY',
    mode,
    providerOrderId: rzpOrder.orderId,
    amountPaise: rzpOrder.amount,
    currency: rzpOrder.currency,
    status: 'CREATED',
    method: 'upi',
    email: userDoc?.email || req.user!.email || undefined,
    contact: userDoc?.phone || req.user!.phone || undefined,
    signatureVerified: false,
  }).catch((err) => {
    console.error('[Razorpay] Failed to store initial transaction record:', err?.message || err);
  });

  res.json({
    paymentRef,
    keyId: APP_CONFIG.razorpay.keyId, // Public Key ID only — secret stays strictly server-side
    orderId: rzpOrder.orderId,
    amount: rzpOrder.amount,
    amountRupees: finalPricing.grandTotal,
    currency: rzpOrder.currency,
    mode,
    merchantName: APP_CONFIG.upi.merchantName || 'Khao Ji',
    restaurantName: cartState.restaurant.name,
    prefill: {
      name: userDoc?.name || req.user!.name || '',
      email: userDoc?.email || req.user!.email || '',
      contact: userDoc?.phone || req.user!.phone || '',
    },
    bill: finalPricing,
    expiresAt: new Date(expiresAt).toISOString(),
  });
});

app.post('/api/payments/razorpay/verify', requireAuth, async (req: AuthedRequest, res) => {
  if (!isRazorpayConfigured()) {
    res.status(503).json({ error: 'Razorpay is not configured on the server.' });
    return;
  }

  const parsed = z
    .object({
      paymentRef: z.string().trim().min(4).max(64),
      razorpay_order_id: z.string().trim().min(6).max(80),
      razorpay_payment_id: z.string().trim().min(6).max(80),
      razorpay_signature: z.string().trim().min(16).max(256),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid verification payload.' });
    return;
  }

  const { paymentRef, razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data;
  const sess = upiSessions.get(paymentRef);

  if (!sess) {
    // Check if webhook already finalized this Razorpay order
    const existingOrder = await Store.findOrderByRazorpayOrderId(razorpay_order_id);
    if (existingOrder && (existingOrder.userId === req.user!.userId || req.user!.role === 'SUPER_ADMIN')) {
      res.json({ verified: true, order: existingOrder });
      return;
    }
    res.status(404).json({ error: 'Payment session not found or expired. Please retry checkout.' });
    return;
  }

  if (sess.userId !== req.user!.userId && req.user!.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'Not authorized to verify this payment.' });
    return;
  }

  if (sess.razorpayOrderId !== razorpay_order_id) {
    res.status(400).json({ error: 'Razorpay order ID does not match this payment session.' });
    return;
  }

  // Idempotent: if webhook or an earlier verify already confirmed this order, return it directly
  if (sess.consumedOrderId) {
    const existingOrder = await Store.getOrderById(sess.consumedOrderId);
    if (existingOrder) {
      res.json({ verified: true, order: existingOrder });
      return;
    }
  }

  // 1. Cryptographic HMAC-SHA256 signature verification (timing-safe)
  const signatureOk = verifyRazorpayCheckoutSignature(
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature
  );
  const mode: 'test' | 'live' = sess.paymentMode || getRazorpayMode() || 'test';

  if (!signatureOk) {
    await Store.upsertPaymentTransaction({
      paymentRef: sess.paymentRef,
      userId: sess.userId,
      provider: 'RAZORPAY',
      mode,
      providerOrderId: razorpay_order_id,
      providerPaymentId: razorpay_payment_id,
      amountPaise: sess.amountPaise,
      currency: sess.currency || 'INR',
      status: 'FAILED',
      verifiedVia: 'SIGNATURE',
      signatureVerified: false,
      failureReason: 'Signature verification failed',
    }).catch(() => {});
    res.status(400).json({ error: 'Payment signature verification failed. Order was NOT confirmed.' });
    return;
  }

  // 2. Server-to-server cross-check with Razorpay Payments API for status, order ID, and amount
  let details: Awaited<ReturnType<typeof fetchRazorpayPaymentDetails>> = { ok: false };
  try {
    details = await fetchRazorpayPaymentDetails(razorpay_payment_id);
  } catch {
    // Non-fatal fallback only when HMAC signature already passed; keep warning logged
    console.warn(`[Razorpay] Could not cross-check payment ${razorpay_payment_id} via API; relying on verified HMAC signature.`);
  }

  if (details.ok) {
    if (details.orderId && details.orderId !== razorpay_order_id) {
      res.status(400).json({ error: 'Payment does not belong to this Razorpay order.' });
      return;
    }
    if (typeof details.amount === 'number' && details.amount < sess.amountPaise) {
      res.status(400).json({ error: 'Paid amount is less than the expected order total.' });
      return;
    }
    if (details.status === 'failed') {
      sess.status = 'FAILED';
      sess.failureReason = details.errorDescription || 'Payment failed at bank/gateway.';
      await Store.upsertPaymentTransaction({
        paymentRef: sess.paymentRef,
        userId: sess.userId,
        provider: 'RAZORPAY',
        mode,
        providerOrderId: razorpay_order_id,
        providerPaymentId: razorpay_payment_id,
        amountPaise: sess.amountPaise,
        currency: details.currency || 'INR',
        status: 'FAILED',
        method: details.method || 'upi',
        vpa: details.vpa,
        verifiedVia: 'SIGNATURE',
        signatureVerified: true,
        failureReason: sess.failureReason,
      }).catch(() => {});
      res.status(402).json({ error: sess.failureReason });
      return;
    }
    if (details.status && !['captured', 'authorized'].includes(details.status)) {
      res.status(402).json({
        error: `Payment status is "${details.status}" — order cannot be confirmed until payment is captured.`,
      });
      return;
    }
  }

  sess.status = 'PAID';
  sess.razorpayPaymentId = razorpay_payment_id;
  sess.gatewayPaymentId = details.rrn || razorpay_payment_id;
  sess.verifiedAt = new Date().toISOString();
  sess.verifiedVia = 'SIGNATURE';

  const order = await confirmOrderFromVerifiedSession(sess, {
    verifiedVia: 'SIGNATURE',
    razorpayPaymentId: razorpay_payment_id,
    method: details.method || 'upi',
    vpa: details.vpa,
    email: details.email,
    contact: details.contact,
    paymentStatus: details.status === 'authorized' ? 'AUTHORIZED' : 'CAPTURED',
  });

  if (!order) {
    // Session had signature verified but no checkout snapshot — persist tx and ask client to call /checkout
    await Store.upsertPaymentTransaction({
      paymentRef: sess.paymentRef,
      userId: sess.userId,
      provider: 'RAZORPAY',
      mode,
      providerOrderId: razorpay_order_id,
      providerPaymentId: razorpay_payment_id,
      amountPaise: sess.amountPaise,
      currency: details.currency || 'INR',
      status: details.status === 'authorized' ? 'AUTHORIZED' : 'CAPTURED',
      method: details.method || 'upi',
      vpa: details.vpa,
      verifiedVia: 'SIGNATURE',
      signatureVerified: true,
    }).catch(() => {});
    res.json({
      verified: true,
      paymentRef: sess.paymentRef,
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      requiresOrderSubmit: true,
    });
    return;
  }

  res.json({
    verified: true,
    paymentRef: sess.paymentRef,
    razorpayOrderId: razorpay_order_id,
    razorpayPaymentId: razorpay_payment_id,
    mode,
    order,
  });
});

// List stored payment transactions (customers see only their own; Super Admin sees all)
app.get('/api/payments/transactions', requireAuth, async (req: AuthedRequest, res) => {
  const transactions =
    req.user!.role === 'SUPER_ADMIN'
      ? await Store.listAllPayments()
      : await Store.listPaymentsByUser(req.user!.userId);
  res.json({ transactions });
});

// Auto-poll payment verification status (checks Razorpay API server-side when configured)
app.get('/api/payments/status/:paymentRef', requireAuth, async (req: AuthedRequest, res) => {
  const ref = String(req.params.paymentRef || '').trim();
  const sess = upiSessions.get(ref);
  if (!sess) {
    res.status(404).json({ error: 'Payment session not found or expired.' });
    return;
  }
  if (sess.userId !== req.user!.userId && req.user!.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'Not authorized to check this payment session.' });
    return;
  }

  if (sess.status === 'PENDING' && Date.now() > sess.expiresAt) {
    sess.status = 'EXPIRED';
  }

  if (sess.status === 'PENDING' && sess.gatewayMode === 'razorpay') {
    if (sess.razorpayQrId) {
      try {
        const check = await checkRazorpayQrPayment(sess.razorpayQrId, sess.amount);
        if (check.paid) {
          sess.status = 'PAID';
          sess.gatewayPaymentId = check.paymentId;
          sess.verifiedAt = new Date().toISOString();
        }
      } catch {
        // Transient gateway poll error; client retries on next interval
      }
    }
    if (sess.status === 'PENDING' && sess.razorpayPaymentId) {
      try {
        const check = await checkRazorpayPaymentById(sess.razorpayPaymentId, sess.amount);
        if (check.paid) {
          sess.status = 'PAID';
          sess.gatewayPaymentId = check.paymentId;
          sess.verifiedAt = new Date().toISOString();
        }
      } catch {
        // Transient gateway poll error; client retries on next interval
      }
    }
  }

  res.json({
    paymentRef: sess.paymentRef,
    status: sess.status,
    amount: sess.amount,
    gatewayMode: sess.gatewayMode,
    paymentMode: sess.paymentMode || null,
    razorpayOrderId: sess.razorpayOrderId || null,
    orderId: sess.consumedOrderId || null,
    payerUpiId: sess.payerUpiId || null,
    collectRequestedAt: sess.collectRequestedAt || null,
    gatewayPaymentId: sess.gatewayPaymentId || null,
    verifiedAt: sess.verifiedAt || null,
    failureReason: sess.failureReason || null,
    expiresAt: new Date(sess.expiresAt).toISOString(),
  });
});

// Send a Razorpay UPI Collect request to the customer's entered UPI ID (gracefully falls back to QR if collect S2S isn't enabled)
app.post('/api/payments/upi-collect', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      paymentRef: z.string().trim().min(4).max(64),
      upiId: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/, 'Enter a valid UPI ID (e.g. yourname@okaxis).'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid UPI ID.' });
    return;
  }

  const sess = upiSessions.get(parsed.data.paymentRef);
  if (!sess) {
    res.status(404).json({ error: 'Payment session not found or expired.' });
    return;
  }
  if (sess.userId !== req.user!.userId && req.user!.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'Not authorized for this payment session.' });
    return;
  }
  if (sess.status !== 'PENDING' || Date.now() > sess.expiresAt) {
    res.status(400).json({ error: 'This payment session is no longer active. Generate a fresh QR.' });
    return;
  }

  sess.payerUpiId = parsed.data.upiId;

  if (isRazorpayConfigured() && sess.gatewayMode === 'razorpay') {
    try {
      const userDoc = await Store.findUserById(req.user!.userId);
      const rawPhone = String(userDoc?.phone || '').replace(/\D/g, '').slice(-10);
      const contact = rawPhone.length === 10 ? rawPhone : '9999999999';
      const email = String(userDoc?.email || req.user!.email || 'customer@khaoji.local');

      const result = await createRazorpayUpiCollect({
        paymentRef: sess.paymentRef,
        amountRupees: sess.amount,
        upiId: parsed.data.upiId,
        email,
        contact,
      });
      sess.razorpayOrderId = result.orderId;
      sess.razorpayPaymentId = result.paymentId;
      sess.collectRequestedAt = new Date().toISOString();

      res.json({
        ok: true,
        mode: 'razorpay_collect',
        payerUpiId: sess.payerUpiId,
        message: `Payment request sent to ${sess.payerUpiId}. Approve it in your UPI app — we will confirm automatically.`,
      });
      return;
    } catch (err) {
      res.json({
        ok: true,
        mode: 'qr_fallback',
        payerUpiId: sess.payerUpiId,
        message: `${err instanceof Error ? err.message : 'Collect unavailable.'} Your UPI ID is saved — scan the QR or tap Open in UPI app to pay (auto-verification stays active).`,
      });
      return;
    }
  }

  res.json({
    ok: true,
    mode: 'saved',
    payerUpiId: sess.payerUpiId,
    message: `UPI ID ${sess.payerUpiId} saved. Scan the QR or tap Open in UPI app to finish paying.`,
  });
});

// Super Admin only: confirm a pending test payment session to exercise the auto-proceed flow without paying
app.post(
  '/api/payments/admin-confirm',
  requireAuth,
  requireRole(['SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ paymentRef: z.string().trim().min(4).max(64) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment reference.' });
      return;
    }
    const sess = upiSessions.get(parsed.data.paymentRef);
    if (!sess) {
      res.status(404).json({ error: 'Payment session not found or expired.' });
      return;
    }
    if (sess.status !== 'PAID') {
      sess.status = 'PAID';
      sess.gatewayPaymentId = `ADMIN-VERIFIED-${Date.now().toString().slice(-6)}`;
      sess.verifiedAt = new Date().toISOString();
    }
    res.json({
      paymentRef: sess.paymentRef,
      status: sess.status,
      gatewayPaymentId: sess.gatewayPaymentId,
      verifiedAt: sess.verifiedAt,
    });
  }
);

// Step 2: Create order automatically once payment session is server-verified, OR via ADMIN100 (₹0), OR via COD
app.post('/api/orders/checkout', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid checkout request.',
    });
    return;
  }

  const {
    fulfillmentType,
    paymentMethod,
    utr,
    paymentRef,
    contactlessDelivery,
    useLoyaltyPoints,
    scheduledFor,
    address,
  } = parsed.data;

  if (fulfillmentType === 'DELIVERY' && !address) {
    res.status(400).json({ error: 'Please select or enter a delivery address.' });
    return;
  }

  const feeSettings = await AdminStore.getSettings();
  const isCod = paymentMethod === 'COD';

  const ownerKey = getCartOwnerKey(req);
  let cartState = await buildCartResponse(
    ownerKey,
    address?.lat,
    address?.lng,
    fulfillmentType,
    req.user!.role
  );
  if (cartState.items.length === 0 && typeof req.headers['x-guest-id'] === 'string') {
    const guestKey = `guest:${String(req.headers['x-guest-id']).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
    cartState = await buildCartResponse(
      guestKey,
      address?.lat,
      address?.lng,
      fulfillmentType,
      req.user!.role
    );
  }

  if (!cartState.restaurant || cartState.items.length === 0) {
    res.status(400).json({ error: 'Your cart is empty.' });
    return;
  }
  if (!cartState.restaurant.isOpen) {
    res.status(400).json({ error: 'This kitchen is currently closed.' });
    return;
  }
  if (fulfillmentType === 'DELIVERY' && !cartState.serviceable) {
    res.status(400).json({
      error: `Selected address is ${cartState.distanceKm} km away — outside this kitchen's ${cartState.restaurant.deliveryRadiusKm} km delivery zone.`,
    });
    return;
  }

  // Optional server-side loyalty point redemption (1 point = ₹1, capped at 20% of subtotal)
  let loyaltyDiscount = 0;
  if (useLoyaltyPoints) {
    const userDoc = await Store.findUserById(req.user!.userId);
    const available = Math.max(0, Number(userDoc?.loyaltyPoints || 0));
    const cap = Math.floor(cartState.bill.subtotal * 0.2);
    loyaltyDiscount = Math.min(available, cap);
  }
  const finalPricing =
    loyaltyDiscount > 0
      ? {
          ...cartState.bill,
          discountAmount: cartState.bill.discountAmount + loyaltyDiscount,
          grandTotal: Math.max(0, cartState.bill.grandTotal - loyaltyDiscount),
        }
      : cartState.bill;

  // Determine verified payment mode (Admin ₹0 coupon, server-verified QR session, COD, or optional legacy UTR)
  const isAdminFreeOrder =
    req.user!.role === 'SUPER_ADMIN' && finalPricing.grandTotal === 0;
  const session = paymentRef ? upiSessions.get(paymentRef) : undefined;
  const hasVerifiedSession = Boolean(
    session &&
      session.userId === req.user!.userId &&
      session.status === 'PAID' &&
      !session.consumedOrderId &&
      Math.round(session.amount) === Math.round(finalPricing.grandTotal)
  );

  let effectivePaymentMethod: 'RAZORPAY_UPI' | 'DIRECT_UPI' | 'COD' | 'ADMIN_COUPON' = paymentMethod;
  let effectivePaymentStatus: 'PENDING' | 'VERIFICATION_PENDING' | 'PAID' = 'PENDING';
  let effectiveRef: string | undefined;

  if (session?.consumedOrderId && session.userId === req.user!.userId) {
    const alreadyCreated = await Store.getOrderById(session.consumedOrderId);
    if (alreadyCreated) {
      res.status(200).json({ order: alreadyCreated, alreadyConfirmed: true });
      return;
    }
  }

  if (isAdminFreeOrder) {
    effectivePaymentMethod = 'ADMIN_COUPON';
    effectivePaymentStatus = 'PAID';
    effectiveRef = `ADMIN-COUPON-${cartState.couponCode || 'FREE'}`;
  } else if (isCod) {
    if (!feeSettings.codEnabled) {
      res.status(400).json({ error: 'Cash on Delivery is currently disabled. Please pay via UPI QR.' });
      return;
    }
    if (finalPricing.grandTotal > Number(feeSettings.codMaxOrderAmount ?? 1500)) {
      res.status(400).json({
        error: `Cash on Delivery is available up to ₹${feeSettings.codMaxOrderAmount ?? 1500}. Please pay via UPI QR.`,
      });
      return;
    }
    effectivePaymentMethod = 'COD';
    effectivePaymentStatus = 'PENDING';
  } else if (hasVerifiedSession && session) {
    effectivePaymentMethod = session.razorpayOrderId ? 'RAZORPAY_UPI' : 'DIRECT_UPI';
    effectivePaymentStatus = 'PAID';
    effectiveRef = session.razorpayPaymentId || session.gatewayPaymentId || session.paymentRef;
  } else if (utr && /^\d{12}$/.test(utr)) {
    if (!isDirectUpiConfigured()) {
      res.status(400).json({ error: 'Direct UPI is not configured.' });
      return;
    }
    if (await Store.isUtrUsed(utr)) {
      res.status(409).json({
        error: 'This 12-digit UTR reference has already been used on another order.',
      });
      return;
    }
    effectivePaymentMethod = 'DIRECT_UPI';
    effectivePaymentStatus = 'VERIFICATION_PENDING';
    effectiveRef = utr;
  } else {
    res.status(402).json({
      error:
        paymentMethod === 'ADMIN_COUPON'
          ? 'Admin free checkout requires the ADMIN100 coupon applied by a Super Admin account.'
          : 'Waiting for payment confirmation. Please scan the QR code to complete payment before placing your order.',
    });
    return;
  }

  const orderNumber =
    paymentRef && /^KJ-\d{6}-\d{3}$/.test(paymentRef)
      ? paymentRef
      : `KJ-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;

  const deliveryOtp = fulfillmentType === 'DELIVERY' ? String(crypto.randomInt(1000, 9999)) : undefined;

  const statusNote =
    effectivePaymentMethod === 'ADMIN_COUPON'
      ? `Admin coupon ${cartState.couponCode || 'ADMIN100'} applied — ₹0 order confirmed automatically.`
      : effectivePaymentMethod === 'COD'
      ? `Order placed with Cash on Delivery (₹${finalPricing.grandTotal} payable on handover).`
      : effectivePaymentStatus === 'PAID'
      ? `UPI payment automatically verified (Ref: ${effectiveRef}). Order confirmed!`
      : `UPI payment submitted (Ref: ${effectiveRef}). Awaiting verification.`;

  const order = await Store.createOrder({
    orderNumber,
    userId: req.user!.userId,
    restaurantId: cartState.restaurant.id,
    restaurantSnapshot: {
      name: cartState.restaurant.name,
      slug: cartState.restaurant.slug,
      address: `${cartState.restaurant.address.line1}, ${cartState.restaurant.address.city}`,
      phone: 'Kitchen contact',
      location: cartState.restaurant.location,
    },
    fulfillmentType,
    status: 'PLACED',
    statusHistory: [
      {
        status: 'PLACED',
        note: statusNote,
        at: new Date().toISOString(),
      },
    ],
    items: cartState.items.map((it) => ({
      foodItemId: it.foodItemId,
      name: it.name,
      isVeg: it.isVeg,
      unitPrice: it.unitPrice,
      quantity: it.quantity,
      lineTotal: it.unitPrice * it.quantity,
      customizations: it.selectedCustomizations,
      specialInstructions: it.specialInstructions,
    })),
    addressSnapshot:
      fulfillmentType === 'DELIVERY' && address
        ? {
            label: address.label,
            recipientName: address.recipientName,
            phone: address.phone,
            fullAddress: address.fullAddress,
            landmark: address.landmark,
            deliveryInstructions: address.deliveryInstructions,
            location: { type: 'Point', coordinates: [address.lng, address.lat] },
          }
        : {
            label: 'Takeaway',
            recipientName: req.user!.name,
            phone: req.user!.phone || '',
            fullAddress: `Pickup at ${cartState.restaurant.name}`,
            landmark: cartState.restaurant.address.line1,
            deliveryInstructions: '',
            location: cartState.restaurant.location,
          },
    contactlessDelivery,
    scheduledFor,
    couponCode: cartState.couponCode || undefined,
    pricing: finalPricing,
    paymentMethod: effectivePaymentMethod,
    paymentStatus: effectivePaymentStatus,
    paymentMode: effectivePaymentMethod === 'RAZORPAY_UPI' ? (session?.paymentMode || getRazorpayMode() || 'test') : undefined,
    razorpayOrderId: session?.razorpayOrderId,
    razorpayPaymentId: session?.razorpayPaymentId,
    utrReference: effectiveRef,
    deliveryOtp,
    deliveryOtpHash: deliveryOtp ? hashOtp(deliveryOtp) : undefined,
    etaMinutes: cartState.restaurant.avgPrepTimeMins + (fulfillmentType === 'DELIVERY' ? 12 : 0),
  });

  if (session && hasVerifiedSession) {
    session.consumedOrderId = order.id;
  }

  if (cartState.couponCode) {
    await Store.incrementCouponUsage(cartState.couponCode);
  }

  if (loyaltyDiscount > 0) {
    await AdminStore.adjustLoyaltyPoints(
      req.user!.userId,
      -loyaltyDiscount,
      'REDEEM',
      `Redeemed on order ${order.orderNumber}`,
      order.id
    );
  }

  // Clear user cart
  const userCart = await Store.getCart(ownerKey);
  userCart.items = [];
  userCart.restaurantId = null;
  userCart.couponCode = null;
  await Store.saveCart(userCart);

  await Store.addNotification({
    userId: req.user!.userId,
    title: `Order ${order.orderNumber} ${effectivePaymentStatus === 'PAID' ? 'confirmed' : 'received'}`,
    body:
      effectivePaymentMethod === 'ADMIN_COUPON'
        ? `Admin free order confirmed with ${cartState.couponCode || 'ADMIN100'} (₹0).`
        : effectivePaymentMethod === 'COD'
        ? `Cash on Delivery order confirmed for ₹${order.pricing.grandTotal}.`
        : effectivePaymentStatus === 'PAID'
        ? `UPI payment of ₹${order.pricing.grandTotal} verified automatically.`
        : `UPI payment submitted for ₹${order.pricing.grandTotal}. Verification pending.`,
    type: 'ORDER',
  });

  // Alert restaurant owners and super admins immediately
  await notifyUsersByRole(
    ['SUPER_ADMIN', 'RESTAURANT_OWNER'],
    effectivePaymentMethod === 'ADMIN_COUPON'
      ? `Admin Order ${order.orderNumber}`
      : effectivePaymentMethod === 'COD'
      ? `New COD Order ${order.orderNumber}`
      : `New Paid UPI Order ${order.orderNumber}`,
    effectivePaymentMethod === 'ADMIN_COUPON'
      ? `${order.restaurantSnapshot.name} · Admin coupon (${cartState.couponCode || 'ADMIN100'}) · ₹0`
      : effectivePaymentMethod === 'COD'
      ? `${order.restaurantSnapshot.name} · ₹${order.pricing.grandTotal} Cash on Delivery`
      : `${order.restaurantSnapshot.name} · ₹${order.pricing.grandTotal} · Ref ${effectiveRef}`,
    'PAYMENT',
    { orderId: order.id, orderNumber: order.orderNumber }
  );

  res.status(201).json({ order });
});

// Direct UPI — Customer submits 12-digit UTR reference for manual verification (never auto-marks PAID)
app.post('/api/orders/:id/upi-utr', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      utr: z
        .string()
        .trim()
        .regex(/^\d{12}$/, 'Enter a valid 12-digit numeric UPI UTR / reference number.'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid UTR number.' });
    return;
  }

  const order = await Store.getOrderById(req.params.id);
  if (!order || order.userId !== req.user!.userId) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (order.paymentMethod !== 'DIRECT_UPI') {
    res.status(400).json({ error: 'UTR submission is only for Direct UPI orders.' });
    return;
  }
  if (order.paymentStatus === 'PAID') {
    res.status(400).json({ error: 'This order payment is already verified.' });
    return;
  }
  if (await Store.isUtrUsed(parsed.data.utr, order.id)) {
    res.status(409).json({ error: 'This UTR reference has already been submitted on another order.' });
    return;
  }

  const updated = await Store.updateOrderStatus(
    order.id,
    order.status,
    `Customer submitted UPI UTR ${parsed.data.utr} — awaiting manual bank verification.`,
    { utrReference: parsed.data.utr, paymentStatus: 'VERIFICATION_PENDING' }
  );
  emitOrderUpdate(order.id, updated);
  res.json({ order: updated });
});

// Admin status (does not leak admin email publicly)
app.get('/api/admin/status', async (_req, res) => {
  const envManaged = isEnvAdminConfigured();
  const hasAdmin = envManaged || (await Store.hasSuperAdmin());
  res.json({
    configured: hasAdmin,
    envManaged,
    hasAdmin,
  });
});

// One-time first-run Super Admin setup/claim (auto-locks once claimed or when ADMIN_EMAIL + ADMIN_PASSWORD are set)
let adminBootstrapInFlight = false;
app.post('/api/admin/bootstrap', async (req, res) => {
  if (isEnvAdminConfigured()) {
    res.status(409).json({
      error: 'Super Admin is already configured via server secrets. Sign in with your admin email and password.',
    });
    return;
  }
  if (adminBootstrapInFlight) {
    res.status(409).json({ error: 'Admin setup is already in progress.' });
    return;
  }
  adminBootstrapInFlight = true;
  try {
    if (await Store.hasSuperAdmin()) {
      res.status(409).json({
        error: 'A Super Admin account has already been claimed. Sign in instead.',
      });
      return;
    }
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(100),
        email: z.string().trim().email(),
        password: z.string().min(8, 'Password must be at least 8 characters').max(100),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin setup details.' });
      return;
    }
    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const existing = await Store.findUserByEmail(normalizedEmail);
    if (existing) {
      res.status(409).json({
        error: 'That email is already registered as a regular account. Use a dedicated admin email.',
      });
      return;
    }
    const adminUser = await Store.createUser({
      name: parsed.data.name,
      email: normalizedEmail,
      passwordHash: hashPassword(parsed.data.password),
      role: 'SUPER_ADMIN',
      isVerified: true,
    });
    const token = signToken({
      userId: adminUser.id,
      role: adminUser.role,
      name: adminUser.name,
      email: adminUser.email,
      phone: adminUser.phone,
    });
    const { passwordHash: _ph, ...safeAdmin } = adminUser;
    res.status(201).json({ token, user: safeAdmin });
  } finally {
    adminBootstrapInFlight = false;
  }
});

// Super Admin order queue (for reviewing Direct UPI UTR payments)
app.get(
  '/api/admin/orders',
  requireAuth,
  requireRole(['SUPER_ADMIN']),
  async (_req: AuthedRequest, res) => {
    const orders = await Store.listAllOrders();
    res.json({ orders });
  }
);

// Super Admin manually confirms or rejects a Direct UPI transfer after checking bank statement
app.post(
  '/api/admin/orders/:id/verify-payment',
  requireAuth,
  requireRole(['SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ action: z.enum(['APPROVE', 'REJECT']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification action.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (parsed.data.action === 'APPROVE') {
      const updated = await Store.updateOrderStatus(
        order.id,
        'ACCEPTED',
        'Admin verified Direct UPI payment in bank statement.',
        { paymentStatus: 'PAID' }
      );
      const settings = await AdminStore.getSettings();
      const restaurant = await Store.getRestaurantById(order.restaurantId);
      const commPct =
        typeof restaurant?.commissionPercent === 'number'
          ? restaurant.commissionPercent
          : settings.defaultCommissionPercent;
      const commAmount = Math.round(((order.pricing?.subtotal || 0) * commPct) / 100);
      await AdminStore.recordLedgerEntry({
        orderId: order.id,
        orderNumber: order.orderNumber,
        type: 'CUSTOMER_PAYMENT_VERIFIED',
        direction: 'CREDIT',
        amountRupees: Number(order.pricing?.grandTotal || 0),
        reference: order.utrReference || order.orderNumber,
        note: `Direct UPI payment verified by admin for ${order.orderNumber}`,
        actorId: req.user!.userId,
      }).catch(() => {});
      if (commAmount > 0) {
        await AdminStore.recordLedgerEntry({
          orderId: order.id,
          orderNumber: order.orderNumber,
          type: 'PLATFORM_COMMISSION',
          direction: 'CREDIT',
          amountRupees: commAmount,
          reference: order.orderNumber,
          note: `Platform commission (${commPct}%) on subtotal ₹${order.pricing?.subtotal || 0}`,
          actorId: req.user!.userId,
        }).catch(() => {});
      }
      await notifyOrderChange(
        updated,
        `Payment verified for ${order.orderNumber}`,
        'Your kitchen has accepted your order.'
      );
      await notifyUsersByRole(
        ['RESTAURANT_OWNER'],
        `Paid Order Ready to Prepare: ${order.orderNumber}`,
        `${order.restaurantSnapshot.name} · ₹${order.pricing.grandTotal} verified. Start preparing now.`,
        'ORDER',
        { orderId: order.id, orderNumber: order.orderNumber }
      );
      res.json({ order: updated });
      return;
    }
    const updated = await Store.updateOrderStatus(
      order.id,
      order.status,
      'Admin could not locate matching UPI transfer — payment marked failed.',
      { paymentStatus: 'FAILED' }
    );
    await notifyOrderChange(
      updated,
      `Payment verification failed for ${order.orderNumber}`,
      'Please check your UTR reference or contact support.'
    );
    res.json({ order: updated });
  }
);

// =========================================================================
// ORDERS, REAL-TIME SSE STREAM, CANCEL, REORDER & VERIFIED REVIEWS
// =========================================================================
app.get('/api/orders', requireAuth, async (req: AuthedRequest, res) => {
  const orders = await Store.listOrdersByUser(req.user!.userId);
  res.json({ orders });
});

app.get('/api/orders/:id', requireAuth, async (req: AuthedRequest, res) => {
  const order = await Store.getOrderById(req.params.id);
  if (!order || (order.userId !== req.user!.userId && req.user!.role !== 'SUPER_ADMIN')) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const activeHandover = ['READY', 'PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(order.status);
  let deliveryOtp: string | undefined;
  if (order.fulfillmentType === 'DELIVERY' && activeHandover) {
    const sec = await Store.getOrderSecurityFields(order.id);
    deliveryOtp = sec?.deliveryOtp;
  }
  res.json({ order: { ...order, ...(deliveryOtp ? { deliveryOtp } : {}) } });
});

// Issue a short-lived HMAC-signed stream ticket so EventSource never needs a JWT in URL query params
app.post('/api/orders/:id/stream-token', requireAuth, async (req: AuthedRequest, res) => {
  const order = await Store.getOrderById(req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const allowed =
    order.userId === req.user!.userId ||
    order.deliveryPartnerUserId === req.user!.userId ||
    req.user!.role === 'SUPER_ADMIN' ||
    req.user!.role === 'RESTAURANT_OWNER';
  if (!allowed) {
    res.status(403).json({ error: 'Not authorized to subscribe to this order stream.' });
    return;
  }
  const ticket = signStreamTicket(order.id, req.user!.userId, 300);
  res.json({ ticket, uid: req.user!.userId, expiresInSeconds: 300 });
});

app.get('/api/orders/:id/stream', async (req, res) => {
  const uid = String(req.query.uid || '');
  const ticket = String(req.query.ticket || '');
  if (!verifyStreamTicket(req.params.id, uid, ticket)) {
    res.status(401).json({ error: 'Valid stream ticket required.' });
    return;
  }
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'CONNECTED', orderId: req.params.id })}\n\n`);
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 25_000);
  req.on('close', () => clearInterval(heartbeat));
  subscribeOrderEvents(req.params.id, res);
});

app.post('/api/orders/:id/cancel', requireAuth, async (req: AuthedRequest, res) => {
  const order = await Store.getOrderById(req.params.id);
  if (!order || order.userId !== req.user!.userId) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (!['PLACED', 'ACCEPTED'].includes(order.status)) {
    res.status(400).json({ error: 'Orders already in preparation cannot be cancelled.' });
    return;
  }
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 200)
      : 'Cancelled by customer';

  const wasPaid = order.paymentStatus === 'PAID';
  const nextPaymentStatus = wasPaid
    ? 'REFUND_INITIATED'
    : order.paymentStatus === 'VERIFICATION_PENDING' || order.paymentStatus === 'FAILED'
    ? order.paymentStatus
    : 'PENDING';

  const updated = await Store.updateOrderStatus(order.id, 'CANCELLED', reason, {
    cancellationReason: reason,
    paymentStatus: nextPaymentStatus,
  });

  if (wasPaid) {
    const refund = await AdminStore.createRefund({
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountRupees: Number(order.pricing?.grandTotal || 0),
      reason: `Auto-initiated on cancellation: ${reason}`,
    }).catch(() => null);
    await AdminStore.recordLedgerEntry({
      orderId: order.id,
      orderNumber: order.orderNumber,
      type: 'REFUND_INITIATED',
      direction: 'DEBIT',
      amountRupees: Number(order.pricing?.grandTotal || 0),
      reference: refund?.id || order.orderNumber,
      note: `Refund initiated for cancelled paid order ${order.orderNumber}`,
      actorId: req.user!.userId,
    }).catch(() => {});
  }

  await notifyOrderChange(
    updated,
    `Order ${order.orderNumber} cancelled`,
    wasPaid
      ? `Cancelled. Refund of ₹${order.pricing?.grandTotal || 0} has been initiated.`
      : 'Order has been cancelled.'
  );
  await notifyUsersByRole(
    ['SUPER_ADMIN', 'RESTAURANT_OWNER'],
    `Order Cancelled: ${order.orderNumber}`,
    `${order.restaurantSnapshot.name} · ${reason}${wasPaid ? ' (Refund initiated)' : ''}`,
    'ORDER',
    { orderId: order.id, orderNumber: order.orderNumber }
  );
  res.json({ order: updated });
});

app.post('/api/orders/:id/reorder', requireAuth, async (req: AuthedRequest, res) => {
  const order = await Store.getOrderById(req.params.id);
  if (!order || order.userId !== req.user!.userId) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  cart.restaurantId = order.restaurantId;
  cart.items = [];
  cart.couponCode = null;
  for (const item of order.items) {
    const live = await Store.getMenuItemById(item.foodItemId);
    if (!live || !live.isAvailable) continue;
    const price = live.discountedPrice ?? live.price;
    const delta = item.customizations.reduce((s, c) => s + (c.priceDelta || 0), 0);
    cart.items.push({
      itemKey: `${live.id}__reorder_${item.quantity}`,
      foodItemId: live.id,
      name: live.name,
      imageUrl: live.imageUrl,
      isVeg: live.isVeg,
      unitPrice: price + delta,
      quantity: item.quantity,
      selectedCustomizations: item.customizations,
      specialInstructions: item.specialInstructions,
    });
  }
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey, undefined, undefined, 'DELIVERY', req.user?.role));
});

app.post('/api/orders/:id/review', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      restaurantRating: z.number().int().min(1).max(5),
      deliveryRating: z.number().int().min(1).max(5).optional(),
      comment: z.string().trim().max(1000).default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a rating between 1 and 5 stars.' });
    return;
  }
  const order = await Store.getOrderById(req.params.id);
  if (!order || order.userId !== req.user!.userId) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (order.status !== 'DELIVERED') {
    res.status(400).json({ error: 'Only completed orders can receive a verified review.' });
    return;
  }
  const review = await Store.addReview({
    orderId: order.id,
    userId: req.user!.userId,
    userName: req.user!.name,
    restaurantId: order.restaurantId,
    restaurantRating: parsed.data.restaurantRating,
    deliveryRating: parsed.data.deliveryRating,
    comment: parsed.data.comment,
  });
  res.status(201).json({ review });
});

// =========================================================================
// NOTIFICATIONS & PARTNER ONBOARDING (PHASE 2-4 ENTRYPOINTS)
// =========================================================================
app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res) => {
  res.json({ notifications: await Store.listNotifications(req.user!.userId) });
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthedRequest, res) => {
  await Store.markAllNotificationsRead(req.user!.userId);
  res.json({ ok: true });
});

app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthedRequest, res) => {
  const ok = await OpsStore.markNotificationRead(req.user!.userId, req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/notifications/fcm-token', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z.object({ token: z.string().trim().min(10).max(512) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid FCM device token.' });
    return;
  }
  await Store.addUserFcmToken(req.user!.userId, parsed.data.token);
  res.json({ ok: true, fcmConfigured: isFcmConfigured() });
});

// =========================================================================
// RESTAURANT OWNER PORTAL (PHASE 2)
// =========================================================================
const safeImageUrlSchema = z
  .string()
  .trim()
  .refine(
    (v) => v === '' || v.startsWith('https://') || v.startsWith('/'),
    'Image URL must be an https:// URL or relative path.'
  );

async function canAccessRestaurant(req: AuthedRequest, restaurantId: string): Promise<{ ok: boolean; status?: number; error?: string; rest?: any }> {
  const rest = await Store.getRestaurantById(restaurantId);
  if (!rest) return { ok: false, status: 404, error: 'Restaurant not found.' };
  if (req.user?.role === 'SUPER_ADMIN') return { ok: true, rest };
  if (rest.ownerUserId && rest.ownerUserId === req.user?.userId) return { ok: true, rest };
  return { ok: false, status: 403, error: 'You can only manage your own approved restaurant.' };
}

app.get(
  '/api/restaurant/overview',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const [allRestaurants, allOrders] = await Promise.all([
      Store.listRestaurants({}),
      Store.listAllOrders(),
    ]);
    if (req.user!.role === 'SUPER_ADMIN') {
      res.json({ restaurants: allRestaurants, orders: allOrders });
      return;
    }
    const owned = allRestaurants.filter((r) => r.ownerUserId === req.user!.userId);
    const ownedIds = new Set(owned.map((r) => r.id));
    const orders = allOrders.filter((o) => ownedIds.has(o.restaurantId));
    res.json({ restaurants: owned, orders });
  }
);

app.patch(
  '/api/restaurant/:id/status',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ isOpen: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide isOpen boolean.' });
      return;
    }
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok || !access.rest) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const rest = access.rest;
    if (parsed.data.isOpen && req.user!.role !== 'SUPER_ADMIN' && (!rest.isApproved || rest.isBanned)) {
      res.status(403).json({
        error: rest.isBanned
          ? 'Your restaurant is suspended and cannot accept orders.'
          : 'Your restaurant must be approved by an admin before opening.',
      });
      return;
    }
    const ok = await Store.setRestaurantOpen(req.params.id, parsed.data.isOpen);
    if (!ok) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    res.json({ ok: true, isOpen: parsed.data.isOpen });
  }
);

app.get(
  '/api/restaurant/:id/analytics',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok || !access.rest) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const rest = access.rest;
    const [orders, reviews, settings, meta, menuItems] = await Promise.all([
      Store.listAllOrders(),
      Store.listRestaurantReviews(req.params.id),
      AdminStore.getSettings(),
      OpsStore.getRestaurantMeta(req.params.id),
      Store.listRestaurantMenuItems(req.params.id),
    ]);
    const commissionPercent =
      typeof rest.commissionPercent === 'number' ? rest.commissionPercent : settings.defaultCommissionPercent;
    const baseAnalytics = await OpsStore.getRestaurantAnalytics(
      req.params.id,
      orders,
      commissionPercent,
      reviews.map((r) => ({ restaurantRating: r.restaurantRating, comment: r.comment, createdAt: r.createdAt }))
    );
    const advanced = RestaurantPortalStore.computeAdvancedAnalytics(
      req.params.id,
      orders,
      menuItems.map((m) => ({ id: m.id, name: m.name })),
      rest.avgPrepTimeMins || 25
    );
    res.json({ analytics: { ...baseAnalytics, ...advanced }, meta });
  }
);

app.patch(
  '/api/restaurant/:id/settings',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        avgPrepTimeMins: z.number().int().min(5).max(180).optional(),
        minOrderAmount: z.number().min(0).max(5000).optional(),
        deliveryRadiusKm: z.number().min(1).max(30).optional(),
        packagingFee: z.number().min(0).max(200).optional(),
        contactPhone: z.string().trim().regex(/^[6-9]\d{9}$/).optional(),
        description: z.string().trim().max(400).optional(),
        offerBanner: z.string().trim().max(120).optional(),
        holidayDates: z.array(z.string().trim().max(20)).max(30).optional(),
        temporaryClosureNote: z.string().trim().max(240).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid restaurant settings.' });
      return;
    }
    const ok = await OpsStore.updateRestaurantSettings(req.params.id, parsed.data);
    if (!ok) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

app.get(
  '/api/restaurant/:id/menu',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const items = await Store.listRestaurantMenuItems(req.params.id);
    res.json({ items });
  }
);

app.post(
  '/api/restaurant/:id/menu',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(120),
        categoryName: z.string().trim().min(2).max(60).default('Main Course'),
        description: z.string().trim().max(400).default(''),
        imageUrl: safeImageUrlSchema.default(''),
        price: z.number().min(1).max(50000),
        isVeg: z.boolean().default(true),
        spiceLevel: z.enum(['Mild', 'Medium', 'Spicy', 'None']).default('Medium'),
        prepTimeMins: z.number().int().min(5).max(120).default(20),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid menu item data.' });
      return;
    }
    const item = await Store.createMenuItem({
      restaurantId: req.params.id,
      ...parsed.data,
    });
    res.status(201).json({ item });
  }
);

app.patch(
  '/api/restaurant/menu/:itemId',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const existingItem = await Store.getMenuItemById(req.params.itemId);
    if (!existingItem) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    const access = await canAccessRestaurant(req, existingItem.restaurantId);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        categoryName: z.string().trim().min(2).max(60).optional(),
        description: z.string().trim().max(400).optional(),
        imageUrl: safeImageUrlSchema.optional(),
        price: z.number().min(1).max(50000).optional(),
        isVeg: z.boolean().optional(),
        isBestseller: z.boolean().optional(),
        isAvailable: z.boolean().optional(),
        spiceLevel: z.enum(['Mild', 'Medium', 'Spicy', 'None']).optional(),
        prepTimeMins: z.number().int().min(5).max(120).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid menu item update.' });
      return;
    }
    const ok = await OpsStore.updateMenuItem(req.params.itemId, parsed.data);
    if (!ok) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

app.delete(
  '/api/restaurant/menu/:itemId',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const existingItem = await Store.getMenuItemById(req.params.itemId);
    if (!existingItem) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    const access = await canAccessRestaurant(req, existingItem.restaurantId);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const ok = await OpsStore.deleteMenuItem(req.params.itemId);
    if (!ok) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

const RESTAURANT_TRANSITIONS: Record<string, string[]> = {
  PLACED: ['ACCEPTED', 'REJECTED'],
  ACCEPTED: ['PREPARING', 'REJECTED'],
  PREPARING: ['READY'],
};

app.post(
  '/api/restaurant/orders/:id/status',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        status: z.enum(['ACCEPTED', 'PREPARING', 'READY', 'REJECTED']),
        note: z.string().trim().max(200).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status update.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const access = await canAccessRestaurant(req, order.restaurantId);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const allowed = RESTAURANT_TRANSITIONS[order.status] || [];
    if (!allowed.includes(parsed.data.status)) {
      res.status(400).json({
        error: `Cannot move order from ${order.status} to ${parsed.data.status}.`,
      });
      return;
    }
    const note =
      parsed.data.note ||
      {
        ACCEPTED: 'Restaurant accepted your order.',
        PREPARING: 'Kitchen started preparing your food.',
        READY: 'Food is packed and ready for pickup.',
        REJECTED: 'Order rejected by kitchen.',
      }[parsed.data.status];
    const updated = await Store.updateOrderStatus(order.id, parsed.data.status, note);
    await notifyOrderChange(updated, `Order ${order.orderNumber}: ${parsed.data.status}`, note);
    if (parsed.data.status === 'READY' && order.fulfillmentType === 'DELIVERY') {
      await notifyUsersByRole(
        ['DELIVERY_PARTNER'],
        `New Pickup Ready: ${order.orderNumber}`,
        `Pick up from ${order.restaurantSnapshot.name} → ${order.addressSnapshot.fullAddress}`,
        'ORDER',
        { orderId: order.id, orderNumber: order.orderNumber }
      );
    }
    res.json({ order: updated });
  }
);

// ---------------- RESTAURANT PROFILE & KYC DOCUMENTS ----------------
app.get(
  '/api/restaurant/:id/profile',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok || !access.rest) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const [meta] = await Promise.all([OpsStore.getRestaurantMeta(req.params.id)]);
    const profile = RestaurantPortalStore.getProfile(req.params.id, access.rest);
    const operating = RestaurantPortalStore.getOperatingConfig(req.params.id, access.rest.avgPrepTimeMins || 25);
    res.json({
      restaurant: access.rest,
      profile,
      meta,
      operating,
      withinOperatingHours: isWithinOperatingHours(operating),
    });
  }
);

app.patch(
  '/api/restaurant/:id/profile',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        description: z.string().trim().max(800).optional(),
        ownerName: z.string().trim().max(100).optional(),
        ownerPhone: z.string().trim().max(20).optional(),
        ownerEmail: z.string().trim().email().or(z.literal('')).optional(),
        legalBusinessName: z.string().trim().max(150).optional(),
        restaurantType: z.enum(['QSR', 'Cloud Kitchen', 'Cafe', 'Fine Dining', 'Bakery', 'Street Food']).optional(),
        logoUrl: safeImageUrlSchema.optional(),
        coverImage: safeImageUrlSchema.optional(),
        gallery: z.array(safeImageUrlSchema).max(12).optional(),
        cuisines: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
        contactPhone: z.string().trim().max(20).optional(),
        contactEmail: z.string().trim().email().or(z.literal('')).optional(),
        serviceArea: z.string().trim().max(120).optional(),
        address: z
          .object({
            line1: z.string().trim().max(200).optional(),
            landmark: z.string().trim().max(120).optional(),
            city: z.string().trim().max(80).optional(),
            state: z.string().trim().max(80).optional(),
            pincode: z.string().trim().max(10).optional(),
          })
          .optional(),
        coordinates: z
          .object({
            lat: z.number().min(-90).max(90),
            lng: z.number().min(-180).max(180),
          })
          .optional(),
        gstApplicable: z.boolean().optional(),
        gstNumber: z.string().trim().max(20).optional(),
        fssaiLicense: z.string().trim().max(20).optional(),
        panNumber: z.string().trim().max(15).optional(),
        bankAccountHolder: z.string().trim().max(100).optional(),
        bankAccountNumber: z.string().trim().max(30).optional(),
        bankIfsc: z.string().trim().max(15).optional(),
        bankName: z.string().trim().max(80).optional(),
        termsAccepted: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
      return;
    }
    const { address, ...restPatch } = parsed.data;
    const updated = RestaurantPortalStore.updateProfile(req.params.id, {
      ...restPatch,
      ...(address ? { address: address as any } : {}),
    });
    res.json({ profile: updated });
  }
);

app.post(
  '/api/restaurant/:id/documents',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        docKey: z.enum(['FSSAI', 'GST', 'PAN', 'BANK_PROOF', 'OWNERSHIP_PROOF']),
        fileName: z.string().trim().max(140).optional(),
        url: z.string().trim().max(600000).optional(),
        referenceNumber: z.string().trim().max(40).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document submission.' });
      return;
    }
    const profile = RestaurantPortalStore.upsertDocument(req.params.id, parsed.data.docKey, {
      fileName: parsed.data.fileName,
      url: parsed.data.url,
      referenceNumber: parsed.data.referenceNumber,
    });
    res.json({ profile });
  }
);

// ---------------- OPERATING HOURS & SCHEDULE ----------------
app.get(
  '/api/restaurant/:id/operating-hours',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok || !access.rest) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const operating = RestaurantPortalStore.getOperatingConfig(req.params.id, access.rest.avgPrepTimeMins || 25);
    res.json({ operating, withinOperatingHours: isWithinOperatingHours(operating) });
  }
);

app.patch(
  '/api/restaurant/:id/operating-hours',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const daySchema = z.object({
      day: z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']),
      isOff: z.boolean(),
      openTime: z.string().regex(/^\d{2}:\d{2}$/),
      closeTime: z.string().regex(/^\d{2}:\d{2}$/),
      lunchOpen: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      lunchClose: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      dinnerOpen: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      dinnerClose: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      useSplitShift: z.boolean(),
    });
    const parsed = z
      .object({
        schedule: z.array(daySchema).length(7).optional(),
        autoCloseOutsideHours: z.boolean().optional(),
        acceptScheduledOrders: z.boolean().optional(),
        isPaused: z.boolean().optional(),
        pauseReason: z.string().trim().max(200).optional(),
        pauseUntil: z.string().trim().max(40).optional(),
        holidayDates: z.array(z.string().trim().max(20)).max(60).optional(),
        festiveTimings: z
          .array(
            z.object({
              id: z.string().max(60),
              date: z.string().max(20),
              label: z.string().max(80),
              openTime: z.string().max(10),
              closeTime: z.string().max(10),
              isClosed: z.boolean(),
            })
          )
          .max(40)
          .optional(),
        estimatedPrepTimeMins: z.number().int().min(5).max(180).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid operating hours.' });
      return;
    }
    const operating = RestaurantPortalStore.updateOperatingConfig(req.params.id, parsed.data);
    res.json({ operating, withinOperatingHours: isWithinOperatingHours(operating) });
  }
);

// ---------------- MENU CATEGORIES ----------------
app.get(
  '/api/restaurant/:id/categories',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const items = await Store.listRestaurantMenuItems(req.params.id);
    const categories = RestaurantPortalStore.listCategories(
      req.params.id,
      items.map((i) => i.categoryName).filter(Boolean)
    );
    res.json({ categories });
  }
);

app.post(
  '/api/restaurant/:id/categories',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(60),
        description: z.string().trim().max(240).optional(),
        imageUrl: safeImageUrlSchema.optional(),
        isActive: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category.' });
      return;
    }
    try {
      const category = RestaurantPortalStore.createCategory(req.params.id, parsed.data);
      res.status(201).json({ category });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Category exists.' });
    }
  }
);

app.patch(
  '/api/restaurant/:id/categories/:catId',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(60).optional(),
        description: z.string().trim().max(240).optional(),
        imageUrl: safeImageUrlSchema.optional(),
        isActive: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid category update.' });
      return;
    }
    const category = RestaurantPortalStore.updateCategory(req.params.id, req.params.catId, parsed.data);
    if (!category) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    res.json({ category });
  }
);

app.delete(
  '/api/restaurant/:id/categories/:catId',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const ok = RestaurantPortalStore.deleteCategory(req.params.id, req.params.catId);
    if (!ok) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

app.post(
  '/api/restaurant/:id/categories/reorder',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z.object({ orderedIds: z.array(z.string()).max(100) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide orderedIds array.' });
      return;
    }
    const categories = RestaurantPortalStore.reorderCategories(req.params.id, parsed.data.orderedIds);
    res.json({ categories });
  }
);

// ---------------- EXTENDED MENU ITEMS, CUSTOMIZATIONS & BULK OPS ----------------
app.get(
  '/api/restaurant/:id/menu-extended',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const items = await Store.listRestaurantMenuItems(req.params.id);
    const extMap = RestaurantPortalStore.getAllItemExts();
    const enriched = items.map((item) => ({
      ...item,
      ext: extMap[item.id] || RestaurantPortalStore.getItemExt(item.id),
    }));
    res.json({ items: enriched });
  }
);

app.patch(
  '/api/restaurant/menu/:itemId/extended',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const existingItem = await Store.getMenuItemById(req.params.itemId);
    if (!existingItem) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    const access = await canAccessRestaurant(req, existingItem.restaurantId);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        discountedPrice: z.number().min(0).max(50000).optional(),
        isRecommended: z.boolean().optional(),
        taxPercent: z.number().min(0).max(28).optional(),
        packagingCharge: z.number().min(0).max(200).optional(),
        servingSize: z.string().trim().max(60).optional(),
        portionInfo: z.string().trim().max(80).optional(),
        ingredients: z.string().trim().max(400).optional(),
        allergens: z.string().trim().max(240).optional(),
        nutrition: z
          .object({
            calories: z.number().min(0).max(10000).optional(),
            protein: z.string().max(30).optional(),
            carbs: z.string().max(30).optional(),
            fat: z.string().max(30).optional(),
          })
          .optional(),
        tags: z.array(z.string().trim().max(30)).max(12).optional(),
        station: z.enum(['TANDOOR', 'CURRY', 'BIRYANI', 'CHINESE', 'BEVERAGE', 'DESSERT', 'PACKING']).optional(),
        stockQty: z.number().int().min(0).max(100000).nullable().optional(),
        lowStockThreshold: z.number().int().min(0).max(1000).optional(),
        tempDisabledUntil: z.string().max(40).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid extended item data.' });
      return;
    }
    const prev = RestaurantPortalStore.getItemExt(req.params.itemId);
    const ext = RestaurantPortalStore.setItemExt(req.params.itemId, parsed.data);
    if (typeof parsed.data.stockQty === 'number' && parsed.data.stockQty !== prev.stockQty) {
      RestaurantPortalStore.addStockLog(
        existingItem.restaurantId,
        'ITEM',
        existingItem.id,
        existingItem.name,
        parsed.data.stockQty - (prev.stockQty ?? 0),
        parsed.data.stockQty === 0 ? 'Out of stock (auto-disabled)' : 'Stock updated',
        req.user?.name || 'owner'
      );
      if (parsed.data.stockQty === 0) {
        await OpsStore.updateMenuItem(existingItem.id, { isAvailable: false });
      }
    }
    res.json({ ext });
  }
);

app.patch(
  '/api/restaurant/menu/:itemId/customizations',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const existingItem = await Store.getMenuItemById(req.params.itemId);
    if (!existingItem) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    const access = await canAccessRestaurant(req, existingItem.restaurantId);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        customizations: z
          .array(
            z.object({
              id: z.string().max(60),
              name: z.string().trim().min(1).max(80),
              type: z.enum(['SINGLE', 'MULTI']),
              isRequired: z.boolean(),
              minSelect: z.number().int().min(0).max(20).optional(),
              maxSelect: z.number().int().min(1).max(20),
              options: z
                .array(
                  z.object({
                    label: z.string().trim().min(1).max(80),
                    priceDelta: z.number().min(0).max(5000),
                    isVeg: z.boolean().default(true),
                    isEnabled: z.boolean().optional(),
                  })
                )
                .max(30),
            })
          )
          .max(20),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customization groups.' });
      return;
    }
    RestaurantPortalStore.updateItemCustomizations(req.params.itemId, parsed.data.customizations);
    res.json({ ok: true, customizations: parsed.data.customizations });
  }
);

app.post(
  '/api/restaurant/:id/menu/bulk',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        action: z.enum(['AVAILABILITY', 'CATEGORY', 'PRICE_PERCENT', 'PRICE_FLAT', 'DUPLICATE', 'IMPORT']),
        itemIds: z.array(z.string()).max(200).optional(),
        isAvailable: z.boolean().optional(),
        categoryName: z.string().trim().min(2).max(60).optional(),
        amount: z.number().min(-90).max(5000).optional(),
        rows: z
          .array(
            z.object({
              name: z.string().trim().min(2).max(120),
              categoryName: z.string().trim().min(2).max(60).default('Main Course'),
              price: z.number().min(1).max(50000),
              isVeg: z.boolean().default(true),
              description: z.string().trim().max(400).default(''),
              spiceLevel: z.enum(['Mild', 'Medium', 'Spicy', 'None']).default('Medium'),
              prepTimeMins: z.number().int().min(5).max(120).default(20),
            })
          )
          .max(100)
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bulk operation.' });
      return;
    }
    const { action, itemIds = [], isAvailable, categoryName, amount = 0, rows = [] } = parsed.data;
    let affected = 0;

    if (action === 'IMPORT') {
      for (const row of rows) {
        await Store.createMenuItem({
          restaurantId: req.params.id,
          name: row.name,
          categoryName: row.categoryName,
          description: row.description,
          imageUrl: '',
          price: Math.round(row.price),
          isVeg: row.isVeg,
          spiceLevel: row.spiceLevel,
          prepTimeMins: row.prepTimeMins,
        });
        affected += 1;
      }
      res.json({ ok: true, affected });
      return;
    }

    const myItems = await Store.listRestaurantMenuItems(req.params.id);
    const allowedSet = new Set(myItems.map((i) => i.id));
    const targetItems = myItems.filter((i) => itemIds.includes(i.id) && allowedSet.has(i.id));

    for (const item of targetItems) {
      if (action === 'AVAILABILITY' && typeof isAvailable === 'boolean') {
        await OpsStore.updateMenuItem(item.id, { isAvailable });
        affected += 1;
      } else if (action === 'CATEGORY' && categoryName) {
        await OpsStore.updateMenuItem(item.id, { categoryName });
        affected += 1;
      } else if (action === 'PRICE_PERCENT') {
        const nextPrice = Math.max(1, Math.round(item.price * (1 + amount / 100)));
        await OpsStore.updateMenuItem(item.id, { price: nextPrice });
        affected += 1;
      } else if (action === 'PRICE_FLAT') {
        const nextPrice = Math.max(1, Math.round(item.price + amount));
        await OpsStore.updateMenuItem(item.id, { price: nextPrice });
        affected += 1;
      } else if (action === 'DUPLICATE') {
        await Store.createMenuItem({
          restaurantId: req.params.id,
          name: `${item.name} (Copy)`,
          categoryName: item.categoryName || 'Main Course',
          description: item.description || '',
          imageUrl: item.imageUrl || '',
          price: item.price,
          isVeg: item.isVeg,
          spiceLevel: item.spiceLevel || 'Medium',
          prepTimeMins: item.prepTimeMins || 20,
        });
        affected += 1;
      }
    }
    res.json({ ok: true, affected });
  }
);

// ---------------- INVENTORY, INGREDIENTS & STOCK LOGS ----------------
app.get(
  '/api/restaurant/:id/inventory',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const items = await Store.listRestaurantMenuItems(req.params.id);
    const ingredients = RestaurantPortalStore.listIngredients(req.params.id);
    const logs = RestaurantPortalStore.listStockLogs(req.params.id);
    const lowStockItems = items
      .map((item) => ({ item, ext: RestaurantPortalStore.getItemExt(item.id) }))
      .filter(({ ext }) => ext.stockQty !== null && ext.stockQty <= ext.lowStockThreshold)
      .map(({ item, ext }) => ({ id: item.id, name: item.name, stockQty: ext.stockQty, threshold: ext.lowStockThreshold }));
    const lowStockIngredients = ingredients.filter((i) => i.currentStock <= i.minStock);
    res.json({ ingredients, logs, lowStockItems, lowStockIngredients });
  }
);

app.post(
  '/api/restaurant/:id/ingredients',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(80),
        unit: z.string().trim().min(1).max(20).default('kg'),
        currentStock: z.number().min(0).max(100000),
        minStock: z.number().min(0).max(100000).default(2),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ingredient.' });
      return;
    }
    const ingredient = RestaurantPortalStore.createIngredient(req.params.id, parsed.data);
    res.status(201).json({ ingredient });
  }
);

app.post(
  '/api/restaurant/:id/ingredients/:ingId/adjust',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        action: z.enum(['RESTOCK', 'CONSUME', 'WASTAGE', 'SET']),
        qty: z.number().min(0).max(100000),
        reason: z.string().trim().max(160).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid stock adjustment.' });
      return;
    }
    const updated = RestaurantPortalStore.adjustIngredient(
      req.params.id,
      req.params.ingId,
      parsed.data.action,
      parsed.data.qty,
      parsed.data.reason,
      req.user?.name || 'owner'
    );
    if (!updated) {
      res.status(404).json({ error: 'Ingredient not found.' });
      return;
    }
    res.json({ ingredient: updated });
  }
);

app.delete(
  '/api/restaurant/:id/ingredients/:ingId',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const ok = RestaurantPortalStore.deleteIngredient(req.params.id, req.params.ingId);
    if (!ok) {
      res.status(404).json({ error: 'Ingredient not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

// ---------------- KDS, ORDER META & DELIVERY PARTNER COORDINATION ----------------
app.get(
  '/api/restaurant/:id/kds',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok || !access.rest) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const allOrders = await Store.listAllOrders();
    const myOrders = allOrders.filter((o) => o.restaurantId === req.params.id);
    const metaMap = RestaurantPortalStore.getKdsMetaMap(myOrders.map((o) => o.id));
    const staff = RestaurantPortalStore.listKitchenStaff(req.params.id);
    const extMap = RestaurantPortalStore.getAllItemExts();
    const itemStations: Record<string, string> = {};
    for (const [k, v] of Object.entries(extMap)) itemStations[k] = v.station;
    res.json({ orders: myOrders, metaMap, staff, itemStations });
  }
);

app.patch(
  '/api/restaurant/orders/:orderId/kds',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const order = await Store.getOrderById(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const access = await canAccessRestaurant(req, order.restaurantId);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        priority: z.boolean().optional(),
        estimatedPrepMins: z.number().int().min(5).max(180).optional(),
        assignedStaff: z.string().trim().max(80).optional(),
        sentToKitchen: z.boolean().optional(),
        confirmHandover: z.boolean().optional(),
        itemPreparedMap: z.record(z.string(), z.boolean()).optional(),
        reportDeliveryDelay: z.boolean().optional(),
        reportMissingRider: z.boolean().optional(),
        deliveryIssueNote: z.string().trim().max(300).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid kitchen update.' });
      return;
    }
    const meta = RestaurantPortalStore.updateKdsMeta(order.id, {
      ...(parsed.data.priority !== undefined ? { priority: parsed.data.priority } : {}),
      ...(parsed.data.estimatedPrepMins !== undefined ? { estimatedPrepMins: parsed.data.estimatedPrepMins } : {}),
      ...(parsed.data.assignedStaff !== undefined ? { assignedStaff: parsed.data.assignedStaff } : {}),
      ...(parsed.data.itemPreparedMap ? { itemPreparedMap: parsed.data.itemPreparedMap } : {}),
      ...(parsed.data.sentToKitchen ? { sentToKitchenAt: new Date().toISOString() } : {}),
      ...(parsed.data.confirmHandover ? { handedOverAt: new Date().toISOString() } : {}),
      ...(parsed.data.reportDeliveryDelay ? { deliveryDelayReported: true } : {}),
      ...(parsed.data.reportMissingRider ? { missingRiderReported: true } : {}),
      ...(parsed.data.deliveryIssueNote !== undefined ? { deliveryIssueNote: parsed.data.deliveryIssueNote } : {}),
    });

    if (parsed.data.reportDeliveryDelay || parsed.data.reportMissingRider) {
      await AdminStore.createTicket({
        userId: req.user!.userId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        reporterRole: 'RESTAURANT',
        reporterName: order.restaurantSnapshot.name,
        reporterContact: order.restaurantSnapshot.phone,
        category: 'DELIVERY_DELAY',
        subject: parsed.data.reportMissingRider
          ? `Missing rider for ${order.orderNumber}`
          : `Delivery partner delay on ${order.orderNumber}`,
        description: parsed.data.deliveryIssueNote || 'Escalated from Restaurant Dashboard.',
      });
    }
    res.json({ meta });
  }
);

app.put(
  '/api/restaurant/:id/kitchen-staff',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z.object({ staff: z.array(z.string().trim().min(1).max(60)).max(30) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide staff array.' });
      return;
    }
    const staff = RestaurantPortalStore.setKitchenStaff(req.params.id, parsed.data.staff);
    res.json({ staff });
  }
);

app.post(
  '/api/restaurant/orders/:orderId/support',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const order = await Store.getOrderById(req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const access = await canAccessRestaurant(req, order.restaurantId);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        subject: z.string().trim().min(3).max(120),
        description: z.string().trim().min(5).max(800),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter subject and description.' });
      return;
    }
    const ticket = await AdminStore.createTicket({
      userId: req.user!.userId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      reporterRole: 'RESTAURANT',
      reporterName: order.restaurantSnapshot.name,
      reporterContact: order.restaurantSnapshot.phone,
      category: 'ORDER_ISSUE',
      subject: parsed.data.subject,
      description: parsed.data.description,
    });
    res.status(201).json({ ticket });
  }
);

// ---------------- RESTAURANT OFFERS & DISCOUNTS ----------------
app.get(
  '/api/restaurant/:id/offers',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    res.json({ offers: RestaurantPortalStore.listOffers(req.params.id) });
  }
);

app.post(
  '/api/restaurant/:id/offers',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        code: z.string().trim().min(3).max(24),
        title: z.string().trim().min(2).max(100),
        description: z.string().trim().max(300).default(''),
        offerType: z.enum([
          'PERCENTAGE',
          'FLAT',
          'BOGO',
          'ITEM_DISCOUNT',
          'CATEGORY_DISCOUNT',
          'COMBO',
          'FREE_ITEM',
          'TIME_BASED',
          'FIRST_ORDER',
          'REPEAT_CUSTOMER',
        ]),
        discountValue: z.number().min(0).max(5000),
        minOrderAmount: z.number().min(0).max(50000).default(0),
        maxDiscountAmount: z.number().min(0).max(50000).default(0),
        targetItemName: z.string().trim().max(120).optional(),
        targetCategory: z.string().trim().max(60).optional(),
        freeItemName: z.string().trim().max(120).optional(),
        timeWindow: z.string().trim().max(40).optional(),
        startDate: z.string().trim().max(20),
        endDate: z.string().trim().max(20),
        usageLimit: z.number().int().min(0).max(1000000).default(0),
        isActive: z.boolean().default(true),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid offer details.' });
      return;
    }
    const offer = RestaurantPortalStore.createOffer(req.params.id, parsed.data);
    res.status(201).json({ offer });
  }
);

app.patch(
  '/api/restaurant/:id/offers/:offerId',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        title: z.string().trim().min(2).max(100).optional(),
        isActive: z.boolean().optional(),
        usageLimit: z.number().int().min(0).max(1000000).optional(),
        endDate: z.string().trim().max(20).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid offer update.' });
      return;
    }
    const offer = RestaurantPortalStore.updateOffer(req.params.id, req.params.offerId, parsed.data);
    if (!offer) {
      res.status(404).json({ error: 'Offer not found.' });
      return;
    }
    res.json({ offer });
  }
);

app.delete(
  '/api/restaurant/:id/offers/:offerId',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const ok = RestaurantPortalStore.deleteOffer(req.params.id, req.params.offerId);
    if (!ok) {
      res.status(404).json({ error: 'Offer not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

// ---------------- MARKETING CAMPAIGNS & VISIBILITY ----------------
app.get(
  '/api/restaurant/:id/marketing',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const allOrders = await Store.listAllOrders();
    const myOrders = allOrders.filter(
      (o) => o.restaurantId === req.params.id && !['CANCELLED', 'REJECTED'].includes(o.status)
    );
    const campaigns = RestaurantPortalStore.listCampaigns(req.params.id);
    const funnel = RestaurantPortalStore.getFunnelMetrics(req.params.id, myOrders.length);
    res.json({ campaigns, funnel });
  }
);

app.post(
  '/api/restaurant/:id/marketing/campaigns',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        type: z.enum([
          'SPONSORED_LISTING',
          'FEATURED_RESTAURANT',
          'PROMO_BANNER',
          'SPECIAL_MENU',
          'BESTSELLER_PROMO',
          'DISCOUNT_CAMPAIGN',
        ]),
        title: z.string().trim().min(2).max(100),
        budget: z.number().min(0).max(500000),
        startDate: z.string().trim().max(20),
        endDate: z.string().trim().max(20),
        bannerText: z.string().trim().max(160).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid campaign details.' });
      return;
    }
    const campaign = RestaurantPortalStore.createCampaign(req.params.id, parsed.data);
    res.status(201).json({ campaign });
  }
);

app.patch(
  '/api/restaurant/:id/marketing/campaigns/:cmpId',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z
      .object({
        status: z.enum(['REQUESTED', 'ACTIVE', 'PAUSED', 'ENDED']),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid campaign status.' });
      return;
    }
    if (parsed.data.status === 'ACTIVE' && req.user!.role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Only Super Admin can activate paid promotional campaigns.' });
      return;
    }
    const campaign = RestaurantPortalStore.updateCampaignStatus(req.params.id, req.params.cmpId, parsed.data.status);
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    res.json({ campaign });
  }
);

// ---------------- CUSTOMER REVIEWS (REPLIES & REPORTS) ----------------
app.get(
  '/api/restaurant/:id/reviews',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const reviews = await Store.listRestaurantReviews(req.params.id);
    const enriched = reviews.map((r) => {
      const meta = RestaurantPortalStore.getReviewMeta(r.id);
      return {
        ...r,
        ownerReply: meta?.ownerReply || '',
        repliedAt: meta?.repliedAt || '',
        reported: Boolean(meta?.reported),
        reportReason: meta?.reportReason || '',
      };
    });
    res.json({ reviews: enriched });
  }
);

app.post(
  '/api/restaurant/:id/reviews/:reviewId/reply',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z.object({ reply: z.string().trim().min(2).max(500) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Reply must be at least 2 characters.' });
      return;
    }
    const meta = RestaurantPortalStore.replyToReview(req.params.reviewId, parsed.data.reply, req.user?.name || 'Restaurant');
    res.json({ meta });
  }
);

app.post(
  '/api/restaurant/:id/reviews/:reviewId/report',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const access = await canAccessRestaurant(req, req.params.id);
    if (!access.ok || !access.rest) {
      res.status(access.status || 403).json({ error: access.error || 'Forbidden' });
      return;
    }
    const parsed = z.object({ reason: z.string().trim().min(5).max(300) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a clear reason for reporting this review.' });
      return;
    }
    const meta = RestaurantPortalStore.reportReview(req.params.reviewId, parsed.data.reason);
    await AdminStore.createTicket({
      userId: req.user!.userId,
      reporterRole: 'RESTAURANT',
      reporterName: access.rest.name,
      reporterContact: access.rest.contactPhone,
      category: 'APP_ISSUE',
      subject: `Reported review on ${access.rest.name}`,
      description: `Review ID: ${req.params.reviewId} — ${parsed.data.reason}`,
    });
    res.json({ meta });
  }
);

// =========================================================================
// DELIVERY PARTNER PORTAL (PHASE 3)
// =========================================================================
app.get(
  '/api/delivery/overview',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const [online, allOrders, ext, settings, actor] = await Promise.all([
      Store.isPartnerOnline(req.user!.userId),
      Store.listAllOrders(),
      OpsStore.getDeliveryExt(req.user!.userId),
      AdminStore.getSettings(),
      Store.findUserById(req.user!.userId),
    ]);
    const portalProfile = DeliveryPortalStore.getProfile(req.user!.userId, ext);
    const effectiveMode = online
      ? portalProfile.availabilityMode === 'PAUSED'
        ? 'PAUSED'
        : 'ONLINE'
      : 'OFFLINE';

    const rejectedIds = new Set(OpsStore.getPartnerRejectedOrderIds(req.user!.userId));
    const available =
      effectiveMode === 'ONLINE' && !actor?.isSuspended
        ? allOrders
            .filter(
              (o) =>
                o.fulfillmentType === 'DELIVERY' &&
                o.status === 'READY' &&
                !o.deliveryPartnerUserId &&
                !rejectedIds.has(o.id)
            )
            .map((o) => ({
              ...o,
              distanceKm: haversineKm(
                o.restaurantSnapshot?.location?.coordinates,
                o.addressSnapshot?.location?.coordinates
              ),
              estimatedPayout: DeliveryPortalStore.computeOrderPayout(
                o,
                Number(settings.deliveryPartnerPayoutMin || 25)
              ),
            }))
        : [];
    const active = allOrders
      .filter(
        (o) =>
          ['PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status) &&
          (req.user!.role === 'SUPER_ADMIN' || !o.deliveryPartnerUserId || o.deliveryPartnerUserId === req.user!.userId)
      )
      .map((o) => ({
        ...o,
        checkpoint: DeliveryPortalStore.getCheckpoint(o.id),
        distanceKm: haversineKm(
          o.restaurantSnapshot?.location?.coordinates,
          o.addressSnapshot?.location?.coordinates
        ),
        estimatedPayout: DeliveryPortalStore.computeOrderPayout(
          o,
          Number(settings.deliveryPartnerPayoutMin || 25)
        ),
      }));
    const completed = allOrders.filter(
      (o) =>
        o.status === 'DELIVERED' &&
        (req.user!.role === 'SUPER_ADMIN' || !o.deliveryPartnerUserId || o.deliveryPartnerUserId === req.user!.userId)
    );
    const cancelled = allOrders.filter(
      (o) =>
        o.status === 'CANCELLED' &&
        o.deliveryPartnerUserId === req.user!.userId
    );

    const minPayout = Number(settings.deliveryPartnerPayoutMin || 25);
    const earnings = DeliveryPortalStore.computeEarningsSummary(
      req.user!.userId,
      completed,
      ext,
      minPayout
    );
    const batchSequence = DeliveryPortalStore.optimizeBatchSequence(active);
    const rules = DeliveryPortalStore.getRules();
    const { incentives, badges } = DeliveryPortalStore.computeIncentivesAndBadges(completed);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const todayCompletedCount = completed.filter(
      (o) => new Date(o.updatedAt || o.createdAt).getTime() >= todayStart
    ).length;
    const todayCancelledCount = cancelled.filter(
      (o) => new Date(o.updatedAt || o.createdAt).getTime() >= todayStart
    ).length;
    const workingMinsLive =
      portalProfile.workingHoursTodayMins +
      (portalProfile.onlineSinceMs ? Math.max(0, Math.round((Date.now() - portalProfile.onlineSinceMs) / 60000)) : 0);

    res.json({
      online,
      availabilityMode: effectiveMode,
      isSuspended: Boolean(actor?.isSuspended),
      available,
      active,
      completed,
      cancelled,
      batchSequence,
      todayCompletedCount,
      todayCancelledCount,
      workingHoursTodayMins: workingMinsLive,
      totalEarnings: earnings.lifetime,
      todayEarnings: earnings.today,
      weekEarnings: earnings.weekly,
      monthEarnings: earnings.monthly,
      incentives: earnings.bonuses,
      penalties: earnings.penalties,
      codCollected: earnings.codCollected,
      pendingPayments: earnings.walletPending,
      earningsSummary: earnings,
      rules,
      incentiveProgress: incentives.slice(0, 4),
      badges,
      profile: ext,
      extendedProfile: portalProfile,
    });
  }
);

app.patch(
  '/api/delivery/availability',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ online: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide online boolean.' });
      return;
    }
    if (parsed.data.online && req.user!.role !== 'SUPER_ADMIN') {
      const actor = await Store.findUserById(req.user!.userId);
      if (actor?.isSuspended) {
        res.status(403).json({ error: 'Your delivery partner account is suspended.' });
        return;
      }
    }
    const online = await Store.setPartnerOnline(req.user!.userId, parsed.data.online);
    res.json({ online });
  }
);

app.get(
  '/api/delivery/profile',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const profile = await OpsStore.getDeliveryExt(req.user!.userId);
    res.json({ profile });
  }
);

app.patch(
  '/api/delivery/profile',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        dob: z.string().trim().max(20).optional(),
        residentialAddress: z.string().trim().max(200).optional(),
        city: z.string().trim().max(80).optional(),
        pincode: z.string().trim().regex(/^\d{6}$/).optional(),
        drivingLicenseNumber: z.string().trim().max(40).optional(),
        panNumber: z.string().trim().max(20).optional(),
        bankAccountMasked: z.string().trim().max(40).optional(),
        ifscCode: z.string().trim().max(20).optional(),
        emergencyContact: z.string().trim().max(20).optional(),
        vehicleType: z.enum(['BIKE', 'SCOOTER', 'EV', 'CYCLE']).optional(),
        vehicleNumber: z.string().trim().max(30).optional(),
        area: z.string().trim().max(120).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
      return;
    }
    const profile = await OpsStore.updateDeliveryExt(req.user!.userId, parsed.data);
    res.json({ profile });
  }
);

app.post(
  '/api/delivery/orders/:id/accept',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const actor = await Store.findUserById(req.user!.userId);
    if (actor?.isSuspended) {
      res.status(403).json({ error: 'Your delivery partner account is currently suspended.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (order.status !== 'READY' || order.fulfillmentType !== 'DELIVERY') {
      res.status(400).json({ error: 'This order is not ready for delivery pickup.' });
      return;
    }
    if (order.deliveryPartnerUserId && order.deliveryPartnerUserId !== req.user!.userId) {
      res.status(409).json({ error: 'This delivery order has already been accepted by another partner.' });
      return;
    }
    const updated = await Store.updateOrderStatus(
      order.id,
      'PARTNER_ASSIGNED',
      `Delivery partner ${req.user!.name} accepted the delivery.`,
      { deliveryPartnerUserId: req.user!.userId }
    );
    await notifyOrderChange(
      updated,
      `Partner assigned for ${order.orderNumber}`,
      `${req.user!.name} is heading to the kitchen.`
    );
    await notifyUsersByRole(
      ['RESTAURANT_OWNER', 'SUPER_ADMIN'],
      `Rider Assigned: ${order.orderNumber}`,
      `${req.user!.name} accepted pickup for ${order.restaurantSnapshot.name}.`,
      'ORDER',
      { orderId: order.id, orderNumber: order.orderNumber }
    );
    res.json({ order: updated });
  }
);

app.post(
  '/api/delivery/orders/:id/reject',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    OpsStore.recordPartnerRejection(req.user!.userId, req.params.id);
    res.json({ ok: true, message: 'Delivery request declined. It remains available to other online partners.' });
  }
);

app.post(
  '/api/delivery/orders/:id/issue',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        issueType: z.enum(['CUSTOMER_UNAVAILABLE', 'WRONG_ADDRESS', 'RESTAURANT_DELAY', 'ACCIDENT_OR_BREAKDOWN', 'OTHER']),
        description: z.string().trim().min(5).max(500),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide an issue type and short description.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const ticket = await AdminStore.createTicket({
      userId: req.user!.userId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      reporterRole: 'DELIVERY',
      reporterName: req.user!.name,
      reporterContact: req.user!.email || req.user!.phone || '',
      category: 'DELIVERY_DELAY',
      subject: `Delivery issue (${parsed.data.issueType.replace(/_/g, ' ')}) on ${order.orderNumber}`,
      description: parsed.data.description,
    });
    await OpsStore.setTicketMeta(ticket.id, { priority: 'HIGH', escalated: true });
    await notifyUsersByRole(
      ['SUPER_ADMIN'],
      `Urgent Delivery Issue: ${order.orderNumber}`,
      `${req.user!.name} reported ${parsed.data.issueType.replace(/_/g, ' ')}: ${parsed.data.description}`,
      'SYSTEM',
      { orderId: order.id, ticketId: ticket.id }
    );
    res.status(201).json({ ticket });
  }
);

const DELIVERY_TRANSITIONS: Record<string, string[]> = {
  PARTNER_ASSIGNED: ['PICKED_UP'],
  PICKED_UP: ['ON_THE_WAY'],
  ON_THE_WAY: ['DELIVERED'],
};

app.post(
  '/api/delivery/orders/:id/status',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        status: z.enum(['PICKED_UP', 'ON_THE_WAY', 'DELIVERED']),
        deliveryOtp: z.string().trim().regex(/^\d{4}$/).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid delivery status update.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const allowed = DELIVERY_TRANSITIONS[order.status] || [];
    if (!allowed.includes(parsed.data.status)) {
      res.status(400).json({
        error: `Cannot move delivery order from ${order.status} to ${parsed.data.status}.`,
      });
      return;
    }

    // Verify customer handover 4-digit OTP for delivery orders (Super Admin can override)
    if (
      parsed.data.status === 'DELIVERED' &&
      order.fulfillmentType === 'DELIVERY' &&
      req.user!.role !== 'SUPER_ADMIN'
    ) {
      const sec = await Store.getOrderSecurityFields(order.id);
      if (sec?.deliveryOtpHash) {
        if (!parsed.data.deliveryOtp) {
          res.status(400).json({
            error: 'Ask the customer for their 4-digit Delivery Handover OTP to complete delivery.',
            code: 'DELIVERY_OTP_REQUIRED',
          });
          return;
        }
        const expected = Buffer.from(sec.deliveryOtpHash, 'hex');
        const actual = Buffer.from(hashOtp(parsed.data.deliveryOtp), 'hex');
        if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
          res.status(400).json({ error: 'Incorrect 4-digit Delivery OTP. Please re-check with the customer.' });
          return;
        }
      }
    }

    if (typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number') {
      await Store.recordOrderDriverLocation(order.id, req.user!.userId, parsed.data.lat, parsed.data.lng);
    }
    const noteMap: Record<string, string> = {
      PICKED_UP: 'Order picked up from kitchen.',
      ON_THE_WAY: 'Delivery partner is on the way to your location.',
      DELIVERED: 'Order delivered successfully.',
    };
    const extra: Record<string, unknown> = {};
    if (parsed.data.status === 'DELIVERED' && order.paymentMethod === 'COD') {
      extra.paymentStatus = 'PAID';
    }
    const updated = await Store.updateOrderStatus(
      order.id,
      parsed.data.status,
      noteMap[parsed.data.status],
      extra
    );
    if (parsed.data.status === 'DELIVERED' && updated) {
      await AdminStore.rewardOrderDelivered(updated).catch(() => {});
      const settings = await AdminStore.getSettings();
      const riderPayout = Math.max(
        Number(settings.deliveryPartnerPayoutMin || 30),
        Math.round(Number(order.pricing?.deliveryFee || 0))
      );
      await AdminStore.recordLedgerEntry({
        orderId: order.id,
        orderNumber: order.orderNumber,
        type: 'DELIVERY_EARNING',
        direction: 'DEBIT',
        amountRupees: riderPayout,
        reference: order.orderNumber,
        note: `Delivery partner earning credited for ${order.orderNumber}`,
        actorId: req.user!.userId,
      }).catch(() => {});
      if (order.paymentMethod === 'COD') {
        await AdminStore.recordLedgerEntry({
          orderId: order.id,
          orderNumber: order.orderNumber,
          type: 'COD_COLLECTED',
          direction: 'CREDIT',
          amountRupees: Number(order.pricing?.grandTotal || 0),
          reference: order.orderNumber,
          note: `Cash on Delivery collected by partner for ${order.orderNumber}`,
          actorId: req.user!.userId,
        }).catch(() => {});
      }
    }
    await notifyOrderChange(
      updated,
      `Order ${order.orderNumber}: ${parsed.data.status.replace(/_/g, ' ')}`,
      noteMap[parsed.data.status]
    );
    if (parsed.data.status === 'PICKED_UP' || parsed.data.status === 'DELIVERED') {
      await notifyUsersByRole(
        ['RESTAURANT_OWNER', 'SUPER_ADMIN'],
        `Order ${order.orderNumber}: ${parsed.data.status.replace(/_/g, ' ')}`,
        `${req.user!.name} marked ${order.orderNumber} (${order.restaurantSnapshot.name}) as ${parsed.data.status.replace(/_/g, ' ').toLowerCase()}.`,
        'ORDER',
        { orderId: order.id, orderNumber: order.orderNumber }
      );
    }
    res.json({ order: updated });
  }
);

app.post(
  '/api/delivery/orders/:id/location',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid latitude and longitude are required.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (
      req.user!.role !== 'SUPER_ADMIN' &&
      order.deliveryPartnerUserId !== req.user!.userId
    ) {
      res.status(403).json({ error: 'You are not assigned to this delivery order.' });
      return;
    }
    if (!['PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(order.status)) {
      res.status(409).json({ error: 'GPS tracking is only accepted for active deliveries.' });
      return;
    }
    await Store.recordOrderDriverLocation(
      order.id,
      req.user!.userId,
      parsed.data.lat,
      parsed.data.lng
    );
    DeliveryPortalStore.recordPartnerLocation(req.user!.userId, parsed.data.lat, parsed.data.lng);
    res.json({ ok: true, lat: parsed.data.lat, lng: parsed.data.lng });
  }
);

// ---------------- EXTENDED DELIVERY PARTNER PORTAL ROUTES ----------------
app.patch(
  '/api/delivery/availability/mode',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        mode: z.enum(['ONLINE', 'PAUSED', 'OFFLINE']),
        preferredStartTime: z.string().trim().max(10).optional(),
        preferredEndTime: z.string().trim().max(10).optional(),
        preferredZones: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid availability mode (ONLINE, PAUSED, OFFLINE).' });
      return;
    }
    if (parsed.data.mode !== 'OFFLINE' && req.user!.role !== 'SUPER_ADMIN') {
      const actor = await Store.findUserById(req.user!.userId);
      if (actor?.isSuspended) {
        res.status(403).json({ error: 'Account is suspended. Contact support to reactivate.' });
        return;
      }
    }
    const online = parsed.data.mode === 'ONLINE' || parsed.data.mode === 'PAUSED';
    await Store.setPartnerOnline(req.user!.userId, online);
    const profile = DeliveryPortalStore.setAvailability(req.user!.userId, parsed.data.mode, {
      preferredStartTime: parsed.data.preferredStartTime,
      preferredEndTime: parsed.data.preferredEndTime,
      preferredZones: parsed.data.preferredZones,
    });
    res.json({ online, availabilityMode: profile.availabilityMode, profile });
  }
);

app.get(
  '/api/delivery/portal-profile',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const ext = await OpsStore.getDeliveryExt(req.user!.userId);
    const profile = DeliveryPortalStore.getProfile(req.user!.userId, ext);
    res.json({ profile });
  }
);

app.patch(
  '/api/delivery/portal-profile',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        fullName: z.string().trim().max(100).optional(),
        gender: z.enum(['', 'MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).optional(),
        profilePhotoUrl: z.string().trim().max(500).optional(),
        dob: z.string().trim().max(20).optional(),
        emergencyContactName: z.string().trim().max(80).optional(),
        emergencyContact: z.string().trim().max(20).optional(),
        residentialAddress: z.string().trim().max(200).optional(),
        city: z.string().trim().max(80).optional(),
        pincode: z.string().trim().max(10).optional(),
        aadhaarMasked: z.string().trim().max(30).optional(),
        panNumber: z.string().trim().max(20).optional(),
        drivingLicenseNumber: z.string().trim().max(40).optional(),
        drivingLicenseExpiry: z.string().trim().max(20).optional(),
        vehicleType: z.enum(['MOTORCYCLE', 'SCOOTER', 'BICYCLE', 'ELECTRIC_SCOOTER', 'OTHER']).optional(),
        vehicleModel: z.string().trim().max(80).optional(),
        vehicleNumber: z.string().trim().max(30).optional(),
        vehiclePhotoUrl: z.string().trim().max(500).optional(),
        insuranceExpiry: z.string().trim().max(20).optional(),
        pollutionCertExpiry: z.string().trim().max(20).optional(),
        bankHolderName: z.string().trim().max(100).optional(),
        bankName: z.string().trim().max(80).optional(),
        bankAccountMasked: z.string().trim().max(40).optional(),
        ifscCode: z.string().trim().max(20).optional(),
        upiId: z.string().trim().max(80).optional(),
        agreementAccepted: z.boolean().optional(),
        preferredStartTime: z.string().trim().max(10).optional(),
        preferredEndTime: z.string().trim().max(10).optional(),
        preferredZones: z.array(z.string().trim().max(80)).max(12).optional(),
        language: z.enum(['en', 'hi', 'pa', 'mr']).optional(),
        notificationPrefs: z
          .object({
            newRequests: z.boolean().optional(),
            orderUpdates: z.boolean().optional(),
            earningsAlerts: z.boolean().optional(),
            accountAlerts: z.boolean().optional(),
            soundAlerts: z.boolean().optional(),
            promotions: z.boolean().optional(),
          })
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
      return;
    }
    const existing = DeliveryPortalStore.getProfile(req.user!.userId);
    const updated = DeliveryPortalStore.updateProfile(req.user!.userId, {
      ...parsed.data,
      notificationPrefs: parsed.data.notificationPrefs
        ? { ...existing.notificationPrefs, ...parsed.data.notificationPrefs }
        : existing.notificationPrefs,
    });
    // Sync safe fields into legacy OpsStore profile too
    await OpsStore.updateDeliveryExt(req.user!.userId, {
      dob: updated.dob,
      residentialAddress: updated.residentialAddress,
      city: updated.city,
      pincode: updated.pincode && /^\d{6}$/.test(updated.pincode) ? updated.pincode : undefined,
      drivingLicenseNumber: updated.drivingLicenseNumber,
      panNumber: updated.panNumber,
      bankAccountMasked: updated.bankAccountMasked,
      ifscCode: updated.ifscCode,
      emergencyContact: updated.emergencyContact,
    }).catch(() => {});
    res.json({ profile: updated });
  }
);

app.post(
  '/api/delivery/documents',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        type: z.enum([
          'PROFILE_PHOTO',
          'AADHAAR',
          'PAN',
          'DRIVING_LICENSE',
          'VEHICLE_PHOTO',
          'VEHICLE_INSURANCE',
          'POLLUTION_CERT',
          'BANK_PROOF',
        ]),
        label: z.string().trim().max(80).optional(),
        fileName: z.string().trim().min(1).max(160),
        fileUrl: z.string().trim().max(600000),
        documentNumber: z.string().trim().max(40).optional(),
        expiryDate: z.string().trim().max(20).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document payload.' });
      return;
    }
    const profile = DeliveryPortalStore.upsertDocument(req.user!.userId, parsed.data);
    res.status(201).json({ profile });
  }
);

app.post(
  '/api/delivery/training/complete',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ moduleId: z.string().trim().min(2).max(50) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid training moduleId.' });
      return;
    }
    const profile = DeliveryPortalStore.completeTrainingModule(req.user!.userId, parsed.data.moduleId);
    res.json({ profile });
  }
);

app.post(
  '/api/delivery/orders/:id/reject-with-reason',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({ reason: z.string().trim().min(2).max(160) })
      .safeParse(req.body);
    const reason = parsed.success ? parsed.data.reason : 'Not available';
    const order = await Store.getOrderById(req.params.id);
    OpsStore.recordPartnerRejection(req.user!.userId, req.params.id);
    DeliveryPortalStore.recordRejection(req.user!.userId, {
      orderId: req.params.id,
      orderNumber: order?.orderNumber || req.params.id,
      restaurantName: order?.restaurantSnapshot?.name || 'Restaurant',
      reason,
      at: new Date().toISOString(),
    });
    res.json({ ok: true, reason });
  }
);

app.post(
  '/api/delivery/orders/:id/checkpoint',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        stage: z.enum(['REACHED_RESTAURANT', 'PICKUP_VERIFIED', 'REACHED_CUSTOMER']),
        packagesConfirmed: z.number().int().min(1).max(30).optional(),
        pickupOtpVerified: z.boolean().optional(),
        pickupQrVerified: z.boolean().optional(),
        deliveryQrVerified: z.boolean().optional(),
        customerConfirmed: z.boolean().optional(),
        proofPhotoUrl: z.string().trim().max(400000).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkpoint update.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (
      req.user!.role !== 'SUPER_ADMIN' &&
      order.deliveryPartnerUserId &&
      order.deliveryPartnerUserId !== req.user!.userId
    ) {
      res.status(403).json({ error: 'You are not assigned to this order.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {};
    if (parsed.data.stage === 'REACHED_RESTAURANT') {
      patch.reachedRestaurantAt = nowIso;
      await notifyUsersByRole(
        ['RESTAURANT_OWNER', 'SUPER_ADMIN'],
        `Rider Arrived: ${order.orderNumber}`,
        `${req.user!.name} has reached ${order.restaurantSnapshot.name} for pickup.`,
        'ORDER',
        { orderId: order.id, orderNumber: order.orderNumber }
      );
    } else if (parsed.data.stage === 'PICKUP_VERIFIED') {
      patch.pickupVerifiedAt = nowIso;
      if (typeof parsed.data.packagesConfirmed === 'number') patch.packagesConfirmed = parsed.data.packagesConfirmed;
      if (parsed.data.pickupOtpVerified) patch.pickupOtpVerified = true;
      if (parsed.data.pickupQrVerified) patch.pickupQrVerified = true;
    } else if (parsed.data.stage === 'REACHED_CUSTOMER') {
      patch.reachedCustomerAt = nowIso;
      if (parsed.data.deliveryQrVerified) patch.deliveryQrVerified = true;
      if (parsed.data.customerConfirmed) patch.customerConfirmed = true;
      if (parsed.data.proofPhotoUrl) patch.proofPhotoUrl = parsed.data.proofPhotoUrl;
      await notifyOrderChange(
        order,
        `Rider arrived for ${order.orderNumber}`,
        `${req.user!.name} has reached your location. Share your 4-digit Delivery OTP.`
      );
    }
    if (typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number') {
      patch.deliveryGps = { lat: parsed.data.lat, lng: parsed.data.lng, at: nowIso };
      DeliveryPortalStore.recordPartnerLocation(req.user!.userId, parsed.data.lat, parsed.data.lng);
    }
    const checkpoint = DeliveryPortalStore.updateCheckpoint(order.id, req.user!.userId, patch);
    res.json({ checkpoint });
  }
);

app.post(
  '/api/delivery/orders/:id/failed-delivery',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        reason: z.enum([
          'CUSTOMER_NOT_REACHABLE',
          'CUSTOMER_UNAVAILABLE',
          'WRONG_ADDRESS',
          'CUSTOMER_REFUSED',
          'CUSTOMER_REQUESTED_CANCEL',
          'LOCATION_INACCESSIBLE',
          'OTP_MISMATCH',
        ]),
        note: z.string().trim().min(5).max(500),
        evidenceUrl: z.string().trim().max(500).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide a reason and explanation.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    DeliveryPortalStore.recordFailedDelivery(req.user!.userId, {
      orderId: order.id,
      orderNumber: order.orderNumber,
      restaurantName: order.restaurantSnapshot.name,
      reason: parsed.data.reason,
      note: parsed.data.note,
    });
    DeliveryPortalStore.updateCheckpoint(order.id, req.user!.userId, {
      failedReason: parsed.data.reason,
      failedNote: parsed.data.note,
      failedAt: new Date().toISOString(),
    });
    const ticket = await AdminStore.createTicket({
      userId: req.user!.userId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      reporterRole: 'DELIVERY',
      reporterName: req.user!.name,
      reporterContact: req.user!.email || req.user!.phone || '',
      category: 'ORDER_ISSUE',
      subject: `Failed delivery exception (${parsed.data.reason.replace(/_/g, ' ')}) on ${order.orderNumber}`,
      description: `${parsed.data.note}${parsed.data.evidenceUrl ? ` | Evidence: ${parsed.data.evidenceUrl}` : ''}`,
    });
    await OpsStore.setTicketMeta(ticket.id, { priority: 'HIGH', escalated: true });
    await notifyUsersByRole(
      ['SUPER_ADMIN'],
      `Failed Delivery Exception: ${order.orderNumber}`,
      `${req.user!.name} logged ${parsed.data.reason.replace(/_/g, ' ')} on ${order.orderNumber}.`,
      'SYSTEM',
      { orderId: order.id, ticketId: ticket.id }
    );
    res.status(201).json({ ticket, ok: true });
  }
);

app.get(
  '/api/delivery/earnings',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const [allOrders, ext, settings] = await Promise.all([
      Store.listAllOrders(),
      OpsStore.getDeliveryExt(req.user!.userId),
      AdminStore.getSettings(),
    ]);
    const completed = allOrders.filter(
      (o) =>
        o.status === 'DELIVERED' &&
        (req.user!.role === 'SUPER_ADMIN' || !o.deliveryPartnerUserId || o.deliveryPartnerUserId === req.user!.userId)
    );
    const minPayout = Number(settings.deliveryPartnerPayoutMin || 25);
    const summary = DeliveryPortalStore.computeEarningsSummary(req.user!.userId, completed, ext, minPayout);
    const transactions = DeliveryPortalStore.listWalletTransactions(req.user!.userId, summary.perOrderBreakdown);
    const withdrawals = DeliveryPortalStore.listWithdrawals(req.user!.userId);
    const rules = DeliveryPortalStore.getRules();
    const { incentives, badges, leaderboard } = DeliveryPortalStore.computeIncentivesAndBadges(completed);
    res.json({ summary, transactions, withdrawals, rules, incentives, badges, leaderboard });
  }
);

app.post(
  '/api/delivery/withdrawals',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        amount: z.number().positive().max(200000),
        method: z.enum(['BANK', 'UPI']),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid withdrawal amount and payout method.' });
      return;
    }
    const [allOrders, ext, settings] = await Promise.all([
      Store.listAllOrders(),
      OpsStore.getDeliveryExt(req.user!.userId),
      AdminStore.getSettings(),
    ]);
    const profile = DeliveryPortalStore.getProfile(req.user!.userId, ext);
    const completed = allOrders.filter(
      (o) =>
        o.status === 'DELIVERED' &&
        (req.user!.role === 'SUPER_ADMIN' || !o.deliveryPartnerUserId || o.deliveryPartnerUserId === req.user!.userId)
    );
    const summary = DeliveryPortalStore.computeEarningsSummary(
      req.user!.userId,
      completed,
      ext,
      Number(settings.deliveryPartnerPayoutMin || 25)
    );
    const destination =
      parsed.data.method === 'UPI'
        ? profile.upiId
        : profile.bankAccountMasked || ext.bankAccountMasked;
    if (!destination) {
      res.status(400).json({
        error: `Please save your ${parsed.data.method === 'UPI' ? 'UPI ID' : 'bank account'} in Profile before requesting withdrawal.`,
      });
      return;
    }
    try {
      const withdrawal = DeliveryPortalStore.createWithdrawal(
        req.user!.userId,
        parsed.data.amount,
        parsed.data.method,
        destination,
        summary.withdrawableBalance
      );
      res.status(201).json({ withdrawal });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to request withdrawal.' });
    }
  }
);

app.get(
  '/api/delivery/history',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const [allOrders, settings] = await Promise.all([
      Store.listAllOrders(),
      AdminStore.getSettings(),
    ]);
    const minPayout = Number(settings.deliveryPartnerPayoutMin || 25);
    const mine = allOrders.filter(
      (o) =>
        ['DELIVERED', 'CANCELLED'].includes(o.status) &&
        (req.user!.role === 'SUPER_ADMIN' || !o.deliveryPartnerUserId || o.deliveryPartnerUserId === req.user!.userId)
    );
    const items = mine.map((o) => {
      const payout = DeliveryPortalStore.computeOrderPayout(o, minPayout);
      const cp = DeliveryPortalStore.getCheckpoint(o.id);
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        restaurantName: o.restaurantSnapshot.name,
        pickupAddress: o.restaurantSnapshot.address,
        dropAddress: o.addressSnapshot.fullAddress,
        recipientName: o.addressSnapshot.recipientName,
        paymentMethod: o.paymentMethod,
        distanceKm: payout.distanceKm,
        durationMins: cp?.durationMins || 26,
        earnings: payout.total,
        payoutBreakdown: payout,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        failedReason: cp?.failedReason,
        failedNote: cp?.failedNote,
      };
    });
    const rejected = DeliveryPortalStore.getRejectedHistory(req.user!.userId);
    const failed = DeliveryPortalStore.getFailedHistory(req.user!.userId);
    res.json({ items, rejected, failed });
  }
);

app.get(
  '/api/delivery/performance',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const allOrders = await Store.listAllOrders();
    const completed = allOrders.filter(
      (o) =>
        o.status === 'DELIVERED' &&
        (req.user!.role === 'SUPER_ADMIN' || !o.deliveryPartnerUserId || o.deliveryPartnerUserId === req.user!.userId)
    );
    const cancelledCount = allOrders.filter(
      (o) => o.status === 'CANCELLED' && o.deliveryPartnerUserId === req.user!.userId
    ).length;
    const rejectedCount = DeliveryPortalStore.getRejectedHistory(req.user!.userId).length;
    const allReviews = await Promise.all(
      Array.from(new Set(completed.map((o) => o.restaurantId))).map((rid) =>
        Store.listRestaurantReviews(rid).catch(() => [])
      )
    );
    const flatReviews = allReviews.flat();
    const metrics = DeliveryPortalStore.computePerformanceMetrics(
      completed,
      cancelledCount,
      rejectedCount,
      flatReviews
    );
    const { badges, leaderboard } = DeliveryPortalStore.computeIncentivesAndBadges(completed);
    res.json({ metrics, badges, leaderboard });
  }
);

app.post(
  '/api/delivery/support-ticket',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        orderId: z.string().trim().max(80).optional(),
        orderNumber: z.string().trim().max(60).optional(),
        group: z.enum(['RESTAURANT', 'CUSTOMER', 'DELIVERY', 'SAFETY']),
        issueType: z.string().trim().min(2).max(80),
        description: z.string().trim().min(5).max(800),
        evidenceUrl: z.string().trim().max(500).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide issue category and description.' });
      return;
    }
    const ticket = await AdminStore.createTicket({
      userId: req.user!.userId,
      orderId: parsed.data.orderId || undefined,
      orderNumber: parsed.data.orderNumber || undefined,
      reporterRole: 'DELIVERY',
      reporterName: req.user!.name,
      reporterContact: req.user!.email || req.user!.phone || '',
      category: parsed.data.group === 'SAFETY' ? 'APP_ISSUE' : 'DELIVERY_DELAY',
      subject: `[${parsed.data.group}] ${parsed.data.issueType}${parsed.data.orderNumber ? ` — ${parsed.data.orderNumber}` : ''}`,
      description: `${parsed.data.description}${parsed.data.evidenceUrl ? ` | Evidence: ${parsed.data.evidenceUrl}` : ''}`,
    });
    if (parsed.data.group === 'SAFETY') {
      await OpsStore.setTicketMeta(ticket.id, { priority: 'URGENT', escalated: true });
    }
    res.status(201).json({ ticket });
  }
);

app.post(
  '/api/delivery/sos',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        orderId: z.string().trim().max(80).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
        note: z.string().trim().max(400).optional(),
      })
      .safeParse(req.body);
    const data = parsed.success ? parsed.data : {};
    const sos = DeliveryPortalStore.recordSos({
      userId: req.user!.userId,
      userName: req.user!.name,
      orderId: data.orderId,
      lat: data.lat,
      lng: data.lng,
      note: data.note || 'Emergency SOS triggered by delivery partner.',
    });
    const ticket = await AdminStore.createTicket({
      userId: req.user!.userId,
      orderId: data.orderId || undefined,
      reporterRole: 'DELIVERY',
      reporterName: req.user!.name,
      reporterContact: req.user!.phone || req.user!.email || '',
      category: 'APP_ISSUE',
      subject: `URGENT SOS ALERT — ${req.user!.name}`,
      description: `${sos.note}${typeof data.lat === 'number' && typeof data.lng === 'number' ? ` | GPS: ${data.lat.toFixed(5)}, ${data.lng.toFixed(5)}` : ''}`,
    });
    await OpsStore.setTicketMeta(ticket.id, { priority: 'URGENT', escalated: true });
    await notifyUsersByRole(
      ['SUPER_ADMIN'],
      `URGENT SOS: ${req.user!.name}`,
      `${sos.note}`,
      'SYSTEM',
      { sosId: sos.id, ticketId: ticket.id }
    );
    res.status(201).json({ sos, ticket });
  }
);

// ---------------- ADMIN DELIVERY ECOSYSTEM CONTROLS ----------------
app.get('/api/admin/delivery-rules', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ rules: DeliveryPortalStore.getRules() });
});

app.patch('/api/admin/delivery-rules', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      baseFeePerOrder: z.number().min(10).max(500).optional(),
      perKmRate: z.number().min(1).max(100).optional(),
      peakHourBonus: z.number().min(0).max(300).optional(),
      peakHourLabel: z.string().trim().max(100).optional(),
      rainBonus: z.number().min(0).max(300).optional(),
      rainModeActive: z.boolean().optional(),
      surgeBonus: z.number().min(0).max(300).optional(),
      weekendBonus: z.number().min(0).max(300).optional(),
      fiveDeliveryBonus: z.number().min(0).max(2000).optional(),
      tenDeliveryBonus: z.number().min(0).max(5000).optional(),
      weeklyTargetCount: z.number().int().min(1).max(300).optional(),
      weeklyTargetBonus: z.number().min(0).max(10000).optional(),
      monthlyTargetCount: z.number().int().min(1).max(1000).optional(),
      monthlyTargetBonus: z.number().min(0).max(50000).optional(),
      referralBonus: z.number().min(0).max(5000).optional(),
      minWithdrawalAmount: z.number().min(10).max(5000).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid rules.' });
    return;
  }
  const rules = DeliveryPortalStore.updateRules(parsed.data, req.user!.name);
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'UPDATE_DELIVERY_RULES',
    resourceType: 'SETTINGS',
    resourceId: 'delivery-rules',
    details: parsed.data,
  });
  res.json({ rules });
});

app.get('/api/admin/delivery-live', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  const [agents, orders] = await Promise.all([
    AdminStore.listDeliveryAgents(),
    Store.listAllOrders(),
  ]);
  const liveAgents = agents.map((a) => ({
    ...a,
    lastLocation: DeliveryPortalStore.getLastKnownLocation(a.userId),
    portalProfile: DeliveryPortalStore.getProfile(a.userId),
  }));
  const activeDeliveries = orders.filter((o) =>
    ['READY', 'PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status) &&
    o.fulfillmentType === 'DELIVERY'
  );
  res.json({ agents: liveAgents, activeDeliveries, sosEvents: DeliveryPortalStore.listSosEvents() });
});

app.post('/api/admin/delivery-agents/:userId/documents/review', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      docType: z.enum([
        'PROFILE_PHOTO',
        'AADHAAR',
        'PAN',
        'DRIVING_LICENSE',
        'VEHICLE_PHOTO',
        'VEHICLE_INSURANCE',
        'POLLUTION_CERT',
        'BANK_PROOF',
      ]),
      status: z.enum(['VERIFIED', 'REJECTED']),
      reason: z.string().trim().max(240).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide docType and status.' });
    return;
  }
  const profile = DeliveryPortalStore.adminReviewDocument(
    req.params.userId,
    parsed.data.docType,
    parsed.data.status,
    parsed.data.reason || ''
  );
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'REVIEW_DELIVERY_DOCUMENT',
    resourceType: 'DELIVERY_PARTNER',
    resourceId: req.params.userId,
    details: parsed.data,
  });
  res.json({ profile });
});

app.post('/api/admin/orders/:id/reassign-delivery', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z.object({ partnerUserId: z.string().trim().min(1) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide partnerUserId.' });
    return;
  }
  const order = await Store.getOrderById(req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const partner = await Store.findUserById(parsed.data.partnerUserId);
  const updated = await Store.updateOrderStatus(
    order.id,
    order.status === 'READY' ? 'PARTNER_ASSIGNED' : order.status,
    `Admin reassigned delivery to ${partner?.name || parsed.data.partnerUserId}.`,
    { deliveryPartnerUserId: parsed.data.partnerUserId }
  );
  res.json({ order: updated });
});

// GST Invoice / Receipt JSON (owner or SUPER_ADMIN only)
app.get('/api/orders/:id/invoice', requireAuth, async (req: AuthedRequest, res) => {
  const order = await Store.getOrderById(req.params.id);
  if (!order || (order.userId !== req.user!.userId && req.user!.role !== 'SUPER_ADMIN')) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const gstHalf = Math.round((order.pricing.taxAmount / 2) * 100) / 100;
  res.json({
    invoice: {
      invoiceNumber: `INV-${order.orderNumber}`,
      issuedAt: order.createdAt,
      brand: 'Khao Ji Local Food Delivery',
      serviceCity: `${APP_CONFIG.cityName}, ${APP_CONFIG.stateName}`,
      orderNumber: order.orderNumber,
      restaurant: order.restaurantSnapshot,
      customer: order.addressSnapshot,
      items: order.items,
      pricing: {
        ...order.pricing,
        cgstRate: '2.5%',
        cgstAmount: gstHalf,
        sgstRate: '2.5%',
        sgstAmount: Math.round((order.pricing.taxAmount - gstHalf) * 100) / 100,
      },
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      utrReference: order.utrReference || '',
    },
  });
});

// Loyalty & Referrals (Authenticated Customer)
app.get('/api/loyalty', requireAuth, async (req: AuthedRequest, res) => {
  const summary = await AdminStore.getLoyaltySummary(req.user!.userId);
  res.json(summary);
});

// Public read-only dynamic fee config (non-sensitive pricing rules for UI display)
app.get('/api/config/fees', async (_req, res) => {
  res.json({ fees: await AdminStore.getSettings() });
});

// Customer / Partner Support Tickets & Complaints
app.get('/api/support', requireAuth, async (req: AuthedRequest, res) => {
  const tickets = await AdminStore.listTickets(req.user!.userId);
  res.json({ tickets });
});

app.post('/api/support', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      orderId: z.string().optional(),
      orderNumber: z.string().trim().max(40).optional(),
      subject: z.string().trim().min(3).max(120),
      description: z.string().trim().min(5).max(1000),
      category: z
        .enum([
          'ORDER_ISSUE',
          'PAYMENT',
          'REFUND',
          'ACCOUNT',
          'PARTNER_ONBOARDING',
          'FOOD_QUALITY',
          'DELIVERY_DELAY',
          'APP_ISSUE',
        ])
        .default('ORDER_ISSUE'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid support ticket.' });
    return;
  }
  const roleMap: Record<string, 'USER' | 'RESTAURANT' | 'DELIVERY'> = {
    RESTAURANT_OWNER: 'RESTAURANT',
    DELIVERY_PARTNER: 'DELIVERY',
  };
  const reporterRole = roleMap[req.user!.role] || 'USER';
  const ticket = await AdminStore.createTicket({
    userId: req.user!.userId,
    reporterRole,
    reporterName: req.user!.name,
    reporterContact: req.user!.phone || req.user!.email || '',
    ...parsed.data,
  });
  res.status(201).json({ ticket });
});

// Super Admin: Dynamic Fees & Commission Settings
app.get('/api/admin/settings', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ settings: await AdminStore.getSettings() });
});

app.patch('/api/admin/settings', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      defaultCommissionPercent: z.number().min(0).max(50).optional(),
      platformFeeFixed: z.number().min(0).max(200).optional(),
      platformFeePercent: z.number().min(0).max(25).optional(),
      gstPercent: z.number().min(0).max(28).optional(),
      baseDeliveryFee: z.number().min(0).max(200).optional(),
      perKmDeliveryFee: z.number().min(0).max(100).optional(),
      freeDeliveryThreshold: z.number().min(0).max(10000).optional(),
      rainModeEnabled: z.boolean().optional(),
      rainFee: z.number().min(0).max(200).optional(),
      otherChargesEnabled: z.boolean().optional(),
      otherChargesLabel: z.string().trim().min(1).max(60).optional(),
      otherChargesAmount: z.number().min(0).max(500).optional(),
      deliveryPartnerPayoutMin: z.number().min(0).max(500).optional(),
      codEnabled: z.boolean().optional(),
      codMaxOrderAmount: z.number().min(100).max(20000).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid fee configuration.' });
    return;
  }
  const settings = await AdminStore.updateSettings(parsed.data, req.user!.email || req.user!.name);
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'UPDATE_FEE_SETTINGS',
    resourceType: 'PLATFORM_SETTINGS',
    resourceId: 'default',
    details: parsed.data,
  });
  res.json({ settings });
});

// Super Admin: Delivery Agents Fleet (list, create, approve, reject, ban/suspend, unban)
app.get('/api/admin/delivery-agents', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ agents: await AdminStore.listDeliveryAgents() });
});

app.post('/api/admin/delivery-agents', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email(),
      phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
      area: z.string().trim().max(120).default(''),
      vehicleType: z.enum(['BIKE', 'SCOOTER', 'EV', 'CYCLE']).default('BIKE'),
      vehicleNumber: z.string().trim().min(2).max(30),
      verificationStatus: z.enum(['PENDING', 'VERIFIED']).default('VERIFIED'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid delivery agent details.' });
    return;
  }
  const agent = await AdminStore.createDeliveryAgent(parsed.data);
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'CREATE_DELIVERY_AGENT',
    resourceType: 'DELIVERY_PARTNER',
    resourceId: agent.id,
    details: { name: agent.name, status: agent.verificationStatus },
  });
  res.status(201).json({ agent });
});

app.patch(
  '/api/admin/delivery-agents/:id/review',
  requireAuth,
  requireRole(['SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        status: z.enum(['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED']),
        reason: z.string().trim().max(240).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status update.' });
      return;
    }
    const agent = await AdminStore.reviewDeliveryAgent(
      req.params.id,
      parsed.data.status,
      parsed.data.reason || ''
    );
    if (!agent) {
      res.status(404).json({ error: 'Delivery agent not found.' });
      return;
    }
    await AdminStore.logAudit({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: `DELIVERY_AGENT_${parsed.data.status}`,
      resourceType: 'DELIVERY_PARTNER',
      resourceId: agent.id,
      details: { name: agent.name, reason: parsed.data.reason || '' },
    });
    res.json({ agent });
  }
);

// Super Admin: Order Status Override
app.patch(
  '/api/admin/orders/:id/status',
  requireAuth,
  requireRole(['SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        status: z.enum([
          'PLACED',
          'ACCEPTED',
          'PREPARING',
          'READY',
          'PARTNER_ASSIGNED',
          'PICKED_UP',
          'ON_THE_WAY',
          'DELIVERED',
          'REJECTED',
          'CANCELLED',
        ]),
        note: z.string().trim().max(200).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const note = parsed.data.note || `Admin updated order status to ${parsed.data.status}.`;
    const extra: Record<string, unknown> = {};
    if (parsed.data.status === 'DELIVERED' && order.paymentMethod === 'COD') {
      extra.paymentStatus = 'PAID';
    }
    const updated = await Store.updateOrderStatus(order.id, parsed.data.status, note, extra);
    await notifyOrderChange(updated, `Order ${order.orderNumber}: ${parsed.data.status}`, note);
    if (parsed.data.status === 'READY' && order.fulfillmentType === 'DELIVERY') {
      await notifyUsersByRole(
        ['DELIVERY_PARTNER'],
        `New Pickup Ready: ${order.orderNumber}`,
        `Pick up from ${order.restaurantSnapshot.name} → ${order.addressSnapshot.fullAddress}`,
        'ORDER',
        { orderId: order.id, orderNumber: order.orderNumber }
      );
    }
    await AdminStore.logAudit({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'ORDER_STATUS_OVERRIDE',
      resourceType: 'ORDER',
      resourceId: order.id,
      details: { orderNumber: order.orderNumber, status: parsed.data.status },
    });
    res.json({ order: updated });
  }
);

// Super Admin: Transactions & My Earnings Analytics
app.get('/api/admin/transactions', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  const orders = await Store.listAllOrders();
  const transactions = await AdminStore.listTransactions(orders);
  res.json({ transactions });
});

app.get('/api/admin/earnings', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  const orders = await Store.listAllOrders();
  const earnings = await AdminStore.getEarningsSummary(orders);
  res.json({ earnings });
});

app.get('/api/admin/audit-logs', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ logs: await AdminStore.listAuditLogs(80) });
});

// Super Admin: Immutable Financial Ledger & Reconciliation
app.get('/api/admin/ledger', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ entries: await AdminStore.listLedgerEntries(200) });
});

app.post('/api/admin/ledger/adjustment', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      direction: z.enum(['CREDIT', 'DEBIT']),
      amountRupees: z.number().min(1).max(500000),
      reference: z.string().trim().min(2).max(80),
      note: z.string().trim().min(4).max(300),
      orderNumber: z.string().trim().max(40).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ledger adjustment.' });
    return;
  }
  const entry = await AdminStore.recordLedgerEntry({
    type: 'MANUAL_ADJUSTMENT',
    direction: parsed.data.direction,
    amountRupees: parsed.data.amountRupees,
    reference: parsed.data.reference,
    note: parsed.data.note,
    orderNumber: parsed.data.orderNumber,
    actorId: req.user!.userId,
  });
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'LEDGER_MANUAL_ADJUSTMENT',
    resourceType: 'FINANCIAL_LEDGER',
    resourceId: entry.id,
    details: parsed.data,
  });
  res.status(201).json({ entry });
});

app.get('/api/admin/reconciliation', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  const orders = await Store.listAllOrders();
  const report = await AdminStore.getReconciliationReport(orders);
  res.json({ report });
});

// Super Admin: Date-Filtered Real Database Overview Analytics
app.get('/api/admin/overview', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const range = String(req.query.range || '30d');
  const now = new Date();
  let start = 0;
  let end = now.getTime() + 86_400_000;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (range === 'today') start = startOfToday;
  else if (range === 'yesterday') {
    start = startOfToday - 86_400_000;
    end = startOfToday;
  } else if (range === '7d') start = startOfToday - 6 * 86_400_000;
  else if (range === '30d') start = startOfToday - 29 * 86_400_000;
  else if (range === 'month') start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  else if (range === 'prev_month') {
    start = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
    end = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  }

  const [users, restaurants, agents, allOrders, refunds, payouts] = await Promise.all([
    AdminStore.listUsers(),
    AdminStore.listAllRestaurantsAdmin(),
    AdminStore.listDeliveryAgents(),
    Store.listAllOrders(),
    AdminStore.listRefunds(),
    AdminStore.listPayouts(),
  ]);

  const filtered = allOrders.filter((o) => {
    const t = new Date(o.createdAt).getTime();
    return t >= start && t < end;
  });
  const delivered = filtered.filter((o) => o.status === 'DELIVERED');
  const cancelled = filtered.filter((o) => ['CANCELLED', 'REJECTED'].includes(o.status));
  const pending = filtered.filter((o) => ['PLACED', 'ACCEPTED', 'PREPARING', 'READY', 'PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status));
  const valid = filtered.filter((o) => !['CANCELLED', 'REJECTED'].includes(o.status));
  const gmv = valid.reduce((s, o) => s + Number(o.pricing?.grandTotal || 0), 0);
  const earnings = await AdminStore.getEarningsSummary(filtered);
  const refundTotal = refunds.filter((r) => r.status !== 'FAILED').reduce((s, r) => s + Number(r.amountRupees || 0), 0);
  const pendingRefunds = refunds.filter((r) => r.status === 'INITIATED').reduce((s, r) => s + Number(r.amountRupees || 0), 0);
  const pendingSettlements = payouts.filter((p) => p.status === 'PENDING').reduce((s, p) => s + Number(p.netAmount || 0), 0);
  const settledPayouts = payouts.filter((p) => p.status === 'SETTLED').reduce((s, p) => s + Number(p.netAmount || 0), 0);

  const ordersByCustomer: Record<string, number> = {};
  for (const o of valid) {
    ordersByCustomer[o.userId] = (ordersByCustomer[o.userId] || 0) + 1;
  }
  const orderingCustomers = Object.keys(ordersByCustomer).length;
  const repeatCustomers = Object.values(ordersByCustomer).filter((cnt) => cnt >= 2).length;
  const repeatPurchaseRate = orderingCustomers > 0 ? Math.round((repeatCustomers / orderingCustomers) * 100) : 0;

  res.json({
    range,
    customers: {
      total: users.filter((u) => u.role === 'CUSTOMER').length,
      active: users.filter((u) => u.role === 'CUSTOMER' && !u.isSuspended).length,
      newInRange: users.filter((u) => u.role === 'CUSTOMER' && new Date(u.createdAt).getTime() >= start && new Date(u.createdAt).getTime() < end).length,
      repeatCustomers,
      repeatPurchaseRate,
    },
    restaurants: {
      total: restaurants.length,
      approved: restaurants.filter((r) => r.isApproved && !r.isBanned).length,
      pending: restaurants.filter((r) => !r.isApproved && !r.isBanned).length,
      suspended: restaurants.filter((r) => r.isBanned).length,
    },
    deliveryPartners: {
      total: agents.length,
      pending: agents.filter((a) => a.verificationStatus === 'PENDING').length,
      approved: agents.filter((a) => a.verificationStatus === 'VERIFIED').length,
      online: agents.filter((a) => a.isOnline).length,
    },
    orders: {
      total: filtered.length,
      today: allOrders.filter((o) => new Date(o.createdAt).getTime() >= startOfToday).length,
      pending: pending.length,
      delivered: delivered.length,
      cancelled: cancelled.length,
      completionRate: filtered.length > 0 ? Math.round((delivered.length / filtered.length) * 100) : 0,
      avgOrderValue: valid.length > 0 ? Math.round(gmv / valid.length) : 0,
    },
    finance: {
      grossOrderValue: Math.round(gmv),
      platformRevenue: earnings.netAdminEarnings,
      restaurantPayoutsSettled: Math.round(settledPayouts),
      pendingSettlements: Math.round(pendingSettlements),
      refundAmount: Math.round(refundTotal),
      pendingRefunds: Math.round(pendingRefunds),
      deliveryFeesTotal: earnings.deliveryFees,
      totalDiscounts: earnings.discountTotal,
    },
  });
});

// Super Admin: Granular RBAC
app.get('/api/admin/rbac/me', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const subRole = await OpsStore.getUserSubRole(req.user!.userId);
  res.json({ subRole, permissions: ADMIN_PERMISSIONS[subRole], availableRoles: ADMIN_SUB_ROLES });
});

app.patch('/api/admin/users/:id/sub-role', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z.object({ adminSubRole: z.enum(ADMIN_SUB_ROLES as [string, ...string[]]) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid admin sub-role.' });
    return;
  }
  await OpsStore.setUserSubRole(req.params.id, parsed.data.adminSubRole as any);
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'ADMIN_SUB_ROLE_CHANGED',
    resourceType: 'USER',
    resourceId: req.params.id,
    details: { adminSubRole: parsed.data.adminSubRole },
  });
  res.json({ ok: true, adminSubRole: parsed.data.adminSubRole });
});

// Super Admin: Restaurant Approval Workflow + Remarks + History
app.get('/api/admin/restaurants/:id/meta', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const meta = await OpsStore.getRestaurantMeta(req.params.id);
  res.json({ meta });
});

app.post('/api/admin/restaurants/:id/approval', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      status: z.enum(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'REJECTED', 'APPROVED', 'SUSPENDED', 'DEACTIVATED']),
      remark: z.string().trim().max(300).default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval status.' });
    return;
  }
  const meta = await OpsStore.recordRestaurantApproval(req.params.id, parsed.data.status, parsed.data.remark, req.user!.name);
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: `RESTAURANT_APPROVAL_${parsed.data.status}`,
    resourceType: 'RESTAURANT',
    resourceId: req.params.id,
    details: { remark: parsed.data.remark },
  });
  res.json({ meta });
});

// Super Admin: Delivery Partner Incentives, Penalties & History
app.get('/api/admin/delivery-agents/:id/meta', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const agents = await AdminStore.listDeliveryAgents();
  const agent = agents.find((a) => a.id === req.params.id || a.userId === req.params.id);
  const uid = agent?.userId || req.params.id;
  const meta = await OpsStore.getDeliveryExt(uid);
  res.json({ meta });
});

app.post('/api/admin/delivery-agents/:id/adjustment', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      kind: z.enum(['INCENTIVE', 'PENALTY']),
      amount: z.number().min(1).max(100000),
      reason: z.string().trim().min(3).max(240),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid adjustment.' });
    return;
  }
  const agents = await AdminStore.listDeliveryAgents();
  const agent = agents.find((a) => a.id === req.params.id || a.userId === req.params.id);
  const uid = agent?.userId || req.params.id;
  const ext = await OpsStore.adjustDeliveryBalance(uid, parsed.data.kind, parsed.data.amount);
  await AdminStore.recordLedgerEntry({
    type: parsed.data.kind === 'INCENTIVE' ? 'DELIVERY_INCENTIVE' : 'DELIVERY_PENALTY',
    direction: parsed.data.kind === 'INCENTIVE' ? 'DEBIT' : 'CREDIT',
    amountRupees: parsed.data.amount,
    reference: agent?.name || uid,
    note: `${parsed.data.kind}: ${parsed.data.reason}`,
    actorId: req.user!.userId,
  }).catch(() => {});
  await Store.addNotification({
    userId: uid,
    title: parsed.data.kind === 'INCENTIVE' ? `Bonus credited: ₹${parsed.data.amount}` : `Penalty recorded: ₹${parsed.data.amount}`,
    body: parsed.data.reason,
    type: 'PAYMENT',
  }).catch(() => {});
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: `DELIVERY_${parsed.data.kind}`,
    resourceType: 'DELIVERY_PARTNER',
    resourceId: req.params.id,
    details: parsed.data,
  });
  res.json({ meta: ext });
});

// Super Admin: Reassign Delivery Partner on Order
app.post('/api/admin/orders/:id/reassign', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      partnerUserId: z.string().trim().min(2),
      reason: z.string().trim().min(3).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide partnerUserId and reason.' });
    return;
  }
  const order = await Store.getOrderById(req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const updated = await Store.updateOrderStatus(
    order.id,
    order.status === 'READY' ? 'PARTNER_ASSIGNED' : order.status,
    `Admin reassigned delivery partner: ${parsed.data.reason}`,
    { deliveryPartnerUserId: parsed.data.partnerUserId }
  );
  await Store.addNotification({
    userId: parsed.data.partnerUserId,
    title: `Order Assigned: ${order.orderNumber}`,
    body: `Admin assigned pickup from ${order.restaurantSnapshot.name}. Reason: ${parsed.data.reason}`,
    type: 'ORDER',
  }).catch(() => {});
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'ORDER_PARTNER_REASSIGNED',
    resourceType: 'ORDER',
    resourceId: order.id,
    details: parsed.data,
  });
  res.json({ order: updated });
});

// Delivery Zones Management (public read + admin CRUD)
app.get('/api/zones', async (_req, res) => {
  const zones = await OpsStore.listZones();
  res.json({ zones: zones.filter((z) => z.isActive) });
});

app.get('/api/admin/zones', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ zones: await OpsStore.listZones() });
});

app.post('/api/admin/zones', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      city: z.string().trim().min(2).max(80),
      pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code'),
      areaName: z.string().trim().min(2).max(120),
      baseDeliveryFee: z.number().min(0).max(500).default(29),
      perKmFee: z.number().min(0).max(100).default(8),
      surgeFee: z.number().min(0).max(500).default(0),
      maxDistanceKm: z.number().min(1).max(40).default(8),
      etaMins: z.number().int().min(10).max(120).default(35),
      isActive: z.boolean().default(true),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid delivery zone.' });
    return;
  }
  try {
    const zone = await OpsStore.createZone(parsed.data);
    await AdminStore.logAudit({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'DELIVERY_ZONE_CREATED',
      resourceType: 'DELIVERY_ZONE',
      resourceId: zone.id,
      details: { pincode: zone.pincode, areaName: zone.areaName },
    });
    res.status(201).json({ zone });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create zone.' });
  }
});

app.patch('/api/admin/zones/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      isActive: z.boolean().optional(),
      baseDeliveryFee: z.number().min(0).max(500).optional(),
      surgeFee: z.number().min(0).max(500).optional(),
      etaMins: z.number().int().min(10).max(120).optional(),
      areaName: z.string().trim().min(2).max(120).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid zone update.' });
    return;
  }
  const zone = await OpsStore.updateZone(req.params.id, parsed.data);
  if (!zone) {
    res.status(404).json({ error: 'Delivery zone not found.' });
    return;
  }
  res.json({ zone });
});

app.delete('/api/admin/zones/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const ok = await OpsStore.deleteZone(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Delivery zone not found.' });
    return;
  }
  res.json({ ok: true });
});

// Content Management System (public read + admin edit)
app.get('/api/content', async (_req, res) => {
  res.json({ content: await OpsStore.listContent() });
});

app.put('/api/admin/content/:key', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      title: z.string().trim().min(2).max(120),
      body: z.string().max(10000),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide title and body.' });
    return;
  }
  const item = await OpsStore.upsertContent(req.params.key, parsed.data.title, parsed.data.body, req.user!.name);
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'CMS_CONTENT_UPDATED',
    resourceType: 'PLATFORM_CONTENT',
    resourceId: item.key,
    details: { title: item.title },
  });
  res.json({ item });
});

// Super Admin partner inquiries (auto-promotes user + provisions restaurant or delivery fleet profile)
app.get(
  '/api/admin/inquiries',
  requireAuth,
  requireRole(['SUPER_ADMIN']),
  async (_req: AuthedRequest, res) => {
    const inquiries = await Store.listPartnerInquiries();
    const enriched = await Promise.all(
      inquiries.map(async (inq) => {
        const acct = await Store.findUserByEmail(inq.email);
        return {
          ...inq,
          hasAccount: Boolean(acct),
          accountRole: acct?.role || null,
        };
      })
    );
    res.json({ inquiries: enriched });
  }
);

app.post(
  '/api/admin/inquiries/:id/review',
  requireAuth,
  requireRole(['SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        status: z.enum(['APPROVED', 'REJECTED']),
        promoteUser: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    const inquiry = await Store.updatePartnerInquiryStatus(req.params.id, parsed.data.status);
    if (!inquiry) {
      res.status(404).json({ error: 'Inquiry not found.' });
      return;
    }
    let promoted = false;
    let restaurantCreated = false;
    let deliveryProfileCreated = false;
    if (parsed.data.status === 'APPROVED' && parsed.data.promoteUser !== false) {
      const nextRole = inquiry.type === 'DELIVERY' ? 'DELIVERY_PARTNER' : 'RESTAURANT_OWNER';
      promoted = await AdminStore.promoteUserByEmail(inquiry.email, nextRole);
      const acct = await Store.findUserByEmail(inquiry.email);
      if (acct) {
        if (inquiry.type === 'RESTAURANT') {
          const owned = await Store.listRestaurantsByOwner(acct.id);
          if (owned.length === 0) {
            await AdminStore.createRestaurant({
              name: inquiry.businessName || `${inquiry.name}'s Kitchen`,
              description: `Local partner kitchen in ${inquiry.area}. Update description, cover image, and menu from your Restaurant Dashboard.`,
              coverImage: '/src/assets/images/dish_north_indian_thali_1798108475986.jpg',
              cuisines: ['North Indian'],
              category: 'Restaurant',
              isPureVeg: false,
              averageCostForTwo: 300,
              avgPrepTimeMins: 25,
              deliveryRadiusKm: 6,
              deliveryFee: 29,
              packagingFee: 15,
              minOrderAmount: 0,
              contactPhone: inquiry.phone,
              addressLine1: inquiry.area,
              landmark: '',
              pincode: '335701',
              ownerUserId: acct.id,
            });
            restaurantCreated = true;
          }
          await Store.addNotification({
            userId: acct.id,
            title: 'Restaurant partner request approved!',
            body: `Your kitchen "${inquiry.businessName || inquiry.name}" is now live. Open the Restaurant Dashboard to manage your menu and incoming orders.`,
            type: 'SYSTEM',
          }).catch(() => {});
        } else {
          deliveryProfileCreated = await AdminStore.ensureDeliveryPartnerProfile(acct.id, {
            area: inquiry.area,
          });
          await Store.addNotification({
            userId: acct.id,
            title: 'Delivery partner request approved!',
            body: 'Your rider account is active. Open the Delivery Dashboard and toggle Go Online to start picking up orders.',
            type: 'SYSTEM',
          }).catch(() => {});
        }
      }
    }
    await AdminStore.logAudit({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: `INQUIRY_${parsed.data.status}`,
      resourceType: 'PARTNER_INQUIRY',
      resourceId: inquiry.id,
      details: {
        type: inquiry.type,
        email: inquiry.email,
        promoted,
        restaurantCreated,
        deliveryProfileCreated,
      },
    });
    res.json({ inquiry, promoted, restaurantCreated, deliveryProfileCreated });
  }
);

// Super Admin CRUD: Users, Roles & Bans
app.get('/api/admin/users', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ users: await AdminStore.listUsers() });
});

app.patch('/api/admin/users/:id/role', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({ role: z.enum(['CUSTOMER', 'RESTAURANT_OWNER', 'DELIVERY_PARTNER', 'SUPER_ADMIN']) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }
  if (req.params.id === req.user!.userId && parsed.data.role !== 'SUPER_ADMIN') {
    res.status(400).json({ error: 'You cannot demote your own Super Admin account.' });
    return;
  }
  const user = await AdminStore.setUserRole(req.params.id, parsed.data.role);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (parsed.data.role === 'DELIVERY_PARTNER') {
    await AdminStore.ensureDeliveryPartnerProfile(user.id, {}).catch(() => {});
  }
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'USER_ROLE_CHANGE',
    resourceType: 'USER',
    resourceId: user.id,
    details: { role: parsed.data.role },
  });
  res.json({ user });
});

app.patch('/api/admin/users/:id/ban', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      isSuspended: z.boolean(),
      reason: z.string().trim().max(240).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide isSuspended boolean.' });
    return;
  }
  if (req.params.id === req.user!.userId && parsed.data.isSuspended) {
    res.status(400).json({ error: 'You cannot suspend your own Super Admin account.' });
    return;
  }
  const user = await AdminStore.setUserBan(req.params.id, parsed.data.isSuspended, parsed.data.reason || '');
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: parsed.data.isSuspended ? 'USER_BANNED' : 'USER_UNBANNED',
    resourceType: 'USER',
    resourceId: user.id,
    details: { name: user.name, reason: parsed.data.reason || '' },
  });
  res.json({ user });
});

// Super Admin CRUD: Restaurants (including ban/unban, approve, commission %)
app.get('/api/admin/restaurants', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ restaurants: await AdminStore.listAllRestaurantsAdmin() });
});

app.patch('/api/admin/restaurants/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      isBanned: z.boolean().optional(),
      banReason: z.string().trim().max(240).optional(),
      isApproved: z.boolean().optional(),
      isOpen: z.boolean().optional(),
      commissionPercent: z.number().min(0).max(50).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid restaurant update.' });
    return;
  }
  const restaurant = await AdminStore.updateRestaurantAdmin(req.params.id, parsed.data);
  if (!restaurant) {
    res.status(404).json({ error: 'Restaurant not found.' });
    return;
  }
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action:
      typeof parsed.data.isBanned === 'boolean'
        ? parsed.data.isBanned
          ? 'RESTAURANT_BANNED'
          : 'RESTAURANT_UNBANNED'
        : 'RESTAURANT_UPDATED',
    resourceType: 'RESTAURANT',
    resourceId: restaurant.id,
    details: parsed.data,
  });
  res.json({ restaurant });
});

app.post('/api/admin/restaurants', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(400).default(''),
      coverImage: safeImageUrlSchema.default(''),
      cuisines: z.array(z.string().trim().min(1)).min(1),
      category: z
        .enum(['Restaurant', 'Cloud Kitchen', 'Cafe', 'Bakery', 'Street Food'])
        .default('Restaurant'),
      isPureVeg: z.boolean().default(true),
      averageCostForTwo: z.number().min(50).max(10000).default(350),
      avgPrepTimeMins: z.number().int().min(10).max(120).default(25),
      deliveryRadiusKm: z.number().min(1).max(30).default(6),
      deliveryFee: z.number().min(0).max(200).default(25),
      packagingFee: z.number().min(0).max(100).default(10),
      minOrderAmount: z.number().min(0).max(2000).default(99),
      commissionPercent: z.number().min(0).max(50).optional(),
      contactPhone: z.string().trim().regex(/^[6-9]\d{9}$/),
      addressLine1: z.string().trim().min(3).max(200),
      landmark: z.string().trim().max(120).default(''),
      pincode: z.string().trim().regex(/^\d{6}$/).default('335701'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid restaurant details.' });
    return;
  }
  const restaurant = await AdminStore.createRestaurant(parsed.data);
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'RESTAURANT_CREATED',
    resourceType: 'RESTAURANT',
    resourceId: restaurant.id,
    details: { name: restaurant.name },
  });
  res.status(201).json({ restaurant });
});

app.delete('/api/admin/restaurants/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const ok = await AdminStore.deleteRestaurant(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Restaurant not found.' });
    return;
  }
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'RESTAURANT_DELETED',
    resourceType: 'RESTAURANT',
    resourceId: req.params.id,
  });
  res.json({ ok: true });
});

// Super Admin CRUD: Coupons
app.get('/api/admin/coupons', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ coupons: await AdminStore.listAllCoupons() });
});

app.post('/api/admin/coupons', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      code: z.string().trim().min(3).max(20),
      title: z.string().trim().min(3).max(80),
      description: z.string().trim().min(3).max(200),
      discountType: z.enum(['PERCENTAGE', 'FIXED', 'FREE_DELIVERY']),
      discountValue: z.number().min(0).max(5000),
      minOrderAmount: z.number().min(0).max(10000).default(149),
      maxDiscountAmount: z.number().min(0).max(5000).default(150),
      validDays: z.number().int().min(1).max(365).default(30),
      firstOrderOnly: z.boolean().optional(),
      usageLimit: z.number().int().min(1).max(1000000).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon data.' });
    return;
  }
  const coupon = await AdminStore.createCoupon(parsed.data);
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'COUPON_CREATED',
    resourceType: 'COUPON',
    resourceId: coupon.id,
    details: { code: coupon.code },
  });
  res.status(201).json({ coupon });
});

app.patch('/api/admin/coupons/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide isActive boolean.' });
    return;
  }
  const ok = await AdminStore.toggleCoupon(req.params.id, parsed.data.isActive);
  if (!ok) {
    res.status(404).json({ error: 'Coupon not found.' });
    return;
  }
  res.json({ ok: true });
});

app.delete('/api/admin/coupons/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const ok = await AdminStore.deleteCoupon(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Coupon not found.' });
    return;
  }
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'COUPON_DELETED',
    resourceType: 'COUPON',
    resourceId: req.params.id,
  });
  res.json({ ok: true });
});

// Super Admin CRUD: Refunds
app.get('/api/admin/refunds', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ refunds: await AdminStore.listRefunds() });
});

app.post('/api/admin/refunds', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      orderId: z.string().trim().min(2),
      amountRupees: z.number().min(1).max(100000),
      reason: z.string().trim().min(3).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid refund request.' });
    return;
  }
  const order = await Store.getOrderById(parsed.data.orderId);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const existingRefunds = (await AdminStore.listRefunds()).filter(
    (r) => r.orderId === order.id && r.status !== 'FAILED'
  );
  const alreadyRefunded = existingRefunds.reduce((s, r) => s + Number(r.amountRupees || 0), 0);
  const maxRefundable = Math.round(Number(order.pricing?.grandTotal || 0));
  if (alreadyRefunded + parsed.data.amountRupees > maxRefundable) {
    res.status(409).json({
      error: `Duplicate/excess refund blocked: ₹${alreadyRefunded} already refunded/initiated on ${order.orderNumber} (order total ₹${maxRefundable}).`,
    });
    return;
  }
  const refund = await AdminStore.createRefund({
    orderId: order.id,
    orderNumber: order.orderNumber,
    amountRupees: parsed.data.amountRupees,
    reason: parsed.data.reason,
  });
  await AdminStore.recordLedgerEntry({
    orderId: order.id,
    orderNumber: order.orderNumber,
    type: 'REFUND_INITIATED',
    direction: 'DEBIT',
    amountRupees: parsed.data.amountRupees,
    reference: refund.id,
    note: `Refund initiated: ${parsed.data.reason}`,
    actorId: req.user!.userId,
  }).catch(() => {});
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'REFUND_INITIATED',
    resourceType: 'REFUND',
    resourceId: refund.id,
    details: { orderNumber: order.orderNumber, amount: parsed.data.amountRupees },
  });
  res.status(201).json({ refund });
});

app.patch('/api/admin/refunds/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z.object({ status: z.enum(['INITIATED', 'PROCESSED', 'FAILED']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  const refund = await AdminStore.updateRefundStatus(req.params.id, parsed.data.status);
  if (!refund) {
    res.status(404).json({ error: 'Refund not found.' });
    return;
  }
  if (parsed.data.status === 'PROCESSED') {
    await AdminStore.recordLedgerEntry({
      orderId: refund.orderId,
      orderNumber: refund.orderNumber,
      type: 'REFUND_PROCESSED',
      direction: 'DEBIT',
      amountRupees: Number(refund.amountRupees || 0),
      reference: refund.id,
      note: `Refund settled for ${refund.orderNumber}`,
      actorId: req.user!.userId,
    }).catch(() => {});
  }
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: `REFUND_${parsed.data.status}`,
    resourceType: 'REFUND',
    resourceId: refund.id,
  });
  res.json({ refund });
});

// Super Admin CRUD: Support Tickets & Complaints (Users, Restaurants, Delivery Agents)
app.get('/api/admin/tickets', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const roleParam = req.query.role;
  const role =
    roleParam === 'USER' || roleParam === 'RESTAURANT' || roleParam === 'DELIVERY' ? roleParam : undefined;
  const tickets = await AdminStore.listTickets(undefined, role);
  res.json({
    tickets: tickets.map((t) => ({ ...t, ...OpsStore.getTicketMeta(t.id) })),
  });
});

app.post('/api/admin/tickets', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      reporterRole: z.enum(['USER', 'RESTAURANT', 'DELIVERY']),
      reporterName: z.string().trim().min(2).max(100),
      reporterContact: z.string().trim().max(100).default(''),
      orderNumber: z.string().trim().max(40).optional(),
      subject: z.string().trim().min(3).max(120),
      description: z.string().trim().min(5).max(1000),
      category: z
        .enum([
          'ORDER_ISSUE',
          'PAYMENT',
          'REFUND',
          'ACCOUNT',
          'PARTNER_ONBOARDING',
          'FOOD_QUALITY',
          'DELIVERY_DELAY',
          'APP_ISSUE',
        ])
        .default('ORDER_ISSUE'),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
      adminNote: z.string().trim().max(500).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid complaint details.' });
    return;
  }
  const ticket = await AdminStore.createTicket({
    userId: req.user!.userId,
    ...parsed.data,
  });
  const meta = await OpsStore.setTicketMeta(ticket.id, {
    priority: parsed.data.priority || 'MEDIUM',
  });
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'COMPLAINT_LOGGED',
    resourceType: 'TICKET',
    resourceId: ticket.id,
    details: { reporterRole: parsed.data.reporterRole, subject: parsed.data.subject },
  });
  res.status(201).json({ ticket: { ...ticket, ...meta } });
});

app.patch('/api/admin/tickets/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
      assignedTo: z.string().trim().max(80).optional(),
      escalated: z.boolean().optional(),
      adminNote: z.string().trim().max(500).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  const ticket = await AdminStore.updateTicketStatus(req.params.id, parsed.data.status, parsed.data.adminNote);
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found.' });
    return;
  }
  const meta = await OpsStore.setTicketMeta(ticket.id, {
    ...(parsed.data.priority ? { priority: parsed.data.priority } : {}),
    ...(typeof parsed.data.assignedTo === 'string' ? { assignedTo: parsed.data.assignedTo } : {}),
    ...(typeof parsed.data.escalated === 'boolean' ? { escalated: parsed.data.escalated } : {}),
  });
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: `COMPLAINT_${parsed.data.status}`,
    resourceType: 'TICKET',
    resourceId: ticket.id,
    details: { priority: meta.priority, escalated: meta.escalated },
  });
  res.json({ ticket: { ...ticket, ...meta } });
});

// Super Admin CRUD: Restaurant Payouts
app.get('/api/admin/payouts', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ payouts: await AdminStore.listPayouts() });
});

app.post('/api/admin/payouts', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      restaurantId: z.string().trim().min(2),
      commissionPercent: z.number().min(0).max(50).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payout request.' });
    return;
  }
  try {
    const payout = await AdminStore.generatePayout(
      parsed.data.restaurantId,
      parsed.data.commissionPercent
    );
    await AdminStore.logAudit({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'PAYOUT_GENERATED',
      resourceType: 'PAYOUT',
      resourceId: payout.id,
      details: { restaurantId: payout.restaurantId, netAmount: payout.netAmount },
    });
    res.status(201).json({ payout });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to generate payout.' });
  }
});

app.patch('/api/admin/payouts/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthedRequest, res) => {
  const parsed = z.object({ referenceId: z.string().trim().min(3).max(80) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a bank/UPI settlement reference ID.' });
    return;
  }
  const payout = await AdminStore.settlePayout(req.params.id, parsed.data.referenceId);
  if (!payout) {
    res.status(404).json({ error: 'Payout not found.' });
    return;
  }
  await AdminStore.logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    action: 'PAYOUT_SETTLED',
    resourceType: 'PAYOUT',
    resourceId: payout.id,
    details: { referenceId: payout.referenceId },
  });
  res.json({ payout });
});

app.get('/api/portal/summary', async (_req, res) => {
  const summary = await Store.getPortalSummary();
  res.json({ summary, database: getMongoStatus(), collections: COLLECTION_NAMES });
});

app.get('/api/onboarding/my-status', requireAuth, async (req: AuthedRequest, res) => {
  const userDoc = await Store.findUserById(req.user!.userId);
  if (!userDoc) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const typeParam =
    req.query.type === 'RESTAURANT' || req.query.type === 'DELIVERY'
      ? req.query.type
      : undefined;
  const inquiry = userDoc.email
    ? await Store.findLatestInquiryByEmail(userDoc.email, typeParam)
    : null;
  const { passwordHash: _ph, ...safeUser } = userDoc;
  // Auto-issue refreshed JWT when admin has just promoted this user's role
  const refreshedToken =
    userDoc.role !== req.user!.role
      ? signToken({
          userId: userDoc.id,
          role: userDoc.role,
          name: userDoc.name,
          email: userDoc.email,
          phone: userDoc.phone,
          tokenVersion: Number(userDoc.tokenVersion || 0),
        })
      : null;
  res.json({
    inquiry,
    user: safeUser,
    ...(refreshedToken ? { token: refreshedToken } : {}),
  });
});

app.post('/api/onboarding/partner', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      type: z.enum(['RESTAURANT', 'DELIVERY']),
      name: z.string().trim().min(2).max(100),
      businessName: z.string().trim().max(120).optional(),
      phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number.'),
      email: z.string().trim().email(),
      area: z.string().trim().min(2).max(120),
      password: z.string().min(8, 'Password must be at least 8 characters.').max(100).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid onboarding details.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  let accountCreated = false;
  let sessionToken: string | undefined;
  let safeUser: any;

  // If password is supplied and no account exists yet, create a CUSTOMER login safely (never self-grant partner role)
  if (!req.user && parsed.data.password) {
    const existing = await Store.findUserByEmail(normalizedEmail);
    if (existing) {
      res.status(409).json({
        error: 'An account with this email already exists. Please sign in first, then submit your partner request.',
      });
      return;
    }
    const existingPhone = await Store.findUserByPhone(parsed.data.phone);
    if (existingPhone) {
      res.status(409).json({
        error: 'This mobile number is already registered. Please sign in first.',
      });
      return;
    }
    const acceptedAt = new Date().toISOString();
    const createdUser = await Store.createUser({
      name: parsed.data.name,
      email: normalizedEmail,
      phone: parsed.data.phone,
      passwordHash: hashPassword(parsed.data.password),
      role: 'CUSTOMER',
      isVerified: true,
      termsAcceptedAt: acceptedAt,
      privacyAcceptedAt: acceptedAt,
      policyVersion: '2026-01',
    });
    accountCreated = true;
    sessionToken = signToken({
      userId: createdUser.id,
      role: createdUser.role,
      name: createdUser.name,
      email: createdUser.email,
      phone: createdUser.phone,
      tokenVersion: Number(createdUser.tokenVersion || 0),
    });
    const { passwordHash: _ph, ...cleaned } = createdUser;
    safeUser = cleaned;
  }

  const inquiry = await Store.addPartnerInquiry({
    type: parsed.data.type,
    name: parsed.data.name,
    businessName: parsed.data.businessName,
    phone: parsed.data.phone,
    email: normalizedEmail,
    area: parsed.data.area,
  });

  if (safeUser) {
    safeUser = {
      ...safeUser,
      partnerInfo: {
        type: inquiry.type,
        status: inquiry.status,
        ...(inquiry.businessName ? { businessName: inquiry.businessName } : {}),
      },
    };
  }

  await notifyUsersByRole(
    ['SUPER_ADMIN'],
    `New ${parsed.data.type === 'RESTAURANT' ? 'Restaurant' : 'Delivery'} Partner Request`,
    `${parsed.data.businessName ? `${parsed.data.businessName} · ` : ''}${parsed.data.name} (${parsed.data.area})`,
    'SYSTEM',
    { inquiryId: inquiry.id, type: parsed.data.type }
  );

  res.status(201).json({
    inquiry,
    accountCreated,
    ...(sessionToken ? { token: sessionToken, user: safeUser } : {}),
    message: accountCreated
      ? 'Account created and partner application submitted! Once the Super Admin approves it, your dashboard unlocks automatically.'
      : 'Application received! The Super Admin can review and approve it inside the Admin Console.',
  });
});

// 404 for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Global error handler — never leak internal stack traces to clients
app.use((err: Error, req: Request, res: Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
  const msg = String(err?.message || err || '');
  if (
    err?.name === 'MongooseError' ||
    err?.name === 'MongoNetworkError' ||
    msg.includes('buffering timed out')
  ) {
    console.warn('[Khao Ji] Database offline — returning fallback response');
    if (req.method === 'GET') {
      res.json(req.path.endsWith('s') || req.path.endsWith('s/') ? [] : {});
      return;
    }
    res.status(503).json({ error: 'Service temporarily unavailable (database offline)' });
    return;
  }
  console.error('[Khao Ji] Unhandled error:', err?.message || err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

// =========================================================================
// VITE MIDDLEWARE (DEV) OR STATIC DIST (PROD)
// =========================================================================
async function startServer() {
  await connectMongo();
  if (isEnvAdminConfigured()) {
    await Store.upsertEnvAdmin(APP_CONFIG.admin.email, hashPassword(APP_CONFIG.admin.password));
  }

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(APP_CONFIG.port, '0.0.0.0', () => {
    console.log(`[Khao Ji] Server running at http://localhost:${APP_CONFIG.port}`);
  });
}

startServer().catch((err) => {
  console.error('[Khao Ji] Fatal startup error:', err);
  process.exit(1);
});
