import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  Shield,
  Ticket,
  UserCog,
} from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../lib/api';
import type { Order, Restaurant, UserRole } from '../lib/types';

type ToastFn = (msg: string, type?: 'success' | 'error' | 'info') => void;

interface AdminUserLite {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  adminSubRole?: string;
}

interface DeliveryAgentLite {
  id: string;
  userId: string;
  name: string;
  phone: string;
  verificationStatus: string;
  isOnline: boolean;
  earningsBalance: number;
}

interface TicketLite {
  id: string;
  subject: string;
  reporterName: string;
  reporterRole: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  assignedTo?: string;
  escalated?: boolean;
  adminNote?: string;
  createdAt: string;
}

interface RestaurantMetaResponse {
  meta: {
    approvalStatus: string;
    approvalRemarks: string;
    rejectionReason: string;
    approvalHistory: { status: string; remark: string; by: string; at: string }[];
    fssaiLicense: string;
    gstNumber: string;
    panNumber: string;
    bankAccountMasked: string;
  };
}

interface RbacResponse {
  subRole: string;
  permissions: string[];
  availableRoles: string[];
}

const APPROVAL_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'DOCUMENTS_REQUIRED',
  'REJECTED',
  'APPROVED',
  'SUSPENDED',
  'DEACTIVATED',
] as const;

