import React, { useEffect, useState } from 'react';
import { CloudRain, Download, ReceiptIndianRupee, Save, ShieldAlert } from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../lib/api';

export interface FeeSettings {
  defaultCommissionPercent: number;
  platformFeeFixed: number;
  platformFeePercent: number;
  gstPercent: number;
  baseDeliveryFee: number;
  perKmDeliveryFee: number;
  freeDeliveryThreshold: number;
  rainModeEnabled: boolean;
  rainFee: number;
  otherChargesEnabled: boolean;
  otherChargesLabel: string;
  otherChargesAmount: number;
  deliveryPartnerPayoutMin: number;
  codEnabled?: boolean;
  codMaxOrderAmount?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface TransactionRow {
  id: string;
  type: 'ORDER_PAYMENT' | 'REFUND' | 'RESTAURANT_PAYOUT';
  reference: string;
  party: string;
  method: string;
  direction: 'IN' | 'OUT';
  amount: number;
  status: string;
  createdAt: string;
}

export interface EarningsSummary {
  totalOrders: number;
  activeOrdersCount: number;
  deliveredOrdersCount: number;
  cancelledOrdersCount: number;
  grossGMV: number;
  foodSubtotal: number;
  commissionEarned: number;
  platformFees: number;
  rainFees: number;
  otherCharges: number;
  deliveryFees: number;
  gstCollected: number;
  discountTotal: number;
  totalRefunds: number;
  payoutsSettled: number;
  payoutsPending: number;
  grossAdminEarnings: number;
  netAdminEarnings: number;
  defaultCommissionPercent: number;
  byRestaurant: {
    restaurantId: string;
    name: string;
    orders: number;
    subtotal: number;
    commissionPercent: number;
    commissionEarned: number;
    netToKitchen: number;
  }[];
  byDay: {
    date: string;
    orders: number;
    gmv: number;
    earnings: number;
  }[];
}

export interface AuditLogRow {
  id: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

// Protect CSV exports from spreadsheet formula injection
export function downloadSafeCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (val: string | number) => {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function EarningsPanel({ earnings }: { earnings: EarningsSummary | null }) {
  if (!earnings) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
        Loading earnings analytics...
      </div>
    );
  }

