import crypto from 'crypto';
import { DEMO_MENU_ITEMS, DEMO_RESTAURANTS } from './seedData.ts';
import type { StoredOrder } from './store.ts';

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
  stockQty: number | null; // null = unlimited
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
  timeWindow?: string; // e.g. "12:00-15:00"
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

export interface ReviewMetaRecord {
  reviewId: string;
  ownerReply?: string;
  repliedAt?: string;
  repliedBy?: string;
  reported?: boolean;
  reportReason?: string;
  reportedAt?: string;
}

export interface FunnelMetrics {
  impressions: number;
  pageViews: number;
  menuItemViews: number;
  addToCartCount: number;
  ordersCount: number;
}

export const DAYS_OF_WEEK: DaySchedule['day'][] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const DEFAULT_CUISINES = [
  'North Indian',
  'South Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Tandoor',
  'Fast Food',
  'Cafe',
  'Bakery',
  'Desserts',
  'Beverages',
  'Punjabi',
  'Continental',
  'Pure Veg',
];

export const DEFAULT_DOCUMENTS = (): RestaurantDocument[] => [
  { key: 'FSSAI', label: 'FSSAI License Certificate', fileName: '', url: '', referenceNumber: '', status: 'MISSING', remark: '', updatedAt: new Date().toISOString() },
  { key: 'GST', label: 'GST Registration Certificate', fileName: '', url: '', referenceNumber: '', status: 'MISSING', remark: '', updatedAt: new Date().toISOString() },
  { key: 'PAN', label: 'PAN Card Copy', fileName: '', url: '', referenceNumber: '', status: 'MISSING', remark: '', updatedAt: new Date().toISOString() },
  { key: 'BANK_PROOF', label: 'Cancelled Cheque / Bank Proof', fileName: '', url: '', referenceNumber: '', status: 'MISSING', remark: '', updatedAt: new Date().toISOString() },
  { key: 'OWNERSHIP_PROOF', label: 'Business Ownership / Shop Act Proof', fileName: '', url: '', referenceNumber: '', status: 'MISSING', remark: '', updatedAt: new Date().toISOString() },
];

export function defaultOperatingConfig(prepMins = 25): RestaurantOperatingConfig {
  return {
    schedule: DAYS_OF_WEEK.map((day) => ({
      day,
      isOff: false,
      openTime: '10:00',
      closeTime: '23:00',
      lunchOpen: '12:00',
      lunchClose: '15:30',
      dinnerOpen: '18:30',
      dinnerClose: '23:00',
      useSplitShift: false,
    })),
    autoCloseOutsideHours: false,
    acceptScheduledOrders: true,
    isPaused: false,
    pauseReason: '',
    pauseUntil: '',
    holidayDates: [],
    festiveTimings: [],
    estimatedPrepTimeMins: prepMins,
  };
}

export function maskBankAccount(raw: string): string {
  const digits = raw.replace(/\s+/g, '');
  if (!digits) return '';
  if (digits.startsWith('XXXX')) return digits;
  const last4 = digits.slice(-4);
  return `XXXX-XXXX-${last4}`;
}

export function isWithinOperatingHours(config: RestaurantOperatingConfig, now = new Date()): boolean {
  if (!config.autoCloseOutsideHours) return true;
  const isoDate = now.toISOString().slice(0, 10);
  if (config.holidayDates.includes(isoDate)) return false;

  const festive = config.festiveTimings.find((f) => f.date === isoDate);
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (festive) {
    if (festive.isClosed) return false;
    return hhmm >= festive.openTime && hhmm <= festive.closeTime;
  }

  const dayMap: DaySchedule['day'][] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const day = dayMap[now.getDay()];
  const row = config.schedule.find((s) => s.day === day);
  if (!row || row.isOff) return false;

  if (row.useSplitShift) {
    const inLunch = Boolean(row.lunchOpen && row.lunchClose && hhmm >= row.lunchOpen && hhmm <= row.lunchClose);
    const inDinner = Boolean(row.dinnerOpen && row.dinnerClose && hhmm >= row.dinnerOpen && hhmm <= row.dinnerClose);
    return inLunch || inDinner;
  }
  return hhmm >= row.openTime && hhmm <= row.closeTime;
}

