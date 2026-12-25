import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, FileDown, LifeBuoy, RotateCcw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatDateIST, formatINR } from '../lib/api';
import type { Order } from '../lib/types';
import { ConfirmDialog, DietMark } from '../components/UI';
import { OrderRouteMap } from '../components/GoogleMapView';
import { UpiPaymentCard } from '../components/UpiPaymentCard';

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ORDER_STEPS = [
  { key: 'PLACED', label: 'Order placed' },
  { key: 'ACCEPTED', label: 'Restaurant accepted' },
  { key: 'PREPARING', label: 'Preparing food' },
  { key: 'READY', label: 'Food ready' },
  { key: 'PARTNER_ASSIGNED', label: 'Partner assigned' },
  { key: 'PICKED_UP', label: 'Picked up' },
  { key: 'ON_THE_WAY', label: 'On the way' },
  { key: 'DELIVERED', label: 'Delivered' },
];

export function OrdersPage({ orderId }: { orderId?: string }) {
  const { user, navigate, refreshCart, health, toast } = useApp();
  const [orders, setOrders] = useState<Order[]>([]);
  const [detail, setDetail] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [ticketCategory, setTicketCategory] = useState<'ORDER_ISSUE' | 'PAYMENT' | 'REFUND' | 'ACCOUNT'>('ORDER_ISSUE');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    if (orderId) {
      apiFetch<{ order: Order }>(`/api/orders/${orderId}`)
        .then((d) => setDetail(d.order))
        .catch(() => setDetail(null))
        .finally(() => setLoading(false));
    } else {
      apiFetch<{ orders: Order[] }>('/api/orders')
        .then((d) => setOrders(d.orders))
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  }, [user, orderId]);

  // Real-time SSE updates using short-lived signed stream ticket + fallback polling
  useEffect(() => {
    if (!orderId || !user) return;
    let cancelled = false;
    let es: EventSource | null = null;
    const poll = setInterval(() => {
      apiFetch<{ order: Order }>(`/api/orders/${orderId}`)
        .then((d) => {
          if (!cancelled) setDetail(d.order);
        })
        .catch(() => {});
    }, 10_000);

    apiFetch<{ ticket: string; uid: string }>(`/api/orders/${encodeURIComponent(orderId)}/stream-token`, {
      method: 'POST',
    })
      .then(({ ticket, uid }) => {
        if (cancelled) return;
        const url = `/api/orders/${encodeURIComponent(orderId)}/stream?uid=${encodeURIComponent(uid)}&ticket=${encodeURIComponent(ticket)}`;
        es = new EventSource(url);
        es.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(evt.data);
            if (parsed && parsed.id === orderId) {
              setDetail((prev) => ({ ...(prev || parsed), ...parsed }));
            }
          } catch {
            // ignore ping
          }
        };
      })
      .catch(() => {
        // Fallback polling continues cleanly if SSE cannot initialize
      });

    return () => {
      cancelled = true;
      clearInterval(poll);
      es?.close();
    };
  }, [orderId, user]);

  const handleCancel = async () => {
    if (!cancelTarget) return;
    try {
      const res = await apiFetch<{ order: Order }>(`/api/orders/${cancelTarget}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by customer' }),
      });
      setDetail(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      toast('Order cancelled', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to cancel order', 'error');
    } finally {
      setCancelTarget(null);
    }
  };

  const handleReorder = async (id: string) => {
    try {
      await apiFetch(`/api/orders/${id}/reorder`, { method: 'POST' });
      await refreshCart();
      toast('Items added back to cart', 'success');
      navigate('/checkout');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to reorder', 'error');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await apiFetch(`/api/orders/${detail.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ restaurantRating: reviewRating, comment: reviewComment }),
      });
      setDetail({ ...detail, hasReview: true });
      toast('Thank you for your verified review!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to submit review', 'error');
    }
  };

  const handleDownloadInvoice = async () => {
    if (!detail) return;
    setDownloadingInvoice(true);
    try {
      const { invoice } = await apiFetch<{ invoice: any }>(`/api/orders/${detail.id}/invoice`);
      const rows = (invoice.items || [])
        .map(
          (it: any) => `
          <tr>
            <td style="padding:8px;border-bottom:1px solid #e4e4e7;">${escapeHtml(it.name)}</td>
            <td style="padding:8px;border-bottom:1px solid #e4e4e7;text-align:center;">${escapeHtml(it.quantity)}</td>
            <td style="padding:8px;border-bottom:1px solid #e4e4e7;text-align:right;">&#8377;${escapeHtml(Number(it.unitPrice || 0).toFixed(2))}</td>
            <td style="padding:8px;border-bottom:1px solid #e4e4e7;text-align:right;">&#8377;${escapeHtml(Number(it.lineTotal || 0).toFixed(2))}</td>
          </tr>`
        )
        .join('');
      const p = invoice.pricing || {};
      const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>GST Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:720px;margin:32px auto;padding:24px;color:#18181b;line-height:1.5;}
  .header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #D9480F;padding-bottom:16px;margin-bottom:20px;}
  .brand{font-size:22px;font-weight:700;color:#D9480F;}
  table{width:100%;border-collapse:collapse;margin:16px 0;}
  th{background:#f4f4f5;padding:8px;text-align:left;font-size:12px;text-transform:uppercase;color:#52525b;}
  .totals{max-width:300px;margin-left:auto;font-size:14px;}
  .totals div{display:flex;justify-content:space-between;padding:4px 0;}
  .grand{font-weight:700;font-size:16px;border-top:2px solid #18181b;margin-top:8px;padding-top:8px;}
  .grid{display:flex;gap:24px;margin-bottom:16px;font-size:13px;}
  .box{flex:1;background:#fafafa;padding:12px;border-radius:8px;border:1px solid #e4e4e7;}
  @media print{body{margin:0;padding:12px;}}
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">${escapeHtml(invoice.brand)}</div>
      <div style="font-size:12px;color:#52525b;">${escapeHtml(invoice.serviceCity)}</div>
    </div>
    <div style="text-align:right;font-size:13px;">
      <strong>TAX INVOICE (GST)</strong><br/>
      Invoice #: ${escapeHtml(invoice.invoiceNumber)}<br/>
      Order #: ${escapeHtml(invoice.orderNumber)}<br/>
      Date: ${escapeHtml(formatDateIST(invoice.issuedAt))}
    </div>
  </div>
  <div class="grid">
    <div class="box">
      <strong>Restaurant</strong><br/>
      ${escapeHtml(invoice.restaurant?.name)}<br/>
      ${escapeHtml(invoice.restaurant?.address)}
    </div>
    <div class="box">
      <strong>Bill / Deliver To</strong><br/>
      ${escapeHtml(invoice.customer?.recipientName)}<br/>
      ${escapeHtml(invoice.customer?.fullAddress)}<br/>
      ${escapeHtml(invoice.customer?.phone)}
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Item</th>
        <th style="text-align:center;">Qty</th>
        <th style="text-align:right;">Rate</th>
        <th style="text-align:right;">Amount</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals">
    <div><span>Item Subtotal</span><span>&#8377;${escapeHtml(Number(p.subtotal || 0).toFixed(2))}</span></div>
    <div><span>Packaging Fee</span><span>&#8377;${escapeHtml(Number(p.packagingFee || 0).toFixed(2))}</span></div>
    <div><span>Delivery Fee</span><span>&#8377;${escapeHtml(Number(p.deliveryFee || 0).toFixed(2))}</span></div>
    <div><span>Platform Fee</span><span>&#8377;${escapeHtml(Number(p.platformFee || 0).toFixed(2))}</span></div>
    ${Number(p.rainFee || 0) > 0 ? `<div><span>Rain Surge Fee</span><span>&#8377;${escapeHtml(Number(p.rainFee).toFixed(2))}</span></div>` : ''}
    ${Number(p.otherCharges || 0) > 0 ? `<div><span>${escapeHtml(p.otherChargesLabel || 'Other Charges')}</span><span>&#8377;${escapeHtml(Number(p.otherCharges).toFixed(2))}</span></div>` : ''}
    <div><span>CGST (${escapeHtml(p.cgstRate || '2.5%')})</span><span>&#8377;${escapeHtml(Number(p.cgstAmount || 0).toFixed(2))}</span></div>
    <div><span>SGST (${escapeHtml(p.sgstRate || '2.5%')})</span><span>&#8377;${escapeHtml(Number(p.sgstAmount || 0).toFixed(2))}</span></div>
    ${Number(p.discountAmount || 0) > 0 ? `<div style="color:#047857;"><span>Discount</span><span>-&#8377;${escapeHtml(Number(p.discountAmount).toFixed(2))}</span></div>` : ''}
    <div class="grand"><span>Grand Total</span><span>&#8377;${escapeHtml(Number(p.grandTotal || 0).toFixed(2))}</span></div>
  </div>
  <p style="margin-top:24px;font-size:12px;color:#52525b;border-top:1px solid #e4e4e7;padding-top:12px;">
    Payment Method: <strong>${escapeHtml(invoice.paymentMethod)}</strong> ·
    Payment Status: <strong>${escapeHtml(invoice.paymentStatus)}</strong>
    ${invoice.utrReference ? ` · UTR: <strong>${escapeHtml(invoice.utrReference)}</strong>` : ''}
  </p>
  <p style="font-size:11px;color:#71717a;">This is a computer-generated GST receipt from Khao Ji. Use your browser's Print command (Ctrl/Cmd + P) to save as PDF.</p>
</body>
</html>`;
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${String(invoice.invoiceNumber || `INV-${detail.orderNumber}`).replace(/[^a-zA-Z0-9_-]/g, '')}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('GST invoice downloaded', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to download invoice', 'error');
    } finally {
      setDownloadingInvoice(false);
    }
  };

  const handleRaiseTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmittingTicket(true);
    try {
      await apiFetch('/api/support', {
        method: 'POST',
        body: JSON.stringify({
          orderId: detail.id,
          category: ticketCategory,
          subject: ticketSubject.trim(),
          description: ticketDesc.trim(),
        }),
      });
      setTicketSubject('');
      setTicketDesc('');
      setSupportOpen(false);
      toast('Support ticket submitted — view updates in Profile', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not submit ticket', 'error');
    } finally {
      setSubmittingTicket(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold">Sign in to view your orders</h1>
        <p className="text-sm text-zinc-500">
          Track live order progress, reorder past meals, and leave verified reviews.
        </p>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="px-6 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
        >
          Sign in
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 text-sm text-zinc-500">Loading orders...</div>
    );
  }

  // Detail View
  if (orderId) {
    if (!detail) {
      return (
        <div className="max-w-xl mx-auto px-4 py-20 text-center">
          <p className="font-display text-xl font-semibold">Order not found</p>
          <button
            type="button"
            onClick={() => navigate('/orders')}
            className="mt-4 px-5 py-2 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
          >
            Back to orders
          </button>
        </div>
      );
    }

    const activeIdx = ORDER_STEPS.findIndex((s) => s.key === detail.status);
    const canCancel = ['PLACED', 'ACCEPTED'].includes(detail.status);

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        <button
          type="button"
          onClick={() => navigate('/orders')}
          className="inline-flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          All orders
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-6">
          <div>
            <p className="font-mono text-xs text-zinc-500">
              {detail.orderNumber} · {formatDateIST(detail.createdAt)}
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold">
              {detail.restaurantSnapshot.name}
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Status: <span className="font-semibold text-[#D9480F]">{detail.status.replace(/_/g, ' ')}</span>
              {' · '}
              {detail.fulfillmentType === 'TAKEAWAY' ? 'Takeaway' : `ETA ~${detail.etaMinutes} min`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingInvoice}
              onClick={handleDownloadInvoice}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-60"
            >
              <FileDown className="w-3.5 h-3.5" />
              {downloadingInvoice ? 'Preparing...' : 'GST Invoice'}
            </button>
            {canCancel && (
              <button
                type="button"
                onClick={() => setCancelTarget(detail.id)}
                className="px-4 py-2 text-xs font-medium text-red-700 border border-red-300 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                Cancel order
              </button>
            )}
            <button
              type="button"
              onClick={() => handleReorder(detail.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reorder
            </button>
          </div>
        </div>

        {/* Status Timeline */}
        {detail.status !== 'CANCELLED' && detail.status !== 'REJECTED' && (
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {ORDER_STEPS.map((step, idx) => {
              const done = idx <= activeIdx;
              return (
                <div
                  key={step.key}
                  className={`p-3 rounded-lg border text-xs ${
                    done
                      ? 'border-[#D9480F] bg-[#D9480F]/5 text-zinc-900 dark:text-white font-medium'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-400'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className={`w-3.5 h-3.5 ${done ? 'text-[#D9480F]' : ''}`} />
                    <span>{step.label}</span>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* 4-Digit Delivery Handover OTP (only visible to order owner & admin during active handover) */}
        {detail.deliveryOtp &&
          detail.fulfillmentType === 'DELIVERY' &&
          ['READY', 'PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'].includes(detail.status) && (
            <section className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Delivery Handover OTP
                </p>
                <p className="text-xs text-emerald-900/80 dark:text-emerald-200/80 mt-0.5">
                  Share this 4-digit code with your delivery partner only after receiving your order.
                </p>
              </div>
              <span className="font-mono text-2xl font-bold tracking-[0.25em] text-emerald-900 dark:text-emerald-100 bg-white dark:bg-zinc-900 px-4 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-700 self-start sm:self-auto">
                {detail.deliveryOtp}
              </span>
            </section>
          )}

        {/* Verified Razorpay UPI Payment Card */}
        {detail.paymentMethod === 'RAZORPAY_UPI' && detail.paymentStatus === 'PAID' && (
          <div className="p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-emerald-900 dark:text-emerald-200">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5" />
              <div>
                <p className="font-semibold flex flex-wrap items-center gap-2">
                  <span>Razorpay UPI payment verified — {formatINR(detail.pricing.grandTotal)}</span>
                  {detail.paymentMode === 'test' && (
                    <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                      Test Mode
                    </span>
                  )}
                </p>
                <p className="text-xs font-mono mt-0.5 text-emerald-800/80 dark:text-emerald-300/80 break-all">
                  {detail.razorpayPaymentId ? `Payment ID: ${detail.razorpayPaymentId}` : `Ref: ${detail.utrReference || detail.orderNumber}`}
                  {detail.razorpayOrderId ? ` · Order ID: ${detail.razorpayOrderId}` : ''}
                </p>
              </div>
            </div>
          </div>
        )}
        {/* Auto-Verified UPI Payment Status Card */}
        {(detail.paymentMethod === 'DIRECT_UPI' || (detail.paymentMethod === 'RAZORPAY_UPI' && detail.paymentStatus !== 'PAID')) && detail.status !== 'CANCELLED' && (
          <UpiPaymentCard
            order={detail}
            merchantId={health?.upi?.merchantId || ''}
            merchantName={health?.upi?.merchantName || 'Khao Ji'}
            isAdmin={user?.role === 'SUPER_ADMIN'}
            autoVerify={Boolean(health?.integrations?.autoVerifyPayments)}
            onUpdated={(updated) => setDetail(updated)}
            onCopy={(msg) => toast(msg, 'success')}
          />
        )}
        {detail.paymentMethod === 'ADMIN_COUPON' && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-sm text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <p className="font-medium">
              Admin coupon ({detail.couponCode || 'ADMIN100'}) applied — order placed at ₹0 without payment.
            </p>
          </div>
        )}

        {/* Map Route + Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-6 space-y-3">
            <h2 className="font-display text-lg font-semibold">Route preview</h2>
            <OrderRouteMap
              restaurantLocation={{
                lat: detail.restaurantSnapshot.location.coordinates[1],
                lng: detail.restaurantSnapshot.location.coordinates[0],
              }}
              deliveryLocation={{
                lat: detail.addressSnapshot.location.coordinates[1],
                lng: detail.addressSnapshot.location.coordinates[0],
              }}
              restaurantName={detail.restaurantSnapshot.name}
            />
            <p className="text-xs text-zinc-500">
              Live delivery partner updates appear automatically as soon as your rider accepts pickup and shares location.
            </p>
          </div>

          <div className="lg:col-span-6 p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <h2 className="font-display text-lg font-semibold">Order receipt</h2>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {detail.items.map((it, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    <DietMark isVeg={it.isVeg} />
                    <span>
                      {it.quantity}× {it.name}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums">{formatINR(it.lineTotal)}</span>
                </div>
              ))}
            </div>
            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5 text-sm">
              <div className="flex justify-between text-zinc-500">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(detail.pricing.subtotal)}</span>
              </div>
              <div className="flex justify-between text-zinc-500">
                <span>Packaging & Delivery</span>
                <span className="font-mono tabular-nums">
                  {formatINR(detail.pricing.packagingFee + detail.pricing.deliveryFee)}
                </span>
              </div>
              <div className="flex justify-between text-zinc-500">
                <span>Platform fee</span>
                <span className="font-mono tabular-nums">{formatINR(detail.pricing.platformFee)}</span>
              </div>
              {(detail.pricing.rainFee ?? 0) > 0 && (
                <div className="flex justify-between text-sky-700 dark:text-sky-400">
                  <span>Rain surge fee</span>
                  <span className="font-mono tabular-nums">{formatINR(detail.pricing.rainFee || 0)}</span>
                </div>
              )}
              {(detail.pricing.otherCharges ?? 0) > 0 && (
                <div className="flex justify-between text-zinc-500">
                  <span>{detail.pricing.otherChargesLabel || 'Other charges'}</span>
                  <span className="font-mono tabular-nums">{formatINR(detail.pricing.otherCharges || 0)}</span>
                </div>
              )}
              <div className="flex justify-between text-zinc-500">
                <span>GST</span>
                <span className="font-mono tabular-nums">{formatINR(detail.pricing.taxAmount)}</span>
              </div>
              {detail.pricing.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">−{formatINR(detail.pricing.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-base pt-2">
                <span>Total ({detail.paymentMethod})</span>
                <span className="font-mono tabular-nums">{formatINR(detail.pricing.grandTotal)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Verified Review Form (only when DELIVERED) */}
        {detail.status === 'DELIVERED' && !detail.hasReview && (
          <form
            onSubmit={handleSubmitReview}
            className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold">Rate your order</h2>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  className={`px-3 py-1.5 text-sm font-mono rounded-lg border ${
                    n <= reviewRating
                      ? 'bg-[#D9480F] text-white border-[#D9480F]'
                      : 'border-zinc-200 dark:border-zinc-700'
                  }`}
                >
                  {n} ★
                </button>
              ))}
            </div>
            <textarea
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              rows={2}
              placeholder="Share feedback on food quality and packaging..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
            >
              Submit verified review
            </button>
          </form>
        )}

        {/* Inline Order Support Ticket */}
        <section className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <LifeBuoy className="w-4 h-4 text-[#D9480F]" />
              Need help with this order?
            </div>
            <button
              type="button"
              onClick={() => setSupportOpen((v) => !v)}
              className="text-xs font-medium text-[#D9480F] hover:underline"
            >
              {supportOpen ? 'Close' : 'Raise support ticket'}
            </button>
          </div>
          {supportOpen && (
            <form onSubmit={handleRaiseTicket} className="space-y-3 pt-2">
              <select
                value={ticketCategory}
                onChange={(e) => setTicketCategory(e.target.value as any)}
                className="w-full sm:w-56 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="ORDER_ISSUE">Order issue</option>
                <option value="PAYMENT">Payment / UTR issue</option>
                <option value="REFUND">Refund request</option>
                <option value="ACCOUNT">Account issue</option>
              </select>
              <input
                type="text"
                required
                minLength={3}
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                placeholder="Brief subject (e.g., Missing item or UTR not verified)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <textarea
                required
                minLength={5}
                rows={2}
                value={ticketDesc}
                onChange={(e) => setTicketDesc(e.target.value)}
                placeholder="Describe what happened so our team can resolve it quickly..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <button
                type="submit"
                disabled={submittingTicket}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] disabled:opacity-60 rounded-lg"
              >
                {submittingTicket ? 'Submitting...' : 'Submit ticket'}
              </button>
            </form>
          )}
        </section>

        <ConfirmDialog
          open={Boolean(cancelTarget)}
          title="Cancel this order?"
          message="Eligible orders placed before preparation begins can be cancelled immediately."
          confirmLabel="Cancel order"
          destructive
          onConfirm={handleCancel}
          onCancel={() => setCancelTarget(null)}
        />
      </div>
    );
  }

  // Orders List View
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Your orders</h1>
        <p className="mt-1 text-sm text-zinc-500">History and live status updates</p>
      </div>

      {orders.length === 0 ? (
        <div className="py-16 text-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
          <p className="font-display text-lg font-semibold">No orders yet</p>
          <p className="text-sm text-zinc-500">When you place an order, it will appear here.</p>
          <button
            type="button"
            onClick={() => navigate('/restaurants')}
            className="mt-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
          >
            Order now
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <div
              key={o.id}
              onClick={() => navigate(`/orders/${o.id}`)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && navigate(`/orders/${o.id}`)}
              className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#D9480F] transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <p className="font-mono text-xs text-zinc-500">
                  {o.orderNumber} · {formatDateIST(o.createdAt)} · {o.status.replace(/_/g, ' ')}
                </p>
                <p className="font-display text-lg font-semibold">{o.restaurantSnapshot.name}</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                </p>
              </div>
              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <span className="font-mono tabular-nums font-semibold text-base">
                  {formatINR(o.pricing.grandTotal)}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleReorder(o.id);
                  }}
                  className="text-xs font-semibold text-[#D9480F] hover:underline"
                >
                  Reorder
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
