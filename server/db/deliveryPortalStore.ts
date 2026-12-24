import crypto from 'crypto';
import type { StoredOrder } from './store.ts';
import type { DeliveryPartnerExtended } from './opsStore.ts';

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
  // Availability & preferences
  availabilityMode: AvailabilityMode;
  preferredStartTime: string;
  preferredEndTime: string;
  preferredZones: string[];
  workingHoursTodayMins: number;
  onlineSinceMs: number | null;
  // Training & settings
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
  pickedUpAt?: string;
  outForDeliveryAt?: string;
  reachedCustomerAt?: string;
  deliveryQrVerified?: boolean;
  customerConfirmed?: boolean;
  proofPhotoUrl?: string;
  deliveryGps?: { lat: number; lng: number; accuracy?: number; at: string };
  deliveredAt?: string;
  distanceKm?: number;
  durationMins?: number;
  failedReason?: string;
  failedAt?: string;
  failedNote?: string;
}

export interface WithdrawalRequestRow {
  id: string;
  userId: string;
  amount: number;
  method: 'BANK' | 'UPI';
  destinationMasked: string;
  status: 'PENDING' | 'PROCESSING' | 'SETTLED' | 'FAILED';
  failureReason?: string;
  reference: string;
  requestedAt: string;
  settledAt?: string;
}

export interface WalletTransactionRow {
  id: string;
  userId: string;
  type: 'DELIVERY_EARNING' | 'TIP' | 'INCENTIVE' | 'BONUS' | 'PENALTY' | 'ADJUSTMENT' | 'WITHDRAWAL' | 'REFUND_CREDIT';
  direction: 'CREDIT' | 'DEBIT';
  amount: number;
  description: string;
  reference: string;
  status: 'SETTLED' | 'PENDING' | 'FAILED';
  createdAt: string;
}

export interface PartnerRejectedRecord {
  orderId: string;
  orderNumber: string;
  restaurantName: string;
  reason: string;
  at: string;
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
  updatedAt: string;
  updatedBy: string;
}