const memPortal = {
  profiles: new Map<string, RestaurantProfileExtended>(),
  operating: new Map<string, RestaurantOperatingConfig>(),
  categories: new Map<string, MenuCategoryRecord[]>(),
  itemExt: new Map<string, FoodItemExtended>(),
  ingredients: new Map<string, IngredientRecord[]>(),
  stockLogs: new Map<string, StockLogEntry[]>(),
  kdsMeta: new Map<string, KdsOrderMeta>(),
  offers: new Map<string, RestaurantOfferRecord[]>(),
  campaigns: new Map<string, MarketingCampaignRecord[]>(),
  reviewMeta: new Map<string, ReviewMetaRecord>(),
  funnel: new Map<string, FunnelMetrics>(),
  staff: new Map<string, string[]>(),
};

const SEED_CATEGORY_NAMES = [
  'Recommended',
  'Starters',
  'Main Course',
  'Biryani',
  'Chinese',
  'North Indian',
  'South Indian',
  'Desserts',
  'Beverages',
];

export const RestaurantPortalStore = {
  // ---------------- PROFILE & KYC ----------------
  getProfile(restaurantId: string, fallbackRest?: any): RestaurantProfileExtended {
    const existing = memPortal.profiles.get(restaurantId);
    if (existing) return existing;
    const r = fallbackRest || DEMO_RESTAURANTS.find((x) => x.id === restaurantId);
    const created: RestaurantProfileExtended = {
      restaurantId,
      ownerName: '',
      ownerPhone: r?.contactPhone || '',
      ownerEmail: '',
      legalBusinessName: r?.name || '',
      restaurantType:
        r?.category === 'Cloud Kitchen'
          ? 'Cloud Kitchen'
          : r?.category === 'Cafe'
          ? 'Cafe'
          : r?.category === 'Bakery'
          ? 'Bakery'
          : r?.category === 'Street Food'
          ? 'Street Food'
          : 'QSR',
      logoUrl: r?.coverImage || '',
      coverImage: r?.coverImage || '',
      gallery: Array.isArray(r?.gallery) ? [...r.gallery] : [],
      cuisines: Array.isArray(r?.cuisines) ? [...r.cuisines] : [],
      contactPhone: r?.contactPhone || '',
      contactEmail: '',
      serviceArea: r?.address?.city || '',
      address: {
        line1: r?.address?.line1 || '',
        landmark: r?.address?.landmark || '',
        city: r?.address?.city || '',
        state: r?.address?.state || '',
        pincode: r?.address?.pincode || '',
      },
      coordinates: {
        lat: Number(r?.location?.coordinates?.[1] || 28.6139),
        lng: Number(r?.location?.coordinates?.[0] || 77.209),
      },
      pendingLocationChange: null,
      gstApplicable: false,
      gstNumber: '',
      fssaiLicense: '',
      panNumber: '',
      bankAccountHolder: '',
      bankAccountMasked: '',
      bankIfsc: '',
      bankName: '',
      termsAccepted: false,
      documents: DEFAULT_DOCUMENTS(),
      updatedAt: new Date().toISOString(),
    };
    memPortal.profiles.set(restaurantId, created);
    return created;
  },

  updateProfile(
    restaurantId: string,
    patch: Partial<RestaurantProfileExtended> & { name?: string; description?: string; bankAccountNumber?: string }
  ): RestaurantProfileExtended {
    const current = this.getProfile(restaurantId);
    const next: RestaurantProfileExtended = {
      ...current,
      ...patch,
      address: patch.address ? { ...current.address, ...patch.address } : current.address,
      coordinates: current.coordinates,
      updatedAt: new Date().toISOString(),
    };
    if (typeof patch.bankAccountNumber === 'string' && patch.bankAccountNumber.trim()) {
      next.bankAccountMasked = maskBankAccount(patch.bankAccountNumber.trim());
    }
    if (patch.termsAccepted && !current.termsAcceptedAt) {
      next.termsAcceptedAt = new Date().toISOString();
    }
    // Map location change is queued for verification rather than overwriting live coordinates directly
    if (
      patch.coordinates &&
      (Math.abs(patch.coordinates.lat - current.coordinates.lat) > 0.0001 ||
        Math.abs(patch.coordinates.lng - current.coordinates.lng) > 0.0001)
    ) {
      next.pendingLocationChange = {
        lat: patch.coordinates.lat,
        lng: patch.coordinates.lng,
        addressLine1: next.address.line1,
        requestedAt: new Date().toISOString(),
        status: 'PENDING',
      };
    }
    memPortal.profiles.set(restaurantId, next);

    // Sync core fields to DEMO_RESTAURANTS when running in preview mode
    const demoRest = DEMO_RESTAURANTS.find((r) => r.id === restaurantId);
    if (demoRest) {
      if (typeof patch.name === 'string' && patch.name.trim()) demoRest.name = patch.name.trim();
      if (typeof patch.description === 'string') demoRest.description = patch.description.trim();
      if (typeof patch.coverImage === 'string' && patch.coverImage) demoRest.coverImage = patch.coverImage;
      if (Array.isArray(patch.gallery)) demoRest.gallery = patch.gallery;
      if (Array.isArray(patch.cuisines) && patch.cuisines.length > 0) demoRest.cuisines = patch.cuisines;
      if (typeof patch.contactPhone === 'string' && patch.contactPhone.trim()) demoRest.contactPhone = patch.contactPhone.trim();
      if (patch.address) demoRest.address = { ...demoRest.address, ...patch.address };
    }
    return next;
  },

  upsertDocument(
    restaurantId: string,
    docKey: RestaurantDocument['key'],
    input: { fileName?: string; url?: string; referenceNumber?: string }
  ): RestaurantProfileExtended {
    const profile = this.getProfile(restaurantId);
    const docs = profile.documents.map((d) => {
      if (d.key !== docKey) return d;
      return {
        ...d,
        fileName: input.fileName ?? d.fileName,
        url: input.url ?? d.url,
        referenceNumber: input.referenceNumber ?? d.referenceNumber,
        status: 'PENDING' as DocStatus,
        remark: '',
        updatedAt: new Date().toISOString(),
      };
    });
    profile.documents = docs;
    if (docKey === 'FSSAI' && input.referenceNumber) profile.fssaiLicense = input.referenceNumber;
    if (docKey === 'GST' && input.referenceNumber) {
      profile.gstNumber = input.referenceNumber;
      profile.gstApplicable = true;
    }
    if (docKey === 'PAN' && input.referenceNumber) profile.panNumber = input.referenceNumber;
    profile.updatedAt = new Date().toISOString();
    memPortal.profiles.set(restaurantId, profile);
    return profile;
  },

  reviewDocument(
    restaurantId: string,
    docKey: RestaurantDocument['key'],
    status: 'VERIFIED' | 'REJECTED',
    remark: string
  ): RestaurantProfileExtended {
    const profile = this.getProfile(restaurantId);
    profile.documents = profile.documents.map((d) =>
      d.key === docKey ? { ...d, status, remark, updatedAt: new Date().toISOString() } : d
    );
    profile.updatedAt = new Date().toISOString();
    memPortal.profiles.set(restaurantId, profile);
    return profile;
  },

  // ---------------- OPERATING HOURS ----------------
  getOperatingConfig(restaurantId: string, prepMins = 25): RestaurantOperatingConfig {
    const existing = memPortal.operating.get(restaurantId);
    if (existing) return existing;
    const cfg = defaultOperatingConfig(prepMins);
    memPortal.operating.set(restaurantId, cfg);
    return cfg;
  },

  updateOperatingConfig(
    restaurantId: string,
    patch: Partial<RestaurantOperatingConfig>
  ): RestaurantOperatingConfig {
    const current = this.getOperatingConfig(restaurantId);
    const next: RestaurantOperatingConfig = {
      ...current,
      ...patch,
      schedule: Array.isArray(patch.schedule) ? patch.schedule : current.schedule,
      holidayDates: Array.isArray(patch.holidayDates) ? patch.holidayDates : current.holidayDates,
      festiveTimings: Array.isArray(patch.festiveTimings) ? patch.festiveTimings : current.festiveTimings,
    };
    memPortal.operating.set(restaurantId, next);
    const demoRest = DEMO_RESTAURANTS.find((r) => r.id === restaurantId);
    if (demoRest) {
      if (typeof next.estimatedPrepTimeMins === 'number') {
        demoRest.avgPrepTimeMins = next.estimatedPrepTimeMins;
      }
      const mon = next.schedule.find((d) => !d.isOff);
      if (mon) {
        demoRest.operatingHours = mon.useSplitShift
          ? `${mon.lunchOpen}-${mon.lunchClose}, ${mon.dinnerOpen}-${mon.dinnerClose}`
          : `${mon.openTime} - ${mon.closeTime}`;
      }
    }
    return next;
  },

  // ---------------- MENU CATEGORIES ----------------
  listCategories(restaurantId: string, existingItemCategories: string[] = []): MenuCategoryRecord[] {
    let list = memPortal.categories.get(restaurantId);
    if (!list) {
      const names = Array.from(new Set([...existingItemCategories, ...SEED_CATEGORY_NAMES]));
      list = names.map((name, idx) => ({
        id: `cat-${restaurantId.slice(-6)}-${idx + 1}`,
        restaurantId,
        name,
        description: '',
        imageUrl: '',
        sortOrder: idx + 1,
        isActive: true,
      }));
      memPortal.categories.set(restaurantId, list);
    }
    return [...list].sort((a, b) => a.sortOrder - b.sortOrder);
  },

  createCategory(
    restaurantId: string,
    input: { name: string; description?: string; imageUrl?: string; isActive?: boolean }
  ): MenuCategoryRecord {
    const list = this.listCategories(restaurantId);
    const exists = list.find((c) => c.name.toLowerCase() === input.name.trim().toLowerCase());
    if (exists) throw new Error(`Category "${input.name}" already exists.`);
    const row: MenuCategoryRecord = {
      id: `cat-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      restaurantId,
      name: input.name.trim(),
      description: input.description?.trim() || '',
      imageUrl: input.imageUrl?.trim() || '',
      sortOrder: list.length + 1,
      isActive: input.isActive !== false,
    };
    list.push(row);
    memPortal.categories.set(restaurantId, list);
    return row;
  },

  updateCategory(
    restaurantId: string,
    catId: string,
    patch: Partial<Omit<MenuCategoryRecord, 'id' | 'restaurantId'>>
  ): MenuCategoryRecord | null {
    const list = this.listCategories(restaurantId);
    const cat = list.find((c) => c.id === catId);
    if (!cat) return null;
    Object.assign(cat, patch);
    memPortal.categories.set(restaurantId, list);
    return { ...cat };
  },

  deleteCategory(restaurantId: string, catId: string): boolean {
    const list = this.listCategories(restaurantId);
    const idx = list.findIndex((c) => c.id === catId);
    if (idx < 0) return false;
    list.splice(idx, 1);
    list.forEach((c, i) => {
      c.sortOrder = i + 1;
    });
    memPortal.categories.set(restaurantId, list);
    return true;
  },

  reorderCategories(restaurantId: string, orderedIds: string[]): MenuCategoryRecord[] {
    const list = this.listCategories(restaurantId);
    const byId = new Map(list.map((c) => [c.id, c]));
    const next: MenuCategoryRecord[] = [];
    orderedIds.forEach((id) => {
      const found = byId.get(id);
      if (found) {
        next.push(found);
        byId.delete(id);
      }
    });
    for (const rest of byId.values()) next.push(rest);
    next.forEach((c, idx) => {
      c.sortOrder = idx + 1;
    });
    memPortal.categories.set(restaurantId, next);
    return next;
  },

  // ---------------- ITEM EXTENDED DETAILS & CUSTOMIZATIONS ----------------
  getItemExt(itemId: string): FoodItemExtended {
    const existing = memPortal.itemExt.get(itemId);
    if (existing) return existing;
    const def: FoodItemExtended = {
      itemId,
      isRecommended: false,
      taxPercent: 5,
      packagingCharge: 10,
      servingSize: '1 plate',
      portionInfo: 'Serves 1',
      ingredients: '',
      allergens: '',
      tags: [],
      station: 'CURRY',
      stockQty: null,
      lowStockThreshold: 5,
    };
    return def;
  },

  setItemExt(itemId: string, patch: Partial<Omit<FoodItemExtended, 'itemId'>>): FoodItemExtended {
    const current = this.getItemExt(itemId);
    const next: FoodItemExtended = { ...current, ...patch };
    memPortal.itemExt.set(itemId, next);
    const demoItem = DEMO_MENU_ITEMS.find((i) => i.id === itemId);
    if (demoItem) {
      if (typeof patch.discountedPrice === 'number') {
        demoItem.discountedPrice = patch.discountedPrice > 0 ? patch.discountedPrice : undefined;
      }
      if (typeof patch.stockQty === 'number' && patch.stockQty <= 0) {
        demoItem.isAvailable = false;
      }
    }
    return next;
  },

  updateItemCustomizations(itemId: string, groups: any[]): boolean {
    const demoItem = DEMO_MENU_ITEMS.find((i) => i.id === itemId);
    if (demoItem) {
      demoItem.customizations = groups;
      return true;
    }
    return false;
  },

  getAllItemExts(): Record<string, FoodItemExtended> {
    const out: Record<string, FoodItemExtended> = {};
    for (const [k, v] of memPortal.itemExt.entries()) out[k] = v;
    return out;
  },

  // ---------------- INGREDIENTS & STOCK LOGS ----------------
  listIngredients(restaurantId: string): IngredientRecord[] {
    return [...(memPortal.ingredients.get(restaurantId) || [])];
  },

  createIngredient(
    restaurantId: string,
    input: { name: string; unit: string; currentStock: number; minStock: number }
  ): IngredientRecord {
    const list = memPortal.ingredients.get(restaurantId) || [];
    const row: IngredientRecord = {
      id: `ing-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      restaurantId,
      name: input.name.trim(),
      unit: input.unit.trim() || 'kg',
      currentStock: Math.max(0, input.currentStock),
      minStock: Math.max(0, input.minStock),
      consumedTotal: 0,
      wastedTotal: 0,
      updatedAt: new Date().toISOString(),
    };
    list.unshift(row);
    memPortal.ingredients.set(restaurantId, list);
    this.addStockLog(restaurantId, 'INGREDIENT', row.id, row.name, row.currentStock, 'Initial stock added', 'owner');
    return row;
  },

  adjustIngredient(
    restaurantId: string,
    ingId: string,
    action: 'RESTOCK' | 'CONSUME' | 'WASTAGE' | 'SET',
    qty: number,
    reason: string,
    by: string
  ): IngredientRecord | null {
    const list = memPortal.ingredients.get(restaurantId) || [];
    const row = list.find((x) => x.id === ingId);
    if (!row) return null;
    const cleanQty = Math.max(0, Number(qty) || 0);
    let delta = 0;
    if (action === 'RESTOCK') {
      row.currentStock += cleanQty;
      delta = cleanQty;
    } else if (action === 'CONSUME') {
      delta = -Math.min(row.currentStock, cleanQty);
      row.currentStock = Math.max(0, row.currentStock - cleanQty);
      row.consumedTotal += cleanQty;
    } else if (action === 'WASTAGE') {
      delta = -Math.min(row.currentStock, cleanQty);
      row.currentStock = Math.max(0, row.currentStock - cleanQty);
      row.wastedTotal += cleanQty;
    } else {
      delta = cleanQty - row.currentStock;
      row.currentStock = cleanQty;
    }
    row.updatedAt = new Date().toISOString();
    memPortal.ingredients.set(restaurantId, list);
    this.addStockLog(restaurantId, 'INGREDIENT', row.id, row.name, delta, reason || action, by);
    return { ...row };
  },

  deleteIngredient(restaurantId: string, ingId: string): boolean {
    const list = memPortal.ingredients.get(restaurantId) || [];
    const idx = list.findIndex((x) => x.id === ingId);
    if (idx < 0) return false;
    list.splice(idx, 1);
    memPortal.ingredients.set(restaurantId, list);
    return true;
  },

  addStockLog(
    restaurantId: string,
    targetType: 'ITEM' | 'INGREDIENT',
    targetId: string,
    targetName: string,
    change: number,
    reason: string,
    by: string
  ) {
    const list = memPortal.stockLogs.get(restaurantId) || [];
    list.unshift({
      id: `log-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      restaurantId,
      targetType,
      targetId,
      targetName,
      change,
      reason,
      by,
      at: new Date().toISOString(),
    });
    memPortal.stockLogs.set(restaurantId, list.slice(0, 120));
  },

  listStockLogs(restaurantId: string): StockLogEntry[] {
    return [...(memPortal.stockLogs.get(restaurantId) || [])];
  },

  // ---------------- KDS & KITCHEN STAFF ----------------
  getKdsMeta(orderId: string): KdsOrderMeta {
    return (
      memPortal.kdsMeta.get(orderId) || {
        orderId,
        priority: false,
        assignedStaff: '',
        itemPreparedMap: {},
      }
    );
  },

  updateKdsMeta(orderId: string, patch: Partial<Omit<KdsOrderMeta, 'orderId'>>): KdsOrderMeta {
    const current = this.getKdsMeta(orderId);
    const next: KdsOrderMeta = {
      ...current,
      ...patch,
      itemPreparedMap: patch.itemPreparedMap
        ? { ...current.itemPreparedMap, ...patch.itemPreparedMap }
        : current.itemPreparedMap,
    };
    memPortal.kdsMeta.set(orderId, next);
    return next;
  },

  getKdsMetaMap(orderIds: string[]): Record<string, KdsOrderMeta> {
    const map: Record<string, KdsOrderMeta> = {};
    for (const id of orderIds) {
      const m = memPortal.kdsMeta.get(id);
      if (m) map[id] = m;
    }
    return map;
  },

  listKitchenStaff(restaurantId: string): string[] {
    let staff = memPortal.staff.get(restaurantId);
    if (!staff) {
      staff = ['Head Chef', 'Tandoor Station', 'Curry Station', 'Packing Desk'];
      memPortal.staff.set(restaurantId, staff);
    }
    return [...staff];
  },

  setKitchenStaff(restaurantId: string, staff: string[]): string[] {
    const clean = Array.from(new Set(staff.map((s) => s.trim()).filter(Boolean))).slice(0, 30);
    memPortal.staff.set(restaurantId, clean);
    return clean;
  },

  // ---------------- OFFERS & DISCOUNTS ----------------
  listOffers(restaurantId: string): RestaurantOfferRecord[] {
    return [...(memPortal.offers.get(restaurantId) || [])];
  },

  createOffer(
    restaurantId: string,
    input: Omit<RestaurantOfferRecord, 'id' | 'restaurantId' | 'usedCount' | 'revenueGenerated' | 'discountGiven' | 'createdAt'>
  ): RestaurantOfferRecord {
    const list = memPortal.offers.get(restaurantId) || [];
    const row: RestaurantOfferRecord = {
      id: `off-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      restaurantId,
      ...input,
      code: input.code.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
      usedCount: 0,
      revenueGenerated: 0,
      discountGiven: 0,
      createdAt: new Date().toISOString(),
    };
    list.unshift(row);
    memPortal.offers.set(restaurantId, list);
    return row;
  },

  updateOffer(
    restaurantId: string,
    offerId: string,
    patch: Partial<RestaurantOfferRecord>
  ): RestaurantOfferRecord | null {
    const list = memPortal.offers.get(restaurantId) || [];
    const row = list.find((o) => o.id === offerId);
    if (!row) return null;
    Object.assign(row, patch);
    memPortal.offers.set(restaurantId, list);
    return { ...row };
  },

  deleteOffer(restaurantId: string, offerId: string): boolean {
    const list = memPortal.offers.get(restaurantId) || [];
    const idx = list.findIndex((o) => o.id === offerId);
    if (idx < 0) return false;
    list.splice(idx, 1);
    memPortal.offers.set(restaurantId, list);
    return true;
  },

  // ---------------- MARKETING & VISIBILITY ----------------
  listCampaigns(restaurantId: string): MarketingCampaignRecord[] {
    return [...(memPortal.campaigns.get(restaurantId) || [])];
  },

  createCampaign(
    restaurantId: string,
    input: Pick<MarketingCampaignRecord, 'type' | 'title' | 'budget' | 'startDate' | 'endDate' | 'bannerText'>
  ): MarketingCampaignRecord {
    const list = memPortal.campaigns.get(restaurantId) || [];
    const row: MarketingCampaignRecord = {
      id: `cmp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      restaurantId,
      ...input,
      status: 'REQUESTED',
      impressions: 0,
      clicks: 0,
      orders: 0,
      createdAt: new Date().toISOString(),
    };
    list.unshift(row);
    memPortal.campaigns.set(restaurantId, list);
    return row;
  },

  updateCampaignStatus(
    restaurantId: string,
    campaignId: string,
    status: MarketingCampaignRecord['status']
  ): MarketingCampaignRecord | null {
    const list = memPortal.campaigns.get(restaurantId) || [];
    const row = list.find((c) => c.id === campaignId);
    if (!row) return null;
    row.status = status;
    memPortal.campaigns.set(restaurantId, list);
    return { ...row };
  },

  trackFunnelEvent(restaurantId: string, event: keyof FunnelMetrics) {
    const current = memPortal.funnel.get(restaurantId) || {
      impressions: 0,
      pageViews: 0,
      menuItemViews: 0,
      addToCartCount: 0,
      ordersCount: 0,
    };
    current[event] += 1;
    memPortal.funnel.set(restaurantId, current);
  },

  getFunnelMetrics(restaurantId: string, ordersCount: number): FunnelMetrics {
    const current = memPortal.funnel.get(restaurantId) || {
      impressions: 0,
      pageViews: 0,
      menuItemViews: 0,
      addToCartCount: 0,
      ordersCount: 0,
    };
    return {
      ...current,
      ordersCount: Math.max(current.ordersCount, ordersCount),
    };
  },

  // ---------------- REVIEW REPLIES & REPORTS ----------------
  getReviewMeta(reviewId: string): ReviewMetaRecord | undefined {
    return memPortal.reviewMeta.get(reviewId);
  },

  replyToReview(reviewId: string, reply: string, by: string): ReviewMetaRecord {
    const current = memPortal.reviewMeta.get(reviewId) || { reviewId };
    const next: ReviewMetaRecord = {
      ...current,
      ownerReply: reply.trim(),
      repliedAt: new Date().toISOString(),
      repliedBy: by,
    };
    memPortal.reviewMeta.set(reviewId, next);
    return next;
  },

  reportReview(reviewId: string, reason: string): ReviewMetaRecord {
    const current = memPortal.reviewMeta.get(reviewId) || { reviewId };
    const next: ReviewMetaRecord = {
      ...current,
      reported: true,
      reportReason: reason.trim(),
      reportedAt: new Date().toISOString(),
    };
    memPortal.reviewMeta.set(reviewId, next);
    return next;
  },

  // ---------------- RICH ANALYTICS SERIES ----------------
  computeAdvancedAnalytics(
    restaurantId: string,
    orders: StoredOrder[],
    menuItems: { id: string; name: string }[],
    avgPrepFallback = 25
  ) {
    const mine = orders.filter((o) => o.restaurantId === restaurantId);
    const valid = mine.filter((o) => !['CANCELLED', 'REJECTED'].includes(o.status));

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const yesterdayStart = new Date(todayStart.getTime() - 86_400_000);

    const todayOrdersList = valid.filter((o) => new Date(o.createdAt).getTime() >= todayStart.getTime());
    const yesterdayOrdersList = valid.filter((o) => {
      const t = new Date(o.createdAt).getTime();
      return t >= yesterdayStart.getTime() && t < todayStart.getTime();
    });

    const todayRevenue = Math.round(todayOrdersList.reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0));
    const yesterdayRevenue = Math.round(yesterdayOrdersList.reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0));
    const totalSales = Math.round(valid.reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0));
    const averageOrderValue = valid.length > 0 ? Math.round(totalSales / valid.length) : 0;

    // Average preparation time from statusHistory ACCEPTED/PLACED -> READY
    const prepSamples: number[] = [];
    for (const o of mine) {
      const hist = o.statusHistory || [];
      const start = hist.find((h) => h.status === 'ACCEPTED' || h.status === 'PREPARING');
      const ready = hist.find((h) => h.status === 'READY');
      if (start && ready) {
        const mins = (new Date(ready.at).getTime() - new Date(start.at).getTime()) / 60_000;
        if (mins > 0 && mins < 180) prepSamples.push(mins);
      }
    }
    const avgPrepTimeMins =
      prepSamples.length > 0
        ? Math.round(prepSamples.reduce((a, b) => a + b, 0) / prepSamples.length)
        : avgPrepFallback;

    // Status counts
    const readyForPickupOrders = mine.filter((o) => o.status === 'READY').length;
    const activePrepOrders = mine.filter((o) => o.status === 'PREPARING').length;
    const pendingSettlementAmount = Math.round(
      valid
        .filter((o) => o.paymentStatus === 'PAID' && o.status !== 'DELIVERED')
        .reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0)
    );

    // Item performance (bestsellers + low performers)
    const itemStats: Record<string, { name: string; qty: number; revenue: number }> = {};
    for (const m of menuItems) {
      itemStats[m.name] = { name: m.name, qty: 0, revenue: 0 };
    }
    for (const o of valid) {
      for (const i of o.items) {
        if (!itemStats[i.name]) itemStats[i.name] = { name: i.name, qty: 0, revenue: 0 };
        itemStats[i.name].qty += Number(i.quantity || 0);
        itemStats[i.name].revenue += Number(i.lineTotal || 0);
      }
    }
    const allItemStats = Object.values(itemStats);
    const bestsellers = [...allItemStats].sort((a, b) => b.qty - a.qty).slice(0, 6);
    const lowPerformers = [...allItemStats].sort((a, b) => a.qty - b.qty).slice(0, 6);

    // Sales series: daily (last 7 days), weekly (last 4 weeks), monthly (last 6 months)
    const dailySeries: { label: string; revenue: number; orders: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const start = new Date(todayStart.getTime() - i * 86_400_000);
      const end = new Date(start.getTime() + 86_400_000);
      const dayOrders = valid.filter((o) => {
        const t = new Date(o.createdAt).getTime();
        return t >= start.getTime() && t < end.getTime();
      });
      dailySeries.push({
        label: start.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
        revenue: Math.round(dayOrders.reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0)),
        orders: dayOrders.length,
      });
    }

    const weeklySeries: { label: string; revenue: number; orders: number }[] = [];
    for (let i = 3; i >= 0; i--) {
      const end = new Date(todayStart.getTime() + 86_400_000 - i * 7 * 86_400_000);
      const start = new Date(end.getTime() - 7 * 86_400_000);
      const wkOrders = valid.filter((o) => {
        const t = new Date(o.createdAt).getTime();
        return t >= start.getTime() && t < end.getTime();
      });
      weeklySeries.push({
        label: `W-${i === 0 ? 'Now' : i}`,
        revenue: Math.round(wkOrders.reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0)),
        orders: wkOrders.length,
      });
    }

    const monthlySeries: { label: string; revenue: number; orders: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const nextD = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const moOrders = valid.filter((o) => {
        const t = new Date(o.createdAt).getTime();
        return t >= d.getTime() && t < nextD.getTime();
      });
      monthlySeries.push({
        label: d.toLocaleDateString('en-IN', { month: 'short' }),
        revenue: Math.round(moOrders.reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0)),
        orders: moOrders.length,
      });
    }

    const pctChange = (curr: number, prev: number) => {
      if (prev <= 0) return curr > 0 ? 100 : 0;
      return Math.round(((curr - prev) / prev) * 100);
    };

    const currentWeekRev = weeklySeries[3]?.revenue || 0;
    const prevWeekRev = weeklySeries[2]?.revenue || 0;
    const currentMonthRev = monthlySeries[5]?.revenue || 0;
    const prevMonthRev = monthlySeries[4]?.revenue || 0;

    return {
      todayRevenue,
      yesterdayRevenue,
      todayOrdersChangePct: pctChange(todayOrdersList.length, yesterdayOrdersList.length),
      todayRevenueChangePct: pctChange(todayRevenue, yesterdayRevenue),
      weekRevenueChangePct: pctChange(currentWeekRev, prevWeekRev),
      monthRevenueChangePct: pctChange(currentMonthRev, prevMonthRev),
      totalSales,
      averageOrderValue,
      avgPrepTimeMins,
      readyForPickupOrders,
      activePrepOrders,
      pendingSettlementAmount,
      bestsellers,
      lowPerformers,
      dailySeries,
      weeklySeries,
      monthlySeries,
    };
  },
};
