import type { Order } from '../../lib/types';

export type PartnerVehicleType = 'MOTORCYCLE' | 'SCOOTER' | 'BICYCLE' | 'ELECTRIC_SCOOTER' | 'OTHER';
export type AvailabilityMode = 'ONLINE' | 'PAUSED' | 'OFFLINE';
export type DocVerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'MISSING';

export interface PartnerDocumentItem {
  id: string;
  type:
    | 'PROFILE_PHOTO'
    | 'AADHAAR'
    | 'PAN'
    | 'DRIVING_LICENSE'
    | 'VEHICLE_PHOTO'
    | 'VEHICLE_INSURANCE'
    | 'POLLUTION_CERT'
    | 'BANK_PROOF';
  label: string;
  fileName: string;
  fileUrl: string;
  documentNumberMasked: string;
  expiryDate?: string;
  status: DocVerificationStatus;
  rejectionReason?: string;
  uploadedAt: string;
}

export interface PartnerExtendedProfile {
  userId: string;
  fullName: string;
  gender: '' | 'MALE' | 'FEMALE' | 'OTHER' | 'PREFER_NOT_TO_SAY';
  profilePhotoUrl: string;
  dob: string;
  emergencyContactName: string;
  emergencyContact: string;
  residentialAddress: string;
  city: string;
  pincode: string;
  aadhaarMasked: string;
  panNumber: string;
  drivingLicenseNumber: string;
  drivingLicenseExpiry: string;
  vehicleType: PartnerVehicleType;
  vehicleModel: string;
  vehicleNumber: string;
  vehiclePhotoUrl: string;
  insuranceExpiry: string;
  pollutionCertExpiry: string;
  bankHolderName: string;
  bankName: string;
  bankAccountMasked: string;
  ifscCode: string;
  upiId: string;
  agreementAccepted: boolean;
  agreementAcceptedAt?: string;
  sensitiveChangePendingVerification: boolean;
  documents: PartnerDocumentItem[];
  availabilityMode: AvailabilityMode;
  preferredStartTime: string;
  preferredEndTime: string;
  preferredZones: string[];
  workingHoursTodayMins: number;
  onlineSinceMs: number | null;
  completedTrainingModules: string[];
  trainingCompletedAt?: string;
  language: 'en' | 'hi' | 'pa' | 'mr';
  notificationPrefs: {
    newRequests: boolean;
    orderUpdates: boolean;
    earningsAlerts: boolean;
    accountAlerts: boolean;
    soundAlerts: boolean;
    promotions: boolean;
  };
  updatedAt: string;
}

export interface OrderDeliveryCheckpoint {
  orderId: string;
  partnerUserId: string;
  reachedRestaurantAt?: string;
  pickupVerifiedAt?: string;
  pickupOtpVerified?: boolean;
  pickupQrVerified?: boolean;
  packagesConfirmed?: number;
  reachedCustomerAt?: string;
  deliveryQrVerified?: boolean;
  customerConfirmed?: boolean;
  proofPhotoUrl?: string;
  deliveryGps?: { lat: number; lng: number; accuracy?: number; at: string };
  failedReason?: string;
  failedNote?: string;
  failedAt?: string;
}

export interface EstimatedPayout {
  distanceKm: number;
  baseFee: number;
  distanceFee: number;
  peakBonus: number;
  rainBonus: number;
  surgeBonus: number;
  tip: number;
  total: number;
}

export interface DeliveryOrder extends Order {
  distanceKm?: number;
  estimatedPayout?: EstimatedPayout;
  checkpoint?: OrderDeliveryCheckpoint | null;
}

export interface BatchStop {
  stopNumber: number;
  type: 'PICKUP' | 'DROP';
  orderId: string;
  orderNumber: string;
  title: string;
  address: string;
  coords?: [number, number];
  status: string;
}

export interface DeliveryRulesConfig {
  baseFeePerOrder: number;
  perKmRate: number;
  peakHourBonus: number;
  peakHourLabel: string;
  rainBonus: number;
  rainModeActive: boolean;
  surgeBonus: number;
  weekendBonus: number;
  fiveDeliveryBonus: number;
  tenDeliveryBonus: number;
  weeklyTargetCount: number;
  weeklyTargetBonus: number;
  monthlyTargetCount: number;
  monthlyTargetBonus: number;
  referralBonus: number;
  minWithdrawalAmount: number;
}

