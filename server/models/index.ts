import mongoose, { Schema, Types } from 'mongoose';

const pointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point', required: true },
    coordinates: { type: [Number], required: true }, // [lng, lat]
  },
  { _id: false }
);

// 1. users
const UserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, lowercase: true, trim: true, sparse: true, unique: true },
    phone: { type: String, trim: true, sparse: true, unique: true },
    passwordHash: { type: String, select: false },
    avatarUrl: { type: String, default: '' },
    dateOfBirth: { type: String, default: '' },
    role: {
      type: String,
      enum: ['CUSTOMER', 'RESTAURANT_OWNER', 'DELIVERY_PARTNER', 'SUPER_ADMIN'],
      default: 'CUSTOMER',
      index: true,
    },
    adminSubRole: {
      type: String,
      enum: [
        'SUPER_ADMIN',
        'OPERATIONS_ADMIN',
        'FINANCE_ADMIN',
        'RESTAURANT_MANAGER',
        'DELIVERY_OPS_MANAGER',
        'SUPPORT_AGENT',
        'MARKETING_MANAGER',
        'READ_ONLY_ANALYST',
      ],
      default: 'SUPER_ADMIN',
    },
    isVerified: { type: Boolean, default: false },
    isSuspended: { type: Boolean, default: false },
    banReason: { type: String, default: '' },
    referralCode: { type: String, unique: true, sparse: true },
    referredBy: { type: Types.ObjectId, ref: 'User' },
    loyaltyPoints: { type: Number, default: 0, min: 0 },
    notificationSettings: {
      orderUpdates: { type: Boolean, default: true },
      promotions: { type: Boolean, default: true },
      securityAlerts: { type: Boolean, default: true },
      pushEnabled: { type: Boolean, default: false },
    },
    fcmTokens: { type: [String], default: [] },
    resetTokenHash: { type: String, select: false },
    resetTokenExpiresAt: { type: Date, select: false },
    tokenVersion: { type: Number, default: 0 },
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date },
    termsAcceptedAt: { type: Date },
    privacyAcceptedAt: { type: Date },
    policyVersion: { type: String, default: '2026-01' },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, collection: 'users' }
);

// 2. userAddresses
const UserAddressSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    label: { type: String, enum: ['Home', 'Work', 'Other'], default: 'Home' },
    recipientName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    houseNumber: { type: String, required: true, trim: true },
    apartment: { type: String, trim: true, default: '' },
    floor: { type: String, trim: true, default: '' },
    street: { type: String, required: true, trim: true },
    landmark: { type: String, trim: true, default: '' },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true },
    deliveryInstructions: { type: String, trim: true, default: '' },
    location: { type: pointSchema, required: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'userAddresses' }
);
UserAddressSchema.index({ location: '2dsphere' });
UserAddressSchema.index({ userId: 1, isDefault: -1 });

