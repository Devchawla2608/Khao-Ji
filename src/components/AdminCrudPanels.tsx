import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../lib/api';
import type { Order, Restaurant, UserRole } from '../lib/types';
import { ImageUploadField } from './ImageUploadField';
import {
  AuditLogsPanel,
  downloadSafeCsv,
  EarningsPanel,
  FeeSettingsPanel,
  LedgerReconciliationPanel,
  TransactionsPanel,
  type AuditLogRow,
  type EarningsSummary,
  type FeeSettings,
  type TransactionRow,
} from './AdminFinancePanels';
import { ContentCmsPanel, DeliveryZonesPanel, OverviewAnalyticsPanel } from './AdminOpsPanels';
import { AdminPartnerWorkflowPanel, AdminRbacPanel } from './AdminAdvancedPanels';

export type AdminTab =
  | 'overview'
  | 'orders'
  | 'delivery'
  | 'restaurants'
  | 'workflows'
  | 'users'
  | 'rbac'
  | 'complaints'
  | 'transactions'
  | 'earnings'
  | 'fees'
  | 'coupons'
  | 'refunds'
  | 'payouts'
  | 'zones'
  | 'cms'
  | 'audit';

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  isVerified: boolean;
  isSuspended?: boolean;
  banReason?: string;
  loyaltyPoints: number;
  referralCode: string;
  createdAt: string;
}

