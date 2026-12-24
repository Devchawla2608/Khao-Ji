import React, { useEffect, useState } from 'react';
import { Award, Star, TrendingUp } from 'lucide-react';
import { apiFetch, formatDateIST } from '../../lib/api';
import type { BadgeItem, LeaderboardEntry } from './types';

interface PerformancePayload {
  metrics: {
    overallRating: number;
    reviewCount: number;
    acceptanceRate: number;
    completionRate: number;
    cancellationRate: number;
    punctualityRate: number;
    avgPickupWaitMins: number;
    avgDeliveryTimeMins: number;
    complaintsCount: number;
    trends: Array<{ label: string; deliveries: number; onTime: number }>;
    ratingHistory: Array<{ rating: number; comment: string; createdAt: string }>;
  };
  badges: BadgeItem[];
  leaderboard: LeaderboardEntry[];
}

export function DeliveryPerformanceTab() {
  const [data, setData] = useState<PerformancePayload | null>(null);

  useEffect(() => {
    apiFetch<PerformancePayload>('/api/delivery/performance')
      .then(setData)
      .catch(() => {});
  }, []);

  if (!data) {
    return <p className="text-sm text-zinc-500 py-10 text-center">Loading performance metrics…</p>;
  }

  const m = data.metrics;
  const maxVal = Math.max(1, ...m.trends.map((t) => t.deliveries));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Overall Rating', `${m.overallRating} ★`, `${m.reviewCount} customer reviews`],
          ['Acceptance Rate', `${m.acceptanceRate}%`, 'Target: ≥ 80% for bonus'],
          ['Completion Rate', `${m.completionRate}%`, 'Accepted → Delivered'],
          ['Cancellation Rate', `${m.cancellationRate}%`, 'Keep below 5%'],
          ['Punctuality', `${m.punctualityRate}%`, 'Delivered within 40 mins'],
          ['Avg Pickup Wait', `${m.avgPickupWaitMins} min`, 'Time waiting at kitchen'],
          ['Avg Delivery Time', `${m.avgDeliveryTimeMins} min`, 'Total door-to-door'],
          ['Complaints', String(m.complaintsCount), 'Active customer disputes'],
        ].map(([label, val, sub]) => (
          <div key={label} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <p className="text-[11px] text-zinc-500">{label}</p>
            <p className="font-mono text-xl font-bold mt-1">{val}</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">{sub}</p>
          </div>
        ))}
      </div>

      {/* 7-day Trend Chart */}
      <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
        <h3 className="font-display text-base font-semibold inline-flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-[#D9480F]" /> 7-Day Delivery Trend
        </h3>
        <div className="grid grid-cols-7 gap-3 items-end h-36 pt-4">
          {m.trends.map((t) => {
            const hPct = Math.round((t.deliveries / maxVal) * 100);
            return (
              <div key={t.label} className="flex flex-col items-center gap-1.5 h-full justify-end">
                <span className="text-[11px] font-mono text-zinc-500">{t.deliveries}</span>
                <div className="w-full max-w-[36px] rounded-t-md bg-[#D9480F]/90 transition-all" style={{ height: `${Math.max(6, hPct)}%` }} />
                <span className="text-[11px] text-zinc-500">{t.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
            <Star className="w-4 h-4 text-amber-500" /> Recent Rating History
          </h3>
          {m.ratingHistory.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4">No individual customer ratings recorded yet.</p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {m.ratingHistory.map((r, i) => (
                <div key={i} className="py-2.5 space-y-0.5">
                  <div className="flex justify-between">
                    <span className="font-semibold text-amber-600">{r.rating}/5 ★</span>
                    <span className="text-zinc-400">{formatDateIST(r.createdAt)}</span>
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-400">{r.comment || 'Positive handover rating.'}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
          <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
            <Award className="w-4 h-4 text-[#D9480F]" /> How Metrics &amp; Policies Work
          </h3>
          <ul className="space-y-2 text-zinc-600 dark:text-zinc-400 list-disc list-inside">
            <li><strong>Acceptance Rate:</strong> Accepted requests divided by total incoming requests shown while online.</li>
            <li><strong>Completion Rate:</strong> Delivered orders divided by accepted orders. Unexcused drop-offs lower bonus eligibility.</li>
            <li><strong>Punctuality:</strong> Orders handed over within 40 minutes from placement time.</li>
            <li><strong>Badges &amp; Tiers:</strong> Higher ratings and acceptance unlock priority peak-hour batches and target bonuses.</li>
          </ul>
          <div className="grid grid-cols-2 gap-2 pt-2">
            {data.badges.map((b) => (
              <div key={b.id} className={`p-2.5 rounded-lg border ${b.unlocked ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-zinc-200 dark:border-zinc-800 opacity-60'}`}>
                <p className="font-semibold">{b.title}</p>
                <p className="font-mono text-[10px] text-zinc-500">{b.metricLabel}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