// 3. restaurants
const RestaurantSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    logoUrl: { type: String, default: '' },
    coverImage: { type: String, default: '' },
    gallery: { type: [String], default: [] },
    cuisines: { type: [String], required: true, index: true },
    category: {
      type: String,
      enum: ['Restaurant', 'Cloud Kitchen', 'Cafe', 'Bakery', 'Street Food'],
      default: 'Restaurant',
    },
    isPureVeg: { type: Boolean, default: false, index: true },
    hasVeg: { type: Boolean, default: true },
    hasNonVeg: { type: Boolean, default: false },
    averageCostForTwo: { type: Number, required: true, min: 50 },
    priceRange: { type: Number, enum: [1, 2, 3, 4], default: 2 },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    avgPrepTimeMins: { type: Number, default: 25, min: 5 },
    deliveryRadiusKm: { type: Number, default: 6, min: 1 },
    deliveryFee: { type: Number, default: 29, min: 0 },
    packagingFee: { type: Number, default: 15, min: 0 },
    minOrderAmount: { type: Number, default: 149, min: 0 },
    contactPhone: { type: String, trim: true, default: '' },
    address: {
      line1: { type: String, required: true },
      landmark: { type: String, default: '' },
      city: { type: String, required: true },
      state: { type: String, required: true },
      pincode: { type: String, required: true },
    },
    location: { type: pointSchema, required: true },
    isOpen: { type: Boolean, default: true, index: true },
    isApproved: { type: Boolean, default: false, index: true },
    approvalStatus: {
      type: String,
      enum: [
        'DRAFT',
        'SUBMITTED',
        'UNDER_REVIEW',
        'DOCUMENTS_REQUIRED',
        'REJECTED',
        'APPROVED',
        'SUSPENDED',
        'DEACTIVATED',
      ],
      default: 'APPROVED',
      index: true,
    },
    approvalRemarks: { type: String, default: '' },
    rejectionReason: { type: String, default: '' },
    approvalHistory: [
      {
        status: String,
        remark: String,
        by: String,
        at: { type: Date, default: Date.now },
      },
    ],
    fssaiLicense: { type: String, default: '' },
    gstNumber: { type: String, default: '' },
    panNumber: { type: String, default: '' },
    bankAccountMasked: { type: String, default: '' },
    holidayDates: { type: [String], default: [] },
    temporaryClosureNote: { type: String, default: '' },
    isBanned: { type: Boolean, default: false, index: true },
    banReason: { type: String, default: '' },
    isFeatured: { type: Boolean, default: false },
    isNewlyLaunched: { type: Boolean, default: false },
    isDemo: { type: Boolean, default: false },
    commissionPercent: { type: Number, default: 18, min: 0, max: 50 },
    offerBanner: { type: String, default: '' },
    ownerId: { type: Types.ObjectId, ref: 'RestaurantOwner' },
    ownerUserId: { type: Types.ObjectId, ref: 'User', index: true },
  },
  { timestamps: true, collection: 'restaurants' }
);
RestaurantSchema.index({ location: '2dsphere' });
RestaurantSchema.index({ isApproved: 1, isOpen: 1, rating: -1 });
RestaurantSchema.index({ name: 'text', cuisines: 'text', description: 'text' });

// 4. restaurantOwners
const RestaurantOwnerSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, unique: true },
    businessName: { type: String, required: true, trim: true },
    fssaiLicense: { type: String, trim: true, default: '' },
    gstNumber: { type: String, trim: true, default: '' },
    bankAccountMasked: { type: String, default: '' },
    verificationStatus: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'],
      default: 'PENDING',
    },
    restaurantIds: [{ type: Types.ObjectId, ref: 'Restaurant' }],
  },
  { timestamps: true, collection: 'restaurantOwners' }
);

// 5. restaurantOperatingHours
const RestaurantOperatingHoursSchema = new Schema(
  {
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    dayOfWeek: { type: Number, required: true, min: 0, max: 6 }, // 0=Sun
    openTime: { type: String, required: true }, // "09:00"
    closeTime: { type: String, required: true }, // "23:00"
    isClosed: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'restaurantOperatingHours' }
);
RestaurantOperatingHoursSchema.index({ restaurantId: 1, dayOfWeek: 1 }, { unique: true });

// 6. foodCategories
const FoodCategorySchema = new Schema(
  {
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'foodCategories' }
);

