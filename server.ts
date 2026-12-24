import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { z } from 'zod';
import { APP_CONFIG, isDirectUpiConfigured, isEnvAdminConfigured } from './server/config.ts';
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

const getCartOwnerKey = (req: AuthedRequest): string => {
  if (req.user?.userId) return `user:${req.user.userId}`;
  const headerGuest = String(req.headers['x-guest-id'] || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (headerGuest && headerGuest.length >= 6) return `guest:${headerGuest.slice(0, 64)}`;
  return 'guest:default-session';
};

async function buildCartResponse(ownerKey: string, userLat?: number, userLng?: number, fulfillmentType: 'DELIVERY' | 'TAKEAWAY' = 'DELIVERY') {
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
    return buildCartResponse(ownerKey, userLat, userLng, fulfillmentType);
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
      ? validateCouponForUser(cart.couponCode, subtotal, restaurant.id, userIdForCoupon)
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

// =========================================================================
// AUTHENTICATION & ACCOUNT
// =========================================================================
async function validateCouponForUser(
  code: string,
  subtotal: number,
  restaurantId?: string,
  userId?: string
): Promise<{ ok: true; coupon: any } | { ok: false; coupon: null; error: string }> {
  const meta = await Store.findCouponMetaByCode(code);
  if (!meta || !meta.coupon.isActive) {
    return { ok: false, coupon: null, error: 'Coupon code is invalid or expired.' };
  }
  const now = Date.now();
  if (new Date(meta.validFrom).getTime() > now) {
    return { ok: false, coupon: null, error: `Coupon ${meta.coupon.code} is not active yet.` };
  }
  if (new Date(meta.coupon.validUntil).getTime() < now) {
    return { ok: false, coupon: null, error: `Coupon ${meta.coupon.code} has expired.` };
  }
  if (meta.usedCount >= meta.usageLimit) {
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
  role: z.enum(['CUSTOMER', 'RESTAURANT_OWNER', 'DELIVERY_PARTNER']).optional(),
});

app.post('/api/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    return;
  }
  const { name, email, phone, password, referralCode, role } = parsed.data;
  if (isEnvAdminConfigured() && email.trim().toLowerCase() === APP_CONFIG.admin.email) {
    res.status(409).json({ error: 'This email is reserved for the platform administrator.' });
    return;
  }
  const existing = await Store.findUserByEmail(email);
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
  const normalizedEmail = email.trim().toLowerCase();
  const acceptedAt = new Date().toISOString();
  const user = await Store.createUser({
    name,
    email: normalizedEmail,
    phone: phone || undefined,
    passwordHash: hashPassword(password),
    role: role || 'CUSTOMER',
    isVerified: false,
    termsAcceptedAt: acceptedAt,
    privacyAcceptedAt: acceptedAt,
    policyVersion: parsed.data.policyVersion || '2026-01',
  });
  if (referralCode) {
    await AdminStore.recordReferralSignup(user.id, referralCode).catch(() => {});
  }

  // Require email verification BEFORE issuing a session token
  const code = String(crypto.randomInt(100000, 999999));
  const now = Date.now();
  Store.emailVerificationStore[normalizedEmail] = {
    codeHash: hashOtp(code),
    expiresAt: now + 10 * 60_000,
    attempts: 0,
    lastSentAt: now,
  };

  if (isSmtpConfigured()) {
    const mailRes = await sendVerificationOtpEmail(normalizedEmail, name, code);
    if (!mailRes.sent) {
      console.error('[SMTP] Verification email failed:', mailRes.error);
      res.status(201).json({
        requiresVerification: true,
        email: normalizedEmail,
        sent: false,
        message: `Account created, but email could not be sent yet (${mailRes.error || 'SMTP error'}). Fix SMTP settings and click Resend code.`,
      });
      return;
    }
    res.status(201).json({
      requiresVerification: true,
      email: normalizedEmail,
      sent: true,
      message: `We sent a 6-digit verification code to ${normalizedEmail}.`,
    });
    return;
  }

  console.log(`[Email Verify Preview] ${normalizedEmail} code: ${code}`);
  res.status(201).json({
    requiresVerification: true,
    email: normalizedEmail,
    sent: false,
    message:
      'SMTP email is not configured yet. Add SMTP_HOST, SMTP_USER, and SMTP_PASS in Settings → Secrets to send real verification emails.',
    devPreviewCode: APP_CONFIG.nodeEnv !== 'production' ? code : undefined,
  });
});

