import crypto from 'crypto';
import { APP_CONFIG } from '../config.ts';
import { getMongoStatus } from './connect.ts';
import { Models } from '../models/index.ts';
import {
  DEMO_COUPONS,
  DEMO_MENU_ITEMS,
  DEMO_RESTAURANTS,
  type DemoCoupon,
  type DemoMenuItem,
  type DemoRestaurant,
} from './seedData.ts';
import { calculateHaversineKm, generateReferralCode, type UserRole } from '../utils/auth.ts';

// Shared data types for API & future mobile apps
export interface StoredUser {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  passwordHash?: string;
  avatarUrl?: string;
  dateOfBirth?: string;
  role: UserRole;
  isVerified: boolean;
  isSuspended?: boolean;
  banReason?: string;
  tokenVersion?: number;
  failedLoginAttempts?: number;
  lockedUntil?: string;
  termsAcceptedAt?: string;
  privacyAcceptedAt?: string;
  policyVersion?: string;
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

export interface StoredAddress {
  id: string;
  userId: string;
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

export interface StoredCartItem {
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

export interface StoredCart {
  ownerKey: string; // userId or guest sessionId
  restaurantId: string | null;
  items: StoredCartItem[];
  couponCode: string | null;
}

export interface StoredOrder {
  id: string;
  orderNumber: string;
  userId: string;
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
  paymentMethod: string;
  paymentStatus: string;
  paymentMode?: 'test' | 'live';
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  utrReference?: string;
  etaMinutes: number;
  deliveryPartnerUserId?: string;
  deliveryLocation?: { lat: number; lng: number; updatedAt: string };
  deliveryOtp?: string;
  deliveryOtpHash?: string;
  cancellationReason?: string;
  hasReview?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoredReview {
  id: string;
  orderId: string;
  userId: string;
  userName: string;
  restaurantId: string;
  restaurantRating: number;
  deliveryRating?: number;
  comment: string;
  helpfulVotes: number;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export interface StoredNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: 'ORDER' | 'PAYMENT' | 'PROMO' | 'SECURITY' | 'SYSTEM';
  isRead: boolean;
  createdAt: string;
}

export interface PartnerInquiry {
  id: string;
  type: 'RESTAURANT' | 'DELIVERY';
  name: string;
  businessName?: string;
  phone: string;
  email: string;
  area: string;
  createdAt: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface PendingRegistration {
  name: string;
  email: string;
  phone?: string;
  passwordHash: string;
  role: 'CUSTOMER';
  partnerApplication?: {
    type: 'RESTAURANT' | 'DELIVERY';
    businessName?: string;
    area: string;
  };
  termsAcceptedAt: string;
  privacyAcceptedAt: string;
  policyVersion: string;
  referralCode?: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

export interface StoredPayment {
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
  email?: string;
  contact?: string;
  verifiedVia?: 'SIGNATURE' | 'WEBHOOK' | 'POLL' | 'ADMIN';
  signatureVerified?: boolean;
  webhookEventId?: string;
  rawEventType?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

// Ephemeral preview store (used strictly when MONGODB_URI is not yet configured)
export const mem = {
  users: [] as StoredUser[],
  addresses: [] as StoredAddress[],
  carts: {} as Record<string, StoredCart>,
  orders: [] as StoredOrder[],
  payments: [] as StoredPayment[],
  favorites: {} as Record<string, { restaurants: string[]; dishes: string[] }>,
  reviews: [] as StoredReview[],
  notifications: [] as StoredNotification[],
  otps: {} as Record<string, { otpHash: string; expiresAt: number; attempts: number; lastSentAt: number }>,
  emailVerifications: {} as Record<string, { codeHash: string; expiresAt: number; attempts: number; lastSentAt: number }>,
  pendingRegistrations: {} as Record<string, PendingRegistration>,
  partnerInquiries: [] as PartnerInquiry[],
  partnerOnline: {} as Record<string, boolean>,
  fcmTokens: {} as Record<string, string[]>,
};

const useMongo = () => getMongoStatus().connected;

function makeId(prefix = 'id') {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function normalizeMongoRestaurant(doc: any): DemoRestaurant {
  return {
    id: String(doc._id),
    slug: doc.slug,
    name: doc.name,
    description: doc.description || '',
    coverImage: doc.coverImage || '',
    gallery: doc.gallery || [],
    cuisines: doc.cuisines || [],
    category: doc.category || 'Restaurant',
    isPureVeg: Boolean(doc.isPureVeg),
    hasVeg: Boolean(doc.hasVeg),
    hasNonVeg: Boolean(doc.hasNonVeg),
    averageCostForTwo: doc.averageCostForTwo || 400,
    priceRange: (doc.priceRange || 2) as 1 | 2 | 3 | 4,
    rating: doc.rating || 0,
    reviewCount: doc.reviewCount || 0,
    avgPrepTimeMins: doc.avgPrepTimeMins || 25,
    deliveryRadiusKm: doc.deliveryRadiusKm || 6,
    deliveryFee: doc.deliveryFee ?? 29,
    packagingFee: doc.packagingFee ?? 15,
    minOrderAmount: doc.minOrderAmount ?? 149,
    contactPhone: doc.contactPhone || '',
    address: doc.address,
    location: doc.location,
    isOpen: Boolean(doc.isOpen),
    isApproved: Boolean(doc.isApproved),
    isBanned: Boolean(doc.isBanned),
    banReason: doc.banReason || '',
    commissionPercent: typeof doc.commissionPercent === 'number' ? doc.commissionPercent : 18,
    isFeatured: Boolean(doc.isFeatured),
    isNewlyLaunched: Boolean(doc.isNewlyLaunched),
    isDemo: Boolean(doc.isDemo),
    offerBanner: doc.offerBanner || '',
    operatingHours: doc.isBanned ? 'Suspended' : doc.isOpen ? 'Open now' : 'Closed',
    ownerUserId: doc.ownerUserId ? String(doc.ownerUserId) : undefined,
  };
}

export const Store = {
  // ---------------- RESTAURANTS & CATALOG ----------------
  async listRestaurants(filters: {
    cuisine?: string;
    category?: string;
    pureVeg?: boolean;
    veg?: boolean;
    nonVeg?: boolean;
    minRating?: number;
    maxPrice?: number;
    maxTime?: number;
    maxDistance?: number;
    hasOffer?: boolean;
    openNow?: boolean;
    search?: string;
    sort?: string;
    lat?: number;
    lng?: number;
  }): Promise<(DemoRestaurant & { distanceKm: number; serviceable: boolean })[]> {
    let base: DemoRestaurant[];

    if (useMongo()) {
      const docs = await Models.Restaurant.find({ isApproved: true, isBanned: { $ne: true } }).lean();
      base = docs.length > 0 ? docs.map(normalizeMongoRestaurant) : DEMO_RESTAURANTS.filter((r) => !r.isBanned);
    } else {
      base = DEMO_RESTAURANTS.filter((r) => !r.isBanned && r.isApproved !== false);
    }

    const userLat = filters.lat ?? APP_CONFIG.defaultCenter.lat;
    const userLng = filters.lng ?? APP_CONFIG.defaultCenter.lng;

    let enriched = base.map((r) => {
      const distanceKm = calculateHaversineKm(
        userLat,
        userLng,
        r.location.coordinates[1],
        r.location.coordinates[0]
      );
      return {
        ...r,
        distanceKm,
        serviceable: distanceKm <= r.deliveryRadiusKm,
      };
    });

    if (filters.cuisine) {
      const target = filters.cuisine.toLowerCase();
      enriched = enriched.filter((r) => r.cuisines.some((c) => c.toLowerCase().includes(target)));
    }
    if (filters.category) {
      const target = filters.category.toLowerCase();
      enriched = enriched.filter((r) => r.category.toLowerCase() === target);
    }
    if (filters.pureVeg) enriched = enriched.filter((r) => r.isPureVeg);
    if (filters.veg && !filters.nonVeg) enriched = enriched.filter((r) => r.hasVeg);
    if (filters.nonVeg && !filters.veg) enriched = enriched.filter((r) => r.hasNonVeg);
    if (filters.minRating) enriched = enriched.filter((r) => r.rating >= (filters.minRating || 0));
    if (filters.maxPrice) enriched = enriched.filter((r) => r.averageCostForTwo <= (filters.maxPrice || 99999));
    if (filters.maxTime) enriched = enriched.filter((r) => r.avgPrepTimeMins <= (filters.maxTime || 999));
    if (filters.maxDistance) enriched = enriched.filter((r) => r.distanceKm <= (filters.maxDistance || 999));
    if (filters.hasOffer) enriched = enriched.filter((r) => Boolean(r.offerBanner));
    if (filters.openNow) enriched = enriched.filter((r) => r.isOpen);

    if (filters.search) {
      const q = filters.search.trim().toLowerCase();
      enriched = enriched.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.cuisines.some((c) => c.toLowerCase().includes(q)) ||
          r.description.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q)
      );
    }

    switch (filters.sort) {
      case 'rating':
        enriched.sort((a, b) => b.rating - a.rating);
        break;
      case 'delivery_time':
        enriched.sort((a, b) => a.avgPrepTimeMins - b.avgPrepTimeMins);
        break;
      case 'price_asc':
        enriched.sort((a, b) => a.averageCostForTwo - b.averageCostForTwo);
        break;
      case 'price_desc':
        enriched.sort((a, b) => b.averageCostForTwo - a.averageCostForTwo);
        break;
      case 'distance':
        enriched.sort((a, b) => a.distanceKm - b.distanceKm);
        break;
      default:
        enriched.sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || Number(b.isFeatured) - Number(a.isFeatured) || b.rating - a.rating);
    }

    return enriched;
  },

  async getRestaurantBySlug(slug: string, userLat?: number, userLng?: number) {
    let restaurant: DemoRestaurant | null = null;
    let items: DemoMenuItem[] = [];

    if (useMongo()) {
      const doc = await Models.Restaurant.findOne({ slug, isApproved: true, isBanned: { $ne: true } }).lean();
      if (doc) {
        restaurant = normalizeMongoRestaurant(doc);
        const [cats, foodDocs] = await Promise.all([
          Models.FoodCategory.find({ restaurantId: doc._id, isActive: true }).sort({ sortOrder: 1 }).lean(),
          Models.FoodItem.find({ restaurantId: doc._id }).populate('customizationIds').lean(),
        ]);
        const catMap: Record<string, string> = {};
        for (const c of cats) catMap[String(c._id)] = c.name;
        items = foodDocs.map((f: any) => ({
          id: String(f._id),
          restaurantId: String(f.restaurantId),
          categoryName: catMap[String(f.categoryId)] || 'Menu',
          name: f.name,
          description: f.description || '',
          imageUrl: f.imageUrl || restaurant!.coverImage,
          price: f.price,
          discountedPrice: f.discountedPrice,
          isVeg: Boolean(f.isVeg),
          isBestseller: Boolean(f.isBestseller),
          isAvailable: Boolean(f.isAvailable),
          spiceLevel: f.spiceLevel || 'Medium',
          prepTimeMins: f.prepTimeMins || 18,
          rating: f.rating || 0,
          ratingCount: f.ratingCount || 0,
          customizations: (f.customizationIds || []).map((g: any) => ({
            id: String(g._id),
            name: g.name,
            type: g.type,
            isRequired: Boolean(g.isRequired),
            maxSelect: g.maxSelect || 1,
            options: g.options || [],
          })),
        }));
      }
    }

    if (!restaurant) {
      restaurant = DEMO_RESTAURANTS.find((r) => r.slug === slug && !r.isBanned) || null;
      if (restaurant) {
        items = DEMO_MENU_ITEMS.filter((i) => i.restaurantId === restaurant!.id);
      }
    }

    if (!restaurant) return null;

    const distanceKm = calculateHaversineKm(
      userLat ?? APP_CONFIG.defaultCenter.lat,
      userLng ?? APP_CONFIG.defaultCenter.lng,
      restaurant.location.coordinates[1],
      restaurant.location.coordinates[0]
    );

    const reviews = await this.listRestaurantReviews(restaurant.id);
    const coupons = (await this.listCoupons()).filter(
      (c) => !c.restaurantId || c.restaurantId === restaurant!.id
    );

    return {
      restaurant: {
        ...restaurant,
        distanceKm,
        serviceable: distanceKm <= restaurant.deliveryRadiusKm,
      },
      categories: [...new Set(items.map((i) => i.categoryName))],
      items,
      reviews,
      coupons,
    };
  },

  async getRestaurantById(id: string): Promise<DemoRestaurant | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc = await Models.Restaurant.findById(id).lean();
      if (doc) return normalizeMongoRestaurant(doc);
    }
    return DEMO_RESTAURANTS.find((r) => r.id === id) || null;
  },

