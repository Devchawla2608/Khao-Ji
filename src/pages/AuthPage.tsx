import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import type { User } from '../lib/types';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { navigate, setSession, toast } = useApp();
  const [authTab, setAuthTab] = useState<'email' | 'otp' | 'forgot'>('email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [resetRequested, setResetRequested] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [devResetToken, setDevResetToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { email, password }
          : {
              name,
              email,
              phone: phone.trim() || undefined,
              password,
              referralCode: referralCode.trim().toUpperCase() || undefined,
            };
      const res = await apiFetch<{ token: string; user: User }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setSession(res.token, res.user);
      toast(mode === 'login' ? `Welcome back, ${res.user.name}` : 'Account created!', 'success');
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestOtp = async () => {
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ sent: boolean; message: string; devPreviewOtp?: string }>(
        '/api/auth/otp/request',
        { method: 'POST', body: JSON.stringify({ phone: phone.trim() }) }
      );
      setOtpSent(true);
      if (res.devPreviewOtp) setPreviewOtp(res.devPreviewOtp);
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
      navigate('/');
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
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit Indian mobile (optional)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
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
              <input
                type="text"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                placeholder="Referral code (optional · earn +50 pts)"
                className="w-full px-3.5 py-2.5 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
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
              {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit Indian mobile number"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
            {!otpSent ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleRequestOtp}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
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
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name (if new account)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="Enter 6-digit OTP"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#D9480F] hover:bg-[#C2410C] rounded-lg"
                >
                  {submitting ? 'Verifying...' : 'Verify & Sign in'}
                </button>
              </>
            )}
            {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
          </form>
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