  const statCards = [
    { label: 'Net admin earnings', value: formatINR(earnings.netAdminEarnings), highlight: true },
    { label: 'Gross admin earnings', value: formatINR(earnings.grossAdminEarnings) },
    { label: 'Gross GMV', value: formatINR(earnings.grossGMV) },
    { label: `Commission (${earnings.defaultCommissionPercent}% def.)`, value: formatINR(earnings.commissionEarned) },
    { label: 'Platform fees', value: formatINR(earnings.platformFees) },
    { label: 'Rain fees', value: formatINR(earnings.rainFees) },
    { label: 'Other charges', value: formatINR(earnings.otherCharges) },
    { label: 'GST collected', value: formatINR(earnings.gstCollected) },
    { label: 'Delivery fees', value: formatINR(earnings.deliveryFees) },
    { label: 'Total refunds', value: `−${formatINR(earnings.totalRefunds)}` },
    { label: 'Payouts settled', value: formatINR(earnings.payoutsSettled) },
    { label: 'Payouts pending', value: formatINR(earnings.payoutsPending) },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {statCards.map((c) => (
          <div
            key={c.label}
            className={`p-4 rounded-xl border ${
              c.highlight
                ? 'bg-[#D9480F]/5 border-[#D9480F]/40'
                : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800'
            }`}
          >
            <p className="text-xs text-zinc-500">{c.label}</p>
            <p
              className={`mt-1 font-mono tabular-nums text-xl font-bold ${
                c.highlight ? 'text-[#D9480F]' : 'text-zinc-900 dark:text-zinc-100'
              }`}
            >
              {c.value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <h3 className="font-semibold text-sm">Earnings by restaurant</h3>
            <span className="text-xs text-zinc-500">{earnings.byRestaurant.length} kitchens</span>
          </div>
          {earnings.byRestaurant.length === 0 ? (
            <p className="p-5 text-xs text-zinc-500">No active orders yet to compute restaurant earnings.</p>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
                <tr>
                  <th className="p-3 font-medium">Kitchen</th>
                  <th className="p-3 font-medium">Orders</th>
                  <th className="p-3 font-medium">Comm %</th>
                  <th className="p-3 font-medium">My Share</th>
                  <th className="p-3 font-medium">Kitchen Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {earnings.byRestaurant.map((r) => (
                  <tr key={r.restaurantId}>
                    <td className="p-3 font-medium">{r.name}</td>
                    <td className="p-3 font-mono">{r.orders}</td>
                    <td className="p-3 font-mono">{r.commissionPercent}%</td>
                    <td className="p-3 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatINR(r.commissionEarned)}
                    </td>
                    <td className="p-3 font-mono">{formatINR(r.netToKitchen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <h3 className="font-semibold text-sm">Daily revenue (last 14 days)</h3>
            <span className="text-xs text-zinc-500">IST</span>
          </div>
          {earnings.byDay.length === 0 ? (
            <p className="p-5 text-xs text-zinc-500">No daily revenue records yet.</p>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
                <tr>
                  <th className="p-3 font-medium">Date</th>
                  <th className="p-3 font-medium">Orders</th>
                  <th className="p-3 font-medium">GMV</th>
                  <th className="p-3 font-medium">My Earnings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {earnings.byDay.map((d) => (
                  <tr key={d.date}>
                    <td className="p-3 font-mono">{d.date}</td>
                    <td className="p-3 font-mono">{d.orders}</td>
                    <td className="p-3 font-mono">{formatINR(d.gmv)}</td>
                    <td className="p-3 font-mono font-semibold text-[#D9480F]">
                      {formatINR(d.earnings)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export function TransactionsPanel({ transactions }: { transactions: TransactionRow[] }) {
  const [filterType, setFilterType] = useState<'ALL' | TransactionRow['type']>('ALL');
  const [query, setQuery] = useState('');

  const filtered = transactions.filter((t) => {
    if (filterType !== 'ALL' && t.type !== filterType) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return (
        t.reference.toLowerCase().includes(q) ||
        t.party.toLowerCase().includes(q) ||
        t.status.toLowerCase().includes(q) ||
        t.method.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleExport = () => {
    downloadSafeCsv(
      `khao-ji-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Type', 'Reference', 'Party', 'Method', 'Direction', 'Amount (INR)', 'Status', 'Date'],
      filtered.map((t) => [t.type, t.reference, t.party, t.method, t.direction, t.amount, t.status, t.createdAt])
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="Search order #, UTR, party..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 w-56"
          />
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          >
            <option value="ALL">All types</option>
            <option value="ORDER_PAYMENT">Order payments</option>
            <option value="REFUND">Refunds</option>
            <option value="RESTAURANT_PAYOUT">Restaurant payouts</option>
          </select>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-6 text-sm text-zinc-500 flex items-center gap-2">
            <ReceiptIndianRupee className="w-4 h-4" />
            No transactions match this filter yet.
          </div>
        ) : (
          <table className="w-full text-xs text-left">
            <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
              <tr>
                <th className="p-3 font-medium">Type</th>
                <th className="p-3 font-medium">Reference</th>
                <th className="p-3 font-medium">Party</th>
                <th className="p-3 font-medium">Method</th>
                <th className="p-3 font-medium">Amount</th>
                <th className="p-3 font-medium">Status</th>
                <th className="p-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {filtered.map((t) => (
                <tr key={t.id}>
                  <td className="p-3 font-medium whitespace-nowrap">{t.type.replace(/_/g, ' ')}</td>
                  <td className="p-3 font-mono whitespace-nowrap">{t.reference}</td>
                  <td className="p-3 text-zinc-600 dark:text-zinc-400">{t.party}</td>
                  <td className="p-3 font-mono whitespace-nowrap">{t.method}</td>
                  <td
                    className={`p-3 font-mono font-semibold whitespace-nowrap ${
                      t.direction === 'IN'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {t.direction === 'IN' ? '+' : '−'}
                    {formatINR(t.amount)}
                  </td>
                  <td className="p-3 whitespace-nowrap">{t.status.replace(/_/g, ' ')}</td>
                  <td className="p-3 text-zinc-500 whitespace-nowrap">{formatDateIST(t.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function FeeSettingsPanel({
  settings,
  onSaved,
  toast,
}: {
  settings: FeeSettings | null;
  onSaved: (next: FeeSettings) => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [form, setForm] = useState<FeeSettings | null>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  if (!form) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
        Loading fee configuration...
      </div>
    );
  }

  const updateNum = (key: keyof FeeSettings, val: string) => {
    setForm((prev) => (prev ? { ...prev, [key]: val === '' ? 0 : Number(val) } : prev));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: FeeSettings }>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          defaultCommissionPercent: Number(form.defaultCommissionPercent) || 0,
          platformFeeFixed: Number(form.platformFeeFixed) || 0,
          platformFeePercent: Number(form.platformFeePercent) || 0,
          gstPercent: Number(form.gstPercent) || 0,
          baseDeliveryFee: Number(form.baseDeliveryFee) || 0,
          perKmDeliveryFee: Number(form.perKmDeliveryFee) || 0,
          freeDeliveryThreshold: Number(form.freeDeliveryThreshold) || 0,
          rainModeEnabled: Boolean(form.rainModeEnabled),
          rainFee: Number(form.rainFee) || 0,
          otherChargesEnabled: Boolean(form.otherChargesEnabled),
          otherChargesLabel: form.otherChargesLabel.trim() || 'Handling / Surge fee',
          otherChargesAmount: Number(form.otherChargesAmount) || 0,
          deliveryPartnerPayoutMin: Number(form.deliveryPartnerPayoutMin) || 0,
          codEnabled: Boolean(form.codEnabled),
          codMaxOrderAmount: Number(form.codMaxOrderAmount) || 1500,
        }),
      });
      setForm(res.settings);
      onSaved(res.settings);
      toast('Fee & commission settings saved — applied immediately to checkout', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save fee settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const sampleSubtotal = 300;
  const samplePlatformFee = Math.round(
    form.platformFeeFixed + (sampleSubtotal * form.platformFeePercent) / 100
  );
  const sampleDelivery = sampleSubtotal >= form.freeDeliveryThreshold && form.freeDeliveryThreshold > 0 ? 0 : form.baseDeliveryFee;
  const sampleRain = form.rainModeEnabled ? form.rainFee : 0;
  const sampleOther = form.otherChargesEnabled ? form.otherChargesAmount : 0;
  const sampleGst = Math.round((sampleSubtotal * form.gstPercent) / 100);
  const sampleTotal = sampleSubtotal + samplePlatformFee + sampleDelivery + sampleRain + sampleOther + sampleGst;

  return (
    <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-8 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-5">
        <div>
          <h3 className="font-semibold text-base">Platform fees, commissions & surge charges</h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Changes update cart totals and new order bills immediately across Khao Ji.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="space-y-1 text-xs">
            <span className="text-zinc-500 font-medium">Default restaurant commission (%)</span>
            <input
              type="number"
              step="0.5"
              min={0}
              max={50}
              value={form.defaultCommissionPercent}
              onChange={(e) => updateNum('defaultCommissionPercent', e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-500 font-medium">Platform fee (fixed ₹)</span>
            <input
              type="number"
              min={0}
              max={200}
              value={form.platformFeeFixed}
              onChange={(e) => updateNum('platformFeeFixed', e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-500 font-medium">Platform fee (% of food)</span>
            <input
              type="number"
              step="0.5"
              min={0}
              max={25}
              value={form.platformFeePercent}
              onChange={(e) => updateNum('platformFeePercent', e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-500 font-medium">GST rate (%)</span>
            <input
              type="number"
              step="0.5"
              min={0}
              max={28}
              value={form.gstPercent}
              onChange={(e) => updateNum('gstPercent', e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-500 font-medium">Base delivery fee (₹)</span>
            <input
              type="number"
              min={0}
              max={200}
              value={form.baseDeliveryFee}
              onChange={(e) => updateNum('baseDeliveryFee', e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-500 font-medium">Per-km fee after 2 km (₹)</span>
            <input
              type="number"
              min={0}
              max={100}
              value={form.perKmDeliveryFee}
              onChange={(e) => updateNum('perKmDeliveryFee', e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-500 font-medium">Free delivery above (₹, 0=off)</span>
            <input
              type="number"
              min={0}
              max={10000}
              value={form.freeDeliveryThreshold}
              onChange={(e) => updateNum('freeDeliveryThreshold', e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-500 font-medium">Min delivery partner payout (₹)</span>
            <input
              type="number"
              min={0}
              max={500}
              value={form.deliveryPartnerPayoutMin}
              onChange={(e) => updateNum('deliveryPartnerPayoutMin', e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </label>
        </div>

        {/* Rain Surge Fee */}
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.rainModeEnabled}
              onChange={(e) => setForm({ ...form, rainModeEnabled: e.target.checked })}
              className="w-4 h-4 accent-[#D9480F]"
            />
            <div>
              <p className="text-sm font-semibold flex items-center gap-1.5">
                <CloudRain className="w-4 h-4 text-sky-600" />
                Rain surge fee mode
              </p>
              <p className="text-xs text-zinc-500">Applies to delivery orders only while enabled.</p>
            </div>
          </label>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-zinc-500">₹</span>
            <input
              type="number"
              min={0}
              max={200}
              value={form.rainFee}
              onChange={(e) => updateNum('rainFee', e.target.value)}
              className="w-24 px-3 py-1.5 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            />
          </div>
        </div>

        {/* Other Custom Charges */}
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 space-y-3">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.otherChargesEnabled}
              onChange={(e) => setForm({ ...form, otherChargesEnabled: e.target.checked })}
              className="w-4 h-4 accent-[#D9480F]"
            />
            <div>
              <p className="text-sm font-semibold">Custom other charge</p>
              <p className="text-xs text-zinc-500">e.g. Night surge, Festival handling, Small cart fee.</p>
            </div>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              maxLength={60}
              placeholder="Charge label"
              value={form.otherChargesLabel}
              onChange={(e) => setForm({ ...form, otherChargesLabel: e.target.value })}
              className="sm:col-span-2 px-3 py-1.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            />
            <input
              type="number"
              min={0}
              max={500}
              placeholder="Amount ₹"
              value={form.otherChargesAmount}
              onChange={(e) => updateNum('otherChargesAmount', e.target.value)}
              className="px-3 py-1.5 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            />
          </div>
        </div>

        {/* Cash on Delivery Toggle (OFF by default) */}
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.codEnabled)}
              onChange={(e) => setForm({ ...form, codEnabled: e.target.checked })}
              className="w-4 h-4 accent-[#D9480F]"
            />
            <div>
              <p className="text-sm font-semibold">Allow Cash on Delivery (COD)</p>
              <p className="text-xs text-zinc-500">
                Off by default (Direct UPI prepaid only). Turn on only when ready to collect cash.
              </p>
            </div>
          </label>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-zinc-500">Max ₹</span>
            <input
              type="number"
              min={100}
              max={20000}
              value={form.codMaxOrderAmount ?? 1500}
              onChange={(e) => updateNum('codMaxOrderAmount', e.target.value)}
              className="w-24 px-3 py-1.5 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving settings...' : 'Save fees & commissions'}
        </button>
      </div>

      {/* Live Bill Preview */}
      <div className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 h-fit">
        <h3 className="font-semibold text-sm">Live checkout preview (₹300 order)</h3>
        <div className="space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-zinc-500">Item subtotal</span>
            <span className="font-mono">{formatINR(sampleSubtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-500">Delivery fee (≤2 km)</span>
            <span className="font-mono">{sampleDelivery === 0 ? 'Free' : formatINR(sampleDelivery)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-500">
              Platform fee (₹{form.platformFeeFixed} + {form.platformFeePercent}%)
            </span>
            <span className="font-mono">{formatINR(samplePlatformFee)}</span>
          </div>
          {form.rainModeEnabled && (
            <div className="flex justify-between text-sky-700 dark:text-sky-400">
              <span>Rain fee</span>
              <span className="font-mono">{formatINR(sampleRain)}</span>
            </div>
          )}
          {form.otherChargesEnabled && (
            <div className="flex justify-between">
              <span className="text-zinc-500">{form.otherChargesLabel || 'Other charges'}</span>
              <span className="font-mono">{formatINR(sampleOther)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-zinc-500">GST ({form.gstPercent}%)</span>
            <span className="font-mono">{formatINR(sampleGst)}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800 font-semibold text-sm">
            <span>Customer pays</span>
            <span className="font-mono">{formatINR(sampleTotal)}</span>
          </div>
          <div className="flex justify-between pt-2 text-emerald-700 dark:text-emerald-400 font-medium">
            <span>Est. admin earning (incl. {form.defaultCommissionPercent}% comm.)</span>
            <span className="font-mono">
              {formatINR(
                Math.round((sampleSubtotal * form.defaultCommissionPercent) / 100) +
                  samplePlatformFee +
                  sampleRain +
                  sampleOther
              )}
            </span>
          </div>
        </div>
        {form.updatedBy && (
          <p className="text-[11px] text-zinc-400 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            Last updated by {form.updatedBy}
          </p>
        )}
      </div>
    </form>
  );
}

export function AuditLogsPanel({ logs }: { logs: AuditLogRow[] }) {
  return (
    <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
      {logs.length === 0 ? (
        <div className="p-6 text-sm text-zinc-500 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4" />
          No admin actions logged yet in this session.
        </div>
      ) : (
        <table className="w-full text-xs text-left">
          <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
            <tr>
              <th className="p-3 font-medium">Action</th>
              <th className="p-3 font-medium">Resource</th>
              <th className="p-3 font-medium">Details</th>
              <th className="p-3 font-medium">Time (IST)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="p-3 font-mono font-semibold text-[#D9480F] whitespace-nowrap">{l.action}</td>
                <td className="p-3 whitespace-nowrap">
                  {l.resourceType} <span className="font-mono text-zinc-400">{l.resourceId.slice(-8)}</span>
                </td>
                <td className="p-3 text-zinc-600 dark:text-zinc-400 max-w-md truncate">
                  {Object.keys(l.details || {}).length > 0 ? JSON.stringify(l.details) : '—'}
                </td>
                <td className="p-3 text-zinc-500 whitespace-nowrap">{formatDateIST(l.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

interface LedgerEntryRow {
  id: string;
  orderNumber?: string;
  type: string;
  direction: 'CREDIT' | 'DEBIT';
  amountRupees: number;
  reference: string;
  note: string;
  createdAt: string;
}

interface ReconciliationReport {
  generatedAt: string;
  totals: {
    totalOrderGross: number;
    verifiedPaymentsTotal: number;
    pendingVerificationCount: number;
    pendingVerificationAmount: number;
    failedCount: number;
    failedAmount: number;
    refundsTotal: number;
    payoutsSettledTotal: number;
    expectedCommission: number;
    ledgerCommission: number;
    ledgerCredits: number;
    ledgerDebits: number;
    ledgerNet: number;
    ledgerRefunds: number;
    paymentVariance: number;
  };
  discrepancyCount: number;
  discrepancies: { severity: 'HIGH' | 'MEDIUM' | 'LOW'; code: string; message: string; orderNumber?: string }[];
}

export function LedgerReconciliationPanel({
  toast,
}: {
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [entries, setEntries] = useState<LedgerEntryRow[]>([]);
  const [report, setReport] = useState<ReconciliationReport | null>(null);
  const [direction, setDirection] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = () => {
    apiFetch<{ entries: LedgerEntryRow[] }>('/api/admin/ledger')
      .then((d) => setEntries(d.entries || []))
      .catch(() => {});
    apiFetch<{ report: ReconciliationReport }>('/api/admin/reconciliation')
      .then((d) => setReport(d.report))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/admin/ledger/adjustment', {
        method: 'POST',
        body: JSON.stringify({
          direction,
          amountRupees: Number(amount),
          reference: reference.trim(),
          note: note.trim(),
        }),
      });
      setAmount('');
      setReference('');
      setNote('');
      toast('Immutable adjustment recorded in ledger', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to record adjustment', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 pt-6 border-t border-zinc-200 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold">Reconciliation &amp; Immutable Ledger</h3>
          <p className="text-xs text-zinc-500">
            Append-only financial audit trail comparing orders, verified payments, refunds, and payouts.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadSafeCsv(
              `khao-ji-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
              ['Time', 'Type', 'Direction', 'Amount (INR)', 'Order #', 'Reference', 'Note'],
              entries.map((l) => [
                l.createdAt,
                l.type,
                l.direction,
                l.amountRupees,
                l.orderNumber || '',
                l.reference,
                l.note,
              ])
            )
          }
          disabled={entries.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" /> Export Ledger CSV
        </button>
      </div>

      {report && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <p className="text-zinc-500">Verified Payments</p>
              <p className="font-mono font-bold text-base mt-0.5">{formatINR(report.totals.verifiedPaymentsTotal)}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <p className="text-zinc-500">Pending UTR ({report.totals.pendingVerificationCount})</p>
              <p className="font-mono font-bold text-base mt-0.5">{formatINR(report.totals.pendingVerificationAmount)}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <p className="text-zinc-500">Ledger Net (Cr − Dr)</p>
              <p className="font-mono font-bold text-base mt-0.5">{formatINR(report.totals.ledgerNet)}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <p className="text-zinc-500">Discrepancies</p>
              <p
                className={`font-mono font-bold text-base mt-0.5 ${
                  report.discrepancyCount === 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {report.discrepancyCount}
              </p>
            </div>
          </div>

          {report.discrepancies.length > 0 && (
            <div className="space-y-2">
              {report.discrepancies.map((d, idx) => (
                <div
                  key={`${d.code}-${idx}`}
                  className={`p-3 rounded-lg border text-xs ${
                    d.severity === 'HIGH'
                      ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <strong className="font-mono mr-2">[{d.severity}] {d.code}</strong>
                  {d.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={handleAdjust}
        className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
      >
        <select
          value={direction}
          onChange={(e) => setDirection(e.target.value as 'CREDIT' | 'DEBIT')}
          className="sm:col-span-2 px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        >
          <option value="CREDIT">Credit (+)</option>
          <option value="DEBIT">Debit (−)</option>
        </select>
        <input
          type="number"
          required
          min={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Amount ₹"
          className="sm:col-span-2 px-3 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          required
          minLength={2}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder="Ref / UTR / ticket #"
          className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          required
          minLength={4}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Reason for compensating adjustment"
          className="sm:col-span-4 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <button
          type="submit"
          disabled={submitting}
          className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg disabled:opacity-60"
        >
          {submitting ? 'Saving...' : 'Post Entry'}
        </button>
      </form>

      <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
        {entries.length === 0 ? (
          <p className="p-5 text-xs text-zinc-500">
            No immutable ledger entries yet. Entries are recorded automatically when payments are verified, deliveries complete, refunds process, or adjustments are posted.
          </p>
        ) : (
          <table className="w-full text-xs text-left">
            <thead className="bg-zinc-50 dark:bg-zinc-950 text-zinc-500">
              <tr>
                <th className="p-3 font-medium">Type</th>
                <th className="p-3 font-medium">Amount</th>
                <th className="p-3 font-medium">Reference</th>
                <th className="p-3 font-medium">Note</th>
                <th className="p-3 font-medium">Time (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {entries.map((l) => (
                <tr key={l.id}>
                  <td className="p-3 font-medium whitespace-nowrap">{l.type.replace(/_/g, ' ')}</td>
                  <td
                    className={`p-3 font-mono font-semibold whitespace-nowrap ${
                      l.direction === 'CREDIT'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {l.direction === 'CREDIT' ? '+' : '−'}
                    {formatINR(l.amountRupees)}
                  </td>
                  <td className="p-3 font-mono whitespace-nowrap">{l.reference || l.orderNumber || '—'}</td>
                  <td className="p-3 text-zinc-600 dark:text-zinc-400 max-w-sm truncate">{l.note}</td>
                  <td className="p-3 text-zinc-500 whitespace-nowrap">{formatDateIST(l.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