// 7. foodItems
const FoodItemSchema = new Schema(
  {
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    categoryId: { type: Types.ObjectId, ref: 'FoodCategory', required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    imageUrl: { type: String, default: '' },
    price: { type: Number, required: true, min: 1 },
    discountedPrice: { type: Number, min: 0 },
    isVeg: { type: Boolean, required: true, index: true },
    isBestseller: { type: Boolean, default: false },
    isAvailable: { type: Boolean, default: true, index: true },
    spiceLevel: { type: String, enum: ['Mild', 'Medium', 'Spicy', 'None'], default: 'Medium' },
    prepTimeMins: { type: Number, default: 18 },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
    customizationIds: [{ type: Types.ObjectId, ref: 'FoodCustomization' }],
  },
  { timestamps: true, collection: 'foodItems' }
);
FoodItemSchema.index({ restaurantId: 1, isAvailable: 1, isVeg: 1 });
FoodItemSchema.index({ name: 'text', description: 'text' });

// 8. foodCustomizations
const FoodCustomizationSchema = new Schema(
  {
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    name: { type: String, required: true }, // e.g., "Portion Size", "Add-ons"
    type: { type: String, enum: ['SINGLE', 'MULTI'], default: 'SINGLE' },
    isRequired: { type: Boolean, default: false },
    maxSelect: { type: Number, default: 1 },
    options: [
      {
        label: { type: String, required: true },
        priceDelta: { type: Number, required: true, default: 0 },
        isVeg: { type: Boolean, default: true },
      },
    ],
  },
  { timestamps: true, collection: 'foodCustomizations' }
);

// 9. carts
const CartItemSchema = new Schema(
  {
    itemKey: { type: String, required: true },
    foodItemId: { type: Types.ObjectId, ref: 'FoodItem', required: true },
    name: { type: String, required: true },
    imageUrl: { type: String, default: '' },
    isVeg: { type: Boolean, default: true },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1, max: 50 },
    selectedCustomizations: [
      {
        groupName: String,
        label: String,
        priceDelta: Number,
      },
    ],
    specialInstructions: { type: String, default: '', maxlength: 250 },
  },
  { _id: false }
);

const CartSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', unique: true, sparse: true },
    sessionId: { type: String, unique: true, sparse: true },
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant' },
    items: { type: [CartItemSchema], default: [] },
    couponCode: { type: String, uppercase: true, trim: true },
    orderNote: { type: String, default: '', maxlength: 300 },
  },
  { timestamps: true, collection: 'carts' }
);

// 10. orders (with immutable historical item snapshots)
const OrderSnapshotItemSchema = new Schema(
  {
    foodItemId: { type: Types.ObjectId, ref: 'FoodItem' },
    name: { type: String, required: true },
    isVeg: { type: Boolean, required: true },
    unitPrice: { type: Number, required: true },
    quantity: { type: Number, required: true },
    lineTotal: { type: Number, required: true },
    customizations: [{ groupName: String, label: String, priceDelta: Number }],
    specialInstructions: { type: String, default: '' },
  },
  { _id: false }
);

