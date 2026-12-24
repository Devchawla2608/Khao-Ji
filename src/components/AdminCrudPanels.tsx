import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../lib/api';
import type { Order, Restaurant, UserRole } from '../lib/types';
import { ImageUploadField } from './ImageUploadField';

type CrudTab = 'restaurants' | 'users' | 'coupons' | 'refunds' | 'tickets' | 'payouts';

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  isVerified: boolean;
  loyaltyPoints: number;
  referralCode: string;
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
  subject: string;
  description: string;
  category: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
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
  cloudinaryEnabled: boolean;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onDataChanged: () => void;
}

const ROLES: UserRole[] = ['CUSTOMER', 'RESTAURANT_OWNER', 'DELIVERY_PARTNER', 'SUPER_ADMIN'];

export function AdminCrudPanels({ orders, cloudinaryEnabled, toast, onDataChanged }: Props) {
  const [tab, setTab] = useState<CrudTab>('restaurants');

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [coupons, setCoupons] = useState<AdminCouponRow[]>([]);
  const [refunds, setRefunds] = useState<AdminRefundRow[]>([]);
  const [tickets, setTickets] = useState<AdminTicketRow[]>([]);
  const [payouts, setPayouts] = useState<AdminPayoutRow[]>([]);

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

  // Create coupon form
  const [cpnCode, setCpnCode] = useState('');
  const [cpnTitle, setCpnTitle] = useState('');
  const [cpnDesc, setCpnDesc] = useState('');
  const [cpnType, setCpnType] = useState<'PERCENTAGE' | 'FIXED' | 'FREE_DELIVERY'>('PERCENTAGE');
  const [cpnVal, setCpnVal] = useState('20');
  const [cpnMinOrder, setCpnMinOrder] = useState('149');
  const [cpnMaxDisc, setCpnMaxDisc] = useState('100');
  const [cpnDays, setCpnDays] = useState('30');

  // Create refund form
  const [refundOrderId, setRefundOrderId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  // Payouts form
  const [payoutRestId, setPayoutRestId] = useState('');
  const [payoutComm, setPayoutComm] = useState('15');
  const [settleRefs, setSettleRefs] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    await Promise.all([
      apiFetch<{ restaurants: Restaurant[] }>('/api/admin/restaurants').then((d) => setRestaurants(d.restaurants)).catch(() => {}),
      apiFetch<{ users: AdminUserRow[] }>('/api/admin/users').then((d) => setUsers(d.users)).catch(() => {}),
      apiFetch<{ coupons: AdminCouponRow[] }>('/api/admin/coupons').then((d) => setCoupons(d.coupons)).catch(() => {}),
      apiFetch<{ refunds: AdminRefundRow[] }>('/api/admin/refunds').then((d) => setRefunds(d.refunds)).catch(() => {}),
      apiFetch<{ tickets: AdminTicketRow[] }>('/api/admin/tickets').then((d) => setTickets(d.tickets)).catch(() => {}),
      apiFetch<{ payouts: AdminPayoutRow[] }>('/api/admin/payouts').then((d) => setPayouts(d.payouts)).catch(() => {}),
    ]);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const cuisines = restCuisines
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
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

  const handleChangeUserRole = async (userId: string, role: UserRole) => {
    try {
      const res = await apiFetch<{ user: AdminUserRow }>(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role: res.user.role } : u)));
      toast(`Role updated to ${role}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update role', 'error');
    }
  };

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
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update refund', 'error');
    }
  };

  const handleTicketStatus = async (id: string, status: AdminTicketRow['status']) => {
    try {
      const res = await apiFetch<{ ticket: AdminTicketRow }>(`/api/admin/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setTickets((prev) => prev.map((t) => (t.id === id ? res.ticket : t)));
      toast(`Ticket marked ${status}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update ticket', 'error');
    }
  };

  const handleGeneratePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/payouts', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: payoutRestId,
          commissionPercent: Number(payoutComm) || 15,
        }),
      });
      toast('Payout generated from delivered orders', 'success');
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
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to settle payout', 'error');
    }
  };

  const tabs: { id: CrudTab; label: string }[] = [
    { id: 'restaurants', label: `Restaurants (${restaurants.length})` },
    { id: 'users', label: `Users & Roles (${users.length})` },
    { id: 'coupons', label: `Coupons (${coupons.length})` },
    { id: 'refunds', label: `Refunds (${refunds.length})` },
    { id: 'tickets', label: `Support (${tickets.length})` },
    { id: 'payouts', label: `Payouts (${payouts.length})` },
  ];

  return (
    <section className="space-y-5 pt-6 border-t border-zinc-200 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold">Operations & CRUD Management</h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            All changes save directly to MongoDB Atlas.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
        >
          Refresh all
        </button>
      </div>

      {/* Section tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
              tab === t.id
                ? 'bg-[#D9480F] text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* RESTAURANTS CRUD */}
      {tab === 'restaurants' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRestaurant}
            className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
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
            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="text"
                placeholder="Landmark"
                value={restLandmark}
                onChange={(e) => setRestLandmark(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="number"
                placeholder="Cost for 2"
                value={restCostForTwo}
                onChange={(e) => setRestCostForTwo(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="number"
                placeholder="Prep mins"
                value={restPrepMins}
                onChange={(e) => setRestPrepMins(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Create restaurant
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {restaurants.map((r) => (
              <div
                key={r.id}
                className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{r.name}</p>
                  <p className="text-xs text-zinc-500 truncate">
                    {r.category} · {r.cuisines.join(', ')} · {r.address?.line1}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteRestaurant(r.id, r.name)}
                  aria-label={`Delete ${r.name}`}
                  className="p-2 text-zinc-400 hover:text-red-600 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* USERS & ROLES */}
      {tab === 'users' && (
        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
              <tr>
                <th className="p-3 font-medium">Name</th>
                <th className="p-3 font-medium">Contact</th>
                <th className="p-3 font-medium">Points</th>
                <th className="p-3 font-medium">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="p-3 font-medium text-zinc-900 dark:text-zinc-100">{u.name}</td>
                  <td className="p-3 text-zinc-500">{u.email || u.phone || '—'}</td>
                  <td className="p-3 font-mono">{u.loyaltyPoints}</td>
                  <td className="p-3">
                    <select
                      value={u.role}
                      onChange={(e) => handleChangeUserRole(u.id, e.target.value as UserRole)}
                      className="px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* COUPONS CRUD */}
      {tab === 'coupons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateCoupon}
            className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
          >
            <h3 className="font-semibold text-sm">Create coupon</h3>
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
            <div className="grid grid-cols-3 gap-2.5">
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
                placeholder="Days"
                value={cpnDays}
                onChange={(e) => setCpnDays(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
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

      {/* REFUNDS CRUD */}
      {tab === 'refunds' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRefund}
            className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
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

      {/* SUPPORT TICKETS */}
      {tab === 'tickets' && (
        <div className="space-y-2.5">
          {tickets.length === 0 ? (
            <p className="text-sm text-zinc-500 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              No customer support tickets yet.
            </p>
          ) : (
            tickets.map((t) => (
              <div
                key={t.id}
                className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs space-y-0.5">
                  <p className="text-sm font-semibold">{t.subject}</p>
                  <p className="text-zinc-500">{t.description}</p>
                  <p className="text-[11px] text-zinc-400">
                    {t.category.replace(/_/g, ' ')} · {formatDateIST(t.createdAt)}
                  </p>
                </div>
                <select
                  value={t.status}
                  onChange={(e) => handleTicketStatus(t.id, e.target.value as any)}
                  className="px-2 py-1.5 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 shrink-0"
                >
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
              </div>
            ))
          )}
        </div>
      )}

      {/* RESTAURANT PAYOUTS */}
      {tab === 'payouts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleGeneratePayout}
            className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
          >
            <h3 className="font-semibold text-sm">Generate restaurant payout</h3>
            <p className="text-xs text-zinc-500">
              Calculates gross subtotal from delivered orders minus platform commission.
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
                  {r.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              required
              min={0}
              max={50}
              placeholder="Commission %"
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
                    <span className="text-xs font-mono font-semibold text-[#D9480F]">{p.status}</span>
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
    </section>
  );
}
