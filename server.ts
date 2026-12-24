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
import { AdminStore } from './server/db/adminStore.ts';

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

// Baseline security headers (no X-Frame-Options so AI Studio preview iframe works smoothly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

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
  if (!restaurant) {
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
  const coupon = cart.couponCode ? await Store.findCouponByCode(cart.couponCode) : null;

  const validCoupon =
    coupon &&
    coupon.isActive &&
    subtotal >= coupon.minOrderAmount &&
    (!coupon.restaurantId || coupon.restaurantId === restaurant.id)
      ? coupon
      : null;

  const bill = calculateBill({
    subtotal,
    packagingFee: restaurant.packagingFee,
    baseDeliveryFee: restaurant.deliveryFee,
    distanceKm,
    fulfillmentType,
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
    minOrderShortfall: Math.max(0, restaurant.minOrderAmount - subtotal),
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
const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number').optional().or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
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
  const user = await Store.createUser({
    name,
    email,
    phone: phone || undefined,
    passwordHash: hashPassword(password),
    role: role || 'CUSTOMER',
    isVerified: false,
  });
  if (referralCode) {
    await AdminStore.recordReferralSignup(user.id, referralCode).catch(() => {});
  }
  const token = signToken({
    userId: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    phone: user.phone,
  });
  const { passwordHash: _ph, ...safeUser } = user;
  res.status(201).json({ token, user: safeUser });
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
  if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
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
  const coupon = await Store.findCouponByCode(parsed.data.code);
  if (!coupon || !coupon.isActive) {
    res.status(404).json({ error: 'Coupon code is invalid or expired.' });
    return;
  }
  if (parsed.data.subtotal < coupon.minOrderAmount) {
    res.status(400).json({
      error: `Add ₹${coupon.minOrderAmount - parsed.data.subtotal} more to use ${coupon.code}.`,
    });
    return;
  }
  if (coupon.restaurantId && parsed.data.restaurantId && coupon.restaurantId !== parsed.data.restaurantId) {
    res.status(400).json({ error: 'This coupon is not valid for the selected restaurant.' });
    return;
  }
  res.json({ valid: true, coupon });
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
  const coupon = await Store.findCouponByCode(parsed.data.code);
  if (!coupon || !coupon.isActive) {
    res.status(404).json({ error: 'Coupon not found or expired.' });
    return;
  }
  if (subtotal < coupon.minOrderAmount) {
    res.status(400).json({
      error: `Minimum order ₹${coupon.minOrderAmount} required for ${coupon.code}.`,
    });
    return;
  }
  cart.couponCode = coupon.code;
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
// CHECKOUT (DIRECT UPI & CASH ON DELIVERY)
// =========================================================================
const checkoutSchema = z.object({
  fulfillmentType: z.enum(['DELIVERY', 'TAKEAWAY']).default('DELIVERY'),
  paymentMethod: z.enum(['COD', 'DIRECT_UPI']).default('COD'),
  contactlessDelivery: z.boolean().default(false),
  useLoyaltyPoints: z.boolean().default(false),
  scheduledFor: z.string().optional(),
  address: z
    .object({
      label: z.string().default('Home'),
      recipientName: z.string().trim().min(2),
      phone: z.string().trim().regex(/^[6-9]\d{9}$/),
      fullAddress: z.string().trim().min(5),
      landmark: z.string().default(''),
      deliveryInstructions: z.string().default(''),
      lat: z.number(),
      lng: z.number(),
    })
    .optional(),
});

app.post('/api/orders/checkout', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkout payload.' });
    return;
  }

  const { fulfillmentType, paymentMethod, contactlessDelivery, useLoyaltyPoints, scheduledFor, address } = parsed.data;
  if (fulfillmentType === 'DELIVERY' && !address) {
    res.status(400).json({ error: 'Please select or enter a delivery address.' });
    return;
  }

  if (paymentMethod === 'DIRECT_UPI' && !isDirectUpiConfigured()) {
    res.status(400).json({
      error:
        'Merchant UPI ID is not configured yet. Add MERCHANT_UPI_ID and MERCHANT_UPI_NAME in Settings → Secrets, or select Cash on Delivery.',
      code: 'UPI_NOT_CONFIGURED',
    });
    return;
  }

  const ownerKey = getCartOwnerKey(req);
  // Check guest cart fallback if user just signed in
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
  if (cartState.minOrderShortfall > 0) {
    res.status(400).json({
      error: `Minimum order value is ₹${cartState.restaurant.minOrderAmount}. Add ₹${cartState.minOrderShortfall} more.`,
    });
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

  const orderNumber = `KTR-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;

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
        note:
          paymentMethod === 'COD'
            ? 'Order placed with Cash on Delivery.'
            : 'Order placed — scan UPI QR and submit your 12-digit UTR for manual verification.',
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
    paymentStatus: 'PENDING',
    etaMinutes: cartState.restaurant.avgPrepTimeMins + (fulfillmentType === 'DELIVERY' ? 12 : 0),
  });

  if (loyaltyDiscount > 0) {
    await AdminStore.adjustLoyaltyPoints(
      req.user!.userId,
      -loyaltyDiscount,
      'REDEEM',
      `Redeemed on order ${order.orderNumber}`,
      order.id
    );
  }

  // Clear both user cart & guest cart if merged
  const userCart = await Store.getCart(ownerKey);
  userCart.items = [];
  userCart.restaurantId = null;
  userCart.couponCode = null;
  await Store.saveCart(userCart);

  await Store.addNotification({
    userId: req.user!.userId,
    title: `Order ${order.orderNumber} confirmed`,
    body: `Placed at ${order.restaurantSnapshot.name} · ₹${order.pricing.grandTotal}`,
    type: 'ORDER',
  });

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
      await notifyOrderChange(
        updated,
        `Payment verified for ${order.orderNumber}`,
        'Your kitchen has accepted your order.'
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
  res.json({ order });
});

app.get('/api/orders/:id/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'CONNECTED', orderId: req.params.id })}\n\n`);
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
  const nextPaymentStatus = order.paymentStatus === 'PAID' ? 'REFUND_INITIATED' : 'PENDING';
  const updated = await Store.updateOrderStatus(order.id, 'CANCELLED', reason, {
    cancellationReason: reason,
    paymentStatus: nextPaymentStatus,
  });
  emitOrderUpdate(order.id, updated);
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
    const ok = await Store.setRestaurantOpen(req.params.id, parsed.data.isOpen);
    if (!ok) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    res.json({ ok: true, isOpen: parsed.data.isOpen });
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
    const parsed = z.object({ isAvailable: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide isAvailable boolean.' });
      return;
    }
    const ok = await Store.setMenuItemAvailability(req.params.itemId, parsed.data.isAvailable);
    if (!ok) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    res.json({ ok: true, isAvailable: parsed.data.isAvailable });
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
    const [online, allOrders] = await Promise.all([
      Store.isPartnerOnline(req.user!.userId),
      Store.listAllOrders(),
    ]);
    const available = allOrders.filter(
      (o) => o.fulfillmentType === 'DELIVERY' && o.status === 'READY'
    );
    const active = allOrders.filter((o) =>
      ['PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status)
    );
    const completed = allOrders.filter((o) => o.status === 'DELIVERED');
    const totalEarnings = completed.reduce(
      (sum, o) => sum + Math.max(30, o.pricing?.deliveryFee || 35),
      0
    );
    res.json({ online, available, active, completed, totalEarnings });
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
    const online = await Store.setPartnerOnline(req.user!.userId, parsed.data.online);
    res.json({ online });
  }
);

app.post(
  '/api/delivery/orders/:id/accept',
  requireAuth,
  requireRole(['DELIVERY_PARTNER', 'SUPER_ADMIN']),
  async (req: AuthedRequest, res) => {
    const order = await Store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (order.status !== 'READY' || order.fulfillmentType !== 'DELIVERY') {
      res.status(400).json({ error: 'This order is not ready for delivery pickup.' });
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
    }
    await notifyOrderChange(
      updated,
      `Order ${order.orderNumber}: ${parsed.data.status.replace(/_/g, ' ')}`,
      noteMap[parsed.data.status]
    );
    res.json({ order: updated });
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

// Customer Support Tickets
app.get('/api/support', requireAuth, async (req: AuthedRequest, res) => {
  const tickets = await AdminStore.listTickets(req.user!.userId);
  res.json({ tickets });
});

app.post('/api/support', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      orderId: z.string().optional(),
      subject: z.string().trim().min(3).max(120),
      description: z.string().trim().min(5).max(1000),
      category: z.enum(['ORDER_ISSUE', 'PAYMENT', 'REFUND', 'ACCOUNT']).default('ORDER_ISSUE'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid support ticket.' });
    return;
  }
  const ticket = await AdminStore.createTicket({ userId: req.user!.userId, ...parsed.data });
  res.status(201).json({ ticket });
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
    res.json({ inquiry, promoted });
  }
);

// Super Admin CRUD: Users & Roles
app.get('/api/admin/users', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ users: await AdminStore.listUsers() });
});

app.patch('/api/admin/users/:id/role', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const parsed = z
    .object({ role: z.enum(['CUSTOMER', 'RESTAURANT_OWNER', 'DELIVERY_PARTNER', 'SUPER_ADMIN']) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }
  const user = await AdminStore.setUserRole(req.params.id, parsed.data.role);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user });
});