const OrderSchema = new Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    restaurantSnapshot: {
      name: String,
      slug: String,
      address: String,
      phone: String,
      location: pointSchema,
    },
    deliveryPartnerId: { type: Types.ObjectId, ref: 'DeliveryPartner' },
    fulfillmentType: { type: String, enum: ['DELIVERY', 'TAKEAWAY'], default: 'DELIVERY' },
    status: {
      type: String,
      enum: [
        'PLACED',
        'ACCEPTED',
        'PREPARING',
        'READY',
        'PARTNER_ASSIGNED',
        'PICKED_UP',
        'ON_THE_WAY',
        'DELIVERED',
        'REJECTED',
        'CANCELLED',
        'REFUND_INITIATED',
        'REFUNDED',
      ],
      default: 'PLACED',
      index: true,
    },
    statusHistory: [
      {
        status: String,
        note: String,
        at: { type: Date, default: Date.now },
      },
    ],
    items: { type: [OrderSnapshotItemSchema], required: true },
    addressSnapshot: {
      label: String,
      recipientName: String,
      phone: String,
      fullAddress: String,
      landmark: String,
      deliveryInstructions: String,
      location: pointSchema,
    },
    contactlessDelivery: { type: Boolean, default: false },
    scheduledFor: { type: Date },
    couponCode: { type: String },
    pricing: {
      subtotal: { type: Number, required: true },
      packagingFee: { type: Number, required: true },
      deliveryFee: { type: Number, required: true },
      platformFee: { type: Number, required: true },
      rainFee: { type: Number, default: 0 },
      otherCharges: { type: Number, default: 0 },
      otherChargesLabel: { type: String, default: '' },
      taxAmount: { type: Number, required: true },
      discountAmount: { type: Number, default: 0 },
      grandTotal: { type: Number, required: true },
    },
    paymentMethod: {
      type: String,
      enum: ['RAZORPAY_UPI', 'DIRECT_UPI', 'COD', 'ADMIN_COUPON'],
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'VERIFICATION_PENDING', 'PAID', 'FAILED', 'REFUND_INITIATED', 'REFUNDED'],
      default: 'PENDING',
    },
    paymentMode: { type: String, enum: ['test', 'live'] },
    razorpayOrderId: { type: String, sparse: true, unique: true, trim: true },
    razorpayPaymentId: { type: String, sparse: true, unique: true, trim: true },
    utrReference: { type: String, unique: true, sparse: true, trim: true },
    deliveryOtp: { type: String, select: false },
    deliveryOtpHash: { type: String, select: false },
    etaMinutes: { type: Number, default: 32 },
    cancellationReason: { type: String },
    idempotencyKey: { type: String, unique: true, sparse: true },
  },
  { timestamps: true, collection: 'orders' }
);
OrderSchema.index({ userId: 1, createdAt: -1 });
OrderSchema.index({ restaurantId: 1, status: 1, createdAt: -1 });

// 11. payments
const PaymentSchema = new Schema(
  {
    orderId: { type: Types.ObjectId, ref: 'Order', index: true },
    orderNumber: { type: String, index: true },
    paymentRef: { type: String, sparse: true, unique: true, trim: true },
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    provider: { type: String, enum: ['RAZORPAY', 'DIRECT_UPI', 'COD', 'ADMIN_COUPON'], required: true },
    mode: { type: String, enum: ['test', 'live'], default: 'test' },
    providerOrderId: { type: String, sparse: true, unique: true },
    providerPaymentId: { type: String, sparse: true, unique: true },
    amountPaise: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED'],
      default: 'CREATED',
    },
    method: { type: String },
    vpa: { type: String },
    email: { type: String },
    contact: { type: String },
    verifiedVia: { type: String, enum: ['SIGNATURE', 'WEBHOOK', 'POLL', 'ADMIN'] },
    signatureVerified: { type: Boolean, default: false },
    webhookEventId: { type: String, sparse: true, unique: true },
    rawEventType: { type: String },
    failureReason: { type: String },
  },
  { timestamps: true, collection: 'payments' }
);

// 12. refunds
const RefundSchema = new Schema(
  {
    orderId: { type: Types.ObjectId, ref: 'Order', required: true, index: true },
    paymentId: { type: Types.ObjectId, ref: 'Payment' },
    providerRefundId: { type: String, sparse: true, unique: true },
    orderNumber: { type: String },
    amountPaise: { type: Number, required: true },
    reason: { type: String, required: true },
    status: { type: String, enum: ['INITIATED', 'PROCESSED', 'FAILED'], default: 'INITIATED' },
  },
  { timestamps: true, collection: 'refunds' }
);