export interface IncentiveItem {
  id: string;
  title: string;
  category: string;
  rewardAmount: number;
  current: number;
  target: number;
  unit: string;
  unlocked: boolean;
  eligibility: string;
  expiresAt: string;
}

export interface BadgeItem {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  metricLabel: string;
}

export interface LeaderboardEntry {
  rank: number;
  name: string;
  deliveries: number;
  rating: number;
  isYou?: boolean;
}

export interface EarningsSummary {
  today: number;
  yesterday: number;
  weekly: number;
  monthly: number;
  lifetime: number;
  baseEarnings: number;
  distanceEarnings: number;
  peakHourIncentives: number;
  surgeIncentives: number;
  weatherIncentives: number;
  tips: number;
  bonuses: number;
  deductions: number;
  penalties: number;
  netPayable: number;
  walletAvailable: number;
  walletPending: number;
  withdrawableBalance: number;
  totalWithdrawn: number;
  codCollected: number;
  perOrderBreakdown: Array<{
    orderId: string;
    orderNumber: string;
    deliveredAt: string;
    distanceKm: number;
    baseFee: number;
    distanceFee: number;
    peakBonus: number;
    rainBonus: number;
    surgeBonus: number;
    tip: number;
    total: number;
    paymentMethod: string;
  }>;
}

export interface DeliveryOverviewPayload {
  online: boolean;
  availabilityMode: AvailabilityMode;
  isSuspended: boolean;
  available: DeliveryOrder[];
  active: DeliveryOrder[];
  completed: DeliveryOrder[];
  cancelled: DeliveryOrder[];
  batchSequence: BatchStop[];
  todayCompletedCount: number;
  todayCancelledCount: number;
  workingHoursTodayMins: number;
  totalEarnings: number;
  todayEarnings: number;
  weekEarnings: number;
  monthEarnings: number;
  incentives: number;
  penalties: number;
  codCollected: number;
  pendingPayments: number;
  earningsSummary?: EarningsSummary;
  rules?: DeliveryRulesConfig;
  incentiveProgress?: IncentiveItem[];
  badges?: BadgeItem[];
  extendedProfile?: PartnerExtendedProfile;
}

export function buildGoogleMapsDirUrl(coords?: [number, number], fallbackAddress?: string): string {
  if (coords && coords.length === 2 && (coords[0] !== 0 || coords[1] !== 0)) {
    const [lng, lat] = coords;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(fallbackAddress || '')}`;
}

export const TRAINING_MODULES = [
  {
    id: 'accept_orders',
    title: 'How to accept delivery requests',
    duration: '2 min',
    summary: 'Review distance, payout breakdown, payment type, and accept before the expiry countdown reaches zero.',
  },
  {
    id: 'collect_orders',
    title: 'How to reach & collect from restaurants',
    duration: '2 min',
    summary: 'Tap "Mark Reached Restaurant" so the kitchen gets alerted, check packaging quality, and handle waits politely.',
  },
  {
    id: 'verify_pickups',
    title: 'Verifying order ID, OTP, QR & package count',
    duration: '3 min',
    summary: 'Confirm Order ID and package count before leaving. Never pick up an order before the restaurant marks it Ready.',
  },
  {
    id: 'complete_deliveries',
    title: 'Customer handover & OTP verification',
    duration: '2 min',
    summary: 'Confirm delivery using the 4-digit customer OTP or QR proof. Capture photo proof when contactless drop is requested.',
  },
  {
    id: 'handle_issues',
    title: 'Handling customer & restaurant exceptions',
    duration: '3 min',
    summary: 'If a customer is unreachable or address is wrong, log a Failed Delivery Exception — never mark an undelivered order complete.',
  },
  {
    id: 'earnings_rules',
    title: 'Understanding earnings, wallet & payouts',
    duration: '2 min',
    summary: 'Every trip pays base fee + distance fee + peak/rain/surge bonuses. All earnings are calculated and verified by the server.',
  },
  {
    id: 'safety_guidelines',
    title: 'Road safety, helmet & emergency SOS',
    duration: '3 min',
    summary: 'Always wear a helmet, avoid phone use while riding, share live GPS on active trips, and use the SOS button in emergencies.',
  },
];
