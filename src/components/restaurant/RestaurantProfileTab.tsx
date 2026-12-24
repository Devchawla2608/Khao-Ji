import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  MapPin,
  Plus,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { Restaurant } from '../../lib/types';
import { ImageUploadField } from '../ImageUploadField';
import type {
  DaySchedule,
  FestiveTiming,
  RestaurantDocument,
  RestaurantOperatingConfig,
  RestaurantProfileExtended,
} from './types';

const CUISINE_LIST = [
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
  'Continental',
  'Pure Veg',
];

const DOC_BADGE: Record<string, string> = {
  VERIFIED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  REJECTED: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
  MISSING: 'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700',
};

export function RestaurantProfileTab({
  restaurant,
  cloudinaryEnabled,
  onRestaurantUpdated,
  toast,
}: {
  restaurant: Restaurant;
  cloudinaryEnabled: boolean;
  onRestaurantUpdated: () => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [subTab, setSubTab] = useState<'profile' | 'kyc' | 'hours'>('profile');
  const [profile, setProfile] = useState<RestaurantProfileExtended | null>(null);
  const [operating, setOperating] = useState<RestaurantOperatingConfig | null>(null);
  const [withinHours, setWithinHours] = useState(true);
  const [approvalStatus, setApprovalStatus] = useState('APPROVED');
  const [approvalRemarks, setApprovalRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  // Profile form fields
  const [name, setName] = useState(restaurant.name);
  const [description, setDescription] = useState(restaurant.description || '');
  const [legalBusinessName, setLegalBusinessName] = useState('');
  const [restaurantType, setRestaurantType] = useState<RestaurantProfileExtended['restaurantType']>('QSR');
  const [logoUrl, setLogoUrl] = useState('');
  const [coverImage, setCoverImage] = useState(restaurant.coverImage || '');
  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [gallery, setGallery] = useState<string[]>(restaurant.gallery || []);
  const [cuisines, setCuisines] = useState<string[]>(restaurant.cuisines || []);
  const [contactPhone, setContactPhone] = useState(restaurant.contactPhone || '');
  const [contactEmail, setContactEmail] = useState('');
  const [serviceArea, setServiceArea] = useState('');
  const [line1, setLine1] = useState(restaurant.address.line1 || '');
  const [landmark, setLandmark] = useState(restaurant.address.landmark || '');
  const [city, setCity] = useState(restaurant.address.city || '');
  const [stateName, setStateName] = useState(restaurant.address.state || '');
  const [pincode, setPincode] = useState(restaurant.address.pincode || '');
  const [lat, setLat] = useState(String(restaurant.location?.coordinates?.[1] || ''));
  const [lng, setLng] = useState(String(restaurant.location?.coordinates?.[0] || ''));

  // Compliance / bank fields
  const [gstApplicable, setGstApplicable] = useState(false);
  const [gstNumber, setGstNumber] = useState('');
  const [fssaiLicense, setFssaiLicense] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankName, setBankName] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [docRefs, setDocRefs] = useState<Record<string, string>>({});

  // Hours / Holiday form extras
  const [holidayInput, setHolidayInput] = useState('');
  const [festiveDate, setFestiveDate] = useState('');
  const [festiveLabel, setFestiveLabel] = useState('');
  const [festiveOpen, setFestiveOpen] = useState('11:00');
  const [festiveClose, setFestiveClose] = useState('22:00');
  const [festiveClosed, setFestiveClosed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        restaurant: Restaurant;
        profile: RestaurantProfileExtended;
        operating: RestaurantOperatingConfig;
        withinOperatingHours: boolean;
        meta: { approvalStatus: string; approvalRemarks: string };
      }>(`/api/restaurant/${restaurant.id}/profile`);
      const p = res.profile;
      setProfile(p);
      setOperating(res.operating);
      setWithinHours(res.withinOperatingHours);
      setApprovalStatus(res.meta?.approvalStatus || 'APPROVED');
      setApprovalRemarks(res.meta?.approvalRemarks || '');
      setName(res.restaurant.name);
      setDescription(res.restaurant.description || '');
      setLegalBusinessName(p.legalBusinessName || '');
      setRestaurantType(p.restaurantType || 'QSR');
      setLogoUrl(p.logoUrl || '');
      setCoverImage(p.coverImage || res.restaurant.coverImage || '');
      setGallery(p.gallery || []);
      setCuisines(p.cuisines || []);
      setContactPhone(p.contactPhone || res.restaurant.contactPhone || '');
      setContactEmail(p.contactEmail || '');
      setServiceArea(p.serviceArea || '');
      setLine1(p.address?.line1 || '');
      setLandmark(p.address?.landmark || '');
      setCity(p.address?.city || '');
      setStateName(p.address?.state || '');
      setPincode(p.address?.pincode || '');
      setLat(String(p.coordinates?.lat || ''));
      setLng(String(p.coordinates?.lng || ''));
      setGstApplicable(Boolean(p.gstApplicable));
      setGstNumber(p.gstNumber || '');
      setFssaiLicense(p.fssaiLicense || '');
      setPanNumber(p.panNumber || '');
      setBankAccountHolder(p.bankAccountHolder || '');
      setBankIfsc(p.bankIfsc || '');
      setBankName(p.bankName || '');
      setTermsAccepted(Boolean(p.termsAccepted));
      const refs: Record<string, string> = {};
      for (const d of p.documents || []) refs[d.key] = d.referenceNumber || '';
      setDocRefs(refs);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load restaurant profile', 'error');
    }
  }, [restaurant.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        description: description.trim(),
        legalBusinessName: legalBusinessName.trim(),
        restaurantType,
        logoUrl,
        coverImage,
        gallery,
        cuisines,
        contactPhone: contactPhone.trim(),
        contactEmail: contactEmail.trim(),
        serviceArea: serviceArea.trim(),
        address: { line1: line1.trim(), landmark: landmark.trim(), city: city.trim(), state: stateName.trim(), pincode: pincode.trim() },
        gstApplicable,
        gstNumber: gstNumber.trim().toUpperCase(),
        fssaiLicense: fssaiLicense.trim(),
        panNumber: panNumber.trim().toUpperCase(),
        bankAccountHolder: bankAccountHolder.trim(),
        ...(bankAccountNumber.trim() ? { bankAccountNumber: bankAccountNumber.trim() } : {}),
        bankIfsc: bankIfsc.trim().toUpperCase(),
        bankName: bankName.trim(),
        termsAccepted,
      };
      const latN = Number(lat);
      const lngN = Number(lng);
      if (Number.isFinite(latN) && Number.isFinite(lngN) && lat !== '' && lng !== '') {
        payload.coordinates = { lat: latN, lng: lngN };
      }
      const res = await apiFetch<{ profile: RestaurantProfileExtended }>(
        `/api/restaurant/${restaurant.id}/profile`,
        { method: 'PATCH', body: JSON.stringify(payload) }
      );
      setProfile(res.profile);
      setBankAccountNumber('');
      onRestaurantUpdated();
      toast('Profile saved! Map coordinate updates are flagged for verification.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDocUpload = async (docKey: RestaurantDocument['key'], file?: File | null) => {
    try {
      let dataUrl = '';
      if (file) {
        if (file.size > 400_000) {
          toast('Please choose a file smaller than 400 KB for preview upload.', 'error');
          return;
        }
        dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
      }
      const res = await apiFetch<{ profile: RestaurantProfileExtended }>(
        `/api/restaurant/${restaurant.id}/documents`,
        {
          method: 'POST',
          body: JSON.stringify({
            docKey,
            fileName: file?.name || `${docKey.toLowerCase()}-reference`,
            url: dataUrl,
            referenceNumber: (docRefs[docKey] || '').trim(),
          }),
        }
      );
      setProfile(res.profile);
      toast(`${docKey} submitted for verification`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not upload document', 'error');
    }
  };

  const handleSaveHours = async () => {
    if (!operating) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ operating: RestaurantOperatingConfig; withinOperatingHours: boolean }>(
        `/api/restaurant/${restaurant.id}/operating-hours`,
        { method: 'PATCH', body: JSON.stringify(operating) }
      );
      setOperating(res.operating);
      setWithinHours(res.withinOperatingHours);
      onRestaurantUpdated();
      toast('Operating hours & schedule saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save operating hours', 'error');
    } finally {
      setSaving(false);
    }
  };

  const updateDay = (idx: number, patch: Partial<DaySchedule>) => {
    if (!operating) return;
    setOperating({
      ...operating,
      schedule: operating.schedule.map((d, i) => (i === idx ? { ...d, ...patch } : d)),
    });
  };

  const addHoliday = () => {
    if (!operating || !holidayInput) return;
    if (!operating.holidayDates.includes(holidayInput)) {
      setOperating({ ...operating, holidayDates: [...operating.holidayDates, holidayInput].sort() });
    }
    setHolidayInput('');
  };

  const addFestive = () => {
    if (!operating || !festiveDate || !festiveLabel.trim()) return;
    const item: FestiveTiming = {
      id: `fest-${Date.now()}`,
      date: festiveDate,
      label: festiveLabel.trim(),
      openTime: festiveOpen,
      closeTime: festiveClose,
      isClosed: festiveClosed,
    };
    setOperating({ ...operating, festiveTimings: [...operating.festiveTimings, item] });
    setFestiveDate('');
    setFestiveLabel('');
  };

  // KYC progress percentage
  const docCompleteCount = (profile?.documents || []).filter((d) => d.status === 'PENDING' || d.status === 'VERIFIED').length;
  const kycChecks = [
    Boolean(legalBusinessName || name),
    Boolean(line1 && city),
    Boolean(fssaiLicense),
    Boolean(profile?.bankAccountMasked || bankAccountHolder),
    Boolean(termsAccepted),
    docCompleteCount >= 2,
  ];
  const kycProgress = Math.round((kycChecks.filter(Boolean).length / kycChecks.length) * 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-xs font-medium">
          {[
            ['profile', 'Restaurant Profile', Store],
            ['kyc', 'KYC, Bank & Documents', FileCheck2],
            ['hours', 'Operating Hours & Holidays', Clock],
          ].map(([key, label, Icon]: any) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors ${
                subTab === key
                  ? 'bg-white dark:bg-zinc-900 text-[#D9480F] shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
        <span className="text-[11px] font-medium px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700">
          Verification: <strong>{approvalStatus}</strong> · Profile {kycProgress}% complete
        </span>
      </div>

      {subTab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="space-y-5 max-w-4xl">
          <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <h3 className="font-display text-base font-semibold">Brand &amp; Store Identity</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-zinc-500">Restaurant Name</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Restaurant Type</span>
                <select
                  value={restaurantType}
                  onChange={(e) => setRestaurantType(e.target.value as any)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  {['QSR', 'Cloud Kitchen', 'Cafe', 'Fine Dining', 'Bakery', 'Street Food'].map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-zinc-500">Legal Business Name</span>
                <input
                  type="text"
                  value={legalBusinessName}
                  onChange={(e) => setLegalBusinessName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Service Area</span>
                <input
                  type="text"
                  value={serviceArea}
                  onChange={(e) => setServiceArea(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-zinc-500">Description</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <div className="space-y-1.5 text-xs">
              <span className="text-zinc-500 font-medium">Cuisine Categories</span>
              <div className="flex flex-wrap gap-1.5">
                {CUISINE_LIST.map((c) => {
                  const active = cuisines.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() =>
                        setCuisines((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))
                      }
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                        active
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
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <h3 className="font-display text-base font-semibold">Logo, Cover Image &amp; Gallery Photos</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ImageUploadField
                label="Restaurant Logo"
                folder="katora/restaurants"
                value={logoUrl}
                onChange={setLogoUrl}
                cloudinaryEnabled={cloudinaryEnabled}
              />
              <ImageUploadField
                label="Cover Image"
                folder="katora/restaurants"
                value={coverImage}
                onChange={setCoverImage}
                cloudinaryEnabled={cloudinaryEnabled}
              />
            </div>
            <div className="space-y-2 text-xs">
              <span className="text-zinc-500 font-medium">Gallery Photographs ({gallery.length})</span>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={galleryUrlInput}
                  onChange={(e) => setGalleryUrlInput(e.target.value)}
                  placeholder="https://... paste restaurant photo URL"
                  className="flex-1 px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (galleryUrlInput.trim()) {
                      setGallery((prev) => [...prev, galleryUrlInput.trim()]);
                      setGalleryUrlInput('');
                    }
                  }}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                >
                  Add Photo
                </button>
              </div>
              {gallery.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {gallery.map((g, i) => (
                    <div key={`${g}-${i}`} className="relative group rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-700">
                      <img src={g} alt={`Gallery ${i + 1}`} className="w-full h-24 object-cover" />
                      <button
                        type="button"
                        onClick={() => setGallery((prev) => prev.filter((_, idx) => idx !== i))}
                        className="absolute top-1 right-1 p-1 rounded bg-black/70 text-white opacity-90 hover:opacity-100"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <h3 className="font-display text-base font-semibold inline-flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#D9480F]" /> Contact, Address &amp; Map Location
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input
                type="tel"
                placeholder="Contact phone"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="email"
                placeholder="Contact email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Street address / Shop no."
                value={line1}
                onChange={(e) => setLine1(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 sm:col-span-2"
              />
              <input
                type="text"
                placeholder="Landmark"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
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
                placeholder="State"
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                maxLength={6}
                placeholder="PIN Code"
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Latitude"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Longitude"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            {profile?.pendingLocationChange && (
              <p className="text-xs p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                Pending map location update ({profile.pendingLocationChange.lat.toFixed(4)}, {profile.pendingLocationChange.lng.toFixed(4)}) — awaiting admin verification.
              </p>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg disabled:opacity-60"
            >
              <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Restaurant Profile'}
            </button>
          </div>
        </form>
      )}

      {subTab === 'kyc' && (
        <div className="space-y-5 max-w-4xl">
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#D9480F]" /> Verification Progress
              </span>
              <span className="font-mono font-bold text-[#D9480F]">{kycProgress}%</span>
            </div>
            <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
              <div className="h-full bg-[#D9480F] transition-all" style={{ width: `${kycProgress}%` }} />
            </div>
            {approvalRemarks && (
              <p className="text-xs text-zinc-600 dark:text-zinc-400">Admin remarks: {approvalRemarks}</p>
            )}
          </div>

          <form onSubmit={handleSaveProfile} className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <h3 className="font-display text-base font-semibold">Tax, FSSAI, PAN &amp; Bank Account Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <input
                type="text"
                placeholder="FSSAI License Number"
                value={fssaiLicense}
                onChange={(e) => setFssaiLicense(e.target.value)}
                className="px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="PAN Number"
                value={panNumber}
                onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                className="px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700">
                <input type="checkbox" checked={gstApplicable} onChange={(e) => setGstApplicable(e.target.checked)} className="accent-[#D9480F]" />
                <span>GST Registered</span>
              </label>
              {gstApplicable && (
                <input
                  type="text"
                  placeholder="GSTIN (15 characters)"
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                  className="px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 sm:col-span-3"
                />
              )}
              <input
                type="text"
                placeholder="Account Holder Name"
                value={bankAccountHolder}
                onChange={(e) => setBankAccountHolder(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="password"
                placeholder={profile?.bankAccountMasked ? `Saved: ${profile.bankAccountMasked}` : 'Bank Account Number'}
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                className="px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="IFSC Code"
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                className="px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Bank Name"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 sm:col-span-3"
              />
            </div>
            <label className="flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} className="mt-0.5 accent-[#D9480F]" />
              <span>I accept the Khao Ji Restaurant Partner Agreement &amp; Platform Terms.</span>
            </label>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg">
              <Save className="w-3.5 h-3.5" /> Save Compliance &amp; Bank Details
            </button>
          </form>

          <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <h3 className="font-display text-base font-semibold">Documents &amp; Resubmission</h3>
            {(profile?.documents || []).map((doc) => (
              <div key={doc.key} className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm">{doc.label}</span>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${DOC_BADGE[doc.status]}`}>
                      {doc.status}
                    </span>
                  </div>
                  {doc.fileName && <p className="text-zinc-500">Uploaded: {doc.fileName}</p>}
                  {doc.remark && <p className="text-red-700 dark:text-red-400">Remark: {doc.remark}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Ref / License #"
                    value={docRefs[doc.key] || ''}
                    onChange={(e) => setDocRefs((prev) => ({ ...prev, [doc.key]: e.target.value }))}
                    className="w-36 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                  <label className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#D9480F] rounded-lg cursor-pointer hover:bg-[#C2410C]">
                    <Upload className="w-3.5 h-3.5" /> {doc.status === 'REJECTED' ? 'Resubmit' : 'Upload'}
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => handleDocUpload(doc.key, e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'hours' && operating && (
        <div className="space-y-5 max-w-4xl">
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-sm">
                Operating Status:{' '}
                <span className={withinHours && !operating.isPaused ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                  {operating.isPaused ? 'Temporarily Paused' : withinHours ? 'Within Operating Hours' : 'Outside Operating Hours'}
                </span>
              </p>
              <p className="text-zinc-500">Configure daily lunch/dinner slots, weekly offs, holidays, and festive timings.</p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={operating.autoCloseOutsideHours}
                  onChange={(e) => setOperating({ ...operating, autoCloseOutsideHours: e.target.checked })}
                  className="accent-[#D9480F]"
                />
                Auto-close outside hours
              </label>
              <label className="flex items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={operating.acceptScheduledOrders}
                  onChange={(e) => setOperating({ ...operating, acceptScheduledOrders: e.target.checked })}
                  className="accent-[#D9480F]"
                />
                Accept scheduled orders
              </label>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={operating.isPaused}
                onChange={(e) => setOperating({ ...operating, isPaused: e.target.checked })}
                className="accent-[#D9480F]"
              />
              Temporarily pause orders
            </label>
            <input
              type="text"
              placeholder="Pause reason (e.g. Rush hour)"
              value={operating.pauseReason}
              onChange={(e) => setOperating({ ...operating, pauseReason: e.target.value })}
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <label className="flex items-center gap-2">
              <span className="text-zinc-500 whitespace-nowrap">Est. prep (min)</span>
              <input
                type="number"
                min={5}
                max={180}
                value={operating.estimatedPrepTimeMins}
                onChange={(e) => setOperating({ ...operating, estimatedPrepTimeMins: Number(e.target.value) || 25 })}
                className="w-20 px-2.5 py-2 font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
            <h3 className="font-display text-base font-semibold">Weekly Schedule (Lunch / Dinner Splits)</h3>
            {operating.schedule.map((d, idx) => (
              <div key={d.day} className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-3 text-xs">
                <span className="w-10 font-semibold">{d.day}</span>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={d.isOff} onChange={(e) => updateDay(idx, { isOff: e.target.checked })} className="accent-[#D9480F]" />
                  Weekly off
                </label>
                {!d.isOff && (
                  <>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={d.useSplitShift} onChange={(e) => updateDay(idx, { useSplitShift: e.target.checked })} className="accent-[#D9480F]" />
                      Split Lunch/Dinner
                    </label>
                    {!d.useSplitShift ? (
                      <div className="flex items-center gap-1.5">
                        <input type="time" value={d.openTime} onChange={(e) => updateDay(idx, { openTime: e.target.value })} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                        <span>to</span>
                        <input type="time" value={d.closeTime} onChange={(e) => updateDay(idx, { closeTime: e.target.value })} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-zinc-500">Lunch:</span>
                        <input type="time" value={d.lunchOpen || '12:00'} onChange={(e) => updateDay(idx, { lunchOpen: e.target.value })} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                        <input type="time" value={d.lunchClose || '15:30'} onChange={(e) => updateDay(idx, { lunchClose: e.target.value })} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                        <span className="text-zinc-500">Dinner:</span>
                        <input type="time" value={d.dinnerOpen || '18:30'} onChange={(e) => updateDay(idx, { dinnerOpen: e.target.value })} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                        <input type="time" value={d.dinnerClose || '23:00'} onChange={(e) => updateDay(idx, { dinnerClose: e.target.value })} className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
              <h3 className="font-semibold text-sm">Scheduled Holidays</h3>
              <div className="flex gap-2">
                <input type="date" value={holidayInput} onChange={(e) => setHolidayInput(e.target.value)} className="flex-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                <button type="button" onClick={addHoliday} className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-[#D9480F] rounded-lg">
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {operating.holidayDates.map((d) => (
                  <span key={d} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-100 dark:bg-zinc-800 font-mono">
                    {d}
                    <button type="button" onClick={() => setOperating({ ...operating, holidayDates: operating.holidayDates.filter((x) => x !== d) })}>×</button>
                  </span>
                ))}
                {operating.holidayDates.length === 0 && <span className="text-zinc-500">No holidays scheduled.</span>}
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
              <h3 className="font-semibold text-sm">Special Festive Timings</h3>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={festiveDate} onChange={(e) => setFestiveDate(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                <input type="text" placeholder="e.g. Diwali Eve" value={festiveLabel} onChange={(e) => setFestiveLabel(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                <input type="time" value={festiveOpen} onChange={(e) => setFestiveOpen(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
                <input type="time" value={festiveClose} onChange={(e) => setFestiveClose(e.target.value)} className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={festiveClosed} onChange={(e) => setFestiveClosed(e.target.checked)} className="accent-[#D9480F]" /> Closed all day
                </label>
                <button type="button" onClick={addFestive} className="px-3 py-1.5 font-semibold text-white bg-[#D9480F] rounded-lg">Add Festive Rule</button>
              </div>
              {operating.festiveTimings.map((f) => (
                <div key={f.id} className="flex items-center justify-between py-1 border-t border-zinc-100 dark:border-zinc-800">
                  <span><strong>{f.label}</strong> ({f.date}): {f.isClosed ? 'Closed' : `${f.openTime}-${f.closeTime}`}</span>
                  <button type="button" onClick={() => setOperating({ ...operating, festiveTimings: operating.festiveTimings.filter((x) => x.id !== f.id) })} className="text-red-600">Remove</button>
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSaveHours}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Operating Hours'}
          </button>
        </div>
      )}
    </div>
  );
}
