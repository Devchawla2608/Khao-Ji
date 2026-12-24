import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  MapPin,
  ShieldCheck,
  Store,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { User } from '../../lib/types';

const RESTAURANT_TYPES = ['QSR', 'Cloud Kitchen', 'Cafe', 'Fine Dining', 'Bakery', 'Street Food'] as const;
const CUISINE_OPTIONS = [
  'North Indian',
  'South Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Tandoor',
  'Fast Food',
  'Cafe',
  'Bakery',
  'Desserts',
  'Beverages',
  'Punjabi',
];

const STEPS = [
  { id: 1, title: 'Owner & Login', icon: UserCheck },
  { id: 2, title: 'Business Details', icon: Store },
  { id: 3, title: 'Address & GPS', icon: MapPin },
  { id: 4, title: 'KYC & Bank', icon: FileCheck2 },
  { id: 5, title: 'Agreement', icon: ShieldCheck },
];

export function RestaurantOnboardingForm({
  user,
  onSuccess,
  toast,
}: {
  user: User | null;
  onSuccess: (payload: { inquiry: any; token?: string; user?: User; accountCreated?: boolean }) => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  // Step 1: Owner & Login
  const [ownerName, setOwnerName] = useState(user?.name || '');
  const [ownerPhone, setOwnerPhone] = useState(user?.phone || '');
  const [ownerEmail, setOwnerEmail] = useState(user?.email || '');
  const [password, setPassword] = useState('');

  // Step 2: Business
  const [restaurantName, setRestaurantName] = useState('');
  const [legalBusinessName, setLegalBusinessName] = useState('');
  const [restaurantType, setRestaurantType] = useState<(typeof RESTAURANT_TYPES)[number]>('QSR');
  const [description, setDescription] = useState('');
  const [cuisines, setCuisines] = useState<string[]>(['North Indian']);
  const [logoUrl, setLogoUrl] = useState('');
  const [coverImage, setCoverImage] = useState('');

  // Step 3: Address & GPS
  const [addressLine1, setAddressLine1] = useState('');
  const [landmark, setLandmark] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');

  // Step 4: KYC & Bank
  const [fssaiNumber, setFssaiNumber] = useState('');
  const [gstApplicable, setGstApplicable] = useState(false);
  const [gstNumber, setGstNumber] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [bankHolder, setBankHolder] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [docNames, setDocNames] = useState<Record<string, string>>({});

  // Step 5: Agreement
  const [termsAccepted, setTermsAccepted] = useState(false);

  const toggleCuisine = (c: string) => {
    setCuisines((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const detectGps = () => {
    if (!navigator.geolocation) {
      toast('Geolocation is not supported in this browser.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        toast('GPS coordinates captured!', 'success');
      },
      () => toast('Could not fetch GPS coordinates. Enter them manually if needed.', 'info'),
      { timeout: 6000 }
    );
  };

  const handleFilePick = (key: string, file?: File | null) => {
    if (!file) return;
    setDocNames((prev) => ({ ...prev, [key]: file.name }));
    toast(`${file.name} selected for ${key} (ready for verification after approval).`, 'info');
  };

  const canAdvance = (): boolean => {
    if (step === 1) {
      if (ownerName.trim().length < 2) {
        toast('Enter owner full name.', 'error');
        return false;
      }
      if (!/^[6-9]\d{9}$/.test(ownerPhone.trim())) {
        toast('Enter a valid 10-digit Indian mobile number.', 'error');
        return false;
      }
      if (!ownerEmail.includes('@')) {
        toast('Enter a valid email address.', 'error');
        return false;
      }
      if (!user && password.length < 8) {
        toast('Create a password with at least 8 characters.', 'error');
        return false;
      }
    }
    if (step === 2) {
      if (restaurantName.trim().length < 2) {
        toast('Enter your restaurant or kitchen name.', 'error');
        return false;
      }
    }
    if (step === 3) {
      if (area.trim().length < 2) {
        toast('Enter your service area / locality.', 'error');
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termsAccepted) {
      toast('Please accept the Restaurant Partner Agreement and Platform Terms.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        inquiry: any;
        accountCreated?: boolean;
        token?: string;
        user?: User;
      }>('/api/onboarding/partner', {
        method: 'POST',
        body: JSON.stringify({
          type: 'RESTAURANT',
          name: ownerName.trim(),
          businessName: restaurantName.trim(),
          phone: ownerPhone.trim(),
          email: ownerEmail.trim().toLowerCase(),
          area: `${area.trim()}${city.trim() ? `, ${city.trim()}` : ''}`,
          ...(!user ? { password } : {}),
        }),
      });
      // Save extended onboarding draft locally so it can be synced once approved
      try {
        localStorage.setItem(
          'khao_ji_onboarding_draft',
          JSON.stringify({
            ownerName,
            ownerPhone,
            ownerEmail,
            restaurantName,
            legalBusinessName,
            restaurantType,
            description,
            cuisines,
            logoUrl,
            coverImage,
            addressLine1,
            landmark,
            area,
            city,
            pincode,
            lat: Number(lat) || undefined,
            lng: Number(lng) || undefined,
            fssaiNumber,
            gstApplicable,
            gstNumber,
            panNumber,
            bankHolder,
            bankIfsc,
            docNames,
            termsAccepted,
          })
        );
      } catch {
        // ignore storage errors
      }
      onSuccess(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to submit application', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const progressPct = Math.round((step / STEPS.length) * 100);

  return (
    <section className="p-6 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-6">
      {/* Progress indicator */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Partner Onboarding Wizard</h2>
            <p className="text-xs text-zinc-500">
              Complete all 5 steps so our team can verify and activate your kitchen quickly.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#D9480F]">{progressPct}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-[#D9480F] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = s.id === step;
            const done = s.id < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => s.id < step && setStep(s.id)}
                className={`flex flex-col sm:flex-row items-center justify-center gap-1 py-2 px-1 rounded-lg border text-[10px] sm:text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-[#D9480F] bg-[#D9480F]/5 text-[#D9480F]'
                    : done
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                }`}
              >
                {done ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <Icon className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate hidden sm:inline">{s.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {step === 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Owner Full Name *</span>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g. Rajesh Sharma"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Mobile Number (10 digits) *</span>
              <input
                type="tel"
                required
                value={ownerPhone}
                onChange={(e) => setOwnerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="9876543210"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-zinc-500 font-medium">Email Address *</span>
              <input
                type="email"
                required
                readOnly={Boolean(user)}
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                placeholder="owner@yourkitchen.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            {!user && (
              <label className="space-y-1 sm:col-span-2">
                <span className="text-zinc-500 font-medium">Create Account Password (min 8 chars) *</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Strong password for partner login"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <span className="text-[11px] text-zinc-500 block">
                  Starts as a standard account until Super Admin approves your restaurant.
                </span>
              </label>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Restaurant / Display Name *</span>
                <input
                  type="text"
                  required
                  value={restaurantName}
                  onChange={(e) => setRestaurantName(e.target.value)}
                  placeholder="e.g. Royal Spice Kitchen"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Legal Business Name</span>
                <input
                  type="text"
                  value={legalBusinessName}
                  onChange={(e) => setLegalBusinessName(e.target.value)}
                  placeholder="As on FSSAI / GST certificate"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Restaurant Type</span>
              <select
                value={restaurantType}
                onChange={(e) => setRestaurantType(e.target.value as any)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                {RESTAURANT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Short Description</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tell hungry customers what makes your food special..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <div className="space-y-1.5">
              <span className="text-zinc-500 font-medium">Select Cuisines</span>
              <div className="flex flex-wrap gap-1.5">
                {CUISINE_OPTIONS.map((c) => {
                  const selected = cuisines.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => toggleCuisine(c)}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                        selected
                          ? 'border-[#D9480F] bg-[#D9480F] text-white'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Logo Image URL (optional)</span>
                <input
                  type="url"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Cover Image URL (optional)</span>
                <input
                  type="url"
                  value={coverImage}
                  onChange={(e) => setCoverImage(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Complete Restaurant Address</span>
              <input
                type="text"
                value={addressLine1}
                onChange={(e) => setAddressLine1(e.target.value)}
                placeholder="Shop no., street, building name"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Landmark</span>
                <input
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="Near bus stand / mall"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Service Area / Locality *</span>
                <input
                  type="text"
                  required
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="e.g. Main Market"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">City</span>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City name"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">PIN Code</span>
                <input
                  type="text"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit PIN"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
            </div>
            <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">Map GPS Coordinates</span>
                <button
                  type="button"
                  onClick={detectGps}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#D9480F] border border-[#D9480F]/40 rounded-md hover:bg-[#D9480F]/5"
                >
                  <MapPin className="w-3 h-3" /> Detect My Location
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="Latitude"
                  className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                />
                <input
                  type="text"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  placeholder="Longitude"
                  className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                />
              </div>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">FSSAI License Number</span>
                <input
                  type="text"
                  value={fssaiNumber}
                  onChange={(e) => setFssaiNumber(e.target.value)}
                  placeholder="14-digit FSSAI number"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">PAN Number</span>
                <input
                  type="text"
                  maxLength={10}
                  value={panNumber}
                  onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                  placeholder="ABCDE1234F"
                  className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 font-medium text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={gstApplicable}
                onChange={(e) => setGstApplicable(e.target.checked)}
                className="accent-[#D9480F]"
              />
              GST Registration Applicable
            </label>
            {gstApplicable && (
              <input
                type="text"
                value={gstNumber}
                onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                placeholder="15-character GSTIN"
                className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <input
                type="text"
                value={bankHolder}
                onChange={(e) => setBankHolder(e.target.value)}
                placeholder="Bank account holder"
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="password"
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value)}
                placeholder="Account number (masked)"
                className="px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                placeholder="IFSC Code"
                className="px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              {[
                ['FSSAI', 'FSSAI Certificate'],
                ['BANK_PROOF', 'Cancelled Cheque / Bank Proof'],
                ['OWNERSHIP_PROOF', 'Business Ownership Proof'],
              ].map(([key, label]) => (
                <label
                  key={key}
                  className="p-2.5 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 cursor-pointer hover:border-[#D9480F] text-center"
                >
                  <span className="block font-medium text-[11px]">{label}</span>
                  <span className="block text-[10px] text-zinc-500 mt-0.5 truncate">
                    {docNames[key] || 'Click to attach PDF/JPG/PNG'}
                  </span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => handleFilePick(key, e.target.files?.[0])}
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
              <p className="font-semibold text-sm">Review Summary</p>
              <p><strong>Owner:</strong> {ownerName} · {ownerPhone} · {ownerEmail}</p>
              <p><strong>Kitchen:</strong> {restaurantName} ({restaurantType}) {legalBusinessName ? `· Legal: ${legalBusinessName}` : ''}</p>
              <p><strong>Cuisines:</strong> {cuisines.join(', ') || 'Not specified'}</p>
              <p><strong>Area:</strong> {area}{city ? `, ${city}` : ''} {pincode ? `- ${pincode}` : ''}</p>
              <p><strong>Documents attached:</strong> {Object.values(docNames).length} file(s) · Full upload &amp; resubmission remains available anytime inside Profile &amp; KYC after approval.</p>
            </div>
            <label className="flex items-start gap-2.5 cursor-pointer text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                className="mt-0.5 accent-[#D9480F]"
              />
              <span>
                I confirm that the business, FSSAI, GST/PAN, and bank details provided are accurate and I accept the{' '}
                <strong>Khao Ji Restaurant Partner Agreement &amp; Platform Terms</strong>.
              </span>
            </label>
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Back
          </button>
          {step < STEPS.length ? (
            <button
              type="button"
              onClick={() => canAdvance() && setStep((s) => Math.min(STEPS.length, s + 1))}
              className="inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={submitting || !termsAccepted}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-50 rounded-lg"
            >
              {submitting ? 'Submitting...' : user ? 'Submit Restaurant Application' : 'Create Account & Submit'}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
