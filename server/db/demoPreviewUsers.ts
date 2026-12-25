import { APP_CONFIG } from '../config.ts';
import { getMongoStatus } from './connect.ts';
import { Models } from '../models/index.ts';
import { DEMO_RESTAURANTS } from './seedData.ts';
import { mem, type StoredOrder, type StoredUser } from './store.ts';
import { DeliveryPortalStore } from './deliveryPortalStore.ts';
import { hashOtp } from '../utils/auth.ts';

export type DemoAccountKey = 'CUSTOMER' | 'RESTAURANT_OWNER' | 'DELIVERY_PARTNER';

export interface DemoAccountDescriptor {
  key: DemoAccountKey;
  label: string;
  subtitle: string;
  name: string;
  email: string;
  redirectTo: string;
}

export const DEMO_ACCOUNT_CATALOG: DemoAccountDescriptor[] = [
  {
    key: 'CUSTOMER',
    label: 'Customer',
    subtitle: 'Browse, order, track live OTP & saved address',
    name: 'Aarav Sharma (Demo)',
    email: 'customer.demo@khaoji.local',
    redirectTo: '/',
  },
  {
    key: 'RESTAURANT_OWNER',
    label: 'Restaurant Owner',
    subtitle: 'Orders, KDS, menu, analytics, profile & offers',
    name: 'Priya Verma (Demo)',
    email: 'owner.demo@khaoji.local',
    redirectTo: '/restaurant-dashboard',
  },
  {
    key: 'DELIVERY_PARTNER',
    label: 'Delivery Partner',
    subtitle: 'Requests, active drop, map, wallet & incentives',
    name: 'Rohan Singh (Demo)',
    email: 'rider.demo@khaoji.local',
    redirectTo: '/delivery-dashboard',
  },
];

const DEMO_IDS = {
  CUSTOMER: 'demo-user-customer',
  RESTAURANT_OWNER: 'demo-user-restaurant',
  DELIVERY_PARTNER: 'demo-user-delivery',
};

/**
 * Enabled by default so deployed preview links also show the 3 non-admin demo accounts.
 * Set env DISABLE_DEMO_ACCOUNTS=true to disable them in production.
 */
export function areDemoAccountsEnabled(): boolean {
  return String(process.env.DISABLE_DEMO_ACCOUNTS || '').toLowerCase() !== 'true';
}

function ensureMemUser(user: StoredUser): StoredUser {
  const existing = mem.users.find((u) => u.id === user.id);
  if (existing) return existing;
  mem.users.push(user);
  return user;
}

function seedRiderPortalProfile(userId: string, name: string) {
  const existingProfile = DeliveryPortalStore.getProfile(userId);
  if (!existingProfile.vehicleNumber) {
    DeliveryPortalStore.updateProfile(userId, {
      fullName: name,
      dob: '1997-04-12',
      gender: 'MALE',
      emergencyContactName: 'Sunita Singh',
      emergencyContact: '9876543299',
      residentialAddress: '14 Civil Lines, Near Main Chowk',
      city: APP_CONFIG.cityName,
      pincode: '335701',
      aadhaarMasked: '4821',
      panNumber: 'ABCDE1234F',
      drivingLicenseNumber: 'RJ1320190045678',
      drivingLicenseExpiry: '2030-05-31',
      vehicleType: 'MOTORCYCLE',
      vehicleModel: 'Honda Shine SP 125',
      vehicleNumber: 'RJ13SB4421',
      insuranceExpiry: '2027-08-15',
      pollutionCertExpiry: '2027-02-28',
      bankHolderName: 'Rohan Singh',
      bankName: 'State Bank of India',
      bankAccountMasked: '55129044',
      ifscCode: 'SBIN0001234',
      upiId: 'rohan.rider@upi',
      agreementAccepted: true,
      availabilityMode: 'ONLINE',
      preferredStartTime: '11:00',
      preferredEndTime: '22:00',
      preferredZones: ['Main Market & Central Area', 'Station Road'],
    });
    DeliveryPortalStore.updateProfile(userId, { sensitiveChangePendingVerification: false });
    DeliveryPortalStore.setAvailability(userId, 'ONLINE');
    DeliveryPortalStore.completeTrainingModule(userId, 'accept_orders');
    DeliveryPortalStore.completeTrainingModule(userId, 'collect_orders');
    DeliveryPortalStore.completeTrainingModule(userId, 'verify_pickups');
  }
}

