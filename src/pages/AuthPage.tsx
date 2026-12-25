import React, { useEffect, useState } from 'react';
import { Bike, MailCheck, Store, User as UserIcon } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiError, apiFetch } from '../lib/api';
import { getHomeRouteForUser, type User } from '../lib/types';

interface DemoAccountOption {
  key: 'CUSTOMER' | 'RESTAURANT_OWNER' | 'DELIVERY_PARTNER';
  label: string;
  subtitle: string;
  name: string;
  email: string;
  redirectTo: string;
}

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { navigate, setSession, toast } = useApp();
  const [authTab, setAuthTab] = useState<'email' | 'otp' | 'forgot'>('email');
  const [accountType, setAccountType] = useState<'CUSTOMER' | 'RESTAURANT' | 'DELIVERY'>('CUSTOMER');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [serviceArea, setServiceArea] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [pendingPartnerApp, setPendingPartnerApp] = useState<{
    type: 'RESTAURANT' | 'DELIVERY';
    name: string;
    businessName?: string;
    phone: string;
    email: string;
    area: string;
  } | null>(null);

  // Email verification step (blocks unverified accounts from signing in)
  const [verifyPendingEmail, setVerifyPendingEmail] = useState<string | null>(null);
  const [emailCode, setEmailCode] = useState('');
  const [emailVerifyNotice, setEmailVerifyNotice] = useState('');
  const [devEmailCode, setDevEmailCode] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [resetRequested, setResetRequested] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [devResetToken, setDevResetToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountOption[]>([]);
  const [launchingDemo, setLaunchingDemo] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ available: boolean; accounts: DemoAccountOption[] }>('/api/auth/demo-availability')
      .then((res) => {
        if (res.available && Array.isArray(res.accounts)) setDemoAccounts(res.accounts);
      })
      .catch(() => {});
  }, []);

  const handleDemoSignIn = async (acct: DemoAccountOption) => {
    setError('');
    setLaunchingDemo(acct.key);
    try {
      const res = await apiFetch<{ token: string; user: User; redirectTo: string }>(
        '/api/auth/demo-session',
        { method: 'POST', body: JSON.stringify({ role: acct.key }) }
      );
      setSession(res.token, res.user);
      toast(`Previewing ${acct.label} dashboard as ${res.user.name}`, 'success');
      navigate(res.redirectTo || getHomeRouteForUser(res.user));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to start demo session', 'error');
    } finally {
      setLaunchingDemo(null);
    }
  };

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setSession(res.token, res.user);
        toast(`Welcome back, ${res.user.name}`, 'success');
        navigate(getHomeRouteForUser(res.user));
        return;
      }

      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        setSubmitting(false);
        return;
      }
      if (!termsAccepted) {
        setError('Please accept the Terms & Conditions and Privacy Policy.');
        setSubmitting(false);
        return;
      }
      if (accountType !== 'CUSTOMER') {
        if (!/^[6-9]\d{9}$/.test(phone.trim())) {
          setError('Please enter a valid 10-digit Indian mobile number for partner applications.');
          setSubmitting(false);
          return;
        }
        if (serviceArea.trim().length < 2) {
          setError('Please enter your service area or locality.');
          setSubmitting(false);
          return;
        }
        if (accountType === 'RESTAURANT' && businessName.trim().length < 2) {
          setError('Please enter your restaurant or kitchen name.');
          setSubmitting(false);
          return;
        }
      }

      const partnerPayload =
        accountType !== 'CUSTOMER'
          ? {
              type: accountType,
              name: name.trim(),
              businessName: accountType === 'RESTAURANT' ? businessName.trim() : undefined,
              phone: phone.trim(),
              email: email.trim().toLowerCase(),
              area: serviceArea.trim(),
            }
          : null;

      const res = await apiFetch<{
        requiresVerification?: boolean;
        email?: string;
        sent?: boolean;
        message?: string;
        devPreviewCode?: string;
        token?: string;
        user?: User;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          phone: phone.trim() || undefined,
          password,
          termsAccepted: true,
          policyVersion: '2026-01',
          referralCode: referralCode.trim().toUpperCase() || undefined,
          ...(partnerPayload
            ? {
                partnerApplication: {
                  type: partnerPayload.type,
                  businessName: partnerPayload.businessName,
                  area: partnerPayload.area,
                },
              }
            : {}),
        }),
      });

      if (res.requiresVerification) {
        const target = (res.email || email).trim().toLowerCase();
        setPendingPartnerApp(partnerPayload ? { ...partnerPayload, email: target } : null);
        setVerifyPendingEmail(target);
        setEmailVerifyNotice(res.message || `Enter the 6-digit code sent to ${target}.`);
        setDevEmailCode(res.devPreviewCode || null);
        setEmailCode('');
        setResendCooldown(!res.sent && !res.devPreviewCode ? 0 : 60);
        toast('Enter the verification code to create your account.', 'info');
        return;
      }

      if (res.token && res.user) {
        setSession(res.token, res.user);
        if (partnerPayload) {
          try {
            await apiFetch('/api/onboarding/partner', {
              method: 'POST',
              headers: { Authorization: `Bearer ${res.token}` },
              body: JSON.stringify(partnerPayload),
            });
            toast('Account created and partner application submitted for Super Admin review.', 'success');
          } catch (partnerErr) {
            toast(
              partnerErr instanceof Error
                ? `Account created, but application failed: ${partnerErr.message}`
                : 'Account created, please submit your partner application on the dashboard.',
              'info'
            );
          }
          navigate(
            partnerPayload.type === 'RESTAURANT' ? '/restaurant-dashboard' : '/delivery-dashboard'
          );
          return;
        }
        toast('Account created!', 'success');
        navigate(getHomeRouteForUser(res.user));
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
        const target = email.trim().toLowerCase();
        setVerifyPendingEmail(target);
        setEmailVerifyNotice('Your email is not verified yet. Click "Resend code" to receive a 6-digit code.');
        setDevEmailCode(null);
        setEmailCode('');
        setError('');
        toast('Please verify your email before signing in.', 'info');
      } else {
        setError(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyPendingEmail) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        token: string;
        user: User;
        partnerApplicationCreated?: boolean;
      }>('/api/auth/email/verify', {
        method: 'POST',
        body: JSON.stringify({ email: verifyPendingEmail, code: emailCode.trim() }),
      });
      setVerifyPendingEmail(null);
      setDevEmailCode(null);
      setSession(res.token, res.user);
      if (pendingPartnerApp) {
        const partnerPayload = pendingPartnerApp;
        setPendingPartnerApp(null);
        if (res.partnerApplicationCreated) {
          toast('Email verified and partner application submitted for Super Admin review.', 'success');
        } else {
          try {
            await apiFetch('/api/onboarding/partner', {
              method: 'POST',
              headers: { Authorization: `Bearer ${res.token}` },
              body: JSON.stringify(partnerPayload),
            });
            toast('Email verified and partner application submitted for Super Admin review.', 'success');
          } catch (partnerErr) {
            toast(
              partnerErr instanceof Error
                ? `Email verified, but application failed: ${partnerErr.message}`
                : 'Email verified — please submit your partner application on the dashboard.',
              'info'
            );
          }
        }
        navigate(
          partnerPayload.type === 'RESTAURANT' ? '/restaurant-dashboard' : '/delivery-dashboard'
        );
        return;
      }
      toast(`Email verified! Welcome, ${res.user.name}.`, 'success');
      navigate(getHomeRouteForUser(res.user));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendEmailCode = async () => {
    if (!verifyPendingEmail || resendCooldown > 0) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ sent?: boolean; message: string; devPreviewCode?: string }>(
        '/api/auth/email/resend',
        {
          method: 'POST',
          body: JSON.stringify({ email: verifyPendingEmail }),
        }
      );
      setEmailVerifyNotice(res.message);
      setDevEmailCode(res.devPreviewCode || null);
      setResendCooldown(60);
      toast(res.message, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestOtp = async () => {
    setError('');
    setPreviewOtp(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ sent: boolean; message: string; devPreviewOtp?: string }>(
        '/api/auth/otp/request',
        { method: 'POST', body: JSON.stringify({ phone: phone.trim() }) }
      );
      setOtpSent(true);
      setOtp('');
      setPreviewOtp(res.devPreviewOtp || null);
      setResendCooldown(60);
      toast(res.message, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ phone: phone.trim(), otp: otp.trim(), name: name.trim() || undefined }),
      });
      setSession(res.token, res.user);
      toast(`Signed in as ${res.user.name}`, 'success');
      navigate(getHomeRouteForUser(res.user));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; devResetToken?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: JSON.stringify({ email: email.trim() }) }
      );
      setResetRequested(true);
      if (res.devResetToken) {
        setDevResetToken(res.devResetToken);
        setResetToken(res.devResetToken);
      }
      toast(res.message, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start password reset.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          token: resetToken.trim(),
          newPassword,
        }),
      });
      toast(res.message, 'success');
      setResetRequested(false);
      setDevResetToken(null);
      setResetToken('');
      setNewPassword('');
      setAuthTab('email');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  // Dedicated Email Verification View
  if (verifyPendingEmail) {
    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="p-8 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-5">
          <div className="flex items-start gap-3">
            <MailCheck className="w-6 h-6 text-[#D9480F] shrink-0 mt-0.5" />
            <div>
              <h1 className="font-display text-2xl font-bold">Verify your email</h1>
              <p className="mt-1 text-sm text-zinc-500">
                Enter the 6-digit verification code for{' '}
                <span className="font-medium text-zinc-900 dark:text-zinc-100 break-all">
                  {verifyPendingEmail}
                </span>
              </p>
            </div>
          </div>

          {emailVerifyNotice && (
            <p className="text-xs text-zinc-600 dark:text-zinc-400 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              {emailVerifyNotice}
            </p>
          )}

          {devEmailCode && (
            <p className="text-xs p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 font-mono">
              Preview code (configure SMTP secrets for real emails): <strong>{devEmailCode}</strong>
            </p>
          )}

          <form onSubmit={handleVerifyEmail} className="space-y-4">
            <input
              type="text"
              inputMode="numeric"
              required
              maxLength={6}
              value={emailCode}
              onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter 6-digit code"
              className="w-full px-3.5 py-2.5 text-center text-lg font-mono tracking-[0.4em] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={submitting || emailCode.trim().length !== 6}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg"
            >
              {submitting ? 'Verifying...' : 'Verify Email & Sign In'}
            </button>
          </form>

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              disabled={submitting || resendCooldown > 0}
              onClick={handleResendEmailCode}
              className="font-semibold text-[#D9480F] hover:underline disabled:text-zinc-400 disabled:no-underline"
            >
              {resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : 'Resend code'}
            </button>
            <button
              type="button"
              onClick={() => {
                setVerifyPendingEmail(null);
                setDevEmailCode(null);
                setError('');
              }}
              className="text-zinc-500 hover:underline"
            >
              Use a different email
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="p-8 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {authTab === 'forgot'
              ? 'Reset your password'
              : mode === 'login'
              ? 'Sign in to Khao Ji'
              : 'Create your account'}
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            {authTab === 'forgot'
              ? 'Request a one-time reset token and choose a new password.'
              : mode === 'register'
              ? 'We will send a 6-digit code first. Your account is created only after verification.'
              : 'Save addresses, track orders, and earn loyalty rewards.'}
          </p>
        </div>

        {/* Auth method switch */}
        {authTab !== 'forgot' && (
          <div className="grid grid-cols-2 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setAuthTab('email');
                setError('');
              }}
              className={`py-2 rounded-md transition-colors ${
                authTab === 'email'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Email & Password
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('otp');
                setError('');
              }}
              className={`py-2 rounded-md transition-colors ${
                authTab === 'otp'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Phone OTP
            </button>
          </div>
        )}

        {authTab === 'forgot' ? (
          !resetRequested ? (
            <form onSubmit={handleForgotRequest} className="space-y-4">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Your account email address"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg"
              >
                {submitting ? 'Generating reset...' : 'Send reset token'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('email');
                  setError('');
                }}
                className="w-full text-xs text-zinc-500 hover:underline"
              >
                Back to sign in
              </button>
            </form>
          ) : (
            <form onSubmit={handleResetPassword} className="space-y-4">
              {devResetToken && (
                <p className="text-xs p-2.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 break-all">
                  SMTP email is not configured yet — preview one-time reset token:{' '}
                  <strong className="font-mono">{devResetToken}</strong>
                </p>
              )}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                placeholder="Paste one-time reset token"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 8 characters)"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg"
              >
                {submitting ? 'Updating password...' : 'Update password'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetRequested(false);
                  setDevResetToken(null);
                  setAuthTab('email');
                  setError('');
                }}
                className="w-full text-xs text-zinc-500 hover:underline"
              >
                Cancel
              </button>
            </form>
          )
        ) : authTab === 'email' ? (
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Account type</p>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-[11px] font-semibold">
                    {(
                      [
                        ['CUSTOMER', 'Customer'],
                        ['RESTAURANT', 'Restaurant'],
                        ['DELIVERY', 'Delivery'],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setAccountType(value)}
                        className={`py-2 rounded-md transition-colors ${
                          accountType === value
                            ? 'bg-white dark:bg-zinc-900 text-[#D9480F] shadow-sm'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {accountType !== 'CUSTOMER' && (
                    <p className="text-[11px] text-zinc-500">
                      Starts as a standard account until Super Admin approves your{' '}
                      {accountType === 'RESTAURANT' ? 'kitchen' : 'delivery rider'} request.
                    </p>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={accountType === 'RESTAURANT' ? 'Owner full name' : 'Full name'}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                {accountType === 'RESTAURANT' && (
                  <input
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Restaurant / kitchen name"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                )}
                <input
                  type="tel"
                  required={accountType !== 'CUSTOMER'}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={
                    accountType === 'CUSTOMER'
                      ? '10-digit Indian mobile (optional)'
                      : '10-digit Indian mobile (required)'
                  }
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                {accountType !== 'CUSTOMER' && (
                  <input
                    type="text"
                    required
                    value={serviceArea}
                    onChange={(e) => setServiceArea(e.target.value)}
                    placeholder="Service area / locality (required)"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                  />
                )}
              </>
            )}
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            <input
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'Password (min 8 characters)' : 'Password'}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            {mode === 'register' && (
              <>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="text"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  placeholder="Referral code (optional · earn +50 pts)"
                  className="w-full px-3.5 py-2.5 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <label className="flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="mt-0.5 accent-[#D9480F]"
                  />
                  <span>
                    I accept Khao Ji&apos;s{' '}
                    <span className="font-medium text-zinc-900 dark:text-zinc-200">
                      Terms &amp; Conditions
                    </span>{' '}
                    and{' '}
                    <span className="font-medium text-zinc-900 dark:text-zinc-200">
                      Privacy Policy
                    </span>{' '}
                    (v2026-01).
                  </span>
                </label>
              </>
            )}

            {mode === 'login' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('forgot');
                    setError('');
                  }}
                  className="text-xs font-medium text-[#D9480F] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            )}

            {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg transition-colors"
            >
              {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Verify email & create account'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <input
              type="tel"
              required
              disabled={otpSent}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setPreviewOtp(null);
              }}
              placeholder="10-digit Indian mobile number"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 disabled:opacity-70"
            />
            {!otpSent ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleRequestOtp}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg"
              >
                {submitting ? 'Sending...' : 'Send OTP'}
              </button>
            ) : (
              <>
                {previewOtp && (
                  <p className="text-xs p-2.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 font-mono">
                    SMS gateway unconfigured — preview OTP: <strong>{previewOtp}</strong>
                  </p>
                )}
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name (optional, for new accounts)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 6-digit OTP"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <button
                  type="submit"
                  disabled={submitting || otp.trim().length !== 6}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] disabled:opacity-60 rounded-lg"
                >
                  {submitting ? 'Verifying...' : 'Verify & Sign in'}
                </button>
                <div className="flex items-center justify-between pt-1 text-xs">
                  <button
                    type="button"
                    disabled={submitting || resendCooldown > 0}
                    onClick={handleRequestOtp}
                    className="font-semibold text-[#D9480F] hover:underline disabled:text-zinc-400 disabled:no-underline"
                  >
                    {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtp('');
                      setPreviewOtp(null);
                      setError('');
                    }}
                    className="text-zinc-500 hover:underline"
                  >
                    Change number
                  </button>
                </div>
              </>
            )}
            {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
          </form>
        )}

        {demoAccounts.length > 0 && (
          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Quick Demo Accounts
              </p>
              <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                Demo Sandbox
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
              Jump directly into each dashboard with preloaded sample orders, reviews, and live tracking:
            </p>
            <div className="space-y-2">
              {demoAccounts.map((acct) => {
                const Icon =
                  acct.key === 'RESTAURANT_OWNER'
                    ? Store
                    : acct.key === 'DELIVERY_PARTNER'
                    ? Bike
                    : UserIcon;
                return (
                  <button
                    key={acct.key}
                    type="button"
                    disabled={launchingDemo !== null}
                    onClick={() => handleDemoSignIn(acct)}
                    className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:border-[#D9480F] hover:bg-orange-50/40 dark:hover:bg-orange-950/20 text-left flex items-center justify-between gap-3 transition-colors disabled:opacity-60"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 text-[#D9480F] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {acct.label}{' '}
                          <span className="font-normal text-zinc-500">· {acct.email}</span>
                        </p>
                        <p className="text-[11px] text-zinc-500 truncate">{acct.subtitle}</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-[#D9480F] shrink-0">
                      {launchingDemo === acct.key ? 'Opening…' : 'Open →'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 text-center text-sm text-zinc-600 dark:text-zinc-400">
          {mode === 'login' ? (
            <>
              New to Khao Ji?{' '}
              <button
                type="button"
                onClick={() => navigate('/register')}
                className="font-semibold text-[#D9480F] hover:underline"
              >
                Create account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="font-semibold text-[#D9480F] hover:underline"
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
