import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellOff,
  ChefHat,
  Clock,
  ClipboardList,
  Megaphone,
  RefreshCw,
  Settings,
  Store,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { Order, Restaurant, User } from '../lib/types';
import { RestaurantSettingsPanel } from '../components/PartnerExtraPanels';
import { RestaurantOnboardingForm } from '../components/restaurant/RestaurantOnboardingForm';
import { RestaurantOrdersTab } from '../components/restaurant/RestaurantOrdersTab';
import { RestaurantKdsTab } from '../components/restaurant/RestaurantKdsTab';
import { RestaurantAnalyticsTab } from '../components/restaurant/RestaurantAnalyticsTab';
import { RestaurantProfileTab } from '../components/restaurant/RestaurantProfileTab';
import { RestaurantMenuTab } from '../components/restaurant/RestaurantMenuTab';
import { RestaurantGrowthTab } from '../components/restaurant/RestaurantGrowthTab';
import type { KdsOrderMeta } from '../components/restaurant/types';

interface PartnerInquiryStatus {
  id: string;
  type: 'RESTAURANT' | 'DELIVERY';
  name: string;
  businessName?: string;
  phone: string;
  email: string;
  area: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

function playOrderChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.setValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.44);
  } catch {
    // audio blocked until user gesture
  }
}

type DashboardTab = 'orders' | 'kds' | 'menu' | 'analytics' | 'profile' | 'growth' | 'settings';