function buildSampleOrdersMeta(now: number, restLng: number, restLat: number) {
  const addrSnap = (offset = 0.014) => ({
    label: 'Home',
    recipientName: 'Aarav Sharma',
    phone: '9876543210',
    fullAddress: `42 Shanti Enclave, Station Road, ${APP_CONFIG.cityName}`,
    landmark: 'Opposite Central Park',
    deliveryInstructions: 'Ring bell once.',
    location: { type: 'Point' as const, coordinates: [restLng + offset, restLat + offset * 0.8] as [number, number] },
  });

  return [
    {
      orderNumber: 'KJ-DEMO-101',
      status: 'PLACED',
      assignRider: false,
      otp: undefined as string | undefined,
      offset: 0.012,
      paymentMethod: 'DIRECT_UPI' as const,
      paymentStatus: 'PAID',
      createdAgoMs: 3 * 60_000,
      updatedAgoMs: 3 * 60_000,
      item: { name: 'Paneer Butter Masala Thali', unitPrice: 280, quantity: 1, lineTotal: 280, isVeg: true },
      pricing: { subtotal: 300, packagingFee: 20, deliveryFee: 35, platformFee: 5, taxAmount: 15, discountAmount: 0, grandTotal: 375 },
      addrSnap: addrSnap(0.012),
    },
    {
      orderNumber: 'KJ-DEMO-102',
      status: 'PREPARING',
      assignRider: false,
      otp: undefined as string | undefined,
      offset: 0.018,
      paymentMethod: 'DIRECT_UPI' as const,
      paymentStatus: 'PAID',
      createdAgoMs: 14 * 60_000,
      updatedAgoMs: 9 * 60_000,
      item: { name: 'Dal Makhani & Jeera Rice', unitPrice: 240, quantity: 2, lineTotal: 480, isVeg: true },
      pricing: { subtotal: 480, packagingFee: 25, deliveryFee: 40, platformFee: 5, taxAmount: 24, discountAmount: 0, grandTotal: 574 },
      addrSnap: addrSnap(0.018),
    },
    {
      orderNumber: 'KJ-DEMO-103',
      status: 'READY',
      assignRider: false,
      otp: undefined as string | undefined,
      offset: 0.016,
      paymentMethod: 'COD' as const,
      paymentStatus: 'PENDING',
      createdAgoMs: 22 * 60_000,
      updatedAgoMs: 2 * 60_000,
      item: { name: 'Tandoori Platter', unitPrice: 360, quantity: 1, lineTotal: 360, isVeg: true },
      pricing: { subtotal: 360, packagingFee: 20, deliveryFee: 45, platformFee: 5, taxAmount: 18, discountAmount: 0, grandTotal: 448 },
      addrSnap: addrSnap(0.016),
    },
    {
      orderNumber: 'KJ-DEMO-104',
      status: 'ON_THE_WAY',
      assignRider: true,
      otp: '4821',
      offset: 0.022,
      paymentMethod: 'DIRECT_UPI' as const,
      paymentStatus: 'PAID',
      createdAgoMs: 28 * 60_000,
      updatedAgoMs: 5 * 60_000,
      item: { name: 'Amritsari Kulcha Combo', unitPrice: 220, quantity: 2, lineTotal: 440, isVeg: true },
      pricing: { subtotal: 440, packagingFee: 20, deliveryFee: 50, platformFee: 5, taxAmount: 22, discountAmount: 40, grandTotal: 497 },
      addrSnap: addrSnap(0.022),
    },
    {
      orderNumber: 'KJ-DEMO-105',
      status: 'DELIVERED',
      assignRider: true,
      otp: undefined as string | undefined,
      offset: 0.015,
      paymentMethod: 'DIRECT_UPI' as const,
      paymentStatus: 'PAID',
      createdAgoMs: 3 * 3600_000,
      updatedAgoMs: 2.5 * 3600_000,
      item: { name: 'Kadhai Paneer & 3 Roti', unitPrice: 260, quantity: 2, lineTotal: 520, isVeg: true },
      pricing: { subtotal: 520, packagingFee: 20, deliveryFee: 45, platformFee: 5, taxAmount: 26, discountAmount: 0, grandTotal: 616 },
      addrSnap: addrSnap(0.015),
    },
    {
      orderNumber: 'KJ-DEMO-106',
      status: 'DELIVERED',
      assignRider: true,
      otp: undefined as string | undefined,
      offset: 0.02,
      paymentMethod: 'DIRECT_UPI' as const,
      paymentStatus: 'PAID',
      createdAgoMs: 26 * 3600_000,
      updatedAgoMs: 25.5 * 3600_000,
      item: { name: 'Family North Indian Feast', unitPrice: 680, quantity: 1, lineTotal: 680, isVeg: true },
      pricing: { subtotal: 680, packagingFee: 30, deliveryFee: 55, platformFee: 5, taxAmount: 34, discountAmount: 50, grandTotal: 754 },
      addrSnap: addrSnap(0.02),
    },
  ].map((row) => ({ ...row, createdAt: new Date(now - row.createdAgoMs), updatedAt: new Date(now - row.updatedAgoMs) }));
}