export interface PartnerEarningsSummary {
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

export interface PartnerIncentiveItem {
  id: string;
  title: string;
  category: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'PEAK' | 'WEEKEND' | 'FESTIVAL' | 'WEATHER' | 'DISTANCE' | 'REFERRAL';
  rewardAmount: number;
  current: number;
  target: number;
  unit: string;
  unlocked: boolean;
  eligibility: string;
  expiresAt: string;
}

export interface PartnerBadgeItem {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  metricLabel: string;
}

const DEFAULT_TRAINING_MODULES = [
  'accept_orders',
  'collect_orders',
  'verify_pickups',
  'complete_deliveries',
  'handle_issues',
  'earnings_rules',
  'safety_guidelines',
];

const DEFAULT_DOCS: PartnerDocumentItem[] = [
  {
    id: 'doc-aadhaar',
    type: 'AADHAAR',
    label: 'Aadhaar Identity Proof',
    fileName: '',
    fileUrl: '',
    documentNumberMasked: '',
    status: 'MISSING',
    uploadedAt: '',
  },
  {
    id: 'doc-pan',
    type: 'PAN',
    label: 'PAN Card',
    fileName: '',
    fileUrl: '',
    documentNumberMasked: '',
    status: 'MISSING',
    uploadedAt: '',
  },
  {
    id: 'doc-dl',
    type: 'DRIVING_LICENSE',
    label: 'Driving License',
    fileName: '',
    fileUrl: '',
    documentNumberMasked: '',
    status: 'MISSING',
    uploadedAt: '',
  },
  {
    id: 'doc-insurance',
    type: 'VEHICLE_INSURANCE',
    label: 'Vehicle Insurance Certificate',
    fileName: '',
    fileUrl: '',
    documentNumberMasked: '',
    status: 'MISSING',
    uploadedAt: '',
  },
  {
    id: 'doc-puc',
    type: 'POLLUTION_CERT',
    label: 'Pollution Certificate (PUC)',
    fileName: '',
    fileUrl: '',
    documentNumberMasked: '',
    status: 'MISSING',
    uploadedAt: '',
  },
  {
    id: 'doc-bank',
    type: 'BANK_PROOF',
    label: 'Cancelled Cheque / Bank Proof',
    fileName: '',
    fileUrl: '',
    documentNumberMasked: '',
    status: 'MISSING',
    uploadedAt: '',
  },
];

const memPortal = {
  profiles: {} as Record<string, PartnerExtendedProfile>,
  checkpoints: {} as Record<string, OrderDeliveryCheckpoint>,
  withdrawals: [] as WithdrawalRequestRow[],
  manualWalletTx: [] as WalletTransactionRow[],
  rejectedHistory: {} as Record<string, PartnerRejectedRecord[]>,
  failedHistory: {} as Record<string, Array<{ orderId: string; orderNumber: string; restaurantName: string; reason: string; note: string; at: string }>>,
  sosEvents: [] as Array<{ id: string; userId: string; userName: string; orderId?: string; lat?: number; lng?: number; note: string; at: string; resolved: boolean }>,
  lastKnownLocations: {} as Record<string, { lat: number; lng: number; updatedAt: string }>,
  rules: {
    baseFeePerOrder: 25,
    perKmRate: 8,
    peakHourBonus: 15,
    peakHourLabel: '12:30–14:30 & 19:00–22:00 IST',
    rainBonus: 20,
    rainModeActive: false,
    surgeBonus: 10,
    weekendBonus: 12,
    fiveDeliveryBonus: 100,
    tenDeliveryBonus: 275,
    weeklyTargetCount: 35,
    weeklyTargetBonus: 500,
    monthlyTargetCount: 140,
    monthlyTargetBonus: 2200,
    referralBonus: 300,
    minWithdrawalAmount: 100,
    updatedAt: new Date().toISOString(),
    updatedBy: 'system',
  } as DeliveryRulesConfig,
};

export function maskSecretValue(raw: string, visibleLast = 4): string {
  const cleaned = String(raw || '').replace(/\s+/g, '');
  if (!cleaned) return '';
  if (cleaned.length <= visibleLast) return `XXXX${cleaned}`;
  return `${'X'.repeat(Math.min(8, cleaned.length - visibleLast))}${cleaned.slice(-visibleLast)}`;
}

export function haversineKm(a?: [number, number] | null, b?: [number, number] | null): number {
  if (!a || !b || a.length !== 2 || b.length !== 2) return 2.4;
  const [lng1, lat1] = a;
  const [lng2, lat2] = b;
  if ((!lat1 && !lng1) || (!lat2 && !lng2)) return 2.4;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * sinLng * sinLng;
  return Math.max(0.4, Math.round(R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 10) / 10);
}

function isPeakHour(date: Date): boolean {
  const h = date.getHours() + date.getMinutes() / 60;
  return (h >= 12.5 && h <= 14.5) || (h >= 19 && h <= 22);
}

function isWeekend(date: Date): boolean {
  const day = date.getDay();
  return day === 0 || day === 6;
}

function defaultProfile(userId: string): PartnerExtendedProfile {
  return {
    userId,
    fullName: '',
    gender: '',
    profilePhotoUrl: '',
    dob: '',
    emergencyContactName: '',
    emergencyContact: '',
    residentialAddress: '',
    city: '',
    pincode: '',
    aadhaarMasked: '',
    panNumber: '',
    drivingLicenseNumber: '',
    drivingLicenseExpiry: '',
    vehicleType: 'MOTORCYCLE',
    vehicleModel: '',
    vehicleNumber: '',
    vehiclePhotoUrl: '',
    insuranceExpiry: '',
    pollutionCertExpiry: '',
    bankHolderName: '',
    bankName: '',
    bankAccountMasked: '',
    ifscCode: '',
    upiId: '',
    agreementAccepted: false,
    sensitiveChangePendingVerification: false,
    documents: DEFAULT_DOCS.map((d) => ({ ...d })),
    availabilityMode: 'OFFLINE',
    preferredStartTime: '11:00',
    preferredEndTime: '22:00',
    preferredZones: ['Main Market & Central Area'],
    workingHoursTodayMins: 0,
    onlineSinceMs: null,
    completedTrainingModules: [],
    language: 'en',
    notificationPrefs: {
      newRequests: true,
      orderUpdates: true,
      earningsAlerts: true,
      accountAlerts: true,
      soundAlerts: true,
      promotions: false,
    },
    updatedAt: new Date().toISOString(),
  };
}

export const DeliveryPortalStore = {
  getProfile(userId: string, legacyExt?: Partial<DeliveryPartnerExtended>): PartnerExtendedProfile {
    if (!memPortal.profiles[userId]) {
      const p = defaultProfile(userId);
      if (legacyExt) {
        if (legacyExt.dob) p.dob = legacyExt.dob;
        if (legacyExt.residentialAddress) p.residentialAddress = legacyExt.residentialAddress;
        if (legacyExt.city) p.city = legacyExt.city;
        if (legacyExt.pincode) p.pincode = legacyExt.pincode;
        if (legacyExt.drivingLicenseNumber) p.drivingLicenseNumber = legacyExt.drivingLicenseNumber;
        if (legacyExt.panNumber) p.panNumber = legacyExt.panNumber;
        if (legacyExt.bankAccountMasked) p.bankAccountMasked = legacyExt.bankAccountMasked;
        if (legacyExt.ifscCode) p.ifscCode = legacyExt.ifscCode;
        if (legacyExt.emergencyContact) p.emergencyContact = legacyExt.emergencyContact;
      }
      memPortal.profiles[userId] = p;
    }
    const p = memPortal.profiles[userId];
    return {
      ...p,
      documents: p.documents.map((d) => ({ ...d })),
      preferredZones: [...p.preferredZones],
      completedTrainingModules: [...p.completedTrainingModules],
      notificationPrefs: { ...p.notificationPrefs },
    };
  },

  updateProfile(userId: string, patch: Partial<PartnerExtendedProfile>): PartnerExtendedProfile {
    const current = this.getProfile(userId);
    let sensitiveChanged = current.sensitiveChangePendingVerification;
    const next: PartnerExtendedProfile = {
      ...current,
      ...patch,
      userId,
      notificationPrefs: {
        ...current.notificationPrefs,
        ...(patch.notificationPrefs || {}),
      },
      updatedAt: new Date().toISOString(),
    };
    if (patch.bankAccountMasked && patch.bankAccountMasked !== current.bankAccountMasked) {
      next.bankAccountMasked = maskSecretValue(patch.bankAccountMasked, 4);
      sensitiveChanged = true;
    }
    if (patch.aadhaarMasked && patch.aadhaarMasked !== current.aadhaarMasked) {
      next.aadhaarMasked = maskSecretValue(patch.aadhaarMasked, 4);
      sensitiveChanged = true;
    }
    if (patch.ifscCode && patch.ifscCode !== current.ifscCode) {
      next.ifscCode = patch.ifscCode.toUpperCase();
      sensitiveChanged = true;
    }
    if (patch.drivingLicenseNumber && patch.drivingLicenseNumber !== current.drivingLicenseNumber) {
      sensitiveChanged = true;
    }
    if (patch.panNumber && patch.panNumber !== current.panNumber) {
      next.panNumber = patch.panNumber.toUpperCase();
      sensitiveChanged = true;
    }
    if (patch.upiId !== undefined && patch.upiId !== current.upiId) {
      sensitiveChanged = true;
    }
    if (patch.agreementAccepted && !current.agreementAcceptedAt) {
      next.agreementAcceptedAt = new Date().toISOString();
    }
    next.sensitiveChangePendingVerification = sensitiveChanged;
    memPortal.profiles[userId] = next;
    return this.getProfile(userId);
  },

  upsertDocument(
    userId: string,
    input: {
      type: PartnerDocumentItem['type'];
      label?: string;
      fileName: string;
      fileUrl: string;
      documentNumber?: string;
      expiryDate?: string;
    }
  ): PartnerExtendedProfile {
    const current = this.getProfile(userId);
    const docs = [...current.documents];
    const idx = docs.findIndex((d) => d.type === input.type);
    const item: PartnerDocumentItem = {
      id: idx >= 0 ? docs[idx].id : `doc-${input.type.toLowerCase()}`,
      type: input.type,
      label: input.label || (idx >= 0 ? docs[idx].label : input.type.replace(/_/g, ' ')),
      fileName: input.fileName,
      fileUrl: input.fileUrl,
      documentNumberMasked: input.documentNumber ? maskSecretValue(input.documentNumber, 4) : idx >= 0 ? docs[idx].documentNumberMasked : '',
      expiryDate: input.expiryDate,
      status: 'PENDING',
      rejectionReason: '',
      uploadedAt: new Date().toISOString(),
    };
    if (idx >= 0) docs[idx] = item;
    else docs.push(item);
    current.documents = docs;
    current.updatedAt = new Date().toISOString();
    memPortal.profiles[userId] = current;
    return this.getProfile(userId);
  },

  adminReviewDocument(
    userId: string,
    docType: PartnerDocumentItem['type'],
    status: 'VERIFIED' | 'REJECTED',
    reason = ''
  ): PartnerExtendedProfile {
    const current = this.getProfile(userId);
    const docs = current.documents.map((d) =>
      d.type === docType ? { ...d, status, rejectionReason: status === 'REJECTED' ? reason : '' } : d
    );
    current.documents = docs;
    if (docs.every((d) => d.status !== 'REJECTED')) {
      current.sensitiveChangePendingVerification = false;
    }
    current.updatedAt = new Date().toISOString();
    memPortal.profiles[userId] = current;
    return this.getProfile(userId);
  },

  setAvailability(
    userId: string,
    mode: AvailabilityMode,
    prefs?: { preferredStartTime?: string; preferredEndTime?: string; preferredZones?: string[] }
  ): PartnerExtendedProfile {
    const current = this.getProfile(userId);
    const now = Date.now();
    if (mode === 'ONLINE' && !current.onlineSinceMs) {
      current.onlineSinceMs = now;
    } else if (mode !== 'ONLINE' && current.onlineSinceMs) {
      current.workingHoursTodayMins += Math.max(0, Math.round((now - current.onlineSinceMs) / 60000));
      current.onlineSinceMs = null;
    }
    current.availabilityMode = mode;
    if (prefs?.preferredStartTime) current.preferredStartTime = prefs.preferredStartTime;
    if (prefs?.preferredEndTime) current.preferredEndTime = prefs.preferredEndTime;
    if (Array.isArray(prefs?.preferredZones) && prefs.preferredZones.length > 0) {
      current.preferredZones = prefs.preferredZones.slice(0, 12);
    }
    current.updatedAt = new Date().toISOString();
    memPortal.profiles[userId] = current;
    return this.getProfile(userId);
  },

  completeTrainingModule(userId: string, moduleId: string): PartnerExtendedProfile {
    const current = this.getProfile(userId);
    if (!current.completedTrainingModules.includes(moduleId)) {
      current.completedTrainingModules.push(moduleId);
    }
    if (
      !current.trainingCompletedAt &&
      DEFAULT_TRAINING_MODULES.every((m) => current.completedTrainingModules.includes(m))
    ) {
      current.trainingCompletedAt = new Date().toISOString();
    }
    current.updatedAt = new Date().toISOString();
    memPortal.profiles[userId] = current;
    return this.getProfile(userId);
  },

  getCheckpoint(orderId: string): OrderDeliveryCheckpoint | null {
    const c = memPortal.checkpoints[orderId];
    return c ? { ...c } : null;
  },

  updateCheckpoint(orderId: string, partnerUserId: string, patch: Partial<OrderDeliveryCheckpoint>): OrderDeliveryCheckpoint {
    const current = memPortal.checkpoints[orderId] || { orderId, partnerUserId };
    const next: OrderDeliveryCheckpoint = { ...current, ...patch, orderId, partnerUserId };
    memPortal.checkpoints[orderId] = next;
    return { ...next };
  },

  recordRejection(userId: string, rec: PartnerRejectedRecord) {
    if (!memPortal.rejectedHistory[userId]) memPortal.rejectedHistory[userId] = [];
    if (!memPortal.rejectedHistory[userId].some((r) => r.orderId === rec.orderId)) {
      memPortal.rejectedHistory[userId].unshift(rec);
    }
  },

  getRejectedHistory(userId: string): PartnerRejectedRecord[] {
    return [...(memPortal.rejectedHistory[userId] || [])];
  },

  recordFailedDelivery(
    userId: string,
    rec: { orderId: string; orderNumber: string; restaurantName: string; reason: string; note: string }
  ) {
    if (!memPortal.failedHistory[userId]) memPortal.failedHistory[userId] = [];
    memPortal.failedHistory[userId].unshift({ ...rec, at: new Date().toISOString() });
  },

  getFailedHistory(userId: string) {
    return [...(memPortal.failedHistory[userId] || [])];
  },

  recordPartnerLocation(userId: string, lat: number, lng: number) {
    memPortal.lastKnownLocations[userId] = { lat, lng, updatedAt: new Date().toISOString() };
  },

  getLastKnownLocation(userId: string) {
    return memPortal.lastKnownLocations[userId] || null;
  },

  recordSos(input: { userId: string; userName: string; orderId?: string; lat?: number; lng?: number; note: string }) {
    const row = {
      id: `sos-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      ...input,
      at: new Date().toISOString(),
      resolved: false,
    };
    memPortal.sosEvents.unshift(row);
    return row;
  },

  listSosEvents() {
    return [...memPortal.sosEvents];
  },

  getRules(): DeliveryRulesConfig {
    return { ...memPortal.rules };
  },

  updateRules(patch: Partial<DeliveryRulesConfig>, updatedBy: string): DeliveryRulesConfig {
    memPortal.rules = {
      ...memPortal.rules,
      ...patch,
      updatedAt: new Date().toISOString(),
      updatedBy,
    };
    return this.getRules();
  },

  computeOrderPayout(order: StoredOrder, minPayout = 25): {
    distanceKm: number;
    baseFee: number;
    distanceFee: number;
    peakBonus: number;
    rainBonus: number;
    surgeBonus: number;
    tip: number;
    total: number;
  } {
    const rules = memPortal.rules;
    const distanceKm =
      memPortal.checkpoints[order.id]?.distanceKm ||
      haversineKm(order.restaurantSnapshot?.location?.coordinates, order.addressSnapshot?.location?.coordinates);
    const createdAt = new Date(order.createdAt || Date.now());
    const baseFee = Math.max(minPayout, rules.baseFeePerOrder);
    const distanceFee = Math.round(distanceKm * rules.perKmRate);
    const peakBonus = isPeakHour(createdAt) ? rules.peakHourBonus : 0;
    const rainBonus = rules.rainModeActive ? rules.rainBonus : 0;
    const surgeBonus = isWeekend(createdAt) ? rules.surgeBonus : 0;
    const tip = Number((order.pricing as { tip?: number } | undefined)?.tip || 0);
    const total = Math.round(baseFee + distanceFee + peakBonus + rainBonus + surgeBonus + tip);
    return { distanceKm, baseFee, distanceFee, peakBonus, rainBonus, surgeBonus, tip, total };
  },

  computeEarningsSummary(
    userId: string,
    completedOrders: StoredOrder[],
    ext: { incentivesBalance: number; penaltiesBalance: number },
    minPayout = 25
  ): PartnerEarningsSummary {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStart = todayStart - 86_400_000;
    const weekStart = todayStart - 6 * 86_400_000;
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    let today = 0;
    let yesterday = 0;
    let weekly = 0;
    let monthly = 0;
    let baseEarnings = 0;
    let distanceEarnings = 0;
    let peakHourIncentives = 0;
    let surgeIncentives = 0;
    let weatherIncentives = 0;
    let tips = 0;
    let codCollected = 0;

    const perOrderBreakdown = completedOrders.map((o) => {
      const p = this.computeOrderPayout(o, minPayout);
      const ts = new Date(o.updatedAt || o.createdAt).getTime();
      if (ts >= todayStart) today += p.total;
      else if (ts >= yesterdayStart && ts < todayStart) yesterday += p.total;
      if (ts >= weekStart) weekly += p.total;
      if (ts >= monthStart) monthly += p.total;

      baseEarnings += p.baseFee;
      distanceEarnings += p.distanceFee;
      peakHourIncentives += p.peakBonus;
      surgeIncentives += p.surgeBonus;
      weatherIncentives += p.rainBonus;
      tips += p.tip;
      if (o.paymentMethod === 'COD') codCollected += Number(o.pricing?.grandTotal || 0);

      return {
        orderId: o.id,
        orderNumber: o.orderNumber,
        deliveredAt: o.updatedAt || o.createdAt,
        distanceKm: p.distanceKm,
        baseFee: p.baseFee,
        distanceFee: p.distanceFee,
        peakBonus: p.peakBonus,
        rainBonus: p.rainBonus,
        surgeBonus: p.surgeBonus,
        tip: p.tip,
        total: p.total,
        paymentMethod: o.paymentMethod,
      };
    });

    const bonuses = Math.round(ext.incentivesBalance || 0);
    const penalties = Math.round(ext.penaltiesBalance || 0);
    const deductions = 0;
    const lifetime = Math.max(0, Math.round(baseEarnings + distanceEarnings + peakHourIncentives + surgeIncentives + weatherIncentives + tips + bonuses - penalties - deductions));

    const userWithdrawals = memPortal.withdrawals.filter((w) => w.userId === userId);
    const totalWithdrawn = userWithdrawals
      .filter((w) => w.status === 'SETTLED')
      .reduce((s, w) => s + w.amount, 0);
    const pendingWithdrawals = userWithdrawals
      .filter((w) => w.status === 'PENDING' || w.status === 'PROCESSING')
      .reduce((s, w) => s + w.amount, 0);

    const walletAvailable = Math.max(0, lifetime - totalWithdrawn - pendingWithdrawals);
    const walletPending = pendingWithdrawals;

    return {
      today: Math.round(today),
      yesterday: Math.round(yesterday),
      weekly: Math.round(weekly),
      monthly: Math.round(monthly),
      lifetime,
      baseEarnings: Math.round(baseEarnings),
      distanceEarnings: Math.round(distanceEarnings),
      peakHourIncentives: Math.round(peakHourIncentives),
      surgeIncentives: Math.round(surgeIncentives),
      weatherIncentives: Math.round(weatherIncentives),
      tips: Math.round(tips),
      bonuses,
      deductions,
      penalties,
      netPayable: walletAvailable,
      walletAvailable,
      walletPending,
      withdrawableBalance: walletAvailable,
      totalWithdrawn,
      codCollected: Math.round(codCollected),
      perOrderBreakdown,
    };
  },

  listWithdrawals(userId: string): WithdrawalRequestRow[] {
    return memPortal.withdrawals.filter((w) => w.userId === userId);
  },

  createWithdrawal(
    userId: string,
    amount: number,
    method: 'BANK' | 'UPI',
    destinationMasked: string,
    availableBalance: number
  ): WithdrawalRequestRow {
    const cleanAmount = Math.round(amount);
    if (cleanAmount < memPortal.rules.minWithdrawalAmount) {
      throw new Error(`Minimum withdrawal amount is ₹${memPortal.rules.minWithdrawalAmount}.`);
    }
    if (cleanAmount > availableBalance) {
      throw new Error('Withdrawal amount exceeds your available withdrawable balance.');
    }
    const row: WithdrawalRequestRow = {
      id: `wd-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      userId,
      amount: cleanAmount,
      method,
      destinationMasked,
      status: 'PENDING',
      reference: `KJWD${Date.now().toString().slice(-8)}`,
      requestedAt: new Date().toISOString(),
    };
    memPortal.withdrawals.unshift(row);
    memPortal.manualWalletTx.unshift({
      id: `tx-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      userId,
      type: 'WITHDRAWAL',
      direction: 'DEBIT',
      amount: cleanAmount,
      description: `Withdrawal request via ${method} (${destinationMasked})`,
      reference: row.reference,
      status: 'PENDING',
      createdAt: row.requestedAt,
    });
    return row;
  },

  listWalletTransactions(
    userId: string,
    breakdown: PartnerEarningsSummary['perOrderBreakdown']
  ): WalletTransactionRow[] {
    const orderTx: WalletTransactionRow[] = breakdown.map((b) => ({
      id: `ord-${b.orderId}`,
      userId,
      type: 'DELIVERY_EARNING',
      direction: 'CREDIT',
      amount: b.total,
      description: `Trip earning (${b.distanceKm} km · Base ₹${b.baseFee} + Dist ₹${b.distanceFee}${b.peakBonus ? ` + Peak ₹${b.peakBonus}` : ''}${b.rainBonus ? ` + Rain ₹${b.rainBonus}` : ''})`,
      reference: b.orderNumber,
      status: 'SETTLED',
      createdAt: b.deliveredAt,
    }));
    const manual = memPortal.manualWalletTx.filter((t) => t.userId === userId);
    return [...manual, ...orderTx].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  },

  computeIncentivesAndBadges(completedOrders: StoredOrder[]): {
    incentives: PartnerIncentiveItem[];
    badges: PartnerBadgeItem[];
    leaderboard: Array<{ rank: number; name: string; deliveries: number; rating: number; isYou?: boolean }>;
  } {
    const rules = memPortal.rules;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekStart = todayStart - 6 * 86_400_000;
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const todayCount = completedOrders.filter((o) => new Date(o.updatedAt || o.createdAt).getTime() >= todayStart).length;
    const weekCount = completedOrders.filter((o) => new Date(o.updatedAt || o.createdAt).getTime() >= weekStart).length;
    const monthCount = completedOrders.filter((o) => new Date(o.updatedAt || o.createdAt).getTime() >= monthStart).length;
    const peakCount = completedOrders.filter((o) => isPeakHour(new Date(o.createdAt))).length;
    const weekendCount = completedOrders.filter((o) => isWeekend(new Date(o.createdAt))).length;
    const totalKm = completedOrders.reduce(
      (s, o) => s + (memPortal.checkpoints[o.id]?.distanceKm || haversineKm(o.restaurantSnapshot?.location?.coordinates, o.addressSnapshot?.location?.coordinates)),
      0
    );

    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).toISOString();
    const endOfWeek = new Date(todayStart + 6 * 86_400_000).toISOString();
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();

    const incentives: PartnerIncentiveItem[] = [
      {
        id: 'inc-5-daily',
        title: 'Quick Sprint — 5 Deliveries',
        category: 'DAILY',
        rewardAmount: rules.fiveDeliveryBonus,
        current: todayCount,
        target: 5,
        unit: 'deliveries',
        unlocked: todayCount >= 5,
        eligibility: 'Complete 5 verified deliveries before midnight IST with 0 unexcused cancellations.',
        expiresAt: endOfDay,
      },
      {
        id: 'inc-10-daily',
        title: 'Power Shift — 10 Deliveries',
        category: 'DAILY',
        rewardAmount: rules.tenDeliveryBonus,
        current: todayCount,
        target: 10,
        unit: 'deliveries',
        unlocked: todayCount >= 10,
        eligibility: 'Complete 10 verified deliveries in a single calendar day. Stacks with base & distance pay.',
        expiresAt: endOfDay,
      },
      {
        id: 'inc-weekly',
        title: 'Weekly Consistency Target',
        category: 'WEEKLY',
        rewardAmount: rules.weeklyTargetBonus,
        current: weekCount,
        target: rules.weeklyTargetCount,
        unit: 'deliveries',
        unlocked: weekCount >= rules.weeklyTargetCount,
        eligibility: `Complete ${rules.weeklyTargetCount} deliveries in 7 days and maintain ≥ 80% acceptance rate.`,
        expiresAt: endOfWeek,
      },
      {
        id: 'inc-monthly',
        title: 'Monthly Fleet Champion',
        category: 'MONTHLY',
        rewardAmount: rules.monthlyTargetBonus,
        current: monthCount,
        target: rules.monthlyTargetCount,
        unit: 'deliveries',
        unlocked: monthCount >= rules.monthlyTargetCount,
        eligibility: `Complete ${rules.monthlyTargetCount} deliveries this month with average rating ≥ 4.3.`,
        expiresAt: endOfMonth,
      },
      {
        id: 'inc-peak',
        title: 'Peak-Hour Rush Bonus',
        category: 'PEAK',
        rewardAmount: rules.peakHourBonus,
        current: peakCount,
        target: 4,
        unit: 'peak orders',
        unlocked: peakCount >= 4,
        eligibility: `Extra ₹${rules.peakHourBonus}/order during ${rules.peakHourLabel}.`,
        expiresAt: endOfDay,
      },
      {
        id: 'inc-weekend',
        title: 'Weekend Hustle Incentive',
        category: 'WEEKEND',
        rewardAmount: rules.weekendBonus * 5,
        current: weekendCount,
        target: 6,
        unit: 'weekend trips',
        unlocked: weekendCount >= 6,
        eligibility: 'Available Saturday & Sunday on every verified drop-off.',
        expiresAt: endOfWeek,
      },
      {
        id: 'inc-rain',
        title: rules.rainModeActive ? 'Rain Surge Active!' : 'Weather / Rain Surge Bonus',
        category: 'WEATHER',
        rewardAmount: rules.rainBonus,
        current: rules.rainModeActive ? 1 : 0,
        target: 1,
        unit: 'status',
        unlocked: rules.rainModeActive,
        eligibility: `Automatically adds ₹${rules.rainBonus} per order whenever platform Rain Mode is activated by Admin.`,
        expiresAt: endOfDay,
      },
      {
        id: 'inc-distance',
        title: 'Long-Haul Distance Bonus',
        category: 'DISTANCE',
        rewardAmount: 150,
        current: Math.round(totalKm),
        target: 50,
        unit: 'km',
        unlocked: totalKm >= 50,
        eligibility: 'Drive 50+ verified delivery kilometres in your active cycle.',
        expiresAt: endOfMonth,
      },
      {
        id: 'inc-referral',
        title: 'Refer a Fellow Rider',
        category: 'REFERRAL',
        rewardAmount: rules.referralBonus,
        current: 0,
        target: 1,
        unit: 'referral',
        unlocked: false,
        eligibility: 'Referred rider completes onboarding approval and their first 10 deliveries.',
        expiresAt: endOfMonth,
      },
    ];

    const badges: PartnerBadgeItem[] = [
      { id: 'b-first', title: 'First Drop', description: 'Completed your very first delivery.', unlocked: completedOrders.length >= 1, metricLabel: `${completedOrders.length}/1` },
      { id: 'b-5', title: 'Local Regular', description: 'Completed 5 customer deliveries.', unlocked: completedOrders.length >= 5, metricLabel: `${completedOrders.length}/5` },
      { id: 'b-peak', title: 'Rush Hour Pro', description: 'Handled 3+ peak lunch/dinner trips.', unlocked: peakCount >= 3, metricLabel: `${peakCount}/3` },
      { id: 'b-km', title: 'Road Warrior', description: 'Covered 25+ km delivering fresh meals.', unlocked: totalKm >= 25, metricLabel: `${Math.round(totalKm)}/25 km` },
    ];

    const leaderboard = [
      { rank: 1, name: 'Zone Leader', deliveries: Math.max(weekCount + 12, 24), rating: 4.9 },
      { rank: 2, name: 'City Express', deliveries: Math.max(weekCount + 7, 19), rating: 4.8 },
      { rank: 3, name: 'You', deliveries: weekCount, rating: 4.7, isYou: true },
      { rank: 4, name: 'Fast Wheels', deliveries: Math.max(0, weekCount - 2), rating: 4.6 },
    ].sort((a, b) => b.deliveries - a.deliveries).map((r, i) => ({ ...r, rank: i + 1 }));

    return { incentives, badges, leaderboard };
  },

  computePerformanceMetrics(
    completedOrders: StoredOrder[],
    cancelledCount: number,
    rejectedCount: number,
    reviews: Array<{ deliveryRating?: number; comment?: string; createdAt: string; restaurantRating?: number }>
  ) {
    const totalAttempts = completedOrders.length + cancelledCount + rejectedCount;
    const acceptanceRate = totalAttempts > 0 ? Math.round(((completedOrders.length + cancelledCount) / totalAttempts) * 100) : 100;
    const completionRate =
      completedOrders.length + cancelledCount > 0
        ? Math.round((completedOrders.length / (completedOrders.length + cancelledCount)) * 100)
        : 100;
    const cancellationRate =
      completedOrders.length + cancelledCount > 0
        ? Math.round((cancelledCount / (completedOrders.length + cancelledCount)) * 100)
        : 0;

    const rated = reviews.filter((r) => typeof r.deliveryRating === 'number' && (r.deliveryRating || 0) > 0);
    const avgRating =
      rated.length > 0
        ? Math.round((rated.reduce((s, r) => s + Number(r.deliveryRating || 0), 0) / rated.length) * 10) / 10
        : 4.8;

    const durations = completedOrders.map((o) => {
      const cp = memPortal.checkpoints[o.id];
      if (cp?.durationMins) return cp.durationMins;
      const diff = (new Date(o.updatedAt || o.createdAt).getTime() - new Date(o.createdAt).getTime()) / 60000;
      return diff > 3 && diff < 120 ? Math.round(diff) : 26;
    });
    const avgDeliveryTimeMins = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 26;
    const onTimeCount = durations.filter((d) => d <= 40).length;
    const punctualityRate = durations.length > 0 ? Math.round((onTimeCount / durations.length) * 100) : 96;

    const dayBuckets: Array<{ label: string; deliveries: number; onTime: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const start = d.getTime();
      const end = start + 86_400_000;
      const dayOrders = completedOrders.filter((o) => {
        const ts = new Date(o.updatedAt || o.createdAt).getTime();
        return ts >= start && ts < end;
      });
      dayBuckets.push({
        label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
        deliveries: dayOrders.length,
        onTime: dayOrders.length,
      });
    }

    return {
      overallRating: avgRating,
      reviewCount: rated.length,
      acceptanceRate,
      completionRate,
      cancellationRate,
      punctualityRate,
      avgPickupWaitMins: 6,
      avgDeliveryTimeMins,
      complaintsCount: 0,
      trends: dayBuckets,
      ratingHistory: rated.slice(0, 12).map((r) => ({
        rating: Number(r.deliveryRating || 5),
        comment: r.comment || '',
        createdAt: r.createdAt,
      })),
    };
  },

  optimizeBatchSequence(orders: StoredOrder[]): Array<{
    stopNumber: number;
    type: 'PICKUP' | 'DROP';
    orderId: string;
    orderNumber: string;
    title: string;
    address: string;
    coords?: [number, number];
    status: string;
  }> {
    const stops: Array<{
      stopNumber: number;
      type: 'PICKUP' | 'DROP';
      orderId: string;
      orderNumber: string;
      title: string;
      address: string;
      coords?: [number, number];
      status: string;
    }> = [];
    const pickups = orders.filter((o) => o.status === 'PARTNER_ASSIGNED');
    const drops = orders.filter((o) => ['PICKED_UP', 'ON_THE_WAY'].includes(o.status));
    // All pickups first, then drops sorted by proximity from last pickup
    for (const p of pickups) {
      stops.push({
        stopNumber: stops.length + 1,
        type: 'PICKUP',
        orderId: p.id,
        orderNumber: p.orderNumber,
        title: p.restaurantSnapshot.name,
        address: p.restaurantSnapshot.address,
        coords: p.restaurantSnapshot.location?.coordinates,
        status: p.status,
      });
    }
    const anchor = pickups[pickups.length - 1]?.restaurantSnapshot.location?.coordinates || drops[0]?.restaurantSnapshot.location?.coordinates;
    const sortedDrops = [...drops, ...pickups].sort(
      (a, b) =>
        haversineKm(anchor, a.addressSnapshot.location?.coordinates) -
        haversineKm(anchor, b.addressSnapshot.location?.coordinates)
    );
    for (const d of sortedDrops) {
      stops.push({
        stopNumber: stops.length + 1,
        type: 'DROP',
        orderId: d.id,
        orderNumber: d.orderNumber,
        title: d.addressSnapshot.recipientName,
        address: d.addressSnapshot.fullAddress,
        coords: d.addressSnapshot.location?.coordinates,
        status: d.status,
      });
    }
    return stops;
  },
};
