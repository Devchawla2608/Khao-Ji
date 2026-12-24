import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { APP_CONFIG } from '../config.ts';

export type UserRole = 'CUSTOMER' | 'RESTAURANT_OWNER' | 'DELIVERY_PARTNER' | 'SUPER_ADMIN';

export interface TokenPayload {
  userId: string;
  role: UserRole;
  name: string;
  email?: string;
  phone?: string;
  tokenVersion?: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashOtp(otp: string): string {
  return crypto.createHmac('sha256', APP_CONFIG.jwtSecret).update(otp).digest('hex');
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, APP_CONFIG.jwtSecret, { expiresIn: '7d' });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, APP_CONFIG.jwtSecret) as TokenPayload;
  } catch {
    return null;
  }
}

export function generateReferralCode(name: string): string {
  const prefix = name
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, 'K');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}${suffix}`;
}

export function calculateHaversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export interface FeeConfig {
  defaultCommissionPercent: number;
  platformFeeFixed: number;
  platformFeePercent: number;
  gstPercent: number;
  baseDeliveryFee: number;
  perKmDeliveryFee: number;
  codEnabled?: boolean;
  codMaxOrderAmount?: number;
  freeDeliveryThreshold: number;
  rainModeEnabled: boolean;
  rainFee: number;
  otherChargesEnabled: boolean;
  otherChargesLabel: string;
  otherChargesAmount: number;
  deliveryPartnerPayoutMin: number;
}

export interface BillCalculation {
  subtotal: number;
  packagingFee: number;
  deliveryFee: number;
  platformFee: number;
  rainFee: number;
  otherCharges: number;
  otherChargesLabel: string;
  taxAmount: number;
  discountAmount: number;
  grandTotal: number;
}

export function calculateBill(params: {
  subtotal: number;
  packagingFee: number;
  baseDeliveryFee: number;
  distanceKm: number;
  fulfillmentType: 'DELIVERY' | 'TAKEAWAY';
  feeConfig?: Partial<FeeConfig>;
  coupon?: {
    discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_DELIVERY';
    discountValue: number;
    minOrderAmount: number;
    maxDiscountAmount: number;
    waiveAllFees?: boolean;
  } | null;
}): BillCalculation {
  const cfg = params.feeConfig;
  const freeThreshold = cfg?.freeDeliveryThreshold ?? APP_CONFIG.fees.freeDeliveryThreshold;
  const perKmFee = cfg?.perKmDeliveryFee ?? APP_CONFIG.fees.perKmDeliveryFee;
  const platformFeeFixed = cfg?.platformFeeFixed ?? APP_CONFIG.fees.platformFee;
  const platformFeePercent = cfg?.platformFeePercent ?? 0;
  const gstRate = typeof cfg?.gstPercent === 'number' ? cfg.gstPercent / 100 : APP_CONFIG.fees.gstRate;

  const subtotal = Math.max(0, Math.round(params.subtotal));
  const packagingFee = subtotal > 0 ? Math.round(params.packagingFee) : 0;
  let deliveryFee = 0;

  if (subtotal > 0 && params.fulfillmentType === 'DELIVERY') {
    if (freeThreshold > 0 && subtotal >= freeThreshold) {
      deliveryFee = 0;
    } else {
      const distanceExtra = Math.max(0, params.distanceKm - 2) * perKmFee;
      const baseFee = typeof cfg?.baseDeliveryFee === 'number' ? cfg.baseDeliveryFee : params.baseDeliveryFee;
      deliveryFee = Math.round(baseFee + distanceExtra);
    }
  }

  const platformFee =
    subtotal > 0 ? Math.round(platformFeeFixed + (subtotal * platformFeePercent) / 100) : 0;
  const rainFee =
    subtotal > 0 && params.fulfillmentType === 'DELIVERY' && cfg?.rainModeEnabled
      ? Math.max(0, Math.round(cfg.rainFee || 0))
      : 0;
  const otherCharges =
    subtotal > 0 && cfg?.otherChargesEnabled ? Math.max(0, Math.round(cfg.otherChargesAmount || 0)) : 0;
  const otherChargesLabel = otherCharges > 0 ? cfg?.otherChargesLabel || 'Other charges' : '';

  if (params.coupon?.waiveAllFees && subtotal >= params.coupon.minOrderAmount) {
    const fullWaiver = subtotal + packagingFee + deliveryFee + platformFee + rainFee + otherCharges;
    return {
      subtotal,
      packagingFee,
      deliveryFee,
      platformFee,
      rainFee,
      otherCharges,
      otherChargesLabel,
      taxAmount: 0,
      discountAmount: fullWaiver,
      grandTotal: 0,
    };
  }

  let discountAmount = 0;
  if (params.coupon && subtotal >= params.coupon.minOrderAmount) {
    if (params.coupon.discountType === 'PERCENTAGE') {
      discountAmount = Math.round((subtotal * params.coupon.discountValue) / 100);
      if (params.coupon.maxDiscountAmount > 0) {
        discountAmount = Math.min(discountAmount, params.coupon.maxDiscountAmount);
      }
    } else if (params.coupon.discountType === 'FIXED') {
      discountAmount = Math.min(subtotal, Math.round(params.coupon.discountValue));
    } else if (params.coupon.discountType === 'FREE_DELIVERY') {
      discountAmount = deliveryFee;
    }
  }

  const taxableAmount = Math.max(
    0,
    subtotal - (params.coupon?.discountType === 'FREE_DELIVERY' ? 0 : discountAmount)
  );
  const taxAmount = Math.round(taxableAmount * gstRate);
  const grandTotal = Math.max(
    0,
    subtotal + packagingFee + deliveryFee + platformFee + rainFee + otherCharges + taxAmount - discountAmount
  );

  return {
    subtotal,
    packagingFee,
    deliveryFee,
    platformFee,
    rainFee,
    otherCharges,
    otherChargesLabel,
    taxAmount,
    discountAmount,
    grandTotal,
  };
}

