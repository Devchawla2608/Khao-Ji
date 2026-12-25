export type UserRole = 'CUSTOMER' | 'RESTAURANT_OWNER' | 'DELIVERY_PARTNER' | 'SUPER_ADMIN';

export interface PartnerInfo {
  type: 'RESTAURANT' | 'DELIVERY';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  businessName?: string;
}

export interface User {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  avatarUrl?: string;
  dateOfBirth?: string;
  role: UserRole;
  partnerInfo?: PartnerInfo | null;
  isVerified: boolean;
  referralCode: string;
  loyaltyPoints: number;
  notificationSettings: {
    orderUpdates: boolean;
    promotions: boolean;
    securityAlerts: boolean;
    pushEnabled: boolean;
  };
  createdAt: string;
}

export function getPartnerTypeForUser(user?: User | null): 'RESTAURANT' | 'DELIVERY' | null {
  if (!user) return null;
  if (user.role === 'RESTAURANT_OWNER') return 'RESTAURANT';
  if (user.role === 'DELIVERY_PARTNER') return 'DELIVERY';
  if (user.role === 'CUSTOMER' && user.partnerInfo && user.partnerInfo.status !== 'REJECTED') {
    return user.partnerInfo.type;
  }
  return null;
}

export function getHomeRouteForUser(user?: User | null): string {
  if (!user) return '/';
  if (user.role === 'SUPER_ADMIN') return '/admin';
  const partnerType = getPartnerTypeForUser(user);
  if (partnerType === 'RESTAURANT') return '/restaurant-dashboard';
  if (partnerType === 'DELIVERY') return '/delivery-dashboard';
  return '/';
}

export interface CustomizationOption {
  label: string;
  priceDelta: number;
  isVeg: boolean;
}

export interface CustomizationGroup {
  id: string;
  name: string;
  type: 'SINGLE' | 'MULTI';
  isRequired: boolean;
  maxSelect: number;
  options: CustomizationOption[];
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryName: string;
  name: string;
  description: string;
  imageUrl: string;
  price: number;
  discountedPrice?: number;
  isVeg: boolean;
  isBestseller: boolean;
  isAvailable: boolean;
  spiceLevel: 'Mild' | 'Medium' | 'Spicy' | 'None';
  prepTimeMins: number;
  rating: number;
  ratingCount: number;
  customizations: CustomizationGroup[];
  restaurantName?: string;
  restaurantSlug?: string;
  avgPrepTimeMins?: number;
}

export interface Restaurant {
  id: string;
  slug: string;
  name: string;
  description: string;
  coverImage: string;
  gallery: string[];
  cuisines: string[];
  category: 'Restaurant' | 'Cloud Kitchen' | 'Cafe' | 'Bakery' | 'Street Food';
  isPureVeg: boolean;
  hasVeg: boolean;
  hasNonVeg: boolean;
  averageCostForTwo: number;
  priceRange: 1 | 2 | 3 | 4;
  rating: number;
  reviewCount: number;
  avgPrepTimeMins: number;
  deliveryRadiusKm: number;
  deliveryFee: number;
  packagingFee: number;
  minOrderAmount: number;
  contactPhone: string;
  address: {
    line1: string;
    landmark: string;
    city: string;
    state: string;
    pincode: string;
  };
  location: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  isOpen: boolean;
  isApproved?: boolean;
  isBanned?: boolean;
  banReason?: string;
  commissionPercent?: number;
  isFeatured: boolean;
  isNewlyLaunched: boolean;
  isDemo: boolean;
  offerBanner: string;
  operatingHours: string;
  distanceKm: number;
  serviceable: boolean;
}

export interface Coupon {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_DELIVERY';
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number;
  firstOrderOnly: boolean;
  adminOnly?: boolean;
  waiveAllFees?: boolean;
  restaurantId?: string;
  validUntil: string;
}

