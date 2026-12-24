import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Copy, ExternalLink } from 'lucide-react';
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
}: {
  merchantId: string;
  merchantName: string;
  amount: number;
  note: string;
  size?: number;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const upiUri = buildUpiUri({ merchantId, merchantName, amount, note });

  useEffect(() => {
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
  }, [upiUri, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-lg bg-zinc-100 dark:bg-zinc-800 animate-pulse shrink-0"
      />
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`UPI QR code for ${formatINR(amount)}`}
      width={size}
      height={size}
      className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white p-2 shrink-0"
    />
  );
}

export function UpiPaymentCard({
  order,
  merchantId,
  merchantName,
  onUpdated,
  onCopy,
}: {
  order: Order;
  merchantId: string;
  merchantName: string;
  onUpdated: (order: Order) => void;
  onCopy: (msg: string) => void;
}) {
  const [utr, setUtr] = useState(order.utrReference || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (order.paymentStatus === 'PAID') {
    return (
      <div className="p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-sm text-emerald-900 dark:text-emerald-200">
        <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
        <div>
          <p className="font-semibold">UPI payment verified</p>
          {order.utrReference && (
            <p className="text-xs font-mono mt-0.5">UTR: {order.utrReference}</p>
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

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleaned = utr.trim();
    if (!/^\d{12}$/.test(cleaned)) {
      setError('Enter the exact 12-digit numeric UTR / reference number from your UPI app.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: Order }>(`/api/orders/${order.id}/upi-utr`, {
        method: 'POST',
        body: JSON.stringify({ utr: cleaned }),
      });
      onUpdated(res.order);
      onCopy('UTR submitted for manual verification.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit UTR.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold">Pay via UPI</h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Scan the QR code or send {formatINR(order.pricing.grandTotal)} to the UPI ID below, then enter your 12-digit UTR number.
          </p>
        </div>
        <span className="text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
          {order.paymentStatus === 'VERIFICATION_PENDING'
            ? 'Verification pending'
            : order.paymentStatus === 'FAILED'
            ? 'Payment not matched'
            : 'Awaiting payment'}
        </span>
      </div>

      {!upiConfigured ? (
        <p className="text-xs text-zinc-500 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          Merchant UPI details are not configured yet. Add <span className="font-mono">MERCHANT_UPI_ID</span> and{' '}
          <span className="font-mono">MERCHANT_UPI_NAME</span> in Settings → Secrets.
        </p>
      ) : (
        <div className="flex flex-col sm:flex-row gap-6 items-start">
          <UpiQrPreview
            merchantId={merchantId}
            merchantName={merchantName}
            amount={order.pricing.grandTotal}
            note={order.orderNumber}
            size={172}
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
                Payee: {merchantName} · Amount: <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{formatINR(order.pricing.grandTotal)}</span>
              </p>
            </div>

            <a
              href={upiUri}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#D9480F] border border-[#D9480F] rounded-lg hover:bg-[#D9480F]/5 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open in UPI app
            </a>

            <form onSubmit={handleSubmitUtr} className="space-y-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                12-digit UTR / Transaction Reference Number
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  value={utr}
                  onChange={(e) => setUtr(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 432198765432"
                  className="flex-1 px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg whitespace-nowrap"
                >
                  {submitting
                    ? 'Saving...'
                    : order.utrReference
                    ? 'Update UTR'
                    : 'Submit UTR'}
                </button>
              </div>
              {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
              {order.paymentStatus === 'VERIFICATION_PENDING' && (
                <p className="text-xs text-zinc-500">
                  UTR recorded. Our team will verify the credit in the bank app before confirming payment — direct UPI links cannot auto-confirm payments.
                </p>
              )}
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
