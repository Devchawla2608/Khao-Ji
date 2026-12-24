import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Save, Settings, Star, UserCheck } from 'lucide-react';
import { apiFetch, formatDateIST, formatINR } from '../lib/api';

interface RestaurantAnalyticsData {
  totalOrders: number;
  todayOrders: number;
  pendingOrders: number;
  acceptedOrders: number;
  preparingOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  rejectedOrders: number;
  grossRevenue: number;
  commissionPercent: number;
  commissionDeduction: number;
  refundDeductions: number;
  netEarnings: number;
  averageRating: number;
  reviewCount: number;
  bestsellers: { name: string; qty: number; revenue: number }[];
  recentReviews: { restaurantRating: number; comment: string; createdAt: string }[];
}

interface RestaurantMetaData {
  approvalStatus: string;
  approvalRemarks: string;
  fssaiLicense: string;
  gstNumber: string;
  holidayDates: string[];
  temporaryClosureNote: string;
}

export function RestaurantAnalyticsPanel({
  restaurantId,
  toast,
}: {
  restaurantId: string;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [analytics, setAnalytics] = useState<RestaurantAnalyticsData | null>(null);
  const [meta, setMeta] = useState<RestaurantMetaData | null>(null);

  const load = useCallback(async () => {
    if (!restaurantId) return;
    try {
      const res = await apiFetch<{ analytics: RestaurantAnalyticsData; meta: RestaurantMetaData }>(
        `/api/restaurant/${restaurantId}/analytics`
      );
      setAnalytics(res.analytics);
      setMeta(res.meta);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load analytics', 'error');
    }
  }, [restaurantId, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!analytics) {
    return <p className="text-sm text-zinc-500 py-8 text-center">Loading kitchen analytics…</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold inline-flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-[#D9480F]" />
          Kitchen Performance &amp; Financials
        </h2>
        {meta && (
          <span className="text-[11px] font-medium px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900">
            Approval Status: <strong>{meta.approvalStatus}</strong>
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['Gross Revenue', formatINR(analytics.grossRevenue), `${analytics.totalOrders} total orders`],
          ['Commission', `-${formatINR(analytics.commissionDeduction)}`, `${analytics.commissionPercent}% rate`],
          ['Refunds Deducted', `-${formatINR(analytics.refundDeductions)}`, 'Cancelled / refunded'],
          ['Net Earnings', formatINR(analytics.netEarnings), 'Before payouts'],
          ['Today Orders', String(analytics.todayOrders), `${analytics.pendingOrders} pending`],
          ['Preparing / Ready', String(analytics.preparingOrders), `${analytics.acceptedOrders} accepted`],
          ['Completed', String(analytics.completedOrders), `${analytics.cancelledOrders + analytics.rejectedOrders} cancelled/rej`],
          ['Avg Rating', analytics.reviewCount > 0 ? `${analytics.averageRating} ★` : 'No ratings', `${analytics.reviewCount} reviews`],
        ].map(([label, val, sub]) => (
          <div key={label} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <p className="text-xs text-zinc-500">{label}</p>
            <p className="mt-1 font-mono tabular-nums text-xl font-bold">{val}</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">{sub}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <h3 className="font-semibold text-sm">Bestselling Dishes</h3>
          {analytics.bestsellers.length === 0 ? (
            <p className="text-xs text-zinc-500">No orders recorded yet.</p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {analytics.bestsellers.map((d) => (
                <div key={d.name} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium">{d.name}</span>
                  <span className="font-mono text-zinc-500">
                    {d.qty} sold · {formatINR(d.revenue)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <h3 className="font-semibold text-sm">Recent Customer Reviews</h3>
          {analytics.recentReviews.length === 0 ? (
            <p className="text-xs text-zinc-500">No customer reviews yet.</p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {analytics.recentReviews.map((r, i) => (
                <div key={i} className="py-2 space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                      <Star className="w-3 h-3 fill-current" /> {r.restaurantRating}/5
                    </span>
                    <span className="text-zinc-400">{formatDateIST(r.createdAt)}</span>
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-400">{r.comment || 'Rated without comment.'}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RestaurantSettingsPanel({
  restaurantId,
  initialPrep,
  initialMinOrder,
  initialRadius,
  initialPackaging,
  initialPhone,
  initialOffer,
  toast,
}: {
  restaurantId: string;
  initialPrep: number;
  initialMinOrder: number;
  initialRadius: number;
  initialPackaging: number;
  initialPhone: string;
  initialOffer: string;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [avgPrepTimeMins, setAvgPrepTimeMins] = useState(String(initialPrep));
  const [minOrderAmount, setMinOrderAmount] = useState(String(initialMinOrder));
  const [deliveryRadiusKm, setDeliveryRadiusKm] = useState(String(initialRadius));
  const [packagingFee, setPackagingFee] = useState(String(initialPackaging));
  const [contactPhone, setContactPhone] = useState(initialPhone);
  const [offerBanner, setOfferBanner] = useState(initialOffer);
  const [holidayDates, setHolidayDates] = useState('');
  const [temporaryClosureNote, setTemporaryClosureNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/restaurant/${restaurantId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          avgPrepTimeMins: Number(avgPrepTimeMins) || 25,
          minOrderAmount: Number(minOrderAmount) || 0,
          deliveryRadiusKm: Number(deliveryRadiusKm) || 6,
          packagingFee: Number(packagingFee) || 0,
          ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
          offerBanner: offerBanner.trim(),
          holidayDates: holidayDates
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          temporaryClosureNote: temporaryClosureNote.trim(),
        }),
      });
      toast('Kitchen settings saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4 max-w-2xl"
    >
      <h2 className="font-display text-lg font-semibold inline-flex items-center gap-2">
        <Settings className="w-5 h-5 text-[#D9480F]" />
        Kitchen Settings &amp; Holiday Schedule
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-zinc-500">Avg Preparation Time (mins)</span>
          <input
            type="number"
            min={5}
            max={180}
            value={avgPrepTimeMins}
            onChange={(e) => setAvgPrepTimeMins(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
        </label>
        <label className="space-y-1">
          <span className="text-zinc-500">Minimum Order Amount (₹)</span>
          <input
            type="number"
            min={0}
            max={5000}
            value={minOrderAmount}
            onChange={(e) => setMinOrderAmount(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
        </label>
        <label className="space-y-1">
          <span className="text-zinc-500">Delivery Radius (km)</span>
          <input
            type="number"
            min={1}
            max={30}
            value={deliveryRadiusKm}
            onChange={(e) => setDeliveryRadiusKm(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
        </label>
        <label className="space-y-1">
          <span className="text-zinc-500">Packaging Fee (₹)</span>
          <input
            type="number"
            min={0}
            max={200}
            value={packagingFee}
            onChange={(e) => setPackagingFee(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
        </label>
        <label className="space-y-1">
          <span className="text-zinc-500">Contact Mobile (10 digits)</span>
          <input
            type="tel"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
        </label>
        <label className="space-y-1">
          <span className="text-zinc-500">Store Offer Banner</span>
          <input
            type="text"
            value={offerBanner}
            onChange={(e) => setOfferBanner(e.target.value)}
            placeholder="e.g., 20% off orders above ₹299"
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          />
        </label>
      </div>
      <label className="block space-y-1 text-xs">
        <span className="text-zinc-500">Holiday Closure Dates (comma-separated YYYY-MM-DD)</span>
        <input
          type="text"
          value={holidayDates}
          onChange={(e) => setHolidayDates(e.target.value)}
          placeholder="2026-11-01, 2026-01-26"
          className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
      </label>
      <label className="block space-y-1 text-xs">
        <span className="text-zinc-500">Temporary Closure Note (shown when paused)</span>
        <input
          type="text"
          value={temporaryClosureNote}
          onChange={(e) => setTemporaryClosureNote(e.target.value)}
          placeholder="e.g., Reopening tomorrow at 10 AM"
          className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
      </label>
      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg disabled:opacity-60"
      >
        <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Settings'}
      </button>
    </form>
  );
}

export function DeliveryProfilePanel({
  toast,
}: {
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [vehicleType, setVehicleType] = useState<'BIKE' | 'SCOOTER' | 'EV' | 'CYCLE'>('BIKE');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [area, setArea] = useState('');
  const [drivingLicenseNumber, setDrivingLicenseNumber] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [bankAccountMasked, setBankAccountMasked] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [residentialAddress, setResidentialAddress] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ profile: any }>('/api/delivery/profile')
      .then((res) => {
        const p = res.profile || {};
        setDrivingLicenseNumber(p.drivingLicenseNumber || '');
        setPanNumber(p.panNumber || '');
        setBankAccountMasked(p.bankAccountMasked || '');
        setIfscCode(p.ifscCode || '');
        setEmergencyContact(p.emergencyContact || '');
        setResidentialAddress(p.residentialAddress || '');
        setCity(p.city || '');
        setPincode(p.pincode || '');
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/delivery/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          vehicleType,
          ...(vehicleNumber.trim() ? { vehicleNumber: vehicleNumber.trim() } : {}),
          ...(area.trim() ? { area: area.trim() } : {}),
          drivingLicenseNumber: drivingLicenseNumber.trim(),
          panNumber: panNumber.trim(),
          bankAccountMasked: bankAccountMasked.trim(),
          ifscCode: ifscCode.trim(),
          emergencyContact: emergencyContact.trim(),
          residentialAddress: residentialAddress.trim(),
          city: city.trim(),
          ...(pincode.trim() ? { pincode: pincode.trim() } : {}),
        }),
      });
      toast('Partner profile & vehicle details updated', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4 max-w-2xl"
    >
      <h2 className="font-display text-lg font-semibold inline-flex items-center gap-2">
        <UserCheck className="w-5 h-5 text-[#D9480F]" />
        Vehicle, Documents &amp; Bank Details
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-zinc-500">Vehicle Type</span>
          <select
            value={vehicleType}
            onChange={(e) => setVehicleType(e.target.value as any)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          >
            <option value="BIKE">Bike</option>
            <option value="SCOOTER">Scooter</option>
            <option value="EV">Electric Vehicle</option>
            <option value="CYCLE">Cycle</option>
          </select>
        </label>
        <input
          type="text"
          placeholder="Vehicle registration number"
          value={vehicleNumber}
          onChange={(e) => setVehicleNumber(e.target.value)}
          className="self-end px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          placeholder="Driving License Number"
          value={drivingLicenseNumber}
          onChange={(e) => setDrivingLicenseNumber(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          placeholder="PAN Number"
          value={panNumber}
          onChange={(e) => setPanNumber(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          placeholder="Bank Account (masked / last 4)"
          value={bankAccountMasked}
          onChange={(e) => setBankAccountMasked(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          placeholder="IFSC Code"
          value={ifscCode}
          onChange={(e) => setIfscCode(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          placeholder="Operating Area / Locality"
          value={area}
          onChange={(e) => setArea(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="tel"
          placeholder="Emergency Contact Phone"
          value={emergencyContact}
          onChange={(e) => setEmergencyContact(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          placeholder="City"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
        <input
          type="text"
          maxLength={6}
          placeholder="6-digit PIN code"
          value={pincode}
          onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
          className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
        />
      </div>
      <input
        type="text"
        placeholder="Residential Address"
        value={residentialAddress}
        onChange={(e) => setResidentialAddress(e.target.value)}
        className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
      />
      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg disabled:opacity-60"
      >
        <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Partner Profile'}
      </button>
    </form>
  );
}
