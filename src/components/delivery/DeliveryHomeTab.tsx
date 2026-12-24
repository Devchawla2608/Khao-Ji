import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  Clock,
  Navigation,
  PauseCircle,
  PlayCircle,
  Power,
  ShieldAlert,
  Star,
  WifiOff,
} from 'lucide-react';
import { formatINR } from '../../lib/api';
import type { AvailabilityMode, DeliveryOverviewPayload } from './types';

export function DeliveryHomeTab({
  data,
  isNetworkOnline,
  onSetMode,
  onNavigateTab,
}: {
  data: DeliveryOverviewPayload;
  isNetworkOnline: boolean;
  onSetMode: (mode: AvailabilityMode) => void;
  onNavigateTab: (tab: string) => void;
}) {
  const mode = data.availabilityMode;
  const activeOrder = data.active[0] || null;
  const hours = Math.floor((data.workingHoursTodayMins || 0) / 60);
  const mins = (data.workingHoursTodayMins || 0) % 60;

  return (
    <div className="space-y-6">
      {!isNetworkOnline && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center gap-3 text-xs text-red-800 dark:text-red-300">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            <strong>Network disconnected.</strong> Live requests are paused until your connection returns. Active deliveries remain safely assigned to you.
          </span>
        </div>
      )}

      {data.isSuspended && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 flex items-center justify-between gap-3 text-xs text-red-900 dark:text-red-200">
          <span className="inline-flex items-center gap-2 font-semibold">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            Your delivery partner account is currently suspended or restricted. New requests are blocked.
          </span>
          <button
            type="button"
            onClick={() => onNavigateTab('support')}
            className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-semibold shrink-0"
          >
            Contact Support
          </button>
        </div>
      )}

      {/* Availability Control Card */}
      <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                mode === 'ONLINE'
                  ? 'bg-emerald-500 animate-pulse'
                  : mode === 'PAUSED'
                  ? 'bg-amber-500'
                  : 'bg-zinc-400'
              }`}
            />
            <span className="font-display text-lg font-bold">
              {mode === 'ONLINE'
                ? 'Online — Accepting Requests'
                : mode === 'PAUSED'
                ? 'Paused — Taking a Short Break'
                : 'Offline — No New Assignments'}
            </span>
          </div>
          <p className="text-xs text-zinc-500">
            Preferred shift: {data.extendedProfile?.preferredStartTime || '11:00'}–{data.extendedProfile?.preferredEndTime || '22:00'} · Zones: {(data.extendedProfile?.preferredZones || ['Main Market']).join(', ')}
            {data.active.length > 0 && ' · Going offline will NOT cancel your active delivery.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onSetMode('ONLINE')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              mode === 'ONLINE'
                ? 'bg-emerald-700 border-emerald-700 text-white'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            <PlayCircle className="w-3.5 h-3.5" /> Go Online
          </button>
          <button
            type="button"
            onClick={() => onSetMode('PAUSED')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              mode === 'PAUSED'
                ? 'bg-amber-600 border-amber-600 text-white'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            <PauseCircle className="w-3.5 h-3.5" /> Pause
          </button>
          <button
            type="button"
            onClick={() => onSetMode('OFFLINE')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              mode === 'OFFLINE'
                ? 'bg-zinc-900 border-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            <Power className="w-3.5 h-3.5" /> Go Offline
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ["Today's Earnings", formatINR(data.todayEarnings), `${data.todayCompletedCount} delivered`],
          ['Weekly Earnings', formatINR(data.weekEarnings), `${formatINR(data.monthEarnings)} this month`],
          ['Incentives Earned', formatINR(data.incentives), data.rules?.rainModeActive ? 'Rain mode active' : 'Peak & targets'],
          ['Pending Payouts', formatINR(data.pendingPayments), `Wallet: ${formatINR(data.earningsSummary?.walletAvailable || 0)}`],
          ['Active Deliveries', String(data.active.length), `${data.available.length} pending requests`],
          ['Today Cancelled', String(data.todayCancelledCount), `${data.completed.length} total done`],
          ['Working Hours Today', `${hours}h ${mins}m`, 'Avg delivery ~26m'],
          ['Customer Rating', '4.8 ★', 'Punctuality 96%'],
        ].map(([label, val, sub]) => (
          <div
            key={label}
            className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
          >
            <p className="text-[11px] font-medium text-zinc-500">{label}</p>
            <p className="mt-1 font-mono tabular-nums text-xl font-bold">{val}</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">{sub}</p>
          </div>
        ))}
      </div>

      {/* Active Delivery & Pending Request Spotlights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold inline-flex items-center gap-2">
              <Navigation className="w-4 h-4 text-[#D9480F]" /> Active Delivery
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('orders')}
              className="text-xs font-semibold text-[#D9480F] inline-flex items-center gap-1"
            >
              Manage <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {activeOrder ? (
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-sm">{activeOrder.orderNumber}</span>
                <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 font-semibold">
                  {activeOrder.status.replace(/_/g, ' ')}
                </span>
              </div>
              <p className="text-zinc-600 dark:text-zinc-300">
                <strong>From:</strong> {activeOrder.restaurantSnapshot.name}
              </p>
              <p className="text-zinc-600 dark:text-zinc-300">
                <strong>To:</strong> {activeOrder.addressSnapshot.recipientName} — {activeOrder.addressSnapshot.fullAddress}
              </p>
              <div className="flex items-center justify-between pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <span className="font-mono text-zinc-500">
                  {activeOrder.distanceKm || 2.4} km · Earn {formatINR(activeOrder.estimatedPayout?.total || 35)}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('map')}
                  className="px-3 py-1.5 rounded-lg bg-[#D9480F] text-white font-semibold"
                >
                  Open Route Map
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-zinc-500 py-4">
              No active delivery right now. Stay online to receive incoming pickup requests.
            </p>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600" /> Pending Requests ({data.available.length})
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('orders')}
              className="text-xs font-semibold text-[#D9480F] inline-flex items-center gap-1"
            >
              View All <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {data.available.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4">
              {mode === 'ONLINE'
                ? 'Watching for ready kitchen orders every 5 seconds…'
                : 'Switch to Go Online to receive ready-order requests.'}
            </p>
          ) : (
            <div className="space-y-2">
              {data.available.slice(0, 2).map((o) => (
                <div
                  key={o.id}
                  className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold">{o.orderNumber} · {o.restaurantSnapshot.name}</p>
                    <p className="text-zinc-600 dark:text-zinc-400">
                      {o.distanceKm || 2.4} km · {o.paymentMethod}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {formatINR(o.estimatedPayout?.total || 35)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Incentive Progress & Performance Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold inline-flex items-center gap-2">
              <Award className="w-4 h-4 text-[#D9480F]" /> Active Incentives
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('earnings')}
              className="text-xs font-semibold text-[#D9480F]"
            >
              See Targets →
            </button>
          </div>
          <div className="space-y-3">
            {(data.incentiveProgress || []).map((inc) => {
              const pct = Math.min(100, Math.round((inc.current / Math.max(1, inc.target)) * 100));
              return (
                <div key={inc.id} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{inc.title}</span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                      +{formatINR(inc.rewardAmount)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div className="h-full bg-[#D9480F]" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    {inc.current}/{inc.target} {inc.unit} {inc.unlocked ? '· Unlocked!' : ''}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <h3 className="font-display text-base font-semibold inline-flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-500" /> Quick Actions &amp; Alerts
          </h3>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigateTab('notifications')}
              className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-left space-y-1"
            >
              <Bell className="w-4 h-4 text-[#D9480F]" />
              <p className="font-semibold">Alerts Centre</p>
              <p className="text-[11px] text-zinc-500">Orders &amp; payouts</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('support')}
              className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/40 dark:bg-red-950/20 text-left space-y-1"
            >
              <AlertTriangle className="w-4 h-4 text-red-600" />
              <p className="font-semibold text-red-700 dark:text-red-400">SOS &amp; Support</p>
              <p className="text-[11px] text-zinc-500">24×7 safety desk</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('performance')}
              className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-left space-y-1"
            >
              <Clock className="w-4 h-4 text-blue-600" />
              <p className="font-semibold">Performance</p>
              <p className="text-[11px] text-zinc-500">Ratings &amp; badges</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('profile')}
              className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-left space-y-1"
            >
              <ShieldAlert className="w-4 h-4 text-emerald-600" />
              <p className="font-semibold">KYC &amp; Vehicle</p>
              <p className="text-[11px] text-zinc-500">Docs &amp; bank</p>
            </button>
          </div>
          {data.codCollected > 0 && (
            <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
              Cash on Delivery collected to settle: <strong className="font-mono">{formatINR(data.codCollected)}</strong>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
