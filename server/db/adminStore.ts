import crypto from 'crypto';
import { APP_CONFIG } from '../config.ts';
import { getMongoStatus } from './connect.ts';
import { Models } from '../models/index.ts';
import { DEMO_COUPONS, DEMO_RESTAURANTS } from './seedData.ts';
import { mem, type StoredOrder } from './store.ts';
import type { FeeConfig, UserRole } from '../utils/auth.ts';

const useMongo = () => getMongoStatus().connected;
const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export interface PlatformSettings extends FeeConfig {
  updatedAt: string;
  updatedBy: string;
}

export interface DeliveryAgentRow {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  area: string;
  vehicleType: 'BIKE' | 'SCOOTER' | 'EV' | 'CYCLE';
  vehicleNumber: string;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
  banReason: string;
  isOnline: boolean;
  rating: number;
  completedDeliveries: number;
  earningsBalance: number;
  createdAt: string;
}

export interface AdminTicketRow {
  id: string;
  userId: string;
  orderId?: string;
  orderNumber?: string;
  reporterRole: 'USER' | 'RESTAURANT' | 'DELIVERY';
  reporterName: string;
  reporterContact: string;
  subject: string;
  description: string;
  category: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  adminNote: string;
  createdAt: string;
}

export interface AuditLogRow {
  id: string;
  actorId?: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface TransactionRow {
  id: string;
  type: 'ORDER_PAYMENT' | 'REFUND' | 'RESTAURANT_PAYOUT';
  reference: string;
  party: string;
  method: string;
  direction: 'IN' | 'OUT';
  amount: number;
  status: string;
  createdAt: string;
}

export interface FinancialLedgerRow {
  id: string;
  orderId?: string;
  orderNumber?: string;
  type:
    | 'CUSTOMER_PAYMENT_VERIFIED'
    | 'COD_COLLECTED'
    | 'PLATFORM_COMMISSION'
    | 'DELIVERY_EARNING'
    | 'DELIVERY_INCENTIVE'
    | 'DELIVERY_PENALTY'
    | 'REFUND_INITIATED'
    | 'REFUND_PROCESSED'
    | 'RESTAURANT_PAYOUT'
    | 'MANUAL_ADJUSTMENT';
  direction: 'CREDIT' | 'DEBIT';
  amountRupees: number;
  reference: string;
  note: string;
  actorId?: string;
  createdAt: string;
}

const DEFAULT_SETTINGS: PlatformSettings = {
  defaultCommissionPercent: 18,
  platformFeeFixed: APP_CONFIG.fees.platformFee,
  platformFeePercent: 0,
  gstPercent: Math.round(APP_CONFIG.fees.gstRate * 100 * 10) / 10,
  baseDeliveryFee: APP_CONFIG.fees.baseDeliveryFee,
  perKmDeliveryFee: APP_CONFIG.fees.perKmDeliveryFee,
  freeDeliveryThreshold: APP_CONFIG.fees.freeDeliveryThreshold,
  rainModeEnabled: false,
  rainFee: 20,
  otherChargesEnabled: false,
  otherChargesLabel: 'Handling / Surge fee',
  otherChargesAmount: 0,
  deliveryPartnerPayoutMin: 30,
  codEnabled: false,
  codMaxOrderAmount: 1500,
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

const memExtra = {
  resets: {} as Record<string, { email: string; hash: string; expiresAt: number }>,
  loyaltyTx: [] as any[],
  referrals: [] as any[],
  tickets: [] as AdminTicketRow[],
  refunds: [] as any[],
  payouts: [] as any[],
  deliveryPartners: [] as DeliveryAgentRow[],
  auditLogs: [] as AuditLogRow[],
  ledger: [] as FinancialLedgerRow[],
  settings: { ...DEFAULT_SETTINGS } as PlatformSettings,
};

function normalizeSettings(doc: any): PlatformSettings {
  return {
    defaultCommissionPercent: Number(doc.defaultCommissionPercent ?? DEFAULT_SETTINGS.defaultCommissionPercent),
    platformFeeFixed: Number(doc.platformFeeFixed ?? DEFAULT_SETTINGS.platformFeeFixed),
    platformFeePercent: Number(doc.platformFeePercent ?? DEFAULT_SETTINGS.platformFeePercent),
    gstPercent: Number(doc.gstPercent ?? DEFAULT_SETTINGS.gstPercent),
    baseDeliveryFee: Number(doc.baseDeliveryFee ?? DEFAULT_SETTINGS.baseDeliveryFee),
    perKmDeliveryFee: Number(doc.perKmDeliveryFee ?? DEFAULT_SETTINGS.perKmDeliveryFee),
    freeDeliveryThreshold: Number(doc.freeDeliveryThreshold ?? DEFAULT_SETTINGS.freeDeliveryThreshold),
    rainModeEnabled: Boolean(doc.rainModeEnabled),
    rainFee: Number(doc.rainFee ?? DEFAULT_SETTINGS.rainFee),
    otherChargesEnabled: Boolean(doc.otherChargesEnabled),
    otherChargesLabel: String(doc.otherChargesLabel || 'Handling / Surge fee'),
    otherChargesAmount: Number(doc.otherChargesAmount ?? 0),
    deliveryPartnerPayoutMin: Number(doc.deliveryPartnerPayoutMin ?? DEFAULT_SETTINGS.deliveryPartnerPayoutMin),
    codEnabled: Boolean(doc.codEnabled),
    codMaxOrderAmount: Number(doc.codMaxOrderAmount ?? DEFAULT_SETTINGS.codMaxOrderAmount),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
    updatedBy: String(doc.updatedBy || 'system'),
  };
}

function getRestaurantCommissionMap(restaurants: { id: string; commissionPercent?: number }[], defaultComm: number) {
  const map: Record<string, number> = {};
  for (const r of restaurants) {
    map[r.id] = typeof r.commissionPercent === 'number' ? r.commissionPercent : defaultComm;
  }
  return map;
}

export const AdminStore = {
  // ---------------- AUDIT LOGS ----------------
  async logAudit(input: {
    actorId?: string;
    actorRole?: string;
    action: string;
    resourceType: string;
    resourceId?: string;
    details?: Record<string, unknown>;
  }) {
    const entry: AuditLogRow = {
      id: `aud-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      actorId: input.actorId,
      actorRole: input.actorRole || 'SUPER_ADMIN',
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId || '',
      details: input.details || {},
      createdAt: new Date().toISOString(),
    };
    if (useMongo()) {
      await Models.AuditLog.create({
        actorId: input.actorId && /^[a-f0-9]{24}$/i.test(input.actorId) ? input.actorId : undefined,
        actorRole: entry.actorRole,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        details: entry.details,
      }).catch(() => {});
      return entry;
    }
    memExtra.auditLogs.unshift(entry);
    if (memExtra.auditLogs.length > 200) memExtra.auditLogs.length = 200;
    return entry;
  },

  async listAuditLogs(limit = 80): Promise<AuditLogRow[]> {
    if (useMongo()) {
      const docs: any[] = await Models.AuditLog.find({}).sort({ createdAt: -1 }).limit(limit).lean();
      return docs.map((d) => ({
        id: String(d._id),
        actorId: d.actorId ? String(d.actorId) : undefined,
        actorRole: d.actorRole || 'SUPER_ADMIN',
        action: d.action,
        resourceType: d.resourceType,
        resourceId: d.resourceId || '',
        details: d.details || {},
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    }
    return memExtra.auditLogs.slice(0, limit);
  },

  // ---------------- DYNAMIC PLATFORM FEES & COMMISSIONS ----------------
  async getSettings(): Promise<PlatformSettings> {
    if (useMongo()) {
      const doc: any = await Models.PlatformSettings.findOne({ key: 'default' }).lean();
      if (doc) return normalizeSettings(doc);
      return { ...DEFAULT_SETTINGS };
    }
    return { ...memExtra.settings };
  },

  async updateSettings(patch: Partial<FeeConfig>, updatedBy: string): Promise<PlatformSettings> {
    const cleanPatch = {
      defaultCommissionPercent: patch.defaultCommissionPercent,
      platformFeeFixed: patch.platformFeeFixed,
      platformFeePercent: patch.platformFeePercent,
      gstPercent: patch.gstPercent,
      baseDeliveryFee: patch.baseDeliveryFee,
      perKmDeliveryFee: patch.perKmDeliveryFee,
      freeDeliveryThreshold: patch.freeDeliveryThreshold,
      rainModeEnabled: patch.rainModeEnabled,
      rainFee: patch.rainFee,
      otherChargesEnabled: patch.otherChargesEnabled,
      otherChargesLabel: patch.otherChargesLabel,
      otherChargesAmount: patch.otherChargesAmount,
      deliveryPartnerPayoutMin: patch.deliveryPartnerPayoutMin,
      codEnabled: patch.codEnabled,
      codMaxOrderAmount: patch.codMaxOrderAmount,
    };
    const definedOnly: Record<string, unknown> = { updatedBy };
    for (const [k, v] of Object.entries(cleanPatch)) {
      if (typeof v !== 'undefined') definedOnly[k] = v;
    }

    if (useMongo()) {
      const doc: any = await Models.PlatformSettings.findOneAndUpdate(
        { key: 'default' },
        { $set: definedOnly, $setOnInsert: { key: 'default' } },
        { new: true, upsert: true }
      ).lean();
      return normalizeSettings(doc);
    }

    memExtra.settings = {
      ...memExtra.settings,
      ...definedOnly,
      updatedAt: new Date().toISOString(),
      updatedBy,
    } as PlatformSettings;
    return { ...memExtra.settings };
  },

  // ---------------- PASSWORD RESET ----------------
  async setResetToken(email: string, rawToken: string, ttlMs = 30 * 60_000): Promise<boolean> {
    const normalized = email.trim().toLowerCase();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlMs);
    if (useMongo()) {
      const updated = await Models.User.findOneAndUpdate(
        { email: normalized },
        { $set: { resetTokenHash: tokenHash, resetTokenExpiresAt: expiresAt } },
        { new: true }
      );
      return Boolean(updated);
    }
    memExtra.resets[normalized] = { email: normalized, hash: tokenHash, expiresAt: expiresAt.getTime() };
    return true;
  },

  async consumeResetToken(email: string, rawToken: string, newPasswordHash: string): Promise<boolean> {
    const normalized = email.trim().toLowerCase();
    const tokenHash = hashToken(rawToken.trim());
    if (useMongo()) {
      const user: any = await Models.User.findOne({ email: normalized })
        .select('+resetTokenHash +resetTokenExpiresAt')
        .lean();
      if (!user || !user.resetTokenHash || !user.resetTokenExpiresAt) return false;
      if (new Date(user.resetTokenExpiresAt).getTime() < Date.now()) return false;
      const a = Buffer.from(user.resetTokenHash, 'hex');
      const b = Buffer.from(tokenHash, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
      await Models.User.findByIdAndUpdate(user._id, {
        $set: { passwordHash: newPasswordHash },
        $unset: { resetTokenHash: 1, resetTokenExpiresAt: 1 },
      });
      return true;
    }
    const rec = memExtra.resets[normalized];
    if (!rec || rec.expiresAt < Date.now()) return false;
    const a = Buffer.from(rec.hash, 'hex');
    const b = Buffer.from(tokenHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    delete memExtra.resets[normalized];
    return true;
  },

  // ---------------- LOYALTY & REFERRALS ----------------
  async getLoyaltySummary(userId: string) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const [userDoc, txs, refs] = await Promise.all([
        Models.User.findById(userId).select('loyaltyPoints referralCode').lean() as any,
        Models.LoyaltyTransaction.find({ userId }).sort({ createdAt: -1 }).limit(30).lean() as any,
        Models.Referral.find({ referrerId: userId }).sort({ createdAt: -1 }).lean() as any,
      ]);
      return {
        points: Number(userDoc?.loyaltyPoints || 0),
        referralCode: String(userDoc?.referralCode || ''),
        transactions: (txs || []).map((t: any) => ({
          id: String(t._id),
          type: t.type,
          points: t.points,
          description: t.description,
          createdAt: new Date(t.createdAt).toISOString(),
        })),
        referrals: (refs || []).map((r: any) => ({
          id: String(r._id),
          codeUsed: r.codeUsed,
          rewardStatus: r.rewardStatus,
          rewardPoints: r.rewardPoints,
          createdAt: new Date(r.createdAt).toISOString(),
        })),
      };
    }
    return {
      points: 50,
      referralCode: '',
      transactions: memExtra.loyaltyTx.filter((t) => t.userId === userId),
      referrals: memExtra.referrals.filter((r) => r.referrerId === userId),
    };
  },

  async adjustLoyaltyPoints(
    userId: string,
    delta: number,
    type: 'EARN' | 'REDEEM' | 'REFERRAL' | 'ADJUSTMENT',
    description: string,
    orderId?: string
  ): Promise<number> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const user: any = await Models.User.findById(userId).select('loyaltyPoints');
      if (!user) return 0;
      const next = Math.max(0, Number(user.loyaltyPoints || 0) + delta);
      user.loyaltyPoints = next;
      await user.save();
      await Models.LoyaltyTransaction.create({
        userId,
        orderId: orderId && /^[a-f0-9]{24}$/i.test(orderId) ? orderId : undefined,
        type,
        points: delta,
        description,
      });
      return next;
    }
    const u = mem.users.find((x) => x.id === userId);
    if (u) {
      u.loyaltyPoints = Math.max(0, Number(u.loyaltyPoints || 0) + delta);
    }
    memExtra.loyaltyTx.unshift({
      id: `ltx-${Date.now()}`,
      userId,
      type,
      points: delta,
      description,
      createdAt: new Date().toISOString(),
    });
    return u ? u.loyaltyPoints : Math.max(0, delta);
  },

  async recordReferralSignup(refereeId: string, code: string) {
    const clean = code.trim().toUpperCase();
    if (!clean) return false;
    if (useMongo() && /^[a-f0-9]{24}$/i.test(refereeId)) {
      const referrer: any = await Models.User.findOne({ referralCode: clean }).select('_id').lean();
      if (!referrer || String(referrer._id) === refereeId) return false;
      const exists = await Models.Referral.exists({ refereeId });
      if (exists) return false;
      await Models.User.findByIdAndUpdate(refereeId, { $set: { referredBy: referrer._id } });
      await Models.Referral.create({
        referrerId: referrer._id,
        refereeId,
        codeUsed: clean,
        rewardStatus: 'PENDING',
        rewardPoints: 50,
      });
      return true;
    }
    return false;
  },

  async rewardOrderDelivered(order: { id: string; userId: string; orderNumber: string; pricing: { subtotal: number } }) {
    const earned = Math.max(2, Math.floor((order.pricing?.subtotal || 0) / 20));
    await this.adjustLoyaltyPoints(
      order.userId,
      earned,
      'EARN',
      `Earned from delivered order ${order.orderNumber}`,
      order.id
    );

    if (useMongo() && /^[a-f0-9]{24}$/i.test(order.userId)) {
      const ref: any = await Models.Referral.findOne({
        refereeId: order.userId,
        rewardStatus: 'PENDING',
      });
      if (ref) {
        ref.rewardStatus = 'CREDITED';
        await ref.save();
        const pts = Number(ref.rewardPoints || 50);
        await this.adjustLoyaltyPoints(
          String(ref.referrerId),
          pts,
          'REFERRAL',
          `Referral bonus from friend's first delivered order`,
          order.id
        );
        await this.adjustLoyaltyPoints(
          order.userId,
          pts,
          'REFERRAL',
          `Referral welcome bonus on first delivered order`,
          order.id
        );
      }
    }
  },

