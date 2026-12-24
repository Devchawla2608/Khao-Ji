import { APP_CONFIG } from '../config.ts';
import { getMongoStatus } from './connect.ts';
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

function ensureUser(user: StoredUser): StoredUser {
  const existing = mem.users.find((u) => u.id === user.id);
  if (existing) return existing;
  mem.users.push(user);
  return user;
}

/**
 * Populates ephemeral in-memory dummy accounts and realistic sample orders
 * STRICTLY when MongoDB is NOT connected (local/preview sandbox only).
 */
export function ensureDemoPreviewUsers(roleKey: DemoAccountKey): StoredUser | null {
  if (getMongoStatus().connected) return null;

  const nowIso = new Date().toISOString();
  const customer = ensureUser({
    id: DEMO_IDS.CUSTOMER,
    name: 'Aarav Sharma (Demo)',
    email: 'customer.demo@khaoji.local',
    phone: '9876543210',
    role: 'CUSTOMER',
    isVerified: true,
    referralCode: 'KJDEMO01',
    loyaltyPoints: 240,
    notificationSettings: {
      orderUpdates: true,
      promotions: true,
      securityAlerts: true,
      pushEnabled: true,
    },
    createdAt: nowIso,
  });

  const owner = ensureUser({
    id: DEMO_IDS.RESTAURANT_OWNER,
    name: 'Priya Verma (Demo)',
    email: 'owner.demo@khaoji.local',
    phone: '9876543211',
    role: 'RESTAURANT_OWNER',
    isVerified: true,
    referralCode: 'KJOWNR01',
    loyaltyPoints: 0,
    notificationSettings: {
      orderUpdates: true,
      promotions: false,
      securityAlerts: true,
      pushEnabled: true,
    },
    createdAt: nowIso,
  });

  const rider = ensureUser({
    id: DEMO_IDS.DELIVERY_PARTNER,
    name: 'Rohan Singh (Demo)',
    email: 'rider.demo@khaoji.local',
    phone: '9876543212',
    role: 'DELIVERY_PARTNER',
    isVerified: true,
    referralCode: 'KJRD0001',
    loyaltyPoints: 0,
    notificationSettings: {
      orderUpdates: true,
      promotions: false,
      securityAlerts: true,
      pushEnabled: true,
    },
    createdAt: nowIso,
  });

  // Link primary demo restaurant to the demo Restaurant Owner
  const primaryRest = DEMO_RESTAURANTS[0];
  if (primaryRest) {
    primaryRest.ownerUserId = owner.id;
    primaryRest.isApproved = true;
    primaryRest.isOpen = true;
  }

  // Keep demo Delivery Partner online by default so requests appear right away
  if (mem.partnerOnline[rider.id] === undefined) {
    mem.partnerOnline[rider.id] = true;
  }

  // Populate rich delivery partner profile once
  const existingProfile = DeliveryPortalStore.getProfile(rider.id);
  if (!existingProfile.vehicleNumber) {
    DeliveryPortalStore.updateProfile(rider.id, {
      fullName: rider.name,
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
    DeliveryPortalStore.updateProfile(rider.id, { sensitiveChangePendingVerification: false });
    DeliveryPortalStore.setAvailability(rider.id, 'ONLINE');
    DeliveryPortalStore.completeTrainingModule(rider.id, 'accept_orders');
    DeliveryPortalStore.completeTrainingModule(rider.id, 'collect_orders');
    DeliveryPortalStore.completeTrainingModule(rider.id, 'verify_pickups');
  }

  // Saved customer address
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

  // Seed realistic sample orders across every lifecycle stage once
  if (primaryRest && !mem.orders.some((o) => o.id.startsWith('demo-ord-'))) {
    const [rLng, rLat] = primaryRest.location.coordinates;
    const now = Date.now();
    const restSnap = {
      name: primaryRest.name,
      slug: primaryRest.slug,
      address: `${primaryRest.address.line1}, ${primaryRest.address.city}`,
      phone: primaryRest.contactPhone || '9876540001',
      location: primaryRest.location,
    };
    const addrSnap = (offset = 0.014, label = 'Home') => ({
      label,
      recipientName: 'Aarav Sharma',
      phone: '9876543210',
      fullAddress: '42 Shanti Enclave, Station Road, ' + APP_CONFIG.cityName,
      landmark: 'Opposite Central Park',
      deliveryInstructions: 'Ring bell once.',
      location: { type: 'Point' as const, coordinates: [rLng + offset, rLat + offset * 0.8] as [number, number] },
    });

    const sampleOrders: StoredOrder[] = [
      {
        id: 'demo-ord-01',
        orderNumber: 'KJ-DEMO-101',
        userId: customer.id,
        restaurantId: primaryRest.id,
        restaurantSnapshot: restSnap,
        fulfillmentType: 'DELIVERY',
        status: 'PLACED',
        statusHistory: [{ status: 'PLACED', note: 'New order placed (demo)', at: new Date(now - 3 * 60_000).toISOString() }],
        items: [
          {
            foodItemId: 'demo-item-1',
            name: 'Paneer Butter Masala Thali',
            isVeg: true,
            unitPrice: 280,
            quantity: 1,
            lineTotal: 280,
            customizations: [{ groupName: 'Bread', label: '2 Butter Naan', priceDelta: 20 }],
            specialInstructions: 'Less spicy please',
          },
        ],
        addressSnapshot: addrSnap(0.012),
        contactlessDelivery: false,
        pricing: {
          subtotal: 300,
          packagingFee: 20,
          deliveryFee: 35,
          platformFee: 5,
          taxAmount: 15,
          discountAmount: 0,
          grandTotal: 375,
        },
        paymentMethod: 'UPI_DIRECT',
        paymentStatus: 'PAID',
        etaMinutes: 30,
        createdAt: new Date(now - 3 * 60_000).toISOString(),
        updatedAt: new Date(now - 3 * 60_000).toISOString(),
      },
      {
        id: 'demo-ord-02',
        orderNumber: 'KJ-DEMO-102',
        userId: customer.id,
        restaurantId: primaryRest.id,
        restaurantSnapshot: restSnap,
        fulfillmentType: 'DELIVERY',
        status: 'PREPARING',
        statusHistory: [
          { status: 'PLACED', note: 'Order received', at: new Date(now - 14 * 60_000).toISOString() },
          { status: 'ACCEPTED', note: 'Kitchen accepted', at: new Date(now - 12 * 60_000).toISOString() },
          { status: 'PREPARING', note: 'Chef started preparing', at: new Date(now - 9 * 60_000).toISOString() },
        ],
        items: [
          {
            foodItemId: 'demo-item-2',
            name: 'Dal Makhani & Jeera Rice',
            isVeg: true,
            unitPrice: 240,
            quantity: 2,
            lineTotal: 480,
            customizations: [],
            specialInstructions: '',
          },
        ],
        addressSnapshot: addrSnap(0.018),
        contactlessDelivery: true,
        pricing: {
          subtotal: 480,
          packagingFee: 25,
          deliveryFee: 40,
          platformFee: 5,
          taxAmount: 24,
          discountAmount: 0,
          grandTotal: 574,
        },
        paymentMethod: 'UPI_DIRECT',
        paymentStatus: 'PAID',
        etaMinutes: 25,
        createdAt: new Date(now - 14 * 60_000).toISOString(),
        updatedAt: new Date(now - 9 * 60_000).toISOString(),
      },
      {
        id: 'demo-ord-03',
        orderNumber: 'KJ-DEMO-103',
        userId: customer.id,
        restaurantId: primaryRest.id,
        restaurantSnapshot: restSnap,
        fulfillmentType: 'DELIVERY',
        status: 'READY',
        statusHistory: [
          { status: 'PLACED', note: 'Order received', at: new Date(now - 22 * 60_000).toISOString() },
          { status: 'READY', note: 'Food packed and ready for rider pickup', at: new Date(now - 2 * 60_000).toISOString() },
        ],
        items: [
          {
            foodItemId: 'demo-item-3',
            name: 'Tandoori Platter',
            isVeg: true,
            unitPrice: 360,
            quantity: 1,
            lineTotal: 360,
            customizations: [],
            specialInstructions: 'Include extra mint chutney',
          },
        ],
        addressSnapshot: addrSnap(0.016),
        contactlessDelivery: false,
        pricing: {
          subtotal: 360,
          packagingFee: 20,
          deliveryFee: 45,
          platformFee: 5,
          taxAmount: 18,
          discountAmount: 0,
          grandTotal: 448,
        },
        paymentMethod: 'COD',
        paymentStatus: 'PENDING',
        etaMinutes: 20,
        createdAt: new Date(now - 22 * 60_000).toISOString(),
        updatedAt: new Date(now - 2 * 60_000).toISOString(),
      },
      {
        id: 'demo-ord-04',
        orderNumber: 'KJ-DEMO-104',
        userId: customer.id,
        restaurantId: primaryRest.id,
        restaurantSnapshot: restSnap,
        fulfillmentType: 'DELIVERY',
        status: 'ON_THE_WAY',
        deliveryPartnerUserId: rider.id,
        deliveryOtp: '4821',
        deliveryOtpHash: hashOtp('4821'),
        statusHistory: [
          { status: 'PLACED', note: 'Order received', at: new Date(now - 28 * 60_000).toISOString() },
          { status: 'READY', note: 'Ready for pickup', at: new Date(now - 14 * 60_000).toISOString() },
          { status: 'PARTNER_ASSIGNED', note: 'Rohan Singh accepted pickup', at: new Date(now - 12 * 60_000).toISOString() },
          { status: 'PICKED_UP', note: 'Collected from kitchen', at: new Date(now - 7 * 60_000).toISOString() },
          { status: 'ON_THE_WAY', note: 'Rider heading to customer', at: new Date(now - 5 * 60_000).toISOString() },
        ],
        items: [
          {
            foodItemId: 'demo-item-4',
            name: 'Amritsari Kulcha Combo',
            isVeg: true,
            unitPrice: 220,
            quantity: 2,
            lineTotal: 440,
            customizations: [],
            specialInstructions: 'Hot & crisp',
          },
        ],
        addressSnapshot: addrSnap(0.022),
        contactlessDelivery: false,
        pricing: {
          subtotal: 440,
          packagingFee: 20,
          deliveryFee: 50,
          platformFee: 5,
          taxAmount: 22,
          discountAmount: 40,
          grandTotal: 497,
        },
        paymentMethod: 'UPI_DIRECT',
        paymentStatus: 'PAID',
        etaMinutes: 12,
        deliveryLocation: { lat: rLat + 0.008, lng: rLng + 0.009, updatedAt: nowIso },
        createdAt: new Date(now - 28 * 60_000).toISOString(),
        updatedAt: new Date(now - 5 * 60_000).toISOString(),
      },
      {
        id: 'demo-ord-05',
        orderNumber: 'KJ-DEMO-105',
        userId: customer.id,
        restaurantId: primaryRest.id,
        restaurantSnapshot: restSnap,
        fulfillmentType: 'DELIVERY',
        status: 'DELIVERED',
        deliveryPartnerUserId: rider.id,
        statusHistory: [
          { status: 'PLACED', note: 'Order placed', at: new Date(now - 3 * 3600_000).toISOString() },
          { status: 'DELIVERED', note: 'Delivered with OTP verified', at: new Date(now - 2.5 * 3600_000).toISOString() },
        ],
        items: [
          {
            foodItemId: 'demo-item-1',
            name: 'Kadhai Paneer & 3 Roti',
            isVeg: true,
            unitPrice: 260,
            quantity: 2,
            lineTotal: 520,
            customizations: [],
            specialInstructions: '',
          },
        ],
        addressSnapshot: addrSnap(0.015),
        contactlessDelivery: false,
        pricing: {
          subtotal: 520,
          packagingFee: 20,
          deliveryFee: 45,
          platformFee: 5,
          taxAmount: 26,
          discountAmount: 0,
          grandTotal: 616,
        },
        paymentMethod: 'UPI_DIRECT',
        paymentStatus: 'PAID',
        etaMinutes: 28,
        hasReview: true,
        createdAt: new Date(now - 3 * 3600_000).toISOString(),
        updatedAt: new Date(now - 2.5 * 3600_000).toISOString(),
      },
      {
        id: 'demo-ord-06',
        orderNumber: 'KJ-DEMO-106',
        userId: customer.id,
        restaurantId: primaryRest.id,
        restaurantSnapshot: restSnap,
        fulfillmentType: 'DELIVERY',
        status: 'DELIVERED',
        deliveryPartnerUserId: rider.id,
        statusHistory: [
          { status: 'PLACED', note: 'Order placed', at: new Date(now - 26 * 3600_000).toISOString() },
          { status: 'DELIVERED', note: 'Delivered on time', at: new Date(now - 25.5 * 3600_000).toISOString() },
        ],
        items: [
          {
            foodItemId: 'demo-item-2',
            name: 'Family North Indian Feast',
            isVeg: true,
            unitPrice: 680,
            quantity: 1,
            lineTotal: 680,
            customizations: [],
            specialInstructions: '',
          },
        ],
        addressSnapshot: addrSnap(0.02),
        contactlessDelivery: false,
        pricing: {
          subtotal: 680,
          packagingFee: 30,
          deliveryFee: 55,
          platformFee: 5,
          taxAmount: 34,
          discountAmount: 50,
          grandTotal: 754,
        },
        paymentMethod: 'UPI_DIRECT',
        paymentStatus: 'PAID',
        etaMinutes: 32,
        hasReview: true,
        createdAt: new Date(now - 26 * 3600_000).toISOString(),
        updatedAt: new Date(now - 25.5 * 3600_000).toISOString(),
      },
    ];
    mem.orders.unshift(...sampleOrders);

    // Seed checkpoints & reviews
    DeliveryPortalStore.updateCheckpoint('demo-ord-04', rider.id, {
      reachedRestaurantAt: new Date(now - 10 * 60_000).toISOString(),
      pickupVerifiedAt: new Date(now - 8 * 60_000).toISOString(),
      packagesConfirmed: 2,
      pickupQrVerified: true,
      outForDeliveryAt: new Date(now - 5 * 60_000).toISOString(),
      distanceKm: 2.8,
    });
    DeliveryPortalStore.updateCheckpoint('demo-ord-05', rider.id, {
      distanceKm: 2.2,
      durationMins: 24,
      deliveredAt: new Date(now - 2.5 * 3600_000).toISOString(),
    });
    DeliveryPortalStore.updateCheckpoint('demo-ord-06', rider.id, {
      distanceKm: 3.1,
      durationMins: 29,
      deliveredAt: new Date(now - 25.5 * 3600_000).toISOString(),
    });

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

    mem.notifications.unshift(
      {
        id: 'demo-notif-r1',
        userId: rider.id,
        title: 'New Pickup Ready: KJ-DEMO-103',
        body: `${primaryRest.name} has marked Tandoori Platter ready for pickup.`,
        type: 'ORDER',
        isRead: false,
        createdAt: new Date(now - 2 * 60_000).toISOString(),
      },
      {
        id: 'demo-notif-r2',
        userId: rider.id,
        title: 'Peak-Hour Bonus Active',
        body: 'Earn extra bonus per verified order during lunch and dinner rush.',
        type: 'SYSTEM',
        isRead: false,
        createdAt: new Date(now - 45 * 60_000).toISOString(),
      },
      {
        id: 'demo-notif-c1',
        userId: customer.id,
        title: 'Order On The Way: KJ-DEMO-104',
        body: 'Share Delivery OTP 4821 with Rohan Singh upon arrival.',
        type: 'ORDER',
        isRead: false,
        createdAt: new Date(now - 5 * 60_000).toISOString(),
      }
    );
  }

  if (roleKey === 'CUSTOMER') return customer;
  if (roleKey === 'RESTAURANT_OWNER') return owner;
  return rider;
}