// 13. deliveryPartners
const DeliveryPartnerSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, unique: true },
    vehicleType: { type: String, enum: ['BIKE', 'SCOOTER', 'EV', 'CYCLE'], default: 'BIKE' },
    vehicleNumber: { type: String, required: true, trim: true },
    area: { type: String, default: '' },
    dob: { type: String, default: '' },
    residentialAddress: { type: String, default: '' },
    city: { type: String, default: '' },
    pincode: { type: String, default: '' },
    drivingLicenseNumber: { type: String, default: '' },
    panNumber: { type: String, default: '' },
    bankAccountMasked: { type: String, default: '' },
    ifscCode: { type: String, default: '' },
    emergencyContact: { type: String, default: '' },
    documents: [{ docType: String, url: String, verified: Boolean, expiresAt: String }],
    verificationStatus: {
      type: String,
      enum: [
        'REGISTRATION_STARTED',
        'SUBMITTED',
        'UNDER_REVIEW',
        'DOCUMENTS_PENDING',
        'PENDING',
        'VERIFIED',
        'APPROVED',
        'ACTIVE',
        'REJECTED',
        'SUSPENDED',
        'DEACTIVATED',
      ],
      default: 'PENDING',
    },
    approvalRemarks: { type: String, default: '' },
    approvalHistory: [
      {
        status: String,
        remark: String,
        by: String,
        at: { type: Date, default: Date.now },
      },
    ],
    banReason: { type: String, default: '' },
    isOnline: { type: Boolean, default: false, index: true },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    completedDeliveries: { type: Number, default: 0 },
    earningsBalance: { type: Number, default: 0 },
    incentivesBalance: { type: Number, default: 0 },
    penaltiesBalance: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'deliveryPartners' }
);

// 14. deliveryAssignments
const DeliveryAssignmentSchema = new Schema(
  {
    orderId: { type: Types.ObjectId, ref: 'Order', required: true, index: true },
    partnerId: { type: Types.ObjectId, ref: 'DeliveryPartner', required: true, index: true },
    status: {
      type: String,
      enum: ['OFFERED', 'ACCEPTED', 'REJECTED', 'PICKED_UP', 'DELIVERED', 'EXPIRED'],
      default: 'OFFERED',
    },
    payoutAmount: { type: Number, default: 0 },
    acceptedAt: Date,
    pickedUpAt: Date,
    deliveredAt: Date,
  },
  { timestamps: true, collection: 'deliveryAssignments' }
);

// 15. deliveryLocations (live partner GPS only — no fake coords)
const DeliveryLocationSchema = new Schema(
  {
    partnerId: { type: Types.ObjectId, ref: 'DeliveryPartner', required: true, index: true },
    orderId: { type: Types.ObjectId, ref: 'Order', index: true },
    location: { type: pointSchema, required: true },
    heading: Number,
    speedKmh: Number,
    accuracyMeters: Number,
    recordedAt: { type: Date, default: Date.now, index: { expires: 86400 } }, // 24h TTL
  },
  { collection: 'deliveryLocations' }
);
DeliveryLocationSchema.index({ location: '2dsphere' });

// 16. coupons
const CouponSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    discountType: { type: String, enum: ['PERCENTAGE', 'FIXED', 'FREE_DELIVERY'], required: true },
    discountValue: { type: Number, required: true, min: 0 },
    minOrderAmount: { type: Number, default: 0 },
    maxDiscountAmount: { type: Number, default: 0 },
    firstOrderOnly: { type: Boolean, default: false },
    adminOnly: { type: Boolean, default: false },
    waiveAllFees: { type: Boolean, default: false },
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant' },
    usageLimit: { type: Number, default: 10000 },
    usedCount: { type: Number, default: 0 },
    validFrom: { type: Date, required: true },
    validUntil: { type: Date, required: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: 'coupons' }
);

// 17. reviews (verified orders only)
const ReviewSchema = new Schema(
  {
    orderId: { type: Types.ObjectId, ref: 'Order', required: true, unique: true },
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    restaurantRating: { type: Number, required: true, min: 1, max: 5 },
    deliveryRating: { type: Number, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 1000, default: '' },
    photos: { type: [String], default: [] },
    helpfulVotes: { type: Number, default: 0 },
    restaurantReply: { type: String, default: '' },
    isVerifiedPurchase: { type: Boolean, default: true },
    isModeratedHidden: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'reviews' }
);

// 18. favorites
const FavoriteSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    targetType: { type: String, enum: ['RESTAURANT', 'DISH'], required: true },
    targetId: { type: Types.ObjectId, required: true },
  },
  { timestamps: true, collection: 'favorites' }
);
FavoriteSchema.index({ userId: 1, targetType: 1, targetId: 1 }, { unique: true });

