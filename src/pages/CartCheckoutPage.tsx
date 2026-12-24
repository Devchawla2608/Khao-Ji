import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  LocateFixed,
  Lock,
  Minus,
  Plus,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { Address, Coupon, Order } from '../lib/types';
import { DietMark } from '../components/UI';
import { PlaceAutocompleteInput } from '../components/GoogleMapView';
import { buildUpiUri, UpiQrPreview } from '../components/UpiPaymentCard';

interface UpiIntentResponse {
  paymentRef: string;
  payableAmount: number;
  loyaltyDiscount: number;
  bill: {
    subtotal: number;
    packagingFee: number;
    deliveryFee: number;
    platformFee: number;
    rainFee?: number;
    otherCharges?: number;
    otherChargesLabel?: string;
    taxAmount: number;
    discountAmount: number;
    grandTotal: number;
  };
  merchantId: string;
  merchantName: string;
  restaurantName: string;
}

export function CartCheckoutPage() {
  const {
    navigate,
    user,
    refreshUser,
    cart,
    refreshCart,
    updateCartQty,
    applyCoupon,
    removeCoupon,
    location,
    setLocation,
    detectGpsLocation,
    health,
    toast,
  } = useApp();

  const [step, setStep] = useState<'details' | 'payment'>('details');
  const [fulfillment, setFulfillment] = useState<'DELIVERY' | 'TAKEAWAY'>('DELIVERY');
  const [couponInput, setCouponInput] = useState('');
  const [availableCoupons, setAvailableCoupons] = useState<Coupon[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [contactless, setContactless] = useState(false);
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Admin-configurable Cash on Delivery toggle (defaults to false / hidden)
  const [codConfig, setCodConfig] = useState<{ codEnabled: boolean; codMaxOrderAmount: number }>({
    codEnabled: false,
    codMaxOrderAmount: 1500,
  });
  const [paymentMethod, setPaymentMethod] = useState<'DIRECT_UPI' | 'COD'>('DIRECT_UPI');

  // Step 2 (payment-first Direct UPI — NO order exists in DB until UTR is submitted)
  const [intent, setIntent] = useState<UpiIntentResponse | null>(null);
  const [utr, setUtr] = useState('');
  const [paidConfirmed, setPaidConfirmed] = useState(false);

  // Manual address form for checkout
  const [addrName, setAddrName] = useState(user?.name || '');
  const [addrPhone, setAddrPhone] = useState(user?.phone || '');
  const [addrHouse, setAddrHouse] = useState('');
  const [addrStreet, setAddrStreet] = useState('');
  const [addrLandmark, setAddrLandmark] = useState('');
  const [addrInstructions, setAddrInstructions] = useState('');

  useEffect(() => {
    refreshCart(fulfillment);
  }, [fulfillment, refreshCart]);

  useEffect(() => {
    apiFetch<{ coupons: Coupon[] }>('/api/coupons')
      .then((d) => setAvailableCoupons(d.coupons))
      .catch(() => {});
    apiFetch<{ fees?: { codEnabled?: boolean; codMaxOrderAmount?: number } }>('/api/config/fees')
      .then((d) => {
        if (d.fees) {
          setCodConfig({
            codEnabled: Boolean(d.fees.codEnabled),
            codMaxOrderAmount: Number(d.fees.codMaxOrderAmount ?? 1500),
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    setAddrName((n) => n || user.name);
    setAddrPhone((p) => p || user.phone || '');
    apiFetch<{ addresses: Address[] }>('/api/addresses')
      .then((d) => {
        setSavedAddresses(d.addresses);
        const def = d.addresses.find((a) => a.isDefault) || d.addresses[0];
        if (def) setSelectedAddressId(def.id);
      })
      .catch(() => {});
  }, [user]);

  const directUpiReady = Boolean(health?.upi?.configured);
  const maxLoyaltyDiscount =
    user && user.loyaltyPoints > 0
      ? Math.min(user.loyaltyPoints, Math.floor(cart.bill.subtotal * 0.2))
      : 0;
  const appliedLoyaltyDiscount = useLoyaltyPoints ? maxLoyaltyDiscount : 0;
  const estimatedPayable = Math.max(0, cart.bill.grandTotal - appliedLoyaltyDiscount);

  const buildAddressPayload = () => {
    if (fulfillment !== 'DELIVERY') return { payload: undefined, error: '' };
    const saved = savedAddresses.find((a) => a.id === selectedAddressId);
    if (saved) {
      return {
        payload: {
          label: saved.label,
          recipientName: saved.recipientName,
          phone: saved.phone,
          fullAddress: `${saved.houseNumber}${saved.apartment ? `, ${saved.apartment}` : ''}, ${saved.street}, ${saved.city} ${saved.pincode}`,
          landmark: saved.landmark,
          deliveryInstructions: addrInstructions || saved.deliveryInstructions,
          lat: saved.location.coordinates[1],
          lng: saved.location.coordinates[0],
        },
        error: '',
      };
    }
    if (
      !addrName.trim() ||
      !/^[6-9]\d{9}$/.test(addrPhone.trim()) ||
      !addrHouse.trim() ||
      !addrStreet.trim()
    ) {
      return {
        payload: undefined,
        error: 'Enter recipient name, valid 10-digit Indian mobile number, house number, and street.',
      };
    }
    return {
      payload: {
        label: 'Home',
        recipientName: addrName.trim(),
        phone: addrPhone.trim(),
        fullAddress: `${addrHouse.trim()}, ${addrStreet.trim()}, ${location.label}`,
        landmark: addrLandmark.trim(),
        deliveryInstructions: addrInstructions.trim(),
        lat: location.lat,
        lng: location.lng,
      },
      error: '',
    };
  };

  // Step 1: Validate everything server-side and open the UPI payment screen (NO order created yet!)
  const handleProceedToPay = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!user) {
      toast('Please sign in to proceed to payment.', 'info');
      navigate('/login');
      return;
    }

    const codEligible = codConfig.codEnabled && estimatedPayable <= codConfig.codMaxOrderAmount;
    if (paymentMethod === 'COD' && codEligible) {
      const { payload: addressPayload, error: addrErr } = buildAddressPayload();
      if (addrErr) {
        setError(addrErr);
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiFetch<{ order: Order }>('/api/orders/checkout', {
          method: 'POST',
          body: JSON.stringify({
            fulfillmentType: fulfillment,
            paymentMethod: 'COD',
            contactlessDelivery: contactless,
            useLoyaltyPoints: useLoyaltyPoints && maxLoyaltyDiscount > 0,
            scheduledFor: scheduledFor || undefined,
            address: addressPayload,
          }),
        });
        await Promise.all([refreshCart(), useLoyaltyPoints ? refreshUser() : Promise.resolve()]);
        toast(`Order ${res.order.orderNumber} placed (Cash on Delivery)`, 'success');
        navigate(`/orders/${res.order.id}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to place COD order.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!directUpiReady) {
      setError(
        'Direct UPI is not configured yet. Add MERCHANT_UPI_ID and MERCHANT_UPI_NAME in Settings → Secrets to accept payments.'
      );
      return;
    }

    const { payload: addressPayload, error: addrErr } = buildAddressPayload();
    if (addrErr) {
      setError(addrErr);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<UpiIntentResponse>('/api/payments/upi-intent', {
        method: 'POST',
        body: JSON.stringify({
          fulfillmentType: fulfillment,
          useLoyaltyPoints: useLoyaltyPoints && maxLoyaltyDiscount > 0,
          address: addressPayload,
        }),
      });
      setIntent(res);
      setUtr('');
      setPaidConfirmed(false);
      setStep('payment');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start UPI payment.');
    } finally {
      setSubmitting(false);
    }
  };

  // Step 2: Create the order ONLY after customer completes UPI payment & provides valid 12-digit UTR
  const handleConfirmPaidOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!intent) return;

    const cleanedUtr = utr.trim();
    if (!/^\d{12}$/.test(cleanedUtr)) {
      setError('Enter the exact 12-digit numeric UTR / reference number from your UPI app.');
      return;
    }

    const { payload: addressPayload, error: addrErr } = buildAddressPayload();
    if (addrErr) {
      setError(addrErr);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: Order }>('/api/orders/checkout', {
        method: 'POST',
        body: JSON.stringify({
          fulfillmentType: fulfillment,
          paymentMethod: 'DIRECT_UPI',
          utr: cleanedUtr,
          paymentRef: intent.paymentRef,
          contactlessDelivery: contactless,
          useLoyaltyPoints: useLoyaltyPoints && maxLoyaltyDiscount > 0,
          scheduledFor: scheduledFor || undefined,
          address: addressPayload,
        }),
      });
      await Promise.all([refreshCart(), useLoyaltyPoints ? refreshUser() : Promise.resolve()]);
      toast(`Payment submitted! Order ${res.order.orderNumber} received.`, 'success');
      navigate(`/orders/${res.order.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place order after payment.');
    } finally {
      setSubmitting(false);
    }
  };

  if (cart.items.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold">Your cart is empty</h1>
        <p className="text-sm text-zinc-500">
          Add dishes from a local kitchen to review your bill and check out.
        </p>
        <button
          type="button"
          onClick={() => navigate('/restaurants')}
          className="px-6 py-2.5 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
        >
          Browse kitchens
        </button>
      </div>
    );
  }

  // =========================================================================
  // STEP 2: DEDICATED PAYMENT-FIRST UPI SCREEN
  // =========================================================================
  if (step === 'payment' && intent) {
    const upiUri = buildUpiUri({
      merchantId: intent.merchantId,
      merchantName: intent.merchantName,
      amount: intent.payableAmount,
      note: intent.paymentRef,
    });
    const utrValid = /^\d{12}$/.test(utr.trim());

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <button
          type="button"
          onClick={() => {
            setError('');
            setStep('details');
          }}
          className="inline-flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" /> Back to order details
        </button>

        {/* Step Indicator */}
        <div className="flex items-center gap-3 text-xs font-medium">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4" /> 1. Details Confirmed
          </span>
          <span className="text-zinc-300 dark:text-zinc-700">—</span>
          <span className="inline-flex items-center gap-1.5 text-[#D9480F] font-semibold">
            <Lock className="w-3.5 h-3.5" /> 2. Pay via UPI
          </span>
          <span className="text-zinc-300 dark:text-zinc-700">—</span>
          <span className="text-zinc-400">3. Order Confirmed</span>
        </div>

        <form
          onSubmit={handleConfirmPaidOrder}
          className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-6 shadow-sm"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <div>
              <h1 className="font-display text-2xl font-bold">Complete UPI Payment</h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                {intent.restaurantName} · Payment Ref:{' '}
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                  {intent.paymentRef}
                </span>
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-zinc-500">Exact payable amount</p>
              <p className="font-mono text-2xl font-bold text-zinc-900 dark:text-white tabular-nums">
                {formatINR(intent.payableAmount)}
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
            <span>
              Your order is <strong>not placed yet</strong>. Scan the QR code or pay via any UPI app (GPay, PhonePe, Paytm, BHIM), then enter your 12-digit UTR number below to confirm and place your order.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-6 items-center sm:items-start">
            <UpiQrPreview
              merchantId={intent.merchantId}
              merchantName={intent.merchantName}
              amount={intent.payableAmount}
              note={intent.paymentRef}
              size={196}
            />

            <div className="flex-1 w-full space-y-4 min-w-0">
              <div className="space-y-1">
                <p className="text-xs text-zinc-500">Pay to Merchant UPI ID</p>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-zinc-900 dark:text-white truncate">
                    {intent.merchantId}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(intent.merchantId);
                      } catch {
                        // ignore
                      }
                      toast('UPI ID copied', 'success');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0"
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </button>
                </div>
                <p className="text-xs text-zinc-500">Payee: {intent.merchantName}</p>
              </div>

              <a
                href={upiUri}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#D9480F] border border-[#D9480F] rounded-lg hover:bg-[#D9480F]/5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in UPI app
              </a>

              <div className="space-y-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Enter 12-digit UTR / Transaction Reference Number *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  required
                  value={utr}
                  onChange={(e) => setUtr(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 432198765432"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-wider rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-[#D9480F]/40"
                />
                <p className="text-[11px] text-zinc-500">
                  Find the 12-digit UTR / UPI Ref ID in your payment app receipt after transferring {formatINR(intent.payableAmount)}.
                </p>
              </div>

              <label className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paidConfirmed}
                  onChange={(e) => setPaidConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[#D9480F]"
                />
                <span>
                  I have paid <strong>{formatINR(intent.payableAmount)}</strong> via UPI and verified the 12-digit UTR above.
                </span>
              </label>
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('details');
              }}
              className="px-4 py-2.5 text-sm font-medium text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              Cancel / Edit Cart
            </button>
            <button
              type="submit"
              disabled={submitting || !utrValid || !paidConfirmed}
              className="px-6 py-3 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:bg-zinc-300 dark:disabled:bg-zinc-700 disabled:cursor-not-allowed rounded-lg transition-colors"
            >
              {submitting
                ? 'Confirming & Placing Order...'
                : `Confirm Payment & Place Order · ${formatINR(intent.payableAmount)}`}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // =========================================================================
  // STEP 1: ORDER DETAILS, ADDRESS, COUPON & BILL BREAKDOWN
  // =========================================================================
  return (
    <form
      onSubmit={handleProceedToPay}
      className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8"
    >
      {/* Left: Fulfillment, Address, Payment */}
      <div className="lg:col-span-7 space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold">Checkout</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Ordering from{' '}
            <button
              type="button"
              onClick={() => cart.restaurant && navigate(`/restaurants/${cart.restaurant.slug}`)}
              className="font-medium text-zinc-900 dark:text-zinc-100 underline"
            >
              {cart.restaurant?.name}
            </button>{' '}
            · No minimum order limit
          </p>
        </div>

        {/* Delivery vs Takeaway */}
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
          <p className="text-sm font-semibold">Fulfillment</p>
          <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg">
            <button
              type="button"
              onClick={() => setFulfillment('DELIVERY')}
              className={`py-2 text-sm font-medium rounded-md transition-colors ${
                fulfillment === 'DELIVERY'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Delivery
            </button>
            <button
              type="button"
              onClick={() => setFulfillment('TAKEAWAY')}
              className={`py-2 text-sm font-medium rounded-md transition-colors ${
                fulfillment === 'TAKEAWAY'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Takeaway
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1 text-sm">
            {fulfillment === 'DELIVERY' && (
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={contactless}
                  onChange={(e) => setContactless(e.target.checked)}
                  className="accent-[#D9480F]"
                />
                <span>Contactless delivery</span>
              </label>
            )}
            <label className="inline-flex items-center gap-2">
              <span className="text-zinc-500 text-xs">Schedule (optional):</span>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="text-xs px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
          </div>
        </div>

        {/* Delivery Address */}
        {fulfillment === 'DELIVERY' && (
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">Delivery address</p>
              <button
                type="button"
                onClick={detectGpsLocation}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9480F] hover:underline"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                Detect GPS
              </button>
            </div>

            {savedAddresses.length > 0 && (
              <div className="space-y-2">
                {savedAddresses.map((addr) => (
                  <label
                    key={addr.id}
                    className={`block p-3 rounded-lg border cursor-pointer text-sm ${
                      selectedAddressId === addr.id
                        ? 'border-[#D9480F] bg-[#D9480F]/5'
                        : 'border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="savedAddr"
                      checked={selectedAddressId === addr.id}
                      onChange={() => setSelectedAddressId(addr.id)}
                      className="sr-only"
                    />
                    <p className="font-semibold">
                      {addr.label} · {addr.recipientName}
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                      {addr.houseNumber}, {addr.street}, {addr.city} {addr.pincode} · {addr.phone}
                    </p>
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedAddressId('')}
                  className="text-xs font-medium text-[#D9480F] hover:underline"
                >
                  + Use a different address
                </button>
              </div>
            )}

            {!selectedAddressId && (
              <div className="space-y-3">
                <PlaceAutocompleteInput
                  placeholder="Search street or landmark with Google Maps..."
                  onSelectPlace={(p) => {
                    setLocation({ ...p, source: 'manual' });
                    setAddrStreet(p.label);
                  }}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    placeholder="Recipient name"
                    value={addrName}
                    onChange={(e) => setAddrName(e.target.value)}
                    className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                  <input
                    type="tel"
                    placeholder="10-digit Indian mobile"
                    value={addrPhone}
                    onChange={(e) => setAddrPhone(e.target.value)}
                    className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                  <input
                    type="text"
                    placeholder="House / Flat / Floor"
                    value={addrHouse}
                    onChange={(e) => setAddrHouse(e.target.value)}
                    className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                  <input
                    type="text"
                    placeholder="Street / Colony"
                    value={addrStreet}
                    onChange={(e) => setAddrStreet(e.target.value)}
                    className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Nearby landmark (optional)"
                  value={addrLandmark}
                  onChange={(e) => setAddrLandmark(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            )}

            <input
              type="text"
              placeholder="Delivery instructions (e.g., call on arrival, leave at gate)"
              value={addrInstructions}
              onChange={(e) => setAddrInstructions(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
        )}

        {/* Payment Method (Direct UPI default; COD only visible if enabled by Super Admin) */}
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Payment method</p>
            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              {codConfig.codEnabled ? 'UPI or COD' : 'Prepaid UPI only'}
            </span>
          </div>

          <label
            className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer ${
              paymentMethod === 'DIRECT_UPI'
                ? directUpiReady
                  ? 'border-[#D9480F] bg-[#D9480F]/5'
                  : 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/20'
                : 'border-zinc-200 dark:border-zinc-700'
            }`}
          >
            <input
              type="radio"
              name="payMethod"
              checked={paymentMethod === 'DIRECT_UPI'}
              onChange={() => setPaymentMethod('DIRECT_UPI')}
              className="mt-1 accent-[#D9480F]"
            />
            <div>
              <p className="text-sm font-medium flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#D9480F]" />
                UPI — Scan QR or Pay via UPI ID
              </p>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                {directUpiReady
                  ? `Pay securely to ${health?.upi.merchantId} on the next step. Your order is placed only after you pay and submit your 12-digit UTR.`
                  : 'Merchant UPI ID is not configured yet. Add MERCHANT_UPI_ID and MERCHANT_UPI_NAME in Settings → Secrets to enable checkout.'}
              </p>
            </div>
          </label>

          {codConfig.codEnabled && (
            <label
              className={`flex items-start gap-3 p-3.5 rounded-lg border ${
                estimatedPayable > codConfig.codMaxOrderAmount
                  ? 'opacity-60 border-zinc-200 dark:border-zinc-800 cursor-not-allowed'
                  : paymentMethod === 'COD'
                  ? 'border-[#D9480F] bg-[#D9480F]/5 cursor-pointer'
                  : 'border-zinc-200 dark:border-zinc-700 cursor-pointer'
              }`}
            >
              <input
                type="radio"
                name="payMethod"
                disabled={estimatedPayable > codConfig.codMaxOrderAmount}
                checked={paymentMethod === 'COD'}
                onChange={() => setPaymentMethod('COD')}
                className="mt-1 accent-[#D9480F]"
              />
              <div>
                <p className="text-sm font-medium">Cash on Delivery (COD)</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                  {estimatedPayable > codConfig.codMaxOrderAmount
                    ? `Available on orders up to ${formatINR(codConfig.codMaxOrderAmount)}.`
                    : `Pay ${formatINR(estimatedPayable)} in cash when your order arrives.`}
                </p>
              </div>
            </label>
          )}
        </div>
      </div>

      {/* Right: Items, Coupons & Backend Bill Breakdown */}
      <div className="lg:col-span-5">
        <div className="sticky top-24 p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-5">
          <p className="font-display text-lg font-semibold">Order summary</p>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-72 overflow-y-auto">
            {cart.items.map((item) => (
              <div key={item.itemKey} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <DietMark isVeg={item.isVeg} />
                    <p className="text-sm font-medium truncate">{item.name}</p>
                  </div>
                  {item.selectedCustomizations.length > 0 && (
                    <p className="text-xs text-zinc-500 truncate mt-0.5">
                      {item.selectedCustomizations.map((c) => c.label).join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center border border-zinc-200 dark:border-zinc-700 rounded">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.itemKey, item.quantity - 1)}
                      className="p-1"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="px-2 text-xs font-mono tabular-nums">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.itemKey, item.quantity + 1)}
                      className="p-1"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <span className="font-mono tabular-nums text-sm w-14 text-right">
                    {formatINR(item.unitPrice * item.quantity)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Coupon Input */}
          <div className="space-y-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            {cart.couponCode ? (
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                  <Tag className="w-3.5 h-3.5" />
                  {cart.couponCode} applied · −{formatINR(cart.bill.discountAmount)}
                </span>
                <button
                  type="button"
                  onClick={removeCoupon}
                  className="text-emerald-700 hover:text-emerald-900"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Enter coupon code"
                  className="flex-1 px-3 py-2 text-xs font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (couponInput.trim()) {
                      await applyCoupon(couponInput.trim());
                      setCouponInput('');
                    }
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  Apply
                </button>
              </div>
            )}

            {!cart.couponCode && availableCoupons.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {availableCoupons.slice(0, 3).map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => applyCoupon(c.code)}
                    className="text-[11px] font-mono text-[#D9480F] hover:underline"
                  >
                    Use {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Loyalty Points Redemption */}
          {user && user.loyaltyPoints > 0 && maxLoyaltyDiscount > 0 && (
            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-950/60 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={useLoyaltyPoints}
                onChange={(e) => setUseLoyaltyPoints(e.target.checked)}
                className="mt-0.5 accent-[#D9480F]"
              />
              <span className="flex-1">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Redeem Khao Ji Points (−{formatINR(maxLoyaltyDiscount)})
                </span>
                <span className="block text-zinc-500 mt-0.5">
                  Balance: {user.loyaltyPoints} pts · up to 20% of item subtotal (1 pt = ₹1)
                </span>
              </span>
            </label>
          )}

          {/* Server-Validated Bill Breakdown */}
          <div className="space-y-2 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-sm">
            <div className="flex justify-between">
              <span className="text-zinc-600 dark:text-zinc-400">Item subtotal</span>
              <span className="font-mono tabular-nums">{formatINR(cart.bill.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600 dark:text-zinc-400">Packaging charges</span>
              <span className="font-mono tabular-nums">{formatINR(cart.bill.packagingFee)}</span>
            </div>
            {fulfillment === 'DELIVERY' && (
              <div className="flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-400">
                  Delivery fee ({cart.distanceKm.toFixed(1)} km)
                </span>
                <span className="font-mono tabular-nums">
                  {cart.bill.deliveryFee === 0 ? 'Free' : formatINR(cart.bill.deliveryFee)}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-zinc-600 dark:text-zinc-400">Platform fee</span>
              <span className="font-mono tabular-nums">{formatINR(cart.bill.platformFee)}</span>
            </div>
            {(cart.bill.rainFee ?? 0) > 0 && (
              <div className="flex justify-between text-sky-700 dark:text-sky-400">
                <span>Rain surge fee</span>
                <span className="font-mono tabular-nums">{formatINR(cart.bill.rainFee || 0)}</span>
              </div>
            )}
            {(cart.bill.otherCharges ?? 0) > 0 && (
              <div className="flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-400">
                  {cart.bill.otherChargesLabel || 'Other charges'}
                </span>
                <span className="font-mono tabular-nums">{formatINR(cart.bill.otherCharges || 0)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-zinc-600 dark:text-zinc-400">GST</span>
              <span className="font-mono tabular-nums">{formatINR(cart.bill.taxAmount)}</span>
            </div>
            {cart.bill.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-medium">
                <span>Coupon discount</span>
                <span className="font-mono tabular-nums">−{formatINR(cart.bill.discountAmount)}</span>
              </div>
            )}
            {appliedLoyaltyDiscount > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-medium">
                <span>Loyalty points redeemed</span>
                <span className="font-mono tabular-nums">−{formatINR(appliedLoyaltyDiscount)}</span>
              </div>
            )}
            <div className="flex justify-between pt-3 border-t border-zinc-200 dark:border-zinc-800 font-semibold text-base">
              <span>To pay</span>
              <span className="font-mono tabular-nums">{formatINR(estimatedPayable)}</span>
            </div>
          </div>

          {!cart.serviceable && fulfillment === 'DELIVERY' && (
            <p className="text-xs text-red-700 dark:text-red-400">
              Selected location is outside this kitchen’s {cart.restaurant?.deliveryRadiusKm} km delivery zone. Switch to Takeaway or update address.
            </p>
          )}
          {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={
              submitting ||
              (fulfillment === 'DELIVERY' && !cart.serviceable) ||
              (Boolean(user) && paymentMethod === 'DIRECT_UPI' && !directUpiReady)
            }
            className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:bg-zinc-300 dark:disabled:bg-zinc-700 disabled:cursor-not-allowed rounded-lg transition-colors"
          >
            {submitting
              ? paymentMethod === 'COD'
                ? 'Placing order...'
                : 'Preparing payment...'
              : !user
              ? 'Sign in to proceed'
              : paymentMethod === 'COD'
              ? `Place COD Order · ${formatINR(estimatedPayable)}`
              : !directUpiReady
              ? 'UPI setup required in Secrets'
              : `Proceed to Pay · ${formatINR(estimatedPayable)}`}
          </button>
          <p className="text-[11px] text-center text-zinc-500">
            {paymentMethod === 'COD'
              ? 'Please keep exact change ready at delivery handover.'
              : 'No order is created until you pay via UPI and submit your 12-digit UTR.'}
          </p>
        </div>
      </div>
    </form>
  );
}
