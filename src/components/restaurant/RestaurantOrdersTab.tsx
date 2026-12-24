import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  Download,
  LifeBuoy,
  Phone,
  Printer,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../../lib/api';
import type { Order } from '../../lib/types';
import { downloadSafeCsv } from '../AdminFinancePanels';
import type { KdsOrderMeta } from './types';

const REJECT_REASONS = [
  'Item out of stock',
  'Kitchen overloaded / high demand',
  'Closing shortly',
  'Unable to fulfill special instructions',
  'Other reason',
];

type OrderFilter =
  | 'NEW'
  | 'ACTIVE'
  | 'PREPARING'
  | 'READY'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'SCHEDULED'
  | 'ALL';

export function RestaurantOrdersTab({
  orders,
  metaMap,
  nowMs,
  newOrderCount,
  onDismissNewOrders,
  onOrderUpdated,
  onMetaUpdated,
  toast,
}: {
  orders: Order[];
  metaMap: Record<string, KdsOrderMeta>;
  nowMs: number;
  newOrderCount: number;
  onDismissNewOrders: () => void;
  onOrderUpdated: (order: Order) => void;
  onMetaUpdated: (orderId: string, meta: KdsOrderMeta) => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [filter, setFilter] = useState<OrderFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [prepOverrides, setPrepOverrides] = useState<Record<string, string>>({});
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [supportOrder, setSupportOrder] = useState<Order | null>(null);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDesc, setSupportDesc] = useState('');
  const [issueNote, setIssueNote] = useState('');

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (filter === 'NEW' && o.status !== 'PLACED') return false;
      if (filter === 'ACTIVE' && !['ACCEPTED', 'PREPARING', 'READY', 'PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(o.status)) return false;
      if (filter === 'PREPARING' && o.status !== 'PREPARING') return false;
      if (filter === 'READY' && o.status !== 'READY') return false;
      if (filter === 'COMPLETED' && o.status !== 'DELIVERED') return false;
      if (filter === 'CANCELLED' && o.status !== 'CANCELLED') return false;
      if (filter === 'REJECTED' && o.status !== 'REJECTED') return false;
      if (filter === 'SCHEDULED' && !o.scheduledFor) return false;
      if (searchQuery.trim() && !o.orderNumber.toLowerCase().includes(searchQuery.trim().toLowerCase()) && !o.addressSnapshot.recipientName.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
        return false;
      }
      if (dateFilter && !o.createdAt.startsWith(dateFilter)) return false;
      return true;
    });
  }, [orders, filter, searchQuery, dateFilter]);

  const placedCount = orders.filter((o) => o.status === 'PLACED').length;

  const handleStatus = async (orderId: string, status: 'ACCEPTED' | 'PREPARING' | 'READY' | 'REJECTED') => {
    try {
      const note = status === 'REJECTED' ? (rejectReasons[orderId] || '').trim() || undefined : undefined;
      const res = await apiFetch<{ order: Order }>(`/api/restaurant/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, ...(note ? { note } : {}) }),
      });
      onOrderUpdated(res.order);
      const override = Number(prepOverrides[orderId]);
      if (status === 'ACCEPTED' && Number.isFinite(override) && override >= 5) {
        const m = await apiFetch<{ meta: KdsOrderMeta }>(`/api/restaurant/orders/${orderId}/kds`, {
          method: 'PATCH',
          body: JSON.stringify({ estimatedPrepMins: Math.round(override) }),
        });
        onMetaUpdated(orderId, m.meta);
      }
      toast(
        status === 'READY'
          ? 'Order marked Ready — online delivery partners alerted!'
          : `Order updated to ${status}`,
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update order status', 'error');
    }
  };

  const patchKds = async (orderId: string, body: Record<string, unknown>, msg: string) => {
    try {
      const res = await apiFetch<{ meta: KdsOrderMeta }>(`/api/restaurant/orders/${orderId}/kds`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      onMetaUpdated(orderId, res.meta);
      toast(msg, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update order coordination', 'error');
    }
  };

  const submitSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportOrder) return;
    try {
      await apiFetch(`/api/restaurant/orders/${supportOrder.id}/support`, {
        method: 'POST',
        body: JSON.stringify({ subject: supportSubject.trim(), description: supportDesc.trim() }),
      });
      toast('Support ticket created for Admin Ops', 'success');
      setSupportOrder(null);
      setSupportSubject('');
      setSupportDesc('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to create ticket', 'error');
    }
  };

  const exportHistoryCsv = () => {
    downloadSafeCsv(
      `khao-ji-orders-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Order #', 'Date', 'Customer', 'Status', 'Payment', 'Method', 'Subtotal (INR)', 'Total (INR)', 'Items'],
      filtered.map((o) => [
        o.orderNumber,
        o.createdAt.slice(0, 10),
        o.addressSnapshot.recipientName,
        o.status,
        o.paymentStatus,
        o.paymentMethod,
        o.pricing.subtotal,
        o.pricing.grandTotal,
        o.items.map((i) => `${i.quantity}x ${i.name}`).join('; '),
      ])
    );
    toast('Order history exported to CSV', 'success');
  };

  return (
    <div className="space-y-4">
      {placedCount > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-100">
          <span className="inline-flex items-center gap-2 font-semibold">
            <Bell className="w-4 h-4 text-amber-700 dark:text-amber-400" />
            {placedCount} new order{placedCount > 1 ? 's' : ''} waiting for your acceptance!
          </span>
          <button type="button" onClick={() => setFilter('NEW')} className="underline font-semibold">
            View new orders
          </button>
        </div>
      )}

      {newOrderCount > 0 && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 flex items-center justify-between text-xs text-emerald-950 dark:text-emerald-100">
          <span className="font-semibold">{newOrderCount} new order{newOrderCount > 1 ? 's' : ''} arrived live!</span>
          <button type="button" onClick={onDismissNewOrders} className="underline">Dismiss</button>
        </div>
      )}

      {/* Filters & search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
          {([
            ['ALL', `All (${orders.length})`],
            ['NEW', `New (${placedCount})`],
            ['ACTIVE', 'Active'],
            ['PREPARING', 'Preparing'],
            ['READY', 'Ready'],
            ['COMPLETED', 'Completed'],
            ['CANCELLED', 'Cancelled'],
            ['REJECTED', 'Rejected'],
            ['SCHEDULED', 'Scheduled'],
          ] as [OrderFilter, string][]).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-3 py-1.5 rounded-lg border transition-colors ${
                filter === k
                  ? 'border-[#D9480F] bg-[#D9480F] text-white'
                  : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
            <input
              type="text"
              placeholder="Search order ID / customer"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 w-48"
            />
          </div>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
          <button
            type="button"
            onClick={exportHistoryCsv}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 font-medium"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      <p className="text-[11px] text-zinc-500">
        Delivery assignment is handled centrally by the Khao Ji delivery fleet once you mark an order Ready.
      </p>

      {/* Order list */}
      {filtered.length === 0 ? (
        <div className="p-8 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500 text-center">
          No orders match the selected filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => {
            const meta = metaMap[order.id];
            const waitedMs = nowMs - new Date(order.createdAt).getTime();
            const isOverdueAccept = order.status === 'PLACED' && waitedMs > 180_000;
            const waitedMins = Math.max(1, Math.floor(waitedMs / 60_000));
            return (
              <div
                key={order.id}
                className={`p-5 rounded-xl bg-white dark:bg-zinc-900 border space-y-3 ${
                  isOverdueAccept ? 'border-red-400 dark:border-red-700 ring-1 ring-red-200 dark:ring-red-900/60' : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5 text-xs flex-1">
                    {isOverdueAccept && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 px-2 py-0.5 rounded">
                        <AlertTriangle className="w-3 h-3" /> Acceptance overdue ({waitedMins}m waiting)
                      </span>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold">{order.orderNumber}</span>
                      <span className="font-mono text-sm font-semibold text-[#D9480F]">
                        {formatINR(order.pricing.grandTotal)}
                      </span>
                      <span className="px-2 py-0.5 rounded font-semibold bg-zinc-100 dark:bg-zinc-800">
                        {order.status.replace(/_/g, ' ')}
                      </span>
                      <span className={`px-2 py-0.5 rounded font-semibold ${order.paymentStatus === 'PAID' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'}`}>
                        {order.paymentMethod} · {order.paymentStatus.replace(/_/g, ' ')}
                      </span>
                      {order.scheduledFor && (
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 font-semibold">
                          Scheduled: {order.scheduledFor}
                        </span>
                      )}
                      {meta?.sentToKitchenAt && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 font-semibold">
                          <ChefHat className="w-3 h-3" /> Sent to KDS
                        </span>
                      )}
                    </div>

                    <p className="text-zinc-700 dark:text-zinc-300">
                      <strong>Customer:</strong> {order.addressSnapshot.recipientName}
                      {order.addressSnapshot.phone ? (
                        <a href={`tel:${order.addressSnapshot.phone}`} className="ml-2 inline-flex items-center gap-1 text-[#D9480F] hover:underline">
                          <Phone className="w-3 h-3" /> {order.addressSnapshot.phone}
                        </a>
                      ) : null}{' '}
                      · <span className="text-zinc-500">{formatDateIST(order.createdAt)}</span>
                    </p>
                    <p className="text-zinc-500">
                      {order.fulfillmentType} · {order.addressSnapshot.fullAddress}
                      {order.addressSnapshot.deliveryInstructions ? ` · Note: "${order.addressSnapshot.deliveryInstructions}"` : ''}
                    </p>

                    <div className="pt-1 space-y-1">
                      {order.items.map((item, idx) => (
                        <div key={idx} className="text-zinc-700 dark:text-zinc-300">
                          <span className="font-semibold">{item.quantity}× {item.name}</span>
                          {item.customizations?.length > 0 && (
                            <span className="text-zinc-500">
                              {' '}({item.customizations.map((c) => c.label).join(', ')})
                            </span>
                          )}
                          {item.specialInstructions && (
                            <span className="italic text-amber-700 dark:text-amber-400">
                              {' '}— &ldquo;{item.specialInstructions}&rdquo;
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-col gap-2 shrink-0 items-start lg:items-end">
                    <div className="flex flex-wrap gap-1.5 justify-end">
                      {order.status === 'PLACED' && (
                        <>
                          <input
                            type="number"
                            min={5}
                            max={180}
                            placeholder="Prep min"
                            value={prepOverrides[order.id] || ''}
                            onChange={(e) => setPrepOverrides((prev) => ({ ...prev, [order.id]: e.target.value }))}
                            className="w-20 px-2 py-1.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                          <button
                            type="button"
                            onClick={() => handleStatus(order.id, 'ACCEPTED')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                          </button>
                        </>
                      )}
                      {order.status === 'ACCEPTED' && (
                        <button
                          type="button"
                          onClick={() => handleStatus(order.id, 'PREPARING')}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                        >
                          Start Preparing
                        </button>
                      )}
                      {order.status === 'PREPARING' && (
                        <button
                          type="button"
                          onClick={() => handleStatus(order.id, 'READY')}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                        >
                          Mark Ready for Pickup
                        </button>
                      )}
                      {order.status === 'READY' && order.fulfillmentType === 'DELIVERY' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          <Clock className="w-3.5 h-3.5" /> Waiting for rider
                        </span>
                      )}
                      {order.status === 'PARTNER_ASSIGNED' && !meta?.handedOverAt && (
                        <button
                          type="button"
                          onClick={() => patchKds(order.id, { confirmHandover: true }, 'Food handover confirmed!')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg"
                        >
                          <Bike className="w-3.5 h-3.5" /> Confirm Handover
                        </button>
                      )}
                      {meta?.handedOverAt && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                          Handed over ✓
                        </span>
                      )}
                    </div>

                    {order.status === 'PLACED' && (
                      <div className="flex flex-wrap gap-1.5 justify-end">
                        <select
                          value={rejectReasons[order.id] || ''}
                          onChange={(e) => setRejectReasons((prev) => ({ ...prev, [order.id]: e.target.value }))}
                          className="px-2 py-1 text-[11px] rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        >
                          <option value="">Reject reason...</option>
                          {REJECT_REASONS.map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleStatus(order.id, 'REJECTED')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 border border-red-200 dark:border-red-900 rounded-lg"
                        >
                          <XCircle className="w-3 h-3" /> Reject
                        </button>
                      </div>
                    )}

                    {/* Utility Actions */}
                    <div className="flex flex-wrap gap-1.5 justify-end text-[11px]">
                      {['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status) && !meta?.sentToKitchenAt && (
                        <button
                          type="button"
                          onClick={() => patchKds(order.id, { sentToKitchen: true }, 'Sent to Kitchen Display System')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                        >
                          <Send className="w-3 h-3" /> Send to KDS
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPrintOrder(order)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        <Printer className="w-3 h-3" /> Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSupportOrder(order);
                          setSupportSubject(`Order ${order.orderNumber} assistance`);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        <LifeBuoy className="w-3 h-3" /> Support
                      </button>
                    </div>
                  </div>
                </div>

                {/* Delivery Partner Coordination Bar */}
                {['READY', 'PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(order.status) && order.fulfillmentType === 'DELIVERY' && (
                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="inline-flex items-center gap-2">
                      <Bike className="w-4 h-4 text-[#D9480F]" />
                      <span>
                        {order.status === 'READY'
                          ? 'Rider pickup pending — fleet notified.'
                          : order.status === 'PARTNER_ASSIGNED'
                          ? 'Rider assigned and en route to kitchen.'
                          : order.status === 'PICKED_UP'
                          ? 'Picked up by delivery partner.'
                          : 'Out for delivery to customer.'}
                      </span>
                      {order.deliveryOtp && (
                        <span className="font-mono px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 font-semibold">
                          Handover OTP: {order.deliveryOtp}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => patchKds(order.id, { reportDeliveryDelay: true, deliveryIssueNote: issueNote || 'Rider delayed at pickup.' }, 'Rider delay escalated to Admin Support')}
                        className="px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 rounded-md"
                      >
                        Report Rider Delay
                      </button>
                      <button
                        type="button"
                        onClick={() => patchKds(order.id, { reportMissingRider: true, deliveryIssueNote: issueNote || 'No rider arrived after Ready.' }, 'Missing rider escalated to Admin Support')}
                        className="px-2.5 py-1 text-[11px] font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-md"
                      >
                        Missing Rider
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Printable Receipt Modal (uses window.print, never window.open) */}
      {printOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-md w-full p-6 space-y-4 border border-zinc-200 dark:border-zinc-700">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold">{printOrder.restaurantSnapshot.name}</h3>
                <p className="text-xs text-zinc-500">Order Receipt · {printOrder.orderNumber}</p>
              </div>
              <button type="button" onClick={() => setPrintOrder(null)} className="text-zinc-400 hover:text-zinc-900 text-lg leading-none">×</button>
            </div>
            <div className="text-xs space-y-1 border-y border-dashed border-zinc-300 dark:border-zinc-700 py-3">
              <p><strong>Customer:</strong> {printOrder.addressSnapshot.recipientName}</p>
              <p><strong>Address:</strong> {printOrder.addressSnapshot.fullAddress}</p>
              <p><strong>Payment:</strong> {printOrder.paymentMethod} ({printOrder.paymentStatus})</p>
              <p><strong>Placed:</strong> {formatDateIST(printOrder.createdAt)}</p>
            </div>
            <div className="space-y-1.5 text-xs">
              {printOrder.items.map((item, i) => (
                <div key={i} className="flex justify-between">
                  <span>{item.quantity}× {item.name}</span>
                  <span className="font-mono">{formatINR(item.lineTotal)}</span>
                </div>
              ))}
              <div className="border-t border-zinc-200 dark:border-zinc-700 pt-2 flex justify-between font-bold text-sm">
                <span>Grand Total</span>
                <span className="font-mono">{formatINR(printOrder.pricing.grandTotal)}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 print:hidden">
              <button type="button" onClick={() => setPrintOrder(null)} className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700">Close</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 px-4 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg">
                <Printer className="w-3.5 h-3.5" /> Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Order Support Modal */}
      {supportOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={submitSupport} className="bg-white dark:bg-zinc-900 rounded-2xl max-w-md w-full p-6 space-y-4 border border-zinc-200 dark:border-zinc-700">
            <h3 className="font-display text-lg font-bold">Request Order Support</h3>
            <p className="text-xs text-zinc-500">Order {supportOrder.orderNumber}</p>
            <input
              type="text"
              required
              value={supportSubject}
              onChange={(e) => setSupportSubject(e.target.value)}
              placeholder="Subject"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <textarea
              required
              rows={3}
              value={supportDesc}
              onChange={(e) => {
                setSupportDesc(e.target.value);
                setIssueNote(e.target.value);
              }}
              placeholder="Describe the issue for Admin Operations..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSupportOrder(null)} className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg">Submit Ticket</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
