import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Bike,
  CheckCircle2,
  Download,
  ExternalLink,
  MapPin,
  Navigation,
  Package,
  Phone,
  Radio,
  RefreshCw,
  Store,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { Order } from '../lib/types';
import { DeliveryProfilePanel } from '../components/PartnerExtraPanels';
import { downloadSafeCsv } from '../components/AdminFinancePanels';

function buildMapsUrl(coords?: [number, number], fallbackAddress?: string): string {
  if (coords && coords.length === 2 && (coords[0] !== 0 || coords[1] !== 0)) {
    const [lng, lat] = coords;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(fallbackAddress || '')}`;
}

interface DeliveryOverview {
  online: boolean;
  available: Order[];
  active: Order[];
  completed: Order[];
  totalEarnings: number;
  todayEarnings?: number;
  weekEarnings?: number;
  monthEarnings?: number;
  incentives?: number;
  penalties?: number;
  codCollected?: number;
}

function playAlertChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.42);
  } catch {
    // audio blocked until user gesture
  }
}

export function DeliveryDashboardPage() {
  const { user, navigate, toast } = useApp();
  const [data, setData] = useState<DeliveryOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [newOrderIds, setNewOrderIds] = useState<string[]>([]);
  const [deliveryOtps, setDeliveryOtps] = useState<Record<string, string>>({});
  const [partnerTab, setPartnerTab] = useState<'trips' | 'profile'>('trips');
  const [issueOrderId, setIssueOrderId] = useState<string | null>(null);
  const [issueType, setIssueType] = useState<'CUSTOMER_UNAVAILABLE' | 'WRONG_ADDRESS' | 'RESTAURANT_DELAY' | 'ACCIDENT_OR_BREAKDOWN' | 'OTHER'>('CUSTOMER_UNAVAILABLE');
  const [issueDesc, setIssueDesc] = useState('');
  const [sharingGps, setSharingGps] = useState(false);
  const [lastGpsAt, setLastGpsAt] = useState<string | null>(null);
  const gpsWatchIdRef = useRef<number | null>(null);
  const lastGpsSentRef = useRef<number>(0);
  const activeOrdersRef = useRef<Order[]>([]);
  const knownAvailableRef = useRef<Set<string> | null>(null);

  // Onboarding form for prospective riders
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [area, setArea] = useState('');
  const [applied, setApplied] = useState(false);

  const authorized = Boolean(user && ['DELIVERY_PARTNER', 'SUPER_ADMIN'].includes(user.role));

  const load = useCallback(
    async (silent = false) => {
      if (!authorized) return;
      if (!silent) setLoading(true);
      try {
        const res = await apiFetch<DeliveryOverview>('/api/delivery/overview');
        const currentIds = new Set(res.available.map((o) => o.id));
        if (knownAvailableRef.current !== null) {
          const fresh = res.available.filter((o) => !knownAvailableRef.current!.has(o.id));
          if (fresh.length > 0) {
            setNewOrderIds((prev) => Array.from(new Set([...fresh.map((f) => f.id), ...prev])));
            const first = fresh[0];
            toast(
              `New pickup ready: ${first.orderNumber} from ${first.restaurantSnapshot.name}`,
              'info'
            );
            if (alertsEnabled) {
              playAlertChime();
              if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                try {
                  new Notification(`New Pickup Ready: ${first.orderNumber}`, {
                    body: `${first.restaurantSnapshot.name} → ${first.addressSnapshot.fullAddress}`,
                  });
                } catch {
                  // ignore notification errors inside iframe
                }
              }
            }
          }
        }
        knownAvailableRef.current = currentIds;
        setData(res);
      } catch (err) {
        if (!silent) {
          toast(err instanceof Error ? err.message : 'Unable to load delivery portal', 'error');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [authorized, alertsEnabled, toast]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  // Real-time polling every 5 seconds with Bearer auth (no tokens in URLs)
  useEffect(() => {
    if (!authorized) return;
    const timer = setInterval(() => {
      load(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [authorized, load]);

  useEffect(() => {
    activeOrdersRef.current = data?.active || [];
  }, [data?.active]);

  useEffect(() => {
    return () => {
      if (gpsWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
    };
  }, []);

  const toggleLiveGps = () => {
    if (sharingGps) {
      if (gpsWatchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
      setSharingGps(false);
      toast('Live GPS sharing stopped', 'info');
      return;
    }
    if (!navigator.geolocation) {
      toast('Geolocation is not supported in this browser.', 'error');
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const now = Date.now();
        if (now - lastGpsSentRef.current < 10_000) return;
        const activeList = activeOrdersRef.current;
        if (activeList.length === 0) return;
        lastGpsSentRef.current = now;
        const { latitude: lat, longitude: lng } = pos.coords;
        await Promise.allSettled(
          activeList.map((o) =>
            apiFetch(`/api/delivery/orders/${o.id}/location`, {
              method: 'POST',
              body: JSON.stringify({ lat, lng }),
            })
          )
        );
        setLastGpsAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      },
      (err) => {
        toast(err.message || 'Unable to access live GPS location.', 'error');
        setSharingGps(false);
        if (gpsWatchIdRef.current !== null && navigator.geolocation) {
          navigator.geolocation.clearWatch(gpsWatchIdRef.current);
          gpsWatchIdRef.current = null;
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
    gpsWatchIdRef.current = watchId;
    setSharingGps(true);
    toast('Live GPS broadcasting enabled for active deliveries', 'success');
  };

  const handleExportEarningsCsv = () => {
    if (!data) return;
    const rows: (string | number)[][] = data.completed.map((o) => [
      o.orderNumber,
      new Date(o.createdAt).toLocaleDateString('en-IN'),
      o.restaurantSnapshot.name,
      o.addressSnapshot.recipientName,
      o.paymentMethod,
      o.pricing?.grandTotal || 0,
      getPayout(o),
      o.status,
    ]);
    rows.push([]);
    rows.push(['SUMMARY', '', '', '', '', 'Total Net Earnings', data.totalEarnings, '']);
    rows.push(['SUMMARY', '', '', '', '', 'Incentives / Bonus', data.incentives || 0, '']);
    rows.push(['SUMMARY', '', '', '', '', 'Penalties', -(data.penalties || 0), '']);
    rows.push(['SUMMARY', '', '', '', '', 'COD Collected', data.codCollected || 0, '']);
    downloadSafeCsv(
      `khao-ji-delivery-earnings-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Order #', 'Date', 'Restaurant', 'Customer', 'Payment Method', 'Order Value (INR)', 'Rider Payout (INR)', 'Status'],
      rows
    );
    toast('Earnings statement downloaded as CSV', 'success');
  };

  const toggleAlerts = async () => {
    if (!alertsEnabled) {
      playAlertChime();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // ignore if blocked in iframe
        }
      }
      setAlertsEnabled(true);
      toast('Live sound & order alerts enabled', 'success');
    } else {
      setAlertsEnabled(false);
      toast('Alerts muted', 'info');
    }
  };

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
      setNewOrderIds((prev) => prev.filter((id) => id !== orderId));
      toast('Delivery accepted! Head to the kitchen for pickup.', 'success');
      load(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to accept delivery', 'error');
    }
  };

  const declineOrder = async (orderId: string) => {
    try {
      await apiFetch(`/api/delivery/orders/${orderId}/reject`, { method: 'POST' });
      setNewOrderIds((prev) => prev.filter((id) => id !== orderId));
      toast('Pickup declined — offered to other online partners', 'info');
      load(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to decline delivery', 'error');
    }
  };

  const submitIssue = async (e: React.FormEvent, orderId: string) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/delivery/orders/${orderId}/issue`, {
        method: 'POST',
        body: JSON.stringify({ issueType, description: issueDesc.trim() }),
      });
      setIssueOrderId(null);
      setIssueDesc('');
      toast('Issue reported & escalated to Admin Support', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to report issue', 'error');
    }
  };

  const advanceOrder = async (
    orderId: string,
    status: 'PICKED_UP' | 'ON_THE_WAY' | 'DELIVERED'
  ) => {
    let deliveryOtp: string | undefined;
    if (status === 'DELIVERED' && user?.role !== 'SUPER_ADMIN') {
      deliveryOtp = (deliveryOtps[orderId] || '').trim();
      if (!/^\d{4}$/.test(deliveryOtp)) {
        toast('Enter the customer\'s 4-digit Delivery Handover OTP first.', 'error');
        return;
      }
    }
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
        body: JSON.stringify({ status, ...(deliveryOtp ? { deliveryOtp } : {}), ...coords }),
      });
      if (status === 'DELIVERED') {
        setDeliveryOtps((prev) => {
          const next = { ...prev };
          delete next[orderId];
          return next;
        });
      }
      toast(`Order marked ${status.replace(/_/g, ' ').toLowerCase()}`, 'success');
      load(false);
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
            Sign in with a Delivery Partner or Super Admin account to receive real-time ready-order alerts, accept pickups, update live trip status, and track earnings.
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
              Application submitted. Super Admin can review and approve you inside the Admin Console.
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

  const getPayout = (o: Order) => Math.max(30, o.pricing?.deliveryFee || 35);
  const newReadyOrders = (data?.available || []).filter((o) => newOrderIds.includes(o.id));

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#D9480F] inline-flex items-center gap-1.5">
            <Bike className="w-4 h-4" /> Delivery Fleet · Live Feed (auto-refreshes every 5s)
          </p>
          <h1 className="font-display text-3xl font-bold mt-1">Delivery Partner Dashboard</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={toggleAlerts}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              alertsEnabled
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            {alertsEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
            {alertsEnabled ? 'Alerts On' : 'Enable Sound Alerts'}
          </button>
          <button
            type="button"
            onClick={toggleLiveGps}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              sharingGps
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${sharingGps ? 'animate-pulse' : ''}`} />
            {sharingGps ? (lastGpsAt ? `GPS Live (${lastGpsAt})` : 'GPS Live') : 'Share Live GPS'}
          </button>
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
            onClick={() => load(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* New Order Alert Banner */}
      {newReadyOrders.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-amber-950 dark:text-amber-100">
            <Bell className="w-4 h-4 mt-0.5 text-amber-700 dark:text-amber-400 shrink-0" />
            <div>
              <p className="font-semibold">
                {newReadyOrders.length} new pickup{newReadyOrders.length > 1 ? 's' : ''} ready right now!
              </p>
              <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
                {newReadyOrders[0].orderNumber} from {newReadyOrders[0].restaurantSnapshot.name} · Earn{' '}
                {formatINR(getPayout(newReadyOrders[0]))}
              </p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => acceptOrder(newReadyOrders[0].id)}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
            >
              Accept Pickup
            </button>
            <button
              type="button"
              onClick={() => setNewOrderIds([])}
              className="px-3 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700 rounded-lg"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* How riders receive & fulfill orders */}
      <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span>
          <strong>How pickups work:</strong> When a kitchen marks a paid delivery order as{' '}
          <strong>Ready</strong>, it immediately appears under Available Ready Orders below and alerts online riders.
        </span>
        {user?.role === 'SUPER_ADMIN' && (
          <button
            type="button"
            onClick={() => navigate('/restaurant-dashboard')}
            className="text-[#D9480F] font-semibold hover:underline whitespace-nowrap shrink-0"
          >
            Open Kitchen Dashboard →
          </button>
        )}
      </div>

      {/* Partner Tabs */}
      <div className="flex gap-6 border-b border-zinc-200 dark:border-zinc-800 text-sm font-medium">
        <button
          type="button"
          onClick={() => setPartnerTab('trips')}
          className={`pb-3 border-b-2 transition-colors ${
            partnerTab === 'trips' ? 'border-[#D9480F] text-[#D9480F]' : 'border-transparent text-zinc-500'
          }`}
        >
          Deliveries &amp; Earnings
        </button>
        <button
          type="button"
          onClick={() => setPartnerTab('profile')}
          className={`pb-3 border-b-2 transition-colors ${
            partnerTab === 'profile' ? 'border-[#D9480F] text-[#D9480F]' : 'border-transparent text-zinc-500'
          }`}
        >
          Profile, Vehicle &amp; Bank
        </button>
      </div>

      {partnerTab === 'profile' ? (
        <DeliveryProfilePanel toast={toast} />
      ) : (
        data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Ready Pickups', String(data.available.length)],
              ['Active Drops', String(data.active.length)],
              ['Completed', String(data.completed.length)],
              ['Total Net Earnings', formatINR(data.totalEarnings)],
              ['Today', formatINR(data.todayEarnings || 0)],
              ['Last 7 Days', formatINR(data.weekEarnings || 0)],
              ['This Month', formatINR(data.monthEarnings || 0)],
              ['Bonus / Penalty', `+${formatINR(data.incentives || 0)} / -${formatINR(data.penalties || 0)}`],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <p className="text-xs text-zinc-500">{label}</p>
                <p className="mt-1 font-mono tabular-nums text-lg font-bold">{val}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">
              {sharingGps
                ? 'Your real browser GPS location is shared every 10s with assigned active deliveries.'
                : 'Enable Share Live GPS while riding so customers see real-time tracking updates.'}
            </span>
            <button
              type="button"
              onClick={handleExportEarningsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              <Download className="w-3.5 h-3.5" /> Export Earnings CSV
            </button>
          </div>
          {(data.codCollected || 0) > 0 && (
            <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-4 py-2.5">
              Cash on Delivery collected to settle with platform: <strong className="font-mono">{formatINR(data.codCollected || 0)}</strong>
            </p>
          )}

          {/* AVAILABLE READY ORDERS */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold">
              Available Ready Orders ({data.available.length})
            </h2>
            {data.available.length === 0 ? (
              <p className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
                No ready delivery orders right now. Stay online — this list updates automatically every 5 seconds.
              </p>
            ) : (
              data.available.map((order) => (
                <div
                  key={order.id}
                  className={`p-5 rounded-xl bg-white dark:bg-zinc-900 border flex flex-col gap-4 ${
                    newOrderIds.includes(order.id)
                      ? 'border-amber-400 dark:border-amber-600 ring-1 ring-amber-300/60'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold">{order.orderNumber}</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300">
                          Earn {formatINR(getPayout(order))}
                        </span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                          Prepaid UPI ({order.paymentStatus.replace(/_/g, ' ')})
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1">
                            <Store className="w-3.5 h-3.5 text-[#D9480F]" /> Pickup
                          </p>
                          <p className="text-zinc-700 dark:text-zinc-300">
                            {order.restaurantSnapshot.name}
                          </p>
                          <p className="text-zinc-500">{order.restaurantSnapshot.address}</p>
                        </div>

                        <div className="space-y-0.5">
                          <p className="font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-emerald-700" /> Drop-off
                          </p>
                          <p className="text-zinc-700 dark:text-zinc-300">
                            {order.addressSnapshot.recipientName}
                          </p>
                          <p className="text-zinc-500">
                            {order.addressSnapshot.fullAddress}
                            {order.addressSnapshot.landmark
                              ? ` (Near ${order.addressSnapshot.landmark})`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <p className="text-xs text-zinc-500 inline-flex items-center gap-1 pt-1">
                        <Package className="w-3.5 h-3.5" />
                        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                    </div>

                    <div className="flex flex-col gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => acceptOrder(order.id)}
                        className="px-5 py-2.5 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
                      >
                        Accept Pickup
                      </button>
                      <button
                        type="button"
                        onClick={() => declineOrder(order.id)}
                        className="px-5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>

          {/* ACTIVE DELIVERIES */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold">
              Active Deliveries ({data.active.length})
            </h2>
            {data.active.length === 0 ? (
              <p className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
                No active deliveries assigned right now.
              </p>
            ) : (
              data.active.map((order) => (
                <div
                  key={order.id}
                  className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col gap-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold">{order.orderNumber}</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300">
                          {order.status.replace(/_/g, ' ')}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300">
                          Payout {formatINR(getPayout(order))}
                        </span>
                      </div>

                      <div className="text-xs space-y-1 text-zinc-600 dark:text-zinc-400">
                        <p className="flex flex-wrap items-center gap-2">
                          <span>
                            <strong>Pickup:</strong> {order.restaurantSnapshot.name} —{' '}
                            {order.restaurantSnapshot.address}
                          </span>
                          <a
                            href={buildMapsUrl(
                              order.restaurantSnapshot.location?.coordinates,
                              `${order.restaurantSnapshot.name}, ${order.restaurantSnapshot.address}`
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#D9480F] font-semibold hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" /> Navigate
                          </a>
                        </p>
                        <p className="flex flex-wrap items-center gap-2">
                          <span>
                            <strong>Drop:</strong> {order.addressSnapshot.recipientName} —{' '}
                            {order.addressSnapshot.fullAddress}
                            {order.addressSnapshot.landmark
                              ? ` (Near ${order.addressSnapshot.landmark})`
                              : ''}
                          </span>
                          <a
                            href={buildMapsUrl(
                              order.addressSnapshot.location?.coordinates,
                              order.addressSnapshot.fullAddress
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" /> Navigate
                          </a>
                        </p>
                        {order.addressSnapshot.phone && (
                          <p>
                            <a
                              href={`tel:${order.addressSnapshot.phone}`}
                              className="inline-flex items-center gap-1 text-[#D9480F] font-medium hover:underline"
                            >
                              <Phone className="w-3 h-3" /> Call customer:{' '}
                              {order.addressSnapshot.phone}
                            </a>
                          </p>
                        )}
                        {order.addressSnapshot.deliveryInstructions && (
                          <p className="italic text-zinc-500">
                            Note: {order.addressSnapshot.deliveryInstructions}
                          </p>
                        )}
                        <p>
                          <strong>Items:</strong>{' '}
                          {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                        </p>
                        <p>
                          <strong>Payment:</strong>{' '}
                          {order.paymentMethod === 'COD'
                            ? `Cash on Delivery — collect ${formatINR(order.pricing.grandTotal)}`
                            : `Prepaid Direct UPI (${order.paymentStatus.replace(/_/g, ' ')}) — no cash to collect`}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {order.status === 'PARTNER_ASSIGNED' && (
                        <button
                          type="button"
                          onClick={() => advanceOrder(order.id, 'PICKED_UP')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                        >
                          <Navigation className="w-3.5 h-3.5" /> Mark Picked Up
                        </button>
                      )}
                      {order.status === 'PICKED_UP' && (
                        <button
                          type="button"
                          onClick={() => advanceOrder(order.id, 'ON_THE_WAY')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                        >
                          <Navigation className="w-3.5 h-3.5" /> Start Trip (On The Way)
                        </button>
                      )}
                      {order.status === 'ON_THE_WAY' && (
                        <>
                          {user?.role !== 'SUPER_ADMIN' && (
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              placeholder="4-digit OTP"
                              value={deliveryOtps[order.id] || ''}
                              onChange={(e) =>
                                setDeliveryOtps((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value.replace(/\D/g, ''),
                                }))
                              }
                              className="w-28 px-3 py-2 text-xs font-mono text-center tracking-widest rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => advanceOrder(order.id, 'DELIVERED')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Mark Delivered
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setIssueOrderId(issueOrderId === order.id ? null : order.id)}
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 rounded-lg"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" /> Report issue
                      </button>
                    </div>
                  </div>
                  {issueOrderId === order.id && (
                    <form
                      onSubmit={(e) => submitIssue(e, order.id)}
                      className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row gap-2"
                    >
                      <select
                        value={issueType}
                        onChange={(e) => setIssueType(e.target.value as any)}
                        className="px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      >
                        <option value="CUSTOMER_UNAVAILABLE">Customer unavailable</option>
                        <option value="WRONG_ADDRESS">Wrong address</option>
                        <option value="RESTAURANT_DELAY">Restaurant delay</option>
                        <option value="ACCIDENT_OR_BREAKDOWN">Vehicle breakdown</option>
                        <option value="OTHER">Other issue</option>
                      </select>
                      <input
                        type="text"
                        required
                        minLength={5}
                        placeholder="Describe what happened..."
                        value={issueDesc}
                        onChange={(e) => setIssueDesc(e.target.value)}
                        className="flex-1 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 rounded-lg"
                      >
                        Escalate to Support
                      </button>
                    </form>
                  )}
                </div>
              ))
            )}
          </section>

          {/* COMPLETED DELIVERIES */}
          {data.completed.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold">
                Completed Deliveries ({data.completed.length})
              </h2>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                {data.completed.slice(0, 10).map((order) => (
                  <div
                    key={order.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {order.orderNumber} · {order.restaurantSnapshot.name}
                      </p>
                      <p className="text-zinc-500">
                        Delivered to {order.addressSnapshot.recipientName}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      +{formatINR(getPayout(order))}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
        )
      )}
    </div>
  );
}
