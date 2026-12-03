import React, { useEffect, useState } from 'react';
import { X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../lib/api';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register' | 'reset';
  onClose: () => void;
  onSuccess?: () => void;
}

export function AuthModal({ open, initialMode = 'login', onClose, onSuccess }: AuthModalProps) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [simulatedTokenBanner, setSimulatedTokenBanner] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      setFieldErrors({});
      setStatusMessage(null);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setStatusMessage(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        await login(email, password);
        onSuccess?.();
        onClose();
      } else if (mode === 'register') {
        await register({ email, password, fullName, phone });
        onSuccess?.();
        onClose();
      } else {
        if (!simulatedTokenBanner && !resetToken) {
          const res = await apiRequest<{ message: string; simulatedResetToken?: string }>(
            '/api/auth/password-reset/request',
            { method: 'POST', body: { email } },
          );
          if (res.simulatedResetToken) {
            setSimulatedTokenBanner(res.simulatedResetToken);
            setResetToken(res.simulatedResetToken);
          }
          setStatusMessage(res.message);
        } else {
          const res = await apiRequest<{ message: string }>('/api/auth/password-reset/confirm', {
            method: 'POST',
            body: { token: resetToken, newPassword },
          });
          setStatusMessage(res.message);
          setSimulatedTokenBanner(null);
          setMode('login');
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      } else {
        setError('Unable to complete request. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const quickDemoLogin = async (demoEmail: string) => {
    setError(null);
    setFieldErrors({});
    setLoading(true);
    try {
      await login(demoEmail, 'MeridianDemo!2026');
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="auth-modal-title" className="text-lg font-semibold text-slate-900">
            {mode === 'login' ? 'Sign In to Meridian Air' : mode === 'register' ? 'Create Passenger Account' : 'Reset Password'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg text-xs font-medium">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`py-1.5 rounded-md transition-colors ${mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`py-1.5 rounded-md transition-colors ${mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => setMode('reset')}
              className={`py-1.5 rounded-md transition-colors ${mode === 'reset' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              Reset
            </button>
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {statusMessage && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <p>{statusMessage}</p>
                {simulatedTokenBanner && (
                  <p className="mt-1 text-xs font-mono break-all text-emerald-800">
                    Simulated Reset Token: {simulatedTokenBanner}
                  </p>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Elena Vance"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-700"
                  />
                  {fieldErrors.fullName && <p className="mt-1 text-xs text-red-700">{fieldErrors.fullName}</p>}
                </div>
                <div>
                  <label htmlFor="auth-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number
                  </label>
                  <input
                    id="auth-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1-415-555-0142"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-700"
                  />
                  {fieldErrors.phone && <p className="mt-1 text-xs text-red-700">{fieldErrors.phone}</p>}
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-700"
              />
              {fieldErrors.email && <p className="mt-1 text-xs text-red-700">{fieldErrors.email}</p>}
            </div>

            {mode !== 'reset' && (
              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-700"
                />
                {fieldErrors.password && <p className="mt-1 text-xs text-red-700">{fieldErrors.password}</p>}
              </div>
            )}

            {mode === 'reset' && simulatedTokenBanner && (
              <>
                <div>
                  <label htmlFor="auth-reset-token" className="block text-xs font-medium text-slate-700 mb-1">
                    Reset Token
                  </label>
                  <input
                    id="auth-reset-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="auth-new-pass" className="block text-xs font-medium text-slate-700 mb-1">
                    New Password
                  </label>
                  <input
                    id="auth-new-pass"
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  {fieldErrors.newPassword && <p className="mt-1 text-xs text-red-700">{fieldErrors.newPassword}</p>}
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors"
            >
              {loading
                ? 'Submitting...'
                : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Account'
                    : simulatedTokenBanner
                      ? 'Confirm Password Reset'
                      : 'Request Simulated Reset Link'}
            </button>
          </form>

          {mode === 'login' && (
            <div className="pt-4 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500 mb-2.5">
                Demonstration Role Quick Sign-In (Simulated Accounts)
              </p>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => quickDemoLogin('passenger@meridianair.demo')}
                  className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  Passenger
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => quickDemoLogin('support@meridianair.demo')}
                  className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  Support Staff
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => quickDemoLogin('admin@meridianair.demo')}
                  className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  Administrator
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