// 19. notifications
const NotificationSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    type: {
      type: String,
      enum: ['ORDER', 'PAYMENT', 'PROMO', 'SECURITY', 'SYSTEM'],
      default: 'ORDER',
    },
    isRead: { type: Boolean, default: false },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: 'notifications' }
);

// 20. referrals
const ReferralSchema = new Schema(
  {
    referrerId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    refereeId: { type: Types.ObjectId, ref: 'User', required: true, unique: true },
    codeUsed: { type: String, required: true },
    rewardStatus: { type: String, enum: ['PENDING', 'CREDITED'], default: 'PENDING' },
    rewardPoints: { type: Number, default: 100 },
  },
  { timestamps: true, collection: 'referrals' }
);

// 21. loyaltyTransactions
const LoyaltyTransactionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    orderId: { type: Types.ObjectId, ref: 'Order' },
    type: { type: String, enum: ['EARN', 'REDEEM', 'REFERRAL', 'ADJUSTMENT'], required: true },
    points: { type: Number, required: true },
    description: { type: String, required: true },
  },
  { timestamps: true, collection: 'loyaltyTransactions' }
);

// 22. restaurantPayouts
const RestaurantPayoutSchema = new Schema(
  {
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    grossAmount: { type: Number, required: true },
    commissionAmount: { type: Number, required: true },
    netAmount: { type: Number, required: true },
    status: { type: String, enum: ['PENDING', 'PROCESSING', 'SETTLED'], default: 'PENDING' },
    referenceId: { type: String },
  },
  { timestamps: true, collection: 'restaurantPayouts' }
);

// 23. platformCommissions
const PlatformCommissionSchema = new Schema(
  {
    orderId: { type: Types.ObjectId, ref: 'Order', required: true, unique: true },
    restaurantId: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    orderSubtotal: { type: Number, required: true },
    commissionPercent: { type: Number, required: true },
    commissionAmount: { type: Number, required: true },
  },
  { timestamps: true, collection: 'platformCommissions' }
);

// 24. supportTickets
const SupportTicketSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    orderId: { type: Types.ObjectId, ref: 'Order' },
    orderNumber: { type: String, default: '' },
    reporterRole: {
      type: String,
      enum: ['USER', 'RESTAURANT', 'DELIVERY'],
      default: 'USER',
      index: true,
    },
    reporterName: { type: String, default: '' },
    reporterContact: { type: String, default: '' },
    subject: { type: String, required: true },
    description: { type: String, required: true },
    category: {
      type: String,
      enum: ['ORDER_ISSUE', 'PAYMENT', 'REFUND', 'ACCOUNT', 'PARTNER_ONBOARDING', 'FOOD_QUALITY', 'DELIVERY_DELAY', 'APP_ISSUE'],
      default: 'ORDER_ISSUE',
    },
    status: { type: String, enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'], default: 'OPEN' },
    priority: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'], default: 'MEDIUM' },
    assignedTo: { type: String, default: '' },
    escalated: { type: Boolean, default: false },
    adminNote: { type: String, default: '' },
  },
  { timestamps: true, collection: 'supportTickets' }
);

// 25. auditLogs
const AuditLogSchema = new Schema(
  {
    actorId: { type: Types.ObjectId, ref: 'User' },
    actorRole: { type: String },
    action: { type: String, required: true, index: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String },
    details: { type: Schema.Types.Mixed, default: {} },
    ipAddress: { type: String },
  },
  { timestamps: true, collection: 'auditLogs' }
);