export function AdminRbacPanel({ toast }: { toast: ToastFn }) {
  const [rbac, setRbac] = useState<RbacResponse | null>(null);
  const [users, setUsers] = useState<AdminUserLite[]>([]);
  const [selectedRoleMap, setSelectedRoleMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [meRes, usersRes] = await Promise.all([
        apiFetch<RbacResponse>('/api/admin/rbac/me'),
        apiFetch<{ users: AdminUserLite[] }>('/api/admin/users'),
      ]);
      setRbac(meRes);
      setUsers(usersRes.users);
      const nextMap: Record<string, string> = {};
      for (const u of usersRes.users) {
        if (u.adminSubRole) nextMap[u.id] = u.adminSubRole;
      }
      setSelectedRoleMap(nextMap);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load RBAC configuration', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAssignSubRole = async (userId: string) => {
    const adminSubRole = selectedRoleMap[userId] || 'OPERATIONS_ADMIN';
    try {
      await apiFetch(`/api/admin/users/${userId}/sub-role`, {
        method: 'PATCH',
        body: JSON.stringify({ adminSubRole }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, adminSubRole } : u))
      );
      toast(`Assigned sub-role ${adminSubRole}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to assign sub-role', 'error');
    }
  };

  const adminUsers = users.filter((u) => u.role === 'SUPER_ADMIN');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold inline-flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#D9480F]" />
            Admin Staff &amp; Granular RBAC
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Inspect your effective permissions and assign specialized sub-roles to admin accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {rbac && (
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">Your active sub-role:</span>
            <span className="px-2.5 py-0.5 text-xs font-mono font-semibold rounded bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              {rbac.subRole}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {rbac.permissions.map((perm) => (
              <span
                key={perm}
                className="px-2 py-0.5 text-[11px] font-mono rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
              >
                {perm}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
        <h4 className="text-sm font-semibold">Admin Accounts ({adminUsers.length})</h4>
        {adminUsers.length === 0 ? (
          <p className="text-xs text-zinc-500">No admin users loaded yet.</p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {adminUsers.map((u) => (
              <div
                key={u.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{u.name}</p>
                  <p className="text-xs text-zinc-500 truncate">
                    {u.email || u.phone} · Current: {u.adminSubRole || 'SUPER_ADMIN'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={selectedRoleMap[u.id] || u.adminSubRole || 'SUPER_ADMIN'}
                    onChange={(e) =>
                      setSelectedRoleMap((prev) => ({ ...prev, [u.id]: e.target.value }))
                    }
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  >
                    {(rbac?.availableRoles || ['SUPER_ADMIN']).map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleAssignSubRole(u.id)}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
                  >
                    Save
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminPartnerWorkflowPanel({
  toast,
  onOrdersChanged,
}: {
  toast: ToastFn;
  onOrdersChanged?: () => void;
}) {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [agents, setAgents] = useState<DeliveryAgentLite[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tickets, setTickets] = useState<TicketLite[]>([]);
  const [loading, setLoading] = useState(false);

  // Restaurant Approval workflow state
  const [selRestId, setSelRestId] = useState('');
  const [restMeta, setRestMeta] = useState<RestaurantMetaResponse['meta'] | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<(typeof APPROVAL_STATUSES)[number]>('UNDER_REVIEW');
  const [approvalRemark, setApprovalRemark] = useState('');

  // Rider Incentive / Penalty state
  const [selAgentId, setSelAgentId] = useState('');
  const [agentMeta, setAgentMeta] = useState<{ incentivesBalance?: number; penaltiesBalance?: number } | null>(null);
  const [adjKind, setAdjKind] = useState<'INCENTIVE' | 'PENALTY'>('INCENTIVE');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Order Reassignment state
  const [selOrderId, setSelOrderId] = useState('');
  const [selRiderUserId, setSelRiderUserId] = useState('');
  const [reassignReason, setReassignReason] = useState('');

  // Ticket Escalation state
  const [ticketEdits, setTicketEdits] = useState<
    Record<string, { status: TicketLite['status']; priority: NonNullable<TicketLite['priority']>; assignedTo: string; escalated: boolean; adminNote: string }>
  >({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [restRes, agentRes, orderRes, ticketRes] = await Promise.all([
        apiFetch<{ restaurants: Restaurant[] }>('/api/admin/restaurants'),
        apiFetch<{ agents: DeliveryAgentLite[] }>('/api/admin/delivery-agents'),
        apiFetch<{ orders: Order[] }>('/api/admin/orders'),
        apiFetch<{ tickets: TicketLite[] }>('/api/admin/tickets'),
      ]);
      setRestaurants(restRes.restaurants);
      setAgents(agentRes.agents);
      setOrders(orderRes.orders);
      setTickets(ticketRes.tickets);
      setSelRestId((prev) => prev || restRes.restaurants[0]?.id || '');
      setSelAgentId((prev) => prev || agentRes.agents[0]?.id || '');
      setSelOrderId((prev) => prev || orderRes.orders[0]?.id || '');
      const verified = agentRes.agents.filter((a) => a.verificationStatus === 'VERIFIED');
      setSelRiderUserId((prev) => prev || verified[0]?.userId || agentRes.agents[0]?.userId || '');
      const nextEdits: typeof ticketEdits = {};
      for (const t of ticketRes.tickets) {
        nextEdits[t.id] = {
          status: t.status,
          priority: t.priority || 'MEDIUM',
          assignedTo: t.assignedTo || '',
          escalated: Boolean(t.escalated),
          adminNote: t.adminNote || '',
        };
      }
      setTicketEdits(nextEdits);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load workflow data', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selRestId) return;
    apiFetch<RestaurantMetaResponse>(`/api/admin/restaurants/${selRestId}/meta`)
      .then((res) => {
        setRestMeta(res.meta);
        if ((APPROVAL_STATUSES as readonly string[]).includes(res.meta.approvalStatus)) {
          setApprovalStatus(res.meta.approvalStatus as (typeof APPROVAL_STATUSES)[number]);
        }
      })
      .catch(() => setRestMeta(null));
  }, [selRestId]);

  useEffect(() => {
    if (!selAgentId) return;
    apiFetch<{ meta: { incentivesBalance?: number; penaltiesBalance?: number } }>(
      `/api/admin/delivery-agents/${selAgentId}/meta`
    )
      .then((res) => setAgentMeta(res.meta))
      .catch(() => setAgentMeta(null));
  }, [selAgentId]);

  const handleSaveApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selRestId) return;
    try {
      const res = await apiFetch<RestaurantMetaResponse>(
        `/api/admin/restaurants/${selRestId}/approval`,
        {
          method: 'POST',
          body: JSON.stringify({ status: approvalStatus, remark: approvalRemark.trim() }),
        }
      );
      setRestMeta(res.meta);
      setApprovalRemark('');
      toast(`Restaurant status updated to ${approvalStatus}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update approval status', 'error');
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selAgentId) return;
    try {
      const res = await apiFetch<{ meta: { incentivesBalance?: number; penaltiesBalance?: number } }>(
        `/api/admin/delivery-agents/${selAgentId}/adjustment`,
        {
          method: 'POST',
          body: JSON.stringify({
            kind: adjKind,
            amount: Number(adjAmount),
            reason: adjReason.trim(),
          }),
        }
      );
      setAgentMeta(res.meta);
      setAdjAmount('');
      setAdjReason('');
      toast(`${adjKind === 'INCENTIVE' ? 'Bonus credited' : 'Penalty recorded'}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to record adjustment', 'error');
    }
  };

  const handleReassignOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selOrderId || !selRiderUserId) return;
    try {
      await apiFetch(`/api/admin/orders/${selOrderId}/reassign`, {
        method: 'POST',
        body: JSON.stringify({
          partnerUserId: selRiderUserId,
          reason: reassignReason.trim(),
        }),
      });
      setReassignReason('');
      toast('Delivery partner reassigned & notified', 'success');
      onOrdersChanged?.();
      loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to reassign order', 'error');
    }
  };

  const handleUpdateTicket = async (ticketId: string) => {
    const edit = ticketEdits[ticketId];
    if (!edit) return;
    try {
      await apiFetch(`/api/admin/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: edit.status,
          priority: edit.priority,
          assignedTo: edit.assignedTo.trim(),
          escalated: edit.escalated,
          adminNote: edit.adminNote.trim(),
        }),
      });
      toast('Ticket escalation & priority saved', 'success');
      loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update ticket', 'error');
    }
  };

  const activeOrders = orders.filter((o) =>
    !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold inline-flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#D9480F]" />
            Approvals, Rider Adjustments, Reassignment &amp; Escalations
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Multi-step restaurant compliance workflow, rider bonuses/penalties, manual dispatch reassignment, and ticket prioritization.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Restaurant Approval Workflow */}
      <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
        <h4 className="text-sm font-semibold inline-flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          Restaurant Multi-Step Approval Workflow
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form onSubmit={handleSaveApproval} className="space-y-3">
            <select
              value={selRestId}
              onChange={(e) => setSelRestId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <select
              value={approvalStatus}
              onChange={(e) =>
                setApprovalStatus(e.target.value as (typeof APPROVAL_STATUSES)[number])
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              {APPROVAL_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Admin remarks / rejection reason / missing docs"
              value={approvalRemark}
              onChange={(e) => setApprovalRemark(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <button
              type="submit"
              disabled={!selRestId}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg disabled:opacity-50"
            >
              Record Approval Step
            </button>
          </form>

          <div className="space-y-2 text-xs">
            {restMeta ? (
              <>
                <p>
                  Current status:{' '}
                  <strong className="font-mono text-[#D9480F]">{restMeta.approvalStatus}</strong>
                </p>
                {restMeta.fssaiLicense && <p className="text-zinc-500">FSSAI: {restMeta.fssaiLicense}</p>}
                {restMeta.gstNumber && <p className="text-zinc-500">GST: {restMeta.gstNumber}</p>}
                <div className="max-h-40 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg p-2.5 bg-zinc-50/50 dark:bg-zinc-950/40">
                  {restMeta.approvalHistory.length === 0 ? (
                    <p className="text-zinc-500">No approval history recorded yet.</p>
                  ) : (
                    restMeta.approvalHistory.map((h, idx) => (
                      <div key={idx} className="py-1.5 space-y-0.5">
                        <p className="font-mono font-semibold text-[11px]">
                          {h.status} · <span className="text-zinc-500">{h.by}</span>
                        </p>
                        {h.remark && <p className="text-zinc-600 dark:text-zinc-400">{h.remark}</p>}
                        <p className="text-[10px] text-zinc-400">{formatDateIST(h.at)}</p>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <p className="text-zinc-500">Select a restaurant to view compliance &amp; history.</p>
            )}
          </div>
        </div>
      </div>

      {/* Rider Incentives / Penalties + Manual Reassignment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveAdjustment}
          className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
        >
          <h4 className="text-sm font-semibold inline-flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-600" />
            Delivery Partner Incentives / Penalties
          </h4>
          <select
            value={selAgentId}
            onChange={(e) => setSelAgentId(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          >
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.verificationStatus}) — Balance {formatINR(a.earningsBalance || 0)}
              </option>
            ))}
          </select>
          {agentMeta && (
            <p className="text-[11px] text-zinc-500 font-mono">
              Bonus total: +{formatINR(agentMeta.incentivesBalance || 0)} · Penalty total: -{formatINR(agentMeta.penaltiesBalance || 0)}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <select
              value={adjKind}
              onChange={(e) => setAdjKind(e.target.value as 'INCENTIVE' | 'PENALTY')}
              className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              <option value="INCENTIVE">Incentive / Bonus</option>
              <option value="PENALTY">Penalty / Deduction</option>
            </select>
            <input
              type="number"
              required
              min={1}
              max={100000}
              placeholder="Amount (₹)"
              value={adjAmount}
              onChange={(e) => setAdjAmount(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <input
            type="text"
            required
            minLength={3}
            placeholder="Reason (e.g. Rain peak bonus / Late handover)"
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
          <button
            type="submit"
            disabled={!selAgentId}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
          >
            Post Ledger Adjustment
          </button>
        </form>

        <form
          onSubmit={handleReassignOrder}
          className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
        >
          <h4 className="text-sm font-semibold inline-flex items-center gap-2">
            <UserCog className="w-4 h-4 text-blue-600" />
            Manual Order Rider Reassignment
          </h4>
          <select
            value={selOrderId}
            onChange={(e) => setSelOrderId(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          >
            {activeOrders.length === 0 ? (
              <option value="">No active orders available</option>
            ) : (
              activeOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} · {o.status} · {o.restaurantSnapshot.name}
                </option>
              ))
            )}
          </select>
          <select
            value={selRiderUserId}
            onChange={(e) => setSelRiderUserId(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          >
            {agents.map((a) => (
              <option key={a.id} value={a.userId}>
                {a.name} ({a.isOnline ? 'Online' : 'Offline'} · {a.verificationStatus})
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            minLength={3}
            placeholder="Reason for reassignment (e.g. bike breakdown)"
            value={reassignReason}
            onChange={(e) => setReassignReason(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
          <button
            type="submit"
            disabled={!selOrderId || !selRiderUserId || activeOrders.length === 0}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
          >
            Reassign &amp; Notify Rider
          </button>
        </form>
      </div>

      {/* Support Ticket Priority / Escalation / Assignment */}
      <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
        <h4 className="text-sm font-semibold inline-flex items-center gap-2">
          <Ticket className="w-4 h-4 text-[#D9480F]" />
          Support Ticket Priority, Assignment &amp; Escalation ({tickets.length})
        </h4>
        {tickets.length === 0 ? (
          <p className="text-xs text-zinc-500">No support tickets yet.</p>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {tickets.map((t) => {
              const edit = ticketEdits[t.id] || {
                status: t.status,
                priority: t.priority || 'MEDIUM',
                assignedTo: t.assignedTo || '',
                escalated: Boolean(t.escalated),
                adminNote: t.adminNote || '',
              };
              return (
                <div key={t.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{t.subject}</span>
                      {edit.escalated && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300 border border-red-200 dark:border-red-800">
                          <AlertTriangle className="w-3 h-3" /> Escalated
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-zinc-500">
                      {t.reporterName} ({t.reporterRole}) · {formatDateIST(t.createdAt)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                    <select
                      value={edit.status}
                      onChange={(e) =>
                        setTicketEdits((prev) => ({
                          ...prev,
                          [t.id]: { ...edit, status: e.target.value as TicketLite['status'] },
                        }))
                      }
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                    <select
                      value={edit.priority}
                      onChange={(e) =>
                        setTicketEdits((prev) => ({
                          ...prev,
                          [t.id]: {
                            ...edit,
                            priority: e.target.value as NonNullable<TicketLite['priority']>,
                          },
                        }))
                      }
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    >
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                      <option value="URGENT">URGENT</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Assign to agent..."
                      value={edit.assignedTo}
                      onChange={(e) =>
                        setTicketEdits((prev) => ({
                          ...prev,
                          [t.id]: { ...edit, assignedTo: e.target.value },
                        }))
                      }
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs px-2">
                      <input
                        type="checkbox"
                        checked={edit.escalated}
                        onChange={(e) =>
                          setTicketEdits((prev) => ({
                            ...prev,
                            [t.id]: { ...edit, escalated: e.target.checked },
                          }))
                        }
                      />
                      Escalate
                    </label>
                    <button
                      type="button"
                      onClick={() => handleUpdateTicket(t.id)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
                    >
                      Update Ticket
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <AdminDeliveryRulesPanel toast={toast} />
    </div>
  );
}

function AdminDeliveryRulesPanel({
  toast,
}: {
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [rules, setRules] = useState<any>(null);
  const [live, setLive] = useState<{ agents: any[]; activeDeliveries: any[]; sosEvents: any[] } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<{ rules: any }>('/api/admin/delivery-rules').then((r) => setRules(r.rules)).catch(() => {});
    apiFetch<{ agents: any[]; activeDeliveries: any[]; sosEvents: any[] }>('/api/admin/delivery-live')
      .then(setLive)
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rules) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ rules: any }>('/api/admin/delivery-rules', {
        method: 'PATCH',
        body: JSON.stringify({
          baseFeePerOrder: Number(rules.baseFeePerOrder) || 25,
          perKmRate: Number(rules.perKmRate) || 8,
          peakHourBonus: Number(rules.peakHourBonus) || 0,
          rainBonus: Number(rules.rainBonus) || 0,
          rainModeActive: Boolean(rules.rainModeActive),
          surgeBonus: Number(rules.surgeBonus) || 0,
          fiveDeliveryBonus: Number(rules.fiveDeliveryBonus) || 0,
          tenDeliveryBonus: Number(rules.tenDeliveryBonus) || 0,
          weeklyTargetCount: Number(rules.weeklyTargetCount) || 35,
          weeklyTargetBonus: Number(rules.weeklyTargetBonus) || 0,
          minWithdrawalAmount: Number(rules.minWithdrawalAmount) || 100,
        }),
      });
      setRules(res.rules);
      toast('Delivery payout & incentive rules saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save delivery rules', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!rules) return null;

  return (
    <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-base font-semibold">Delivery Payout Rules, Incentives &amp; Live SOS</h3>
        {live && (
          <span className="text-xs font-mono text-zinc-500">
            Online Riders: {live.agents.filter((a) => a.isOnline).length} · Active Drops: {live.activeDeliveries.length} · SOS: {live.sosEvents.filter((s) => !s.resolved).length}
          </span>
        )}
      </div>

      {live && live.sosEvents.length > 0 && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 space-y-1 text-xs">
          <p className="font-bold text-red-800 dark:text-red-300">Recent Emergency SOS Alerts</p>
          {live.sosEvents.slice(0, 3).map((s) => (
            <p key={s.id} className="text-red-900 dark:text-red-200">
              <strong>{s.userName}</strong>: {s.note}
              {typeof s.lat === 'number' && typeof s.lng === 'number' ? ` (${s.lat.toFixed(4)}, ${s.lng.toFixed(4)})` : ''}
            </p>
          ))}
        </div>
      )}

      <form onSubmit={saveRules} className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        {[
          ['baseFeePerOrder', 'Base Fee (₹)'],
          ['perKmRate', 'Per km Rate (₹)'],
          ['peakHourBonus', 'Peak Bonus (₹)'],
          ['rainBonus', 'Rain Bonus (₹)'],
          ['surgeBonus', 'Surge / Weekend (₹)'],
          ['fiveDeliveryBonus', '5-Order Target (₹)'],
          ['tenDeliveryBonus', '10-Order Target (₹)'],
          ['minWithdrawalAmount', 'Min Withdrawal (₹)'],
        ].map(([key, label]) => (
          <label key={key} className="space-y-1">
            <span className="text-zinc-500">{label}</span>
            <input
              type="number"
              min={0}
              value={rules[key] ?? 0}
              onChange={(e) => setRules((r: any) => ({ ...r, [key]: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono"
            />
          </label>
        ))}
        <label className="col-span-2 flex items-center gap-2 pt-2">
          <input
            type="checkbox"
            checked={Boolean(rules.rainModeActive)}
            onChange={(e) => setRules((r: any) => ({ ...r, rainModeActive: e.target.checked }))}
          />
          Enable Rain Mode Surge Bonus across all delivery orders
        </label>
        <div className="col-span-2 flex justify-end items-center">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save Delivery Rules'}
          </button>
        </div>
      </form>
    </div>
  );
}

