import crypto from 'crypto';

// Keep ephemeral fallback secret strictly in memory (never written to files or .env.example)
const EPHEMERAL_JWT_SECRET = crypto.randomBytes(32).toString('hex');

export const APP_CONFIG = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  cityName: process.env.APP_CITY_NAME?.trim() || 'Anupgarh',
  stateName: process.env.APP_STATE_NAME?.trim() || 'Rajasthan',
  country: 'India',
  currency: 'INR',
  currencySymbol: '₹',
  timezone: 'Asia/Kolkata',
  defaultCenter: {
    lat: Number(process.env.APP_CENTER_LAT) || 29.1903,
    lng: Number(process.env.APP_CENTER_LNG) || 73.2089,
  },
  mongoUri: process.env.MONGODB_URI?.trim() || '',
  jwtSecret: process.env.JWT_SECRET?.trim() || EPHEMERAL_JWT_SECRET,
  upi: {
    merchantId: process.env.MERCHANT_UPI_ID?.trim() || '',
    merchantName: process.env.MERCHANT_UPI_NAME?.trim() || 'Khao Ji',
  },
  admin: {
    email: process.env.ADMIN_EMAIL?.trim().toLowerCase() || '',
    password: process.env.ADMIN_PASSWORD || '',
  },
  cloudinary: {
    configured: Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
    ),
  },
  fcm: {
    configured: Boolean(
      process.env.FCM_PROJECT_ID &&
        process.env.FCM_CLIENT_EMAIL &&
        process.env.FCM_PRIVATE_KEY
    ),
  },
  sms: {
    configured: Boolean(process.env.SMS_API_KEY),
  },
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID?.trim() || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET?.trim() || '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '',
    modeOverride: process.env.RAZORPAY_MODE?.trim().toLowerCase() || '',
  },
  fees: {
    platformFee: 7,
    gstRate: 0.05, // 5% GST on restaurant food & services
    freeDeliveryThreshold: 499,
    baseDeliveryFee: 29,
    perKmDeliveryFee: 8,
  },
};

export const isDirectUpiConfigured = () =>
  Boolean(APP_CONFIG.upi.merchantId && /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(APP_CONFIG.upi.merchantId));

export const isRazorpayConfigured = () =>
  Boolean(APP_CONFIG.razorpay.keyId && APP_CONFIG.razorpay.keySecret);

export const isRazorpayWebhookConfigured = () =>
  Boolean(APP_CONFIG.razorpay.webhookSecret);

export const getRazorpayMode = (): 'test' | 'live' | null => {
  if (!isRazorpayConfigured()) return null;
  if (APP_CONFIG.razorpay.modeOverride === 'live') return 'live';
  if (APP_CONFIG.razorpay.modeOverride === 'test') return 'test';
  if (APP_CONFIG.razorpay.keyId.startsWith('rzp_live_')) return 'live';
  return 'test';
};

export const isEnvAdminConfigured = () =>
  Boolean(
    APP_CONFIG.admin.email &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(APP_CONFIG.admin.email) &&
      APP_CONFIG.admin.password.length >= 8
  );