interface DeliveryAgentRow {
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

interface AdminCouponRow {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_DELIVERY';
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number;
  firstOrderOnly?: boolean;
  usageLimit?: number;
  usedCount?: number;
  validUntil: string;
  isActive: boolean;
}

interface AdminRefundRow {
  id: string;
  orderId: string;
  orderNumber: string;
  amountRupees: number;
  reason: string;
  status: 'INITIATED' | 'PROCESSED' | 'FAILED';
  createdAt: string;
}

interface AdminTicketRow {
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

interface AdminPayoutRow {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
  status: 'PENDING' | 'SETTLED';
  referenceId: string;
  createdAt: string;
}

interface Props {
  orders: Order[];
  activeTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  cloudinaryEnabled: boolean;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onDataChanged: () => void;
  onOrdersChanged: () => void;
  onVerifyPayment: (orderId: string, action: 'APPROVE' | 'REJECT') => void;
  verifyingOrderId: string | null;
}

const ROLES: UserRole[] = ['CUSTOMER', 'RESTAURANT_OWNER', 'DELIVERY_PARTNER', 'SUPER_ADMIN'];
const ORDER_STATUSES = [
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
];

function StatusBadge({ label, tone }: { label: string; tone: 'green' | 'red' | 'amber' | 'neutral' | 'sky' }) {
  const styles = {
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900',
    red: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900',
    amber: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900',
    sky: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-900',
    neutral: 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
  }[tone];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-md ${styles}`}>
      {label}
    </span>
  );
}

export function AdminCrudPanels({
  orders,
  activeTab,
  onTabChange,
  cloudinaryEnabled,
  toast,
  onDataChanged,
  onOrdersChanged,
  onVerifyPayment,
  verifyingOrderId,
}: Props) {
  const [internalTab, setInternalTab] = useState<AdminTab>('orders');
  const tab = activeTab ?? internalTab;
  const setTab = (next: AdminTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [agents, setAgents] = useState<DeliveryAgentRow[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [coupons, setCoupons] = useState<AdminCouponRow[]>([]);
  const [refunds, setRefunds] = useState<AdminRefundRow[]>([]);
  const [tickets, setTickets] = useState<AdminTicketRow[]>([]);
  const [payouts, setPayouts] = useState<AdminPayoutRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [earnings, setEarnings] = useState<EarningsSummary | null>(null);
  const [feeSettings, setFeeSettings] = useState<FeeSettings | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  // Search & filter state
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [orderPaymentFilter, setOrderPaymentFilter] = useState('ALL');
  const [agentFilter, setAgentFilter] = useState<'ALL' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED'>('ALL');
  const [userSearch, setUserSearch] = useState('');
  const [complaintTab, setComplaintTab] = useState<'ALL' | 'USER' | 'RESTAURANT' | 'DELIVERY'>('ALL');
  const [ticketNotes, setTicketNotes] = useState<Record<string, string>>({});

  // Inline ban reason target
  const [banTarget, setBanTarget] = useState<{
    kind: 'restaurant' | 'agent' | 'user';
    id: string;
    name: string;
    action?: 'SUSPENDED' | 'REJECTED';
  } | null>(null);
  const [banReasonInput, setBanReasonInput] = useState('');

  // Per-restaurant commission draft
  const [commDrafts, setCommDrafts] = useState<Record<string, string>>({});

  // Add Delivery Agent form
  const [agentName, setAgentName] = useState('');
  const [agentEmail, setAgentEmail] = useState('');
  const [agentPhone, setAgentPhone] = useState('');
  const [agentArea, setAgentArea] = useState('');
  const [agentVehicleType, setAgentVehicleType] = useState<'BIKE' | 'SCOOTER' | 'EV' | 'CYCLE'>('BIKE');
  const [agentVehicleNo, setAgentVehicleNo] = useState('');
  const [agentInitStatus, setAgentInitStatus] = useState<'VERIFIED' | 'PENDING'>('VERIFIED');

  // Create restaurant form
  const [restName, setRestName] = useState('');
  const [restDesc, setRestDesc] = useState('');
  const [restCover, setRestCover] = useState('');
  const [restCuisines, setRestCuisines] = useState('North Indian, Thali');
  const [restCategory, setRestCategory] = useState<'Restaurant' | 'Cloud Kitchen' | 'Cafe' | 'Bakery' | 'Street Food'>('Restaurant');
  const [restPureVeg, setRestPureVeg] = useState(true);
  const [restPhone, setRestPhone] = useState('');
  const [restAddress, setRestAddress] = useState('');
  const [restLandmark, setRestLandmark] = useState('');
  const [restPincode, setRestPincode] = useState('335701');
  const [restCostForTwo, setRestCostForTwo] = useState('350');
  const [restPrepMins, setRestPrepMins] = useState('25');
  const [restCommPct, setRestCommPct] = useState('18');

  // Create complaint form
  const [cmpRole, setCmpRole] = useState<'USER' | 'RESTAURANT' | 'DELIVERY'>('USER');
  const [cmpName, setCmpName] = useState('');
  const [cmpContact, setCmpContact] = useState('');
  const [cmpOrderNo, setCmpOrderNo] = useState('');
  const [cmpCategory, setCmpCategory] = useState('ORDER_ISSUE');
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpDesc, setCmpDesc] = useState('');

  // Create coupon form
  const [cpnCode, setCpnCode] = useState('');
  const [cpnTitle, setCpnTitle] = useState('');
  const [cpnDesc, setCpnDesc] = useState('');
  const [cpnType, setCpnType] = useState<'PERCENTAGE' | 'FIXED' | 'FREE_DELIVERY'>('PERCENTAGE');
  const [cpnVal, setCpnVal] = useState('20');
  const [cpnMinOrder, setCpnMinOrder] = useState('149');
  const [cpnMaxDisc, setCpnMaxDisc] = useState('100');
  const [cpnDays, setCpnDays] = useState('30');
  const [cpnFirstOnly, setCpnFirstOnly] = useState(false);
  const [cpnLimit, setCpnLimit] = useState('1000');

  // Create refund form
  const [refundOrderId, setRefundOrderId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  // Payouts form
  const [payoutRestId, setPayoutRestId] = useState('');
  const [payoutComm, setPayoutComm] = useState('');
  const [settleRefs, setSettleRefs] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    await Promise.all([
      apiFetch<{ restaurants: Restaurant[] }>('/api/admin/restaurants').then((d) => setRestaurants(d.restaurants)).catch(() => {}),
      apiFetch<{ agents: DeliveryAgentRow[] }>('/api/admin/delivery-agents').then((d) => setAgents(d.agents)).catch(() => {}),
      apiFetch<{ users: AdminUserRow[] }>('/api/admin/users').then((d) => setUsers(d.users)).catch(() => {}),
      apiFetch<{ coupons: AdminCouponRow[] }>('/api/admin/coupons').then((d) => setCoupons(d.coupons)).catch(() => {}),
      apiFetch<{ refunds: AdminRefundRow[] }>('/api/admin/refunds').then((d) => setRefunds(d.refunds)).catch(() => {}),
      apiFetch<{ tickets: AdminTicketRow[] }>('/api/admin/tickets').then((d) => setTickets(d.tickets)).catch(() => {}),
      apiFetch<{ payouts: AdminPayoutRow[] }>('/api/admin/payouts').then((d) => setPayouts(d.payouts)).catch(() => {}),
      apiFetch<{ transactions: TransactionRow[] }>('/api/admin/transactions').then((d) => setTransactions(d.transactions)).catch(() => {}),
      apiFetch<{ earnings: EarningsSummary }>('/api/admin/earnings').then((d) => setEarnings(d.earnings)).catch(() => {}),
      apiFetch<{ settings: FeeSettings }>('/api/admin/settings').then((d) => setFeeSettings(d.settings)).catch(() => {}),
      apiFetch<{ logs: AuditLogRow[] }>('/api/admin/audit-logs').then((d) => setAuditLogs(d.logs)).catch(() => {}),
    ]);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll, orders.length]);

  const confirmBan = async () => {
    if (!banTarget) return;
    const reason = banReasonInput.trim();
    try {
      if (banTarget.kind === 'restaurant') {
        const res = await apiFetch<{ restaurant: Partial<Restaurant> }>(`/api/admin/restaurants/${banTarget.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isBanned: true, banReason: reason }),
        });
        setRestaurants((prev) =>
          prev.map((r) =>
            r.id === banTarget.id
              ? { ...r, isBanned: true, isOpen: false, banReason: res.restaurant.banReason ?? reason }
              : r
          )
        );
        toast(`${banTarget.name} has been banned`, 'info');
      } else if (banTarget.kind === 'agent') {
        const status = banTarget.action || 'SUSPENDED';
        const res = await apiFetch<{ agent: DeliveryAgentRow }>(
          `/api/admin/delivery-agents/${banTarget.id}/review`,
          { method: 'PATCH', body: JSON.stringify({ status, reason }) }
        );
        setAgents((prev) => prev.map((a) => (a.id === banTarget.id ? res.agent : a)));
        toast(
          `${banTarget.name} marked ${status === 'SUSPENDED' ? 'banned' : 'rejected'}`,
          'info'
        );
      } else {
        const res = await apiFetch<{ user: AdminUserRow }>(`/api/admin/users/${banTarget.id}/ban`, {
          method: 'PATCH',
          body: JSON.stringify({ isSuspended: true, reason }),
        });
        setUsers((prev) => prev.map((u) => (u.id === banTarget.id ? res.user : u)));
        toast(`${banTarget.name} account suspended`, 'info');
      }
      setBanTarget(null);
      setBanReasonInput('');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to apply action', 'error');
    }
  };

  // ---------------- ORDERS ----------------
  const handleOrderStatusChange = async (orderId: string, status: string) => {
    try {
      await apiFetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast(`Order moved to ${status}`, 'success');
      onOrdersChanged();
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update order status', 'error');
    }
  };

  // ---------------- DELIVERY AGENTS ----------------
  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ agent: DeliveryAgentRow }>('/api/admin/delivery-agents', {
        method: 'POST',
        body: JSON.stringify({
          name: agentName.trim(),
          email: agentEmail.trim(),
          phone: agentPhone.trim(),
          area: agentArea.trim(),
          vehicleType: agentVehicleType,
          vehicleNumber: agentVehicleNo.trim(),
          verificationStatus: agentInitStatus,
        }),
      });
      setAgents((prev) => [res.agent, ...prev.filter((a) => a.id !== res.agent.id)]);
      setAgentName('');
      setAgentEmail('');
      setAgentPhone('');
      setAgentArea('');
      setAgentVehicleNo('');
      toast('Delivery agent added', 'success');
      await loadAll();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to add delivery agent', 'error');
    }
  };

  const handleReviewAgent = async (id: string, status: DeliveryAgentRow['verificationStatus'], name: string) => {
    try {
      const res = await apiFetch<{ agent: DeliveryAgentRow }>(`/api/admin/delivery-agents/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setAgents((prev) => prev.map((a) => (a.id === id ? res.agent : a)));
      toast(`${name} marked ${status}`, 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update delivery agent', 'error');
    }
  };

  // ---------------- RESTAURANTS ----------------
  const handleCreateRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const cuisines = restCuisines.split(',').map((s) => s.trim()).filter(Boolean);
      await apiFetch('/api/admin/restaurants', {
        method: 'POST',
        body: JSON.stringify({
          name: restName.trim(),
          description: restDesc.trim(),
          coverImage: restCover.trim(),
          cuisines: cuisines.length > 0 ? cuisines : ['Indian'],
          category: restCategory,
          isPureVeg: restPureVeg,
          contactPhone: restPhone.trim(),
          addressLine1: restAddress.trim(),
          landmark: restLandmark.trim(),
          pincode: restPincode.trim() || '335701',
          averageCostForTwo: Number(restCostForTwo) || 350,
          avgPrepTimeMins: Number(restPrepMins) || 25,
          commissionPercent: Number(restCommPct) || 18,
        }),
      });
      setRestName('');
      setRestDesc('');
      setRestCover('');
      setRestPhone('');
      setRestAddress('');
      setRestLandmark('');
      toast('Restaurant created', 'success');
      await loadAll();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to create restaurant', 'error');
    }
  };

  const handlePatchRestaurant = async (
    id: string,
    patch: { isBanned?: boolean; isApproved?: boolean; isOpen?: boolean; commissionPercent?: number },
    msg: string
  ) => {
    try {
      await apiFetch(`/api/admin/restaurants/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      toast(msg, 'success');
      await loadAll();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update restaurant', 'error');
    }
  };

  const handleDeleteRestaurant = async (id: string, name: string) => {
    try {
      await apiFetch(`/api/admin/restaurants/${id}`, { method: 'DELETE' });
      setRestaurants((prev) => prev.filter((r) => r.id !== id));
      toast(`${name} removed`, 'info');
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to delete restaurant', 'error');
    }
  };

  // ---------------- USERS ----------------
  const handleChangeUserRole = async (userId: string, role: UserRole) => {
    try {
      const res = await apiFetch<{ user: AdminUserRow }>(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? res.user : u)));
      toast(`Role updated to ${role}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update role', 'error');
    }
  };

  const handleUnbanUser = async (userId: string, name: string) => {
    try {
      const res = await apiFetch<{ user: AdminUserRow }>(`/api/admin/users/${userId}/ban`, {
        method: 'PATCH',
        body: JSON.stringify({ isSuspended: false }),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? res.user : u)));
      toast(`${name} restored`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to unban user', 'error');
    }
  };

  // ---------------- COMPLAINTS ----------------
  const handleLogComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ ticket: AdminTicketRow }>('/api/admin/tickets', {
        method: 'POST',
        body: JSON.stringify({
          reporterRole: cmpRole,
          reporterName: cmpName.trim(),
          reporterContact: cmpContact.trim(),
          orderNumber: cmpOrderNo.trim() || undefined,
          category: cmpCategory,
          subject: cmpSubject.trim(),
          description: cmpDesc.trim(),
        }),
      });
      setTickets((prev) => [res.ticket, ...prev]);
      setCmpName('');
      setCmpContact('');
      setCmpOrderNo('');
      setCmpSubject('');
      setCmpDesc('');
      toast('Complaint logged', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not log complaint', 'error');
    }
  };

  const handleTicketUpdate = async (id: string, status: AdminTicketRow['status'], noteOverride?: string) => {
    try {
      const res = await apiFetch<{ ticket: AdminTicketRow }>(`/api/admin/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, adminNote: noteOverride ?? ticketNotes[id] }),
      });
      setTickets((prev) => prev.map((t) => (t.id === id ? res.ticket : t)));
      toast(`Complaint marked ${status}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update complaint', 'error');
    }
  };

  // ---------------- COUPONS ----------------
  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: cpnCode.trim().toUpperCase(),
          title: cpnTitle.trim(),
          description: cpnDesc.trim(),
          discountType: cpnType,
          discountValue: Number(cpnVal) || 0,
          minOrderAmount: Number(cpnMinOrder) || 0,
          maxDiscountAmount: Number(cpnMaxDisc) || 0,
          validDays: Number(cpnDays) || 30,
          firstOrderOnly: cpnFirstOnly,
          usageLimit: Number(cpnLimit) || 1000,
        }),
      });
      setCpnCode('');
      setCpnTitle('');
      setCpnDesc('');
      toast('Coupon created', 'success');
      await loadAll();
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to create coupon', 'error');
    }
  };

  const handleToggleCoupon = async (c: AdminCouponRow) => {
    try {
      await apiFetch(`/api/admin/coupons/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !c.isActive }),
      });
      setCoupons((prev) => prev.map((x) => (x.id === c.id ? { ...x, isActive: !c.isActive } : x)));
      toast(`Coupon ${!c.isActive ? 'activated' : 'paused'}`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update coupon', 'error');
    }
  };

  const handleDeleteCoupon = async (id: string) => {
    try {
      await apiFetch(`/api/admin/coupons/${id}`, { method: 'DELETE' });
      setCoupons((prev) => prev.filter((x) => x.id !== id));
      toast('Coupon deleted', 'info');
      onDataChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete coupon', 'error');
    }
  };

  // ---------------- REFUNDS & PAYOUTS ----------------
  const handleCreateRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ refund: AdminRefundRow }>('/api/admin/refunds', {
        method: 'POST',
        body: JSON.stringify({
          orderId: refundOrderId.trim(),
          amountRupees: Number(refundAmount),
          reason: refundReason.trim(),
        }),
      });
      setRefunds((prev) => [res.refund, ...prev]);
      setRefundOrderId('');
      setRefundAmount('');
      setRefundReason('');
      toast('Refund initiated', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create refund', 'error');
    }
  };

  const handleRefundStatus = async (id: string, status: AdminRefundRow['status']) => {
    try {
      const res = await apiFetch<{ refund: AdminRefundRow }>(`/api/admin/refunds/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setRefunds((prev) => prev.map((r) => (r.id === id ? res.refund : r)));
      toast(`Refund marked ${status}`, 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update refund', 'error');
    }
  };

  const handleGeneratePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/payouts', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: payoutRestId,
          commissionPercent: payoutComm ? Number(payoutComm) : undefined,
        }),
      });
      toast('Payout statement generated', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to generate payout', 'error');
    }
  };

  const handleSettlePayout = async (id: string) => {
    const ref = (settleRefs[id] || '').trim();
    if (ref.length < 3) {
      toast('Enter bank/UPI settlement reference ID', 'error');
      return;
    }
    try {
      const res = await apiFetch<{ payout: { id: string; status: 'SETTLED'; referenceId: string } }>(
        `/api/admin/payouts/${id}`,
        { method: 'PATCH', body: JSON.stringify({ referenceId: ref }) }
      );
      setPayouts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, status: res.payout.status, referenceId: res.payout.referenceId } : p))
      );
      toast('Payout settled', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to settle payout', 'error');
    }
  };

  // Filtered views
  const filteredOrders = orders.filter((o) => {
    if (orderStatusFilter !== 'ALL' && o.status !== orderStatusFilter) return false;
    if (orderPaymentFilter !== 'ALL' && o.paymentMethod !== orderPaymentFilter) return false;
    if (orderSearch.trim()) {
      const q = orderSearch.trim().toLowerCase();
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.restaurantSnapshot.name.toLowerCase().includes(q) ||
        (o.addressSnapshot?.recipientName || '').toLowerCase().includes(q) ||
        (o.utrReference || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredAgents = agents.filter((a) => agentFilter === 'ALL' || a.verificationStatus === agentFilter);
  const filteredUsers = users.filter((u) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.trim().toLowerCase();
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.phone.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  const userComplaintsCount = tickets.filter((t) => t.reporterRole === 'USER').length;
  const restComplaintsCount = tickets.filter((t) => t.reporterRole === 'RESTAURANT').length;
  const delComplaintsCount = tickets.filter((t) => t.reporterRole === 'DELIVERY').length;
  const openComplaintsCount = tickets.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length;
  const filteredTickets = tickets.filter((t) => complaintTab === 'ALL' || t.reporterRole === complaintTab);

  const pendingAgentsCount = agents.filter((a) => a.verificationStatus === 'PENDING').length;

  const tabs: { id: AdminTab; label: string }[] = [
    { id: 'overview', label: 'Overview KPIs' },
    { id: 'orders', label: `All Orders (${orders.length})` },
    { id: 'delivery', label: `Delivery Agents (${agents.length}${pendingAgentsCount > 0 ? ` · ${pendingAgentsCount} new` : ''})` },
    { id: 'restaurants', label: `Restaurants (${restaurants.length})` },
    { id: 'workflows', label: 'Approvals & Ops' },
    { id: 'users', label: `Users & Roles (${users.length})` },
    { id: 'rbac', label: 'Staff & RBAC' },
    { id: 'complaints', label: `Complaints (${openComplaintsCount}/${tickets.length})` },
    { id: 'transactions', label: `Transactions (${transactions.length})` },
    { id: 'earnings', label: 'My Earnings' },
    { id: 'fees', label: 'Fees & Commissions' },
    { id: 'coupons', label: `Coupons (${coupons.length})` },
    { id: 'refunds', label: `Refunds (${refunds.length})` },
    { id: 'payouts', label: `Payouts (${payouts.length})` },
    { id: 'zones', label: 'Delivery Zones' },
    { id: 'cms', label: 'Policies & CMS' },
    { id: 'audit', label: `Audit Log (${auditLogs.length})` },
  ];

  return (
    <section className="space-y-5 pt-4 border-t border-zinc-200 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold">Platform Control Center</h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Manage delivery fleet, restaurants, bans, orders, complaints, earnings, fees, coupons & payouts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onOrdersChanged();
            loadAll();
            onDataChanged();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh all
        </button>
      </div>

      {/* Inline Ban / Reject Reason Confirmation Bar (no window.prompt) */}
      {banTarget && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="text-xs text-red-800 dark:text-red-300 shrink-0">
            <strong>
              {banTarget.action === 'REJECTED' ? 'Reject' : 'Ban / Suspend'} {banTarget.name}
            </strong>
          </div>
          <input
            type="text"
            placeholder="Reason (optional, e.g. policy violation / invalid documents)"
            value={banReasonInput}
            onChange={(e) => setBanReasonInput(e.target.value)}
            className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-zinc-950"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={confirmBan}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => {
                setBanTarget(null);
                setBanReasonInput('');
              }}
              className="px-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Navigation tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              tab === t.id
                ? 'bg-[#D9480F] text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ALL ORDERS */}
      {tab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Search order #, kitchen, customer, UTR..."
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 w-64"
              />
              <select
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="ALL">All statuses</option>
                {ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                ))}
              </select>
              <select
                value={orderPaymentFilter}
                onChange={(e) => setOrderPaymentFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="ALL">All payments</option>
                <option value="RAZORPAY_UPI">Razorpay UPI</option>
                <option value="DIRECT_UPI">Direct UPI</option>
              </select>
            </div>
            <button
              type="button"
              disabled={filteredOrders.length === 0}
              onClick={() =>
                downloadSafeCsv(
                  `khao-ji-orders-${new Date().toISOString().slice(0, 10)}.csv`,
                  ['Order #', 'Kitchen', 'Customer', 'Status', 'Payment', 'UTR', 'Subtotal', 'Delivery', 'Platform Fee', 'Rain Fee', 'Other', 'GST', 'Total', 'Date'],
                  filteredOrders.map((o) => [
                    o.orderNumber,
                    o.restaurantSnapshot.name,
                    o.addressSnapshot?.recipientName || '',
                    o.status,
                    `${o.paymentMethod} (${o.paymentStatus})`,
                    o.utrReference || '',
                    o.pricing.subtotal,
                    o.pricing.deliveryFee,
                    o.pricing.platformFee,
                    o.pricing.rainFee || 0,
                    o.pricing.otherCharges || 0,
                    o.pricing.taxAmount,
                    o.pricing.grandTotal,
                    o.createdAt,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
            {filteredOrders.length === 0 ? (
              <p className="p-6 text-sm text-zinc-500">No orders found matching these filters.</p>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
                  <tr>
                    <th className="p-3 font-medium">Order</th>
                    <th className="p-3 font-medium">Kitchen / Customer</th>
                    <th className="p-3 font-medium">Payment</th>
                    <th className="p-3 font-medium">Breakdown</th>
                    <th className="p-3 font-medium">Total</th>
                    <th className="p-3 font-medium">Status</th>
                    <th className="p-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredOrders.map((o) => {
                    const needsUpiCheck =
                      o.paymentMethod === 'DIRECT_UPI' &&
                      (o.paymentStatus === 'PENDING' || o.paymentStatus === 'VERIFICATION_PENDING') &&
                      o.status !== 'CANCELLED';
                    return (
                      <tr key={o.id}>
                        <td className="p-3 whitespace-nowrap">
                          <p className="font-mono font-semibold">{o.orderNumber}</p>
                          <p className="text-[11px] text-zinc-500">{formatDateIST(o.createdAt)}</p>
                        </td>
                        <td className="p-3">
                          <p className="font-medium">{o.restaurantSnapshot.name}</p>
                          <p className="text-[11px] text-zinc-500">
                            {o.addressSnapshot?.recipientName || 'Customer'} · {o.fulfillmentType}
                          </p>
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <p className="font-medium">{o.paymentMethod}</p>
                          <p className="text-[11px] text-zinc-500">{o.paymentStatus.replace(/_/g, ' ')}</p>
                          {o.utrReference && <p className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">UTR: {o.utrReference}</p>}
                        </td>
                        <td className="p-3 text-[11px] text-zinc-500 font-mono whitespace-nowrap">
                          Sub {formatINR(o.pricing.subtotal)} · Plat {formatINR(o.pricing.platformFee)}
                          {o.pricing.rainFee ? ` · Rain ${formatINR(o.pricing.rainFee)}` : ''}
                          {o.pricing.otherCharges ? ` · Oth ${formatINR(o.pricing.otherCharges)}` : ''}
                        </td>
                        <td className="p-3 font-mono font-semibold whitespace-nowrap">
                          {formatINR(o.pricing.grandTotal)}
                        </td>
                        <td className="p-3">
                          <select
                            value={o.status}
                            onChange={(e) => handleOrderStatusChange(o.id, e.target.value)}
                            className="px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          >
                            {ORDER_STATUSES.map((s) => (
                              <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {needsUpiCheck ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={verifyingOrderId === o.id}
                                onClick={() => onVerifyPayment(o.id, 'APPROVE')}
                                className="px-2 py-1 text-[11px] font-semibold text-white bg-emerald-700 rounded"
                              >
                                Approve UPI
                              </button>
                              <button
                                type="button"
                                disabled={verifyingOrderId === o.id}
                                onClick={() => onVerifyPayment(o.id, 'REJECT')}
                                className="px-2 py-1 text-[11px] font-semibold text-red-700 border border-red-200 rounded"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-zinc-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* DELIVERY AGENTS FLEET */}
      {tab === 'delivery' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateAgent}
            className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit"
          >
            <h3 className="font-semibold text-sm flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-[#D9480F]" />
              Add delivery agent
            </h3>
            <input
              type="text"
              required
              placeholder="Full name"
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="email"
              required
              placeholder="Email address"
              value={agentEmail}
              onChange={(e) => setAgentEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="tel"
                required
                placeholder="10-digit phone"
                value={agentPhone}
                onChange={(e) => setAgentPhone(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Area / Zone"
                value={agentArea}
                onChange={(e) => setAgentArea(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={agentVehicleType}
                onChange={(e) => setAgentVehicleType(e.target.value as any)}
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="BIKE">Bike</option>
                <option value="SCOOTER">Scooter</option>
                <option value="EV">EV</option>
                <option value="CYCLE">Cycle</option>
              </select>
              <input
                type="text"
                required
                placeholder="Vehicle no. (RJ13...)"
                value={agentVehicleNo}
                onChange={(e) => setAgentVehicleNo(e.target.value.toUpperCase())}
                className="px-3 py-2 text-xs font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <select
              value={agentInitStatus}
              onChange={(e) => setAgentInitStatus(e.target.value as any)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              <option value="VERIFIED">Add as Approved / Verified</option>
              <option value="PENDING">Add as Pending Review</option>
            </select>
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Register delivery agent
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setAgentFilter(f)}
                  className={`px-2.5 py-1 text-xs rounded-lg border ${
                    agentFilter === f
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {f === 'SUSPENDED' ? 'BANNED' : f}
                </button>
              ))}
            </div>

            {filteredAgents.length === 0 ? (
              <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
                No delivery agents in this status yet. Add one on the left or approve an onboarding application.
              </div>
            ) : (
              filteredAgents.map((a) => (
                <div
                  key={a.id}
                  className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{a.name}</p>
                      <StatusBadge
                        label={a.verificationStatus === 'SUSPENDED' ? 'BANNED' : a.verificationStatus}
                        tone={
                          a.verificationStatus === 'VERIFIED'
                            ? 'green'
                            : a.verificationStatus === 'PENDING'
                            ? 'amber'
                            : 'red'
                        }
                      />
                      {a.isOnline && <StatusBadge label="ONLINE" tone="sky" />}
                    </div>
                    <p className="text-xs text-zinc-500">
                      {a.phone || '—'} · {a.email || '—'} {a.area ? `· ${a.area}` : ''}
                    </p>
                    <p className="text-[11px] text-zinc-500 font-mono">
                      {a.vehicleType} ({a.vehicleNumber}) · {a.completedDeliveries} deliveries · Earnings {formatINR(a.earningsBalance)}
                      {a.rating > 0 ? ` · ★ ${a.rating.toFixed(1)}` : ''}
                    </p>
                    {a.banReason && (
                      <p className="text-[11px] text-red-700 dark:text-red-400">Reason: {a.banReason}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {a.verificationStatus !== 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() => handleReviewAgent(a.id, 'VERIFIED', a.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {a.verificationStatus === 'SUSPENDED' ? 'Unban' : 'Approve'}
                      </button>
                    )}
                    {a.verificationStatus === 'PENDING' && (
                      <button
                        type="button"
                        onClick={() => {
                          setBanTarget({ kind: 'agent', id: a.id, name: a.name, action: 'REJECTED' });
                          setBanReasonInput('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 border border-red-200 dark:border-red-900 rounded-lg"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    )}
                    {a.verificationStatus !== 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setBanTarget({ kind: 'agent', id: a.id, name: a.name, action: 'SUSPENDED' });
                          setBanReasonInput('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Ban
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* RESTAURANTS (with Ban/Unban, Open/Close, Commission %) */}
      {tab === 'restaurants' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRestaurant}
            className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit"
          >
            <h3 className="font-semibold text-sm">Add restaurant / kitchen</h3>
            <input
              type="text"
              required
              placeholder="Kitchen name"
              value={restName}
              onChange={(e) => setRestName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <textarea
              rows={2}
              placeholder="Short description"
              value={restDesc}
              onChange={(e) => setRestDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <ImageUploadField
              label="Cover photo"
              folder="katora/restaurants"
              value={restCover}
              onChange={setRestCover}
              cloudinaryEnabled={cloudinaryEnabled}
            />
            <input
              type="text"
              required
              placeholder="Cuisines (comma separated)"
              value={restCuisines}
              onChange={(e) => setRestCuisines(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={restCategory}
                onChange={(e) => setRestCategory(e.target.value as any)}
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="Restaurant">Restaurant</option>
                <option value="Cloud Kitchen">Cloud Kitchen</option>
                <option value="Cafe">Cafe</option>
                <option value="Bakery">Bakery</option>
                <option value="Street Food">Street Food</option>
              </select>
              <label className="flex items-center gap-2 text-xs px-2">
                <input
                  type="checkbox"
                  checked={restPureVeg}
                  onChange={(e) => setRestPureVeg(e.target.checked)}
                  className="accent-[#D9480F]"
                />
                Pure Veg
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="tel"
                required
                placeholder="10-digit phone"
                value={restPhone}
                onChange={(e) => setRestPhone(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                required
                maxLength={6}
                placeholder="Pincode"
                value={restPincode}
                onChange={(e) => setRestPincode(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <input
              type="text"
              required
              placeholder="Street / Shop address"
              value={restAddress}
              onChange={(e) => setRestAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                placeholder="Cost/2"
                value={restCostForTwo}
                onChange={(e) => setRestCostForTwo(e.target.value)}
                className="px-2 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="number"
                placeholder="Prep m"
                value={restPrepMins}
                onChange={(e) => setRestPrepMins(e.target.value)}
                className="px-2 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="number"
                min={0}
                max={50}
                placeholder="Comm %"
                value={restCommPct}
                onChange={(e) => setRestCommPct(e.target.value)}
                className="px-2 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Create restaurant
            </button>
          </form>

          <div className="lg:col-span-8 space-y-2.5">
            {restaurants.map((r) => {
              const commVal = commDrafts[r.id] ?? String(r.commissionPercent ?? feeSettings?.defaultCommissionPercent ?? 18);
              return (
                <div
                  key={r.id}
                  className={`p-4 rounded-xl border space-y-2.5 ${
                    r.isBanned
                      ? 'bg-red-50/40 dark:bg-red-950/15 border-red-200 dark:border-red-900'
                      : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold truncate">{r.name}</p>
                        {r.isBanned ? (
                          <StatusBadge label="BANNED" tone="red" />
                        ) : r.isOpen ? (
                          <StatusBadge label="OPEN" tone="green" />
                        ) : (
                          <StatusBadge label="CLOSED" tone="neutral" />
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 truncate">
                        {r.category} · {r.cuisines.join(', ')} · {r.address?.line1}
                      </p>
                      {r.banReason && (
                        <p className="text-[11px] text-red-700 dark:text-red-400">Ban reason: {r.banReason}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1 text-xs">
                        <span className="text-zinc-500">Comm %</span>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          value={commVal}
                          onChange={(e) => setCommDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          className="w-14 px-2 py-1 text-xs font-mono rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handlePatchRestaurant(
                              r.id,
                              { commissionPercent: Math.min(50, Math.max(0, Number(commVal) || 0)) },
                              `${r.name} commission updated to ${commVal}%`
                            )
                          }
                          className="px-2 py-1 text-[11px] font-medium rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                        >
                          Save
                        </button>
                      </div>

                      {!r.isBanned && (
                        <button
                          type="button"
                          onClick={() =>
                            handlePatchRestaurant(
                              r.id,
                              { isOpen: !r.isOpen },
                              `${r.name} marked ${!r.isOpen ? 'open' : 'closed'}`
                            )
                          }
                          className="px-2.5 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                        >
                          {r.isOpen ? 'Close' : 'Open'}
                        </button>
                      )}

                      {r.isBanned ? (
                        <button
                          type="button"
                          onClick={() =>
                            handlePatchRestaurant(r.id, { isBanned: false, isOpen: true }, `${r.name} unbanned`)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Unban
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setBanTarget({ kind: 'restaurant', id: r.id, name: r.name });
                            setBanReasonInput('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 rounded-lg"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          Ban
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeleteRestaurant(r.id, r.name)}
                        aria-label={`Delete ${r.name}`}
                        className="p-1.5 text-zinc-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* USERS, ROLES & BANS */}
      {tab === 'users' && (
        <div className="space-y-3">
          <input
            type="text"
            placeholder="Search name, email, phone, role..."
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 w-64"
          />
          <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
            {filteredUsers.length === 0 ? (
              <p className="p-6 text-sm text-zinc-500">No users found.</p>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
                  <tr>
                    <th className="p-3 font-medium">Name</th>
                    <th className="p-3 font-medium">Contact</th>
                    <th className="p-3 font-medium">Points</th>
                    <th className="p-3 font-medium">Status</th>
                    <th className="p-3 font-medium">Role</th>
                    <th className="p-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="p-3 font-medium text-zinc-900 dark:text-zinc-100">
                        <p>{u.name}</p>
                        {u.banReason && <p className="text-[11px] text-red-600 font-normal">{u.banReason}</p>}
                      </td>
                      <td className="p-3 text-zinc-500">{u.email || u.phone || '—'}</td>
                      <td className="p-3 font-mono">{u.loyaltyPoints}</td>
                      <td className="p-3">
                        <StatusBadge
                          label={u.isSuspended ? 'BANNED' : 'ACTIVE'}
                          tone={u.isSuspended ? 'red' : 'green'}
                        />
                      </td>
                      <td className="p-3">
                        <select
                          value={u.role}
                          onChange={(e) => handleChangeUserRole(u.id, e.target.value as UserRole)}
                          className="px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3">
                        {u.isSuspended ? (
                          <button
                            type="button"
                            onClick={() => handleUnbanUser(u.id, u.name)}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                          >
                            Unban
                          </button>
                        ) : u.role !== 'SUPER_ADMIN' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setBanTarget({ kind: 'user', id: u.id, name: u.name });
                              setBanReasonInput('');
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-red-700 border border-red-200 dark:border-red-900 rounded-lg"
                          >
                            Ban
                          </button>
                        ) : (
                          <span className="text-[11px] text-zinc-400">Admin</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* COMPLAINTS (Users, Restaurants, Delivery Agents) */}
      {tab === 'complaints' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleLogComplaint}
            className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit"
          >
            <h3 className="font-semibold text-sm">Log complaint / ticket</h3>
            <select
              value={cmpRole}
              onChange={(e) => setCmpRole(e.target.value as any)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              <option value="USER">Customer / User Complaint</option>
              <option value="RESTAURANT">Restaurant Complaint</option>
              <option value="DELIVERY">Delivery Agent Complaint</option>
            </select>
            <input
              type="text"
              required
              placeholder="Reporter name (user / kitchen / rider)"
              value={cmpName}
              onChange={(e) => setCmpName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Phone / email"
                value={cmpContact}
                onChange={(e) => setCmpContact(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Order # (optional)"
                value={cmpOrderNo}
                onChange={(e) => setCmpOrderNo(e.target.value)}
                className="px-3 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <select
              value={cmpCategory}
              onChange={(e) => setCmpCategory(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              <option value="ORDER_ISSUE">Order issue</option>
              <option value="FOOD_QUALITY">Food quality</option>
              <option value="DELIVERY_DELAY">Delivery delay / rider issue</option>
              <option value="PAYMENT">Payment issue</option>
              <option value="REFUND">Refund issue</option>
              <option value="ACCOUNT">Account / ban appeal</option>
              <option value="APP_ISSUE">App issue</option>
            </select>
            <input
              type="text"
              required
              minLength={3}
              placeholder="Complaint subject"
              value={cmpSubject}
              onChange={(e) => setCmpSubject(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <textarea
              required
              minLength={5}
              rows={3}
              placeholder="Describe the issue..."
              value={cmpDesc}
              onChange={(e) => setCmpDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Log complaint
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['ALL', `All (${tickets.length})`],
                  ['USER', `Users (${userComplaintsCount})`],
                  ['RESTAURANT', `Restaurants (${restComplaintsCount})`],
                  ['DELIVERY', `Delivery Agents (${delComplaintsCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setComplaintTab(key)}
                  className={`px-3 py-1 text-xs rounded-lg border ${
                    complaintTab === key
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredTickets.length === 0 ? (
              <p className="text-sm text-zinc-500 p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                No complaints in this category yet.
              </p>
            ) : (
              filteredTickets.map((t) => (
                <div
                  key={t.id}
                  className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          label={t.reporterRole === 'USER' ? 'USER' : t.reporterRole === 'RESTAURANT' ? 'RESTAURANT' : 'DELIVERY'}
                          tone={t.reporterRole === 'USER' ? 'sky' : t.reporterRole === 'RESTAURANT' ? 'amber' : 'neutral'}
                        />
                        <p className="text-sm font-semibold">{t.subject}</p>
                      </div>
                      <p className="text-zinc-600 dark:text-zinc-300">{t.description}</p>
                      <p className="text-[11px] text-zinc-400">
                        From: <strong>{t.reporterName || 'Reporter'}</strong>
                        {t.reporterContact ? ` (${t.reporterContact})` : ''}
                        {t.orderNumber ? ` · Order ${t.orderNumber}` : ''}
                        {' · '}
                        {t.category.replace(/_/g, ' ')} · {formatDateIST(t.createdAt)}
                      </p>
                    </div>
                    <select
                      value={t.status}
                      onChange={(e) => handleTicketUpdate(t.id, e.target.value as any)}
                      className="px-2 py-1.5 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 shrink-0"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="IN_PROGRESS">IN PROGRESS</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add admin resolution note..."
                      value={ticketNotes[t.id] ?? t.adminNote ?? ''}
                      onChange={(e) => setTicketNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    />
                    <button
                      type="button"
                      onClick={() => handleTicketUpdate(t.id, t.status, ticketNotes[t.id] ?? t.adminNote ?? '')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                    >
                      Save note
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TRANSACTIONS + IMMUTABLE LEDGER & RECONCILIATION */}
      {tab === 'transactions' && (
        <div className="space-y-6">
          <TransactionsPanel transactions={transactions} />
          <LedgerReconciliationPanel toast={toast} />
        </div>
      )}

      {/* MY EARNINGS */}
      {tab === 'earnings' && <EarningsPanel earnings={earnings} />}

      {/* FEES & COMMISSIONS */}
      {tab === 'fees' && (
        <FeeSettingsPanel
          settings={feeSettings}
          onSaved={(next) => {
            setFeeSettings(next);
            loadAll();
          }}
          toast={toast}
        />
      )}

      {/* COUPONS CRUD */}
      {tab === 'coupons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateCoupon}
            className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit"
          >
            <h3 className="font-semibold text-sm">Create new coupon</h3>
            <input
              type="text"
              required
              placeholder="CODE (e.g. WELCOME50)"
              value={cpnCode}
              onChange={(e) => setCpnCode(e.target.value.toUpperCase())}
              className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="text"
              required
              placeholder="Title (e.g. Flat 20% Off)"
              value={cpnTitle}
              onChange={(e) => setCpnTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="text"
              required
              placeholder="Description"
              value={cpnDesc}
              onChange={(e) => setCpnDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={cpnType}
                onChange={(e) => setCpnType(e.target.value as any)}
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED">Fixed (₹)</option>
                <option value="FREE_DELIVERY">Free Delivery</option>
              </select>
              <input
                type="number"
                required
                placeholder="Value"
                value={cpnVal}
                onChange={(e) => setCpnVal(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                placeholder="Min ₹"
                value={cpnMinOrder}
                onChange={(e) => setCpnMinOrder(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="number"
                placeholder="Max ₹"
                value={cpnMaxDisc}
                onChange={(e) => setCpnMaxDisc(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="number"
                placeholder="Valid days"
                value={cpnDays}
                onChange={(e) => setCpnDays(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cpnFirstOnly}
                  onChange={(e) => setCpnFirstOnly(e.target.checked)}
                  className="accent-[#D9480F]"
                />
                First order only
              </label>
              <input
                type="number"
                min={1}
                placeholder="Usage limit"
                value={cpnLimit}
                onChange={(e) => setCpnLimit(e.target.value)}
                className="w-28 px-2 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Save coupon
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {coupons.map((c) => (
              <div
                key={c.id}
                className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    <span className="font-mono text-[#D9480F] mr-2">{c.code}</span>
                    {c.title}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {c.discountType} ({c.discountValue}) · Min {formatINR(c.minOrderAmount)} ·{' '}
                    {c.isActive ? 'Active' : 'Paused'}
                    {c.firstOrderOnly ? ' · 1st order only' : ''}
                    {typeof c.usedCount === 'number' ? ` · Used ${c.usedCount}/${c.usageLimit || '∞'}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleCoupon(c)}
                    className="px-2.5 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    {c.isActive ? 'Pause' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCoupon(c.id)}
                    aria-label={`Delete ${c.code}`}
                    className="p-1.5 text-zinc-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* REFUNDS */}
      {tab === 'refunds' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRefund}
            className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit"
          >
            <h3 className="font-semibold text-sm">Initiate refund</h3>
            <select
              required
              value={refundOrderId}
              onChange={(e) => {
                const id = e.target.value;
                setRefundOrderId(id);
                const ord = orders.find((o) => o.id === id);
                if (ord) setRefundAmount(String(ord.pricing.grandTotal));
              }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              <option value="">Select order...</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} — {formatINR(o.pricing.grandTotal)} ({o.paymentMethod})
                </option>
              ))}
            </select>
            <input
              type="number"
              required
              min={1}
              placeholder="Refund amount (₹)"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="text"
              required
              minLength={3}
              placeholder="Reason"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Create refund
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {refunds.length === 0 ? (
              <p className="text-sm text-zinc-500 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                No refunds recorded yet.
              </p>
            ) : (
              refunds.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3"
                >
                  <div className="text-xs space-y-0.5">
                    <p className="font-mono font-semibold text-sm">
                      {r.orderNumber || r.orderId} · {formatINR(r.amountRupees)}
                    </p>
                    <p className="text-zinc-500">
                      {r.reason} · {formatDateIST(r.createdAt)}
                    </p>
                  </div>
                  <select
                    value={r.status}
                    onChange={(e) => handleRefundStatus(r.id, e.target.value as any)}
                    className="px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  >
                    <option value="INITIATED">INITIATED</option>
                    <option value="PROCESSED">PROCESSED</option>
                    <option value="FAILED">FAILED</option>
                  </select>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* RESTAURANT PAYOUTS */}
      {tab === 'payouts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleGeneratePayout}
            className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit"
          >
            <h3 className="font-semibold text-sm">Generate restaurant payout</h3>
            <p className="text-xs text-zinc-500">
              Calculates gross subtotal from delivered orders minus commission %. Leave commission blank to use each restaurant’s configured rate.
            </p>
            <select
              required
              value={payoutRestId}
              onChange={(e) => setPayoutRestId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              <option value="">Select restaurant...</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.commissionPercent ?? feeSettings?.defaultCommissionPercent ?? 18}%)
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={50}
              placeholder={`Commission % (optional, default ${feeSettings?.defaultCommissionPercent ?? 18}%)`}
              value={payoutComm}
              onChange={(e) => setPayoutComm(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Generate payout statement
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {payouts.length === 0 ? (
              <p className="text-sm text-zinc-500 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                No payout statements generated yet.
              </p>
            ) : (
              payouts.map((p) => (
                <div
                  key={p.id}
                  className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{p.restaurantName || p.restaurantId}</p>
                      <p className="text-xs text-zinc-500 font-mono">
                        Gross {formatINR(p.grossAmount)} − Fee {formatINR(p.commissionAmount)} = Net{' '}
                        <strong className="text-zinc-900 dark:text-zinc-100">{formatINR(p.netAmount)}</strong>
                      </p>
                    </div>
                    <StatusBadge
                      label={p.status}
                      tone={p.status === 'SETTLED' ? 'green' : 'amber'}
                    />
                  </div>
                  {p.status === 'PENDING' ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Bank / UPI settlement ref ID"
                        value={settleRefs[p.id] || ''}
                        onChange={(e) => setSettleRefs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                      <button
                        type="button"
                        onClick={() => handleSettlePayout(p.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        Mark settled
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500 font-mono">Ref: {p.referenceId}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* OVERVIEW KPI ANALYTICS */}
      {tab === 'overview' && <OverviewAnalyticsPanel toast={toast} />}

      {/* MULTI-STEP APPROVALS, BONUS/PENALTY, REASSIGN & ESCALATIONS */}
      {tab === 'workflows' && (
        <AdminPartnerWorkflowPanel toast={toast} onOrdersChanged={onOrdersChanged} />
      )}

      {/* STAFF & GRANULAR RBAC */}
      {tab === 'rbac' && <AdminRbacPanel toast={toast} />}

      {/* DELIVERY ZONES */}
      {tab === 'zones' && <DeliveryZonesPanel toast={toast} />}

      {/* POLICIES & CMS */}
      {tab === 'cms' && <ContentCmsPanel toast={toast} />}

      {/* AUDIT LOG */}
      {tab === 'audit' && <AuditLogsPanel logs={auditLogs} />}
    </section>
  );
}