export interface CartItem {
  itemKey: string;
  foodItemId: string;
  name: string;
  imageUrl: string;
  isVeg: boolean;
  unitPrice: number;
  quantity: number;
  selectedCustomizations: { groupName: string; label: string; priceDelta: number }[];
  specialInstructions: string;
}

export interface CartState {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    coverImage: string;
    deliveryRadiusKm: number;
    minOrderAmount: number;
    avgPrepTimeMins: number;
    isOpen: boolean;
    address: Restaurant['address'];
    location: Restaurant['location'];
  } | null;
  items: CartItem[];
  couponCode: string | null;
  coupon: Coupon | null;
  bill: {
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
  distanceKm: number;
  serviceable: boolean;
  minOrderShortfall: number;
}

export interface Address {
  id: string;
  label: 'Home' | 'Work' | 'Other';
  recipientName: string;
  phone: string;
  houseNumber: string;
  apartment: string;
  floor: string;
  street: string;
  landmark: string;
  city: string;
  state: string;
  pincode: string;
  deliveryInstructions: string;
  location: { type: 'Point'; coordinates: [number, number] };
  isDefault: boolean;
}

export interface Order {
  id: string;
  orderNumber: string;
  restaurantId: string;
  restaurantSnapshot: {
    name: string;
    slug: string;
    address: string;
    phone: string;
    location: { type: 'Point'; coordinates: [number, number] };
  };
  fulfillmentType: 'DELIVERY' | 'TAKEAWAY';
  status: string;
  statusHistory: { status: string; note: string; at: string }[];
  items: {
    foodItemId: string;
    name: string;
    isVeg: boolean;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    customizations: { groupName: string; label: string; priceDelta: number }[];
    specialInstructions: string;
  }[];
  addressSnapshot: {
    label: string;
    recipientName: string;
    phone: string;
    fullAddress: string;
    landmark: string;
    deliveryInstructions: string;
    location: { type: 'Point'; coordinates: [number, number] };
  };
  contactlessDelivery: boolean;
  scheduledFor?: string;
  couponCode?: string;
  pricing: CartState['bill'];
  paymentMethod: string;
  paymentStatus: string;
  paymentMode?: 'test' | 'live';
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  utrReference?: string;
  etaMinutes: number;
  deliveryOtp?: string;
  cancellationReason?: string;
  hasReview?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Review {
  id: string;
  userName: string;
  restaurantRating: number;
  deliveryRating?: number;
  comment: string;
  helpfulVotes: number;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export interface HealthInfo {
  ok: boolean;
  brand: string;
  database: {
    configured: boolean;
    connected: boolean;
    mode: 'mongodb_atlas' | 'demo_preview_store';
  };
  collectionsDefined: number;
  serviceArea: {
    city: string;
    state: string;
    country: string;
    currencySymbol: string;
    timezone: string;
    center: { lat: number; lng: number };
  };
  integrations: {
    mongodb: boolean;
    directUpi: boolean;
    razorpay?: boolean;
    razorpayMode?: 'test' | 'live' | null;
    razorpayWebhookConfigured?: boolean;
    autoVerifyPayments?: boolean;
    cloudinary: boolean;
    fcm: boolean;
    smsOtp: boolean;
    smtp?: boolean;
    googleMaps: boolean;
  };
  upi: {
    configured: boolean;
    merchantId: string;
    merchantName: string;
  };
}

export interface PaymentTransaction {
  id: string;
  orderId?: string;
  orderNumber?: string;
  paymentRef?: string;
  userId: string;
  provider: 'RAZORPAY' | 'DIRECT_UPI' | 'COD' | 'ADMIN_COUPON';
  mode: 'test' | 'live';
  providerOrderId?: string;
  providerPaymentId?: string;
  amountPaise: number;
  currency: string;
  status: 'CREATED' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
  method?: string;
  vpa?: string;
  verifiedVia?: 'SIGNATURE' | 'WEBHOOK' | 'POLL' | 'ADMIN';
  signatureVerified?: boolean;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}
