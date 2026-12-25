import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  LocateFixed,
  Lock,
  Minus,
  Plus,
  RefreshCw,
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
import { loadRazorpayCheckout } from '../lib/razorpay';

interface RazorpayOrderResponse {
  paymentRef: string;
  keyId: string;
  orderId: string;
  amount: number;
  amountRupees: number;
  currency: string;
  mode: 'test' | 'live';
  merchantName: string;
  restaurantName: string;
  prefill: {
    name?: string;
    email?: string;
    contact?: string;
  };
  expiresAt: string;
}

interface UpiIntentResponse {
  paymentRef: string;
  payableAmount: number;
  loyaltyDiscount: number;
  couponCode?: string | null;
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
  gatewayMode: 'razorpay' | 'direct_upi' | 'admin_free';
  qrImageUrl?: string | null;
  upiUri?: string;
  expiresAt?: string;
  autoVerifySupported?: boolean;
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

  // Step 2 (payment-first auto-verified UPI — NO UTR entry required!)
  const [intent, setIntent] = useState<UpiIntentResponse | null>(null);
  const [payStatus, setPayStatus] = useState<'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED'>('PENDING');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [applyingAdminCoupon, setApplyingAdminCoupon] = useState(false);
  const [simulatingPaid, setSimulatingPaid] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(900);
  const [payerUpiId, setPayerUpiId] = useState('');
  const [upiCollectSending, setUpiCollectSending] = useState(false);
  const [upiCollectMsg, setUpiCollectMsg] = useState('');
  const [upiCollectError, setUpiCollectError] = useState('');
  const [launchingRazorpay, setLaunchingRazorpay] = useState(false);
  const [verifyingRazorpay, setVerifyingRazorpay] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const autoSubmittedRef = useRef<string | null>(null);

  // Manual address form for checkout
  const [addrName, setAddrName] = useState(user?.name || '');
  const [addrPhone, setAddrPhone] = useState(user?.phone || '');
  const [addrHouse, setAddrHouse] = useState('');
  const [addrStreet, setAddrStreet] = useState('');
  const [addrLandmark, setAddrLandmark] = useState('');
  const [addrInstructions, setAddrInstructions] = useState('');

  const isAdmin = user?.role === 'SUPER_ADMIN';

  useEffect(() => {
    refreshCart(fulfillment);
  }, [fulfillment, refreshCart]);

  useEffect(() => {
    apiFetch<{ coupons: Coupon[] }>('/api/coupons')
      .then((d) => setAvailableCoupons(d.coupons))
      .catch(() => {});
  }, [user?.id, user?.role]);

