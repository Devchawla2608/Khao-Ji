import crypto from 'crypto';
import { getMongoStatus } from './connect.ts';
import { Models } from '../models/index.ts';
import { DEMO_MENU_ITEMS, DEMO_RESTAURANTS } from './seedData.ts';
import { mem, type StoredOrder } from './store.ts';

const useMongo = () => getMongoStatus().connected;

export type AdminSubRole =
  | 'SUPER_ADMIN'
  | 'OPERATIONS_ADMIN'
  | 'FINANCE_ADMIN'
  | 'RESTAURANT_MANAGER'
  | 'DELIVERY_OPS_MANAGER'
  | 'SUPPORT_AGENT'
  | 'MARKETING_MANAGER'
  | 'READ_ONLY_ANALYST';

export const ADMIN_SUB_ROLES: AdminSubRole[] = [
  'SUPER_ADMIN',
  'OPERATIONS_ADMIN',
  'FINANCE_ADMIN',
  'RESTAURANT_MANAGER',
  'DELIVERY_OPS_MANAGER',
  'SUPPORT_AGENT',
  'MARKETING_MANAGER',
  'READ_ONLY_ANALYST',
];

export type AdminPermission =
  | 'VIEW_OVERVIEW'
  | 'MANAGE_USERS'
  | 'MANAGE_RESTAURANTS'
  | 'MANAGE_DELIVERY'
  | 'MANAGE_ORDERS'
  | 'MANAGE_FINANCE'
  | 'MANAGE_MARKETING'
  | 'MANAGE_ZONES'
  | 'MANAGE_CMS'
  | 'MANAGE_SUPPORT'
  | 'MANAGE_RBAC';

export const ADMIN_PERMISSIONS: Record<AdminSubRole, AdminPermission[]> = {
  SUPER_ADMIN: [
    'VIEW_OVERVIEW',
    'MANAGE_USERS',
    'MANAGE_RESTAURANTS',
    'MANAGE_DELIVERY',
    'MANAGE_ORDERS',
    'MANAGE_FINANCE',
    'MANAGE_MARKETING',
    'MANAGE_ZONES',
    'MANAGE_CMS',
    'MANAGE_SUPPORT',
    'MANAGE_RBAC',
  ],
  OPERATIONS_ADMIN: ['VIEW_OVERVIEW', 'MANAGE_RESTAURANTS', 'MANAGE_DELIVERY', 'MANAGE_ORDERS', 'MANAGE_ZONES', 'MANAGE_SUPPORT'],
  FINANCE_ADMIN: ['VIEW_OVERVIEW', 'MANAGE_FINANCE', 'MANAGE_ORDERS'],
  RESTAURANT_MANAGER: ['VIEW_OVERVIEW', 'MANAGE_RESTAURANTS', 'MANAGE_ORDERS'],
  DELIVERY_OPS_MANAGER: ['VIEW_OVERVIEW', 'MANAGE_DELIVERY', 'MANAGE_ORDERS', 'MANAGE_ZONES'],
  SUPPORT_AGENT: ['VIEW_OVERVIEW', 'MANAGE_SUPPORT', 'MANAGE_ORDERS'],
  MARKETING_MANAGER: ['VIEW_OVERVIEW', 'MANAGE_MARKETING', 'MANAGE_CMS'],
  READ_ONLY_ANALYST: ['VIEW_OVERVIEW'],
};

export function hasAdminPermission(subRole: string | undefined, perm: AdminPermission): boolean {
  const effective: AdminSubRole =
    subRole && (ADMIN_SUB_ROLES as string[]).includes(subRole) ? (subRole as AdminSubRole) : 'SUPER_ADMIN';
  return ADMIN_PERMISSIONS[effective].includes(perm);
}

export interface DeliveryZoneRow {
  id: string;
  city: string;
  pincode: string;
  areaName: string;
  baseDeliveryFee: number;
  perKmFee: number;
  surgeFee: number;
  maxDistanceKm: number;
  etaMins: number;
  isActive: boolean;
  createdAt: string;
}

export interface PlatformContentRow {
  key: string;
  title: string;
  body: string;
  updatedBy: string;
  updatedAt: string;
}