// 26. partnerInquiries (restaurant & delivery onboarding)
const PartnerInquirySchema = new Schema(
  {
    type: { type: String, enum: ['RESTAURANT', 'DELIVERY'], required: true },
    name: { type: String, required: true, trim: true },
    businessName: { type: String, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    area: { type: String, required: true, trim: true },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' },
  },
  { timestamps: true, collection: 'partnerInquiries' }
);

// 27. platformSettings (singleton dynamic fee & commission configuration)
const PlatformSettingsSchema = new Schema(
  {
    key: { type: String, default: 'default', unique: true },
    defaultCommissionPercent: { type: Number, default: 18, min: 0, max: 50 },
    platformFeeFixed: { type: Number, default: 7, min: 0, max: 200 },
    platformFeePercent: { type: Number, default: 0, min: 0, max: 25 },
    gstPercent: { type: Number, default: 5, min: 0, max: 28 },
    baseDeliveryFee: { type: Number, default: 29, min: 0, max: 200 },
    perKmDeliveryFee: { type: Number, default: 8, min: 0, max: 100 },
    freeDeliveryThreshold: { type: Number, default: 499, min: 0, max: 10000 },
    rainModeEnabled: { type: Boolean, default: false },
    rainFee: { type: Number, default: 20, min: 0, max: 200 },
    otherChargesEnabled: { type: Boolean, default: false },
    otherChargesLabel: { type: String, default: 'Handling / Surge fee', maxlength: 60 },
    otherChargesAmount: { type: Number, default: 0, min: 0, max: 500 },
    deliveryPartnerPayoutMin: { type: Number, default: 30, min: 0, max: 500 },
    codEnabled: { type: Boolean, default: false },
    codMaxOrderAmount: { type: Number, default: 1500, min: 0, max: 50000 },
    updatedBy: { type: String, default: '' },
  },
  { timestamps: true, collection: 'platformSettings' }
);

// 28. financialLedger (immutable append-only double-entry audit log — never mutate or delete)
const FinancialLedgerSchema = new Schema(
  {
    orderId: { type: Types.ObjectId, ref: 'Order', index: true },
    orderNumber: { type: String, default: '', index: true },
    type: {
      type: String,
      enum: [
        'CUSTOMER_PAYMENT_VERIFIED',
        'PLATFORM_COMMISSION',
        'PLATFORM_FEE',
        'DELIVERY_EARNING',
        'DELIVERY_INCENTIVE',
        'DELIVERY_PENALTY',
        'COD_COLLECTED',
        'REFUND_INITIATED',
        'REFUND_PROCESSED',
        'RESTAURANT_PAYOUT',
        'MANUAL_ADJUSTMENT',
      ],
      required: true,
      index: true,
    },
    direction: { type: String, enum: ['CREDIT', 'DEBIT'], required: true },
    amountPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    reference: { type: String, default: '' },
    note: { type: String, required: true, maxlength: 400 },
    actorId: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'financialLedger' }
);

// 29. deliveryZones (city, pincode & surge/fee rules)
const DeliveryZoneSchema = new Schema(
  {
    city: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, unique: true, trim: true },
    areaName: { type: String, required: true, trim: true },
    baseDeliveryFee: { type: Number, default: 29, min: 0 },
    perKmFee: { type: Number, default: 8, min: 0 },
    surgeFee: { type: Number, default: 0, min: 0 },
    maxDistanceKm: { type: Number, default: 8, min: 1 },
    etaMins: { type: Number, default: 35, min: 10 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: 'deliveryZones' }
);

// 30. platformContent (CMS: policies, FAQ, contact, banners)
const PlatformContentSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, default: '' },
    updatedBy: { type: String, default: 'system' },
  },
  { timestamps: true, collection: 'platformContent' }
);

