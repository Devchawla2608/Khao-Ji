export type DocStatus = 'MISSING' | 'PENDING' | 'VERIFIED' | 'REJECTED';

export interface RestaurantDocument {
  key: 'FSSAI' | 'GST' | 'PAN' | 'BANK_PROOF' | 'OWNERSHIP_PROOF';
  label: string;
  fileName: string;
  url: string;
  referenceNumber: string;
  status: DocStatus;
  remark: string;
  updatedAt: string;
}

export interface DaySchedule {
  day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  isOff: boolean;
  openTime: string;
  closeTime: string;
  lunchOpen?: string;
  lunchClose?: string;
  dinnerOpen?: string;
  dinnerClose?: string;
  useSplitShift: boolean;
}

export interface FestiveTiming {
  id: string;
  date: string;
  label: string;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

export interface RestaurantOperatingConfig {
  schedule: DaySchedule[];
  autoCloseOutsideHours: boolean;
  acceptScheduledOrders: boolean;
  isPaused: boolean;
  pauseReason: string;
  pauseUntil: string;
  holidayDates: string[];
  festiveTimings: FestiveTiming[];
  estimatedPrepTimeMins: number;
}

export interface RestaurantProfileExtended {
  restaurantId: string;
  ownerName: string;
  ownerPhone: string;
  ownerEmail: string;
  legalBusinessName: string;
  restaurantType: 'QSR' | 'Cloud Kitchen' | 'Cafe' | 'Fine Dining' | 'Bakery' | 'Street Food';
  logoUrl: string;
  coverImage: string;
  gallery: string[];
  cuisines: string[];
  contactPhone: string;
  contactEmail: string;
  serviceArea: string;
  address: {
    line1: string;
    landmark: string;
    city: string;
    state: string;
    pincode: string;
  };
  coordinates: { lat: number; lng: number };
  pendingLocationChange?: {
    lat: number;
    lng: number;
    addressLine1: string;
    requestedAt: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
  } | null;
  gstApplicable: boolean;
  gstNumber: string;
  fssaiLicense: string;
  panNumber: string;
  bankAccountHolder: string;
  bankAccountMasked: string;
  bankIfsc: string;
  bankName: string;
  termsAccepted: boolean;
  termsAcceptedAt?: string;
  documents: RestaurantDocument[];
  updatedAt: string;
}

export interface MenuCategoryRecord {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
}

export interface FoodItemExtended {
  itemId: string;
  discountedPrice?: number;
  isRecommended?: boolean;
  taxPercent: number;
  packagingCharge: number;
  servingSize: string;
  portionInfo: string;
  ingredients: string;
  allergens: string;
  nutrition?: {
    calories?: number;
    protein?: string;
    carbs?: string;
    fat?: string;
  };
  tags: string[];
  station: 'TANDOOR' | 'CURRY' | 'BIRYANI' | 'CHINESE' | 'BEVERAGE' | 'DESSERT' | 'PACKING';
  stockQty: number | null;
  lowStockThreshold: number;
  tempDisabledUntil?: string;
}

export interface IngredientRecord {
  id: string;
  restaurantId: string;
  name: string;
  unit: string;
  currentStock: number;
  minStock: number;
  consumedTotal: number;
  wastedTotal: number;
  updatedAt: string;
}

export interface StockLogEntry {
  id: string;
  restaurantId: string;
  targetType: 'ITEM' | 'INGREDIENT';
  targetId: string;
  targetName: string;
  change: number;
  reason: string;
  by: string;
  at: string;
}

export interface KdsOrderMeta {
  orderId: string;
  priority: boolean;
  estimatedPrepMins?: number;
  assignedStaff: string;
  sentToKitchenAt?: string;
  handedOverAt?: string;
  itemPreparedMap: Record<string, boolean>;
  rejectionReason?: string;
  deliveryDelayReported?: boolean;
  missingRiderReported?: boolean;
  deliveryIssueNote?: string;
}

export type RestaurantOfferType =
  | 'PERCENTAGE'
  | 'FLAT'
  | 'BOGO'
  | 'ITEM_DISCOUNT'
  | 'CATEGORY_DISCOUNT'
  | 'COMBO'
  | 'FREE_ITEM'
  | 'TIME_BASED'
  | 'FIRST_ORDER'
  | 'REPEAT_CUSTOMER';

export interface RestaurantOfferRecord {
  id: string;
  restaurantId: string;
  code: string;
  title: string;
  description: string;
  offerType: RestaurantOfferType;
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number;
  targetItemName?: string;
  targetCategory?: string;
  freeItemName?: string;
  timeWindow?: string;
  startDate: string;
  endDate: string;
  usageLimit: number;
  usedCount: number;
  revenueGenerated: number;
  discountGiven: number;
  isActive: boolean;
  createdAt: string;
}

export interface MarketingCampaignRecord {
  id: string;
  restaurantId: string;
  type:
    | 'SPONSORED_LISTING'
    | 'FEATURED_RESTAURANT'
    | 'PROMO_BANNER'
    | 'SPECIAL_MENU'
    | 'BESTSELLER_PROMO'
    | 'DISCOUNT_CAMPAIGN';
  title: string;
  budget: number;
  startDate: string;
  endDate: string;
  bannerText: string;
  status: 'REQUESTED' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  impressions: number;
  clicks: number;
  orders: number;
  createdAt: string;
}

export interface RestaurantReviewRow {
  id: string;
  userName: string;
  restaurantRating: number;
  deliveryRating?: number;
  comment: string;
  helpfulVotes: number;
  isVerifiedPurchase: boolean;
  createdAt: string;
  ownerReply?: string;
  repliedAt?: string;
  reported?: boolean;
  reportReason?: string;
}

export interface FunnelMetrics {
  impressions: number;
  pageViews: number;
  menuItemViews: number;
  addToCartCount: number;
  ordersCount: number;
}

export interface SalesPoint {
  label: string;
  revenue: number;
  orders: number;
}

export interface RestaurantAnalyticsResponse {
  analytics: {
    totalOrders: number;
    todayOrders: number;
    pendingOrders: number;
    acceptedOrders: number;
    preparingOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    rejectedOrders: number;
    grossRevenue: number;
    commissionPercent: number;
    commissionDeduction: number;
    refundDeductions: number;
    netEarnings: number;
    averageRating: number;
    reviewCount: number;
    bestsellers: { name: string; qty: number; revenue: number }[];
    recentReviews: { restaurantRating: number; comment: string; createdAt: string }[];
    // Advanced fields
    todayRevenue: number;
    yesterdayRevenue: number;
    todayOrdersChangePct: number;
    todayRevenueChangePct: number;
    weekRevenueChangePct: number;
    monthRevenueChangePct: number;
    totalSales: number;
    averageOrderValue: number;
    avgPrepTimeMins: number;
    readyForPickupOrders: number;
    activePrepOrders: number;
    pendingSettlementAmount: number;
    lowPerformers: { name: string; qty: number; revenue: number }[];
    dailySeries: SalesPoint[];
    weeklySeries: SalesPoint[];
    monthlySeries: SalesPoint[];
  };
  meta: {
    approvalStatus: string;
    approvalRemarks: string;
    fssaiLicense: string;
    gstNumber: string;
    holidayDates: string[];
    temporaryClosureNote: string;
  };
}