// Verify 6-digit email verification code & issue session token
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
  const token = signToken({
    userId: verifiedUser.id,
    role: verifiedUser.role,
    name: verifiedUser.name,
    email: verifiedUser.email,
    phone: verifiedUser.phone,
    tokenVersion: Number(verifiedUser.tokenVersion || 0),
  });
  const { passwordHash: _ph, ...safeUser } = verifiedUser;
  res.json({ token, user: safeUser });
});

// Resend 6-digit email verification code (60s cooldown, neutral response when account missing)
app.post('/api/auth/email/resend', async (req, res) => {
  const parsed = z.object({ email: z.string().trim().email() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const now = Date.now();
  const prev = Store.emailVerificationStore[normalizedEmail];
  if (prev && now - prev.lastSentAt < 60_000) {
    const waitSec = Math.ceil((60_000 - (now - prev.lastSentAt)) / 1000);
    res.status(429).json({ error: `Please wait ${waitSec}s before requesting another code.` });
    return;
  }

  const user = await Store.findUserByEmail(normalizedEmail);
  if (!user || user.isVerified) {
    res.json({
      sent: true,
      message: 'If this email has an unverified account, a verification code has been sent.',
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
    user = await Store.createUser({
      name: name || `Guest ${phone.slice(-4)}`,
      phone,
      role: 'CUSTOMER',
      isVerified: true,
    });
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
  const { passwordHash: _ph, ...safeUser } = user;
  res.json({ user: safeUser });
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
app.get('/api/coupons', async (_req, res) => {
  const coupons = await Store.listCoupons();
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
    req.user?.userId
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
  res.json(await buildCartResponse(ownerKey, lat, lng, fulfillment));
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
  res.json(await buildCartResponse(ownerKey));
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
  res.json(await buildCartResponse(ownerKey));
});

app.delete('/api/cart/items/:itemKey', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  const key = decodeURIComponent(req.params.itemKey);
  cart.items = cart.items.filter((i) => i.itemKey !== key);
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey));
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
    req.user?.userId
  );
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  cart.couponCode = check.coupon.code;
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey));
});

app.delete('/api/cart/coupon', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  cart.couponCode = null;
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey));
});