export const Models = {
  User: mongoose.models.User || mongoose.model('User', UserSchema),
  UserAddress: mongoose.models.UserAddress || mongoose.model('UserAddress', UserAddressSchema),
  Restaurant: mongoose.models.Restaurant || mongoose.model('Restaurant', RestaurantSchema),
  RestaurantOwner:
    mongoose.models.RestaurantOwner || mongoose.model('RestaurantOwner', RestaurantOwnerSchema),
  RestaurantOperatingHours:
    mongoose.models.RestaurantOperatingHours ||
    mongoose.model('RestaurantOperatingHours', RestaurantOperatingHoursSchema),
  FoodCategory: mongoose.models.FoodCategory || mongoose.model('FoodCategory', FoodCategorySchema),
  FoodItem: mongoose.models.FoodItem || mongoose.model('FoodItem', FoodItemSchema),
  FoodCustomization:
    mongoose.models.FoodCustomization ||
    mongoose.model('FoodCustomization', FoodCustomizationSchema),
  Cart: mongoose.models.Cart || mongoose.model('Cart', CartSchema),
  Order: mongoose.models.Order || mongoose.model('Order', OrderSchema),
  Payment: mongoose.models.Payment || mongoose.model('Payment', PaymentSchema),
  Refund: mongoose.models.Refund || mongoose.model('Refund', RefundSchema),
  DeliveryPartner:
    mongoose.models.DeliveryPartner || mongoose.model('DeliveryPartner', DeliveryPartnerSchema),
  DeliveryAssignment:
    mongoose.models.DeliveryAssignment ||
    mongoose.model('DeliveryAssignment', DeliveryAssignmentSchema),
  DeliveryLocation:
    mongoose.models.DeliveryLocation || mongoose.model('DeliveryLocation', DeliveryLocationSchema),
  Coupon: mongoose.models.Coupon || mongoose.model('Coupon', CouponSchema),
  Review: mongoose.models.Review || mongoose.model('Review', ReviewSchema),
  Favorite: mongoose.models.Favorite || mongoose.model('Favorite', FavoriteSchema),
  Notification: mongoose.models.Notification || mongoose.model('Notification', NotificationSchema),
  Referral: mongoose.models.Referral || mongoose.model('Referral', ReferralSchema),
  LoyaltyTransaction:
    mongoose.models.LoyaltyTransaction ||
    mongoose.model('LoyaltyTransaction', LoyaltyTransactionSchema),
  RestaurantPayout:
    mongoose.models.RestaurantPayout || mongoose.model('RestaurantPayout', RestaurantPayoutSchema),
  PlatformCommission:
    mongoose.models.PlatformCommission ||
    mongoose.model('PlatformCommission', PlatformCommissionSchema),
  SupportTicket:
    mongoose.models.SupportTicket || mongoose.model('SupportTicket', SupportTicketSchema),
  AuditLog: mongoose.models.AuditLog || mongoose.model('AuditLog', AuditLogSchema),
  PartnerInquiry:
    mongoose.models.PartnerInquiry || mongoose.model('PartnerInquiry', PartnerInquirySchema),
  PlatformSettings:
    mongoose.models.PlatformSettings || mongoose.model('PlatformSettings', PlatformSettingsSchema),
  FinancialLedger:
    mongoose.models.FinancialLedger || mongoose.model('FinancialLedger', FinancialLedgerSchema),
  DeliveryZone:
    mongoose.models.DeliveryZone || mongoose.model('DeliveryZone', DeliveryZoneSchema),
  PlatformContent:
    mongoose.models.PlatformContent || mongoose.model('PlatformContent', PlatformContentSchema),
};

export const COLLECTION_NAMES = [
  'users',
  'userAddresses',
  'restaurants',
  'restaurantOwners',
  'restaurantOperatingHours',
  'foodCategories',
  'foodItems',
  'foodCustomizations',
  'carts',
  'orders',
  'payments',
  'refunds',
  'deliveryPartners',
  'deliveryAssignments',
  'deliveryLocations',
  'coupons',
  'reviews',
  'favorites',
  'notifications',
  'referrals',
  'loyaltyTransactions',
  'restaurantPayouts',
  'platformCommissions',
  'supportTickets',
  'auditLogs',
  'platformSettings',
  'financialLedger',
  'deliveryZones',
  'platformContent',
];
