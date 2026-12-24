import React, { useEffect, useState } from 'react';
import { Copy, Download, KeyRound, LogOut, Shield, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatDateIST, getAuthToken } from '../lib/api';
import type { Address, User } from '../lib/types';
import { ConfirmDialog } from '../components/UI';
import { ImageUploadField } from '../components/ImageUploadField';

interface LoyaltySummary {
  points: number;
  referralCode: string;
  transactions: { id: string; type: string; points: number; description: string; createdAt: string }[];
  referrals: { id: string; codeUsed: string; rewardStatus: string; rewardPoints: number; createdAt: string }[];
}

interface SupportTicket {
  id: string;
  subject: string;
  description: string;
  category: string;
  status: string;
  createdAt: string;
}

export function ProfileAddressesPage({ tab }: { tab: 'profile' | 'addresses' }) {
  const { user, refreshUser, setSession, logout, navigate, location, health, toast } = useApp();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [dateOfBirth, setDateOfBirth] = useState(user?.dateOfBirth || '');
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loyalty, setLoyalty] = useState<LoyaltySummary | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketCategory, setTicketCategory] = useState<'ORDER_ISSUE' | 'PAYMENT' | 'REFUND' | 'ACCOUNT'>('ORDER_ISSUE');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Account Security
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  // New / Edit Address Form
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [label, setLabel] = useState<'Home' | 'Work' | 'Other'>('Home');
  const [recipientName, setRecipientName] = useState(user?.name || '');
  const [addrPhone, setAddrPhone] = useState(user?.phone || '');
  const [houseNumber, setHouseNumber] = useState('');
  const [apartment, setApartment] = useState('');
  const [street, setStreet] = useState('');
  const [landmark, setLandmark] = useState('');
  const [pincode, setPincode] = useState('');

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setPhone(user.phone || '');
    setAvatarUrl(user.avatarUrl || '');
    setDateOfBirth(user.dateOfBirth || '');
    setRecipientName(user.name);
    setAddrPhone(user.phone || '');
    apiFetch<{ addresses: Address[] }>('/api/addresses')
      .then((d) => setAddresses(d.addresses))
      .catch(() => {});
    apiFetch<LoyaltySummary>('/api/loyalty')
      .then(setLoyalty)
      .catch(() => {});
    apiFetch<{ tickets: SupportTicket[] }>('/api/support')
      .then((d) => setTickets(d.tickets))
      .catch(() => {});
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold">Your account</h1>
        <p className="text-sm text-zinc-500">Sign in to manage your profile and saved addresses.</p>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="px-6 py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
        >
          Sign in
        </button>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || undefined,
          avatarUrl: avatarUrl.trim(),
          dateOfBirth: dateOfBirth.trim(),
        }),
      });
      await refreshUser();
      toast('Profile updated', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save profile', 'error');
    }
  };

  const handleDeactivateAccount = async () => {
    try {
      await apiFetch('/api/auth/deactivate', { method: 'POST' });
      toast('Account deactivated', 'info');
      logout();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not deactivate account', 'error');
    }
  };

  const handleToggleNotif = async (key: keyof User['notificationSettings']) => {
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          notificationSettings: {
            [key]: !user.notificationSettings[key],
          },
        }),
      });
      await refreshUser();
    } catch {
      // ignore
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingAddressId) {
        const res = await apiFetch<{ address: Address }>(`/api/addresses/${editingAddressId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            label,
            recipientName,
            phone: addrPhone,
            houseNumber,
            apartment,
            street,
            landmark,
            pincode,
          }),
        });
        setAddresses((prev) => prev.map((a) => (a.id === editingAddressId ? res.address : a)));
        setEditingAddressId(null);
        toast('Address updated', 'success');
      } else {
        const res = await apiFetch<{ address: Address }>('/api/addresses', {
          method: 'POST',
          body: JSON.stringify({
            label,
            recipientName,
            phone: addrPhone,
            houseNumber,
            apartment,
            street,
            landmark,
            city: health?.serviceArea.city || 'Your Hometown',
            state: health?.serviceArea.state || 'Rajasthan',
            pincode,
            lat: location.lat,
            lng: location.lng,
            isDefault: addresses.length === 0,
          }),
        });
        setAddresses((prev) => [res.address, ...prev]);
        toast('Address saved', 'success');
      }
      setHouseNumber('');
      setApartment('');
      setStreet('');
      setLandmark('');
      setPincode('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save address', 'error');
    }
  };

  const handleEditAddress = (a: Address) => {
    setEditingAddressId(a.id);
    setLabel(a.label);
    setRecipientName(a.recipientName);
    setAddrPhone(a.phone);
    setHouseNumber(a.houseNumber);
    setApartment(a.apartment || '');
    setStreet(a.street);
    setLandmark(a.landmark || '');
    setPincode(a.pincode);
  };

  const handleSetDefaultAddress = async (id: string) => {
    try {
      await apiFetch(`/api/addresses/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isDefault: true }),
      });
      setAddresses((prev) => prev.map((a) => ({ ...a, isDefault: a.id === id })));
      toast('Default delivery address updated', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update default address', 'error');
    }
  };

  const handleDeleteAddress = async (id: string) => {
    try {
      await apiFetch(`/api/addresses/${id}`, { method: 'DELETE' });
      setAddresses((prev) => prev.filter((a) => a.id !== id));
      if (editingAddressId === id) setEditingAddressId(null);
      toast('Address removed', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete address', 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPassword(true);
    try {
      const res = await apiFetch<{ token: string; message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (res.token && user) setSession(res.token, user);
      setCurrentPassword('');
      setNewPassword('');
      toast(res.message, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not change password', 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleLogoutAll = async () => {
    try {
      await apiFetch('/api/auth/logout-all', { method: 'POST' });
      toast('Signed out from all devices', 'info');
      logout();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not sign out all devices', 'error');
    }
  };

  const handleDownloadData = async () => {
    try {
      const token = getAuthToken();
      const res = await fetch('/api/auth/export', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Unable to export account data');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'khao-ji-account-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Account data downloaded (JSON)', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to export data', 'error');
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await apiFetch('/api/auth/account', { method: 'DELETE' });
      setDeleteDialogOpen(false);
      logout();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete account', 'error');
    }
  };

  const handleCopyReferral = () => {
    const code = loyalty?.referralCode || user.referralCode;
    if (!code) return;
    navigator.clipboard?.writeText(code).catch(() => {});
    toast('Referral code copied!', 'success');
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ ticket: SupportTicket }>('/api/support', {
        method: 'POST',
        body: JSON.stringify({
          category: ticketCategory,
          subject: ticketSubject.trim(),
          description: ticketDesc.trim(),
        }),
      });
      setTickets((prev) => [res.ticket, ...prev]);
      setTicketSubject('');
      setTicketDesc('');
      toast('Support ticket submitted', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not submit ticket', 'error');
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">{user.name}</h1>
          <p className="text-sm text-zinc-500 mt-1">
            {user.email || user.phone} · Role: {user.role}
          </p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-zinc-200 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 ${
            tab === 'profile'
              ? 'border-[#D9480F] text-zinc-900 dark:text-white'
              : 'border-transparent text-zinc-500'
          }`}
        >
          Profile & Preferences
        </button>
        <button
          type="button"
          onClick={() => navigate('/addresses')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 ${
            tab === 'addresses'
              ? 'border-[#D9480F] text-zinc-900 dark:text-white'
              : 'border-transparent text-zinc-500'
          }`}
        >
          Saved Addresses ({addresses.length})
        </button>
      </div>

      {tab === 'profile' ? (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-7 space-y-6">
            <form
              onSubmit={handleSaveProfile}
              className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4"
            >
              <h2 className="font-display text-lg font-semibold">Personal details</h2>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Full name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Mobile number</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit Indian mobile"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Date of birth (optional)</label>
                <input
                  type="date"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <ImageUploadField
                label="Profile photo"
                folder="katora/profiles"
                value={avatarUrl}
                onChange={setAvatarUrl}
                cloudinaryEnabled={Boolean(health?.integrations?.cloudinary)}
              />
              <button
                type="submit"
                className="px-5 py-2 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
              >
                Save changes
              </button>
            </form>

            <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
              <h2 className="font-display text-lg font-semibold">Notifications</h2>
              {(
                [
                  ['orderUpdates', 'Order status updates'],
                  ['promotions', 'Offers & seasonal promotions'],
                  ['securityAlerts', 'Account security alerts'],
                ] as const
              ).map(([key, labelText]) => (
                <label key={key} className="flex items-center justify-between text-sm cursor-pointer">
                  <span>{labelText}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(user.notificationSettings?.[key])}
                    onChange={() => handleToggleNotif(key)}
                    className="accent-[#D9480F]"
                  />
                </label>
              ))}
            </div>

            <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
              <h2 className="font-display text-lg font-semibold">Support tickets ({tickets.length})</h2>
              <form onSubmit={handleCreateTicket} className="space-y-2.5">
                <select
                  value={ticketCategory}
                  onChange={(e) => setTicketCategory(e.target.value as any)}
                  className="w-full sm:w-48 px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  <option value="ORDER_ISSUE">Order issue</option>
                  <option value="PAYMENT">Payment / UTR</option>
                  <option value="REFUND">Refund</option>
                  <option value="ACCOUNT">Account</option>
                </select>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Subject"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <textarea
                  required
                  minLength={5}
                  rows={2}
                  value={ticketDesc}
                  onChange={(e) => setTicketDesc(e.target.value)}
                  placeholder="Describe your issue..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg"
                >
                  Submit ticket
                </button>
              </form>
              {tickets.length > 0 && (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 pt-2">
                  {tickets.map((t) => (
                    <div key={t.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{t.subject}</span>
                        <span className="font-mono text-[11px] text-[#D9480F]">{t.status}</span>
                      </div>
                      <p className="text-zinc-500">{t.description}</p>
                      <p className="text-[11px] text-zinc-400">
                        {t.category.replace(/_/g, ' ')} · {formatDateIST(t.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="md:col-span-5 space-y-6">
            <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-4">
              <h2 className="font-display text-lg font-semibold">Loyalty & Referral</h2>
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-zinc-500">Khao Ji Points (1 pt = ₹1)</span>
                <span className="font-mono tabular-nums text-2xl font-bold text-[#D9480F]">
                  {loyalty?.points ?? user.loyaltyPoints}
                </span>
              </div>
              <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-zinc-500">Your referral code (+50 pts each)</p>
                  <p className="mt-0.5 font-mono font-semibold text-sm tracking-wider">
                    {loyalty?.referralCode || user.referralCode || 'N/A'}
                  </p>
                </div>
                {(loyalty?.referralCode || user.referralCode) && (
                  <button
                    type="button"
                    onClick={handleCopyReferral}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <Copy className="w-3 h-3" />
                    Copy
                  </button>
                )}
              </div>

              {loyalty && loyalty.referrals.length > 0 && (
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5">
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Referrals ({loyalty.referrals.length})
                  </p>
                  {loyalty.referrals.slice(0, 5).map((r) => (
                    <div key={r.id} className="flex items-center justify-between text-xs text-zinc-500">
                      <span className="font-mono">{r.codeUsed}</span>
                      <span>
                        {r.rewardStatus === 'CREDITED' ? `+${r.rewardPoints} pts` : 'Pending first delivery'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {loyalty && loyalty.transactions.length > 0 && (
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5">
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Points ledger</p>
                  {loyalty.transactions.slice(0, 8).map((tx) => (
                    <div key={tx.id} className="flex items-start justify-between gap-2 text-xs">
                      <span className="text-zinc-500 leading-snug">{tx.description}</span>
                      <span
                        className={`font-mono font-semibold shrink-0 ${
                          tx.points >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {tx.points >= 0 ? `+${tx.points}` : tx.points}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form
              onSubmit={handleChangePassword}
              className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
            >
              <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#D9480F]" />
                Security &amp; password
              </h2>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 8 characters)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  disabled={changingPassword}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#D9480F] rounded-lg disabled:opacity-60"
                >
                  {changingPassword ? 'Updating...' : 'Change password'}
                </button>
                <button
                  type="button"
                  onClick={handleLogoutAll}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Sign out all devices
                </button>
              </div>
              <button
                type="button"
                onClick={handleDownloadData}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9480F] hover:underline pt-1"
              >
                <Download className="w-3.5 h-3.5" />
                Download my personal data (JSON)
              </button>
            </form>

            <div className="p-6 rounded-xl border border-red-200 dark:border-red-900/50 space-y-3">
              <p className="text-sm font-semibold text-red-700 dark:text-red-400">Deactivate or delete account</p>
              <p className="text-xs text-zinc-500">
                Temporarily deactivate your account or permanently remove your profile and saved addresses.
              </p>
              <div className="flex flex-wrap gap-2">
                {user.role !== 'SUPER_ADMIN' && (
                  <button
                    type="button"
                    onClick={handleDeactivateAccount}
                    className="px-4 py-2 text-xs font-medium text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/30"
                  >
                    Deactivate temporarily
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDeleteDialogOpen(true)}
                  className="px-4 py-2 text-xs font-medium text-red-700 border border-red-300 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  Delete my account
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-6 space-y-3">
            {addresses.length === 0 ? (
              <p className="text-sm text-zinc-500 p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                No saved addresses yet. Add one on the right.
              </p>
            ) : (
              addresses.map((a) => (
                <div
                  key={a.id}
                  className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-semibold flex items-center gap-2">
                      {a.label} · {a.recipientName}
                      {a.isDefault && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                          Default
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                      {a.houseNumber}
                      {a.apartment ? `, ${a.apartment}` : ''}, {a.street}
                    </p>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {a.city}, {a.state} — {a.pincode} · {a.phone}
                    </p>
                    <div className="flex items-center gap-3 mt-2 text-xs">
                      <button
                        type="button"
                        onClick={() => handleEditAddress(a)}
                        className="font-medium text-[#D9480F] hover:underline"
                      >
                        Edit
                      </button>
                      {!a.isDefault && (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultAddress(a.id)}
                          className="text-zinc-500 hover:underline"
                        >
                          Set as default
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteAddress(a.id)}
                    aria-label="Delete address"
                    className="p-2 text-zinc-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleAddAddress}
            className="md:col-span-6 p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                {editingAddressId ? 'Edit address' : 'Add new address'}
              </h2>
              {editingAddressId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingAddressId(null);
                    setHouseNumber('');
                    setApartment('');
                    setStreet('');
                    setLandmark('');
                    setPincode('');
                  }}
                  className="text-xs text-zinc-500 hover:underline"
                >
                  Cancel edit
                </button>
              )}
            </div>
            <div className="flex gap-2">
              {(['Home', 'Work', 'Other'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLabel(l)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                    label === l
                      ? 'bg-[#D9480F] text-white border-[#D9480F]'
                      : 'border-zinc-200 dark:border-zinc-700'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
            <input
              type="text"
              required
              placeholder="Recipient name"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="tel"
              required
              placeholder="10-digit Indian mobile"
              value={addrPhone}
              onChange={(e) => setAddrPhone(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="text"
              required
              placeholder="House / Flat number"
              value={houseNumber}
              onChange={(e) => setHouseNumber(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="text"
              placeholder="Apartment / Building (optional)"
              value={apartment}
              onChange={(e) => setApartment(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="text"
              required
              placeholder="Street / Colony"
              value={street}
              onChange={(e) => setStreet(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Landmark"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                required
                maxLength={6}
                placeholder="6-digit Pincode"
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 text-sm font-semibold text-white bg-[#D9480F] rounded-lg"
            >
              {editingAddressId ? 'Update address' : 'Save address'}
            </button>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={deleteDialogOpen}
        title="Delete your account?"
        message="This permanently removes your Khao Ji account and saved addresses. This action cannot be undone."
        confirmLabel="Delete account"
        destructive
        onConfirm={handleDeleteAccount}
        onCancel={() => setDeleteDialogOpen(false)}
      />
    </div>
  );
}
