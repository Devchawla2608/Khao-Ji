import React, { useEffect, useState } from 'react';
import {
  FileCheck2,
  LogOut,
  Save,
  Settings,
  ShieldAlert,
  Upload,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { PartnerDocumentItem, PartnerExtendedProfile, PartnerVehicleType } from './types';

export function DeliveryProfileTab({
  onLogout,
  onProfileUpdated,
  toast,
}: {
  onLogout: () => void;
  onProfileUpdated: () => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [subTab, setSubTab] = useState<'profile' | 'docs' | 'settings'>('profile');
  const [profile, setProfile] = useState<PartnerExtendedProfile | null>(null);
  const [saving, setSaving] = useState(false);

  // Editable form state
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [residentialAddress, setResidentialAddress] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [vehicleType, setVehicleType] = useState<PartnerVehicleType>('MOTORCYCLE');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [bankHolderName, setBankHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountMasked, setBankAccountMasked] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [upiId, setUpiId] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [drivingLicenseNumber, setDrivingLicenseNumber] = useState('');
  const [drivingLicenseExpiry, setDrivingLicenseExpiry] = useState('');
  const [preferredStartTime, setPreferredStartTime] = useState('11:00');
  const [preferredEndTime, setPreferredEndTime] = useState('22:00');
  const [preferredZonesText, setPreferredZonesText] = useState('');
  const [language, setLanguage] = useState<'en' | 'hi' | 'pa' | 'mr'>('en');
  const [notifPrefs, setNotifPrefs] = useState({
    newRequests: true,
    orderUpdates: true,
    earningsAlerts: true,
    accountAlerts: true,
    soundAlerts: true,
    promotions: false,
  });

  const [docExpiryInput, setDocExpiryInput] = useState<Record<string, string>>({});
  const [docNumberInput, setDocNumberInput] = useState<Record<string, string>>({});

  const load = async () => {
    try {
      const res = await apiFetch<{ profile: PartnerExtendedProfile }>('/api/delivery/portal-profile');
      const p = res.profile;
      setProfile(p);
      setFullName(p.fullName || '');
      setDob(p.dob || '');
      setGender(p.gender || '');
      setEmergencyContactName(p.emergencyContactName || '');
      setEmergencyContact(p.emergencyContact || '');
      setResidentialAddress(p.residentialAddress || '');
      setCity(p.city || '');
      setPincode(p.pincode || '');
      setVehicleType(p.vehicleType || 'MOTORCYCLE');
      setVehicleModel(p.vehicleModel || '');
      setVehicleNumber(p.vehicleNumber || '');
      setBankHolderName(p.bankHolderName || '');
      setBankName(p.bankName || '');
      setBankAccountMasked(p.bankAccountMasked || '');
      setIfscCode(p.ifscCode || '');
      setUpiId(p.upiId || '');
      setPanNumber(p.panNumber || '');
      setDrivingLicenseNumber(p.drivingLicenseNumber || '');
      setDrivingLicenseExpiry(p.drivingLicenseExpiry || '');
      setPreferredStartTime(p.preferredStartTime || '11:00');
      setPreferredEndTime(p.preferredEndTime || '22:00');
      setPreferredZonesText((p.preferredZones || []).join(', '));
      setLanguage(p.language || 'en');
      if (p.notificationPrefs) setNotifPrefs(p.notificationPrefs);
    } catch {
      toast('Could not load partner profile.', 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ profile: PartnerExtendedProfile }>('/api/delivery/portal-profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          dob,
          gender,
          emergencyContactName,
          emergencyContact,
          residentialAddress,
          city,
          pincode,
          vehicleType,
          vehicleModel,
          vehicleNumber,
          bankHolderName,
          bankName,
          bankAccountMasked,
          ifscCode,
          upiId,
          panNumber,
          drivingLicenseNumber,
          drivingLicenseExpiry,
        }),
      });
      setProfile(res.profile);
      setBankAccountMasked(res.profile.bankAccountMasked);
      toast('Profile saved. Sensitive bank/ID edits are queued for re-verification.', 'success');
      onProfileUpdated();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const zones = preferredZonesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch<{ profile: PartnerExtendedProfile }>('/api/delivery/portal-profile', {
        method: 'PATCH',
        body: JSON.stringify({
          preferredStartTime,
          preferredEndTime,
          preferredZones: zones.length > 0 ? zones : ['Main Market & Central Area'],
          language,
          notificationPrefs: notifPrefs,
        }),
      });
      setProfile(res.profile);
      toast('Delivery preferences & settings updated.', 'success');
      onProfileUpdated();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const uploadDoc = async (docType: PartnerDocumentItem['type'], file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ profile: PartnerExtendedProfile }>('/api/delivery/documents', {
          method: 'POST',
          body: JSON.stringify({
            type: docType,
            fileName: file.name,
            fileUrl: String(reader.result || '').slice(0, 500000),
            documentNumber: docNumberInput[docType] || undefined,
            expiryDate: docExpiryInput[docType] || undefined,
          }),
        });
        setProfile(res.profile);
        toast(`${file.name} uploaded and sent for admin verification.`, 'success');
        onProfileUpdated();
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Document upload failed.', 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  if (!profile) {
    return <p className="text-sm text-zinc-500 py-10 text-center">Loading profile…</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        {[
          { id: 'profile', label: 'Personal, Vehicle & Bank', icon: UserCheck },
          { id: 'docs', label: 'Documents & Verification', icon: FileCheck2 },
          { id: 'settings', label: 'Settings & Preferences', icon: Settings },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg ${
                subTab === t.id
                  ? 'bg-[#D9480F] text-white'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {profile.sensitiveChangePendingVerification && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          Sensitive details (bank / UPI / PAN / DL) were updated and are pending Admin re-verification.
        </div>
      )}

      {subTab === 'profile' && (
        <form onSubmit={saveProfile} className="space-y-5 max-w-3xl text-xs">
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <h3 className="font-display text-base font-bold">Personal Information</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500">Full Name</span>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Date of Birth</span>
                <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Emergency Contact Name</span>
                <input value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Emergency Contact Number</span>
                <input value={emergencyContact} onChange={(e) => setEmergencyContact(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-zinc-500">Residential Address</span>
                <input value={residentialAddress} onChange={(e) => setResidentialAddress(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">City</span>
                <input value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">PIN Code</span>
                <input maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <h3 className="font-display text-base font-bold">Vehicle &amp; License Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500">Vehicle Type</span>
                <select value={vehicleType} onChange={(e) => setVehicleType(e.target.value as PartnerVehicleType)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                  <option value="MOTORCYCLE">Motorcycle</option>
                  <option value="SCOOTER">Scooter</option>
                  <option value="ELECTRIC_SCOOTER">Electric Scooter</option>
                  <option value="BICYCLE">Bicycle</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Vehicle Model</span>
                <input value={vehicleModel} onChange={(e) => setVehicleModel(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Registration Number</span>
                <input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Driving License Number</span>
                <input value={drivingLicenseNumber} onChange={(e) => setDrivingLicenseNumber(e.target.value.toUpperCase())} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">DL Expiry Date</span>
                <input type="date" value={drivingLicenseExpiry} onChange={(e) => setDrivingLicenseExpiry(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">PAN Number</span>
                <input value={panNumber} onChange={(e) => setPanNumber(e.target.value.toUpperCase())} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <h3 className="font-display text-base font-bold">Bank &amp; UPI Payout Account (masked on save)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500">Account Holder Name</span>
                <input value={bankHolderName} onChange={(e) => setBankHolderName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Bank Name</span>
                <input value={bankName} onChange={(e) => setBankName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Account Number (stored masked)</span>
                <input value={bankAccountMasked} onChange={(e) => setBankAccountMasked(e.target.value)} placeholder="XXXX1234" className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">IFSC Code</span>
                <input value={ifscCode} onChange={(e) => setIfscCode(e.target.value.toUpperCase())} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-zinc-500">UPI ID (optional for instant withdrawals)</span>
                <input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="name@upi" className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
            </div>
          </div>

          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg disabled:opacity-60">
            <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </form>
      )}

      {subTab === 'docs' && (
        <div className="space-y-3">
          {profile.documents.map((doc) => (
            <div key={doc.id} className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{doc.label}</span>
                  <span
                    className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                      doc.status === 'VERIFIED'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : doc.status === 'REJECTED'
                        ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                        : doc.status === 'PENDING'
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    {doc.status}
                  </span>
                </div>
                <p className="text-zinc-500">
                  {doc.fileName || 'Not uploaded yet'}
                  {doc.documentNumberMasked ? ` · #${doc.documentNumberMasked}` : ''}
                  {doc.expiryDate ? ` · Expires ${doc.expiryDate}` : ''}
                </p>
                {doc.rejectionReason && (
                  <p className="text-red-600 font-medium">Rejection reason: {doc.rejectionReason}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Doc # (masked)"
                  value={docNumberInput[doc.type] || ''}
                  onChange={(e) => setDocNumberInput((p) => ({ ...p, [doc.type]: e.target.value }))}
                  className="w-28 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="date"
                  value={docExpiryInput[doc.type] || ''}
                  onChange={(e) => setDocExpiryInput((p) => ({ ...p, [doc.type]: e.target.value }))}
                  className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D9480F] text-white font-semibold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> {doc.fileName ? 'Re-upload' : 'Upload'}
                  <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => uploadDoc(doc.type, e.target.files?.[0])} />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'settings' && (
        <form onSubmit={saveSettings} className="space-y-5 max-w-2xl text-xs">
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <h3 className="font-display text-base font-bold">Working Hours &amp; Delivery Zones</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500">Preferred Start Time</span>
                <input type="time" value={preferredStartTime} onChange={(e) => setPreferredStartTime(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Preferred End Time</span>
                <input type="time" value={preferredEndTime} onChange={(e) => setPreferredEndTime(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-zinc-500">Preferred Delivery Zones (comma-separated)</span>
              <input value={preferredZonesText} onChange={(e) => setPreferredZonesText(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950" />
            </label>
            <label className="block space-y-1">
              <span className="text-zinc-500">Preferred Language</span>
              <select value={language} onChange={(e) => setLanguage(e.target.value as any)} className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                <option value="en">English</option>
                <option value="hi">हिन्दी (Hindi)</option>
                <option value="pa">ਪੰਜਾਬੀ (Punjabi)</option>
                <option value="mr">मराठी (Marathi)</option>
              </select>
            </label>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
            <h3 className="font-display text-base font-bold">Notification Preferences</h3>
            {[
              ['newRequests', 'New delivery request alerts'],
              ['orderUpdates', 'Order & kitchen ready updates'],
              ['earningsAlerts', 'Payout & settlement alerts'],
              ['accountAlerts', 'Document verification & expiry alerts'],
              ['soundAlerts', 'Sound chime for incoming orders'],
              ['promotions', 'Peak-hour & bonus announcements'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center justify-between py-1">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={(notifPrefs as any)[key]}
                  onChange={(e) => setNotifPrefs((p) => ({ ...p, [key]: e.target.checked }))}
                />
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg disabled:opacity-60">
              <Save className="w-4 h-4" /> Save Preferences
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-red-700 border border-red-200 dark:border-red-900 rounded-lg"
            >
              <LogOut className="w-4 h-4" /> Logout
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