  async getMenuItemById(id: string): Promise<DemoMenuItem | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const f: any = await Models.FoodItem.findById(id).populate('customizationIds').lean();
      if (f) {
        return {
          id: String(f._id),
          restaurantId: String(f.restaurantId),
          categoryName: 'Menu',
          name: f.name,
          description: f.description || '',
          imageUrl: f.imageUrl || '',
          price: f.price,
          discountedPrice: f.discountedPrice,
          isVeg: Boolean(f.isVeg),
          isBestseller: Boolean(f.isBestseller),
          isAvailable: Boolean(f.isAvailable),
          spiceLevel: f.spiceLevel || 'Medium',
          prepTimeMins: f.prepTimeMins || 18,
          rating: f.rating || 0,
          ratingCount: f.ratingCount || 0,
          customizations: (f.customizationIds || []).map((g: any) => ({
            id: String(g._id),
            name: g.name,
            type: g.type,
            isRequired: Boolean(g.isRequired),
            maxSelect: g.maxSelect || 1,
            options: g.options || [],
          })),
        };
      }
    }
    return DEMO_MENU_ITEMS.find((i) => i.id === id) || null;
  },

  async listFeaturedDishes(limit = 8) {
    const restMap: Record<string, DemoRestaurant> = {};
    for (const r of DEMO_RESTAURANTS) restMap[r.id] = r;

    if (useMongo()) {
      const docs = await Models.FoodItem.find({ isAvailable: true, isBestseller: true })
        .limit(limit)
        .populate('restaurantId', 'name slug isOpen isPureVeg avgPrepTimeMins')
        .lean();
      if (docs.length > 0) {
        return docs.map((d: any) => ({
          id: String(d._id),
          name: d.name,
          description: d.description,
          imageUrl: d.imageUrl,
          price: d.price,
          discountedPrice: d.discountedPrice,
          isVeg: d.isVeg,
          isBestseller: d.isBestseller,
          restaurantId: String(d.restaurantId?._id || d.restaurantId),
          restaurantName: d.restaurantId?.name || 'Kitchen',
          restaurantSlug: d.restaurantId?.slug || '',
          avgPrepTimeMins: d.restaurantId?.avgPrepTimeMins || 25,
        }));
      }
    }

    return DEMO_MENU_ITEMS.filter((i) => i.isBestseller)
      .slice(0, limit)
      .map((i) => ({
        ...i,
        restaurantName: restMap[i.restaurantId]?.name || 'Demo Kitchen',
        restaurantSlug: restMap[i.restaurantId]?.slug || '',
        avgPrepTimeMins: restMap[i.restaurantId]?.avgPrepTimeMins || 25,
      }));
  },

  async searchGlobal(query: string) {
    const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
    const restaurants = await this.listRestaurants({});

    let allDishes: any[] = [];
    if (useMongo()) {
      const docs = await Models.FoodItem.find({ isAvailable: true })
        .limit(500)
        .populate('restaurantId', 'name slug isOpen isPureVeg avgPrepTimeMins')
        .populate('categoryId', 'name')
        .lean();
      if (docs.length > 0) {
        allDishes = docs.map((d: any) => ({
          id: String(d._id),
          name: d.name,
          description: d.description || '',
          imageUrl: d.imageUrl,
          price: d.price,
          discountedPrice: d.discountedPrice,
          isVeg: d.isVeg,
          isBestseller: d.isBestseller,
          categoryName: d.categoryId?.name || d.categoryName || '',
          tags: Array.isArray(d.tags) ? d.tags : [],
          restaurantId: String(d.restaurantId?._id || d.restaurantId),
          restaurantName: d.restaurantId?.name || 'Kitchen',
          restaurantSlug: d.restaurantId?.slug || '',
          avgPrepTimeMins: d.restaurantId?.avgPrepTimeMins || 25,
        }));
      }
    }
    if (allDishes.length === 0) {
      allDishes = DEMO_MENU_ITEMS.map((i) => {
        const r = restaurants.find((x) => x.id === i.restaurantId);
        return {
          ...i,
          restaurantName: r?.name || 'Demo Kitchen',
          restaurantSlug: r?.slug || '',
          avgPrepTimeMins: r?.avgPrepTimeMins || 25,
        };
      });
    }

    if (!q) {
      return {
        restaurants: restaurants.slice(0, 6),
        dishes: allDishes.slice(0, 6),
        cuisines: ['North Indian', 'Biryani', 'South Indian', 'Street Food', 'Cafe', 'Chaat'],
      };
    }

    const qWords = q.split(' ').filter(Boolean);

    const isWithinEditDistanceOne = (a: string, b: string): boolean => {
      if (Math.abs(a.length - b.length) > 1) return false;
      if (a === b) return true;
      let i = 0;
      let j = 0;
      let edits = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
          i++;
          j++;
        } else {
          edits++;
          if (edits > 1) return false;
          if (a.length > b.length) i++;
          else if (b.length > a.length) j++;
          else {
            i++;
            j++;
          }
        }
      }
      if (i < a.length || j < b.length) edits++;
      return edits <= 1;
    };

    const score = (text: string, weight = 1) => {
      const t = (text || '').toLowerCase();
      if (!t) return 0;
      if (t.includes(q)) return 25 * weight;

      const tWords = t.split(/[^a-z0-9]+/).filter(Boolean);
      let matchedWords = 0;
      let wordScore = 0;

      for (const qw of qWords) {
        if (qw.length < 2) continue;
        if (t.includes(qw)) {
          matchedWords++;
          wordScore += 8;
        } else if (qw.length >= 4 && tWords.some((tw) => isWithinEditDistanceOne(qw, tw))) {
          matchedWords++;
          wordScore += 5;
        } else if (qw.length >= 4 && tWords.some((tw) => tw.startsWith(qw.slice(0, 3)) && isWithinEditDistanceOne(qw, tw.slice(0, qw.length)))) {
          matchedWords++;
          wordScore += 3;
        }
      }

      if (matchedWords === 0) return 0;
      const allMatchedBonus = qWords.length > 1 && matchedWords === qWords.length ? 10 : 0;
      return (wordScore + allMatchedBonus) * weight;
    };

