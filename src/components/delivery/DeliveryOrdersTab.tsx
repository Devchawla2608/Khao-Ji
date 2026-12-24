import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  MapPin,
  Navigation,
  Package,
  Phone,
  QrCode,
  Search,
  Store,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../../lib/api';
import {
  buildGoogleMapsDirUrl,
  type DeliveryOrder,
  type DeliveryOverviewPayload,
} from './types';

const REJECT_REASONS = [
  'Too far from my current location',
  'Low payout for distance',
  'Vehicle or fuel issue',
  'Ending my shift soon',
  'Already busy / personal break',
  'Heavy traffic in pickup zone',
];

const FAILED_REASONS = [
  { value: 'CUSTOMER_NOT_REACHABLE', label: 'Customer not reachable' },
  { value: 'CUSTOMER_UNAVAILABLE', label: 'Customer not available at address' },
  { value: 'WRONG_ADDRESS', label: 'Wrong or incomplete address' },
  { value: 'CUSTOMER_REFUSED', label: 'Customer refused order' },
  { value: 'CUSTOMER_REQUESTED_CANCEL', label: 'Customer asked for cancellation' },
  { value: 'LOCATION_INACCESSIBLE', label: 'Delivery location inaccessible' },
  { value: 'OTP_MISMATCH', label: 'Customer OTP mismatch' },
];