function ensureInMemoryDemoUsers(roleKey: DemoAccountKey): StoredUser {
  const nowIso = new Date().toISOString();
  const customer = ensureMemUser({
    id: DEMO_IDS.CUSTOMER,
    name: 'Aarav Sharma (Demo)',
    email: 'customer.demo@khaoji.local',
    phone: '9876543210',
    role: 'CUSTOMER',
    isVerified: true,
    referralCode: 'KJDEMO01',
    loyaltyPoints: 240,
    notificationSettings: { orderUpdates: true, promotions: true, securityAlerts: true, pushEnabled: true },
    createdAt: nowIso,
  });
  const owner = ensureMemUser({
    id: DEMO_IDS.RESTAURANT_OWNER,
    name: 'Priya Verma (Demo)',
    email: 'owner.demo@khaoji.local',
    phone: '9876543211',
    role: 'RESTAURANT_OWNER',
    isVerified: true,
    referralCode: 'KJOWNR01',
    loyaltyPoints: 0,
    notificationSettings: { orderUpdates: true, promotions: false, securityAlerts: true, pushEnabled: true },
    createdAt: nowIso,
  });
  const rider = ensureMemUser({
    id: DEMO_IDS.DELIVERY_PARTNER,
    name: 'Rohan Singh (Demo)',
    email: 'rider.demo@khaoji.local',
    phone: '9876543212',
    role: 'DELIVERY_PARTNER',
    isVerified: true,
    referralCode: 'KJRD0001',
    loyaltyPoints: 0,
    notificationSettings: { orderUpdates: true, promotions: false, securityAlerts: true, pushEnabled: true },
    createdAt: nowIso,
  });

  const primaryRest = DEMO_RESTAURANTS[0];
  if (primaryRest) {
    primaryRest.ownerUserId = owner.id;
    primaryRest.isApproved = true;
    primaryRest.isOpen = true;
  }
  if (mem.partnerOnline[rider.id] === undefined) mem.partnerOnline[rider.id] = true;
  seedRiderPortalProfile(rider.id, rider.name);

  if (!mem.addresses.some((a) => a.userId === customer.id)) {
    const [lng, lat] = primaryRest
      ? primaryRest.location.coordinates
      : [APP_CONFIG.defaultCenter.lng, APP_CONFIG.defaultCenter.lat];
    mem.addresses.push({
      id: 'demo-addr-01',
      userId: customer.id,
      label: 'Home',
      recipientName: 'Aarav Sharma',
      phone: '9876543210',
      houseNumber: '42',
      apartment: 'Shanti Enclave',
      floor: '2nd Floor',
      street: 'Station Road',
      landmark: 'Opposite Central Park',
      city: APP_CONFIG.cityName,
      state: APP_CONFIG.stateName,
      pincode: '335701',
      deliveryInstructions: 'Call at gate, leave with security if unanswered.',
      location: { type: 'Point', coordinates: [lng + 0.015, lat + 0.012] },
      isDefault: true,
    });
  }

  if (primaryRest && !mem.orders.some((o) => o.orderNumber.startsWith('KJ-DEMO-'))) {
    const [rLng, rLat] = primaryRest.location.coordinates;
    const now = Date.now();
    const restSnap = {
      name: primaryRest.name,
      slug: primaryRest.slug,
      address: `${primaryRest.address.line1}, ${primaryRest.address.city}`,
      phone: primaryRest.contactPhone || '9876540001',
      location: primaryRest.location,
    };
    const meta = buildSampleOrdersMeta(now, rLng, rLat);
    const sampleOrders: StoredOrder[] = meta.map((m, idx) => ({
      id: `demo-ord-0${idx + 1}`,
      orderNumber: m.orderNumber,
      userId: customer.id,
      restaurantId: primaryRest.id,
      restaurantSnapshot: restSnap,
      fulfillmentType: 'DELIVERY',
      status: m.status,
      deliveryPartnerUserId: m.assignRider ? rider.id : undefined,
      deliveryOtp: m.otp,
      deliveryOtpHash: m.otp ? hashOtp(m.otp) : undefined,
      statusHistory: [{ status: m.status, note: `Demo sample order (${m.status.toLowerCase()})`, at: m.updatedAt.toISOString() }],
      items: [
        {
          foodItemId: `demo-item-${idx + 1}`,
          name: m.item.name,
          isVeg: m.item.isVeg,
          unitPrice: m.item.unitPrice,
          quantity: m.item.quantity,
          lineTotal: m.item.lineTotal,
          customizations: [],
          specialInstructions: '',
        },
      ],
      addressSnapshot: m.addrSnap,
      contactlessDelivery: m.orderNumber === 'KJ-DEMO-102',
      pricing: m.pricing,
      paymentMethod: m.paymentMethod,
      paymentStatus: m.paymentStatus,
      etaMinutes: 25,
      deliveryLocation: m.status === 'ON_THE_WAY' ? { lat: rLat + 0.008, lng: rLng + 0.009, updatedAt: nowIso } : undefined,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    }));
    mem.orders.unshift(...sampleOrders);

    DeliveryPortalStore.updateCheckpoint('demo-ord-04', rider.id, {
      reachedRestaurantAt: new Date(now - 10 * 60_000).toISOString(),
      pickupVerifiedAt: new Date(now - 8 * 60_000).toISOString(),
      packagesConfirmed: 2,
      pickupQrVerified: true,
      outForDeliveryAt: new Date(now - 5 * 60_000).toISOString(),
      distanceKm: 2.8,
    });
    DeliveryPortalStore.updateCheckpoint('demo-ord-05', rider.id, { distanceKm: 2.2, durationMins: 24 });
    DeliveryPortalStore.updateCheckpoint('demo-ord-06', rider.id, { distanceKm: 3.1, durationMins: 29 });

    mem.reviews.unshift(
      {
        id: 'demo-rev-01',
        orderId: 'demo-ord-05',
        userId: customer.id,
        userName: 'Aarav Sharma',
        restaurantId: primaryRest.id,
        restaurantRating: 5,
        deliveryRating: 5,
        comment: 'Hot rotis, rich gravy, and super quick handover!',
        helpfulVotes: 2,
        isVerifiedPurchase: true,
        createdAt: new Date(now - 2 * 3600_000).toISOString(),
      },
      {
        id: 'demo-rev-02',
        orderId: 'demo-ord-06',
        userId: customer.id,
        userName: 'Aarav Sharma',
        restaurantId: primaryRest.id,
        restaurantRating: 4,
        deliveryRating: 5,
        comment: 'Great packaging and friendly delivery partner.',
        helpfulVotes: 1,
        isVerifiedPurchase: true,
        createdAt: new Date(now - 25 * 3600_000).toISOString(),
      }
    );
  }

  if (roleKey === 'CUSTOMER') return customer;
  if (roleKey === 'RESTAURANT_OWNER') return owner;
  return rider;
}