  useEffect(() => {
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
  const razorpayReady = Boolean(health?.integrations?.razorpay);
  const razorpayMode = health?.integrations?.razorpayMode || null;
  const gatewayReady = razorpayReady || directUpiReady;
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
    const cleanStreet = addrStreet.trim();
    const labelAlreadyIncluded =
      location.label && cleanStreet.toLowerCase().includes(location.label.toLowerCase());
    const fullAddress = [
      addrHouse.trim(),
      cleanStreet,
      !labelAlreadyIncluded ? location.label : '',
    ]
      .filter(Boolean)
      .join(', ');
    return {
      payload: {
        label: 'Home',
        recipientName: addrName.trim(),
        phone: addrPhone.trim(),
        fullAddress,
        landmark: addrLandmark.trim(),
        deliveryInstructions: addrInstructions.trim(),
        lat: location.lat,
        lng: location.lng,
      },
      error: '',
    };
  };

  const handleDetectGps = async () => {
    if (detectingGps) return;
    setDetectingGps(true);
    setError('');
    try {
      const detected = await detectGpsLocation();
      if (!detected) return;
      // Switch to the manual address form so the user can see and edit their filled location
      setSelectedAddressId('');
      const streetText = detected.street || detected.formattedAddress || detected.label;
      if (streetText) setAddrStreet(streetText);
      if (detected.houseNumber) setAddrHouse(detected.houseNumber);
      if (detected.landmark) setAddrLandmark(detected.landmark);
      if (user) {
        setAddrName((n) => n || user.name || '');
        setAddrPhone((p) => p || user.phone || '');
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const createPaymentIntent = useCallback(async () => {
    const { payload: addressPayload, error: addrErr } = buildAddressPayload();
    if (addrErr) {
      throw new Error(addrErr);
    }
    const res = await apiFetch<UpiIntentResponse>('/api/payments/upi-intent', {
      method: 'POST',
      body: JSON.stringify({
        fulfillmentType: fulfillment,
        useLoyaltyPoints: useLoyaltyPoints && maxLoyaltyDiscount > 0,
        address: addressPayload,
      }),
    });
    autoSubmittedRef.current = null;
    setIntent(res);
    setUpiCollectMsg('');
    setUpiCollectError('');
    setPayStatus(res.gatewayMode === 'admin_free' ? 'PAID' : 'PENDING');
    if (res.expiresAt) {
      setSecondsLeft(Math.max(0, Math.floor((new Date(res.expiresAt).getTime() - Date.now()) / 1000)));
    } else {
      setSecondsLeft(900);
    }
    return res;
  }, [fulfillment, useLoyaltyPoints, maxLoyaltyDiscount, selectedAddressId, savedAddresses, addrName, addrPhone, addrHouse, addrStreet, addrLandmark, addrInstructions, location]);

  // Complete order automatically after server confirms payment OR Admin ₹0 coupon is active
  const finalizeOrder = useCallback(
    async (activeIntent: UpiIntentResponse, methodOverride?: 'DIRECT_UPI' | 'ADMIN_COUPON') => {
      const { payload: addressPayload, error: addrErr } = buildAddressPayload();
      if (addrErr) {
        setError(addrErr);
        return;
      }
      setSubmitting(true);
      setError('');
      try {
        const method =
          methodOverride ||
          (activeIntent.gatewayMode === 'admin_free' || activeIntent.payableAmount === 0
            ? 'ADMIN_COUPON'
            : 'DIRECT_UPI');
        const res = await apiFetch<{ order: Order }>('/api/orders/checkout', {
          method: 'POST',
          body: JSON.stringify({
            fulfillmentType: fulfillment,
            paymentMethod: method,
            paymentRef: activeIntent.paymentRef,
            contactlessDelivery: contactless,
            useLoyaltyPoints: useLoyaltyPoints && maxLoyaltyDiscount > 0,
            scheduledFor: scheduledFor || undefined,
            address: addressPayload,
          }),
        });
        await Promise.all([refreshCart(), useLoyaltyPoints ? refreshUser() : Promise.resolve()]);
        toast(
          method === 'ADMIN_COUPON'
            ? `Admin order ${res.order.orderNumber} confirmed (₹0)!`
            : `Payment verified! Order ${res.order.orderNumber} confirmed.`,
          'success'
        );
        navigate(`/orders/${res.order.id}`);
      } catch (err) {
        autoSubmittedRef.current = null;
        setError(err instanceof Error ? err.message : 'Unable to place order after payment.');
      } finally {
        setSubmitting(false);
      }
    },
    [fulfillment, contactless, useLoyaltyPoints, maxLoyaltyDiscount, scheduledFor, refreshCart, refreshUser, toast, navigate, selectedAddressId, savedAddresses, addrName, addrPhone, addrHouse, addrStreet, addrLandmark, addrInstructions, location]
  );

  // Automatic status polling while on Step 2 waiting for UPI payment confirmation (also syncs webhook-confirmed orders)
  useEffect(() => {
    if (step !== 'payment' || !intent || intent.gatewayMode === 'admin_free' || payStatus !== 'PENDING' || verifyingRazorpay) {
      return;
    }
    let cancelled = false;
    const pollStatus = async () => {
      try {
        const statusRes = await apiFetch<{
          status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
          gatewayPaymentId?: string | null;
          orderId?: string | null;
          failureReason?: string | null;
        }>(`/api/payments/status/${encodeURIComponent(intent.paymentRef)}`);
        if (cancelled) return;
        setPayStatus(statusRes.status);
        if (statusRes.status === 'FAILED' && statusRes.failureReason) {
          setError(statusRes.failureReason);
        }
        if (statusRes.status === 'PAID' && autoSubmittedRef.current !== intent.paymentRef) {
          autoSubmittedRef.current = intent.paymentRef;
          if (statusRes.orderId) {
            await Promise.all([refreshCart(), useLoyaltyPoints ? refreshUser() : Promise.resolve()]);
            toast('Payment verified! Your order is confirmed.', 'success');
            navigate(`/orders/${statusRes.orderId}`);
          } else {
            await finalizeOrder(intent, 'DIRECT_UPI');
          }
        }
      } catch {
        // retry on next interval
      }
    };
    const interval = setInterval(pollStatus, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [step, intent, payStatus, verifyingRazorpay, finalizeOrder, refreshCart, refreshUser, useLoyaltyPoints, toast, navigate]);

  // Countdown timer for QR expiry
  useEffect(() => {
    if (step !== 'payment' || !intent || intent.gatewayMode === 'admin_free' || payStatus !== 'PENDING') {
      return;
    }
    const timer = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [step, intent, payStatus]);

  // Step 1: Validate everything server-side and open the payment screen (NO order created yet!)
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

    const canProceedWithoutGateway = isAdmin && estimatedPayable === 0;
    if (!gatewayReady && !canProceedWithoutGateway) {
      setError(
        'Payment gateway is not configured yet. Add RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (for auto-verified QR) or MERCHANT_UPI_ID in Settings → Secrets.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await createPaymentIntent();
      setStep('payment');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start UPI payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenRazorpayCheckout = useCallback(
    async (activePaymentRef?: string) => {
      const { payload: addressPayload, error: addrErr } = buildAddressPayload();
      if (addrErr) {
        setError(addrErr);
        return;
      }

      setLaunchingRazorpay(true);
      setError('');
      try {
        const sdkLoaded = await loadRazorpayCheckout();
        if (!sdkLoaded || !window.Razorpay) {
          throw new Error('Could not load Razorpay Checkout. Check your internet connection and try again.');
        }

        const rzpOrder = await apiFetch<RazorpayOrderResponse>('/api/payments/razorpay/order', {
          method: 'POST',
          body: JSON.stringify({
            paymentRef: activePaymentRef || intent?.paymentRef,
            fulfillmentType: fulfillment,
            useLoyaltyPoints: useLoyaltyPoints && maxLoyaltyDiscount > 0,
            contactlessDelivery: contactless,
            scheduledFor: scheduledFor || undefined,
            address: addressPayload,
          }),
        });

        // Ensure Step 2 intent metadata matches the active Razorpay session
        setIntent((prev) =>
          prev
            ? { ...prev, paymentRef: rzpOrder.paymentRef, gatewayMode: 'razorpay' }
            : {
                paymentRef: rzpOrder.paymentRef,
                payableAmount: rzpOrder.amountRupees,
                loyaltyDiscount: appliedLoyaltyDiscount,
                couponCode: cart.couponCode,
                bill: cart.bill,
                merchantId: health?.upi?.merchantId || '',
                merchantName: rzpOrder.merchantName,
                restaurantName: rzpOrder.restaurantName,
                gatewayMode: 'razorpay',
                expiresAt: rzpOrder.expiresAt,
                autoVerifySupported: true,
              }
        );
        setPayStatus('PENDING');

        const trimmedVpa = payerUpiId.trim();
        const hasValidVpa = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(trimmedVpa);

        const rzp = new window.Razorpay({
          key: rzpOrder.keyId,
          amount: rzpOrder.amount,
          currency: rzpOrder.currency,
          name: rzpOrder.merchantName || 'Khao Ji',
          description: `Order from ${rzpOrder.restaurantName} (${rzpOrder.paymentRef})`,
          order_id: rzpOrder.orderId,
          prefill: {
            ...rzpOrder.prefill,
            ...(hasValidVpa ? { vpa: trimmedVpa } : {}),
          },
          notes: {
            paymentRef: rzpOrder.paymentRef,
            mode: rzpOrder.mode,
          },
          theme: {
            color: '#D9480F',
          },
          method: {
            upi: true,
            card: false,
            netbanking: false,
            wallet: false,
            emi: false,
            paylater: false,
          },
          config: {
            display: {
              blocks: {
                upi_all: {
                  name: 'Pay using UPI ID or QR',
                  instruments: [
                    {
                      method: 'upi',
                      flows: ['collect', 'intent', 'qr'],
                    },
                  ],
                },
              },
              sequence: ['block.upi_all'],
              preferences: {
                show_default_blocks: false,
              },
            },
          },
          modal: {
            backdropclose: false,
            escape: true,
            ondismiss: () => {
              setLaunchingRazorpay(false);
              toast('Payment cancelled — your order has not been placed.', 'info');
            },
          },
          handler: async (response) => {
            setLaunchingRazorpay(false);
            setVerifyingRazorpay(true);
            setError('');
            try {
              const verifyRes = await apiFetch<{
                verified: boolean;
                order?: Order;
                requiresOrderSubmit?: boolean;
              }>('/api/payments/razorpay/verify', {
                method: 'POST',
                body: JSON.stringify({
                  paymentRef: rzpOrder.paymentRef,
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              });

              if (!verifyRes.verified) {
                throw new Error('Payment verification failed. Please do not retry if money was debited — check status.');
              }

              autoSubmittedRef.current = rzpOrder.paymentRef;
              setPayStatus('PAID');

              if (verifyRes.order) {
                await Promise.all([refreshCart(), useLoyaltyPoints ? refreshUser() : Promise.resolve()]);
                toast(
                  `Payment verified! Order ${verifyRes.order.orderNumber} confirmed.`,
                  'success'
                );
                navigate(`/orders/${verifyRes.order.id}`);
              } else {
                const fallbackOrder = await apiFetch<{ order: Order }>('/api/orders/checkout', {
                  method: 'POST',
                  body: JSON.stringify({
                    fulfillmentType: fulfillment,
                    paymentMethod: 'RAZORPAY_UPI',
                    paymentRef: rzpOrder.paymentRef,
                    contactlessDelivery: contactless,
                    useLoyaltyPoints: useLoyaltyPoints && maxLoyaltyDiscount > 0,
                    scheduledFor: scheduledFor || undefined,
                    address: addressPayload,
                  }),
                });
                await Promise.all([refreshCart(), useLoyaltyPoints ? refreshUser() : Promise.resolve()]);
                toast(`Payment verified! Order ${fallbackOrder.order.orderNumber} confirmed.`, 'success');
                navigate(`/orders/${fallbackOrder.order.id}`);
              }
            } catch (err) {
              setPayStatus('PENDING');
              setError(
                err instanceof Error
                  ? err.message
                  : 'Unable to verify payment signature. Order was not confirmed.'
              );
            } finally {
              setVerifyingRazorpay(false);
            }
          },
        });

        rzp.on('payment.failed', (resp) => {
          setLaunchingRazorpay(false);
          setPayStatus('FAILED');
          const desc =
            resp?.error?.description ||
            'Payment failed or was declined by your UPI app. Your order was not confirmed.';
          setError(desc);
          toast('Payment failed — please retry.', 'error');
        });

        rzp.open();
      } catch (err) {
        setLaunchingRazorpay(false);
        setError(err instanceof Error ? err.message : 'Unable to launch Razorpay Checkout.');
      }
    },
    [
      intent?.paymentRef,
      fulfillment,
      useLoyaltyPoints,
      maxLoyaltyDiscount,
      contactless,
      scheduledFor,
      appliedLoyaltyDiscount,
      cart.couponCode,
      cart.bill,
      health?.upi?.merchantId,
      refreshCart,
      refreshUser,
      toast,
      navigate,
      selectedAddressId,
      savedAddresses,
      addrName,
      addrPhone,
      addrHouse,
      addrStreet,
      addrLandmark,
      addrInstructions,
      location,
      payerUpiId,
    ]
  );

  const handleManualCheckStatus = async () => {
    if (!intent) return;
    setCheckingStatus(true);
    setError('');
    try {
      const statusRes = await apiFetch<{
        status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
        orderId?: string | null;
      }>(`/api/payments/status/${encodeURIComponent(intent.paymentRef)}`);
      setPayStatus(statusRes.status);
      if (statusRes.status === 'PAID' && autoSubmittedRef.current !== intent.paymentRef) {
        autoSubmittedRef.current = intent.paymentRef;
        if (statusRes.orderId) {
          await Promise.all([refreshCart(), useLoyaltyPoints ? refreshUser() : Promise.resolve()]);
          toast('Payment verified! Your order is confirmed.', 'success');
          navigate(`/orders/${statusRes.orderId}`);
        } else {
          await finalizeOrder(intent, 'DIRECT_UPI');
        }
      } else if (statusRes.status === 'PENDING') {
        toast('Still waiting for bank/gateway confirmation.', 'info');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check payment status.');
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleSendUpiCollect = async () => {
    if (!intent) return;
    const cleanVpa = payerUpiId.trim();
    if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(cleanVpa)) {
      setUpiCollectError('Enter a valid UPI ID (e.g. yourname@okaxis, 9876543210@ybl).');
      setUpiCollectMsg('');
      return;
    }
    setUpiCollectSending(true);
    setUpiCollectError('');
    setUpiCollectMsg('');
    try {
      const res = await apiFetch<{
        ok: boolean;
        mode: 'razorpay_collect' | 'qr_fallback' | 'saved';
        message: string;
      }>('/api/payments/upi-collect', {
        method: 'POST',
        body: JSON.stringify({ paymentRef: intent.paymentRef, upiId: cleanVpa }),
      });
      setUpiCollectMsg(res.message);
      toast(
        res.mode === 'razorpay_collect'
          ? `Collect request sent to ${cleanVpa}`
          : `UPI ID ${cleanVpa} saved`,
        res.mode === 'razorpay_collect' ? 'success' : 'info'
      );
    } catch (err) {
      setUpiCollectError(err instanceof Error ? err.message : 'Unable to send UPI request.');
    } finally {
      setUpiCollectSending(false);
    }
  };

  const handleApplyAdminCouponOnPayment = async () => {
    setApplyingAdminCoupon(true);
    setError('');
    try {
      await apiFetch('/api/cart/coupon', {
        method: 'POST',
        body: JSON.stringify({ code: 'ADMIN100' }),
      });
      await refreshCart(fulfillment);
      await createPaymentIntent();
      toast('ADMIN100 applied — order total is now ₹0!', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply ADMIN100 coupon.');
    } finally {
      setApplyingAdminCoupon(false);
    }
  };

  const handleRemoveAdminCouponOnPayment = async () => {
    setApplyingAdminCoupon(true);
    setError('');
    try {
      await apiFetch('/api/cart/coupon', { method: 'DELETE' });
      await refreshCart(fulfillment);
      await createPaymentIntent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove coupon.');
    } finally {
      setApplyingAdminCoupon(false);
    }
  };

  const handleAdminSimulatePaid = async () => {
    if (!intent) return;
    setSimulatingPaid(true);
    setError('');
    try {
      await apiFetch('/api/payments/admin-confirm', {
        method: 'POST',
        body: JSON.stringify({ paymentRef: intent.paymentRef }),
      });
      setPayStatus('PAID');
      if (autoSubmittedRef.current !== intent.paymentRef) {
        autoSubmittedRef.current = intent.paymentRef;
        await finalizeOrder(intent, 'DIRECT_UPI');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm test payment.');
    } finally {
      setSimulatingPaid(false);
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
  // STEP 2: AUTO-VERIFIED PAYMENT SCREEN (NO UTR INPUT) + ADMIN100 COUPON
  // =========================================================================
  if (step === 'payment' && intent) {
    const isAdminFree = intent.gatewayMode === 'admin_free' || intent.payableAmount === 0;
    const upiUri =
      intent.upiUri ||
      (intent.merchantId
        ? buildUpiUri({
            merchantId: intent.merchantId,
            merchantName: intent.merchantName,
            amount: intent.payableAmount,
            note: intent.paymentRef,
          })
        : '');
    const mins = Math.floor(secondsLeft / 60);
    const secs = String(secondsLeft % 60).padStart(2, '0');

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
            <Lock className="w-3.5 h-3.5" /> 2. Payment
          </span>
          <span className="text-zinc-300 dark:text-zinc-700">—</span>
          <span className={payStatus === 'PAID' ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-zinc-400'}>
            3. Order Confirmed
          </span>
        </div>

        <div className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <div>
              <h1 className="font-display text-2xl font-bold">
                {isAdminFree ? 'Admin Free Checkout' : 'Scan & Pay via UPI'}
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                {intent.restaurantName} · Ref:{' '}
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

          {/* Exclusive Admin Coupon Panel on Payment Page */}
          {isAdmin && (
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#D9480F]" />
                  Admin Coupon — <span className="font-mono">ADMIN100</span>
                </p>
                <p className="text-[11px] text-zinc-500">
                  Super Admin exclusive: waives subtotal, delivery, packaging, platform fees, and GST so you can place test orders at ₹0.
                </p>
              </div>
              {intent.couponCode === 'ADMIN100' || isAdminFree ? (
                <button
                  type="button"
                  disabled={applyingAdminCoupon || !gatewayReady}
                  onClick={handleRemoveAdminCouponOnPayment}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  {applyingAdminCoupon ? 'Updating…' : 'Remove ADMIN100'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={applyingAdminCoupon}
                  onClick={handleApplyAdminCouponOnPayment}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 disabled:opacity-60 rounded-lg whitespace-nowrap"
                >
                  <Tag className="w-3.5 h-3.5" />
                  {applyingAdminCoupon ? 'Applying…' : 'Apply ADMIN100 (₹0)'}
                </button>
              )}
            </div>
          )}

          {/* Free Admin Order Ready View */}
          {isAdminFree ? (
            <div className="p-6 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-center space-y-4">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="space-y-1">
                <p className="font-display text-lg font-semibold text-emerald-950 dark:text-emerald-100">
                  100% waived with {intent.couponCode || 'ADMIN100'}
                </p>
                <p className="text-xs text-emerald-800/80 dark:text-emerald-200/80">
                  No QR payment required. Click below to confirm your order immediately as paid (₹0).
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => finalizeOrder(intent, 'ADMIN_COUPON')}
                className="px-6 py-3 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg transition-colors"
              >
                {submitting ? 'Placing Order…' : 'Place Free Admin Order · ₹0'}
              </button>
            </div>
          ) : verifyingRazorpay ? (
            <div className="p-8 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-center space-y-2.5">
              <Loader2 className="w-9 h-9 text-[#D9480F] animate-spin mx-auto" />
              <p className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                Verifying your payment securely…
              </p>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Confirming Razorpay signature on our server before placing your order. Please keep this tab open.
              </p>
            </div>
          ) : payStatus === 'PAID' ? (
            <div className="p-6 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <p className="font-display text-lg font-semibold text-emerald-950 dark:text-emerald-100">
                Payment verified automatically!
              </p>
              <p className="text-xs text-emerald-800/80 dark:text-emerald-200/80 inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {submitting ? 'Placing your order and opening live tracking…' : 'Redirecting…'}
              </p>
            </div>
          ) : (
            <>
              {/* Primary Razorpay Checkout (UPI) Panel when Razorpay keys are configured */}
              {razorpayReady && (
                <div className="p-5 rounded-xl bg-gradient-to-br from-[#D9480F]/5 via-white to-orange-50/60 dark:from-[#D9480F]/15 dark:via-zinc-950 dark:to-zinc-900 border border-[#D9480F]/30 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex flex-wrap items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Razorpay Checkout — UPI</span>
                        {razorpayMode === 'test' && (
                          <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                            Test Mode
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        Opens the secure Razorpay payment sheet for UPI. Your order is confirmed only after server-side signature verification.
                      </p>
                    </div>
                  </div>

                  {razorpayMode === 'test' && (
                    <div className="px-3 py-2 rounded-lg bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200">
                      <strong>Test UPI IDs:</strong> use <span className="font-mono font-semibold">success@razorpay</span> to simulate a verified payment or <span className="font-mono font-semibold">failure@razorpay</span> to test failure handling.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={launchingRazorpay || verifyingRazorpay || submitting}
                      onClick={() => handleOpenRazorpayCheckout(intent.paymentRef)}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg transition-colors shadow-sm"
                    >
                      {launchingRazorpay ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Opening Razorpay…
                        </>
                      ) : (
                        <>
                          <Lock className="w-4 h-4" />
                          Pay {formatINR(intent.payableAmount)} via Razorpay UPI
                        </>
                      )}
                    </button>
                    {payStatus === 'FAILED' && (
                      <span className="text-xs font-medium text-red-700 dark:text-red-400">
                        Previous attempt failed — click to retry.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Auto-verification status strip */}
              <div
                className={`p-3.5 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  payStatus === 'EXPIRED'
                    ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {payStatus === 'EXPIRED' ? (
                    <Clock className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  ) : (
                    <Loader2 className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400 animate-spin" />
                  )}
                  <span>
                    {payStatus === 'EXPIRED' ? (
                      'This payment QR expired. Generate a fresh QR to continue.'
                    ) : intent.gatewayMode === 'razorpay' ? (
                      <>
                        <strong>Waiting for automatic confirmation…</strong> No transaction number needed — once you pay via any UPI app, your order proceeds automatically.
                      </>
                    ) : (
                      <>
                        <strong>Waiting for payment confirmation…</strong> No UTR input needed. For instant bank auto-detection, add <span className="font-mono">RAZORPAY_KEY_ID</span> &amp; <span className="font-mono">RAZORPAY_KEY_SECRET</span> in Settings → Secrets.
                      </>
                    )}
                  </span>
                </div>
                {payStatus === 'PENDING' && (
                  <span className="font-mono text-xs font-semibold whitespace-nowrap shrink-0">
                    {mins}:{secs}
                  </span>
                )}
              </div>

              {(intent.qrImageUrl || intent.merchantId) && (
              <div className="flex flex-col sm:flex-row gap-6 items-center sm:items-start">
                <UpiQrPreview
                  merchantId={intent.merchantId}
                  merchantName={intent.merchantName}
                  amount={intent.payableAmount}
                  note={intent.paymentRef}
                  size={200}
                  qrImageUrl={intent.qrImageUrl}
                />

                <div className="flex-1 w-full space-y-4 min-w-0">
                  {intent.gatewayMode === 'razorpay' ? (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        Dynamic single-use UPI QR
                      </p>
                      <p className="text-xs text-zinc-500">
                        Scan with Google Pay, PhonePe, Paytm, BHIM, or any UPI app. We detect the payment automatically via webhook &amp; live status check — do not close this tab.
                      </p>
                    </div>
                  ) : (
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
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    {upiUri && (
                      <a
                        href={upiUri}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#D9480F] border border-[#D9480F] rounded-lg hover:bg-[#D9480F]/5 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open in UPI app
                      </a>
                    )}
                    {payStatus === 'EXPIRED' ? (
                      <button
                        type="button"
                        onClick={() => createPaymentIntent().catch((err) => setError(err.message))}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Generate fresh QR
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={checkingStatus}
                        onClick={handleManualCheckStatus}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                        {checkingStatus ? 'Checking…' : 'Check status now'}
                      </button>
                    )}
                  </div>

                  {isAdmin && intent.gatewayMode === 'direct_upi' && payStatus === 'PENDING' && (
                    <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800">
                      <button
                        type="button"
                        disabled={simulatingPaid || submitting}
                        onClick={handleAdminSimulatePaid}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-60"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {simulatingPaid ? 'Confirming…' : 'Admin test: Mark payment verified'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* Always-visible Pay via Customer UPI ID (Razorpay Collect / VPA input + Checkout prefill) */}
              {payStatus === 'PENDING' && (
                <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="payer-upi-id"
                      className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                    >
                      Or pay using your UPI ID
                    </label>
                    {!(intent.qrImageUrl || intent.merchantId) && (
                      <button
                        type="button"
                        disabled={checkingStatus}
                        onClick={handleManualCheckStatus}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3 h-3 ${checkingStatus ? 'animate-spin' : ''}`} />
                        {checkingStatus ? 'Checking…' : 'Check status'}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="payer-upi-id"
                      type="text"
                      value={payerUpiId}
                      onChange={(e) => {
                        setPayerUpiId(e.target.value);
                        if (upiCollectError) setUpiCollectError('');
                      }}
                      placeholder={
                        razorpayReady && razorpayMode === 'test'
                          ? 'success@razorpay (or yourname@okaxis, @ybl)'
                          : 'yourname@okaxis (or @ybl, @paytm, @ibl)'
                      }
                      autoComplete="off"
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                    />
                    <button
                      type="button"
                      disabled={upiCollectSending || !payerUpiId.trim()}
                      onClick={handleSendUpiCollect}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:bg-zinc-300 dark:disabled:bg-zinc-700 disabled:cursor-not-allowed rounded-lg whitespace-nowrap shrink-0 transition-colors"
                    >
                      {upiCollectSending ? 'Sending…' : 'Send UPI request'}
                    </button>
                  </div>
                  {upiCollectError && (
                    <p className="text-[11px] text-red-700 dark:text-red-400">{upiCollectError}</p>
                  )}
                  {upiCollectMsg && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      {upiCollectMsg}
                    </p>
                  )}
                  <p className="text-[11px] text-zinc-500">
                    Enter your UPI ID to send a collect request directly to Google Pay, PhonePe, Paytm, or BHIM — or click <strong>Pay via Razorpay UPI</strong> above with your UPI ID prefilled.
                  </p>
                </div>
              )}
            </>
          )}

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
            <p className="text-[11px] text-zinc-500">
              {isAdminFree
                ? 'Admin ₹0 checkout bypasses QR payment.'
                : 'Proceeds automatically as soon as payment is confirmed.'}
            </p>
          </div>
        </div>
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
                disabled={detectingGps}
                onClick={handleDetectGps}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9480F] hover:underline disabled:opacity-60"
              >
                {detectingGps ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5" />
                )}
                {detectingGps ? 'Detecting…' : 'Detect GPS'}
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
                  externalValue={addrStreet}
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
                ? gatewayReady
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
              <p className="text-sm font-medium flex flex-wrap items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#D9480F]" />
                <span>{razorpayReady ? 'UPI via Razorpay Checkout' : 'UPI — Scan QR or Pay via UPI ID'}</span>
                {razorpayReady && razorpayMode === 'test' && (
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                    Test Mode
                  </span>
                )}
              </p>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                {razorpayReady
                  ? 'Pay securely with Razorpay UPI Checkout or dynamic QR — verified automatically on our server before confirming your order.'
                  : directUpiReady
                  ? `Pay securely to ${health?.upi.merchantId} on the next step — no UTR input required.`
                  : isAdmin
                  ? 'Add RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (recommended) or MERCHANT_UPI_ID in Secrets, or apply ADMIN100 to test at ₹0.'
                  : 'Payment gateway is not configured yet. Add RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET or MERCHANT_UPI_ID in Settings → Secrets.'}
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

            {!cart.couponCode && (availableCoupons.length > 0 || isAdmin) && (
              <div className="flex flex-wrap gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => applyCoupon('ADMIN100')}
                    className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    Use ADMIN100 (₹0)
                  </button>
                )}
                {availableCoupons
                  .filter((c) => c.code !== 'ADMIN100')
                  .slice(0, 3)
                  .map((c) => (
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
              (Boolean(user) && paymentMethod === 'DIRECT_UPI' && !gatewayReady && !(isAdmin && estimatedPayable === 0))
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
              : isAdmin && estimatedPayable === 0
              ? 'Proceed to Free Admin Order · ₹0'
              : !gatewayReady
              ? 'Payment setup required in Secrets'
              : `Proceed to Pay · ${formatINR(estimatedPayable)}`}
          </button>
          <p className="text-[11px] text-center text-zinc-500">
            {paymentMethod === 'COD'
              ? 'Please keep exact change ready at delivery handover.'
              : isAdmin && estimatedPayable === 0
              ? 'Admin coupon applied — complete order at ₹0 without scanning QR.'
              : 'Payment is verified automatically once completed — no UTR number needed.'}
          </p>
        </div>
      </div>
    </form>
  );
}