    const matchedRests = restaurants
      .map((r) => ({
        r,
        s: Math.max(
          score(r.name, 2),
          score(r.cuisines.join(' '), 1.4),
          score(r.category, 1.2),
          score(r.description || '', 0.6)
        ),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.r);

    const matchedDishes = allDishes
      .map((d: any) => ({
        d,
        s: Math.max(
          score(d.name, 2.2),
          score(d.categoryName || '', 1.2),
          score(Array.isArray(d.tags) ? d.tags.join(' ') : '', 1.1),
          score(d.description || '', 0.8),
          score(d.restaurantName || '', 0.6)
        ),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.d);

    const allCuisines = [...new Set(restaurants.flatMap((r) => r.cuisines))];
    const matchedCuisines = allCuisines.filter((c) => score(c, 1) > 0);

    return {
      restaurants: matchedRests,
      dishes: matchedDishes,
      cuisines: matchedCuisines,
    };
  },

  // ---------------- COUPONS ----------------
  async listCoupons(): Promise<DemoCoupon[]> {
    if (useMongo()) {
      const now = new Date();
      const docs = await Models.Coupon.find({ isActive: true, validUntil: { $gte: now } }).lean();
      if (docs.length > 0) {
        const mapped: DemoCoupon[] = docs.map((c: any) => ({
          id: String(c._id),
          code: c.code,
          title: c.title,
          description: c.description,
          discountType: c.discountType,
          discountValue: c.discountValue,
          minOrderAmount: c.minOrderAmount || 0,
          maxDiscountAmount: c.maxDiscountAmount || 0,
          firstOrderOnly: Boolean(c.firstOrderOnly),
          adminOnly: Boolean(c.adminOnly),
          waiveAllFees: Boolean(c.waiveAllFees),
          restaurantId: c.restaurantId ? String(c.restaurantId) : undefined,
          validUntil: new Date(c.validUntil).toISOString(),
          isActive: Boolean(c.isActive),
        }));
        const hasAdminCoupon = mapped.some((c: DemoCoupon) => c.code === 'ADMIN100');
        const builtInAdmin = DEMO_COUPONS.find((c) => c.code === 'ADMIN100');
        if (!hasAdminCoupon && builtInAdmin) {
          mapped.push(builtInAdmin);
        }
        return mapped;
      }
    }
    return DEMO_COUPONS.filter((c) => c.isActive);
  },

  async findCouponByCode(code: string): Promise<DemoCoupon | null> {
    const normalized = code.trim().toUpperCase();
    const list = await this.listCoupons();
    return list.find((c) => c.code === normalized) || null;
  },

  async findCouponMetaByCode(code: string): Promise<{
    coupon: DemoCoupon;
    validFrom: string;
    usageLimit: number;
    usedCount: number;
  } | null> {
    const normalized = code.trim().toUpperCase();
    if (useMongo()) {
      const doc: any = await Models.Coupon.findOne({ code: normalized }).lean();
      if (doc) {
        return {
          coupon: {
            id: String(doc._id),
            code: doc.code,
            title: doc.title,
            description: doc.description,
            discountType: doc.discountType,
            discountValue: doc.discountValue,
            minOrderAmount: doc.minOrderAmount || 0,
            maxDiscountAmount: doc.maxDiscountAmount || 0,
            firstOrderOnly: Boolean(doc.firstOrderOnly),
            adminOnly: Boolean(doc.adminOnly),
            waiveAllFees: Boolean(doc.waiveAllFees),
            restaurantId: doc.restaurantId ? String(doc.restaurantId) : undefined,
            validUntil: new Date(doc.validUntil).toISOString(),
            isActive: Boolean(doc.isActive),
          },
          validFrom: doc.validFrom ? new Date(doc.validFrom).toISOString() : new Date(0).toISOString(),
          usageLimit: Number(doc.usageLimit || 10000),
          usedCount: Number(doc.usedCount || 0),
        };
      }
    }
    const found = DEMO_COUPONS.find((c) => c.code === normalized);
    if (!found) return null;
    return {
      coupon: found,
      validFrom: new Date(0).toISOString(),
      usageLimit: found.adminOnly ? 999999 : 10000,
      usedCount: 0,
    };
  },

  async incrementCouponUsage(code: string): Promise<void> {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;
    if (useMongo()) {
      await Models.Coupon.findOneAndUpdate(
        { code: normalized },
        { $inc: { usedCount: 1 } }
      ).catch(() => {});
    }
  },

  async countUserActiveOrders(userId: string): Promise<number> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      return Models.Order.countDocuments({
        userId,
        status: { $nin: ['CANCELLED', 'REJECTED'] },
      });
    }
    return mem.orders.filter(
      (o) => o.userId === userId && !['CANCELLED', 'REJECTED'].includes(o.status)
    ).length;
  },

  // ---------------- USERS & AUTH ----------------
  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const normalized = email.trim().toLowerCase();
    if (useMongo()) {
      const doc: any = await Models.User.findOne({ email: normalized }).select('+passwordHash').lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        phone: doc.phone,
        passwordHash: doc.passwordHash,
        avatarUrl: doc.avatarUrl || '',
        dateOfBirth: doc.dateOfBirth || '',
        role: doc.role,
        isVerified: Boolean(doc.isVerified),
        isSuspended: Boolean(doc.isSuspended),
        banReason: doc.banReason || '',
        tokenVersion: Number(doc.tokenVersion || 0),
        failedLoginAttempts: Number(doc.failedLoginAttempts || 0),
        lockedUntil: doc.lockedUntil ? new Date(doc.lockedUntil).toISOString() : undefined,
        termsAcceptedAt: doc.termsAcceptedAt ? new Date(doc.termsAcceptedAt).toISOString() : undefined,
        privacyAcceptedAt: doc.privacyAcceptedAt ? new Date(doc.privacyAcceptedAt).toISOString() : undefined,
        policyVersion: doc.policyVersion || undefined,
        referralCode: doc.referralCode || '',
        loyaltyPoints: doc.loyaltyPoints || 0,
        notificationSettings: doc.notificationSettings || {
          orderUpdates: true,
          promotions: true,
          securityAlerts: true,
          pushEnabled: false,
        },
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    return mem.users.find((u) => u.email === normalized) || null;
  },

  async findUserByPhone(phone: string): Promise<StoredUser | null> {
    const normalized = phone.trim();
    if (useMongo()) {
      const doc: any = await Models.User.findOne({ phone: normalized }).lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        phone: doc.phone,
        avatarUrl: doc.avatarUrl || '',
        dateOfBirth: doc.dateOfBirth || '',
        role: doc.role,
        isVerified: Boolean(doc.isVerified),
        isSuspended: Boolean(doc.isSuspended),
        banReason: doc.banReason || '',
        tokenVersion: Number(doc.tokenVersion || 0),
        failedLoginAttempts: Number(doc.failedLoginAttempts || 0),
        lockedUntil: doc.lockedUntil ? new Date(doc.lockedUntil).toISOString() : undefined,
        termsAcceptedAt: doc.termsAcceptedAt ? new Date(doc.termsAcceptedAt).toISOString() : undefined,
        privacyAcceptedAt: doc.privacyAcceptedAt ? new Date(doc.privacyAcceptedAt).toISOString() : undefined,
        policyVersion: doc.policyVersion || undefined,
        referralCode: doc.referralCode || '',
        loyaltyPoints: doc.loyaltyPoints || 0,
        notificationSettings: doc.notificationSettings || {
          orderUpdates: true,
          promotions: true,
          securityAlerts: true,
          pushEnabled: false,
        },
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    return mem.users.find((u) => u.phone === normalized) || null;
  },

  async findUserById(id: string): Promise<StoredUser | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc: any = await Models.User.findById(id).lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        phone: doc.phone,
        avatarUrl: doc.avatarUrl || '',
        dateOfBirth: doc.dateOfBirth || '',
        role: doc.role,
        isVerified: Boolean(doc.isVerified),
        isSuspended: Boolean(doc.isSuspended),
        banReason: doc.banReason || '',
        tokenVersion: Number(doc.tokenVersion || 0),
        failedLoginAttempts: Number(doc.failedLoginAttempts || 0),
        lockedUntil: doc.lockedUntil ? new Date(doc.lockedUntil).toISOString() : undefined,
        termsAcceptedAt: doc.termsAcceptedAt ? new Date(doc.termsAcceptedAt).toISOString() : undefined,
        privacyAcceptedAt: doc.privacyAcceptedAt ? new Date(doc.privacyAcceptedAt).toISOString() : undefined,
        policyVersion: doc.policyVersion || undefined,
        referralCode: doc.referralCode || '',
        loyaltyPoints: doc.loyaltyPoints || 0,
        notificationSettings: doc.notificationSettings || {
          orderUpdates: true,
          promotions: true,
          securityAlerts: true,
          pushEnabled: false,
        },
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    return mem.users.find((u) => u.id === id) || null;
  },

  async findUserByIdWithPassword(id: string): Promise<StoredUser | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc: any = await Models.User.findById(id).select('+passwordHash').lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        phone: doc.phone,
        passwordHash: doc.passwordHash,
        avatarUrl: doc.avatarUrl || '',
        dateOfBirth: doc.dateOfBirth || '',
        role: doc.role,
        isVerified: Boolean(doc.isVerified),
        isSuspended: Boolean(doc.isSuspended),
        banReason: doc.banReason || '',
        tokenVersion: Number(doc.tokenVersion || 0),
        referralCode: doc.referralCode || '',
        loyaltyPoints: doc.loyaltyPoints || 0,
        notificationSettings: doc.notificationSettings || {
          orderUpdates: true,
          promotions: true,
          securityAlerts: true,
          pushEnabled: false,
        },
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    return mem.users.find((u) => u.id === id) || null;
  },

