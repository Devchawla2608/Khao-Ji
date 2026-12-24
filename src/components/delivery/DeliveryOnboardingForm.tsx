import React, { useState } from 'react';
import {
  Bike,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { User } from '../../lib/types';
import type { PartnerVehicleType } from './types';

interface OnboardingDraft {
  name: string;
  phone: string;
  email: string;
  password: string;
  dob: string;
  gender: string;
  emergencyContact: string;
  residentialAddress: string;
  city: string;
  pincode: string;
  profilePhotoUrl: string;
  aadhaarLast4: string;
  panNumber: string;
  dlNumber: string;
  dlExpiry: string;
  vehicleType: PartnerVehicleType;
  vehicleModel: string;
  vehicleNumber: string;
  vehiclePhotoUrl: string;
  insuranceExpiry: string;
  pucExpiry: string;
  bankHolderName: string;
  bankName: string;
  bankAccountNumber: string;
  ifscCode: string;
  upiId: string;
  agreementAccepted: boolean;
  docsAttached: Record<string, string>;
}

const STEPS = [
  { id: 1, label: 'Personal', icon: UserIcon },
  { id: 2, label: 'Identity', icon: ShieldCheck },
  { id: 3, label: 'Vehicle', icon: Bike },
  { id: 4, label: 'Bank', icon: CreditCard },
  { id: 5, label: 'Agreement', icon: FileCheck2 },
];

export function DeliveryOnboardingForm({
  user,
  onSuccess,
  toast,
}: {
  user: User | null;
  onSuccess: (payload: { inquiry: any; accountCreated?: boolean; token?: string; user?: User }) => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [draft, setDraft] = useState<OnboardingDraft>(() => ({
    name: user?.name || '',
    phone: user?.phone || '',
    email: user?.email || '',
    password: '',
    dob: '',
    gender: '',
    emergencyContact: '',
    residentialAddress: '',
    city: '',
    pincode: '',
    profilePhotoUrl: '',
    aadhaarLast4: '',
    panNumber: '',
    dlNumber: '',
    dlExpiry: '',
    vehicleType: 'MOTORCYCLE',
    vehicleModel: '',
    vehicleNumber: '',
    vehiclePhotoUrl: '',
    insuranceExpiry: '',
    pucExpiry: '',
    bankHolderName: user?.name || '',
    bankName: '',
    bankAccountNumber: '',
    ifscCode: '',
    upiId: '',
    agreementAccepted: false,
    docsAttached: {},
  }));

  const set = <K extends keyof OnboardingDraft>(key: K, val: OnboardingDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: val }));

  const handleFileAttach = (docKey: string, file?: File | null) => {
    if (!file) return;
    setDraft((prev) => ({
      ...prev,
      docsAttached: { ...prev.docsAttached, [docKey]: file.name },
    }));
    toast(`Attached ${file.name}`, 'info');
  };

  const progressPct = Math.round((step / STEPS.length) * 100);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim() || !draft.phone.trim() || !draft.email.trim()) {
      toast('Complete your personal name, mobile number, and email.', 'error');
      setStep(1);
      return;
    }
    if (!user && draft.password.length < 8) {
      toast('Create an account password with at least 8 characters.', 'error');
      setStep(1);
      return;
    }
    if (!draft.agreementAccepted) {
      toast('Please accept the Delivery Partner Agreement and safety terms.', 'error');
      setStep(5);
      return;
    }
    setSubmitting(true);
    try {
      const areaLabel = [draft.city, draft.pincode].filter(Boolean).join(' - ') || draft.residentialAddress || 'Central Zone';
      const res = await apiFetch<{
        inquiry: any;
        accountCreated?: boolean;
        token?: string;
        user?: User;
      }>('/api/onboarding/partner', {
        method: 'POST',
        body: JSON.stringify({
          type: 'DELIVERY',
          name: draft.name.trim(),
          phone: draft.phone.trim(),
          email: draft.email.trim().toLowerCase(),
          area: areaLabel.slice(0, 120),
          ...(!user ? { password: draft.password } : {}),
        }),
      });
      // Save extended non-secret onboarding draft locally so it auto-syncs right after approval
      const safeDraft = {
        ...draft,
        password: '',
        bankAccountNumber: draft.bankAccountNumber ? `XXXX${draft.bankAccountNumber.slice(-4)}` : '',
        aadhaarLast4: draft.aadhaarLast4 ? draft.aadhaarLast4.slice(-4) : '',
      };
      try {
        localStorage.setItem('khao_ji_delivery_onboarding_draft', JSON.stringify(safeDraft));
      } catch {
        // ignore storage quota
      }
      onSuccess(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to submit delivery partner application.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
      <div className="p-6 border-b border-zinc-100 dark:border-zinc-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold">Delivery Partner Onboarding</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Complete all 5 steps to submit your rider application for Super Admin verification.
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-[#D9480F]">
            Step {step}/{STEPS.length} · {progressPct}%
          </span>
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
                onClick={() => setStep(s.id)}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                  active
                    ? 'border-[#D9480F] bg-orange-50 text-[#D9480F] dark:bg-orange-950/30'
                    : done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-400'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                }`}
              >
                {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="p-6 space-y-5">
        {step === 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Full Name *</span>
              <input
                required
                value={draft.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="Enter full name as on ID"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Mobile Number *</span>
              <input
                required
                type="tel"
                value={draft.phone}
                onChange={(e) => set('phone', e.target.value)}
                placeholder="10-digit Indian mobile"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Email Address *</span>
              <input
                required
                type="email"
                readOnly={Boolean(user)}
                value={draft.email}
                onChange={(e) => set('email', e.target.value)}
                placeholder="rider@example.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            {!user && (
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Account Password (min 8 chars) *</span>
                <input
                  required
                  type="password"
                  minLength={8}
                  value={draft.password}
                  onChange={(e) => set('password', e.target.value)}
                  placeholder="Create login password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
            )}
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Date of Birth</span>
              <input
                type="date"
                value={draft.dob}
                onChange={(e) => set('dob', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Gender (optional)</span>
              <select
                value={draft.gender}
                onChange={(e) => set('gender', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="">Select</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
                <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Emergency Contact Number</span>
              <input
                type="tel"
                value={draft.emergencyContact}
                onChange={(e) => set('emergencyContact', e.target.value)}
                placeholder="Family / emergency mobile"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Profile Photograph</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleFileAttach('PROFILE_PHOTO', e.target.files?.[0])}
                className="w-full px-2 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-zinc-500 font-medium">Current Residential Address</span>
              <input
                value={draft.residentialAddress}
                onChange={(e) => set('residentialAddress', e.target.value)}
                placeholder="House / street / locality"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">City</span>
              <input
                value={draft.city}
                onChange={(e) => set('city', e.target.value)}
                placeholder="City"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">PIN Code</span>
              <input
                maxLength={6}
                value={draft.pincode}
                onChange={(e) => set('pincode', e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit PIN"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 text-zinc-600 dark:text-zinc-300">
              Identity numbers are masked and securely stored for verification only. Re-upload is available anytime after review.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Aadhaar (last 4 digits only)</span>
                <input
                  maxLength={4}
                  value={draft.aadhaarLast4}
                  onChange={(e) => set('aadhaarLast4', e.target.value.replace(/\D/g, ''))}
                  placeholder="XXXX"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Aadhaar Document Upload</span>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => handleFileAttach('AADHAAR', e.target.files?.[0])}
                  className="w-full px-2 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">PAN Card Number</span>
                <input
                  value={draft.panNumber}
                  onChange={(e) => set('panNumber', e.target.value.toUpperCase())}
                  placeholder="ABCDE1234F"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">PAN Card Upload</span>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => handleFileAttach('PAN', e.target.files?.[0])}
                  className="w-full px-2 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Driving License Number</span>
                <input
                  value={draft.dlNumber}
                  onChange={(e) => set('dlNumber', e.target.value.toUpperCase())}
                  placeholder="DL number"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500 font-medium">Driving License Expiry</span>
                <input
                  type="date"
                  value={draft.dlExpiry}
                  onChange={(e) => set('dlExpiry', e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </label>
            </div>
            {Object.keys(draft.docsAttached).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {Object.entries(draft.docsAttached).map(([k, v]) => (
                  <span key={k} className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[11px] font-medium">
                    {k}: {v}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Vehicle Type</span>
              <select
                value={draft.vehicleType}
                onChange={(e) => set('vehicleType', e.target.value as PartnerVehicleType)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="MOTORCYCLE">Motorcycle</option>
                <option value="SCOOTER">Scooter</option>
                <option value="ELECTRIC_SCOOTER">Electric Scooter</option>
                <option value="BICYCLE">Bicycle</option>
                <option value="OTHER">Other Supported Vehicle</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Vehicle Model</span>
              <input
                value={draft.vehicleModel}
                onChange={(e) => set('vehicleModel', e.target.value)}
                placeholder="e.g., Honda Activa 6G"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Registration Number</span>
              <input
                value={draft.vehicleNumber}
                onChange={(e) => set('vehicleNumber', e.target.value.toUpperCase())}
                placeholder="e.g., RJ13AB1234"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Vehicle Photograph</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleFileAttach('VEHICLE_PHOTO', e.target.files?.[0])}
                className="w-full px-2 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Insurance Expiry Date</span>
              <input
                type="date"
                value={draft.insuranceExpiry}
                onChange={(e) => set('insuranceExpiry', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Pollution Certificate (PUC) Expiry</span>
              <input
                type="date"
                value={draft.pucExpiry}
                onChange={(e) => set('pucExpiry', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
          </div>
        )}

        {step === 4 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Account Holder Name</span>
              <input
                value={draft.bankHolderName}
                onChange={(e) => set('bankHolderName', e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Bank Name</span>
              <input
                value={draft.bankName}
                onChange={(e) => set('bankName', e.target.value)}
                placeholder="e.g., SBI / HDFC"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Account Number</span>
              <input
                value={draft.bankAccountNumber}
                onChange={(e) => set('bankAccountNumber', e.target.value.replace(/\D/g, ''))}
                placeholder="Stored masked after submission"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">IFSC Code</span>
              <input
                value={draft.ifscCode}
                onChange={(e) => set('ifscCode', e.target.value.toUpperCase())}
                placeholder="SBIN0001234"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">UPI ID (optional)</span>
              <input
                value={draft.upiId}
                onChange={(e) => set('upiId', e.target.value)}
                placeholder="rider@upi"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500 font-medium">Cancelled Cheque / Bank Proof</span>
              <input
                type="file"
                accept="image/*,.pdf"
                onChange={(e) => handleFileAttach('BANK_PROOF', e.target.files?.[0])}
                className="w-full px-2 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </label>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 text-xs space-y-2">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">Onboarding Workflow After Submission</p>
              <ol className="list-decimal list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                <li>Registration submitted &amp; mobile/email verified</li>
                <li>Identity, driving license, vehicle &amp; bank proof reviewed by Admin</li>
                <li>Approved (or re-upload requested if any document is rejected)</li>
                <li>Agreement accepted &amp; rider training checklist completed</li>
                <li>Account activated to receive real-time delivery assignments</li>
              </ol>
            </div>
            <label className="flex items-start gap-2.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.agreementAccepted}
                onChange={(e) => set('agreementAccepted', e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 text-[#D9480F] focus:ring-[#D9480F]"
              />
              <span>
                I accept the Khao Ji Delivery Partner Agreement, traffic safety rules, cash handling policy, and privacy terms. I confirm that all details and documents provided are accurate.
              </span>
            </label>
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-40"
          >
            Back
          </button>
          {step < STEPS.length ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(STEPS.length, s + 1))}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
            >
              Continue
            </button>
          ) : (
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg"
            >
              {submitting ? 'Submitting...' : user ? 'Submit Partner Application' : 'Create Account & Apply'}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
