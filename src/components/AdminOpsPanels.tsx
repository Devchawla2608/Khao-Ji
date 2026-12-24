import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, FileText, MapPin, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../lib/api';
import { downloadSafeCsv } from './AdminFinancePanels';

interface OverviewData {
  range: string;
  customers: { total: number; active: number; newInRange: number; repeatCustomers?: number; repeatPurchaseRate?: number };
  restaurants: { total: number; approved: number; pending: number; suspended: number };
  deliveryPartners: { total: number; pending: number; approved: number; online: number };
  orders: {
    total: number;
    today: number;
    pending: number;
    delivered: number;
    cancelled: number;
    completionRate: number;
    avgOrderValue: number;
  };
  finance: {
    grossOrderValue: number;
    platformRevenue: number;
    restaurantPayoutsSettled: number;
    pendingSettlements: number;
    refundAmount: number;
    pendingRefunds: number;
    deliveryFeesTotal: number;
    totalDiscounts?: number;
  };
}

interface ZoneRow {
  id: string;
  city: string;
  pincode: string;
  areaName: string;
  baseDeliveryFee: number;
  perKmFee: number;
  surgeFee: number;
  maxDistanceKm: number;
  etaMins: number;
  isActive: boolean;
}

interface ContentRow {
  key: string;
  title: string;
  body: string;
  updatedBy: string;
  updatedAt: string;
}