// Super Admin CRUD: Restaurants
app.get('/api/admin/restaurants', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ restaurants: await Store.listRestaurants({}) });
});

app.post('/api/admin/restaurants', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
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
  res.status(201).json({ restaurant });
});

app.delete('/api/admin/restaurants/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const ok = await AdminStore.deleteRestaurant(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Restaurant not found.' });
    return;
  }
  res.json({ ok: true });
});

// Super Admin CRUD: Coupons
app.get('/api/admin/coupons', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ coupons: await AdminStore.listAllCoupons() });
});

app.post('/api/admin/coupons', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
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
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon data.' });
    return;
  }
  const coupon = await AdminStore.createCoupon(parsed.data);
  res.status(201).json({ coupon });
});

app.patch('/api/admin/coupons/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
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

app.delete('/api/admin/coupons/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const ok = await AdminStore.deleteCoupon(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Coupon not found.' });
    return;
  }
  res.json({ ok: true });
});

// Super Admin CRUD: Refunds
app.get('/api/admin/refunds', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ refunds: await AdminStore.listRefunds() });
});

app.post('/api/admin/refunds', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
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
  const refund = await AdminStore.createRefund({
    orderId: order.id,
    orderNumber: order.orderNumber,
    amountRupees: parsed.data.amountRupees,
    reason: parsed.data.reason,
  });
  res.status(201).json({ refund });
});

app.patch('/api/admin/refunds/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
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
  res.json({ refund });
});

// Super Admin CRUD: Support Tickets
app.get('/api/admin/tickets', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ tickets: await AdminStore.listTickets() });
});

app.patch('/api/admin/tickets/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const parsed = z
    .object({ status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  const ticket = await AdminStore.updateTicketStatus(req.params.id, parsed.data.status);
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found.' });
    return;
  }
  res.json({ ticket });
});

// Super Admin CRUD: Restaurant Payouts
app.get('/api/admin/payouts', requireAuth, requireRole(['SUPER_ADMIN']), async (_req, res) => {
  res.json({ payouts: await AdminStore.listPayouts() });
});

app.post('/api/admin/payouts', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
  const parsed = z
    .object({
      restaurantId: z.string().trim().min(2),
      commissionPercent: z.number().min(0).max(50).default(15),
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
    res.status(201).json({ payout });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to generate payout.' });
  }
});

app.patch('/api/admin/payouts/:id', requireAuth, requireRole(['SUPER_ADMIN']), async (req, res) => {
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
