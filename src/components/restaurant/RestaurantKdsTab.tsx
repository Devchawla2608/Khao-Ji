import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Clock,
  Flag,
  Plus,
  Printer,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { Order } from '../../lib/types';
import type { KdsOrderMeta } from './types';

function getMealSlot(iso: string): 'BREAKFAST' | 'LUNCH' | 'DINNER' {
  const hr = new Date(iso).getHours();
  if (hr < 12) return 'BREAKFAST';
  if (hr < 17) return 'LUNCH';
  return 'DINNER';
}

export function RestaurantKdsTab({
  restaurantId,
  orders,
  metaMap,
  staff,
  itemStations,
  nowMs,
  onMetaUpdated,
  onOrderUpdated,
  onStaffUpdated,
  toast,
}: {
  restaurantId: string;
  orders: Order[];
  metaMap: Record<string, KdsOrderMeta>;
  staff: string[];
  itemStations: Record<string, string>;
  nowMs: number;
  onMetaUpdated: (orderId: string, meta: KdsOrderMeta) => void;
  onOrderUpdated: (order: Order) => void;
  onStaffUpdated: (next: string[]) => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [slotFilter, setSlotFilter] = useState<'ALL' | 'BREAKFAST' | 'LUNCH' | 'DINNER'>('ALL');
  const [stationFilter, setStationFilter] = useState<string>('ALL');
  const [kotOrder, setKotOrder] = useState<Order | null>(null);
  const [newStaffName, setNewStaffName] = useState('');

  const queue = useMemo(() => {
    const active = orders.filter((o) => ['PLACED', 'ACCEPTED', 'PREPARING'].includes(o.status));
    return active
      .filter((o) => (slotFilter === 'ALL' ? true : getMealSlot(o.createdAt) === slotFilter))
      .filter((o) =>
        stationFilter === 'ALL'
          ? true
          : o.items.some((i) => (itemStations[i.foodItemId] || 'CURRY') === stationFilter)
      )
      .sort((a, b) => {
        const pa = metaMap[a.id]?.priority ? 1 : 0;
        const pb = metaMap[b.id]?.priority ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
  }, [orders, metaMap, slotFilter, stationFilter, itemStations]);

  const delayedCount = queue.filter((o) => {
    const target = metaMap[o.id]?.estimatedPrepMins || 25;
    const elapsed = (nowMs - new Date(o.createdAt).getTime()) / 60_000;
    return elapsed > target;
  }).length;

  const avgQueueElapsed = useMemo(() => {
    if (queue.length === 0) return 0;
    const total = queue.reduce((s, o) => s + Math.max(0, (nowMs - new Date(o.createdAt).getTime()) / 60_000), 0);
    return Math.round(total / queue.length);
  }, [queue, nowMs]);

  const patchMeta = async (orderId: string, body: Record<string, unknown>, msg?: string) => {
    try {
      const res = await apiFetch<{ meta: KdsOrderMeta }>(`/api/restaurant/orders/${orderId}/kds`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      onMetaUpdated(orderId, res.meta);
      if (msg) toast(msg, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update kitchen ticket', 'error');
    }
  };

  const advanceOrder = async (order: Order, status: 'ACCEPTED' | 'PREPARING' | 'READY') => {
    try {
      const res = await apiFetch<{ order: Order }>(`/api/restaurant/orders/${order.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      onOrderUpdated(res.order);
      toast(
        status === 'READY'
          ? `Prep complete! ${order.orderNumber} ready & riders notified.`
          : `${order.orderNumber} → ${status}`,
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to advance order', 'error');
    }
  };

  const addStaff = async () => {
    if (!newStaffName.trim()) return;
    const next = Array.from(new Set([...staff, newStaffName.trim()]));
    try {
      const res = await apiFetch<{ staff: string[] }>(`/api/restaurant/${restaurantId}/kitchen-staff`, {
        method: 'PUT',
        body: JSON.stringify({ staff: next }),
      });
      onStaffUpdated(res.staff);
      setNewStaffName('');
      toast('Kitchen staff updated', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update staff', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* KDS Summary Header */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
          <p className="text-xs text-zinc-500">Live Queue</p>
          <p className="font-mono text-2xl font-bold mt-1">{queue.length}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
          <p className="text-xs text-zinc-500">Delayed Tickets</p>
          <p className={`font-mono text-2xl font-bold mt-1 ${delayedCount > 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {delayedCount}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
          <p className="text-xs text-zinc-500">Avg Wait Timer</p>
          <p className="font-mono text-2xl font-bold mt-1">{avgQueueElapsed}m</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
          <p className="text-xs text-zinc-500">Kitchen Staff</p>
          <p className="font-mono text-2xl font-bold mt-1">{staff.length}</p>
        </div>
      </div>

      {/* Filters & Staff bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 text-xs">
          <div className="flex gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg font-medium">
            {(['ALL', 'BREAKFAST', 'LUNCH', 'DINNER'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSlotFilter(s)}
                className={`px-2.5 py-1 rounded-md text-[11px] ${
                  slotFilter === s ? 'bg-white dark:bg-zinc-900 text-[#D9480F] shadow-sm' : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {s === 'ALL' ? 'All Slots' : s}
              </button>
            ))}
          </div>
          <select
            value={stationFilter}
            onChange={(e) => setStationFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
          >
            <option value="ALL">All Stations</option>
            {['TANDOOR', 'CURRY', 'BIRYANI', 'CHINESE', 'BEVERAGE', 'DESSERT', 'PACKING'].map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <Users className="w-3.5 h-3.5 text-zinc-400" />
          <input
            type="text"
            placeholder="Add chef / station"
            value={newStaffName}
            onChange={(e) => setNewStaffName(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 w-40"
          />
          <button
            type="button"
            onClick={addStaff}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-white bg-[#D9480F] rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </div>
      </div>

      {/* Live Ticket Grid */}
      {queue.length === 0 ? (
        <div className="p-10 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-center space-y-1">
          <ChefHat className="w-8 h-8 mx-auto text-zinc-300 dark:text-zinc-700" />
          <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">All caught up! No active kitchen tickets.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {queue.map((order) => {
            const meta = metaMap[order.id] || { orderId: order.id, priority: false, assignedStaff: '', itemPreparedMap: {} };
            const targetMins = meta.estimatedPrepMins || 25;
            const elapsedMins = Math.max(0, Math.floor((nowMs - new Date(order.createdAt).getTime()) / 60_000));
            const delayed = elapsedMins >= targetMins;
            const allChecked = order.items.every((_, idx) => Boolean(meta.itemPreparedMap?.[String(idx)]));

            return (
              <div
                key={order.id}
                className={`p-4 rounded-xl bg-white dark:bg-zinc-900 border flex flex-col justify-between gap-4 ${
                  delayed
                    ? 'border-red-400 dark:border-red-700 ring-1 ring-red-200 dark:ring-red-900/50'
                    : meta.priority
                    ? 'border-amber-400 dark:border-amber-600 ring-1 ring-amber-200 dark:ring-amber-900/50'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-sm font-bold">{order.orderNumber}</p>
                      <p className="text-[11px] text-zinc-500">
                        {getMealSlot(order.createdAt)} · {order.status} · {order.fulfillmentType}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[11px] font-bold ${
                          delayed
                            ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        <Clock className="w-3 h-3" /> {elapsedMins}/{targetMins}m
                      </span>
                      <button
                        type="button"
                        title="Toggle Priority"
                        onClick={() => patchMeta(order.id, { priority: !meta.priority }, meta.priority ? 'Priority removed' : 'Marked as Priority!')}
                        className={`p-1 rounded border ${
                          meta.priority
                            ? 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-400'
                        }`}
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {delayed && (
                    <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-300">
                      <AlertTriangle className="w-3.5 h-3.5" /> Preparation delayed — prioritize!
                    </p>
                  )}

                  {/* Item-wise checklist */}
                  <div className="space-y-1.5 text-xs border-y border-zinc-100 dark:border-zinc-800 py-2.5">
                    {order.items.map((item, idx) => {
                      const checked = Boolean(meta.itemPreparedMap?.[String(idx)]);
                      const st = itemStations[item.foodItemId] || 'CURRY';
                      return (
                        <label key={idx} className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              patchMeta(order.id, {
                                itemPreparedMap: { [String(idx)]: e.target.checked },
                              })
                            }
                            className="mt-0.5 accent-emerald-600"
                          />
                          <div className={`flex-1 ${checked ? 'line-through text-zinc-400' : ''}`}>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium">{item.quantity}× {item.name}</span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500">
                                {st}
                              </span>
                            </div>
                            {item.specialInstructions && (
                              <p className="text-[11px] italic text-amber-700 dark:text-amber-400">
                                Note: {item.specialInstructions}
                              </p>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  {/* Staff Assignment */}
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-zinc-500">Assign:</span>
                    <select
                      value={meta.assignedStaff || ''}
                      onChange={(e) => patchMeta(order.id, { assignedStaff: e.target.value })}
                      className="flex-1 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    >
                      <option value="">Unassigned</option>
                      {staff.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setKotOrder(order)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-zinc-200 dark:border-zinc-700"
                  >
                    <Printer className="w-3.5 h-3.5" /> KOT
                  </button>
                  {order.status === 'PLACED' && (
                    <button
                      type="button"
                      onClick={() => advanceOrder(order, 'ACCEPTED')}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                    >
                      Accept
                    </button>
                  )}
                  {order.status === 'ACCEPTED' && (
                    <button
                      type="button"
                      onClick={() => advanceOrder(order, 'PREPARING')}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                    >
                      Start Prep
                    </button>
                  )}
                  {order.status === 'PREPARING' && (
                    <button
                      type="button"
                      onClick={() => advanceOrder(order, 'READY')}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white rounded-lg ${
                        allChecked ? 'bg-emerald-700' : 'bg-emerald-600'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Ready
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Printable KOT Modal */}
      {kotOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-sm w-full p-6 space-y-4 border border-zinc-200 dark:border-zinc-700 font-mono">
            <div className="text-center border-b border-dashed border-zinc-300 dark:border-zinc-700 pb-3">
              <p className="font-bold text-base">KITCHEN ORDER TICKET</p>
              <p className="text-xs text-zinc-500">{kotOrder.orderNumber} · {kotOrder.fulfillmentType}</p>
            </div>
            <div className="space-y-2 text-xs">
              {kotOrder.items.map((item, i) => (
                <div key={i}>
                  <p className="font-bold">{item.quantity}× {item.name}</p>
                  {item.customizations?.length > 0 && (
                    <p className="text-zinc-500 pl-3">- {item.customizations.map((c) => c.label).join(', ')}</p>
                  )}
                  {item.specialInstructions && (
                    <p className="text-amber-700 pl-3">* {item.specialInstructions}</p>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 print:hidden pt-2 border-t border-zinc-200 dark:border-zinc-700 font-sans">
              <button type="button" onClick={() => setKotOrder(null)} className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700">Close</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 px-4 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg">
                <Printer className="w-3.5 h-3.5" /> Print KOT
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
