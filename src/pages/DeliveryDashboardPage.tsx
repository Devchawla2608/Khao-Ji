import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bike,
  Clock,
  Home,
  LifeBuoy,
  Map as MapIcon,
  Package,
  Radio,
  RefreshCw,
  TrendingUp,
  User as UserIcon,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { User } from '../lib/types';
import { DeliveryOnboardingForm } from '../components/delivery/DeliveryOnboardingForm';
import { DeliveryHomeTab } from '../components/delivery/DeliveryHomeTab';
import { DeliveryOrdersTab } from '../components/delivery/DeliveryOrdersTab';
import { DeliveryMapTab } from '../components/delivery/DeliveryMapTab';
import { DeliveryEarningsTab } from '../components/delivery/DeliveryEarningsTab';
import { DeliveryPerformanceTab } from '../components/delivery/DeliveryPerformanceTab';
import { DeliveryNotificationsTab } from '../components/delivery/DeliveryNotificationsTab';
import { DeliverySupportTab } from '../components/delivery/DeliverySupportTab';
import { DeliveryProfileTab } from '../components/delivery/DeliveryProfileTab';
import type { AvailabilityMode, DeliveryOverviewPayload } from '../components/delivery/types';

interface PartnerInquiryStatus {
  id: string;
  type: 'RESTAURANT' | 'DELIVERY';
  name: string;
  phone: string;
  email: string;
  area: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

type NavTab = 'home' | 'orders' | 'map' | 'earnings' | 'performance' | 'notifications' | 'support' | 'profile';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'orders', label: 'Orders', icon: Package },
  { id: 'map', label: 'Map', icon: MapIcon },
  { id: 'earnings', label: 'Earnings', icon: Wallet },
  { id: 'performance', label: 'Performance', icon: TrendingUp },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'support', label: 'Support & SOS', icon: LifeBuoy },
  { id: 'profile', label: 'Profile & Settings', icon: UserIcon },
];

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
  const { user, navigate, setSession, logout, toast } = useApp();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [data, setData] = useState<DeliveryOverviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [newOrderIds, setNewOrderIds] = useState<string[]>([]);
  const [isNetworkOnline, setIsNetworkOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [sharingGps, setSharingGps] = useState(false);
  const [lastGpsAt, setLastGpsAt] = useState<string | null>(null);

  const gpsWatchIdRef = useRef<number | null>(null);
  const lastGpsSentRef = useRef<number>(0);
  const activeOrdersRef = useRef<DeliveryOverviewPayload['active']>([]);
  const knownAvailableRef = useRef<Set<string> | null>(null);

  const [myInquiry, setMyInquiry] = useState<PartnerInquiryStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [applied, setApplied] = useState(false);

  const authorized = Boolean(user && ['DELIVERY_PARTNER', 'SUPER_ADMIN'].includes(user.role));

  useEffect(() => {
    const onOnline = () => setIsNetworkOnline(true);
    const onOffline = () => setIsNetworkOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const checkMyStatus = useCallback(async (manual = false) => {
    if (!user || authorized) return;
    setCheckingStatus(true);
    try {
      const res = await apiFetch<{
        inquiry: PartnerInquiryStatus | null;
        user?: User;
        token?: string;
      }>('/api/onboarding/my-status?type=DELIVERY');
      setMyInquiry(res.inquiry);
      if (res.token && res.user && res.user.role !== user.role) {
        setSession(res.token, res.user);
        toast('Your delivery partner application was approved! Unlocking your dashboard…', 'success');
      } else if (manual) {
        if (!res.inquiry) {
          toast('No delivery partner application found for this account yet.', 'info');
        } else if (res.inquiry.status === 'PENDING') {
          toast('Still pending Super Admin approval.', 'info');
        } else if (res.inquiry.status === 'REJECTED') {
          toast('Application was rejected. You may submit an updated request.', 'info');
        }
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

  // Sync saved local onboarding draft once partner is approved
  useEffect(() => {
    if (!authorized) return;
    try {
      const raw = localStorage.getItem('khao_ji_delivery_onboarding_draft');
      if (!raw) return;
      const d = JSON.parse(raw);
      apiFetch('/api/delivery/portal-profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: d.name || undefined,
          gender: d.gender || undefined,
          dob: d.dob || undefined,
          emergencyContact: d.emergencyContact || undefined,
          residentialAddress: d.residentialAddress || undefined,
          city: d.city || undefined,
          pincode: d.pincode || undefined,
          aadhaarMasked: d.aadhaarLast4 || undefined,
          panNumber: d.panNumber || undefined,
          drivingLicenseNumber: d.dlNumber || undefined,
          drivingLicenseExpiry: d.dlExpiry || undefined,
          vehicleType: d.vehicleType || undefined,
          vehicleModel: d.vehicleModel || undefined,
          vehicleNumber: d.vehicleNumber || undefined,
          insuranceExpiry: d.insuranceExpiry || undefined,
          pollutionCertExpiry: d.pucExpiry || undefined,
          bankHolderName: d.bankHolderName || undefined,
          bankName: d.bankName || undefined,
          bankAccountMasked: d.bankAccountNumber || undefined,
          ifscCode: d.ifscCode || undefined,
          upiId: d.upiId || undefined,
          agreementAccepted: Boolean(d.agreementAccepted),
        }),
      })
        .then(() => localStorage.removeItem('khao_ji_delivery_onboarding_draft'))
        .catch(() => {});
    } catch {
      // ignore malformed draft
    }
  }, [authorized]);

  const load = useCallback(
    async (silent = false) => {
      if (!authorized) return;
      if (!silent) setLoading(true);
      try {
        const res = await apiFetch<DeliveryOverviewPayload>('/api/delivery/overview');
        const currentIds = new Set(res.available.map((o) => o.id));
        if (knownAvailableRef.current !== null) {
          const fresh = res.available.filter((o) => !knownAvailableRef.current!.has(o.id));
          if (fresh.length > 0) {
            setNewOrderIds((prev) => Array.from(new Set([...fresh.map((f) => f.id), ...prev])));
            const first = fresh[0];
            toast(`New pickup ready: ${first.orderNumber} from ${first.restaurantSnapshot.name}`, 'info');
            if (alertsEnabled) {
              playAlertChime();
              if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                try {
                  new Notification(`New Pickup Ready: ${first.orderNumber}`, {
                    body: `${first.restaurantSnapshot.name} → ${first.addressSnapshot.fullAddress}`,
                  });
                } catch {
                  // ignore iframe notification errors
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

  useEffect(() => {
    if (!authorized) return;
    const timer = setInterval(() => load(true), 5000);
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
    toast('Live GPS sharing enabled for active deliveries', 'success');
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

  const handleSetMode = async (mode: AvailabilityMode) => {
    try {
      const res = await apiFetch<{ online: boolean; availabilityMode: AvailabilityMode }>('/api/delivery/availability/mode', {
        method: 'PATCH',
        body: JSON.stringify({ mode }),
      });
      setData((prev) => (prev ? { ...prev, online: res.online, availabilityMode: res.availabilityMode } : prev));
      toast(
        mode === 'ONLINE'
          ? 'You are now Online and accepting delivery requests.'
          : mode === 'PAUSED'
          ? 'Delivery requests paused. Resume whenever ready.'
          : 'You are now Offline. Any active delivery remains assigned safely.',
        'info'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update availability.', 'error');
    }
  };

  if (!authorized) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#D9480F] inline-flex items-center gap-1.5">
            <Bike className="w-4 h-4" /> Delivery Fleet Portal
          </p>
          <h1 className="font-display text-3xl font-bold">Delivery Partner Dashboard</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Register with your personal, identity, vehicle, and bank details. Once Super Admin verifies and approves your application, unlock your full rider workspace here.
          </p>
          <div className="flex gap-3 pt-2">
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
          <section className="p-6 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    myInquiry.status === 'PENDING'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {myInquiry.status === 'PENDING' ? <Clock className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  Application {myInquiry.status}
                </p>
                <h2 className="font-display text-lg font-semibold">{myInquiry.name}</h2>
                <p className="text-xs text-zinc-500">
                  {myInquiry.area} · {myInquiry.phone} · {myInquiry.email}
                </p>
              </div>
              <button
                type="button"
                disabled={checkingStatus}
                onClick={() => checkMyStatus(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                Refresh status
              </button>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {myInquiry.status === 'PENDING'
                ? 'Your onboarding application is waiting for Super Admin verification. Click "Refresh status" after approval to unlock your dashboard.'
                : 'Your previous request was rejected. You may submit an updated application below.'}
            </p>
          </section>
        )}

        {(!user || !myInquiry || myInquiry.status === 'REJECTED') && !applied && (
          <DeliveryOnboardingForm
            user={user}
            toast={toast}
            onSuccess={(res) => {
              if (res.token && res.user) setSession(res.token, res.user);
              setMyInquiry(res.inquiry);
              setApplied(true);
              toast(
                res.accountCreated
                  ? 'Account created and delivery application submitted!'
                  : 'Delivery partner application submitted for Admin review.',
                'success'
              );
            }}
          />
        )}

        {applied && !user && (
          <p className="p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-300">
            Application submitted. Sign in with your account to track verification status and unlock your partner dashboard once approved.
          </p>
        )}
      </div>
    );
  }

  const freshRequests = (data?.available || []).filter((o) => newOrderIds.includes(o.id));

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#D9480F] inline-flex items-center gap-1.5">
            <Bike className="w-4 h-4" /> Delivery Partner App · Live Sync
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold mt-0.5">
            {user?.name || 'Delivery Partner'}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleAlerts}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
              alertsEnabled
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-zinc-200 dark:border-zinc-700'
            }`}
          >
            {alertsEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
            {alertsEnabled ? 'Alerts On' : 'Sound Alerts'}
          </button>
          <button
            type="button"
            onClick={toggleLiveGps}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
              sharingGps
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                : 'border-zinc-200 dark:border-zinc-700'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${sharingGps ? 'animate-pulse' : ''}`} />
            {sharingGps ? (lastGpsAt ? `GPS ${lastGpsAt}` : 'GPS Live') : 'Share GPS'}
          </button>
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

      {/* Live New Request Banner */}
      {freshRequests.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-950 dark:text-amber-100">
            <p className="font-bold text-sm">
              {freshRequests.length} new pickup request{freshRequests.length > 1 ? 's' : ''} ready!
            </p>
            <p>
              {freshRequests[0].orderNumber} from {freshRequests[0].restaurantSnapshot.name} · Earn{' '}
              {formatINR(freshRequests[0].estimatedPayout?.total || 35)}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setNewOrderIds([]);
                setActiveTab('orders');
              }}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
            >
              View Request
            </button>
            <button
              type="button"
              onClick={() => setNewOrderIds([])}
              className="px-3 py-1.5 text-xs border border-amber-300 dark:border-amber-700 rounded-lg"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav className="flex gap-1.5 overflow-x-auto pb-1 border-b border-zinc-200 dark:border-zinc-800">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const badge =
            item.id === 'orders' && data && data.available.length + data.active.length > 0
              ? data.available.length + data.active.length
              : 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                active
                  ? 'border-[#D9480F] text-[#D9480F]'
                  : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
              {badge > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded-full bg-[#D9480F] text-white text-[10px] leading-none">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Active Tab Content */}
      {!data ? (
        <p className="text-sm text-zinc-500 py-12 text-center">Loading delivery workspace…</p>
      ) : (
        <>
          {activeTab === 'home' && (
            <DeliveryHomeTab
              data={data}
              isNetworkOnline={isNetworkOnline}
              onSetMode={handleSetMode}
              onNavigateTab={(t) => setActiveTab(t as NavTab)}
            />
          )}
          {activeTab === 'orders' && (
            <DeliveryOrdersTab
              data={data}
              isAdmin={user?.role === 'SUPER_ADMIN'}
              onReload={() => load(false)}
              toast={toast}
            />
          )}
          {activeTab === 'map' && (
            <DeliveryMapTab
              data={data}
              sharingGps={sharingGps}
              lastGpsAt={lastGpsAt}
              onToggleGps={toggleLiveGps}
            />
          )}
          {activeTab === 'earnings' && <DeliveryEarningsTab toast={toast} />}
          {activeTab === 'performance' && <DeliveryPerformanceTab />}
          {activeTab === 'notifications' && (
            <DeliveryNotificationsTab
              emergencyContact={data.extendedProfile?.emergencyContact}
              onNavigateSupport={() => setActiveTab('support')}
              toast={toast}
            />
          )}
          {activeTab === 'support' && (
            <DeliverySupportTab
              activeOrders={data.active}
              profile={data.extendedProfile}
              onProfileUpdated={() => load(true)}
              toast={toast}
            />
          )}
          {activeTab === 'profile' && (
            <DeliveryProfileTab
              onLogout={() => {
                logout();
                navigate('/login');
              }}
              onProfileUpdated={() => load(true)}
              toast={toast}
            />
          )}
        </>
      )}
    </div>
  );
}
