import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Download,
  IndianRupee,
  Trophy,
  Wallet,
} from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../../lib/api';
import { downloadSafeCsv } from '../AdminFinancePanels';
import type {
  BadgeItem,
  DeliveryRulesConfig,
  EarningsSummary,
  IncentiveItem,
  LeaderboardEntry,
} from './types';

interface EarningsPayload {
  summary: EarningsSummary;
  transactions: Array<{
    id: string;
    type: string;
    direction: 'CREDIT' | 'DEBIT';
    amount: number;
    description: string;
    reference: string;
    status: string;
    createdAt: string;
  }>;
  withdrawals: Array<{
    id: string;
    amount: number;
    method: 'BANK' | 'UPI';
    destinationMasked: string;
    status: string;
    reference: string;
    requestedAt: string;
    settledAt?: string;
    failureReason?: string;
  }>;
  rules: DeliveryRulesConfig;
  incentives: IncentiveItem[];
  badges: BadgeItem[];
  leaderboard: LeaderboardEntry[];
}

export function DeliveryEarningsTab({
  toast,
}: {
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [subTab, setSubTab] = useState<'overview' | 'wallet' | 'incentives'>('overview');
  const [payload, setPayload] = useState<EarningsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [wdAmount, setWdAmount] = useState('');
  const [wdMethod, setWdMethod] = useState<'BANK' | 'UPI'>('BANK');
  const [requestingWd, setRequestingWd] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<EarningsPayload>('/api/delivery/earnings');
      setPayload(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load earnings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(wdAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast('Enter a valid withdrawal amount.', 'error');
      return;
    }
    setRequestingWd(true);
    try {
      await apiFetch('/api/delivery/withdrawals', {
        method: 'POST',
        body: JSON.stringify({ amount, method: wdMethod }),
      });
      toast('Withdrawal request submitted for settlement.', 'success');
      setWdAmount('');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Withdrawal request failed.', 'error');
    } finally {
      setRequestingWd(false);
    }
  };

  const exportStatement = () => {
    if (!payload) return;
    const s = payload.summary;
    const rows: (string | number)[][] = s.perOrderBreakdown.map((b) => [
      b.orderNumber,
      new Date(b.deliveredAt).toLocaleDateString('en-IN'),
      b.paymentMethod,
      b.distanceKm,
      b.baseFee,
      b.distanceFee,
      b.peakBonus,
      b.rainBonus,
      b.surgeBonus,
      b.tip,
      b.total,
    ]);
    rows.push([]);
    rows.push(['TOTAL', '', '', '', s.baseEarnings, s.distanceEarnings, s.peakHourIncentives, s.weatherIncentives, s.surgeIncentives, s.tips, s.lifetime]);
    downloadSafeCsv(
      `khao-ji-rider-statement-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Order #', 'Date', 'Method', 'Dist (km)', 'Base Fee', 'Distance Fee', 'Peak', 'Rain', 'Surge', 'Tips', 'Total (INR)'],
      rows
    );
    toast('Earnings statement downloaded', 'success');
  };

  if (loading || !payload) {
    return <p className="text-sm text-zinc-500 py-10 text-center">Loading backend-verified earnings…</p>;
  }

  const s = payload.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'overview', label: 'Earnings Breakdown' },
            { id: 'wallet', label: 'Wallet & Withdrawals' },
            { id: 'incentives', label: 'Incentives & Rewards' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg ${
                subTab === t.id
                  ? 'bg-[#D9480F] text-white'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={exportStatement}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
        >
          <Download className="w-3.5 h-3.5" /> Download Statement CSV
        </button>
      </div>

      {subTab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              ['Today', formatINR(s.today)],
              ['Yesterday', formatINR(s.yesterday)],
              ['Weekly (7d)', formatINR(s.weekly)],
              ['Monthly', formatINR(s.monthly)],
              ['Lifetime', formatINR(s.lifetime)],
            ].map(([label, val]) => (
              <div key={label} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <p className="text-[11px] text-zinc-500">{label}</p>
                <p className="font-mono text-lg font-bold mt-1">{val}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5 text-xs">
              <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
                <IndianRupee className="w-4 h-4 text-[#D9480F]" /> Server-Verified Earnings Components
              </h3>
              {[
                ['Base Delivery Fees', s.baseEarnings, '+'],
                ['Distance-Based Earnings', s.distanceEarnings, '+'],
                ['Peak-Hour Incentives', s.peakHourIncentives, '+'],
                ['Weekend / Surge Incentives', s.surgeIncentives, '+'],
                ['Rain / Weather Incentives', s.weatherIncentives, '+'],
                ['Customer Tips', s.tips, '+'],
                ['Platform Bonuses', s.bonuses, '+'],
                ['Deductions', s.deductions, '-'],
                ['Penalties (transparent)', s.penalties, '-'],
              ].map(([label, amt, sign]) => (
                <div key={String(label)} className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-800 last:border-0">
                  <span className="text-zinc-600 dark:text-zinc-400">{label}</span>
                  <span className={`font-mono font-semibold ${sign === '-' && Number(amt) > 0 ? 'text-red-600' : ''}`}>
                    {sign === '-' ? '-' : ''}
                    {formatINR(Number(amt))}
                  </span>
                </div>
              ))}
              <div className="flex justify-between pt-2 text-sm font-bold border-t border-zinc-200 dark:border-zinc-700">
                <span>Net Payable (Withdrawable)</span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">{formatINR(s.netPayable)}</span>
              </div>
              <p className="text-[11px] text-zinc-500 pt-1">
                All amounts are computed and verified by the backend using platform fee rules (Base ₹{payload.rules.baseFeePerOrder} + ₹{payload.rules.perKmRate}/km).
              </p>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
              <h3 className="font-display text-base font-semibold">Per-Order Earnings Breakdown</h3>
              {s.perOrderBreakdown.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6">Complete your first delivery to view itemized payouts.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-72 overflow-y-auto text-xs">
                  {s.perOrderBreakdown.map((b) => (
                    <div key={b.orderId} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-mono font-bold">{b.orderNumber}</p>
                        <p className="text-[11px] text-zinc-500">
                          {b.distanceKm} km · Base ₹{b.baseFee} + Dist ₹{b.distanceFee}
                          {b.peakBonus > 0 ? ` + Peak ₹${b.peakBonus}` : ''}
                          {b.rainBonus > 0 ? ` + Rain ₹${b.rainBonus}` : ''}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {formatINR(b.total)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'wallet' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              ['Available Balance', formatINR(s.walletAvailable)],
              ['Pending Settlements', formatINR(s.walletPending)],
              ['Withdrawable Now', formatINR(s.withdrawableBalance)],
              ['Total Withdrawn', formatINR(s.totalWithdrawn)],
            ].map(([label, val]) => (
              <div key={label} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <p className="text-[11px] text-zinc-500">{label}</p>
                <p className="font-mono text-lg font-bold mt-1">{val}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleWithdraw} className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
              <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-[#D9480F]" /> Request Withdrawal
              </h3>
              <p className="text-zinc-500">
                Minimum withdrawal: <strong>₹{payload.rules.minWithdrawalAmount}</strong>. Automatic scheduled payouts settle every Monday.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-zinc-500 font-medium">Amount (₹)</span>
                  <input
                    type="number"
                    min={payload.rules.minWithdrawalAmount}
                    max={s.withdrawableBalance || 100000}
                    required
                    value={wdAmount}
                    onChange={(e) => setWdAmount(e.target.value)}
                    placeholder="e.g., 500"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500 font-medium">Payout Method</span>
                  <select
                    value={wdMethod}
                    onChange={(e) => setWdMethod(e.target.value as 'BANK' | 'UPI')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  >
                    <option value="BANK">Bank Account</option>
                    <option value="UPI">UPI ID</option>
                  </select>
                </label>
              </div>
              <button
                type="submit"
                disabled={requestingWd || s.withdrawableBalance < payload.rules.minWithdrawalAmount}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] disabled:opacity-50 rounded-lg"
              >
                {requestingWd ? 'Requesting...' : 'Submit Withdrawal Request'}
              </button>
              {payload.withdrawals.length > 0 && (
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                  <p className="font-semibold">Settlement History</p>
                  {payload.withdrawals.map((w) => (
                    <div key={w.id} className="flex justify-between items-center">
                      <span>{w.reference} · {w.method} ({w.destinationMasked})</span>
                      <span className="font-mono font-semibold">{formatINR(w.amount)} · {w.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </form>

            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
              <h3 className="font-display text-base font-semibold">Wallet Transaction History</h3>
              {payload.transactions.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6">No transactions recorded yet.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-80 overflow-y-auto text-xs">
                  {payload.transactions.map((tx) => (
                    <div key={tx.id} className="py-2.5 flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        {tx.direction === 'CREDIT' ? (
                          <ArrowDownLeft className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
                        )}
                        <div>
                          <p className="font-medium">{tx.description}</p>
                          <p className="text-[11px] text-zinc-500">{tx.reference} · {formatDateIST(tx.createdAt)} · {tx.status}</p>
                        </div>
                      </div>
                      <span className={`font-mono font-bold whitespace-nowrap ${tx.direction === 'CREDIT' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                        {tx.direction === 'CREDIT' ? '+' : '-'}{formatINR(tx.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'incentives' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {payload.incentives.map((inc) => {
              const pct = Math.min(100, Math.round((inc.current / Math.max(1, inc.target)) * 100));
              return (
                <div key={inc.id} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">{inc.category}</span>
                      <h4 className="font-semibold text-sm mt-0.5">{inc.title}</h4>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-mono font-bold">
                      +{formatINR(inc.rewardAmount)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div className="h-full bg-[#D9480F]" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>{inc.current}/{inc.target} {inc.unit}</span>
                    {inc.unlocked ? (
                      <span className="text-emerald-600 font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Unlocked
                      </span>
                    ) : (
                      <span className="text-zinc-500">{pct}% done</span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500">{inc.eligibility}</p>
                  <p className="text-[10px] text-zinc-400">Expires: {formatDateIST(inc.expiresAt)}</p>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
              <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
                <Award className="w-4 h-4 text-[#D9480F]" /> Achievement Badges
              </h3>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                {payload.badges.map((b) => (
                  <div
                    key={b.id}
                    className={`p-3 rounded-lg border ${
                      b.unlocked
                        ? 'border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/30'
                        : 'border-zinc-200 dark:border-zinc-800 opacity-60'
                    }`}
                  >
                    <p className="font-semibold">{b.title}</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">{b.description}</p>
                    <p className="font-mono text-[11px] font-semibold mt-1">{b.metricLabel}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
              <h3 className="font-display text-base font-semibold inline-flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-500" /> Weekly Fleet Leaderboard
              </h3>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                {payload.leaderboard.map((row) => (
                  <div
                    key={row.rank}
                    className={`py-2.5 flex items-center justify-between ${
                      row.isYou ? 'font-bold text-[#D9480F]' : ''
                    }`}
                  >
                    <span>#{row.rank} · {row.name}</span>
                    <span className="font-mono">{row.deliveries} trips · {row.rating} ★</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