  // ---------------- ADMIN USERS & ROLES ----------------
  async listUsers() {
    if (useMongo()) {
      const docs: any[] = await Models.User.find({})
        .select('name email phone role isVerified isSuspended banReason loyaltyPoints referralCode createdAt')
        .sort({ createdAt: -1 })
        .limit(250)
        .lean();
      return docs.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email || '',
        phone: u.phone || '',
        role: u.role as UserRole,
        isVerified: Boolean(u.isVerified),
        isSuspended: Boolean(u.isSuspended),
        banReason: u.banReason || '',
        loyaltyPoints: Number(u.loyaltyPoints || 0),
        referralCode: u.referralCode || '',
        createdAt: new Date(u.createdAt).toISOString(),
      }));
    }
    return mem.users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email || '',
      phone: u.phone || '',
      role: u.role,
      isVerified: Boolean(u.isVerified),
      isSuspended: Boolean(u.isSuspended),
      banReason: u.banReason || '',
      loyaltyPoints: Number(u.loyaltyPoints || 0),
      referralCode: u.referralCode || '',
      createdAt: u.createdAt,
    }));
  },

  async setUserRole(userId: string, role: UserRole) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.User.findByIdAndUpdate(
        userId,
        { $set: { role } },
        { new: true }
      )
        .select('name email phone role isVerified isSuspended banReason loyaltyPoints referralCode createdAt')
        .lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email || '',
        phone: doc.phone || '',
        role: doc.role,
        isVerified: Boolean(doc.isVerified),
        isSuspended: Boolean(doc.isSuspended),
        banReason: doc.banReason || '',
        loyaltyPoints: Number(doc.loyaltyPoints || 0),
        referralCode: doc.referralCode || '',
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const u = mem.users.find((x) => x.id === userId);
    if (!u) return null;
    u.role = role;
    return {
      id: u.id,
      name: u.name,
      email: u.email || '',
      phone: u.phone || '',
      role: u.role,
      isVerified: Boolean(u.isVerified),
      isSuspended: Boolean(u.isSuspended),
      banReason: u.banReason || '',
      loyaltyPoints: Number(u.loyaltyPoints || 0),
      referralCode: u.referralCode || '',
      createdAt: u.createdAt,
    };
  },

  async setUserBan(userId: string, isSuspended: boolean, banReason = '') {
    const cleanReason = isSuspended ? banReason.trim().slice(0, 240) : '';
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.User.findByIdAndUpdate(
        userId,
        { $set: { isSuspended, banReason: cleanReason } },
        { new: true }
      )
        .select('name email phone role isVerified isSuspended banReason loyaltyPoints referralCode createdAt')
        .lean();
      if (!doc) return null;
      if (isSuspended) {
        await Models.DeliveryPartner.findOneAndUpdate(
          { userId },
          { $set: { isOnline: false, verificationStatus: 'SUSPENDED', banReason: cleanReason } }
        ).catch(() => {});
      }
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email || '',
        phone: doc.phone || '',
        role: doc.role,
        isVerified: Boolean(doc.isVerified),
        isSuspended: Boolean(doc.isSuspended),
        banReason: doc.banReason || '',
        loyaltyPoints: Number(doc.loyaltyPoints || 0),
        referralCode: doc.referralCode || '',
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const u = mem.users.find((x) => x.id === userId);
    if (!u) return null;
    u.isSuspended = isSuspended;
    u.banReason = cleanReason;
    if (isSuspended) {
      mem.partnerOnline[userId] = false;
      const dp = memExtra.deliveryPartners.find((p) => p.userId === userId);
      if (dp) {
        dp.isOnline = false;
        dp.verificationStatus = 'SUSPENDED';
        dp.banReason = cleanReason;
      }
    }
    return {
      id: u.id,
      name: u.name,
      email: u.email || '',
      phone: u.phone || '',
      role: u.role,
      isVerified: Boolean(u.isVerified),
      isSuspended: Boolean(u.isSuspended),
      banReason: u.banReason || '',
      loyaltyPoints: Number(u.loyaltyPoints || 0),
      referralCode: u.referralCode || '',
      createdAt: u.createdAt,
    };
  },

  async promoteUserByEmail(email: string, role: UserRole): Promise<boolean> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return false;
    if (useMongo()) {
      const res = await Models.User.findOneAndUpdate({ email: normalized }, { $set: { role } });
      return Boolean(res);
    }
    const u = mem.users.find((x) => x.email?.toLowerCase() === normalized);
    if (!u) return false;
    u.role = role;
    return true;
  },

  async ensureDeliveryPartnerProfile(
    userId: string,
    meta: { area?: string; vehicleType?: string }
  ): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const existing = await Models.DeliveryPartner.findOne({ userId }).lean();
      if (existing) {
        await Models.DeliveryPartner.updateOne(
          { userId },
          {
            $set: {
              verificationStatus: 'APPROVED',
              ...(meta.area ? { area: meta.area } : {}),
            },
          }
        );
        return false;
      }
      await Models.DeliveryPartner.create({
        userId,
        area: meta.area || '',
        vehicleType: meta.vehicleType || 'BIKE',
        vehicleNumber: 'TBD',
        verificationStatus: 'APPROVED',
        isOnline: false,
      });
      return true;
    }
    return true;
  },

  // ---------------- DELIVERY AGENTS FLEET ----------------
  async listDeliveryAgents(): Promise<DeliveryAgentRow[]> {
    if (useMongo()) {
      const [partners, partnerUsers] = await Promise.all([
        Models.DeliveryPartner.find({})
          .populate('userId', 'name email phone isSuspended banReason createdAt')
          .sort({ createdAt: -1 })
          .lean() as Promise<any[]>,
        Models.User.find({ role: 'DELIVERY_PARTNER' })
          .select('name email phone isSuspended banReason createdAt')
          .lean() as Promise<any[]>,
      ]);

      const seenUserIds = new Set<string>();
      const rows: DeliveryAgentRow[] = [];

      for (const p of partners) {
        const u = p.userId || {};
        const uid = String(u._id || p.userId);
        seenUserIds.add(uid);
        rows.push({
          id: String(p._id),
          userId: uid,
          name: u.name || 'Delivery Partner',
          email: u.email || '',
          phone: u.phone || '',
          area: p.area || '',
          vehicleType: p.vehicleType || 'BIKE',
          vehicleNumber: p.vehicleNumber || 'TBD',
          verificationStatus: u.isSuspended ? 'SUSPENDED' : p.verificationStatus || 'PENDING',
          banReason: p.banReason || u.banReason || '',
          isOnline: Boolean(p.isOnline) && !u.isSuspended,
          rating: Number(p.rating || 0),
          completedDeliveries: Number(p.completedDeliveries || 0),
          earningsBalance: Number(p.earningsBalance || 0),
          createdAt: new Date(p.createdAt || u.createdAt || Date.now()).toISOString(),
        });
      }

      // Include any user with DELIVERY_PARTNER role who hasn't created a DeliveryPartner profile yet
      for (const u of partnerUsers) {
        const uid = String(u._id);
        if (seenUserIds.has(uid)) continue;
        rows.push({
          id: `usr-${uid}`,
          userId: uid,
          name: u.name,
          email: u.email || '',
          phone: u.phone || '',
          area: '',
          vehicleType: 'BIKE',
          vehicleNumber: 'PENDING',
          verificationStatus: u.isSuspended ? 'SUSPENDED' : 'PENDING',
          banReason: u.banReason || '',
          isOnline: Boolean(mem.partnerOnline[uid]) && !u.isSuspended,
          rating: 0,
          completedDeliveries: 0,
          earningsBalance: 0,
          createdAt: new Date(u.createdAt || Date.now()).toISOString(),
        });
      }

      return rows;
    }

    // Memory mode: combine explicitly created agents + any DELIVERY_PARTNER users
    const byUser = new Map<string, DeliveryAgentRow>();
    for (const dp of memExtra.deliveryPartners) {
      byUser.set(dp.userId, { ...dp, isOnline: Boolean(mem.partnerOnline[dp.userId] ?? dp.isOnline) });
    }
    for (const u of mem.users.filter((x) => x.role === 'DELIVERY_PARTNER')) {
      if (!byUser.has(u.id)) {
        byUser.set(u.id, {
          id: `dp-${u.id}`,
          userId: u.id,
          name: u.name,
          email: u.email || '',
          phone: u.phone || '',
          area: '',
          vehicleType: 'BIKE',
          vehicleNumber: 'PENDING',
          verificationStatus: u.isSuspended ? 'SUSPENDED' : 'PENDING',
          banReason: u.banReason || '',
          isOnline: Boolean(mem.partnerOnline[u.id]) && !u.isSuspended,
          rating: 0,
          completedDeliveries: 0,
          earningsBalance: 0,
          createdAt: u.createdAt,
        });
      }
    }
    // Also surface any DELIVERY inquiries that were approved into the fleet list
    for (const inq of mem.partnerInquiries.filter((i) => i.type === 'DELIVERY')) {
      const key = `inq-${inq.id}`;
      if (!byUser.has(key)) {
        byUser.set(key, {
          id: key,
          userId: key,
          name: inq.name,
          email: inq.email,
          phone: inq.phone,
          area: inq.area,
          vehicleType: 'BIKE',
          vehicleNumber: 'APPLICANT',
          verificationStatus:
            inq.status === 'APPROVED' ? 'VERIFIED' : inq.status === 'REJECTED' ? 'REJECTED' : 'PENDING',
          banReason: '',
          isOnline: false,
          rating: 0,
          completedDeliveries: 0,
          earningsBalance: 0,
          createdAt: inq.createdAt,
        });
      }
    }
    return Array.from(byUser.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async createDeliveryAgent(input: {
    name: string;
    email: string;
    phone: string;
    area: string;
    vehicleType: 'BIKE' | 'SCOOTER' | 'EV' | 'CYCLE';
    vehicleNumber: string;
    verificationStatus?: 'PENDING' | 'VERIFIED';
  }): Promise<DeliveryAgentRow> {
    const email = input.email.trim().toLowerCase();
    const phone = input.phone.trim();
    const vehicleNumber = input.vehicleNumber.trim().toUpperCase();
    const status = input.verificationStatus || 'VERIFIED';

    if (useMongo()) {
      let user: any = await Models.User.findOne({ $or: [{ email }, { phone }] });
      if (!user) {
        user = await Models.User.create({
          name: input.name.trim(),
          email,
          phone,
          role: 'DELIVERY_PARTNER',
          isVerified: status === 'VERIFIED',
        });
      } else {
        user.role = 'DELIVERY_PARTNER';
        if (!user.phone) user.phone = phone;
        await user.save();
      }
      const partner: any = await Models.DeliveryPartner.findOneAndUpdate(
        { userId: user._id },
        {
          $set: {
            vehicleType: input.vehicleType,
            vehicleNumber,
            area: input.area.trim(),
            verificationStatus: status,
            isOnline: false,
          },
        },
        { new: true, upsert: true }
      ).lean();

      return {
        id: String(partner._id),
        userId: String(user._id),
        name: user.name,
        email: user.email || '',
        phone: user.phone || '',
        area: partner.area || '',
        vehicleType: partner.vehicleType,
        vehicleNumber: partner.vehicleNumber,
        verificationStatus: partner.verificationStatus,
        banReason: partner.banReason || '',
        isOnline: Boolean(partner.isOnline),
        rating: Number(partner.rating || 0),
        completedDeliveries: Number(partner.completedDeliveries || 0),
        earningsBalance: Number(partner.earningsBalance || 0),
        createdAt: new Date(partner.createdAt || Date.now()).toISOString(),
      };
    }

    const row: DeliveryAgentRow = {
      id: `dp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      userId: `usr-${Date.now()}`,
      name: input.name.trim(),
      email,
      phone,
      area: input.area.trim(),
      vehicleType: input.vehicleType,
      vehicleNumber,
      verificationStatus: status,
      banReason: '',
      isOnline: false,
      rating: 0,
      completedDeliveries: 0,
      earningsBalance: 0,
      createdAt: new Date().toISOString(),
    };
    memExtra.deliveryPartners.unshift(row);
    return row;
  },

  async reviewDeliveryAgent(
    id: string,
    verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED',
    banReason = ''
  ): Promise<DeliveryAgentRow | null> {
    const cleanReason = verificationStatus === 'SUSPENDED' || verificationStatus === 'REJECTED' ? banReason.trim().slice(0, 240) : '';
    const isBanned = verificationStatus === 'SUSPENDED';

    if (useMongo()) {
      let partner: any = null;
      if (/^[a-f0-9]{24}$/i.test(id)) {
        partner = await Models.DeliveryPartner.findByIdAndUpdate(
          id,
          {
            $set: {
              verificationStatus,
              banReason: cleanReason,
              ...(isBanned || verificationStatus === 'REJECTED' ? { isOnline: false } : {}),
            },
          },
          { new: true }
        ).populate('userId', 'name email phone isSuspended banReason createdAt');
      } else if (id.startsWith('usr-') && /^[a-f0-9]{24}$/i.test(id.slice(4))) {
        const uid = id.slice(4);
        partner = await Models.DeliveryPartner.findOneAndUpdate(
          { userId: uid },
          {
            $set: {
              verificationStatus,
              banReason: cleanReason,
              isOnline: false,
            },
            $setOnInsert: { vehicleType: 'BIKE', vehicleNumber: 'PENDING' },
          },
          { new: true, upsert: true }
        ).populate('userId', 'name email phone isSuspended banReason createdAt');
      }

      if (!partner) return null;
      const uid = String(partner.userId?._id || partner.userId);
      await Models.User.findByIdAndUpdate(uid, {
        $set: {
          isSuspended: isBanned,
          banReason: isBanned ? cleanReason : '',
          isVerified: verificationStatus === 'VERIFIED',
        },
      }).catch(() => {});

      const u = partner.userId || {};
      return {
        id: String(partner._id),
        userId: uid,
        name: u.name || 'Delivery Partner',
        email: u.email || '',
        phone: u.phone || '',
        area: partner.area || '',
        vehicleType: partner.vehicleType || 'BIKE',
        vehicleNumber: partner.vehicleNumber || 'PENDING',
        verificationStatus: partner.verificationStatus,
        banReason: partner.banReason || '',
        isOnline: Boolean(partner.isOnline) && !isBanned,
        rating: Number(partner.rating || 0),
        completedDeliveries: Number(partner.completedDeliveries || 0),
        earningsBalance: Number(partner.earningsBalance || 0),
        createdAt: new Date(partner.createdAt || Date.now()).toISOString(),
      };
    }

    // Memory mode
    if (id.startsWith('inq-')) {
      const inqId = id.slice(4);
      const inq = mem.partnerInquiries.find((i) => i.id === inqId);
      if (!inq) return null;
      inq.status = verificationStatus === 'VERIFIED' ? 'APPROVED' : verificationStatus === 'REJECTED' ? 'REJECTED' : 'PENDING';
      const updated: DeliveryAgentRow = {
        id,
        userId: id,
        name: inq.name,
        email: inq.email,
        phone: inq.phone,
        area: inq.area,
        vehicleType: 'BIKE',
        vehicleNumber: 'APPLICANT',
        verificationStatus,
        banReason: cleanReason,
        isOnline: false,
        rating: 0,
        completedDeliveries: 0,
        earningsBalance: 0,
        createdAt: inq.createdAt,
      };
      const existingIdx = memExtra.deliveryPartners.findIndex((p) => p.id === id);
      if (existingIdx >= 0) memExtra.deliveryPartners[existingIdx] = updated;
      else memExtra.deliveryPartners.unshift(updated);
      return updated;
    }

    const dp = memExtra.deliveryPartners.find((p) => p.id === id || `dp-${p.userId}` === id);
    if (dp) {
      dp.verificationStatus = verificationStatus;
      dp.banReason = cleanReason;
      if (isBanned || verificationStatus === 'REJECTED') {
        dp.isOnline = false;
        mem.partnerOnline[dp.userId] = false;
      }
      return dp;
    }

    const rawUserId = id.startsWith('dp-') ? id.slice(3) : id;
    const u = mem.users.find((x) => x.id === rawUserId);
    if (!u) return null;
    u.isSuspended = isBanned;
    u.banReason = isBanned ? cleanReason : '';
    const created: DeliveryAgentRow = {
      id: `dp-${u.id}`,
      userId: u.id,
      name: u.name,
      email: u.email || '',
      phone: u.phone || '',
      area: '',
      vehicleType: 'BIKE',
      vehicleNumber: 'PENDING',
      verificationStatus,
      banReason: cleanReason,
      isOnline: false,
      rating: 0,
      completedDeliveries: 0,
      earningsBalance: 0,
      createdAt: u.createdAt,
    };
    memExtra.deliveryPartners.unshift(created);
    return created;
  },

  // ---------------- ADMIN RESTAURANTS CRUD ----------------
  async listAllRestaurantsAdmin() {
    if (useMongo()) {
      const docs: any[] = await Models.Restaurant.find({}).sort({ createdAt: -1 }).lean();
      if (docs.length > 0) {
        return docs.map((doc) => ({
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
          operatingHours: doc.isBanned ? 'Banned' : doc.isOpen ? 'Open now' : 'Closed',
          distanceKm: 0,
          serviceable: !doc.isBanned,
        }));
      }
    }
    return DEMO_RESTAURANTS.map((r) => ({
      ...r,
      isBanned: Boolean(r.isBanned),
      banReason: r.banReason || '',
      commissionPercent: typeof r.commissionPercent === 'number' ? r.commissionPercent : memExtra.settings.defaultCommissionPercent,
      distanceKm: 0,
      serviceable: !r.isBanned,
    }));
  },

  async updateRestaurantAdmin(
    id: string,
    patch: {
      isBanned?: boolean;
      banReason?: string;
      isApproved?: boolean;
      isOpen?: boolean;
      commissionPercent?: number;
    }
  ) {
    const update: Record<string, unknown> = {};
    if (typeof patch.isBanned === 'boolean') {
      update.isBanned = patch.isBanned;
      update.banReason = patch.isBanned ? (patch.banReason || '').trim().slice(0, 240) : '';
      if (patch.isBanned) update.isOpen = false;
    }
    if (typeof patch.isApproved === 'boolean') update.isApproved = patch.isApproved;
    if (typeof patch.isOpen === 'boolean' && !patch.isBanned) update.isOpen = patch.isOpen;
    if (typeof patch.commissionPercent === 'number') {
      update.commissionPercent = Math.min(50, Math.max(0, patch.commissionPercent));
    }

    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc: any = await Models.Restaurant.findByIdAndUpdate(id, { $set: update }, { new: true }).lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        isBanned: Boolean(doc.isBanned),
        banReason: doc.banReason || '',
        isApproved: Boolean(doc.isApproved),
        isOpen: Boolean(doc.isOpen),
        commissionPercent: typeof doc.commissionPercent === 'number' ? doc.commissionPercent : 18,
      };
    }

    const r = DEMO_RESTAURANTS.find((x) => x.id === id);
    if (!r) return null;
    if (typeof update.isBanned === 'boolean') r.isBanned = update.isBanned;
    if (typeof update.banReason === 'string') r.banReason = update.banReason;
    if (typeof update.isApproved === 'boolean') r.isApproved = update.isApproved;
    if (typeof update.isOpen === 'boolean') r.isOpen = update.isOpen;
    if (typeof update.commissionPercent === 'number') r.commissionPercent = update.commissionPercent;
    return {
      id: r.id,
      name: r.name,
      isBanned: Boolean(r.isBanned),
      banReason: r.banReason || '',
      isApproved: Boolean(r.isApproved),
      isOpen: Boolean(r.isOpen),
      commissionPercent: typeof r.commissionPercent === 'number' ? r.commissionPercent : memExtra.settings.defaultCommissionPercent,
    };
  },

  async createRestaurant(input: {
    name: string;
    description: string;
    coverImage: string;
    cuisines: string[];
    category: 'Restaurant' | 'Cloud Kitchen' | 'Cafe' | 'Bakery' | 'Street Food';
    isPureVeg: boolean;
    averageCostForTwo: number;
    avgPrepTimeMins: number;
    deliveryRadiusKm: number;
    deliveryFee: number;
    packagingFee: number;
    minOrderAmount: number;
    contactPhone: string;
    addressLine1: string;
    landmark: string;
    pincode: string;
    commissionPercent?: number;
    lat?: number;
    lng?: number;
    offerBanner?: string;
    ownerUserId?: string;
  }) {
    const slugBase = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
    const lat = input.lat ?? APP_CONFIG.defaultCenter.lat;
    const lng = input.lng ?? APP_CONFIG.defaultCenter.lng;
    const settings = await this.getSettings();
    const commissionPercent = input.commissionPercent ?? settings.defaultCommissionPercent;

    if (useMongo()) {
      const doc: any = await Models.Restaurant.create({
        slug,
        name: input.name,
        description: input.description,
        coverImage: input.coverImage,
        cuisines: input.cuisines,
        category: input.category,
        isPureVeg: input.isPureVeg,
        hasVeg: true,
        hasNonVeg: !input.isPureVeg,
        averageCostForTwo: input.averageCostForTwo,
        avgPrepTimeMins: input.avgPrepTimeMins,
        deliveryRadiusKm: input.deliveryRadiusKm,
        deliveryFee: input.deliveryFee,
        packagingFee: input.packagingFee,
        minOrderAmount: input.minOrderAmount,
        contactPhone: input.contactPhone,
        commissionPercent,
        address: {
          line1: input.addressLine1,
          landmark: input.landmark,
          city: APP_CONFIG.cityName,
          state: APP_CONFIG.stateName,
          pincode: input.pincode,
        },
        location: { type: 'Point', coordinates: [lng, lat] },
        isOpen: true,
        isApproved: true,
        isBanned: false,
        isFeatured: true,
        isNewlyLaunched: true,
        isDemo: false,
        offerBanner: input.offerBanner || '',
        ...(input.ownerUserId && /^[a-f0-9]{24}$/i.test(input.ownerUserId)
          ? { ownerUserId: input.ownerUserId }
          : {}),
      });
      return { id: String(doc._id), slug: doc.slug, name: doc.name, isOpen: true };
    }
    const created: any = {
      id: `rest-${Date.now()}`,
      slug,
      name: input.name,
      description: input.description,
      coverImage: input.coverImage,
      gallery: [],
      cuisines: input.cuisines,
      category: input.category,
      isPureVeg: input.isPureVeg,
      hasVeg: true,
      hasNonVeg: !input.isPureVeg,
      averageCostForTwo: input.averageCostForTwo,
      priceRange: 2,
      rating: 4.5,
      reviewCount: 0,
      avgPrepTimeMins: input.avgPrepTimeMins,
      deliveryRadiusKm: input.deliveryRadiusKm,
      deliveryFee: input.deliveryFee,
      packagingFee: input.packagingFee,
      minOrderAmount: input.minOrderAmount,
      contactPhone: input.contactPhone,
      commissionPercent,
      address: {
        line1: input.addressLine1,
        landmark: input.landmark,
        city: APP_CONFIG.cityName,
        state: APP_CONFIG.stateName,
        pincode: input.pincode,
      },
      location: { type: 'Point', coordinates: [lng, lat] },
      isOpen: true,
      isApproved: true,
      isBanned: false,
      banReason: '',
      isFeatured: true,
      isNewlyLaunched: true,
      isDemo: false,
      offerBanner: input.offerBanner || '',
      operatingHours: 'Open now',
      ...(input.ownerUserId ? { ownerUserId: input.ownerUserId } : {}),
    };
    DEMO_RESTAURANTS.unshift(created);
    return { id: created.id, slug: created.slug, name: created.name, isOpen: true };
  },

  async deleteRestaurant(id: string): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const res = await Models.Restaurant.findByIdAndDelete(id);
      return Boolean(res);
    }
    const idx = DEMO_RESTAURANTS.findIndex((r) => r.id === id);
    if (idx < 0) return false;
    DEMO_RESTAURANTS.splice(idx, 1);
    return true;
  },

  // ---------------- ADMIN COUPONS CRUD ----------------
  async listAllCoupons() {
    if (useMongo()) {
      const docs: any[] = await Models.Coupon.find({}).sort({ createdAt: -1 }).lean();
      return docs.map((c) => ({
        id: String(c._id),
        code: c.code,
        title: c.title,
        description: c.description,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderAmount: c.minOrderAmount || 0,
        maxDiscountAmount: c.maxDiscountAmount || 0,
        firstOrderOnly: Boolean(c.firstOrderOnly),
        usageLimit: Number(c.usageLimit || 10000),
        usedCount: Number(c.usedCount || 0),
        validUntil: new Date(c.validUntil).toISOString(),
        isActive: Boolean(c.isActive),
      }));
    }
    return DEMO_COUPONS.map((c) => ({
      ...c,
      usageLimit: 10000,
      usedCount: 0,
    }));
  },

  async createCoupon(input: {
    code: string;
    title: string;
    description: string;
    discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_DELIVERY';
    discountValue: number;
    minOrderAmount: number;
    maxDiscountAmount: number;
    validDays: number;
    firstOrderOnly?: boolean;
    usageLimit?: number;
  }) {
    const validFrom = new Date();
    const validUntil = new Date(Date.now() + input.validDays * 86400_000);
    if (useMongo()) {
      const doc: any = await Models.Coupon.create({
        code: input.code.toUpperCase().trim(),
        title: input.title,
        description: input.description,
        discountType: input.discountType,
        discountValue: input.discountValue,
        minOrderAmount: input.minOrderAmount,
        maxDiscountAmount: input.maxDiscountAmount,
        firstOrderOnly: Boolean(input.firstOrderOnly),
        usageLimit: input.usageLimit || 10000,
        validFrom,
        validUntil,
        isActive: true,
      });
      return {
        id: String(doc._id),
        code: doc.code,
        title: doc.title,
        discountType: doc.discountType,
        discountValue: doc.discountValue,
        isActive: true,
        validUntil: validUntil.toISOString(),
      };
    }
    const created: any = {
      id: `cpn-${Date.now()}`,
      ...input,
      code: input.code.toUpperCase().trim(),
      firstOrderOnly: Boolean(input.firstOrderOnly),
      usageLimit: input.usageLimit || 10000,
      usedCount: 0,
      validUntil: validUntil.toISOString(),
      isActive: true,
    };
    DEMO_COUPONS.unshift(created);
    return created;
  },

  async toggleCoupon(id: string, isActive: boolean): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc = await Models.Coupon.findByIdAndUpdate(id, { $set: { isActive } });
      return Boolean(doc);
    }
    const c = DEMO_COUPONS.find((x) => x.id === id);
    if (!c) return false;
    c.isActive = isActive;
    return true;
  },

  async deleteCoupon(id: string): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc = await Models.Coupon.findByIdAndDelete(id);
      return Boolean(doc);
    }
    const idx = DEMO_COUPONS.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    DEMO_COUPONS.splice(idx, 1);
    return true;
  },

  // ---------------- REFUNDS ----------------
  async listRefunds() {
    if (useMongo()) {
      const docs: any[] = await Models.Refund.find({}).sort({ createdAt: -1 }).limit(150).lean();
      return docs.map((r) => ({
        id: String(r._id),
        orderId: String(r.orderId),
        orderNumber: r.orderNumber || '',
        amountRupees: Math.round((r.amountPaise || 0) / 100),
        reason: r.reason,
        status: r.status,
        createdAt: new Date(r.createdAt).toISOString(),
      }));
    }
    return memExtra.refunds;
  },

  async createRefund(input: { orderId: string; orderNumber: string; amountRupees: number; reason: string }) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(input.orderId)) {
      const doc: any = await Models.Refund.create({
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        amountPaise: Math.round(input.amountRupees * 100),
        reason: input.reason,
        status: 'INITIATED',
      });
      await Models.Order.findByIdAndUpdate(input.orderId, { $set: { paymentStatus: 'REFUND_INITIATED' } });
      return {
        id: String(doc._id),
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        amountRupees: input.amountRupees,
        reason: input.reason,
        status: doc.status,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const r = { id: `ref-${Date.now()}`, ...input, status: 'INITIATED', createdAt: new Date().toISOString() };
    memExtra.refunds.unshift(r);
    const ord = mem.orders.find((o) => o.id === input.orderId);
    if (ord) ord.paymentStatus = 'REFUND_INITIATED';
    return r;
  },

  async updateRefundStatus(id: string, status: 'INITIATED' | 'PROCESSED' | 'FAILED') {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc: any = await Models.Refund.findByIdAndUpdate(id, { $set: { status } }, { new: true }).lean();
      if (!doc) return null;
      if (status === 'PROCESSED') {
        await Models.Order.findByIdAndUpdate(doc.orderId, { $set: { paymentStatus: 'REFUNDED' } });
      }
      return {
        id: String(doc._id),
        orderId: String(doc.orderId),
        orderNumber: doc.orderNumber || '',
        amountRupees: Math.round((doc.amountPaise || 0) / 100),
        reason: doc.reason,
        status: doc.status,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const r = memExtra.refunds.find((x) => x.id === id);
    if (!r) return null;
    r.status = status;
    if (status === 'PROCESSED') {
      const ord = mem.orders.find((o) => o.id === r.orderId);
      if (ord) ord.paymentStatus = 'REFUNDED';
    }
    return r;
  },

  // ---------------- SUPPORT TICKETS & COMPLAINTS ----------------
  async createTicket(input: {
    userId: string;
    orderId?: string;
    orderNumber?: string;
    reporterRole?: 'USER' | 'RESTAURANT' | 'DELIVERY';
    reporterName?: string;
    reporterContact?: string;
    subject: string;
    description: string;
    category: 'ORDER_ISSUE' | 'PAYMENT' | 'REFUND' | 'ACCOUNT' | 'PARTNER_ONBOARDING' | 'FOOD_QUALITY' | 'DELIVERY_DELAY' | 'APP_ISSUE';
    adminNote?: string;
  }): Promise<AdminTicketRow> {
    const reporterRole = input.reporterRole || 'USER';
    if (useMongo() && /^[a-f0-9]{24}$/i.test(input.userId)) {
      const doc: any = await Models.SupportTicket.create({
        userId: input.userId,
        orderId: input.orderId && /^[a-f0-9]{24}$/i.test(input.orderId) ? input.orderId : undefined,
        orderNumber: input.orderNumber || '',
        reporterRole,
        reporterName: input.reporterName || '',
        reporterContact: input.reporterContact || '',
        subject: input.subject,
        description: input.description,
        category: input.category,
        status: 'OPEN',
        adminNote: input.adminNote || '',
      });
      return {
        id: String(doc._id),
        userId: String(doc.userId),
        orderId: doc.orderId ? String(doc.orderId) : undefined,
        orderNumber: doc.orderNumber || '',
        reporterRole: doc.reporterRole,
        reporterName: doc.reporterName || '',
        reporterContact: doc.reporterContact || '',
        subject: doc.subject,
        description: doc.description,
        category: doc.category,
        status: doc.status,
        adminNote: doc.adminNote || '',
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const t: AdminTicketRow = {
      id: `tkt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      userId: input.userId,
      orderId: input.orderId,
      orderNumber: input.orderNumber || '',
      reporterRole,
      reporterName: input.reporterName || '',
      reporterContact: input.reporterContact || '',
      subject: input.subject,
      description: input.description,
      category: input.category,
      status: 'OPEN',
      adminNote: input.adminNote || '',
      createdAt: new Date().toISOString(),
    };
    memExtra.tickets.unshift(t);
    return t;
  },

  async listTickets(userId?: string, reporterRole?: 'USER' | 'RESTAURANT' | 'DELIVERY'): Promise<AdminTicketRow[]> {
    if (useMongo()) {
      const filter: Record<string, unknown> = {};
      if (userId && /^[a-f0-9]{24}$/i.test(userId)) filter.userId = userId;
      if (reporterRole) filter.reporterRole = reporterRole;
      const docs: any[] = await Models.SupportTicket.find(filter)
        .populate('userId', 'name email phone role')
        .sort({ createdAt: -1 })
        .limit(200)
        .lean();
      return docs.map((t) => {
        const u = t.userId && typeof t.userId === 'object' ? t.userId : null;
        const inferredRole =
          t.reporterRole ||
          (u?.role === 'RESTAURANT_OWNER'
            ? 'RESTAURANT'
            : u?.role === 'DELIVERY_PARTNER'
            ? 'DELIVERY'
            : 'USER');
        return {
          id: String(t._id),
          userId: u ? String(u._id) : String(t.userId),
          orderId: t.orderId ? String(t.orderId) : undefined,
          orderNumber: t.orderNumber || '',
          reporterRole: inferredRole,
          reporterName: t.reporterName || u?.name || 'Reporter',
          reporterContact: t.reporterContact || u?.phone || u?.email || '',
          subject: t.subject,
          description: t.description,
          category: t.category,
          status: t.status,
          adminNote: t.adminNote || '',
          createdAt: new Date(t.createdAt).toISOString(),
        };
      });
    }
    return memExtra.tickets.filter((t) => {
      if (userId && t.userId !== userId) return false;
      if (reporterRole && t.reporterRole !== reporterRole) return false;
      return true;
    });
  },

  async updateTicketStatus(
    id: string,
    status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED',
    adminNote?: string
  ): Promise<AdminTicketRow | null> {
    const update: Record<string, unknown> = { status };
    if (typeof adminNote === 'string') update.adminNote = adminNote.trim().slice(0, 500);

    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const t: any = await Models.SupportTicket.findByIdAndUpdate(
        id,
        { $set: update },
        { new: true }
      ).lean();
      if (!t) return null;
      return {
        id: String(t._id),
        userId: String(t.userId),
        orderId: t.orderId ? String(t.orderId) : undefined,
        orderNumber: t.orderNumber || '',
        reporterRole: t.reporterRole || 'USER',
        reporterName: t.reporterName || '',
        reporterContact: t.reporterContact || '',
        subject: t.subject,
        description: t.description,
        category: t.category,
        status: t.status,
        adminNote: t.adminNote || '',
        createdAt: new Date(t.createdAt).toISOString(),
      };
    }
    const t = memExtra.tickets.find((x) => x.id === id);
    if (!t) return null;
    t.status = status;
    if (typeof adminNote === 'string') t.adminNote = adminNote.trim().slice(0, 500);
    return t;
  },

  // ---------------- RESTAURANT PAYOUTS ----------------
  async listPayouts() {
    if (useMongo()) {
      const docs: any[] = await Models.RestaurantPayout.find({})
        .populate('restaurantId', 'name')
        .sort({ createdAt: -1 })
        .limit(150)
        .lean();
      return docs.map((p) => ({
        id: String(p._id),
        restaurantId: String(p.restaurantId?._id || p.restaurantId),
        restaurantName: p.restaurantId?.name || 'Kitchen',
        grossAmount: p.grossAmount,
        commissionAmount: p.commissionAmount,
        netAmount: p.netAmount,
        status: p.status,
        referenceId: p.referenceId || '',
        createdAt: new Date(p.createdAt).toISOString(),
      }));
    }
    return memExtra.payouts;
  },

  async generatePayout(restaurantId: string, commissionPercent?: number) {
    const settings = await this.getSettings();
    if (useMongo() && /^[a-f0-9]{24}$/i.test(restaurantId)) {
      const rest: any = await Models.Restaurant.findById(restaurantId).select('name commissionPercent').lean();
      const comm =
        typeof commissionPercent === 'number'
          ? commissionPercent
          : typeof rest?.commissionPercent === 'number'
          ? rest.commissionPercent
          : settings.defaultCommissionPercent;
      const orders: any[] = await Models.Order.find({
        restaurantId,
        status: 'DELIVERED',
      }).lean();
      const grossAmount = Math.round(orders.reduce((s, o) => s + (o.pricing?.subtotal || 0), 0));
      const commissionAmount = Math.round((grossAmount * comm) / 100);
      const netAmount = Math.max(0, grossAmount - commissionAmount);
      const doc: any = await Models.RestaurantPayout.create({
        restaurantId,
        periodStart: new Date(Date.now() - 30 * 86400_000),
        periodEnd: new Date(),
        grossAmount,
        commissionAmount,
        netAmount,
        status: 'PENDING',
      });
      return {
        id: String(doc._id),
        restaurantId,
        restaurantName: rest?.name || 'Kitchen',
        grossAmount,
        commissionAmount,
        netAmount,
        status: doc.status,
        referenceId: '',
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }

    const rest = DEMO_RESTAURANTS.find((r) => r.id === restaurantId);
    if (!rest) throw new Error('Select a valid restaurant.');
    const comm =
      typeof commissionPercent === 'number'
        ? commissionPercent
        : typeof rest.commissionPercent === 'number'
        ? rest.commissionPercent
        : settings.defaultCommissionPercent;
    const delivered = mem.orders.filter((o) => o.restaurantId === restaurantId && o.status === 'DELIVERED');
    const grossAmount = Math.round(delivered.reduce((s, o) => s + (o.pricing?.subtotal || 0), 0));
    const commissionAmount = Math.round((grossAmount * comm) / 100);
    const netAmount = Math.max(0, grossAmount - commissionAmount);
    const payout = {
      id: `pay-${Date.now()}`,
      restaurantId,
      restaurantName: rest.name,
      grossAmount,
      commissionAmount,
      netAmount,
      status: 'PENDING' as const,
      referenceId: '',
      createdAt: new Date().toISOString(),
    };
    memExtra.payouts.unshift(payout);
    return payout;
  },

  async settlePayout(id: string, referenceId: string) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const doc: any = await Models.RestaurantPayout.findByIdAndUpdate(
        id,
        { $set: { status: 'SETTLED', referenceId: referenceId.trim() } },
        { new: true }
      ).lean();
      return doc ? { id: String(doc._id), status: doc.status, referenceId: doc.referenceId } : null;
    }
    const p = memExtra.payouts.find((x) => x.id === id);
    if (!p) return null;
    p.status = 'SETTLED';
    p.referenceId = referenceId.trim();
    return { id: p.id, status: p.status, referenceId: p.referenceId };
  },

  // ---------------- TRANSACTIONS LEDGER & EARNINGS ANALYTICS ----------------
  async listTransactions(orders: StoredOrder[]): Promise<TransactionRow[]> {
    const [refunds, payouts] = await Promise.all([this.listRefunds(), this.listPayouts()]);
    const rows: TransactionRow[] = [];

    for (const o of orders) {
      rows.push({
        id: `ord-${o.id}`,
        type: 'ORDER_PAYMENT',
        reference: o.utrReference ? `${o.orderNumber} · UTR ${o.utrReference}` : o.orderNumber,
        party: `${o.addressSnapshot?.recipientName || 'Customer'} → ${o.restaurantSnapshot?.name || 'Kitchen'}`,
        method: o.paymentMethod,
        direction: 'IN',
        amount: Math.round(o.pricing?.grandTotal || 0),
        status: o.paymentStatus || o.status,
        createdAt: o.createdAt,
      });
    }

    for (const r of refunds) {
      rows.push({
        id: `ref-${r.id}`,
        type: 'REFUND',
        reference: r.orderNumber || r.orderId,
        party: r.reason || 'Customer refund',
        method: 'REFUND',
        direction: 'OUT',
        amount: Math.round(r.amountRupees || 0),
        status: r.status,
        createdAt: r.createdAt,
      });
    }

    for (const p of payouts) {
      rows.push({
        id: `pay-${p.id}`,
        type: 'RESTAURANT_PAYOUT',
        reference: p.referenceId || p.id,
        party: p.restaurantName || p.restaurantId,
        method: 'BANK/UPI',
        direction: 'OUT',
        amount: Math.round(p.netAmount || 0),
        status: p.status,
        createdAt: p.createdAt,
      });
    }

    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getEarningsSummary(orders: StoredOrder[]) {
    const [settings, restaurants, refunds, payouts] = await Promise.all([
      this.getSettings(),
      this.listAllRestaurantsAdmin(),
      this.listRefunds(),
      this.listPayouts(),
    ]);

    const commMap = getRestaurantCommissionMap(restaurants, settings.defaultCommissionPercent);
    const activeOrders = orders.filter((o) => !['CANCELLED', 'REJECTED'].includes(o.status));
    const deliveredOrders = orders.filter((o) => o.status === 'DELIVERED');

    let grossGMV = 0;
    let foodSubtotal = 0;
    let commissionEarned = 0;
    let platformFees = 0;
    let rainFees = 0;
    let otherCharges = 0;
    let deliveryFees = 0;
    let gstCollected = 0;
    let discountTotal = 0;

    const byRestaurant: Record<
      string,
      { restaurantId: string; name: string; orders: number; subtotal: number; commissionPercent: number; commissionEarned: number; netToKitchen: number }
    > = {};
    const byDay: Record<string, { date: string; orders: number; gmv: number; earnings: number }> = {};

    for (const o of activeOrders) {
      const p = o.pricing || ({} as StoredOrder['pricing']);
      const sub = Number(p.subtotal || 0);
      const commPct = commMap[o.restaurantId] ?? settings.defaultCommissionPercent;
      const commAmt = Math.round((sub * commPct) / 100);
      const platAmt = Number(p.platformFee || 0);
      const rainAmt = Number(p.rainFee || 0);
      const otherAmt = Number(p.otherCharges || 0);
      const delAmt = Number(p.deliveryFee || 0);
      const taxAmt = Number(p.taxAmount || 0);
      const grand = Number(p.grandTotal || 0);
      const disc = Number(p.discountAmount || 0);

      grossGMV += grand;
      foodSubtotal += sub;
      commissionEarned += commAmt;
      platformFees += platAmt;
      rainFees += rainAmt;
      otherCharges += otherAmt;
      deliveryFees += delAmt;
      gstCollected += taxAmt;
      discountTotal += disc;

      if (!byRestaurant[o.restaurantId]) {
        byRestaurant[o.restaurantId] = {
          restaurantId: o.restaurantId,
          name: o.restaurantSnapshot?.name || 'Kitchen',
          orders: 0,
          subtotal: 0,
          commissionPercent: commPct,
          commissionEarned: 0,
          netToKitchen: 0,
        };
      }
      byRestaurant[o.restaurantId].orders += 1;
      byRestaurant[o.restaurantId].subtotal += sub;
      byRestaurant[o.restaurantId].commissionEarned += commAmt;
      byRestaurant[o.restaurantId].netToKitchen += Math.max(0, sub - commAmt);

      const dayKey = new Date(o.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      if (!byDay[dayKey]) {
        byDay[dayKey] = { date: dayKey, orders: 0, gmv: 0, earnings: 0 };
      }
      byDay[dayKey].orders += 1;
      byDay[dayKey].gmv += grand;
      byDay[dayKey].earnings += commAmt + platAmt + rainAmt + otherAmt;
    }

    const totalRefunds = refunds
      .filter((r) => r.status !== 'FAILED')
      .reduce((s, r) => s + Number(r.amountRupees || 0), 0);
    const payoutsSettled = payouts
      .filter((p) => p.status === 'SETTLED')
      .reduce((s, p) => s + Number(p.netAmount || 0), 0);
    const payoutsPending = payouts
      .filter((p) => p.status === 'PENDING')
      .reduce((s, p) => s + Number(p.netAmount || 0), 0);

    const grossAdminEarnings = commissionEarned + platformFees + rainFees + otherCharges;
    const netAdminEarnings = grossAdminEarnings - totalRefunds;

    return {
      totalOrders: orders.length,
      activeOrdersCount: activeOrders.length,
      deliveredOrdersCount: deliveredOrders.length,
      cancelledOrdersCount: orders.filter((o) => ['CANCELLED', 'REJECTED'].includes(o.status)).length,
      grossGMV: Math.round(grossGMV),
      foodSubtotal: Math.round(foodSubtotal),
      commissionEarned: Math.round(commissionEarned),
      platformFees: Math.round(platformFees),
      rainFees: Math.round(rainFees),
      otherCharges: Math.round(otherCharges),
      deliveryFees: Math.round(deliveryFees),
      gstCollected: Math.round(gstCollected),
      discountTotal: Math.round(discountTotal),
      totalRefunds: Math.round(totalRefunds),
      payoutsSettled: Math.round(payoutsSettled),
      payoutsPending: Math.round(payoutsPending),
      grossAdminEarnings: Math.round(grossAdminEarnings),
      netAdminEarnings: Math.round(netAdminEarnings),
      defaultCommissionPercent: settings.defaultCommissionPercent,
      byRestaurant: Object.values(byRestaurant).sort((a, b) => b.commissionEarned - a.commissionEarned),
      byDay: Object.values(byDay).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14),
    };
  },

  // ---------------- IMMUTABLE FINANCIAL LEDGER & RECONCILIATION ----------------
  async recordLedgerEntry(input: Omit<FinancialLedgerRow, 'id' | 'createdAt'>): Promise<FinancialLedgerRow> {
    const cleanAmount = Math.max(0, Math.round(Number(input.amountRupees || 0) * 100) / 100);
    const createdAt = new Date().toISOString();
    if (useMongo()) {
      const doc: any = await Models.FinancialLedger.create({
        orderId: input.orderId && /^[a-f0-9]{24}$/i.test(input.orderId) ? input.orderId : undefined,
        orderNumber: input.orderNumber || '',
        type: input.type,
        direction: input.direction,
        amountPaise: Math.round(cleanAmount * 100),
        reference: input.reference || '',
        note: (input.note || '').slice(0, 400),
        actorId: input.actorId && /^[a-f0-9]{24}$/i.test(input.actorId) ? input.actorId : undefined,
      });
      return {
        id: String(doc._id),
        orderId: doc.orderId ? String(doc.orderId) : undefined,
        orderNumber: doc.orderNumber || '',
        type: doc.type,
        direction: doc.direction,
        amountRupees: Math.round((doc.amountPaise || 0)) / 100,
        reference: doc.reference || '',
        note: doc.note || '',
        actorId: doc.actorId ? String(doc.actorId) : undefined,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const row: FinancialLedgerRow = {
      id: `ldg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      ...input,
      amountRupees: cleanAmount,
      createdAt,
    };
    memExtra.ledger.unshift(row);
    return row;
  },

  async listLedgerEntries(limit = 200): Promise<FinancialLedgerRow[]> {
    if (useMongo()) {
      const docs: any[] = await Models.FinancialLedger.find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
      return docs.map((d) => ({
        id: String(d._id),
        orderId: d.orderId ? String(d.orderId) : undefined,
        orderNumber: d.orderNumber || '',
        type: d.type,
        direction: d.direction,
        amountRupees: Math.round(Number(d.amountPaise || 0)) / 100,
        reference: d.reference || '',
        note: d.note || '',
        actorId: d.actorId ? String(d.actorId) : undefined,
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    }
    return memExtra.ledger.slice(0, limit);
  },

  async getReconciliationReport(orders: StoredOrder[]) {
    const [refunds, payouts, ledger, earnings] = await Promise.all([
      this.listRefunds(),
      this.listPayouts(),
      this.listLedgerEntries(500),
      this.getEarningsSummary(orders),
    ]);

    const activeOrders = orders.filter((o) => !['CANCELLED', 'REJECTED'].includes(o.status));
    const paidOrders = orders.filter((o) => o.paymentStatus === 'PAID');
    const pendingVerificationOrders = orders.filter((o) => o.paymentStatus === 'VERIFICATION_PENDING');
    const failedOrders = orders.filter((o) => o.paymentStatus === 'FAILED');
    const cancelledPaidWithoutRefund = orders.filter(
      (o) =>
        ['CANCELLED', 'REJECTED'].includes(o.status) &&
        ['PAID', 'REFUND_INITIATED'].includes(o.paymentStatus) &&
        !refunds.some((r) => r.orderId === o.id)
    );

    const ledgerCredits = ledger
      .filter((l) => l.direction === 'CREDIT')
      .reduce((s, l) => s + Number(l.amountRupees || 0), 0);
    const ledgerDebits = ledger
      .filter((l) => l.direction === 'DEBIT')
      .reduce((s, l) => s + Number(l.amountRupees || 0), 0);
    const ledgerPaymentVerified = ledger
      .filter((l) => l.type === 'CUSTOMER_PAYMENT_VERIFIED' || l.type === 'COD_COLLECTED')
      .reduce((s, l) => s + Number(l.amountRupees || 0), 0);
    const ledgerCommission = ledger
      .filter((l) => l.type === 'PLATFORM_COMMISSION')
      .reduce((s, l) => s + Number(l.amountRupees || 0), 0);
    const ledgerRefunds = ledger
      .filter((l) => l.type === 'REFUND_INITIATED' || l.type === 'REFUND_PROCESSED')
      .reduce((s, l) => s + Number(l.amountRupees || 0), 0);

    const totalOrderGross = Math.round(activeOrders.reduce((s, o) => s + Number(o.pricing?.grandTotal || 0), 0));
    const verifiedPaymentsTotal = Math.round(paidOrders.reduce((s, o) => s + Number(o.pricing?.grandTotal || 0), 0));
    const pendingVerificationAmount = Math.round(
      pendingVerificationOrders.reduce((s, o) => s + Number(o.pricing?.grandTotal || 0), 0)
    );
    const failedAmount = Math.round(failedOrders.reduce((s, o) => s + Number(o.pricing?.grandTotal || 0), 0));
    const refundsTotal = Math.round(
      refunds.filter((r) => r.status !== 'FAILED').reduce((s, r) => s + Number(r.amountRupees || 0), 0)
    );
    const payoutsTotal = Math.round(
      payouts.filter((p) => p.status === 'SETTLED').reduce((s, p) => s + Number(p.netAmount || 0), 0)
    );

    const discrepancies: { severity: 'HIGH' | 'MEDIUM' | 'LOW'; code: string; message: string; orderNumber?: string }[] = [];

    for (const o of cancelledPaidWithoutRefund) {
      discrepancies.push({
        severity: 'HIGH',
        code: 'MISSING_REFUND_RECORD',
        orderNumber: o.orderNumber,
        message: `Cancelled order ${o.orderNumber} (₹${Math.round(o.pricing?.grandTotal || 0)}) has status ${o.paymentStatus} with no refund record.`,
      });
    }

    if (pendingVerificationOrders.length > 0) {
      discrepancies.push({
        severity: 'MEDIUM',
        code: 'UNVERIFIED_UPI',
        message: `${pendingVerificationOrders.length} order(s) totalling ₹${pendingVerificationAmount} await manual bank/UTR verification.`,
      });
    }

    const paymentVariance = Math.round(verifiedPaymentsTotal - ledgerPaymentVerified);
    if (ledger.length > 0 && Math.abs(paymentVariance) > 1) {
      discrepancies.push({
        severity: 'LOW',
        code: 'LEDGER_PAYMENT_VARIANCE',
        message: `Paid orders total (₹${verifiedPaymentsTotal}) differs from ledger payment entries (₹${Math.round(ledgerPaymentVerified)}) by ₹${paymentVariance} (pre-ledger orders or manual adjustments).`,
      });
    }

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        totalOrderGross,
        verifiedPaymentsTotal,
        pendingVerificationCount: pendingVerificationOrders.length,
        pendingVerificationAmount,
        failedCount: failedOrders.length,
        failedAmount,
        refundsTotal,
        payoutsSettledTotal: payoutsTotal,
        expectedCommission: earnings.commissionEarned,
        ledgerCommission: Math.round(ledgerCommission),
        ledgerCredits: Math.round(ledgerCredits),
        ledgerDebits: Math.round(ledgerDebits),
        ledgerNet: Math.round(ledgerCredits - ledgerDebits),
        ledgerRefunds: Math.round(ledgerRefunds),
        paymentVariance,
      },
      discrepancyCount: discrepancies.length,
      discrepancies,
    };
  },
};