export function OverviewAnalyticsPanel({
  toast,
}: {
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [range, setRange] = useState<'today' | 'yesterday' | '7d' | '30d' | 'month' | 'prev_month'>('30d');
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<OverviewData>(`/api/admin/overview?range=${range}`);
      setData(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load overview metrics', 'error');
    } finally {
      setLoading(false);
    }
  }, [range, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const ranges: { id: typeof range; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: '7d', label: 'Last 7 days' },
    { id: '30d', label: 'Last 30 days' },
    { id: 'month', label: 'This month' },
    { id: 'prev_month', label: 'Prev month' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-[#D9480F]" />
          <h2 className="font-display text-lg font-semibold">Platform Overview (Live Database)</h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {ranges.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                range === r.id
                  ? 'bg-[#D9480F] text-white border-[#D9480F]'
                  : 'border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800'
              }`}
            >
              {r.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              if (!data) return;
              downloadSafeCsv(
                `khao-ji-overview-${range}.csv`,
                ['Metric', 'Value'],
                [
                  ['Range', data.range],
                  ['Gross Order Value (INR)', data.finance.grossOrderValue],
                  ['Platform Revenue (INR)', data.finance.platformRevenue],
                  ['Total Discounts (INR)', data.finance.totalDiscounts || 0],
                  ['Refunds (INR)', data.finance.refundAmount],
                  ['Pending Refunds (INR)', data.finance.pendingRefunds],
                  ['Settled Payouts (INR)', data.finance.restaurantPayoutsSettled],
                  ['Pending Settlements (INR)', data.finance.pendingSettlements],
                  ['Total Orders', data.orders.total],
                  ['Delivered Orders', data.orders.delivered],
                  ['Cancelled/Rejected Orders', data.orders.cancelled],
                  ['Completion Rate (%)', data.orders.completionRate],
                  ['Average Order Value (INR)', data.orders.avgOrderValue],
                  ['Total Customers', data.customers.total],
                  ['Repeat Customers', data.customers.repeatCustomers || 0],
                  ['Repeat Purchase Rate (%)', data.customers.repeatPurchaseRate || 0],
                  ['Total Restaurants', data.restaurants.total],
                  ['Total Delivery Partners', data.deliveryPartners.total],
                ]
              );
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-zinc-200 dark:border-zinc-700 rounded-lg"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {!data ? (
        <p className="text-sm text-zinc-500 py-8 text-center">Loading platform analytics…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              ['Gross Order Value', formatINR(data.finance.grossOrderValue), `${data.orders.total} orders`],
              ['Platform Revenue', formatINR(data.finance.platformRevenue), 'Net of refunds'],
              ['Orders Delivered', String(data.orders.delivered), `${data.orders.completionRate}% completion`],
              ['Avg Order Value', formatINR(data.orders.avgOrderValue), `${data.orders.today} today`],
              ['Customers', String(data.customers.total), `${data.customers.active} active · +${data.customers.newInRange}`],
              ['Repeat Buyers', `${data.customers.repeatPurchaseRate ?? 0}%`, `${data.customers.repeatCustomers ?? 0} repeat customers`],
              ['Restaurants', String(data.restaurants.total), `${data.restaurants.approved} approved · ${data.restaurants.pending} pending`],
              ['Delivery Fleet', String(data.deliveryPartners.total), `${data.deliveryPartners.online} online · ${data.deliveryPartners.pending} pending`],
              ['Refunds', formatINR(data.finance.refundAmount), `${formatINR(data.finance.pendingRefunds)} pending`],
              ['Total Discounts', formatINR(data.finance.totalDiscounts ?? 0), 'Coupon expenditure'],
            ].map(([label, value, sub]) => (
              <div
                key={label}
                className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <p className="text-xs text-zinc-500">{label}</p>
                <p className="mt-1 font-mono tabular-nums text-xl font-bold">{value}</p>
                <p className="text-[11px] text-zinc-500 mt-0.5">{sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
              <p className="font-semibold text-sm">Order Status Breakdown</p>
              <p className="text-zinc-500">Pending / In Progress: <strong className="text-zinc-900 dark:text-white">{data.orders.pending}</strong></p>
              <p className="text-zinc-500">Delivered: <strong className="text-emerald-700 dark:text-emerald-400">{data.orders.delivered}</strong></p>
              <p className="text-zinc-500">Cancelled / Rejected: <strong className="text-red-700 dark:text-red-400">{data.orders.cancelled}</strong></p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
              <p className="font-semibold text-sm">Settlements</p>
              <p className="text-zinc-500">Settled Payouts: <strong className="text-emerald-700 dark:text-emerald-400">{formatINR(data.finance.restaurantPayoutsSettled)}</strong></p>
              <p className="text-zinc-500">Pending Settlements: <strong className="text-amber-700 dark:text-amber-400">{formatINR(data.finance.pendingSettlements)}</strong></p>
              <p className="text-zinc-500">Delivery Fees Total: <strong className="text-zinc-900 dark:text-white">{formatINR(data.finance.deliveryFeesTotal)}</strong></p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
              <p className="font-semibold text-sm">Moderation Queues</p>
              <p className="text-zinc-500">Pending Restaurants: <strong>{data.restaurants.pending}</strong></p>
              <p className="text-zinc-500">Suspended Restaurants: <strong>{data.restaurants.suspended}</strong></p>
              <p className="text-zinc-500">Pending Riders: <strong>{data.deliveryPartners.pending}</strong></p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function DeliveryZonesPanel({
  toast,
}: {
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [zones, setZones] = useState<ZoneRow[]>([]);
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [baseDeliveryFee, setBaseDeliveryFee] = useState('29');
  const [surgeFee, setSurgeFee] = useState('0');
  const [etaMins, setEtaMins] = useState('35');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ zones: ZoneRow[] }>('/api/admin/zones');
      setZones(res.zones);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/zones', {
        method: 'POST',
        body: JSON.stringify({
          city: city.trim(),
          pincode: pincode.trim(),
          areaName: areaName.trim(),
          baseDeliveryFee: Number(baseDeliveryFee) || 29,
          surgeFee: Number(surgeFee) || 0,
          etaMins: Number(etaMins) || 35,
          isActive: true,
        }),
      });
      setCity('');
      setPincode('');
      setAreaName('');
      setSurgeFee('0');
      toast('Delivery zone added', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to add zone', 'error');
    }
  };

  const handleToggle = async (z: ZoneRow) => {
    try {
      await apiFetch(`/api/admin/zones/${z.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !z.isActive }),
      });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to toggle zone', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/admin/zones/${id}`, { method: 'DELETE' });
      toast('Zone deleted', 'info');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to delete zone', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <MapPin className="w-5 h-5 text-[#D9480F]" />
        <h2 className="font-display text-lg font-semibold">Delivery Zones &amp; Serviceable PIN Codes</h2>
      </div>

      <form
        onSubmit={handleCreate}
        className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-6 gap-3"
      >
        <input
          type="text"
          required
          placeholder="City"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          required
          maxLength={6}
          placeholder="6-digit PIN"
          value={pincode}
          onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
          className="px-3 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          required
          placeholder="Area / Locality"
          value={areaName}
          onChange={(e) => setAreaName(e.target.value)}
          className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="number"
          min={0}
          placeholder="Base Fee ₹"
          value={baseDeliveryFee}
          onChange={(e) => setBaseDeliveryFee(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" /> Add Zone
        </button>
        <input
          type="number"
          min={0}
          placeholder="Surge Fee ₹"
          value={surgeFee}
          onChange={(e) => setSurgeFee(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="number"
          min={10}
          placeholder="ETA mins"
          value={etaMins}
          onChange={(e) => setEtaMins(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
      </form>

      <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
        {zones.length === 0 ? (
          <p className="p-6 text-sm text-zinc-500 text-center">No delivery zones configured yet.</p>
        ) : (
          zones.map((z) => (
            <div key={z.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-semibold text-sm">
                  {z.areaName} <span className="font-mono text-[#D9480F]">({z.pincode})</span>
                </p>
                <p className="text-zinc-500">
                  {z.city} · Base ₹{z.baseDeliveryFee} · Surge ₹{z.surgeFee} · ETA {z.etaMins} min
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggle(z)}
                  className={`px-3 py-1 rounded-lg font-medium ${
                    z.isActive
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {z.isActive ? 'Active' : 'Paused'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(z.id)}
                  className="p-1.5 text-zinc-400 hover:text-red-600"
                  aria-label="Delete zone"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function ContentCmsPanel({
  toast,
}: {
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [items, setItems] = useState<ContentRow[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>('terms');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ content: ContentRow[] }>('/api/content');
      setItems(res.content);
      const current = res.content.find((c) => c.key === selectedKey) || res.content[0];
      if (current) {
        setSelectedKey(current.key);
        setTitle(current.title);
        setBody(current.body);
      }
    } catch {
      // ignore
    }
  }, [selectedKey]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectItem = (item: ContentRow) => {
    setSelectedKey(item.key);
    setTitle(item.title);
    setBody(item.body);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ item: ContentRow }>(`/api/admin/content/${selectedKey}`, {
        method: 'PUT',
        body: JSON.stringify({ title, body }),
      });
      setItems((prev) => prev.map((i) => (i.key === selectedKey ? res.item : i)));
      toast('Policy / content saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save content', 'error');
    } finally {
      setSaving(false);
    }
  };

  const currentItem = items.find((i) => i.key === selectedKey);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <FileText className="w-5 h-5 text-[#D9480F]" />
        <h2 className="font-display text-lg font-semibold">Content &amp; Legal Policies (CMS)</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        <div className="md:col-span-4 space-y-1.5">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => selectItem(item)}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg text-xs font-medium border transition-colors ${
                selectedKey === item.key
                  ? 'border-[#D9480F] bg-[#D9480F]/5 text-[#D9480F]'
                  : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
              }`}
            >
              <p>{item.title}</p>
              <p className="text-[10px] text-zinc-400 font-mono mt-0.5">{item.key}</p>
            </button>
          ))}
        </div>

        <form
          onSubmit={handleSave}
          className="md:col-span-8 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
        >
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Document title"
            className="w-full px-3 py-2 text-sm font-semibold rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
          <textarea
            rows={10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Enter policy text, FAQ, or contact information..."
            className="w-full px-3 py-2 text-xs leading-relaxed rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500">
              {currentItem ? `Last updated ${formatDateIST(currentItem.updatedAt)} by ${currentItem.updatedBy}` : ''}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Content'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
