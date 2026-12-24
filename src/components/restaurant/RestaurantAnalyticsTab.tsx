import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  RefreshCw,
  Star,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../../lib/api';
import type { RestaurantAnalyticsResponse, SalesPoint } from './types';

function DeltaBadge({ pct, label }: { pct: number; label: string }) {
  const positive = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
        positive
          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
          : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
      }`}
    >
      {positive ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
      {Math.abs(pct)}% {label}
    </span>
  );
}

function SalesBarChart({ points }: { points: SalesPoint[] }) {
  const maxVal = Math.max(100, ...points.map((p) => p.revenue));
  return (
    <div className="space-y-2">
      <div className="h-44 flex items-end gap-2 sm:gap-3 pt-6 px-1">
        {points.map((p) => {
          const hPct = Math.max(p.revenue > 0 ? 8 : 2, Math.round((p.revenue / maxVal) * 100));
          return (
            <div key={p.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group">
              <span className="text-[10px] font-mono text-zinc-500 opacity-80 group-hover:opacity-100 tabular-nums">
                {p.revenue > 0 ? `₹${p.revenue}` : '—'}
              </span>
              <div
                title={`${p.label}: ${formatINR(p.revenue)} (${p.orders} orders)`}
                className={`w-full rounded-t-md transition-all duration-300 ${
                  p.revenue > 0
                    ? 'bg-[#D9480F] group-hover:bg-[#C2410C]'
                    : 'bg-zinc-200 dark:bg-zinc-800'
                }`}
                style={{ height: `${hPct}%` }}
              />
              <span className="text-[10px] text-zinc-500 truncate max-w-full">{p.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function RestaurantAnalyticsTab({
  restaurantId,
  toast,
}: {
  restaurantId: string;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [data, setData] = useState<RestaurantAnalyticsResponse | null>(null);
  const [range, setRange] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!restaurantId) return;
    setLoading(true);
    try {
      const res = await apiFetch<RestaurantAnalyticsResponse>(`/api/restaurant/${restaurantId}/analytics`);
      setData(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load analytics', 'error');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) {
    return <p className="text-sm text-zinc-500 py-10 text-center">Loading kitchen analytics…</p>;
  }

  const a = data.analytics;
  const chartPoints =
    range === 'daily' ? a.dailySeries : range === 'weekly' ? a.weeklySeries : a.monthlySeries;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold inline-flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#D9480F]" />
            Kitchen Performance, Sales &amp; Settlements
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Live metrics aggregated from all orders, reviews, and payout deductions for this kitchen.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900">
            Status: <strong>{data.meta.approvalStatus}</strong>
          </span>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Primary Revenue & Comparison KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
          <p className="text-xs text-zinc-500">Today&apos;s Revenue</p>
          <p className="font-mono tabular-nums text-2xl font-bold">{formatINR(a.todayRevenue)}</p>
          <DeltaBadge pct={a.todayRevenueChangePct} label="vs yesterday" />
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
          <p className="text-xs text-zinc-500">Today&apos;s Total Orders</p>
          <p className="font-mono tabular-nums text-2xl font-bold">{a.todayOrders}</p>
          <DeltaBadge pct={a.todayOrdersChangePct} label="vs yesterday" />
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
          <p className="text-xs text-zinc-500">Total Sales (Gross)</p>
          <p className="font-mono tabular-nums text-2xl font-bold">{formatINR(a.totalSales)}</p>
          <p className="text-[11px] text-zinc-500">Avg order value: {formatINR(a.averageOrderValue)}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
          <p className="text-xs text-zinc-500">Net Earnings</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatINR(a.netEarnings)}
          </p>
          <p className="text-[11px] text-zinc-500">Pending settlement: {formatINR(a.pendingSettlementAmount)}</p>
        </div>
      </div>

      {/* Order Status Breakdown Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {[
          ['Pending', a.pendingOrders, 'text-amber-700 dark:text-amber-400'],
          ['Accepted', a.acceptedOrders, 'text-blue-700 dark:text-blue-400'],
          ['Preparing', a.activePrepOrders, 'text-[#D9480F]'],
          ['Ready', a.readyForPickupOrders, 'text-emerald-700 dark:text-emerald-400'],
          ['Completed', a.completedOrders, 'text-emerald-700 dark:text-emerald-400'],
          ['Cancelled', a.cancelledOrders, 'text-zinc-600 dark:text-zinc-400'],
          ['Rejected', a.rejectedOrders, 'text-red-700 dark:text-red-400'],
          ['Avg Prep', `${a.avgPrepTimeMins}m`, 'text-zinc-900 dark:text-zinc-100'],
        ].map(([label, val, cls]) => (
          <div key={String(label)} className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <p className="text-[11px] text-zinc-500">{label}</p>
            <p className={`mt-1 font-mono text-lg font-bold tabular-nums ${cls}`}>{val}</p>
          </div>
        ))}
      </div>

      {/* Interactive Sales Chart + Period Comparison */}
      <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-sm">Sales Trend</h3>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <DeltaBadge pct={a.weekRevenueChangePct} label="week-over-week" />
              <DeltaBadge pct={a.monthRevenueChangePct} label="month-over-month" />
            </div>
          </div>
          <div className="flex gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-xs font-medium">
            {(['daily', 'weekly', 'monthly'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-3 py-1 rounded-md capitalize transition-colors ${
                  range === r
                    ? 'bg-white dark:bg-zinc-900 text-[#D9480F] shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <SalesBarChart points={chartPoints} />
      </div>

      {/* Earnings Summary + Rating Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
          <h3 className="font-semibold text-sm">Earnings Breakdown</h3>
          <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-800">
            <span className="text-zinc-500">Gross Revenue</span>
            <span className="font-mono font-semibold">{formatINR(a.grossRevenue)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-800">
            <span className="text-zinc-500">Platform Commission ({a.commissionPercent}%)</span>
            <span className="font-mono text-red-700 dark:text-red-400">-{formatINR(a.commissionDeduction)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-800">
            <span className="text-zinc-500">Refunds Deducted</span>
            <span className="font-mono text-red-700 dark:text-red-400">-{formatINR(a.refundDeductions)}</span>
          </div>
          <div className="flex justify-between pt-1 text-sm font-bold">
            <span>Net Payable</span>
            <span className="font-mono text-emerald-700 dark:text-emerald-400">{formatINR(a.netEarnings)}</span>
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
          <h3 className="font-semibold text-sm inline-flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-emerald-600" /> Bestselling Items
          </h3>
          {a.bestsellers.length === 0 ? (
            <p className="text-xs text-zinc-500">No dish sales recorded yet.</p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {a.bestsellers.map((d) => (
                <div key={d.name} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="font-medium truncate">{d.name}</span>
                  <span className="font-mono text-zinc-500 shrink-0">
                    {d.qty} sold · {formatINR(d.revenue)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
          <h3 className="font-semibold text-sm inline-flex items-center gap-1.5">
            <TrendingDown className="w-4 h-4 text-amber-600" /> Low-Performing Items
          </h3>
          {a.lowPerformers.length === 0 ? (
            <p className="text-xs text-zinc-500">Add menu items to track performance.</p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {a.lowPerformers.map((d) => (
                <div key={d.name} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="font-medium truncate">{d.name}</span>
                  <span className="font-mono text-zinc-500 shrink-0">{d.qty} sold</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Avg Prep Time & Recent Reviews */}
      <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-sm inline-flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
            Rating: {a.reviewCount > 0 ? `${a.averageRating}/5` : 'No ratings yet'} ({a.reviewCount} reviews)
          </h3>
          <span className="text-xs text-zinc-500 inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" /> Avg prep time: {a.avgPrepTimeMins} mins
          </span>
        </div>
        {a.recentReviews.length === 0 ? (
          <p className="text-xs text-zinc-500">No customer reviews yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {a.recentReviews.map((r, i) => (
              <div key={i} className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-600">{r.restaurantRating}/5 ★</span>
                  <span className="text-zinc-400">{formatDateIST(r.createdAt)}</span>
                </div>
                <p className="text-zinc-600 dark:text-zinc-400">{r.comment || 'Rated without comment.'}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