function normalizeMongoUser(doc: any): StoredUser {
  return {
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    phone: doc.phone,
    role: doc.role,
    isVerified: Boolean(doc.isVerified),
    isSuspended: Boolean(doc.isSuspended),
    tokenVersion: Number(doc.tokenVersion || 0),
    referralCode: doc.referralCode || 'KJDEMO00',
    loyaltyPoints: Number(doc.loyaltyPoints || 0),
    notificationSettings: doc.notificationSettings || {
      orderUpdates: true,
      promotions: true,
      securityAlerts: true,
      pushEnabled: false,
    },
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

async function upsertMongoDemoUser(spec: {
  email: string;
  phone: string;
  name: string;
  role: DemoAccountKey;
  referralCode: string;
  loyaltyPoints: number;
}): Promise<any> {
  let doc: any = await Models.User.findOne({ email: spec.email });
  if (!doc) {
    doc = await Models.User.create({
      name: spec.name,
      email: spec.email,
      phone: spec.phone,
      role: spec.role,
      isVerified: true,
      isSuspended: false,
      referralCode: spec.referralCode,
      loyaltyPoints: spec.loyaltyPoints,
      policyVersion: '2026-01',
      termsAcceptedAt: new Date(),
      privacyAcceptedAt: new Date(),
    });
  } else if (doc.role !== spec.role || !doc.isVerified) {
    doc.role = spec.role;
    doc.isVerified = true;
    await doc.save();
  }
  return doc;
}

async function ensureMongoDemoUsers(roleKey: DemoAccountKey): Promise<StoredUser> {
  const [customerDoc, ownerDoc, riderDoc] = await Promise.all([
    upsertMongoDemoUser({
      email: 'customer.demo@khaoji.local',
      phone: '9876543210',
      name: 'Aarav Sharma (Demo)',
      role: 'CUSTOMER',
      referralCode: 'KJDEMO01',
      loyaltyPoints: 240,
    }),
    upsertMongoDemoUser({
      email: 'owner.demo@khaoji.local',
      phone: '9876543211',
      name: 'Priya Verma (Demo)',
      role: 'RESTAURANT_OWNER',
      referralCode: 'KJOWNR01',
      loyaltyPoints: 0,
    }),
    upsertMongoDemoUser({
      email: 'rider.demo@khaoji.local',
      phone: '9876543212',
      name: 'Rohan Singh (Demo)',
      role: 'DELIVERY_PARTNER',
      referralCode: 'KJRD0001',
      loyaltyPoints: 0,
    }),
  ]);

  // Ensure delivery partner record exists & is online/verified
  const riderPartnerDoc: any = await Models.DeliveryPartner.findOneAndUpdate(
    { userId: riderDoc._id },
    {
      $setOnInsert: {
        userId: riderDoc._id,
        vehicleType: 'BIKE',
        vehicleNumber: 'RJ13SB4421',
        area: 'Main Market & Central Area',
        verificationStatus: 'VERIFIED',
        isOnline: true,
        city: APP_CONFIG.cityName,
        pincode: '335701',
        drivingLicenseNumber: 'RJ1320190045678',
        panNumber: 'ABCDE1234F',
        bankAccountMasked: 'XXXX9044',
        ifscCode: 'SBIN0001234',
        emergencyContact: '9876543299',
      },
    },
    { upsert: true, new: true }
  );
  seedRiderPortalProfile(String(riderDoc._id), riderDoc.name);

  // Ensure at least one restaurant is linked to demo owner
  let primaryRest: any = await Models.Restaurant.findOne({ ownerUserId: ownerDoc._id });
  if (!primaryRest) {
    primaryRest = await Models.Restaurant.findOne({ slug: 'demo-tandoor-handi-kitchen' });
  }
  if (!primaryRest) {
    primaryRest = await Models.Restaurant.findOne({ isApproved: true });
  }
  if (!primaryRest && DEMO_RESTAURANTS[0]) {
    const seed = DEMO_RESTAURANTS[0];
    primaryRest = await Models.Restaurant.create({
      slug: 'demo-tandoor-handi-kitchen',
      name: seed.name,
      description: seed.description,
      coverImage: seed.coverImage,
      cuisines: seed.cuisines,
      category: seed.category,
      isPureVeg: seed.isPureVeg,
      hasVeg: seed.hasVeg,
      hasNonVeg: seed.hasNonVeg,
      averageCostForTwo: seed.averageCostForTwo,
      address: seed.address,
      location: seed.location,
      isOpen: true,
      isApproved: true,
      approvalStatus: 'APPROVED',
      isDemo: true,
      ownerUserId: ownerDoc._id,
    });
  } else if (primaryRest && String(primaryRest.ownerUserId || '') !== String(ownerDoc._id)) {
    primaryRest.ownerUserId = ownerDoc._id;
    primaryRest.isApproved = true;
    await primaryRest.save();
  }

  // Ensure demo customer has a saved address
  const existingAddr = await Models.UserAddress.findOne({ userId: customerDoc._id });
  if (!existingAddr && primaryRest?.location?.coordinates) {
    const [lng, lat] = primaryRest.location.coordinates;
    await Models.UserAddress.create({
      userId: customerDoc._id,
      label: 'Home',
      recipientName: 'Aarav Sharma',
      phone: '9876543210',
      houseNumber: '42',
      apartment: 'Shanti Enclave',
      floor: '2nd Floor',
      street: 'Station Road',
      landmark: 'Opposite Central Park',
      city: APP_CONFIG.cityName,
      state: APP_CONFIG.stateName,
      pincode: '335701',
      deliveryInstructions: 'Call at gate.',
      location: { type: 'Point', coordinates: [lng + 0.015, lat + 0.012] },
      isDefault: true,
    });
  }

  // Seed sample orders into MongoDB once (if none of KJ-DEMO-* exist)
  if (primaryRest) {
    const existingDemoOrd = await Models.Order.findOne({ orderNumber: 'KJ-DEMO-101' }).lean();
    if (!existingDemoOrd) {
      const [rLng, rLat] = primaryRest.location?.coordinates || [APP_CONFIG.defaultCenter.lng, APP_CONFIG.defaultCenter.lat];
      const meta = buildSampleOrdersMeta(Date.now(), rLng, rLat);
      for (const m of meta) {
        try {
          await Models.Order.create({
            orderNumber: m.orderNumber,
            userId: customerDoc._id,
            restaurantId: primaryRest._id,
            restaurantSnapshot: {
              name: primaryRest.name,
              slug: primaryRest.slug,
              address: `${primaryRest.address?.line1 || 'Main Market'}, ${primaryRest.address?.city || APP_CONFIG.cityName}`,
              phone: primaryRest.contactPhone || '9876540001',
              location: primaryRest.location,
            },
            deliveryPartnerId: m.assignRider ? riderPartnerDoc._id : undefined,
            fulfillmentType: 'DELIVERY',
            status: m.status,
            statusHistory: [{ status: m.status, note: `Demo sample order (${m.status.toLowerCase()})`, at: m.updatedAt }],
            items: [
              {
                name: m.item.name,
                isVeg: m.item.isVeg,
                unitPrice: m.item.unitPrice,
                quantity: m.item.quantity,
                lineTotal: m.item.lineTotal,
                customizations: [],
                specialInstructions: '',
              },
            ],
            addressSnapshot: m.addrSnap,
            contactlessDelivery: m.orderNumber === 'KJ-DEMO-102',
            pricing: m.pricing,
            paymentMethod: m.paymentMethod,
            paymentStatus: m.paymentStatus,
            deliveryOtpHash: m.otp ? hashOtp(m.otp) : undefined,
            createdAt: m.createdAt,
            updatedAt: m.updatedAt,
          });
        } catch {
          // ignore duplicate race
        }
      }
    }
  }

  if (roleKey === 'CUSTOMER') return normalizeMongoUser(customerDoc);
  if (roleKey === 'RESTAURANT_OWNER') return normalizeMongoUser(ownerDoc);
  return normalizeMongoUser(riderDoc);
}

/**
 * Ensures the 3 non-admin demo accounts (Customer, Restaurant Owner, Delivery Partner)
 * work in BOTH local preview (in-memory) and deployed (MongoDB Atlas) environments.
 */
export async function ensureDemoPreviewUsersAsync(roleKey: DemoAccountKey): Promise<StoredUser | null> {
  if (!areDemoAccountsEnabled()) return null;
  if (getMongoStatus().connected) {
    return ensureMongoDemoUsers(roleKey);
  }
  return ensureInMemoryDemoUsers(roleKey);
}
