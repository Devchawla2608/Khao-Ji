import React, { useEffect, useState } from 'react';
import { LocateFixed, Minus, Plus, Tag, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatINR } from '../lib/api';
import type { Address, Coupon, Order } from '../lib/types';
import { DietMark } from '../components/UI';
import { PlaceAutocompleteInput } from '../components/GoogleMapView';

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

  const [fulfillment, setFulfillment] = useState<'DELIVERY' | 'TAKEAWAY'>('DELIVERY');
  const [couponInput, setCouponInput] = useState('');
  const [availableCoupons, setAvailableCoupons] = useState<Coupon[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [contactless, setContactless] = useState(false);
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'DIRECT_UPI' | 'COD'>('COD');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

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

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!user) {
      toast('Please sign in to place your order.', 'info');
      navigate('/login');
      return;
    }

    if (paymentMethod === 'DIRECT_UPI' && !directUpiReady) {
      setError('Add MERCHANT_UPI_ID and MERCHANT_UPI_NAME in Settings → Secrets to accept Direct UPI payments, or select Cash on Delivery.');
      return;
    }

    let addressPayload: any = undefined;
    if (fulfillment === 'DELIVERY') {
      const saved = savedAddresses.find((a) => a.id === selectedAddressId);
      if (saved) {
        addressPayload = {
          label: saved.label,
          recipientName: saved.recipientName,
          phone: saved.phone,
          fullAddress: `${saved.houseNumber}${saved.apartment ? `, ${saved.apartment}` : ''}, ${saved.street}, ${saved.city} ${saved.pincode}`,
          landmark: saved.landmark,
          deliveryInstructions: addrInstructions || saved.deliveryInstructions,
          lat: saved.location.coordinates[1],
          lng: saved.location.coordinates[0],
        };
      } else {
        if (!addrName.trim() || !/^[6-9]\d{9}$/.test(addrPhone.trim()) || !addrHouse.trim() || !addrStreet.trim()) {
          setError('Enter recipient name, valid 10-digit Indian mobile number, house number, and street.');
          return;
        }
        addressPayload = {
          label: 'Home',
          recipientName: addrName.trim(),
          phone: addrPhone.trim(),
          fullAddress: `${addrHouse.trim()}, ${addrStreet.trim()}, ${location.label}`,
          landmark: addrLandmark.trim(),
          deliveryInstructions: addrInstructions.trim(),
          lat: location.lat,
          lng: location.lng,
        };
      }
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: Order }>('/api/orders/checkout', {
        method: 'POST',
        body: JSON.stringify({
          fulfillmentType: fulfillment,
          paymentMethod,
          contactlessDelivery: contactless,
          useLoyaltyPoints: useLoyaltyPoints && maxLoyaltyDiscount > 0,
          scheduledFor: scheduledFor || undefined,
          address: addressPayload,
        }),
      });
      await Promise.all([refreshCart(), useLoyaltyPoints ? refreshUser() : Promise.resolve()]);
      toast(`Order ${res.order.orderNumber} placed!`, 'success');
      navigate(`/orders/${res.order.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place order.');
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

  return (
    <form
      onSubmit={handlePlaceOrder}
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
            </button>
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

        {/* Payment Method */}
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <p className="text-sm font-semibold">Payment method</p>

          {[
            {
              id: 'DIRECT_UPI' as const,
              title: 'UPI — Scan QR or Pay via UPI ID',
              desc: directUpiReady
                ? `Zero-fee direct transfer to ${health?.upi.merchantId}. After placing your order, scan the QR code and enter your 12-digit UTR for manual verification.`
                : 'Add MERCHANT_UPI_ID and MERCHANT_UPI_NAME in Settings → Secrets to enable direct QR payments.',
              enabled: directUpiReady,
            },
            {
              id: 'COD' as const,
              title: 'Cash on Delivery',
              desc: 'Pay cash or scan the rider’s UPI QR directly upon delivery.',
              enabled: true,
            },
          ].map((m) => (
            <label
              key={m.id}
              className={`flex items-start gap-3 p-3.5 rounded-lg border transition-colors ${
                m.enabled ? 'cursor-pointer' : 'opacity-65 cursor-not-allowed'
              } ${
                paymentMethod === m.id
                  ? 'border-[#D9480F] bg-[#D9480F]/5'
                  : 'border-zinc-200 dark:border-zinc-700'
              }`}
            >
              <input
                type="radio"
                name="paymentMethod"
                disabled={!m.enabled}
                checked={paymentMethod === m.id}
                onChange={() => setPaymentMethod(m.id)}
                className="mt-1 accent-[#D9480F]"
              />
              <div>
                <p className="text-sm font-medium">{m.title}</p>
                <p className="text-xs text-zinc-500 mt-0.5">{m.desc}</p>
              </div>
            </label>
          ))}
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
            <div className="flex justify-between">
              <span className="text-zinc-600 dark:text-zinc-400">GST (5%)</span>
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
          {cart.minOrderShortfall > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Add {formatINR(cart.minOrderShortfall)} more to meet the minimum order amount.
            </p>
          )}
          {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={
              submitting ||
              cart.minOrderShortfall > 0 ||
              (fulfillment === 'DELIVERY' && !cart.serviceable)
            }
            className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:bg-zinc-300 dark:disabled:bg-zinc-700 disabled:cursor-not-allowed rounded-lg transition-colors"
          >
            {submitting
              ? 'Placing order...'
              : user
              ? `Place order · ${formatINR(estimatedPayable)}`
              : 'Sign in to place order'}
          </button>
        </div>
      </div>
    </form>
  );
}