export function DeliveryOrdersTab({
  data,
  isAdmin,
  onReload,
  toast,
}: {
  data: DeliveryOverviewPayload;
  isAdmin: boolean;
  onReload: () => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [subTab, setSubTab] = useState<'requests' | 'active' | 'history'>('requests');
  const [rejectOrderId, setRejectOrderId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState(REJECT_REASONS[0]);
  const [countdowns, setCountdowns] = useState<Record<string, number>>({});
  const [deliveryOtps, setDeliveryOtps] = useState<Record<string, string>>({});
  const [packageCounts, setPackageCounts] = useState<Record<string, number>>({});
  const [pickupChecks, setPickupChecks] = useState<Record<string, { orderMatch: boolean; otpOk: boolean; qrOk: boolean }>>({});
  const [deliveryChecks, setDeliveryChecks] = useState<Record<string, { qrOk: boolean; customerConfirmed: boolean; proofPhotoUrl: string }>>({});
  const [failedOrder, setFailedOrder] = useState<DeliveryOrder | null>(null);
  const [failedReason, setFailedReason] = useState('CUSTOMER_NOT_REACHABLE');
  const [failedNote, setFailedNote] = useState('');
  const [failedEvidence, setFailedEvidence] = useState('');

  // History state
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyItems, setHistoryItems] = useState<any[]>([]);
  const [rejectedHistory, setRejectedHistory] = useState<any[]>([]);
  const [failedHistory, setFailedHistory] = useState<any[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState<'ALL' | 'DELIVERED' | 'CANCELLED' | 'REJECTED' | 'FAILED'>('ALL');
  const [historyDate, setHistoryDate] = useState('');
  const [selectedHistory, setSelectedHistory] = useState<any | null>(null);

  // Initialize countdown timers for incoming requests
  useEffect(() => {
    setCountdowns((prev) => {
      const next = { ...prev };
      for (const o of data.available) {
        if (next[o.id] === undefined) next[o.id] = 120;
      }
      return next;
    });
  }, [data.available]);

  useEffect(() => {
    if (data.available.length === 0) return;
    const t = setInterval(() => {
      setCountdowns((prev) => {
        const next: Record<string, number> = {};
        for (const [id, sec] of Object.entries(prev)) {
          next[id] = Math.max(0, sec - 1);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [data.available.length]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await apiFetch<{ items: any[]; rejected: any[]; failed: any[] }>('/api/delivery/history');
      setHistoryItems(res.items || []);
      setRejectedHistory(res.rejected || []);
      setFailedHistory(res.failed || []);
    } catch {
      // silent
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'history') loadHistory();
  }, [subTab, loadHistory]);

  const acceptOrder = async (orderId: string) => {
    try {
      await apiFetch(`/api/delivery/orders/${orderId}/accept`, { method: 'POST' });
      toast('Delivery accepted! Head to the restaurant for pickup.', 'success');
      setSubTab('active');
      onReload();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to accept delivery.', 'error');
      onReload();
    }
  };

  const confirmReject = async () => {
    if (!rejectOrderId) return;
    try {
      await apiFetch(`/api/delivery/orders/${rejectOrderId}/reject-with-reason`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason }),
      });
      toast('Request declined — offered to other online partners.', 'info');
      setRejectOrderId(null);
      onReload();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to decline request.', 'error');
    }
  };

  const sendCheckpoint = async (
    orderId: string,
    stage: 'REACHED_RESTAURANT' | 'PICKUP_VERIFIED' | 'REACHED_CUSTOMER',
    extra?: Record<string, unknown>
  ) => {
    let coords: Record<string, number> = {};
    if (navigator.geolocation) {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 2500 })
        );
        coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      } catch {
        // optional GPS
      }
    }
    try {
      await apiFetch(`/api/delivery/orders/${orderId}/checkpoint`, {
        method: 'POST',
        body: JSON.stringify({ stage, ...extra, ...coords }),
      });
      toast(
        stage === 'REACHED_RESTAURANT'
          ? 'Arrival marked — restaurant has been notified!'
          : stage === 'PICKUP_VERIFIED'
          ? 'Pickup checklist verified!'
          : 'Arrival at customer marked — customer alerted to share OTP.',
        'success'
      );
      onReload();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update checkpoint.', 'error');
    }
  };

  const advanceOrder = async (orderId: string, status: 'PICKED_UP' | 'ON_THE_WAY' | 'DELIVERED') => {
    let deliveryOtp: string | undefined;
    if (status === 'DELIVERED' && !isAdmin) {
      deliveryOtp = (deliveryOtps[orderId] || '').trim();
      if (!/^\d{4}$/.test(deliveryOtp)) {
        toast("Enter the customer's 4-digit Delivery Handover OTP first.", 'error');
        return;
      }
    }
    try {
      await apiFetch(`/api/delivery/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, ...(deliveryOtp ? { deliveryOtp } : {}) }),
      });
      if (status === 'DELIVERED') {
        setDeliveryOtps((p) => {
          const next = { ...p };
          delete next[orderId];
          return next;
        });
      }
      toast(`Order marked ${status.replace(/_/g, ' ').toLowerCase()}`, 'success');
      onReload();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update delivery status.', 'error');
    }
  };

  const submitFailedDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!failedOrder) return;
    try {
      await apiFetch(`/api/delivery/orders/${failedOrder.id}/failed-delivery`, {
        method: 'POST',
        body: JSON.stringify({
          reason: failedReason,
          note: failedNote.trim(),
          evidenceUrl: failedEvidence.trim() || undefined,
        }),
      });
      toast('Failed delivery exception logged & escalated to Admin Support.', 'success');
      setFailedOrder(null);
      setFailedNote('');
      setFailedEvidence('');
      onReload();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to log exception.', 'error');
    }
  };

  const filteredHistory = (() => {
    const q = historySearch.trim().toLowerCase();
    let list: any[] = [];
    if (historyStatus === 'REJECTED') {
      list = rejectedHistory.map((r) => ({ ...r, status: 'REJECTED', createdAt: r.at }));
    } else if (historyStatus === 'FAILED') {
      list = failedHistory.map((f) => ({ ...f, status: 'FAILED', createdAt: f.at }));
    } else if (historyStatus === 'ALL') {
      list = [
        ...historyItems,
        ...rejectedHistory.map((r) => ({ ...r, status: 'REJECTED', createdAt: r.at })),
        ...failedHistory.map((f) => ({ ...f, status: 'FAILED', createdAt: f.at })),
      ];
    } else {
      list = historyItems.filter((h) => h.status === historyStatus);
    }
    return list
      .filter((item) => {
        if (q && !`${item.orderNumber} ${item.restaurantName || ''}`.toLowerCase().includes(q)) return false;
        if (historyDate && !(item.createdAt || '').startsWith(historyDate)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  })();

  const getMaskPhone = (phone?: string) => {
    if (!phone) return '';
    return phone.length > 4 ? `XXXXXX${phone.slice(-4)}` : phone;
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        {[
          { id: 'requests', label: `Requests (${data.available.length})` },
          { id: 'active', label: `Active (${data.active.length})` },
          { id: 'history', label: 'Delivery History' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
              subTab === t.id
                ? 'bg-[#D9480F] text-white'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* INCOMING REQUESTS */}
      {subTab === 'requests' && (
        <div className="space-y-4">
          {data.availabilityMode !== 'ONLINE' && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              You are currently <strong>{data.availabilityMode}</strong>. New requests are hidden until you switch to <strong>Go Online</strong> on the Home tab.
            </div>
          )}
          {data.available.length === 0 ? (
            <div className="p-8 text-center rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
              No ready delivery requests right now. Auto-refreshing every 5 seconds.
            </div>
          ) : (
            data.available.map((order) => {
              const sec = countdowns[order.id] ?? 120;
              const payout = order.estimatedPayout;
              return (
                <div
                  key={order.id}
                  className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold">{order.orderNumber}</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
                          Earn {formatINR(payout?.total || 35)}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-xs font-medium">
                          {order.paymentMethod === 'COD' ? 'Cash on Delivery' : 'Prepaid UPI'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-semibold ${
                            sec <= 25
                              ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          <Clock className="w-3 h-3" /> {sec}s left
                        </span>
                      </div>
                      {payout && (
                        <p className="text-[11px] text-zinc-500 font-mono">
                          Base ₹{payout.baseFee} + Distance ₹{payout.distanceFee} ({payout.distanceKm} km)
                          {payout.peakBonus > 0 ? ` + Peak ₹${payout.peakBonus}` : ''}
                          {payout.rainBonus > 0 ? ` + Rain ₹${payout.rainBonus}` : ''}
                          {payout.surgeBonus > 0 ? ` + Surge ₹${payout.surgeBonus}` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={sec === 0}
                        onClick={() => acceptOrder(order.id)}
                        className="px-5 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-50 rounded-lg"
                      >
                        Accept Delivery
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectOrderId(order.id)}
                        className="px-4 py-2 text-xs font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg"
                      >
                        Reject
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-zinc-100 dark:border-zinc-800">
                    <div className="space-y-1">
                      <p className="font-semibold inline-flex items-center gap-1">
                        <Store className="w-3.5 h-3.5 text-[#D9480F]" /> Pickup: {order.restaurantSnapshot.name}
                      </p>
                      <p className="text-zinc-500">{order.restaurantSnapshot.address}</p>
                      <a
                        href={buildGoogleMapsDirUrl(order.restaurantSnapshot.location?.coordinates, order.restaurantSnapshot.address)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#D9480F] font-medium hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" /> Preview pickup on Maps
                      </a>
                    </div>
                    <div className="space-y-1">
                      <p className="font-semibold inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" /> Customer Area
                      </p>
                      <p className="text-zinc-500">
                        {order.addressSnapshot.landmark ? `Near ${order.addressSnapshot.landmark}, ` : ''}
                        {order.addressSnapshot.fullAddress}
                      </p>
                      <p className="text-zinc-500">
                        Est. distance: <strong>{order.distanceKm || 2.4} km</strong> · ETA: <strong>~{Math.max(15, Math.round((order.distanceKm || 2.4) * 6 + 10))} min</strong>
                      </p>
                    </div>
                  </div>
                  {order.addressSnapshot.deliveryInstructions && (
                    <p className="text-xs italic text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50 rounded-lg px-3 py-2">
                      Instructions: {order.addressSnapshot.deliveryInstructions}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ACTIVE DELIVERIES & BATCH SEQUENCE */}
      {subTab === 'active' && (
        <div className="space-y-5">
          {data.active.length > 1 && data.batchSequence.length > 0 && (
            <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-2">
              <p className="text-xs font-bold text-blue-900 dark:text-blue-200">
                Batched Delivery Mode Active — Optimized Stop Sequence ({data.active.length} orders)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                {data.batchSequence.map((stop) => (
                  <div key={`${stop.type}-${stop.orderId}`} className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-blue-100 dark:border-blue-900">
                    <span className="font-mono font-bold text-[#D9480F]">Stop {stop.stopNumber} · {stop.type}</span>
                    <p className="font-semibold truncate mt-0.5">{stop.orderNumber}</p>
                    <p className="text-[11px] text-zinc-500 truncate">{stop.title}</p>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-blue-800 dark:text-blue-300">
                Each order is tracked independently — if one order hits an exception, continue completing the remaining stops normally.
              </p>
            </div>
          )}

          {data.active.length === 0 ? (
            <div className="p-8 text-center rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-500">
              No active deliveries assigned right now.
            </div>
          ) : (
            data.active.map((order) => {
              const cp = order.checkpoint;
              const pCheck = pickupChecks[order.id] || { orderMatch: false, otpOk: false, qrOk: false };
              const dCheck = deliveryChecks[order.id] || { qrOk: false, customerConfirmed: false, proofPhotoUrl: '' };
              const stageIndex =
                order.status === 'PARTNER_ASSIGNED'
                  ? cp?.reachedRestaurantAt
                    ? 2
                    : 1
                  : order.status === 'PICKED_UP'
                  ? 3
                  : order.status === 'ON_THE_WAY'
                  ? cp?.reachedCustomerAt
                    ? 5
                    : 4
                  : 6;

              return (
                <div
                  key={order.id}
                  className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4"
                >
                  {/* Header + 7-stage bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-bold">{order.orderNumber}</span>
                      <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold">
                        {order.status.replace(/_/g, ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                        Payout {formatINR(order.estimatedPayout?.total || 35)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFailedOrder(order)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 rounded-lg"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> Failed / Issue
                    </button>
                  </div>

                  <div className="grid grid-cols-6 gap-1 text-[10px] font-medium">
                    {['Accepted', 'At Kitchen', 'Picked Up', 'On The Way', 'At Customer', 'Delivered'].map((label, i) => (
                      <div
                        key={label}
                        className={`text-center py-1 rounded ${
                          i < stageIndex
                            ? 'bg-emerald-600 text-white'
                            : i === stageIndex
                            ? 'bg-[#D9480F] text-white'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
                        }`}
                      >
                        {label}
                      </div>
                    ))}
                  </div>

                  {/* Pickup & Drop Details */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-3.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/40 space-y-1.5">
                      <p className="font-semibold inline-flex items-center gap-1">
                        <Store className="w-3.5 h-3.5 text-[#D9480F]" /> Restaurant Pickup
                      </p>
                      <p className="font-medium">{order.restaurantSnapshot.name}</p>
                      <p className="text-zinc-500">{order.restaurantSnapshot.address}</p>
                      <div className="flex flex-wrap gap-3 pt-1">
                        <a
                          href={buildGoogleMapsDirUrl(order.restaurantSnapshot.location?.coordinates, order.restaurantSnapshot.address)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#D9480F] font-semibold hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" /> Navigate
                        </a>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/40 space-y-1.5">
                      <p className="font-semibold inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" /> Customer Drop-off
                      </p>
                      <p className="font-medium">{order.addressSnapshot.recipientName}</p>
                      <p className="text-zinc-500">{order.addressSnapshot.fullAddress}</p>
                      <div className="flex flex-wrap gap-3 pt-1">
                        <a
                          href={buildGoogleMapsDirUrl(order.addressSnapshot.location?.coordinates, order.addressSnapshot.fullAddress)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" /> Navigate
                        </a>
                        {order.addressSnapshot.phone && (
                          <a
                            href={`tel:${order.addressSnapshot.phone}`}
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                          >
                            <Phone className="w-3 h-3" /> Masked Call ({getMaskPhone(order.addressSnapshot.phone)})
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-zinc-600 dark:text-zinc-400 flex flex-wrap gap-x-4 gap-y-1">
                    <span className="inline-flex items-center gap-1">
                      <Package className="w-3.5 h-3.5" /> {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                    </span>
                    <span>
                      <strong>Payment:</strong>{' '}
                      {order.paymentMethod === 'COD'
                        ? `Collect Cash ${formatINR(order.pricing.grandTotal)}`
                        : 'Prepaid UPI — ₹0 cash'}
                    </span>
                  </div>

                  {/* Stage 1: Restaurant Pickup Verification */}
                  {order.status === 'PARTNER_ASSIGNED' && (
                    <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-700 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">Pickup Verification Checklist</p>
                        {!cp?.reachedRestaurantAt ? (
                          <button
                            type="button"
                            onClick={() => sendCheckpoint(order.id, 'REACHED_RESTAURANT')}
                            className="px-3.5 py-1.5 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold"
                          >
                            Mark Reached Restaurant
                          </button>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Restaurant Notified
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={pCheck.orderMatch}
                            onChange={(e) =>
                              setPickupChecks((prev) => ({
                                ...prev,
                                [order.id]: { ...pCheck, orderMatch: e.target.checked },
                              }))
                            }
                          />
                          Order ID {order.orderNumber} matches
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={pCheck.otpOk}
                            onChange={(e) =>
                              setPickupChecks((prev) => ({
                                ...prev,
                                [order.id]: { ...pCheck, otpOk: e.target.checked },
                              }))
                            }
                          />
                          Pickup OTP verified (if shown)
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={pCheck.qrOk}
                            onChange={(e) =>
                              setPickupChecks((prev) => ({
                                ...prev,
                                [order.id]: { ...pCheck, qrOk: e.target.checked },
                              }))
                            }
                          />
                          <QrCode className="w-3.5 h-3.5" /> QR seal scanned
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                        <label className="inline-flex items-center gap-2">
                          <span className="text-zinc-500">Packages confirmed:</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={packageCounts[order.id] ?? 1}
                            onChange={(e) =>
                              setPackageCounts((prev) => ({
                                ...prev,
                                [order.id]: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="w-16 px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono text-center"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={async () => {
                            await sendCheckpoint(order.id, 'PICKUP_VERIFIED', {
                              packagesConfirmed: packageCounts[order.id] ?? 1,
                              pickupOtpVerified: pCheck.otpOk,
                              pickupQrVerified: pCheck.qrOk,
                            });
                            await advanceOrder(order.id, 'PICKED_UP');
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D9480F] text-white font-semibold"
                        >
                          <Navigation className="w-3.5 h-3.5" /> Confirm Food Collection
                        </button>
                      </div>
                    </div>
                  )}

                  {order.status === 'PICKED_UP' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => advanceOrder(order.id, 'ON_THE_WAY')}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                      >
                        <Navigation className="w-3.5 h-3.5" /> Start Trip (Out for Delivery)
                      </button>
                    </div>
                  )}

                  {/* Stage 2: Customer Delivery Verification */}
                  {order.status === 'ON_THE_WAY' && (
                    <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                          Customer Handover Verification
                        </p>
                        {!cp?.reachedCustomerAt ? (
                          <button
                            type="button"
                            onClick={() => sendCheckpoint(order.id, 'REACHED_CUSTOMER')}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold"
                          >
                            Mark Reached Customer
                          </button>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Arrived &amp; Customer Notified
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={dCheck.qrOk}
                            onChange={(e) =>
                              setDeliveryChecks((prev) => ({
                                ...prev,
                                [order.id]: { ...dCheck, qrOk: e.target.checked },
                              }))
                            }
                          />
                          QR verified (optional)
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={dCheck.customerConfirmed}
                            onChange={(e) =>
                              setDeliveryChecks((prev) => ({
                                ...prev,
                                [order.id]: { ...dCheck, customerConfirmed: e.target.checked },
                              }))
                            }
                          />
                          Handed to customer
                        </label>
                        <input
                          type="url"
                          placeholder="Proof photo URL (optional)"
                          value={dCheck.proofPhotoUrl}
                          onChange={(e) =>
                            setDeliveryChecks((prev) => ({
                              ...prev,
                              [order.id]: { ...dCheck, proofPhotoUrl: e.target.value },
                            }))
                          }
                          className="px-2.5 py-1.5 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-900">
                        {!isAdmin && (
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            placeholder="4-digit OTP"
                            value={deliveryOtps[order.id] || ''}
                            onChange={(e) =>
                              setDeliveryOtps((prev) => ({
                                ...prev,
                                [order.id]: e.target.value.replace(/\D/g, ''),
                              }))
                            }
                            className="w-32 px-3 py-2 text-sm font-mono text-center tracking-widest rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            if (dCheck.qrOk || dCheck.customerConfirmed || dCheck.proofPhotoUrl) {
                              await sendCheckpoint(order.id, 'REACHED_CUSTOMER', {
                                deliveryQrVerified: dCheck.qrOk,
                                customerConfirmed: dCheck.customerConfirmed,
                                proofPhotoUrl: dCheck.proofPhotoUrl || undefined,
                              });
                            }
                            await advanceOrder(order.id, 'DELIVERED');
                          }}
                          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
                        >
                          <CheckCircle2 className="w-4 h-4" /> Verify &amp; Mark Delivered
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* DELIVERY HISTORY */}
      {subTab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
              <input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search order ID or restaurant…"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <input
              type="date"
              value={historyDate}
              onChange={(e) => setHistoryDate(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <select
              value={historyStatus}
              onChange={(e) => setHistoryStatus(e.target.value as any)}
              className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              <option value="ALL">All Statuses</option>
              <option value="DELIVERED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="REJECTED">Rejected</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>

          {historyLoading ? (
            <p className="text-xs text-zinc-500 py-8 text-center">Loading delivery history…</p>
          ) : filteredHistory.length === 0 ? (
            <div className="p-8 text-center rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 inline-flex flex-col items-center w-full gap-2">
              <History className="w-5 h-5 text-zinc-400" />
              No matching records found.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              {filteredHistory.map((h, i) => (
                <button
                  key={`${h.orderNumber}-${i}`}
                  type="button"
                  onClick={() => setSelectedHistory(h)}
                  className="w-full p-4 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/40 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold">{h.orderNumber}</span>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                          h.status === 'DELIVERED'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                        }`}
                      >
                        {h.status}
                      </span>
                    </div>
                    <p className="text-zinc-500">
                      {h.restaurantName} · {formatDateIST(h.createdAt)}
                      {h.reason ? ` · Reason: ${h.reason}` : ''}
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    {typeof h.earnings === 'number' && (
                      <p className="font-bold text-emerald-700 dark:text-emerald-400">{formatINR(h.earnings)}</p>
                    )}
                    {h.distanceKm && <p className="text-[11px] text-zinc-500">{h.distanceKm} km · {h.durationMins}m</p>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectOrderId && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 max-w-sm w-full p-5 space-y-4">
            <h3 className="font-display text-base font-bold">Select rejection reason</h3>
            <select
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              {REJECT_REASONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectOrderId(null)} className="px-3.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700">
                Cancel
              </button>
              <button type="button" onClick={confirmReject} className="px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg">
                Decline Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Failed Delivery Exception Modal */}
      {failedOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={submitFailedDelivery}
            className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 max-w-md w-full p-5 space-y-4 text-xs"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-base font-bold">Failed Delivery Exception</h3>
                <p className="text-zinc-500 mt-0.5">{failedOrder.orderNumber} — Never mark undelivered orders complete.</p>
              </div>
              <button type="button" onClick={() => setFailedOrder(null)} className="text-zinc-400 hover:text-zinc-700">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Exception Scenario</span>
              <select
                value={failedReason}
                onChange={(e) => setFailedReason(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                {FAILED_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Details for Support *</span>
              <textarea
                required
                minLength={5}
                rows={3}
                value={failedNote}
                onChange={(e) => setFailedNote(e.target.value)}
                placeholder="Describe call attempts, address issue, or customer response…"
                className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Evidence Photo URL (optional)</span>
              <input
                type="url"
                value={failedEvidence}
                onChange={(e) => setFailedEvidence(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFailedOrder(null)} className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 font-semibold text-white bg-red-600 rounded-lg">
                Submit Exception Ticket
              </button>
            </div>
          </form>
        </div>
      )}

      {/* History Detail Modal */}
      {selectedHistory && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex items-start justify-between">
              <h3 className="font-display text-base font-bold">{selectedHistory.orderNumber}</h3>
              <button type="button" onClick={() => setSelectedHistory(null)} className="text-zinc-400">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <p><strong>Status:</strong> {selectedHistory.status}</p>
            <p><strong>Restaurant:</strong> {selectedHistory.restaurantName}</p>
            {selectedHistory.pickupAddress && <p><strong>Pickup:</strong> {selectedHistory.pickupAddress}</p>}
            {selectedHistory.dropAddress && <p><strong>Drop:</strong> {selectedHistory.dropAddress}</p>}
            {selectedHistory.reason && <p><strong>Reason:</strong> {selectedHistory.reason}</p>}
            {selectedHistory.note && <p><strong>Notes:</strong> {selectedHistory.note}</p>}
            {selectedHistory.payoutBreakdown && (
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 space-y-1 font-mono">
                <p>Base Fee: {formatINR(selectedHistory.payoutBreakdown.baseFee)}</p>
                <p>Distance ({selectedHistory.payoutBreakdown.distanceKm} km): {formatINR(selectedHistory.payoutBreakdown.distanceFee)}</p>
                <p>Peak/Rain/Surge: {formatINR(selectedHistory.payoutBreakdown.peakBonus + selectedHistory.payoutBreakdown.rainBonus + selectedHistory.payoutBreakdown.surgeBonus)}</p>
                <p className="font-bold pt-1 border-t border-zinc-200 dark:border-zinc-700">Total Earned: {formatINR(selectedHistory.payoutBreakdown.total)}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
