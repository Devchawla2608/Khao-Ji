import crypto from 'crypto';
import { APP_CONFIG } from '../config.ts';
import { getMongoStatus } from './connect.ts';
import { Models } from '../models/index.ts';
import { DEMO_COUPONS, DEMO_RESTAURANTS } from './seedData.ts';
import type { UserRole } from '../utils/auth.ts';

const useMongo = () => getMongoStatus().connected;
const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

const memExtra = {
  resets: {} as Record<string, { email: string; hash: string; expiresAt: number }>,
  loyaltyTx: [] as any[],
  referrals: [] as any[],
  tickets: [] as any[],
  refunds: [] as any[],
  payouts: [] as any[],
};

export const AdminStore = {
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
    memExtra.loyaltyTx.unshift({
      id: `ltx-${Date.now()}`,
      userId,
      type,
      points: delta,
      description,
      createdAt: new Date().toISOString(),
    });
    return Math.max(0, delta);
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
    // 1 point per ₹20 food subtotal (minimum 2 points)
    const earned = Math.max(2, Math.floor((order.pricing?.subtotal || 0) / 20));
    await this.adjustLoyaltyPoints(
      order.userId,
      earned,
      'EARN',
      `Earned from delivered order ${order.orderNumber}`,
      order.id
    );

    // Credit pending referral on first delivered order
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
        .select('name email phone role isVerified isSuspended loyaltyPoints referralCode createdAt')
        .sort({ createdAt: -1 })
        .limit(200)
        .lean();
      return docs.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email || '',
        phone: u.phone || '',
        role: u.role as UserRole,
        isVerified: Boolean(u.isVerified),
        isSuspended: Boolean(u.isSuspended),
        loyaltyPoints: Number(u.loyaltyPoints || 0),
        referralCode: u.referralCode || '',
        createdAt: new Date(u.createdAt).toISOString(),
      }));
    }
    return [];
  },

  async setUserRole(userId: string, role: UserRole) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(userId)) {
      const doc: any = await Models.User.findByIdAndUpdate(
        userId,
        { $set: { role } },
        { new: true }
      )
        .select('name email phone role isVerified loyaltyPoints referralCode createdAt')
        .lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email || '',
        phone: doc.phone || '',
        role: doc.role,
        isVerified: Boolean(doc.isVerified),
        loyaltyPoints: Number(doc.loyaltyPoints || 0),
        referralCode: doc.referralCode || '',
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    return null;
  },

  async promoteUserByEmail(email: string, role: UserRole): Promise<boolean> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return false;
    if (useMongo()) {
      const res = await Models.User.findOneAndUpdate({ email: normalized }, { $set: { role } });
      return Boolean(res);
    }
    return false;
  },

  // ---------------- ADMIN RESTAURANTS CRUD ----------------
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
    lat?: number;
    lng?: number;
    offerBanner?: string;
  }) {
    const slugBase = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
    const lat = input.lat ?? APP_CONFIG.defaultCenter.lat;
    const lng = input.lng ?? APP_CONFIG.defaultCenter.lng;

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
        isFeatured: true,
        isNewlyLaunched: true,
        isDemo: false,
        offerBanner: input.offerBanner || '',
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
      isFeatured: true,
      isNewlyLaunched: true,
      isDemo: false,
      offerBanner: input.offerBanner || '',
      operatingHours: 'Open now',
    };
    DEMO_RESTAURANTS.unshift(created);
    return { id: created.id, slug: created.slug, name: created.name, isOpen: true };
  },

  async deleteRestaurant(id: string): Promise<boolean> {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const res = await Models.Restaurant.findByIdAndDelete(id);
      return Boolean(res);
    }
    return false;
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
        validUntil: new Date(c.validUntil).toISOString(),
        isActive: Boolean(c.isActive),
      }));
    }
    return DEMO_COUPONS;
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
      firstOrderOnly: false,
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
    return false;
  },

  // ---------------- REFUNDS ----------------
  async listRefunds() {
    if (useMongo()) {
      const docs: any[] = await Models.Refund.find({}).sort({ createdAt: -1 }).limit(100).lean();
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
    return null;
  },

  // ---------------- SUPPORT TICKETS ----------------
  async createTicket(input: {
    userId: string;
    orderId?: string;
    subject: string;
    description: string;
    category: 'ORDER_ISSUE' | 'PAYMENT' | 'REFUND' | 'ACCOUNT';
  }) {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(input.userId)) {
      const doc: any = await Models.SupportTicket.create({
        userId: input.userId,
        orderId: input.orderId && /^[a-f0-9]{24}$/i.test(input.orderId) ? input.orderId : undefined,
        subject: input.subject,
        description: input.description,
        category: input.category,
        status: 'OPEN',
      });
      return {
        id: String(doc._id),
        userId: String(doc.userId),
        subject: doc.subject,
        description: doc.description,
        category: doc.category,
        status: doc.status,
        createdAt: new Date(doc.createdAt).toISOString(),
      };
    }
    const t = { id: `tkt-${Date.now()}`, ...input, status: 'OPEN', createdAt: new Date().toISOString() };
    memExtra.tickets.unshift(t);
    return t;
  },

  async listTickets(userId?: string) {
    if (useMongo()) {
      const filter = userId && /^[a-f0-9]{24}$/i.test(userId) ? { userId } : {};
      const docs: any[] = await Models.SupportTicket.find(filter).sort({ createdAt: -1 }).limit(100).lean();
      return docs.map((t) => ({
        id: String(t._id),
        userId: String(t.userId),
        orderId: t.orderId ? String(t.orderId) : undefined,
        subject: t.subject,
        description: t.description,
        category: t.category,
        status: t.status,
        createdAt: new Date(t.createdAt).toISOString(),
      }));
    }
    return userId ? memExtra.tickets.filter((t) => t.userId === userId) : memExtra.tickets;
  },

  async updateTicketStatus(id: string, status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED') {
    if (useMongo() && /^[a-f0-9]{24}$/i.test(id)) {
      const t: any = await Models.SupportTicket.findByIdAndUpdate(
        id,
        { $set: { status } },
        { new: true }
      ).lean();
      if (!t) return null;
      return {
        id: String(t._id),
        userId: String(t.userId),
        subject: t.subject,
        description: t.description,
        category: t.category,
        status: t.status,
        createdAt: new Date(t.createdAt).toISOString(),
      };
    }
    return null;
  },

  // ---------------- RESTAURANT PAYOUTS ----------------
  async listPayouts() {
    if (useMongo()) {
      const docs: any[] = await Models.RestaurantPayout.find({})
        .populate('restaurantId', 'name')
        .sort({ createdAt: -1 })
        .limit(100)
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

  async generatePayout(restaurantId: string, commissionPercent = 15) {
    if (!useMongo() || !/^[a-f0-9]{24}$/i.test(restaurantId)) {
      throw new Error('Select a valid MongoDB restaurant.');
    }
    const orders: any[] = await Models.Order.find({
      restaurantId,
      status: 'DELIVERED',
    }).lean();
    const grossAmount = Math.round(orders.reduce((s, o) => s + (o.pricing?.subtotal || 0), 0));
    const commissionAmount = Math.round((grossAmount * commissionPercent) / 100);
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
      grossAmount,
      commissionAmount,
      netAmount,
      status: doc.status,
      createdAt: new Date(doc.createdAt).toISOString(),
    };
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
    return null;
  },
};