app.delete('/api/cart', attachOptionalAuth, async (req: AuthedRequest, res) => {
  const ownerKey = getCartOwnerKey(req);
  const cart = await Store.getCart(ownerKey);
  cart.items = [];
  cart.restaurantId = null;
  cart.couponCode = null;
  await Store.saveCart(cart);
  res.json(await buildCartResponse(ownerKey));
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
  paymentMethod: z.enum(['DIRECT_UPI', 'COD']).default('DIRECT_UPI'),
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

// Step 1: Validate cart, address, serviceability, and lock payable amount BEFORE creating any order
app.post('/api/payments/upi-intent', requireAuth, async (req: AuthedRequest, res) => {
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

  if (!isDirectUpiConfigured()) {
    res.status(400).json({
      error:
        'Merchant UPI ID is not configured yet. Add MERCHANT_UPI_ID and MERCHANT_UPI_NAME in Settings → Secrets to accept Direct UPI payments.',
      code: 'UPI_NOT_CONFIGURED',
    });
    return;
  }

  const ownerKey = getCartOwnerKey(req);
  let cartState = await buildCartResponse(ownerKey, address?.lat, address?.lng, fulfillmentType);
  if (cartState.items.length === 0 && typeof req.headers['x-guest-id'] === 'string') {
    const guestKey = `guest:${String(req.headers['x-guest-id']).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
    cartState = await buildCartResponse(guestKey, address?.lat, address?.lng, fulfillmentType);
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

  res.json({
    paymentRef,
    payableAmount,
    loyaltyDiscount,
    bill: {
      ...cartState.bill,
      discountAmount: cartState.bill.discountAmount + loyaltyDiscount,
      grandTotal: payableAmount,
    },
    merchantId: APP_CONFIG.upi.merchantId,
    merchantName: APP_CONFIG.upi.merchantName,
    restaurantName: cartState.restaurant.name,
  });
});

// Step 2: Create order ONLY AFTER customer pays via UPI and submits a valid 12-digit UTR
app.post('/api/orders/checkout', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Direct UPI payment with a valid 12-digit UTR is required to place an order.',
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

  if (isCod) {
    if (!feeSettings.codEnabled) {
      res.status(400).json({ error: 'Cash on Delivery is currently disabled. Please pay via Direct UPI.' });
      return;
    }
  } else {
    if (!isDirectUpiConfigured()) {
      res.status(400).json({
        error:
          'Merchant UPI ID is not configured yet. Add MERCHANT_UPI_ID and MERCHANT_UPI_NAME in Settings → Secrets to accept Direct UPI payments.',
        code: 'UPI_NOT_CONFIGURED',
      });
      return;
    }
    if (!utr || !/^\d{12}$/.test(utr)) {
      res.status(400).json({ error: 'Enter a valid 12-digit numeric UPI UTR / reference number.' });
      return;
    }
    if (await Store.isUtrUsed(utr)) {
      res.status(409).json({
        error: 'This 12-digit UTR reference has already been used on another order. Please enter your new payment UTR.',
      });
      return;
    }
  }

  const ownerKey = getCartOwnerKey(req);
  let cartState = await buildCartResponse(
    ownerKey,
    address?.lat,
    address?.lng,
    fulfillmentType
  );
  if (cartState.items.length === 0 && typeof req.headers['x-guest-id'] === 'string') {
    const guestKey = `guest:${String(req.headers['x-guest-id']).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
    cartState = await buildCartResponse(guestKey, address?.lat, address?.lng, fulfillmentType);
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

  if (isCod && finalPricing.grandTotal > Number(feeSettings.codMaxOrderAmount ?? 1500)) {
    res.status(400).json({
      error: `Cash on Delivery is available up to ₹${feeSettings.codMaxOrderAmount ?? 1500}. Please pay via Direct UPI.`,
    });
    return;
  }

  const orderNumber =
    paymentRef && /^KJ-\d{6}-\d{3}$/.test(paymentRef)
      ? paymentRef
      : `KJ-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;

  const deliveryOtp = fulfillmentType === 'DELIVERY' ? String(crypto.randomInt(1000, 9999)) : undefined;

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
        note: isCod
          ? `Order placed with Cash on Delivery (₹${finalPricing.grandTotal} payable on handover).`
          : `UPI payment submitted (UTR: ${utr}). Awaiting verification from Khao Ji team.`,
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
    paymentMethod,
    paymentStatus: isCod ? 'PENDING' : 'VERIFICATION_PENDING',
    utrReference: isCod ? undefined : utr,
    deliveryOtp,
    deliveryOtpHash: deliveryOtp ? hashOtp(deliveryOtp) : undefined,
    etaMinutes: cartState.restaurant.avgPrepTimeMins + (fulfillmentType === 'DELIVERY' ? 12 : 0),
  });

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
    title: `Order ${order.orderNumber} received`,
    body: isCod
      ? `Cash on Delivery order confirmed for ₹${order.pricing.grandTotal}.`
      : `UPI UTR ${utr} submitted for ₹${order.pricing.grandTotal}. Verification pending.`,
    type: 'ORDER',
  });

  // Alert restaurant owners and super admins immediately
  await notifyUsersByRole(
    ['SUPER_ADMIN', 'RESTAURANT_OWNER'],
    isCod ? `New COD Order ${order.orderNumber}` : `New UPI Order ${order.orderNumber}`,
    isCod
      ? `${order.restaurantSnapshot.name} · ₹${order.pricing.grandTotal} Cash on Delivery`
      : `${order.restaurantSnapshot.name} · ₹${order.pricing.grandTotal} · UTR ${utr}`,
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
  res.json(await buildCartResponse(ownerKey));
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

app.get(
  '/api/restaurant/overview',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (_req: AuthedRequest, res) => {
    const [restaurants, orders] = await Promise.all([
      Store.listRestaurants({}),
      Store.listAllOrders(),
    ]);
    res.json({ restaurants, orders });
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
    const rest = await Store.getRestaurantById(req.params.id);
    if (!rest) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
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
    const rest = await Store.getRestaurantById(req.params.id);
    if (!rest) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const [orders, reviews, settings, meta] = await Promise.all([
      Store.listAllOrders(),
      Store.listRestaurantReviews(req.params.id),
      AdminStore.getSettings(),
      OpsStore.getRestaurantMeta(req.params.id),
    ]);
    const commissionPercent =
      typeof rest.commissionPercent === 'number' ? rest.commissionPercent : settings.defaultCommissionPercent;
    const analytics = await OpsStore.getRestaurantAnalytics(
      req.params.id,
      orders,
      commissionPercent,
      reviews.map((r) => ({ restaurantRating: r.restaurantRating, comment: r.comment, createdAt: r.createdAt }))
    );
    res.json({ analytics, meta });
  }
);

app.patch(
  '/api/restaurant/:id/settings',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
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
    const items = await Store.listRestaurantMenuItems(req.params.id);
    res.json({ items });
  }
);

app.post(
  '/api/restaurant/:id/menu',
  requireAuth,
  requireRole(['RESTAURANT_OWNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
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

// =========================================================================
// DELIVERY PARTNER PORTAL (PHASE 3)
// =========================================================================
app.get(
  '/api/delivery/overview',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const [online, allOrders, ext, settings] = await Promise.all([
      Store.isPartnerOnline(req.user!.userId),
      Store.listAllOrders(),
      OpsStore.getDeliveryExt(req.user!.userId),
      AdminStore.getSettings(),
    ]);
    const rejectedIds = new Set(OpsStore.getPartnerRejectedOrderIds(req.user!.userId));
    const available = allOrders.filter(
      (o) => o.fulfillmentType === 'DELIVERY' && o.status === 'READY' && !o.deliveryPartnerUserId && !rejectedIds.has(o.id)
    );
    const active = allOrders.filter(
      (o) =>
        ['PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status) &&
        (req.user!.role === 'SUPER_ADMIN' || !o.deliveryPartnerUserId || o.deliveryPartnerUserId === req.user!.userId)
    );
    const completed = allOrders.filter(
      (o) =>
        o.status === 'DELIVERED' &&
        (req.user!.role === 'SUPER_ADMIN' || !o.deliveryPartnerUserId || o.deliveryPartnerUserId === req.user!.userId)
    );

    const minPayout = Number(settings.deliveryPartnerPayoutMin || 30);
    const payoutOf = (o: any) => Math.max(minPayout, Math.round(Number(o.pricing?.deliveryFee || 0)));
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekStart = todayStart - 6 * 86_400_000;
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const totalEarnings = completed.reduce((s, o) => s + payoutOf(o), 0) + ext.incentivesBalance - ext.penaltiesBalance;
    const todayEarnings = completed
      .filter((o) => new Date(o.updatedAt || o.createdAt).getTime() >= todayStart)
      .reduce((s, o) => s + payoutOf(o), 0);
    const weekEarnings = completed
      .filter((o) => new Date(o.updatedAt || o.createdAt).getTime() >= weekStart)
      .reduce((s, o) => s + payoutOf(o), 0);
    const monthEarnings = completed
      .filter((o) => new Date(o.updatedAt || o.createdAt).getTime() >= monthStart)
      .reduce((s, o) => s + payoutOf(o), 0);
    const codCollected = completed
      .filter((o) => o.paymentMethod === 'COD')
      .reduce((s, o) => s + Number(o.pricing?.grandTotal || 0), 0);

    res.json({
      online,
      available,
      active,
      completed,
      totalEarnings: Math.round(totalEarnings),
      todayEarnings: Math.round(todayEarnings),
      weekEarnings: Math.round(weekEarnings),
      monthEarnings: Math.round(monthEarnings),
      incentives: ext.incentivesBalance,
      penalties: ext.penaltiesBalance,
      codCollected: Math.round(codCollected),
      profile: ext,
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
    res.json({ ok: true, lat: parsed.data.lat, lng: parsed.data.lng });
  }
);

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

// Super Admin partner inquiries (with optional role promotion!)
app.get(
  '/api/admin/inquiries',
  requireAuth,
  requireRole(['SUPER_ADMIN']),
  async (_req: AuthedRequest, res) => {
    const inquiries = await Store.listPartnerInquiries();
    res.json({ inquiries });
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
    if (parsed.data.status === 'APPROVED' && parsed.data.promoteUser !== false) {
      const nextRole = inquiry.type === 'DELIVERY' ? 'DELIVERY_PARTNER' : 'RESTAURANT_OWNER';
      promoted = await AdminStore.promoteUserByEmail(inquiry.email, nextRole);
    }
    await AdminStore.logAudit({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      action: `INQUIRY_${parsed.data.status}`,
      resourceType: 'PARTNER_INQUIRY',
      resourceId: inquiry.id,
      details: { type: inquiry.type, email: inquiry.email, promoted },
    });
    res.json({ inquiry, promoted });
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

app.post('/api/onboarding/partner', async (req, res) => {
  const parsed = z
    .object({
      type: z.enum(['RESTAURANT', 'DELIVERY']),
      name: z.string().trim().min(2).max(100),
      businessName: z.string().trim().max(120).optional(),
      phone: z.string().trim().regex(/^[6-9]\d{9}$/),
      email: z.string().trim().email(),
      area: z.string().trim().min(2).max(120),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid onboarding details.' });
    return;
  }
  const inquiry = await Store.addPartnerInquiry(parsed.data);
  res.status(201).json({ inquiry, message: 'Application received. Admin review happens in Phase 4.' });
});

// 404 for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Global error handler — never leak internal stack traces to clients
app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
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
