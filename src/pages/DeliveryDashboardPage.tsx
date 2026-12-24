import React, { useCallback, useEffect, useState } from 'react';
import { Bike, CheckCircle2, MapPin, Navigation, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { Order } from '../lib/types';

interface DeliveryOverview {
  online: boolean;
  available: Order[];
  active: Order[];
  completed: Order[];
  totalEarnings: number;
}

export function DeliveryDashboardPage() {
  const { user, navigate, toast } = useApp();
  const [data, setData] = useState<DeliveryOverview | null>(null);
  const [loading, setLoading] = useState(false);

  // Onboarding form for prospective riders
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [area, setArea] = useState('');
  const [applied, setApplied] = useState(false);

  const authorized = user && ['DELIVERY_PARTNER', 'SUPER_ADMIN'].includes(user.role);

  const load = useCallback(async () => {
    if (!authorized) return;
    setLoading(true);
    try {
      const res = await apiFetch<DeliveryOverview>('/api/delivery/overview');
      setData(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load delivery portal', 'error');
    } finally {
      setLoading(false);
    }
  }, [authorized, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleOnline = async () => {
    if (!data) return;
    try {
      const res = await apiFetch<{ online: boolean }>('/api/delivery/availability', {
        method: 'PATCH',
        body: JSON.stringify({ online: !data.online }),
      });
      setData((prev) => (prev ? { ...prev, online: res.online } : prev));
      toast(res.online ? 'You are now online for pickups' : 'You are now offline', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update availability', 'error');
    }
  };

  const acceptOrder = async (orderId: string) => {
    try {
      await apiFetch(`/api/delivery/orders/${orderId}/accept`, { method: 'POST' });
      toast('Delivery accepted', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to accept delivery', 'error');
    }
  };

  const advanceOrder = async (orderId: string, status: 'PICKED_UP' | 'ON_THE_WAY' | 'DELIVERED') => {
    let coords: { lat?: number; lng?: number } = {};
    if (navigator.geolocation && status !== 'DELIVERED') {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000 })
        );
        coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      } catch {
        // optional GPS
      }
    }
    try {
      await apiFetch(`/api/delivery/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, ...coords }),
      });
      toast(`Order marked ${status.replace(/_/g, ' ').toLowerCase()}`, 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update delivery status', 'error');
    }
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/onboarding/partner', {
        method: 'POST',
        body: JSON.stringify({ type: 'DELIVERY', name, phone, email, area }),
      });
      setApplied(true);
      toast('Delivery partner application saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to submit application', 'error');
    }
  };

  if (!authorized) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-8">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#D9480F]">Delivery Fleet Portal</p>
          <h1 className="font-display text-3xl font-bold">Delivery Partner Dashboard</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Sign in with a Delivery Partner or Super Admin account to accept ready orders, share GPS status updates, and track earnings.
          </p>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-4 py-2 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg"
            >
              Admin login
            </button>
          </div>
        </div>

        <section className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 max-w-xl space-y-4">
          <h2 className="font-display text-xl font-semibold">Register as a delivery partner</h2>
          {applied ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-400">
              Application saved to MongoDB. Super Admin can review it inside the Admin Console.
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
                placeholder="Locality / area"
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
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#D9480F] inline-flex items-center gap-1.5">
            <Bike className="w-4 h-4" /> Delivery Fleet
          </p>
          <h1 className="font-display text-3xl font-bold mt-1">Delivery Partner Dashboard</h1>
        </div>
        <div className="flex items-center gap-3">
          {data && (
            <button
              type="button"
              onClick={toggleOnline}
              className={`px-4 py-2 text-xs font-semibold rounded-lg ${
                data.online
                  ? 'bg-emerald-700 text-white'
                  : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
              }`}
            >
              {data.online ? 'Online · Taking Pickups' : 'Offline · Go Online'}
            </button>
          )}
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              ['Ready Pickups', data.available.length],
              ['Active Drops', data.active.length],
              ['Completed', data.completed.length],
              ['Earnings', formatINR(data.totalEarnings)],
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

          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold">Available Ready Orders</h2>
            {data.available.length === 0 ? (
              <p className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
                No ready delivery orders right now.
              </p>
            ) : (
              data.available.map((order) => (
                <div
                  key={order.id}
                  className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="font-mono text-sm font-semibold">{order.orderNumber}</p>
                    <p className="text-xs text-zinc-500 inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      {order.restaurantSnapshot.name} → {order.addressSnapshot.fullAddress}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => acceptOrder(order.id)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg shrink-0"
                  >
                    Accept Pickup
                  </button>
                </div>
              ))
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold">Active Deliveries</h2>
            {data.active.length === 0 ? (
              <p className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
                No active deliveries assigned.
              </p>
            ) : (
              data.active.map((order) => (
                <div
                  key={order.id}
                  className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="font-mono text-sm font-semibold">
                      {order.orderNumber} · {order.status.replace(/_/g, ' ')}
                    </p>
                    <p className="text-xs text-zinc-500">
                      Drop: {order.addressSnapshot.recipientName} — {order.addressSnapshot.fullAddress}
                    </p>
                    <p className="text-xs text-zinc-500">
                      Payment: {order.paymentMethod} ({order.paymentStatus.replace(/_/g, ' ')})
                      {order.paymentMethod === 'COD' ? ` · Collect ${formatINR(order.pricing.grandTotal)}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {order.status === 'PARTNER_ASSIGNED' && (
                      <button
                        type="button"
                        onClick={() => advanceOrder(order.id, 'PICKED_UP')}
                        className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                      >
                        <Navigation className="w-3.5 h-3.5" /> Mark Picked Up
                      </button>
                    )}
                    {order.status === 'PICKED_UP' && (
                      <button
                        type="button"
                        onClick={() => advanceOrder(order.id, 'ON_THE_WAY')}
                        className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                      >
                        <Navigation className="w-3.5 h-3.5" /> On The Way
                      </button>
                    )}
                    {order.status === 'ON_THE_WAY' && (
                      <button
                        type="button"
                        onClick={() => advanceOrder(order.id, 'DELIVERED')}
                        className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mark Delivered
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>
        </>
      )}
    </div>
  );
}