  async createUser(input: {
    name: string;
    email?: string;
    phone?: string;
    passwordHash?: string;
    role?: UserRole;
    isVerified?: boolean;
    termsAcceptedAt?: string;
    privacyAcceptedAt?: string;
    policyVersion?: string;
  }): Promise<StoredUser> {
    const referralCode = generateReferralCode(input.name);
    if (useMongo()) {
      const doc: any = await Models.User.create({
        name: input.name,
        email: input.email?.toLowerCase(),
        phone: input.phone,
        passwordHash: input.passwordHash,
        role: input.role || 'CUSTOMER',
        isVerified: Boolean(input.isVerified),
        tokenVersion: 0,
        failedLoginAttempts: 0,
        termsAcceptedAt: input.termsAcceptedAt ? new Date(input.termsAcceptedAt) : undefined,
        privacyAcceptedAt: input.privacyAcceptedAt ? new Date(input.privacyAcceptedAt) : undefined,
        policyVersion: input.policyVersion || '2026-01',
        referralCode,
        loyaltyPoints: 50, // Welcome bonus
      });
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        phone: doc.phone,
        role: doc.role,
        isVerified: doc.isVerified,
        tokenVersion: 0,
        failedLoginAttempts: 0,
        termsAcceptedAt: doc.termsAcceptedAt ? new Date(doc.termsAcceptedAt).toISOString() : undefined,
        privacyAcceptedAt: doc.privacyAcceptedAt ? new Date(doc.privacyAcceptedAt).toISOString() : undefined,
        policyVersion: doc.policyVersion,
        referralCode: doc.referralCode,
        loyaltyPoints: doc.loyaltyPoints,
        notificationSettings: doc.notificationSettings,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const user: StoredUser = {
      id: makeId('usr'),
      name: input.name,
      email: input.email?.toLowerCase(),
      phone: input.phone,
      passwordHash: input.passwordHash,
      role: input.role || 'CUSTOMER',
      isVerified: Boolean(input.isVerified),
      tokenVersion: 0,
      failedLoginAttempts: 0,
      termsAcceptedAt: input.termsAcceptedAt,
      privacyAcceptedAt: input.privacyAcceptedAt,
      policyVersion: input.policyVersion || '2026-01',
      referralCode,
      loyaltyPoints: 50,
      notificationSettings: {
        orderUpdates: true,
        promotions: true,
        securityAlerts: true,
        pushEnabled: false,
      },
      createdAt: new Date().toISOString(),
    };
    mem.users.push(user);
    return user;
  },

  async incrementTokenVersion(userId: string): Promise<number> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.User.findByIdAndUpdate(
        userId,
        { $inc: { tokenVersion: 1 } },
        { new: true }
      ).select('tokenVersion').lean();
      return Number(doc?.tokenVersion || 1);
    }
    const u = mem.users.find((x) => x.id === userId);
    if (!u) return 1;
    u.tokenVersion = Number(u.tokenVersion || 0) + 1;
    return u.tokenVersion;
  },

  async recordFailedLogin(userId: string, maxAttempts = 5, lockMs = 15 * 60_000): Promise<{ attempts: number; lockedUntil?: string }> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.User.findByIdAndUpdate(
        userId,
        { $inc: { failedLoginAttempts: 1 } },
        { new: true }
      ).select('failedLoginAttempts lockedUntil').lean();
      const attempts = Number(doc?.failedLoginAttempts || 1);
      if (attempts >= maxAttempts) {
        const lockedDate = new Date(Date.now() + lockMs);
        await Models.User.findByIdAndUpdate(userId, { $set: { lockedUntil: lockedDate } });
        return { attempts, lockedUntil: lockedDate.toISOString() };
      }
      return { attempts };
    }
    const u = mem.users.find((x) => x.id === userId);
    if (!u) return { attempts: 1 };
    u.failedLoginAttempts = Number(u.failedLoginAttempts || 0) + 1;
    if (u.failedLoginAttempts >= maxAttempts) {
      u.lockedUntil = new Date(Date.now() + lockMs).toISOString();
    }
    return { attempts: u.failedLoginAttempts, lockedUntil: u.lockedUntil };
  },

  async clearFailedLogins(userId: string): Promise<void> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      await Models.User.findByIdAndUpdate(userId, {
        $set: { failedLoginAttempts: 0 },
        $unset: { lockedUntil: 1 },
      }).catch(() => {});
      return;
    }
    const u = mem.users.find((x) => x.id === userId);
    if (u) {
      u.failedLoginAttempts = 0;
      u.lockedUntil = undefined;
    }
  },

  async updateUserPassword(userId: string, passwordHash: string): Promise<number> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.User.findByIdAndUpdate(
        userId,
        {
          $set: { passwordHash, failedLoginAttempts: 0 },
          $unset: { lockedUntil: 1 },
          $inc: { tokenVersion: 1 },
        },
        { new: true }
      ).select('tokenVersion').lean();
      return Number(doc?.tokenVersion || 1);
    }
    const u = mem.users.find((x) => x.id === userId);
    if (!u) return 1;
    u.passwordHash = passwordHash;
    u.failedLoginAttempts = 0;
    u.lockedUntil = undefined;
    u.tokenVersion = Number(u.tokenVersion || 0) + 1;
    return u.tokenVersion;
  },

  async updateUser(
    id: string,
    patch: {
      name?: string;
      phone?: string;
      avatarUrl?: string;
      dateOfBirth?: string;
      notificationSettings?: Partial<StoredUser['notificationSettings']>;
    }
  ): Promise<StoredUser | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const update: any = {};
      if (patch.name) update.name = patch.name;
      if (patch.phone) update.phone = patch.phone;
      if (typeof patch.avatarUrl === 'string') update.avatarUrl = patch.avatarUrl;
      if (typeof patch.dateOfBirth === 'string') update.dateOfBirth = patch.dateOfBirth;
      if (patch.notificationSettings) {
        for (const [k, v] of Object.entries(patch.notificationSettings)) {
          update[`notificationSettings.${k}`] = v;
        }
      }
      await Models.User.findByIdAndUpdate(id, { $set: update });
      return this.findUserById(id);
    }
    const user = mem.users.find((u) => u.id === id);
    if (!user) return null;
    if (patch.name) user.name = patch.name;
    if (patch.phone) user.phone = patch.phone;
    if (typeof patch.avatarUrl === 'string') user.avatarUrl = patch.avatarUrl;
    if (typeof patch.dateOfBirth === 'string') user.dateOfBirth = patch.dateOfBirth;
    if (patch.notificationSettings) {
      user.notificationSettings = { ...user.notificationSettings, ...patch.notificationSettings };
    }
    return user;
  },

  async deleteUser(id: string) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      await Models.User.findByIdAndDelete(id);
      await Models.UserAddress.deleteMany({ userId: id });
      return;
    }
    mem.users = mem.users.filter((u) => u.id !== id);
    mem.addresses = mem.addresses.filter((a) => a.userId !== id);
  },

  async hasSuperAdmin(): Promise<boolean> {
    if (useMongo()) {
      const exists = await Models.User.exists({ role: 'SUPER_ADMIN' });
      return Boolean(exists);
    }
    return mem.users.some((u) => u.role === 'SUPER_ADMIN');
  },

  async upsertEnvAdmin(email: string, passwordHash: string): Promise<StoredUser> {
    const normalized = email.trim().toLowerCase();
    if (useMongo()) {
      const existing: any = await Models.User.findOne({ email: normalized });
      if (existing) {
        existing.role = 'SUPER_ADMIN';
        existing.passwordHash = passwordHash;
        existing.isVerified = true;
        await existing.save();
        return {
          id: String(existing._id),
          name: existing.name,
          email: existing.email,
          phone: existing.phone,
          role: existing.role,
          isVerified: true,
          referralCode: existing.referralCode || '',
          loyaltyPoints: existing.loyaltyPoints || 0,
          notificationSettings: existing.notificationSettings,
          createdAt: new Date(existing.createdAt).toISOString(),
        };
      }
      return this.createUser({
        name: 'Platform Admin',
        email: normalized,
        passwordHash,
        role: 'SUPER_ADMIN',
        isVerified: true,
      });
    }
    const existing = mem.users.find((u) => u.email === normalized);
    if (existing) {
      existing.role = 'SUPER_ADMIN';
      existing.passwordHash = passwordHash;
      existing.isVerified = true;
      return existing;
    }
    return this.createUser({
      name: 'Platform Admin',
      email: normalized,
      passwordHash,
      role: 'SUPER_ADMIN',
      isVerified: true,
    });
  },

  async addUserFcmToken(userId: string, token: string): Promise<void> {
    const clean = token.trim();
    if (!clean) return;
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      await Models.User.findByIdAndUpdate(userId, { $addToSet: { fcmTokens: clean } });
      return;
    }
    const list = mem.fcmTokens[userId] || [];
    if (!list.includes(clean)) list.push(clean);
    mem.fcmTokens[userId] = list.slice(-10);
  },

  async getUserFcmTokens(userId: string): Promise<string[]> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.User.findById(userId).select('fcmTokens').lean();
      return Array.isArray(doc?.fcmTokens) ? doc.fcmTokens : [];
    }
    return mem.fcmTokens[userId] || [];
  },

  otpStore: mem.otps,
  emailVerificationStore: mem.emailVerifications,
  pendingRegistrationStore: mem.pendingRegistrations,

  async setUserVerified(userId: string): Promise<StoredUser | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.User.findByIdAndUpdate(
        userId,
        { $set: { isVerified: true } },
        { new: true }
      ).lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        phone: doc.phone,
        passwordHash: doc.passwordHash,
        role: doc.role,
        isVerified: Boolean(doc.isVerified),
        isSuspended: Boolean(doc.isSuspended),
        banReason: doc.banReason || '',
        tokenVersion: Number(doc.tokenVersion || 0),
        referralCode: doc.referralCode || '',
        loyaltyPoints: Number(doc.loyaltyPoints || 0),
        notificationSettings: doc.notificationSettings || {
          orderUpdates: true,
          promotions: true,
          securityAlerts: true,
          pushEnabled: true,
        },
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const found = mem.users.find((u) => u.id === userId);
    if (!found) return null;
    found.isVerified = true;
    return found;
  },

  // ---------------- CARTS (MongoDB persisted when connected) ----------------
  async getCart(ownerKey: string): Promise<StoredCart> {
    if (useMongo()) {
      const isUserKey = ownerKey.startsWith('user:') && /^[a-f0-9]{24}$/i.test(ownerKey.slice(5));
      const filter = isUserKey ? { userId: ownerKey.slice(5) } : { sessionId: ownerKey };
      const doc: any = await Models.Cart.findOne(filter).lean();
      if (doc && (doc.restaurantId || !mem.carts[ownerKey]?.restaurantId)) {
        return {
          ownerKey,
          restaurantId: doc.restaurantId ? String(doc.restaurantId) : null,
          items: (doc.items || []).map((it: any) => ({
            itemKey: `${String(it.foodItemId || it.name)}__${(it.selectedCustomizations || []).map((c: any) => c.label).join('|')}`,
            foodItemId: String(it.foodItemId || ''),
            name: it.name,
            imageUrl: it.imageUrl || '',
            isVeg: Boolean(it.isVeg),
            unitPrice: Number(it.unitPrice || 0),
            quantity: Number(it.quantity || 1),
            selectedCustomizations: it.selectedCustomizations || [],
            specialInstructions: it.specialInstructions || '',
          })),
          couponCode: doc.couponCode || null,
        };
      }
    }
    if (!mem.carts[ownerKey]) {
      mem.carts[ownerKey] = { ownerKey, restaurantId: null, items: [], couponCode: null };
    }
    return mem.carts[ownerKey];
  },

  async saveCart(cart: StoredCart) {
    if (cart.items.length === 0) {
      cart.restaurantId = null;
      cart.couponCode = null;
    }
    mem.carts[cart.ownerKey] = cart;
    if (useMongo()) {
      const isUserKey =
        cart.ownerKey.startsWith('user:') && /^[a-f0-9]{24}$/i.test(cart.ownerKey.slice(5));
      const filter = isUserKey ? { userId: cart.ownerKey.slice(5) } : { sessionId: cart.ownerKey };
      const restObjId =
        cart.restaurantId && /^[a-f0-9]{24}$/i.test(cart.restaurantId) ? cart.restaurantId : undefined;
      await Models.Cart.findOneAndUpdate(
        filter,
        {
          $set: {
            ...(isUserKey ? { userId: cart.ownerKey.slice(5) } : { sessionId: cart.ownerKey }),
            restaurantId: restObjId,
            items: cart.items.map((it) => ({
              foodItemId: /^[a-f0-9]{24}$/i.test(it.foodItemId) ? it.foodItemId : undefined,
              name: it.name,
              imageUrl: it.imageUrl,
              isVeg: it.isVeg,
              unitPrice: it.unitPrice,
              quantity: it.quantity,
              selectedCustomizations: it.selectedCustomizations,
              specialInstructions: it.specialInstructions,
            })),
            couponCode: cart.couponCode || undefined,
          },
        },
        { upsert: true }
      );
    }
    return cart;
  },

  // ---------------- ADDRESSES ----------------
  async listAddresses(userId: string): Promise<StoredAddress[]> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const docs: any[] = await Models.UserAddress.find({ userId }).sort({ isDefault: -1, createdAt: -1 }).lean();
      return docs.map((d) => ({
        id: String(d._id),
        userId: String(d.userId),
        label: d.label,
        recipientName: d.recipientName,
        phone: d.phone,
        houseNumber: d.houseNumber,
        apartment: d.apartment || '',
        floor: d.floor || '',
        street: d.street,
        landmark: d.landmark || '',
        city: d.city,
        state: d.state,
        pincode: d.pincode,
        deliveryInstructions: d.deliveryInstructions || '',
        location: d.location,
        isDefault: Boolean(d.isDefault),
      }));
    }
    return mem.addresses.filter((a) => a.userId === userId);
  },

  async createAddress(addr: Omit<StoredAddress, 'id'>): Promise<StoredAddress> {
    if (addr.isDefault) {
      if (useMongo() && /^[a-f0-9]{24}$/i.test(addr.userId)) {
        await Models.UserAddress.updateMany({ userId: addr.userId }, { $set: { isDefault: false } });
      } else {
        for (const a of mem.addresses) {
          if (a.userId === addr.userId) a.isDefault = false;
        }
      }
    }
    if (useMongo() && /^[a-f0-9]{24}$/i.test(addr.userId)) {
      const doc: any = await Models.UserAddress.create(addr);
      return { ...addr, id: String(doc._id) };
    }
    const created: StoredAddress = { ...addr, id: makeId('addr') };
    mem.addresses.unshift(created);
    return created;
  },

  async updateAddress(
    userId: string,
    addressId: string,
    patch: Partial<Omit<StoredAddress, 'id' | 'userId'>>
  ): Promise<StoredAddress | null> {
    if (patch.isDefault) {
      if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
        await Models.UserAddress.updateMany({ userId }, { $set: { isDefault: false } });
      } else {
        for (const a of mem.addresses) {
          if (a.userId === userId) a.isDefault = false;
        }
      }
    }
    if (useMongo() && /^[a-f0-9]{24}$/i.test(addressId)) {
      const d: any = await Models.UserAddress.findOneAndUpdate(
        { _id: addressId, userId },
        { $set: patch },
        { new: true }
      ).lean();
      if (!d) return null;
      return {
        id: String(d._id),
        userId: String(d.userId),
        label: d.label,
        recipientName: d.recipientName,
        phone: d.phone,
        houseNumber: d.houseNumber,
        apartment: d.apartment || '',
        floor: d.floor || '',
        street: d.street,
        landmark: d.landmark || '',
        city: d.city,
        state: d.state,
        pincode: d.pincode,
        deliveryInstructions: d.deliveryInstructions || '',
        location: d.location,
        isDefault: Boolean(d.isDefault),
      };
    }
    const addr = mem.addresses.find((a) => a.id === addressId && a.userId === userId);
    if (!addr) return null;
    Object.assign(addr, patch);
    return addr;
  },

  async deleteAddress(userId: string, addressId: string): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(addressId)) {
      const res = await Models.UserAddress.deleteOne({ _id: addressId, userId });
      return res.deletedCount > 0;
    }
    const before = mem.addresses.length;
    mem.addresses = mem.addresses.filter((a) => !(a.id === addressId && a.userId === userId));
    return mem.addresses.length < before;
  },

  // ---------------- FAVORITES ----------------
  async getFavorites(userId: string) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const docs: any[] = await Models.Favorite.find({ userId }).lean();
      return {
        restaurants: docs.filter((d) => d.targetType === 'RESTAURANT').map((d) => String(d.targetId)),
        dishes: docs.filter((d) => d.targetType === 'DISH').map((d) => String(d.targetId)),
      };
    }
    if (!mem.favorites[userId]) mem.favorites[userId] = { restaurants: [], dishes: [] };
    return mem.favorites[userId];
  },

  async toggleFavorite(userId: string, targetType: 'RESTAURANT' | 'DISH', targetId: string) {
    const fav = await this.getFavorites(userId);
    const listKey = targetType === 'RESTAURANT' ? 'restaurants' : 'dishes';
    const exists = fav[listKey].includes(targetId);

    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId) && /^[a-f0-9]{24}$/i.test(targetId)) {
      if (exists) {
        await Models.Favorite.deleteOne({ userId, targetType, targetId });
      } else {
        await Models.Favorite.create({ userId, targetType, targetId });
      }
      return this.getFavorites(userId);
    }

    if (exists) {
      fav[listKey] = fav[listKey].filter((x) => x !== targetId);
    } else {
      fav[listKey].push(targetId);
    }
    return fav;
  },

  // ---------------- ORDERS & REVIEWS ----------------
  async createOrder(order: Omit<StoredOrder, 'id' | 'createdAt' | 'updatedAt'>): Promise<StoredOrder> {
    const now = new Date().toISOString();
    if (useMongo() && /^[a-f0-9]{24}$/i.test(order.userId) && /^[a-f0-9]{24}$/i.test(order.restaurantId)) {
      const doc: any = await Models.Order.create({
        orderNumber: order.orderNumber,
        userId: order.userId,
        restaurantId: order.restaurantId,
        restaurantSnapshot: order.restaurantSnapshot,
        fulfillmentType: order.fulfillmentType,
        status: order.status,
        statusHistory: order.statusHistory,
        items: order.items.map((it) => ({
          ...it,
          foodItemId: /^[a-f0-9]{24}$/i.test(it.foodItemId) ? it.foodItemId : undefined,
        })),
        addressSnapshot: order.addressSnapshot,
        contactlessDelivery: order.contactlessDelivery,
        scheduledFor: order.scheduledFor ? new Date(order.scheduledFor) : undefined,
        couponCode: order.couponCode,
        pricing: order.pricing,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        paymentMode: order.paymentMode,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: order.razorpayPaymentId,
        utrReference: order.utrReference,
        deliveryOtp: order.deliveryOtp,
        deliveryOtpHash: order.deliveryOtpHash,
        etaMinutes: order.etaMinutes,
      });
      const safe = { ...order };
      delete safe.deliveryOtpHash;
      return {
        ...safe,
        id: String(doc._id),
        createdAt: new Date(doc.createdAt).toISOString(),
        updatedAt: new Date(doc.updatedAt).toISOString(),
      };
    }

    const created: StoredOrder = {
      ...order,
      id: makeId('ord'),
      createdAt: now,
      updatedAt: now,
    };
    mem.orders.unshift(created);
    return created;
  },

  async getOrderSecurityFields(id: string): Promise<{ deliveryOtp?: string; deliveryOtpHash?: string } | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const d: any = await Models.Order.findById(id).select('+deliveryOtp deliveryOtpHash').lean();
      if (!d) return null;
      return {
        deliveryOtp: d.deliveryOtp || undefined,
        deliveryOtpHash: d.deliveryOtpHash || undefined,
      };
    }
    const o = mem.orders.find((x) => x.id === id);
    if (!o) return null;
    return {
      deliveryOtp: o.deliveryOtp,
      deliveryOtpHash: o.deliveryOtpHash,
    };
  },

  async listOrdersByUser(userId: string): Promise<StoredOrder[]> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const docs: any[] = await Models.Order.find({ userId }).sort({ createdAt: -1 }).lean();
      return docs.map((d) => ({
        id: String(d._id),
        orderNumber: d.orderNumber,
        userId: String(d.userId),
        restaurantId: String(d.restaurantId),
        restaurantSnapshot: d.restaurantSnapshot,
        fulfillmentType: d.fulfillmentType,
        status: d.status,
        statusHistory: (d.statusHistory || []).map((h: any) => ({
          status: h.status,
          note: h.note,
          at: new Date(h.at).toISOString(),
        })),
        items: d.items || [],
        addressSnapshot: d.addressSnapshot,
        contactlessDelivery: Boolean(d.contactlessDelivery),
        scheduledFor: d.scheduledFor ? new Date(d.scheduledFor).toISOString() : undefined,
        couponCode: d.couponCode,
        pricing: d.pricing,
        paymentMethod: d.paymentMethod,
        paymentStatus: d.paymentStatus,
        paymentMode: d.paymentMode,
        razorpayOrderId: d.razorpayOrderId,
        razorpayPaymentId: d.razorpayPaymentId,
        utrReference: d.utrReference,
        etaMinutes: d.etaMinutes || 30,
        cancellationReason: d.cancellationReason,
        createdAt: new Date(d.createdAt).toISOString(),
        updatedAt: new Date(d.updatedAt).toISOString(),
      }));
    }
    return mem.orders.filter((o) => o.userId === userId);
  },

  async listAllOrders(): Promise<StoredOrder[]> {
    if (useMongo()) {
      const docs: any[] = await Models.Order.find({}).sort({ createdAt: -1 }).limit(100).lean();
      return docs.map((d) => ({
        id: String(d._id),
        orderNumber: d.orderNumber,
        userId: String(d.userId),
        restaurantId: String(d.restaurantId),
        restaurantSnapshot: d.restaurantSnapshot,
        fulfillmentType: d.fulfillmentType,
        status: d.status,
        statusHistory: (d.statusHistory || []).map((h: any) => ({
          status: h.status,
          note: h.note,
          at: new Date(h.at).toISOString(),
        })),
        items: d.items || [],
        addressSnapshot: d.addressSnapshot,
        contactlessDelivery: Boolean(d.contactlessDelivery),
        scheduledFor: d.scheduledFor ? new Date(d.scheduledFor).toISOString() : undefined,
        couponCode: d.couponCode,
        pricing: d.pricing,
        paymentMethod: d.paymentMethod,
        paymentStatus: d.paymentStatus,
        paymentMode: d.paymentMode,
        razorpayOrderId: d.razorpayOrderId,
        razorpayPaymentId: d.razorpayPaymentId,
        utrReference: d.utrReference,
        etaMinutes: d.etaMinutes || 30,
        cancellationReason: d.cancellationReason,
        createdAt: new Date(d.createdAt).toISOString(),
        updatedAt: new Date(d.updatedAt).toISOString(),
      }));
    }
    return [...mem.orders].slice(0, 100);
  },

  async getOrderById(id: string): Promise<StoredOrder | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const d: any = await Models.Order.findById(id).lean();
      if (!d) return null;
      return {
        id: String(d._id),
        orderNumber: d.orderNumber,
        userId: String(d.userId),
        restaurantId: String(d.restaurantId),
        restaurantSnapshot: d.restaurantSnapshot,
        fulfillmentType: d.fulfillmentType,
        status: d.status,
        statusHistory: (d.statusHistory || []).map((h: any) => ({
          status: h.status,
          note: h.note,
          at: new Date(h.at).toISOString(),
        })),
        items: d.items || [],
        addressSnapshot: d.addressSnapshot,
        contactlessDelivery: Boolean(d.contactlessDelivery),
        scheduledFor: d.scheduledFor ? new Date(d.scheduledFor).toISOString() : undefined,
        couponCode: d.couponCode,
        pricing: d.pricing,
        paymentMethod: d.paymentMethod,
        paymentStatus: d.paymentStatus,
        paymentMode: d.paymentMode,
        razorpayOrderId: d.razorpayOrderId,
        razorpayPaymentId: d.razorpayPaymentId,
        utrReference: d.utrReference,
        etaMinutes: d.etaMinutes || 30,
        deliveryPartnerUserId: d.deliveryPartnerUserId ? String(d.deliveryPartnerUserId) : undefined,
        cancellationReason: d.cancellationReason,
        createdAt: new Date(d.createdAt).toISOString(),
        updatedAt: new Date(d.updatedAt).toISOString(),
      };
    }
    const found = mem.orders.find((o) => o.id === id);
    if (!found) return null;
    const { deliveryOtp: _o, deliveryOtpHash: _h, ...safe } = found;
    return safe;
  },

  async isUtrUsed(utr: string, excludeOrderId?: string): Promise<boolean> {
    const clean = utr.trim();
    if (useMongo()) {
      const existing = await Models.Order.findOne({ utrReference: clean }).lean();
      if (!existing) return false;
      return excludeOrderId ? String((existing as any)._id) !== excludeOrderId : true;
    }
    return mem.orders.some(
      (o) => o.utrReference === clean && (!excludeOrderId || o.id !== excludeOrderId)
    );
  },

  async findOrderByRazorpayOrderId(razorpayOrderId: string): Promise<StoredOrder | null> {
    const clean = razorpayOrderId.trim();
    if (!clean) return null;
    if (useMongo()) {
      const doc: any = await Models.Order.findOne({ razorpayOrderId: clean }).lean();
      if (!doc) return null;
      return this.getOrderById(String(doc._id));
    }
    const found = mem.orders.find((o) => o.razorpayOrderId === clean);
    if (!found) return null;
    const { deliveryOtp: _o, deliveryOtpHash: _h, ...safe } = found;
    return safe;
  },

  async upsertPaymentTransaction(
    input: Omit<StoredPayment, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<StoredPayment> {
    const now = new Date().toISOString();
    const normalizeDoc = (d: any): StoredPayment => ({
      id: String(d._id),
      orderId: d.orderId ? String(d.orderId) : undefined,
      orderNumber: d.orderNumber || undefined,
      paymentRef: d.paymentRef || undefined,
      userId: String(d.userId),
      provider: d.provider,
      mode: d.mode === 'live' ? 'live' : 'test',
      providerOrderId: d.providerOrderId || undefined,
      providerPaymentId: d.providerPaymentId || undefined,
      amountPaise: Number(d.amountPaise || 0),
      currency: d.currency || 'INR',
      status: d.status,
      method: d.method || undefined,
      vpa: d.vpa || undefined,
      email: d.email || undefined,
      contact: d.contact || undefined,
      verifiedVia: d.verifiedVia || undefined,
      signatureVerified: Boolean(d.signatureVerified),
      webhookEventId: d.webhookEventId || undefined,
      rawEventType: d.rawEventType || undefined,
      failureReason: d.failureReason || undefined,
      createdAt: new Date(d.createdAt).toISOString(),
      updatedAt: new Date(d.updatedAt).toISOString(),
    });

    if (useMongo() && /^[a-f0-9]{24}$/i.test(input.userId)) {
      const filter = input.paymentRef
        ? { paymentRef: input.paymentRef }
        : input.providerOrderId
        ? { providerOrderId: input.providerOrderId }
        : input.providerPaymentId
        ? { providerPaymentId: input.providerPaymentId }
        : null;

      const setFields: Record<string, unknown> = {
        userId: input.userId,
        provider: input.provider,
        mode: input.mode,
        amountPaise: input.amountPaise,
        currency: input.currency || 'INR',
        status: input.status,
      };
      if (input.orderId && /^[a-f0-9]{24}$/i.test(input.orderId)) setFields.orderId = input.orderId;
      if (input.orderNumber) setFields.orderNumber = input.orderNumber;
      if (input.paymentRef) setFields.paymentRef = input.paymentRef;
      if (input.providerOrderId) setFields.providerOrderId = input.providerOrderId;
      if (input.providerPaymentId) setFields.providerPaymentId = input.providerPaymentId;
      if (input.method) setFields.method = input.method;
      if (input.vpa) setFields.vpa = input.vpa;
      if (input.email) setFields.email = input.email;
      if (input.contact) setFields.contact = input.contact;
      if (input.verifiedVia) setFields.verifiedVia = input.verifiedVia;
      if (typeof input.signatureVerified === 'boolean') setFields.signatureVerified = input.signatureVerified;
      if (input.webhookEventId) setFields.webhookEventId = input.webhookEventId;
      if (input.rawEventType) setFields.rawEventType = input.rawEventType;
      if (input.failureReason !== undefined) setFields.failureReason = input.failureReason;

      if (filter) {
        const doc: any = await Models.Payment.findOneAndUpdate(
          filter,
          { $set: setFields },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        ).lean();
        return normalizeDoc(doc);
      }
      const created: any = await Models.Payment.create(setFields);
      return normalizeDoc(created);
    }

    const existing = mem.payments.find(
      (p) =>
        (input.paymentRef && p.paymentRef === input.paymentRef) ||
        (input.providerOrderId && p.providerOrderId === input.providerOrderId) ||
        (input.providerPaymentId && p.providerPaymentId === input.providerPaymentId)
    );
    if (existing) {
      Object.assign(existing, {
        ...existing,
        ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)),
        updatedAt: now,
      });
      return existing;
    }
    const created: StoredPayment = {
      ...input,
      id: makeId('pay'),
      createdAt: now,
      updatedAt: now,
    };
    mem.payments.unshift(created);
    return created;
  },

  async findPaymentByWebhookEventId(webhookEventId: string): Promise<StoredPayment | null> {
    const clean = webhookEventId.trim();
    if (!clean) return null;
    if (useMongo()) {
      const d: any = await Models.Payment.findOne({ webhookEventId: clean }).lean();
      if (!d) return null;
      return {
        id: String(d._id),
        orderId: d.orderId ? String(d.orderId) : undefined,
        orderNumber: d.orderNumber,
        paymentRef: d.paymentRef,
        userId: String(d.userId),
        provider: d.provider,
        mode: d.mode === 'live' ? 'live' : 'test',
        providerOrderId: d.providerOrderId,
        providerPaymentId: d.providerPaymentId,
        amountPaise: Number(d.amountPaise || 0),
        currency: d.currency || 'INR',
        status: d.status,
        method: d.method,
        vpa: d.vpa,
        verifiedVia: d.verifiedVia,
        signatureVerified: Boolean(d.signatureVerified),
        webhookEventId: d.webhookEventId,
        rawEventType: d.rawEventType,
        failureReason: d.failureReason,
        createdAt: new Date(d.createdAt).toISOString(),
        updatedAt: new Date(d.updatedAt).toISOString(),
      };
    }
    return mem.payments.find((p) => p.webhookEventId === clean) || null;
  },

  async listPaymentsByUser(userId: string): Promise<StoredPayment[]> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const docs: any[] = await Models.Payment.find({ userId }).sort({ createdAt: -1 }).limit(100).lean();
      return docs.map((d) => ({
        id: String(d._id),
        orderId: d.orderId ? String(d.orderId) : undefined,
        orderNumber: d.orderNumber,
        paymentRef: d.paymentRef,
        userId: String(d.userId),
        provider: d.provider,
        mode: d.mode === 'live' ? 'live' : 'test',
        providerOrderId: d.providerOrderId,
        providerPaymentId: d.providerPaymentId,
        amountPaise: Number(d.amountPaise || 0),
        currency: d.currency || 'INR',
        status: d.status,
        method: d.method,
        vpa: d.vpa,
        verifiedVia: d.verifiedVia,
        signatureVerified: Boolean(d.signatureVerified),
        failureReason: d.failureReason,
        createdAt: new Date(d.createdAt).toISOString(),
        updatedAt: new Date(d.updatedAt).toISOString(),
      }));
    }
    return mem.payments.filter((p) => p.userId === userId).slice(0, 100);
  },

  async listAllPayments(): Promise<StoredPayment[]> {
    if (useMongo()) {
      const docs: any[] = await Models.Payment.find({}).sort({ createdAt: -1 }).limit(200).lean();
      return docs.map((d) => ({
        id: String(d._id),
        orderId: d.orderId ? String(d.orderId) : undefined,
        orderNumber: d.orderNumber,
        paymentRef: d.paymentRef,
        userId: String(d.userId),
        provider: d.provider,
        mode: d.mode === 'live' ? 'live' : 'test',
        providerOrderId: d.providerOrderId,
        providerPaymentId: d.providerPaymentId,
        amountPaise: Number(d.amountPaise || 0),
        currency: d.currency || 'INR',
        status: d.status,
        method: d.method,
        vpa: d.vpa,
        verifiedVia: d.verifiedVia,
        signatureVerified: Boolean(d.signatureVerified),
        webhookEventId: d.webhookEventId,
        rawEventType: d.rawEventType,
        failureReason: d.failureReason,
        createdAt: new Date(d.createdAt).toISOString(),
        updatedAt: new Date(d.updatedAt).toISOString(),
      }));
    }
    return [...mem.payments].slice(0, 200);
  },

  async updateOrderStatus(id: string, status: string, note: string, extra?: Partial<StoredOrder>) {
    const entry = { status, note, at: new Date().toISOString() };
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      await Models.Order.findByIdAndUpdate(id, {
        $set: { status, ...(extra || {}) },
        $push: { statusHistory: entry },
      });
      return this.getOrderById(id);
    }
    const order = mem.orders.find((o) => o.id === id);
    if (!order) return null;
    order.status = status;
    order.statusHistory.push(entry);
    order.updatedAt = entry.at;
    if (extra) Object.assign(order, extra);
    return order;
  },

  async addReview(review: Omit<StoredReview, 'id' | 'helpfulVotes' | 'isVerifiedPurchase' | 'createdAt'>) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(review.orderId)) {
      const doc: any = await Models.Review.create({
        orderId: review.orderId,
        userId: review.userId,
        restaurantId: review.restaurantId,
        restaurantRating: review.restaurantRating,
        deliveryRating: review.deliveryRating,
        comment: review.comment,
        isVerifiedPurchase: true,
      });
      return {
        ...review,
        id: String(doc._id),
        helpfulVotes: 0,
        isVerifiedPurchase: true,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const created: StoredReview = {
      ...review,
      id: makeId('rev'),
      helpfulVotes: 0,
      isVerifiedPurchase: true,
      createdAt: new Date().toISOString(),
    };
    mem.reviews.unshift(created);
    const order = mem.orders.find((o) => o.id === review.orderId);
    if (order) order.hasReview = true;
    return created;
  },

  async listRestaurantReviews(restaurantId: string): Promise<StoredReview[]> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(restaurantId)) {
      const docs: any[] = await Models.Review.find({ restaurantId, isModeratedHidden: false })
        .populate('userId', 'name')
        .sort({ createdAt: -1 })
        .lean();
      return docs.map((d) => ({
        id: String(d._id),
        orderId: String(d.orderId),
        userId: String(d.userId?._id || d.userId),
        userName: d.userId?.name || 'Customer',
        restaurantId: String(d.restaurantId),
        restaurantRating: d.restaurantRating,
        deliveryRating: d.deliveryRating,
        comment: d.comment || '',
        helpfulVotes: d.helpfulVotes || 0,
        isVerifiedPurchase: true,
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    }
    return mem.reviews.filter((r) => r.restaurantId === restaurantId);
  },

  // ---------------- NOTIFICATIONS (MongoDB persisted when connected) ----------------
  async addNotification(n: Omit<StoredNotification, 'id' | 'isRead' | 'createdAt'>) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(n.userId)) {
      const doc: any = await Models.Notification.create({
        userId: n.userId,
        title: n.title,
        body: n.body,
        type: n.type,
        isRead: false,
      });
      return {
        id: String(doc._id),
        userId: String(doc.userId),
        title: doc.title,
        body: doc.body,
        type: doc.type,
        isRead: false,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const item: StoredNotification = {
      ...n,
      id: makeId('ntf'),
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    mem.notifications.unshift(item);
    return item;
  },

  async listNotifications(userId: string) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const docs: any[] = await Models.Notification.find({ userId })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();
      return docs.map((d) => ({
        id: String(d._id),
        userId: String(d.userId),
        title: d.title,
        body: d.body,
        type: d.type,
        isRead: Boolean(d.isRead),
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    }
    return mem.notifications.filter((n) => n.userId === userId).slice(0, 30);
  },

  async markAllNotificationsRead(userId: string) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      await Models.Notification.updateMany({ userId, isRead: false }, { $set: { isRead: true } });
      return;
    }
    for (const n of mem.notifications) {
      if (n.userId === userId) n.isRead = true;
    }
  },

  async listUserIdsByRole(roles: UserRole[]): Promise<string[]> {
    if (useMongo()) {
      const docs: any[] = await Models.User.find({
        role: { $in: roles },
        isSuspended: { $ne: true },
      })
        .select('_id')
        .limit(500)
        .lean();
      return docs.map((d) => String(d._id));
    }
    return mem.users
      .filter((u) => roles.includes(u.role) && !u.isSuspended)
      .map((u) => u.id);
  },

  // ---------------- RESTAURANT & DELIVERY PORTAL OPERATIONS ----------------
  async setRestaurantOpen(id: string, isOpen: boolean): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc = await Models.Restaurant.findByIdAndUpdate(id, { $set: { isOpen } }, { new: true });
      return Boolean(doc);
    }
    const demo = DEMO_RESTAURANTS.find((r) => r.id === id);
    if (!demo) return false;
    demo.isOpen = isOpen;
    demo.operatingHours = isOpen ? 'Open now' : 'Closed';
    return true;
  },

  async listRestaurantMenuItems(restaurantId: string): Promise<DemoMenuItem[]> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(restaurantId)) {
      const [cats, docs] = await Promise.all([
        Models.FoodCategory.find({ restaurantId }).lean(),
        Models.FoodItem.find({ restaurantId }).sort({ createdAt: -1 }).lean(),
      ]);
      const catMap: Record<string, string> = {};
      for (const c of cats as any[]) catMap[String(c._id)] = c.name;
      return (docs as any[]).map((f) => ({
        id: String(f._id),
        restaurantId: String(f.restaurantId),
        categoryName: catMap[String(f.categoryId)] || 'Menu',
        name: f.name,
        description: f.description || '',
        imageUrl: f.imageUrl || '',
        price: Number(f.price || 0),
        discountedPrice: f.discountedPrice,
        isVeg: Boolean(f.isVeg),
        isBestseller: Boolean(f.isBestseller),
        isAvailable: Boolean(f.isAvailable),
        spiceLevel: f.spiceLevel || 'Medium',
        prepTimeMins: f.prepTimeMins || 18,
        rating: f.rating || 0,
        ratingCount: f.ratingCount || 0,
        customizations: [],
      }));
    }
    return DEMO_MENU_ITEMS.filter((i) => i.restaurantId === restaurantId);
  },

  async createMenuItem(input: {
    restaurantId: string;
    categoryName: string;
    name: string;
    description: string;
    imageUrl: string;
    price: number;
    isVeg: boolean;
    spiceLevel: 'Mild' | 'Medium' | 'Spicy' | 'None';
    prepTimeMins: number;
  }): Promise<DemoMenuItem> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(input.restaurantId)) {
      let cat: any = await Models.FoodCategory.findOne({
        restaurantId: input.restaurantId,
        name: input.categoryName,
      });
      if (!cat) {
        cat = await Models.FoodCategory.create({
          restaurantId: input.restaurantId,
          name: input.categoryName,
          sortOrder: 99,
          isActive: true,
        });
      }
      const doc: any = await Models.FoodItem.create({
        restaurantId: input.restaurantId,
        categoryId: cat._id,
        name: input.name,
        description: input.description,
        imageUrl: input.imageUrl,
        price: input.price,
        isVeg: input.isVeg,
        isBestseller: false,
        isAvailable: true,
        spiceLevel: input.spiceLevel,
        prepTimeMins: input.prepTimeMins,
      });
      return {
        id: String(doc._id),
        restaurantId: String(doc.restaurantId),
        categoryName: input.categoryName,
        name: doc.name,
        description: doc.description,
        imageUrl: doc.imageUrl,
        price: doc.price,
        isVeg: doc.isVeg,
        isBestseller: false,
        isAvailable: true,
        spiceLevel: doc.spiceLevel,
        prepTimeMins: doc.prepTimeMins,
        rating: 0,
        ratingCount: 0,
        customizations: [],
      };
    }
    const created: DemoMenuItem = {
      id: makeId('dish'),
      restaurantId: input.restaurantId,
      categoryName: input.categoryName,
      name: input.name,
      description: input.description,
      imageUrl: input.imageUrl,
      price: input.price,
      isVeg: input.isVeg,
      isBestseller: false,
      isAvailable: true,
      spiceLevel: input.spiceLevel,
      prepTimeMins: input.prepTimeMins,
      rating: 0,
      ratingCount: 0,
      customizations: [],
    };
    DEMO_MENU_ITEMS.unshift(created);
    return created;
  },

  async setMenuItemAvailability(itemId: string, isAvailable: boolean): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(itemId)) {
      const doc = await Models.FoodItem.findByIdAndUpdate(
        itemId,
        { $set: { isAvailable } },
        { new: true }
      );
      return Boolean(doc);
    }
    const item = DEMO_MENU_ITEMS.find((i) => i.id === itemId);
    if (!item) return false;
    item.isAvailable = isAvailable;
    return true;
  },

  async setPartnerOnline(userId: string, online: boolean): Promise<boolean> {
    mem.partnerOnline[userId] = online;
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      await Models.DeliveryPartner.findOneAndUpdate(
        { userId },
        { $set: { isOnline: online } },
        { upsert: false }
      );
    }
    return online;
  },

  async isPartnerOnline(userId: string): Promise<boolean> {
    if (typeof mem.partnerOnline[userId] === 'boolean') return mem.partnerOnline[userId];
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.DeliveryPartner.findOne({ userId }).select('isOnline').lean();
      return Boolean(doc?.isOnline);
    }
    return false;
  },

  async recordOrderDriverLocation(orderId: string, userId: string, lat: number, lng: number) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(orderId) && /^[a-f0-9]{24}$/i.test(userId)) {
      const partner: any = await Models.DeliveryPartner.findOne({ userId }).select('_id').lean();
      if (partner?._id) {
        await Models.DeliveryLocation.create({
          partnerId: partner._id,
          orderId,
          location: { type: 'Point', coordinates: [lng, lat] },
        });
      }
    }
    const ord = mem.orders.find((o) => o.id === orderId);
    if (ord) {
      ord.deliveryLocation = { lat, lng, updatedAt: new Date().toISOString() };
    }
  },

  // ---------------- PARTNER ONBOARDING & PORTAL SUMMARY (MongoDB persisted) ----------------
  async addPartnerInquiry(data: Omit<PartnerInquiry, 'id' | 'createdAt' | 'status'>) {
    if (useMongo()) {
      const doc: any = await Models.PartnerInquiry.create({ ...data, status: 'PENDING' });
      return {
        id: String(doc._id),
        type: doc.type,
        name: doc.name,
        businessName: doc.businessName,
        phone: doc.phone,
        email: doc.email,
        area: doc.area,
        status: doc.status,
        createdAt: new Date(doc.createdAt).toISOString(),
      } as PartnerInquiry;
    }
    const created: PartnerInquiry = {
      ...data,
      id: makeId('inq'),
      createdAt: new Date().toISOString(),
      status: 'PENDING',
    };
    mem.partnerInquiries.unshift(created);
    return created;
  },

  async listPartnerInquiries(): Promise<PartnerInquiry[]> {
    if (useMongo()) {
      const docs: any[] = await Models.PartnerInquiry.find({}).sort({ createdAt: -1 }).limit(100).lean();
      return docs.map((d) => ({
        id: String(d._id),
        type: d.type,
        name: d.name,
        businessName: d.businessName,
        phone: d.phone,
        email: d.email,
        area: d.area,
        status: d.status,
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    }
    return mem.partnerInquiries;
  },

  async findLatestInquiryByEmail(
    email: string,
    type?: 'RESTAURANT' | 'DELIVERY'
  ): Promise<PartnerInquiry | null> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return null;
    if (useMongo()) {
      const q: Record<string, unknown> = { email: normalized };
      if (type) q.type = type;
      const d: any = await Models.PartnerInquiry.findOne(q).sort({ createdAt: -1 }).lean();
      if (!d) return null;
      return {
        id: String(d._id),
        type: d.type,
        name: d.name,
        businessName: d.businessName,
        phone: d.phone,
        email: d.email,
        area: d.area,
        status: d.status,
        createdAt: new Date(d.createdAt).toISOString(),
      };
    }
    return (
      mem.partnerInquiries.find(
        (inq) => inq.email.toLowerCase() === normalized && (!type || inq.type === type)
      ) || null
    );
  },

  async listRestaurantsByOwner(ownerUserId: string): Promise<DemoRestaurant[]> {
    const all = await this.listRestaurants({});
    return all.filter((r) => r.ownerUserId === ownerUserId);
  },

  async updatePartnerInquiryStatus(
    id: string,
    status: 'APPROVED' | 'REJECTED'
  ): Promise<PartnerInquiry | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const d: any = await Models.PartnerInquiry.findByIdAndUpdate(
        id,
        { $set: { status } },
        { new: true }
      ).lean();
      if (!d) return null;
      return {
        id: String(d._id),
        type: d.type,
        name: d.name,
        businessName: d.businessName,
        phone: d.phone,
        email: d.email,
        area: d.area,
        status: d.status,
        createdAt: new Date(d.createdAt).toISOString(),
      };
    }
    const item = mem.partnerInquiries.find((i) => i.id === id);
    if (!item) return null;
    item.status = status;
    return item;
  },

  async getPortalSummary() {
    const pendingInquiries = useMongo()
      ? await Models.PartnerInquiry.countDocuments({ status: 'PENDING' })
      : mem.partnerInquiries.filter((i) => i.status === 'PENDING').length;

    return {
      restaurantsCount: useMongo()
        ? (await Models.Restaurant.countDocuments()) || DEMO_RESTAURANTS.length
        : DEMO_RESTAURANTS.length,
      menuItemsCount: useMongo()
        ? (await Models.FoodItem.countDocuments()) || DEMO_MENU_ITEMS.length
        : DEMO_MENU_ITEMS.length,
      couponsCount: useMongo()
        ? (await Models.Coupon.countDocuments({ isActive: true })) || DEMO_COUPONS.length
        : DEMO_COUPONS.length,
      ordersCount: useMongo() ? await Models.Order.countDocuments() : mem.orders.length,
      usersCount: useMongo() ? await Models.User.countDocuments() : mem.users.length,
      pendingInquiries,
    };
  },
};
