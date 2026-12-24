import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, formatINR } from '../lib/api';
import type { Order } from '../lib/types';

export function buildUpiUri(params: {
  merchantId: string;
  merchantName: string;
  amount: number;
  note: string;
}): string {
  const qs = new URLSearchParams({
    pa: params.merchantId,
    pn: params.merchantName,
    am: params.amount.toFixed(2),
    cu: 'INR',
    tr: params.note,
    tn: params.note,
  });
  return `upi://pay?${qs.toString()}`;
}

export function UpiQrPreview({
  merchantId,
  merchantName,
  amount,
  note,
  size = 180,
  qrImageUrl,
}: {
  merchantId: string;
  merchantName: string;
  amount: number;
  note: string;
  size?: number;
  qrImageUrl?: string | null;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const upiUri = buildUpiUri({ merchantId, merchantName, amount, note });

  useEffect(() => {
    if (qrImageUrl) return;
    let active = true;
    QRCode.toDataURL(upiUri, { width: size * 2, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [upiUri, size, qrImageUrl]);

  if (qrImageUrl) {
    return (
      <img
        src={qrImageUrl}
        alt={`UPI QR code for ${formatINR(amount)}`}
        width={size}
        height={size}
        className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white p-2 shrink-0 object-contain"
      />
    );
  }

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse shrink-0"
      />
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`UPI QR code for ${formatINR(amount)}`}
      width={size}
      height={size}
      className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white p-2 shrink-0"
    />
  );
}

export function UpiPaymentCard({
  order,
  merchantId,
  merchantName,
  onUpdated,
  onCopy,
  isAdmin = false,
  autoVerify = false,
}: {
  order: Order;
  merchantId: string;
  merchantName: string;
  onUpdated: (order: Order) => void;
  onCopy: (msg: string) => void;
  isAdmin?: boolean;
  autoVerify?: boolean;
}) {
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  // Auto-poll order status until payment is verified
  useEffect(() => {
    if (order.paymentStatus === 'PAID') return;
    const timer = setInterval(() => {
      apiFetch<{ order: Order }>(`/api/orders/${order.id}`)
        .then((res) => {
          if (res.order.paymentStatus === 'PAID') {
            onUpdated(res.order);
          }
        })
        .catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [order.id, order.paymentStatus, onUpdated]);

  if (order.paymentStatus === 'PAID') {
    return (
      <div className="p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-sm text-emerald-900 dark:text-emerald-200">
        <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
        <div>
          <p className="font-semibold">
            {order.paymentMethod === 'ADMIN_COUPON'
              ? `Admin free order confirmed (${order.couponCode || 'ADMIN100'}) — ₹0`
              : `UPI payment verified — ${formatINR(order.pricing.grandTotal)}`}
          </p>
          {order.utrReference && (
            <p className="text-xs font-mono mt-0.5">Ref: {order.utrReference}</p>
          )}
        </div>
      </div>
    );
  }

  const upiConfigured = Boolean(merchantId);
  const upiUri = upiConfigured
    ? buildUpiUri({
        merchantId,
        merchantName,
        amount: order.pricing.grandTotal,
        note: order.orderNumber,
      })
    : '';

  const handleManualRefresh = async () => {
    setChecking(true);
    setError('');
    try {
      const res = await apiFetch<{ order: Order }>(`/api/orders/${order.id}`);
      onUpdated(res.order);
      if (res.order.paymentStatus === 'PAID') {
        onCopy('Payment verified!');
      } else {
        onCopy('Still awaiting payment confirmation.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh payment status.');
    } finally {
      setChecking(false);
    }
  };

  const handleAdminVerify = async () => {
    setConfirming(true);
    setError('');
    try {
      const res = await apiFetch<{ order: Order }>(`/api/admin/orders/${order.id}/verify-payment`, {
        method: 'POST',
        body: JSON.stringify({ action: 'APPROVE' }),
      });
      onUpdated(res.order);
      onCopy('Order payment marked as verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify payment.');
    } finally {
      setConfirming(false);
    }
  };

  return (
    <section className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-lg font-semibold">Waiting for payment confirmation</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {autoVerify
                ? 'We automatically verify your UPI transfer once paid — no transaction number needed.'
                : 'Scan the QR code below to complete payment. This page updates automatically once verified.'}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Checking automatically
        </span>
      </div>

      {!upiConfigured ? (
        <p className="text-xs text-zinc-500 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          Add <span className="font-mono">RAZORPAY_KEY_ID</span> / <span className="font-mono">RAZORPAY_KEY_SECRET</span> (for automatic QR verification) or <span className="font-mono">MERCHANT_UPI_ID</span> in Settings → Secrets.
        </p>
      ) : (
        <div className="flex flex-col sm:flex-row gap-6 items-start">
          <UpiQrPreview
            merchantId={merchantId}
            merchantName={merchantName}
            amount={order.pricing.grandTotal}
            note={order.orderNumber}
            size={168}
          />

          <div className="flex-1 space-y-4 w-full min-w-0">
            <div className="space-y-1">
              <p className="text-xs text-zinc-500">Merchant UPI ID</p>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold text-zinc-900 dark:text-white truncate">
                  {merchantId}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(merchantId);
                    } catch {
                      // fallback
                    }
                    onCopy('UPI ID copied');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  Copy
                </button>
              </div>
              <p className="text-xs text-zinc-500">
                Payee: {merchantName} · Amount:{' '}
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatINR(order.pricing.grandTotal)}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href={upiUri}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#D9480F] border border-[#D9480F] rounded-lg hover:bg-[#D9480F]/5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in UPI app
              </a>
              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={checking}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                {checking ? 'Checking…' : 'Check status'}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleAdminVerify}
                  disabled={confirming}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-60"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {confirming ? 'Verifying…' : 'Admin: Mark paid'}
                </button>
              )}
            </div>

            {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