export function RestaurantDashboardPage() {
  const { user, health, navigate, setSession, toast } = useApp();
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedRestId, setSelectedRestId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<DashboardTab>('orders');
  const [newOrderCount, setNewOrderCount] = useState(0);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const knownOrderIdsRef = useRef<Set<string> | null>(null);

  // KDS metadata synced from /api/restaurant/:id/kds
  const [kdsMetaMap, setKdsMetaMap] = useState<Record<string, KdsOrderMeta>>({});
  const [kitchenStaff, setKitchenStaff] = useState<string[]>([]);
  const [itemStations, setItemStations] = useState<Record<string, string>>({});

  // Pending / unapproved state
  const [myInquiry, setMyInquiry] = useState<PartnerInquiryStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [applied, setApplied] = useState(false);

  const authorized = user && ['RESTAURANT_OWNER', 'SUPER_ADMIN'].includes(user.role);

  const checkMyStatus = useCallback(async (manual = false) => {
    if (!user || authorized) return;
    setCheckingStatus(true);
    try {
      const res = await apiFetch<{
        inquiry: PartnerInquiryStatus | null;
        user?: User;
        token?: string;
      }>('/api/onboarding/my-status?type=RESTAURANT');
      setMyInquiry(res.inquiry);
      if (res.token && res.user && res.user.role !== user.role) {
        setSession(res.token, res.user);
        toast('Your kitchen application was approved! Unlocking your dashboard…', 'success');
      } else if (manual) {
        if (!res.inquiry) toast('No kitchen application found for this account yet.', 'info');
        else if (res.inquiry.status === 'PENDING') toast('Still pending Super Admin approval.', 'info');
        else if (res.inquiry.status === 'REJECTED') toast('Application was rejected. Submit an updated request below.', 'info');
      }
    } catch {
      if (manual) toast('Could not check approval status right now.', 'error');
    } finally {
      setCheckingStatus(false);
    }
  }, [user, authorized, setSession, toast]);

  useEffect(() => {
    if (user && !authorized) checkMyStatus(false);
  }, [user, authorized, checkMyStatus]);

  const loadOverview = useCallback(async (silent = false) => {
    if (!authorized) return;
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{ restaurants: Restaurant[]; orders: Order[] }>('/api/restaurant/overview');
      const nextIds = new Set(res.orders.map((o) => o.id));
      if (knownOrderIdsRef.current !== null) {
        const fresh = res.orders.filter((o) => !knownOrderIdsRef.current!.has(o.id));
        if (fresh.length > 0) {
          setNewOrderCount((c) => c + fresh.length);
          toast(`New order received: ${fresh[0].orderNumber}`, 'info');
          if (alertsEnabled) {
            playOrderChime();
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification(`New Order: ${fresh[0].orderNumber}`, {
                  body: `${fresh[0].items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} · ${formatINR(fresh[0].pricing.grandTotal)}`,
                });
              } catch {
                // ignore inside iframe
              }
            }
          }
        }
      }
      knownOrderIdsRef.current = nextIds;
      setRestaurants(res.restaurants);
      setOrders(res.orders);
      setSelectedRestId((prev) => prev || res.restaurants[0]?.id || '');
    } catch (err) {
      if (!silent) toast(err instanceof Error ? err.message : 'Unable to load kitchen dashboard', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authorized, alertsEnabled, toast]);

  const loadKds = useCallback(async (restId: string) => {
    if (!authorized || !restId) return;
    try {
      const res = await apiFetch<{
        metaMap: Record<string, KdsOrderMeta>;
        staff: string[];
        itemStations: Record<string, string>;
      }>(`/api/restaurant/${restId}/kds`);
      setKdsMetaMap(res.metaMap || {});
      setKitchenStaff(res.staff || []);
      setItemStations(res.itemStations || {});
    } catch {
      // ignore transient error
    }
  }, [authorized]);

  useEffect(() => {
    loadOverview(false);
  }, [loadOverview]);

  useEffect(() => {
    if (selectedRestId) loadKds(selectedRestId);
  }, [selectedRestId, loadKds]);

  useEffect(() => {
    if (!authorized) return;
    const timer = setInterval(() => {
      loadOverview(true);
      if (selectedRestId) loadKds(selectedRestId);
      setNowMs(Date.now());
    }, 6000);
    return () => clearInterval(timer);
  }, [authorized, selectedRestId, loadOverview, loadKds]);

  const toggleAlerts = async () => {
    if (!alertsEnabled) {
      playOrderChime();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // ignore
        }
      }
      setAlertsEnabled(true);
      toast('Live order sound alerts enabled', 'success');
    } else {
      setAlertsEnabled(false);
      toast('Alerts muted', 'info');
    }
  };

  const selectedRestaurant = restaurants.find((r) => r.id === selectedRestId) || null;
  const kitchenOrders = orders.filter((o) => (selectedRestId ? o.restaurantId === selectedRestId : true));
  const pendingCount = kitchenOrders.filter((o) => o.status === 'PLACED').length;

  const handleToggleOpen = async (rest: Restaurant) => {
    try {
      const next = !rest.isOpen;
      await apiFetch(`/api/restaurant/${rest.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isOpen: next }),
      });
      setRestaurants((prev) => prev.map((r) => (r.id === rest.id ? { ...r, isOpen: next } : r)));
      toast(`${rest.name} marked ${next ? 'open' : 'closed'}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update store status', 'error');
    }
  };

  if (!authorized) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-8">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#D9480F]">Restaurant Partner Portal</p>
          <h1 className="font-display text-3xl font-bold">Restaurant Owner Dashboard</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Complete the 5-step onboarding wizard to submit your kitchen, FSSAI/GST/PAN, bank details, and agreement. Once Super Admin approves your account, your full dashboard unlocks automatically.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            {!user && (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
              >
                Sign in
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-4 py-2 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg"
            >
              Admin login
            </button>
          </div>
        </div>

        {user && myInquiry && (myInquiry.status === 'PENDING' || myInquiry.status === 'REJECTED') && (
          <section className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className={`inline-flex items-center gap-1.5 text-xs font-semibold ${myInquiry.status === 'PENDING' ? 'text-amber-700 dark:text-amber-400' : 'text-red-700 dark:text-red-400'}`}>
                  {myInquiry.status === 'PENDING' ? <Clock className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  Application {myInquiry.status}
                </p>
                <h2 className="font-display text-lg font-semibold">{myInquiry.businessName || myInquiry.name}</h2>
                <p className="text-xs text-zinc-500">{myInquiry.area} · {myInquiry.phone} · {myInquiry.email}</p>
              </div>
              <button
                type="button"
                disabled={checkingStatus}
                onClick={() => checkMyStatus(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                Refresh approval status
              </button>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {myInquiry.status === 'PENDING'
                ? 'Your kitchen request is waiting for Super Admin review. Click "Refresh approval status" after approval to unlock your dashboard without signing out.'
                : 'Your previous request was rejected. You can submit updated details and resubmit documents below.'}
            </p>
          </section>
        )}

        {(!user || !myInquiry || myInquiry.status === 'REJECTED') && !applied && (
          <RestaurantOnboardingForm
            user={user}
            toast={toast}
            onSuccess={(res) => {
              if (res.token && res.user) setSession(res.token, res.user);
              setMyInquiry(res.inquiry);
              setApplied(true);
              toast(
                res.accountCreated
                  ? 'Account created & kitchen onboarding application submitted!'
                  : 'Kitchen onboarding application submitted for Super Admin review.',
                'success'
              );
            }}
          />
        )}
      </div>
    );
  }

  const tabs: { key: DashboardTab; label: string; icon: any }[] = [
    { key: 'orders', label: `Orders${pendingCount > 0 ? ` (${pendingCount} new)` : ` (${kitchenOrders.length})`}`, icon: ClipboardList },
    { key: 'kds', label: 'Kitchen Display (KDS)', icon: ChefHat },
    { key: 'menu', label: 'Menu & Inventory', icon: UtensilsCrossed },
    { key: 'analytics', label: 'Analytics & Sales', icon: BarChart3 },
    { key: 'profile', label: 'Profile, KYC & Hours', icon: Store },
    { key: 'growth', label: 'Offers, Marketing & Reviews', icon: Megaphone },
    { key: 'settings', label: 'Delivery Settings', icon: Settings },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#D9480F] inline-flex items-center gap-1.5">
            <ChefHat className="w-4 h-4" /> Restaurant Operations Hub
          </p>
          <h1 className="font-display text-3xl font-bold mt-1">Restaurant Partner Dashboard</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {restaurants.length > 0 && (
            <select
              value={selectedRestId}
              onChange={(e) => setSelectedRestId(e.target.value)}
              className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          )}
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
            onClick={() => {
              loadOverview();
              if (selectedRestId) loadKds(selectedRestId);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {!loading && restaurants.length === 0 && (
        <div className="p-6 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-950 dark:text-amber-100 space-y-1">
          <p className="font-semibold">No restaurant linked to your account yet</p>
          <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
            Ask Super Admin to approve your kitchen application or assign an existing restaurant to your account inside{' '}
            <button type="button" onClick={() => navigate('/admin')} className="underline font-semibold">/admin</button>.
          </p>
        </div>
      )}

      {selectedRestaurant && (
        <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Store className="w-5 h-5 text-[#D9480F]" />
            <div>
              <p className="font-semibold">{selectedRestaurant.name}</p>
              <p className="text-xs text-zinc-500">
                {selectedRestaurant.isOpen ? 'Accepting live orders' : 'Paused — hidden from checkout'} ·{' '}
                {selectedRestaurant.address.city}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleToggleOpen(selectedRestaurant)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg ${
              selectedRestaurant.isOpen
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {selectedRestaurant.isOpen ? 'Kitchen Open (Click to Pause)' : 'Kitchen Closed (Click to Open)'}
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 border-b border-zinc-200 dark:border-zinc-800">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#D9480F] text-[#D9480F]'
                  : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {selectedRestaurant && (
        <>
          {tab === 'orders' && (
            <RestaurantOrdersTab
              orders={kitchenOrders}
              metaMap={kdsMetaMap}
              nowMs={nowMs}
              newOrderCount={newOrderCount}
              onDismissNewOrders={() => setNewOrderCount(0)}
              onOrderUpdated={(updated) => setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))}
              onMetaUpdated={(orderId, meta) => setKdsMetaMap((prev) => ({ ...prev, [orderId]: meta }))}
              toast={toast}
            />
          )}

          {tab === 'kds' && (
            <RestaurantKdsTab
              restaurantId={selectedRestaurant.id}
              orders={kitchenOrders}
              metaMap={kdsMetaMap}
              staff={kitchenStaff}
              itemStations={itemStations}
              nowMs={nowMs}
              onMetaUpdated={(orderId, meta) => setKdsMetaMap((prev) => ({ ...prev, [orderId]: meta }))}
              onOrderUpdated={(updated) => setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))}
              onStaffUpdated={setKitchenStaff}
              toast={toast}
            />
          )}

          {tab === 'menu' && (
            <RestaurantMenuTab
              restaurant={selectedRestaurant}
              cloudinaryEnabled={Boolean(health?.integrations?.cloudinary)}
              toast={toast}
            />
          )}

          {tab === 'analytics' && (
            <RestaurantAnalyticsTab restaurantId={selectedRestaurant.id} toast={toast} />
          )}

          {tab === 'profile' && (
            <RestaurantProfileTab
              restaurant={selectedRestaurant}
              cloudinaryEnabled={Boolean(health?.integrations?.cloudinary)}
              onRestaurantUpdated={() => loadOverview(true)}
              toast={toast}
            />
          )}

          {tab === 'growth' && (
            <RestaurantGrowthTab restaurantId={selectedRestaurant.id} toast={toast} />
          )}

          {tab === 'settings' && (
            <RestaurantSettingsPanel
              restaurantId={selectedRestaurant.id}
              initialPrep={selectedRestaurant.avgPrepTimeMins || 25}
              initialMinOrder={selectedRestaurant.minOrderAmount || 0}
              initialRadius={selectedRestaurant.deliveryRadiusKm || 6}
              initialPackaging={selectedRestaurant.packagingFee || 10}
              initialPhone={selectedRestaurant.contactPhone || ''}
              initialOffer={selectedRestaurant.offerBanner || ''}
              toast={toast}
            />
          )}
        </>
      )}
    </div>
  );
}