export interface RestaurantMeta {
  approvalStatus:
    | 'DRAFT'
    | 'SUBMITTED'
    | 'UNDER_REVIEW'
    | 'DOCUMENTS_REQUIRED'
    | 'REJECTED'
    | 'APPROVED'
    | 'SUSPENDED'
    | 'DEACTIVATED';
  approvalRemarks: string;
  rejectionReason: string;
  approvalHistory: { status: string; remark: string; by: string; at: string }[];
  fssaiLicense: string;
  gstNumber: string;
  panNumber: string;
  bankAccountMasked: string;
  holidayDates: string[];
  temporaryClosureNote: string;
  ownerUserId?: string;
}

export interface DeliveryPartnerExtended {
  userId: string;
  dob: string;
  residentialAddress: string;
  city: string;
  pincode: string;
  drivingLicenseNumber: string;
  panNumber: string;
  bankAccountMasked: string;
  ifscCode: string;
  emergencyContact: string;
  approvalRemarks: string;
  approvalHistory: { status: string; remark: string; by: string; at: string }[];
  incentivesBalance: number;
  penaltiesBalance: number;
}

const DEFAULT_CONTENT: PlatformContentRow[] = [
  {
    key: 'terms',
    title: 'Terms & Conditions',
    body: 'By using Khao Ji, customers, restaurant partners, and delivery partners agree to provide accurate account information, follow applicable food safety and traffic laws, and settle verified order charges through approved payment methods.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
  {
    key: 'privacy',
    title: 'Privacy Policy',
    body: 'Khao Ji collects only the information necessary to fulfill orders, verify accounts, and provide customer support. Users may export their personal data or request account deletion from their Profile page at any time.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
  {
    key: 'refund_policy',
    title: 'Refund Policy',
    body: 'Eligible refunds for cancelled paid orders or quality issues are initiated automatically back to the original payment source within 5–7 business days after verification.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
  {
    key: 'cancellation_policy',
    title: 'Cancellation Policy',
    body: 'Orders may be cancelled before the kitchen accepts and starts preparation. Once food preparation begins or a partner picks up the order, cancellation eligibility is reviewed by support.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
  {
    key: 'faq',
    title: 'Frequently Asked Questions',
    body: 'Q: How do I verify my payment? A: Submit your 12-digit UPI UTR after paying and wait for bank confirmation.\nQ: How does Delivery OTP work? A: Share the 4-digit handover OTP shown on your active order screen with the delivery partner upon arrival.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
  {
    key: 'contact',
    title: 'Contact & Support Information',
    body: 'Support Hours: 8:00 AM – 11:00 PM IST. Raise a ticket directly from Profile → Support Tickets for fastest resolution.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
];

const memOps = {
  zones: [
    {
      id: 'zone-default-1',
      city: 'Your Hometown',
      pincode: '335701',
      areaName: 'Main Market & Central Area',
      baseDeliveryFee: 29,
      perKmFee: 8,
      surgeFee: 0,
      maxDistanceKm: 8,
      etaMins: 30,
      isActive: true,
      createdAt: new Date().toISOString(),
    },
  ] as DeliveryZoneRow[],
  content: new Map<string, PlatformContentRow>(DEFAULT_CONTENT.map((c) => [c.key, { ...c }])),
  restaurantMeta: {} as Record<string, RestaurantMeta>,
  deliveryExt: {} as Record<string, DeliveryPartnerExtended>,
  rejectedOrdersByPartner: {} as Record<string, string[]>,
  ticketMeta: {} as Record<string, { priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'; assignedTo: string; escalated: boolean }>,
  userSubRole: {} as Record<string, AdminSubRole>,
};

function defaultRestMeta(): RestaurantMeta {
  return {
    approvalStatus: 'APPROVED',
    approvalRemarks: '',
    rejectionReason: '',
    approvalHistory: [],
    fssaiLicense: '',
    gstNumber: '',
    panNumber: '',
    bankAccountMasked: '',
    holidayDates: [],
    temporaryClosureNote: '',
  };
}

function defaultDeliveryExt(userId: string): DeliveryPartnerExtended {
  return {
    userId,
    dob: '',
    residentialAddress: '',
    city: '',
    pincode: '',
    drivingLicenseNumber: '',
    panNumber: '',
    bankAccountMasked: '',
    ifscCode: '',
    emergencyContact: '',
    approvalRemarks: '',
    approvalHistory: [],
    incentivesBalance: 0,
    penaltiesBalance: 0,
  };
}

export const OpsStore = {
  // ---------------- DELIVERY ZONES ----------------
  async listZones(): Promise<DeliveryZoneRow[]> {
    if (useMongo()) {
      const docs: any[] = await Models.DeliveryZone.find({}).sort({ city: 1, pincode: 1 }).lean();
      return docs.map((d) => ({
        id: String(d._id),
        city: d.city,
        pincode: d.pincode,
        areaName: d.areaName,
        baseDeliveryFee: Number(d.baseDeliveryFee || 0),
        perKmFee: Number(d.perKmFee || 0),
        surgeFee: Number(d.surgeFee || 0),
        maxDistanceKm: Number(d.maxDistanceKm || 8),
        etaMins: Number(d.etaMins || 35),
        isActive: Boolean(d.isActive),
        createdAt: new Date(d.createdAt || Date.now()).toISOString(),
      }));
    }
    return [...memOps.zones];
  },

  async createZone(input: Omit<DeliveryZoneRow, 'id' | 'createdAt'>): Promise<DeliveryZoneRow> {
    if (useMongo()) {
      const doc: any = await Models.DeliveryZone.create(input);
      return {
        id: String(doc._id),
        city: doc.city,
        pincode: doc.pincode,
        areaName: doc.areaName,
        baseDeliveryFee: Number(doc.baseDeliveryFee || 0),
        perKmFee: Number(doc.perKmFee || 0),
        surgeFee: Number(doc.surgeFee || 0),
        maxDistanceKm: Number(doc.maxDistanceKm || 8),
        etaMins: Number(doc.etaMins || 35),
        isActive: Boolean(doc.isActive),
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const existing = memOps.zones.find((z) => z.pincode === input.pincode);
    if (existing) throw new Error(`Zone with PIN code ${input.pincode} already exists.`);
    const row: DeliveryZoneRow = {
      id: `zone-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      ...input,
      createdAt: new Date().toISOString(),
    };
    memOps.zones.unshift(row);
    return row;
  },

  async updateZone(id: string, patch: Partial<Omit<DeliveryZoneRow, 'id' | 'createdAt'>>): Promise<DeliveryZoneRow | null> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc: any = await Models.DeliveryZone.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        city: doc.city,
        pincode: doc.pincode,
        areaName: doc.areaName,
        baseDeliveryFee: Number(doc.baseDeliveryFee || 0),
        perKmFee: Number(doc.perKmFee || 0),
        surgeFee: Number(doc.surgeFee || 0),
        maxDistanceKm: Number(doc.maxDistanceKm || 8),
        etaMins: Number(doc.etaMins || 35),
        isActive: Boolean(doc.isActive),
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const z = memOps.zones.find((x) => x.id === id);
    if (!z) return null;
    Object.assign(z, patch);
    return { ...z };
  },

  async deleteZone(id: string): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const res = await Models.DeliveryZone.findByIdAndDelete(id);
      return Boolean(res);
    }
    const idx = memOps.zones.findIndex((z) => z.id === id);
    if (idx < 0) return false;
    memOps.zones.splice(idx, 1);
    return true;
  },

  // ---------------- CMS CONTENT ----------------
  async listContent(): Promise<PlatformContentRow[]> {
    if (useMongo()) {
      const docs: any[] = await Models.PlatformContent.find({}).sort({ key: 1 }).lean();
      const map = new Map<string, PlatformContentRow>(DEFAULT_CONTENT.map((c) => [c.key, { ...c }]));
      for (const d of docs) {
        map.set(d.key, {
          key: d.key,
          title: d.title,
          body: d.body || '',
          updatedBy: d.updatedBy || 'admin',
          updatedAt: new Date(d.updatedAt || Date.now()).toISOString(),
        });
      }
      return Array.from(map.values());
    }
    return Array.from(memOps.content.values());
  },

  async upsertContent(key: string, title: string, body: string, updatedBy: string): Promise<PlatformContentRow> {
    const cleanKey = key.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    if (useMongo()) {
      const doc: any = await Models.PlatformContent.findOneAndUpdate(
        { key: cleanKey },
        { $set: { title: title.trim(), body, updatedBy } },
        { new: true, upsert: true }
      ).lean();
      return {
        key: doc.key,
        title: doc.title,
        body: doc.body || '',
        updatedBy: doc.updatedBy || updatedBy,
        updatedAt: new Date(doc.updatedAt || Date.now()).toISOString(),
      };
    }
    const row: PlatformContentRow = {
      key: cleanKey,
      title: title.trim(),
      body,
      updatedBy,
      updatedAt: new Date().toISOString(),
    };
    memOps.content.set(cleanKey, row);
    return row;
  },

  // ---------------- ADMIN SUB-ROLE (RBAC) ----------------
  async setUserSubRole(userId: string, adminSubRole: AdminSubRole): Promise<void> {
    memOps.userSubRole[userId] = adminSubRole;
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      await Models.User.findByIdAndUpdate(userId, { $set: { adminSubRole } });
    }
  },

  async getUserSubRole(userId: string): Promise<AdminSubRole> {
    if (memOps.userSubRole[userId]) return memOps.userSubRole[userId];
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const u: any = await Models.User.findById(userId).select('adminSubRole').lean();
      if (u?.adminSubRole && (ADMIN_SUB_ROLES as string[]).includes(u.adminSubRole)) {
        return u.adminSubRole as AdminSubRole;
      }
    }
    return 'SUPER_ADMIN';
  },

  // ---------------- TICKET PRIORITY / ASSIGNMENT / ESCALATION ----------------
  getTicketMeta(ticketId: string) {
    return memOps.ticketMeta[ticketId] || { priority: 'MEDIUM' as const, assignedTo: '', escalated: false };
  },

  async setTicketMeta(
    ticketId: string,
    patch: { priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'; assignedTo?: string; escalated?: boolean }
  ) {
    const current = this.getTicketMeta(ticketId);
    const next = { ...current, ...patch };
    memOps.ticketMeta[ticketId] = next;
    if (useMongo() && /^[a-f0-9]{24}$/i.test(ticketId)) {
      await Models.SupportTicket.findByIdAndUpdate(ticketId, { $set: patch });
    }
    return next;
  },

  // ---------------- RESTAURANT META, APPROVAL HISTORY, SETTINGS ----------------
  async getRestaurantMeta(restaurantId: string): Promise<RestaurantMeta> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(restaurantId)) {
      const doc: any = await Models.Restaurant.findById(restaurantId)
        .select(
          'approvalStatus approvalRemarks rejectionReason approvalHistory fssaiLicense gstNumber panNumber bankAccountMasked holidayDates temporaryClosureNote ownerUserId isApproved isBanned'
        )
        .lean();
      if (doc) {
        return {
          approvalStatus:
            doc.approvalStatus || (doc.isBanned ? 'SUSPENDED' : doc.isApproved ? 'APPROVED' : 'SUBMITTED'),
          approvalRemarks: doc.approvalRemarks || '',
          rejectionReason: doc.rejectionReason || '',
          approvalHistory: Array.isArray(doc.approvalHistory)
            ? doc.approvalHistory.map((h: any) => ({
                status: String(h.status || ''),
                remark: String(h.remark || ''),
                by: String(h.by || 'admin'),
                at: h.at ? new Date(h.at).toISOString() : new Date().toISOString(),
              }))
            : [],
          fssaiLicense: doc.fssaiLicense || '',
          gstNumber: doc.gstNumber || '',
          panNumber: doc.panNumber || '',
          bankAccountMasked: doc.bankAccountMasked || '',
          holidayDates: Array.isArray(doc.holidayDates) ? doc.holidayDates : [],
          temporaryClosureNote: doc.temporaryClosureNote || '',
          ownerUserId: doc.ownerUserId ? String(doc.ownerUserId) : undefined,
        };
      }
    }
    return memOps.restaurantMeta[restaurantId] || defaultRestMeta();
  },

  async recordRestaurantApproval(
    restaurantId: string,
    status: RestaurantMeta['approvalStatus'],
    remark: string,
    actorName: string
  ): Promise<RestaurantMeta> {
    const entry = { status, remark: remark.trim(), by: actorName, at: new Date().toISOString() };
    const isApproved = status === 'APPROVED';
    const isBanned = status === 'SUSPENDED' || status === 'DEACTIVATED';
    if (useMongo() && /^[a-f0-9]{24}$/i.test(restaurantId)) {
      await Models.Restaurant.findByIdAndUpdate(restaurantId, {
        $set: {
          approvalStatus: status,
          approvalRemarks: remark.trim(),
          rejectionReason: status === 'REJECTED' ? remark.trim() : '',
          isApproved,
          isBanned,
          ...(isBanned || status === 'REJECTED' ? { isOpen: false } : {}),
        },
        $push: { approvalHistory: entry },
      });
    } else {
      const r = DEMO_RESTAURANTS.find((x) => x.id === restaurantId);
      if (r) {
        r.isApproved = isApproved;
        r.isBanned = isBanned;
        if (isBanned || status === 'REJECTED') r.isOpen = false;
      }
      const meta = memOps.restaurantMeta[restaurantId] || defaultRestMeta();
      meta.approvalStatus = status;
      meta.approvalRemarks = remark.trim();
      meta.rejectionReason = status === 'REJECTED' ? remark.trim() : '';
      meta.approvalHistory = [entry, ...meta.approvalHistory].slice(0, 30);
      memOps.restaurantMeta[restaurantId] = meta;
    }
    return this.getRestaurantMeta(restaurantId);
  },

  async updateRestaurantSettings(
    restaurantId: string,
    patch: {
      avgPrepTimeMins?: number;
      minOrderAmount?: number;
      deliveryRadiusKm?: number;
      packagingFee?: number;
      contactPhone?: string;
      description?: string;
      offerBanner?: string;
      holidayDates?: string[];
      temporaryClosureNote?: string;
    }
  ): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(restaurantId)) {
      const doc = await Models.Restaurant.findByIdAndUpdate(restaurantId, { $set: patch }, { new: true });
      return Boolean(doc);
    }
    const r = DEMO_RESTAURANTS.find((x) => x.id === restaurantId);
    if (!r) return false;
    if (typeof patch.avgPrepTimeMins === 'number') r.avgPrepTimeMins = patch.avgPrepTimeMins;
    if (typeof patch.minOrderAmount === 'number') r.minOrderAmount = patch.minOrderAmount;
    if (typeof patch.deliveryRadiusKm === 'number') r.deliveryRadiusKm = patch.deliveryRadiusKm;
    if (typeof patch.packagingFee === 'number') r.packagingFee = patch.packagingFee;
    if (typeof patch.contactPhone === 'string') r.contactPhone = patch.contactPhone;
    if (typeof patch.description === 'string') r.description = patch.description;
    if (typeof patch.offerBanner === 'string') r.offerBanner = patch.offerBanner;
    const meta = memOps.restaurantMeta[restaurantId] || defaultRestMeta();
    if (Array.isArray(patch.holidayDates)) meta.holidayDates = patch.holidayDates;
    if (typeof patch.temporaryClosureNote === 'string') meta.temporaryClosureNote = patch.temporaryClosureNote;
    memOps.restaurantMeta[restaurantId] = meta;
    return true;
  },

  async getRestaurantAnalytics(
    restaurantId: string,
    orders: StoredOrder[],
    commissionPercent: number,
    reviews: { restaurantRating: number; comment: string; createdAt: string }[]
  ) {
    const mine = orders.filter((o) => o.restaurantId === restaurantId);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayOrders = mine.filter((o) => new Date(o.createdAt).getTime() >= todayStart.getTime());
    const validOrders = mine.filter((o) => !['CANCELLED', 'REJECTED'].includes(o.status));
    const delivered = mine.filter((o) => o.status === 'DELIVERED');
    const cancelled = mine.filter((o) => o.status === 'CANCELLED');
    const rejected = mine.filter((o) => o.status === 'REJECTED');

    const grossRevenue = validOrders.reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0);
    const commissionDeduction = Math.round((grossRevenue * commissionPercent) / 100);
    const refundDeductions = mine
      .filter((o) => ['REFUND_INITIATED', 'REFUNDED'].includes(o.paymentStatus))
      .reduce((s, o) => s + Number(o.pricing?.subtotal || 0), 0);
    const netEarnings = Math.max(0, Math.round(grossRevenue - commissionDeduction - refundDeductions));

    const dishCount: Record<string, { name: string; qty: number; revenue: number }> = {};
    for (const o of validOrders) {
      for (const i of o.items) {
        if (!dishCount[i.name]) dishCount[i.name] = { name: i.name, qty: 0, revenue: 0 };
        dishCount[i.name].qty += Number(i.quantity || 0);
        dishCount[i.name].revenue += Number(i.lineTotal || 0);
      }
    }
    const bestsellers = Object.values(dishCount)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 6);

    const avgRating =
      reviews.length > 0
        ? Math.round((reviews.reduce((s, r) => s + Number(r.restaurantRating || 0), 0) / reviews.length) * 10) / 10
        : 0;

    return {
      totalOrders: mine.length,
      todayOrders: todayOrders.length,
      pendingOrders: mine.filter((o) => o.status === 'PLACED').length,
      acceptedOrders: mine.filter((o) => o.status === 'ACCEPTED').length,
      preparingOrders: mine.filter((o) => ['PREPARING', 'READY'].includes(o.status)).length,
      completedOrders: delivered.length,
      cancelledOrders: cancelled.length,
      rejectedOrders: rejected.length,
      grossRevenue: Math.round(grossRevenue),
      commissionPercent,
      commissionDeduction,
      refundDeductions: Math.round(refundDeductions),
      netEarnings,
      averageRating: avgRating,
      reviewCount: reviews.length,
      bestsellers,
      recentReviews: reviews.slice(0, 6),
    };
  },

  // ---------------- MENU ITEM EDIT & DELETE ----------------
  async updateMenuItem(
    itemId: string,
    patch: {
      name?: string;
      categoryName?: string;
      description?: string;
      price?: number;
      isVeg?: boolean;
      isBestseller?: boolean;
      isAvailable?: boolean;
      spiceLevel?: 'Mild' | 'Medium' | 'Spicy' | 'None';
      prepTimeMins?: number;
      imageUrl?: string;
    }
  ): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(itemId)) {
      const update: Record<string, unknown> = { ...patch };
      delete update.categoryName;
      if (patch.categoryName) {
        const existingItem: any = await Models.FoodItem.findById(itemId).select('restaurantId').lean();
        if (!existingItem) return false;
        let cat: any = await Models.FoodCategory.findOne({
          restaurantId: existingItem.restaurantId,
          name: patch.categoryName,
        });
        if (!cat) {
          cat = await Models.FoodCategory.create({
            restaurantId: existingItem.restaurantId,
            name: patch.categoryName,
            sortOrder: 99,
            isActive: true,
          });
        }
        update.categoryId = cat._id;
      }
      const doc = await Models.FoodItem.findByIdAndUpdate(itemId, { $set: update }, { new: true });
      return Boolean(doc);
    }
    const item = DEMO_MENU_ITEMS.find((i) => i.id === itemId);
    if (!item) return false;
    Object.assign(item, patch);
    return true;
  },

  async deleteMenuItem(itemId: string): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(itemId)) {
      const res = await Models.FoodItem.findByIdAndDelete(itemId);
      return Boolean(res);
    }
    const idx = DEMO_MENU_ITEMS.findIndex((i) => i.id === itemId);
    if (idx < 0) return false;
    DEMO_MENU_ITEMS.splice(idx, 1);
    return true;
  },

  // ---------------- DELIVERY PARTNER EXTENDED PROFILE & ADJUSTMENTS ----------------
  async getDeliveryExt(userId: string): Promise<DeliveryPartnerExtended> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.DeliveryPartner.findOne({ userId }).lean();
      if (doc) {
        return {
          userId,
          dob: doc.dob || '',
          residentialAddress: doc.residentialAddress || '',
          city: doc.city || '',
          pincode: doc.pincode || '',
          drivingLicenseNumber: doc.drivingLicenseNumber || '',
          panNumber: doc.panNumber || '',
          bankAccountMasked: doc.bankAccountMasked || '',
          ifscCode: doc.ifscCode || '',
          emergencyContact: doc.emergencyContact || '',
          approvalRemarks: doc.approvalRemarks || '',
          approvalHistory: Array.isArray(doc.approvalHistory)
            ? doc.approvalHistory.map((h: any) => ({
                status: String(h.status || ''),
                remark: String(h.remark || ''),
                by: String(h.by || 'admin'),
                at: h.at ? new Date(h.at).toISOString() : new Date().toISOString(),
              }))
            : [],
          incentivesBalance: Number(doc.incentivesBalance || 0),
          penaltiesBalance: Number(doc.penaltiesBalance || 0),
        };
      }
    }
    return memOps.deliveryExt[userId] || defaultDeliveryExt(userId);
  },

  async updateDeliveryExt(
    userId: string,
    patch: Partial<
      Omit<DeliveryPartnerExtended, 'userId' | 'approvalHistory' | 'incentivesBalance' | 'penaltiesBalance'>
    > & { vehicleType?: 'BIKE' | 'SCOOTER' | 'EV' | 'CYCLE'; vehicleNumber?: string; area?: string }
  ): Promise<DeliveryPartnerExtended> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      await Models.DeliveryPartner.findOneAndUpdate(
        { userId },
        { $set: patch, $setOnInsert: { vehicleType: 'BIKE', vehicleNumber: 'PENDING', verificationStatus: 'SUBMITTED' } },
        { upsert: true, new: true }
      );
    } else {
      const current = memOps.deliveryExt[userId] || defaultDeliveryExt(userId);
      const { vehicleType: _vt, vehicleNumber: _vn, area: _a, ...rest } = patch;
      memOps.deliveryExt[userId] = { ...current, ...rest };
    }
    return this.getDeliveryExt(userId);
  },

  async recordDeliveryApprovalHistory(userId: string, status: string, remark: string, by: string) {
    const entry = { status, remark: remark.trim(), by, at: new Date().toISOString() };
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      await Models.DeliveryPartner.findOneAndUpdate(
        { userId },
        { $set: { approvalRemarks: remark.trim() }, $push: { approvalHistory: entry } }
      );
      return;
    }
    const ext = memOps.deliveryExt[userId] || defaultDeliveryExt(userId);
    ext.approvalRemarks = remark.trim();
    ext.approvalHistory = [entry, ...ext.approvalHistory].slice(0, 30);
    memOps.deliveryExt[userId] = ext;
  },

  async adjustDeliveryBalance(userId: string, kind: 'INCENTIVE' | 'PENALTY', amount: number): Promise<DeliveryPartnerExtended> {
    const clean = Math.max(0, Math.round(amount));
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      await Models.DeliveryPartner.findOneAndUpdate(
        { userId },
        {
          $inc:
            kind === 'INCENTIVE'
              ? { incentivesBalance: clean, earningsBalance: clean }
              : { penaltiesBalance: clean, earningsBalance: -clean },
        }
      );
    } else {
      const ext = memOps.deliveryExt[userId] || defaultDeliveryExt(userId);
      if (kind === 'INCENTIVE') ext.incentivesBalance += clean;
      else ext.penaltiesBalance += clean;
      memOps.deliveryExt[userId] = ext;
    }
    return this.getDeliveryExt(userId);
  },

  recordPartnerRejection(userId: string, orderId: string) {
    if (!memOps.rejectedOrdersByPartner[userId]) memOps.rejectedOrdersByPartner[userId] = [];
    if (!memOps.rejectedOrdersByPartner[userId].includes(orderId)) {
      memOps.rejectedOrdersByPartner[userId].push(orderId);
    }
  },

  getPartnerRejectedOrderIds(userId: string): string[] {
    return memOps.rejectedOrdersByPartner[userId] || [];
  },

  // ---------------- SINGLE NOTIFICATION READ ----------------
  async markNotificationRead(userId: string, notifId: string): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(notifId) && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc = await Models.Notification.findOneAndUpdate(
        { _id: notifId, userId },
        { $set: { isRead: true } },
        { new: true }
      );
      return Boolean(doc);
    }
    const found = mem.notifications.find((n) => n.id === notifId && n.userId === userId);
    if (!found) return false;
    found.isRead = true;
    return true;
  },
};
