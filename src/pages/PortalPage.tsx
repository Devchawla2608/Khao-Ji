import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import type { Order, User } from '../lib/types';
import { AdminCrudPanels, type AdminTab } from '../components/AdminCrudPanels';

interface PortalSummary {
  summary: {
    restaurantsCount: number;
    menuItemsCount: number;
    couponsCount: number;
    ordersCount: number;
    usersCount: number;
    pendingInquiries: number;
  };
  database: { configured: boolean; connected: boolean; mode: string };
  collections: string[];
}

interface AdminStatus {
  configured: boolean;
  envManaged: boolean;
  hasAdmin: boolean;
}

interface Inquiry {
  id: string;
  type: 'RESTAURANT' | 'DELIVERY';
  name: string;
  businessName?: string;
  phone: string;
  email: string;
  area: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  hasAccount?: boolean;
  accountRole?: string | null;
  createdAt: string;
}

export function PortalPage({
  portal,
}: {
  portal: 'restaurant' | 'delivery' | 'admin';
}) {
  const { user, setSession, logout, navigate, health, toast } = useApp();
  const [data, setData] = useState<PortalSummary | null>(null);
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [area, setArea] = useState('');
  const [submitted, setSubmitted] = useState(false);

  // Admin state
  const [adminStatus, setAdminStatus] = useState<AdminStatus | null>(null);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [adminError, setAdminError] = useState('');
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [adminOrders, setAdminOrders] = useState<Order[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [verifyingOrderId, setVerifyingOrderId] = useState<string | null>(null);
  const [adminTab, setAdminTab] = useState<AdminTab>('orders');

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const loadSummary = useCallback(() => {
    apiFetch<PortalSummary>('/api/portal/summary')
      .then(setData)
      .catch(() => {});
  }, []);

  const loadAdminStatus = useCallback(() => {
    if (portal !== 'admin') return;
    apiFetch<AdminStatus>('/api/admin/status')
      .then(setAdminStatus)
      .catch(() => {});
  }, [portal]);

  const loadAdminOrders = useCallback(() => {
    if (portal !== 'admin' || !isSuperAdmin) return;
    apiFetch<{ orders: Order[] }>('/api/admin/orders')
      .then((res) => setAdminOrders(res.orders))
      .catch(() => {});
    apiFetch<{ inquiries: Inquiry[] }>('/api/admin/inquiries')
      .then((res) => setInquiries(res.inquiries))
      .catch(() => {});
  }, [portal, isSuperAdmin]);

  useEffect(() => {
    loadSummary();
    loadAdminStatus();
  }, [loadSummary, loadAdminStatus]);

  useEffect(() => {
    loadAdminOrders();
  }, [loadAdminOrders]);

  const meta = {
    restaurant: {
      phase: 'Phase 2',
      title: 'Restaurant Owner Dashboard',
      subtitle:
        'Database collections (restaurants, restaurantOwners, restaurantOperatingHours, foodCategories, foodItems, foodCustomizations, restaurantPayouts) are provisioned. Full menu editor & order acceptance UI is scheduled for Phase 2.',
    },
    delivery: {
      phase: 'Phase 3',
      title: 'Delivery Partner Dashboard',
      subtitle:
        'Database collections (deliveryPartners, deliveryAssignments, deliveryLocations with 2dsphere index) are provisioned. Partner verification, live GPS sharing, and earnings UI is scheduled for Phase 3.',
    },
    admin: {
      phase: 'Super Admin',
      title: 'Super Admin Console',
      subtitle:
        'Manage delivery agents, restaurants, bans, all orders, complaints, transactions, earnings, commissions, fees, coupons, refunds & payouts.',
    },
  }[portal];

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/onboarding/partner', {
        method: 'POST',
        body: JSON.stringify({
          type: portal === 'delivery' ? 'DELIVERY' : 'RESTAURANT',
          name,
          businessName: portal === 'delivery' ? undefined : businessName,
          phone,
          email,
          area,
        }),
      });
      setSubmitted(true);
      toast('Onboarding application saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to submit application', 'error');
    }
  };

  const handleAdminBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    if (adminPassword.length < 8) {
      setAdminError('Password must be at least 8 characters.');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setAdminError('Passwords do not match.');
      return;
    }
    setAdminSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/admin/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          name: adminName.trim(),
          email: adminEmail.trim(),
          password: adminPassword,
        }),
      });
      setSession(res.token, res.user);
      setAdminPassword('');
      setAdminConfirmPassword('');
      setAdminStatus({ configured: true, envManaged: false, hasAdmin: true });
      loadSummary();
      toast('Super Admin account created and locked', 'success');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Could not set up admin account.');
    } finally {
      setAdminSubmitting(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    setAdminSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: adminEmail.trim(),
          password: adminPassword,
        }),
      });
      if (res.user.role !== 'SUPER_ADMIN') {
        setAdminError('This account does not have Super Admin access.');
        return;
      }
      setSession(res.token, res.user);
      setAdminPassword('');
      toast(`Signed in as ${res.user.name}`, 'success');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Invalid admin email or password.');
    } finally {
      setAdminSubmitting(false);
    }
  };

  const handleVerifyPayment = async (orderId: string, action: 'APPROVE' | 'REJECT') => {
    setVerifyingOrderId(orderId);
    try {
      const res = await apiFetch<{ order: Order }>(`/api/admin/orders/${orderId}/verify-payment`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setAdminOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      toast(
        action === 'APPROVE' ? 'Payment marked paid and order accepted' : 'Payment marked failed',
        action === 'APPROVE' ? 'success' : 'info'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update payment status', 'error');
    } finally {
      setVerifyingOrderId(null);
    }
  };

  const handleReviewInquiry = async (id: string, status: 'APPROVED' | 'REJECTED') => {
    try {
      const res = await apiFetch<{
        inquiry: Inquiry;
        promoted?: boolean;
        restaurantCreated?: boolean;
        deliveryProfileCreated?: boolean;
      }>(`/api/admin/inquiries/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ status, promoteUser: status === 'APPROVED' }),
      });
      setInquiries((prev) => prev.map((i) => (i.id === id ? { ...i, ...res.inquiry } : i)));
      loadSummary();
      if (status === 'APPROVED') {
        const extras: string[] = [];
        if (res.promoted) {
          extras.push(
            `promoted to ${res.inquiry.type === 'DELIVERY' ? 'Delivery Partner' : 'Restaurant Owner'}`
          );
        }
        if (res.restaurantCreated) extras.push('kitchen created & linked');
        if (res.deliveryProfileCreated) extras.push('rider profile created');
        toast(
          extras.length > 0
            ? `Approved — ${extras.join(', ')}.`
            : 'Approved (applicant still needs to register with this email to sign in).',
          'success'
        );
      } else {
        toast('Application marked rejected', 'info');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update application', 'error');
    }
  };

  const pendingUpiOrders = adminOrders.filter(
    (o) =>
      o.paymentMethod === 'DIRECT_UPI' &&
      o.status !== 'CANCELLED' &&
      (o.paymentStatus === 'VERIFICATION_PENDING' || o.paymentStatus === 'PENDING')
  );

  return (
    <div className={`${portal === 'admin' ? 'max-w-7xl' : 'max-w-5xl'} mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8`}>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#D9480F]">{meta.phase}</p>
          <h1 className="font-display text-3xl font-bold">{meta.title}</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
            {meta.subtitle}
          </p>
        </div>
        {portal === 'admin' && isSuperAdmin && (
          <div className="flex items-center gap-3 text-xs shrink-0">
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
              <ShieldCheck className="w-4 h-4" />
              {user.email || user.name}
            </span>
            <button
              type="button"
              onClick={logout}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              Sign out
            </button>
          </div>
        )}
      </div>

      {/* Super Admin First-Run Setup / Sign-In Gate */}
      {portal === 'admin' && !isSuperAdmin && adminStatus && (
        <section className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 max-w-lg space-y-5">
          {!adminStatus.configured ? (
            <>
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-[#D9480F]">
                  <ShieldCheck className="w-4 h-4" />
                  First-time Super Admin setup
                </div>
                <h2 className="font-display text-xl font-bold">Claim your default admin account</h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  No Super Admin is configured yet. Create the single administrator login below — once saved, this setup form locks permanently. For production deployments, set{' '}
                  <code className="font-mono text-xs">ADMIN_EMAIL</code> and{' '}
                  <code className="font-mono text-xs">ADMIN_PASSWORD</code> in{' '}
                  <strong>Settings → Secrets</strong>.
                </p>
              </div>
              <form onSubmit={handleAdminBootstrap} className="space-y-3">
                <input
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="Admin full name"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="Admin email address"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Choose a strong password (min 8 chars)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={adminConfirmPassword}
                  onChange={(e) => setAdminConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                {adminError && <p className="text-xs text-red-700 dark:text-red-400">{adminError}</p>}
                <button
                  type="submit"
                  disabled={adminSubmitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg transition-colors"
                >
                  {adminSubmitting ? 'Creating admin account...' : 'Claim Super Admin account'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-zinc-500">
                  <Lock className="w-4 h-4" />
                  Protected console
                </div>
                <h2 className="font-display text-xl font-bold">Sign in as Super Admin</h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {user
                    ? `You are signed in as ${user.email || user.name} (${user.role.replace('_', ' ')}). Sign in with your Super Admin credentials to continue.`
                    : 'Enter your configured Super Admin email and password to verify payments and manage the platform.'}
                </p>
              </div>
              <form onSubmit={handleAdminLogin} className="space-y-3">
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="Super Admin email"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="password"
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                {adminError && <p className="text-xs text-red-700 dark:text-red-400">{adminError}</p>}
                <button
                  type="submit"
                  disabled={adminSubmitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg transition-colors"
                >
                  {adminSubmitting ? 'Verifying...' : 'Sign in to Admin Console'}
                </button>
              </form>
            </>
          )}
        </section>
      )}

      {/* Authenticated Super Admin: Direct UPI Payment Verification Queue */}
      {portal === 'admin' && isSuperAdmin && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold">
                Direct UPI payment verification ({pendingUpiOrders.length} pending)
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Confirm each 12-digit UTR in your bank or UPI app before approving the order.
              </p>
            </div>
            <button
              type="button"
              onClick={loadAdminOrders}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              Refresh orders
            </button>
          </div>

          {pendingUpiOrders.length === 0 ? (
            <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
              No Direct UPI orders are currently waiting for verification.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingUpiOrders.map((order) => (
                <div
                  key={order.id}
                  className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="font-mono text-sm font-semibold">{order.orderNumber}</p>
                    <p className="text-sm text-zinc-700 dark:text-zinc-300">
                      {order.restaurantSnapshot.name} ·{' '}
                      <span className="font-mono font-semibold">₹{order.pricing.grandTotal}</span>
                    </p>
                    <p className="text-xs text-zinc-500">
                      Status: <span className="font-medium">{order.paymentStatus.replace(/_/g, ' ')}</span>
                      {order.utrReference ? (
                        <>
                          {' '}
                          · UTR:{' '}
                          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {order.utrReference}
                          </span>
                        </>
                      ) : (
                        ' · Customer has not submitted UTR yet'
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={verifyingOrderId === order.id}
                      onClick={() => handleVerifyPayment(order.id, 'APPROVE')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={verifyingOrderId === order.id}
                      onClick={() => handleVerifyPayment(order.id, 'REJECT')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 rounded-lg"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Quick Links to Operations Dashboards & Key Admin Sections */}
          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setAdminTab('delivery')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Manage Delivery Agents
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('orders')}
              className="px-3.5 py-2 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-lg"
            >
              All Orders
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('complaints')}
              className="px-3.5 py-2 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-lg"
            >
              Complaints
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('earnings')}
              className="px-3.5 py-2 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-lg"
            >
              My Earnings
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('fees')}
              className="px-3.5 py-2 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-lg"
            >
              Edit Fees & Commissions
            </button>
            <button
              type="button"
              onClick={() => navigate('/restaurant-dashboard')}
              className="px-3.5 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-lg"
            >
              Restaurant Ops
            </button>
            <button
              type="button"
              onClick={() => navigate('/delivery-dashboard')}
              className="px-3.5 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-lg"
            >
              Fleet Ops
            </button>
          </div>

          {/* Partner Onboarding Applications Queue */}
          <div className="pt-6 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-xl font-semibold">
                Partner Onboarding Applications ({inquiries.length})
              </h2>
              {inquiries.filter((i) => i.status === 'PENDING').length > 0 && (
                <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                  {inquiries.filter((i) => i.status === 'PENDING').length} pending review
                </span>
              )}
            </div>
            {inquiries.length === 0 ? (
              <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
                No restaurant or delivery applications submitted yet.
              </div>
            ) : (
              <div className="space-y-3">
                {inquiries.map((inq) => (
                  <div
                    key={inq.id}
                    className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold">
                          {inq.businessName ? `${inq.businessName} — ` : ''}
                          {inq.name}{' '}
                          <span className="text-xs font-normal text-zinc-500">({inq.type})</span>
                        </p>
                        {inq.hasAccount !== undefined && (
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              inq.hasAccount
                                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                            }`}
                          >
                            {inq.hasAccount
                              ? `Account ready${inq.accountRole ? ` · ${inq.accountRole}` : ''}`
                              : 'No login yet — email must register'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500">
                        {inq.phone} · {inq.email} · {inq.area} · Status:{' '}
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {inq.status}
                        </span>
                      </p>
                    </div>
                    {inq.status === 'PENDING' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleReviewInquiry(inq.id, 'APPROVED')}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewInquiry(inq.id, 'REJECTED')}
                          className="px-3 py-1.5 text-xs font-semibold text-red-700 border border-red-200 dark:border-red-900 rounded-lg"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Full Admin Control Center */}
          <AdminCrudPanels
            orders={adminOrders}
            activeTab={adminTab}
            onTabChange={setAdminTab}
            cloudinaryEnabled={Boolean(health?.integrations?.cloudinary)}
            toast={toast}
            onDataChanged={loadSummary}
            onOrdersChanged={loadAdminOrders}
            onVerifyPayment={handleVerifyPayment}
            verifyingOrderId={verifyingOrderId}
          />
        </section>
      )}

      {/* Live Backend Summary */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            ['Kitchens', data.summary.restaurantsCount],
            ['Menu items', data.summary.menuItemsCount],
            ['Active coupons', data.summary.couponsCount],
            ['Orders', data.summary.ordersCount],
            ['Users', data.summary.usersCount],
            ['Inquiries', data.summary.pendingInquiries],
          ].map(([label, val]) => (
            <div
              key={String(label)}
              className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            >
              <p className="text-xs text-zinc-500">{label}</p>
              <p className="mt-1 font-mono tabular-nums text-2xl font-bold">{val}</p>
            </div>
          ))}
        </div>
      )}

      {/* Partner Onboarding Form for Restaurant/Delivery */}
      {portal !== 'admin' && (
        <section className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 max-w-xl space-y-4">
          <h2 className="font-display text-xl font-semibold">
            {portal === 'restaurant' ? 'Apply to onboard your kitchen' : 'Register as a delivery partner'}
          </h2>
          {submitted ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-400">
              Application received. Your submission is stored in the backend pending Admin review.
            </p>
          ) : (
            <form onSubmit={handleApply} className="space-y-3">
              <input
                type="text"
                required
                placeholder="Your full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              {portal === 'restaurant' && (
                <input
                  type="text"
                  required
                  placeholder="Restaurant / kitchen name"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="tel"
                  required
                  placeholder="10-digit Indian mobile"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <input
                type="text"
                required
                placeholder="Locality / area in town"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <button
                type="submit"
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
              >
                Submit application
              </button>
            </form>
          )}
        </section>
      )}

      {/* MongoDB Collections Inventory */}
      {data && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold">
            Mongoose collections defined ({data.collections.length})
          </h2>
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 text-xs font-mono text-zinc-600 dark:text-zinc-400">
            {data.collections.map((col) => (
              <span key={col} className="truncate">
                {col}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
