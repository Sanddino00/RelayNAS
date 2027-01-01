import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, ArrowRight, Eye, EyeOff, RefreshCw, Users, AlertTriangle, X } from 'lucide-react';
import type { InvitePreview, UserProfile } from '../shared/types';
import { apiRequest } from '../client/api';
import { generateIdentityKeyPair } from '../client/cryptoClient';

export interface ReauthNotice {
  reason: string;
  username?: string | null;
}

interface AuthScreenProps {
  needsAdminSetup: boolean;
  reauthNotice?: ReauthNotice | null;
  onDismissReauthNotice?: () => void;
  pendingInvite?: InvitePreview | null;
  pendingInviteError?: string | null;
  onDismissPendingInvite?: () => void;
  onAuthenticated: (token: string, user: UserProfile, rememberMe: boolean) => void;
}

export function AuthScreen({
  needsAdminSetup,
  reauthNotice = null,
  onDismissReauthNotice,
  pendingInvite = null,
  pendingInviteError = null,
  onDismissPendingInvite,
  onAuthenticated,
}: AuthScreenProps) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState(reauthNotice?.username || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (reauthNotice?.username && !identifier) {
      setIdentifier(reauthNotice.username);
    }
  }, [reauthNotice?.username, identifier]);

  const activeMode = needsAdminSetup ? 'setup' : 'login';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (activeMode === 'setup') {
        if (password.length < 8) {
          throw new Error('Admin password must be at least 8 characters.');
        }
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match. Please re-enter to confirm.');
        }
        const keys = await generateIdentityKeyPair(password);
        const res = await apiRequest<{
          token: string;
          user: UserProfile;
        }>('/api/auth/bootstrap-admin', {
          method: 'POST',
          body: {
            username,
            displayName: displayName || username,
            email,
            password,
            ...keys,
          },
        });
        onAuthenticated(res.token, res.user, true);
      } else {
        const res = await apiRequest<{
          token: string;
          user: UserProfile;
        }>('/api/auth/login', {
          method: 'POST',
          body: { identifier, password, rememberMe },
        });
        onAuthenticated(res.token, res.user, rememberMe);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--rn-bg-main)] text-[var(--rn-text-primary)] grid lg:grid-cols-12">
      {/* Left architectural overview column */}
      <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between p-12 border-r border-[var(--rn-border)] bg-[var(--rn-bg-sidebar)]">
        <div>
          <div className="flex items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt="RelayNAS"
              className="w-9 h-9 rounded-lg object-cover ring-1 ring-[var(--rn-border)] shrink-0"
            />
            <span className="text-lg font-semibold tracking-tight font-[var(--font-display)] text-[var(--rn-text-primary)]">
              RelayNAS
            </span>
          </div>

          <h1 className="mt-14 text-3xl font-semibold tracking-tight text-[var(--rn-text-primary)] leading-tight max-w-md">
            Lightweight encrypted chat hosted directly on your TrueNAS.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-[var(--rn-text-secondary)] max-w-md">
            Serve your team over Cloudflare Tunnel or local LAN with end-to-end encrypted servers
            and private DMs, gzip-compressed attachments and custom media reactions, plus full
            browser-based administration.
          </p>

          <div className="mt-10 space-y-6 border-t border-[var(--rn-border)] pt-8 max-w-md">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--rn-text-primary)]">
                <Lock className="w-4 h-4 text-[var(--rn-accent)]" />
                <span>End-to-End AES-256-GCM Encryption</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--rn-text-muted)]">
                Both server channels and private direct messages are encrypted in your browser
                before transmission. The TrueNAS SQLite database only stores ciphertext.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--rn-text-primary)]">
                <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                <span>Admin-Managed Accounts &amp; External NAS Data</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--rn-text-muted)]">
                Only administrators create accounts and assign User+ server-creation privileges.
                All databases and compressed media live outside your build folder for safe updates.
              </p>
            </div>
          </div>
        </div>

        <div className="text-xs text-[var(--rn-text-muted)] font-mono tabular-nums">
          <span>TrueNAS SCALE Ready · Node 22 Alpine</span>
        </div>
      </aside>

      {/* Right auth form column */}
      <main className="lg:col-span-7 flex flex-col justify-center items-center px-6 py-12">
        <div className="w-full max-w-md">
          <div className="flex items-center gap-3 lg:hidden mb-8">
            <img
              src="/icons/icon-192.png"
              alt="RelayNAS"
              className="w-8 h-8 rounded-lg object-cover ring-1 ring-[var(--rn-border)] shrink-0"
            />
            <span className="text-base font-semibold text-[var(--rn-text-primary)]">RelayNAS</span>
          </div>

          {activeMode === 'setup' ? (
            <div>
              <p className="text-xs font-medium text-[var(--rn-accent)]">
                First-run TrueNAS initialization
              </p>
              <h2 className="mt-2 text-2xl font-semibold text-[var(--rn-text-primary)] tracking-tight">
                Claim Administrator Account
              </h2>
              <p className="mt-2 text-sm text-[var(--rn-text-muted)] leading-relaxed">
                Create the primary TrueNAS administrator account on this empty deployment. This
                setup locks permanently once completed — administrators create all additional
                accounts from the Admin Console.
              </p>
            </div>
          ) : (
            <div>
              <h2 className="text-2xl font-semibold text-[var(--rn-text-primary)] tracking-tight">
                Sign in to RelayNAS
              </h2>
              <p className="mt-1.5 text-sm text-[var(--rn-text-muted)]">
                Enter your username or email to unlock your encrypted channels and private DMs.
              </p>
            </div>
          )}

          {activeMode === 'login' && (pendingInvite || pendingInviteError) && (
            <div
              data-testid="auth-invite-preview"
              className={`mt-5 rounded-xl border p-3.5 flex items-start gap-3 ${
                pendingInvite && pendingInvite.usable
                  ? 'bg-[var(--rn-accent)]/10 border-[var(--rn-accent)]/35'
                  : 'bg-[#DC2626]/10 border-[#DC2626]/30'
              }`}
            >
              {pendingInvite ? (
                <div className="w-10 h-10 rounded-xl bg-[var(--rn-accent)]/20 border border-[var(--rn-accent)]/40 flex items-center justify-center text-sm font-bold text-[var(--rn-accent)] shrink-0">
                  {pendingInvite.serverIconText}
                </div>
              ) : (
                <AlertTriangle className="w-5 h-5 text-[#F87171] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                {pendingInvite ? (
                  <>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rn-accent)]">
                      Server Invite
                    </p>
                    <p className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                      {pendingInvite.serverName}
                    </p>
                    <p className="text-xs text-[var(--rn-text-muted)] mt-0.5 flex items-center gap-1.5">
                      <Users className="w-3 h-3 shrink-0" />
                      <span>
                        {pendingInvite.memberCount}{' '}
                        {pendingInvite.memberCount === 1 ? 'member' : 'members'} ·{' '}
                        {pendingInvite.usable
                          ? 'Sign in below to join'
                          : pendingInvite.reason || 'Invite expired or unavailable'}
                      </span>
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#FCA5A5] leading-relaxed">{pendingInviteError}</p>
                )}
              </div>
              {onDismissPendingInvite && (
                <button
                  type="button"
                  onClick={onDismissPendingInvite}
                  aria-label="Dismiss invite notice"
                  className="p-1 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {activeMode === 'login' && reauthNotice && (
            <div
              role="status"
              data-testid="reauth-notice-banner"
              className="mt-5 p-3.5 rounded-xl bg-[#D97706]/10 border border-[#D97706]/35 flex items-start gap-3"
            >
              <RefreshCw className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-semibold text-[#FDE68A]">
                  Sign in again to sync your updated encryption key
                </p>
                <p className="text-xs leading-relaxed text-[var(--rn-text-secondary)]">
                  {reauthNotice.reason}
                </p>
              </div>
              {onDismissReauthNotice && (
                <button
                  type="button"
                  onClick={onDismissReauthNotice}
                  aria-label="Dismiss re-authentication notice"
                  className="text-xs text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] shrink-0"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            {activeMode === 'login' ? (
              <div>
                <label
                  htmlFor="auth-identifier"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                >
                  Username or email
                </label>
                <input
                  id="auth-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin or you@homelab.local"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="auth-username"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                    >
                      Username
                    </label>
                    <input
                      id="auth-username"
                      type="text"
                      required
                      minLength={3}
                      maxLength={32}
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="admin"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-display-name"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                    >
                      Display name
                    </label>
                    <input
                      id="auth-display-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="NAS Admin"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                  >
                    Email address{' '}
                    <span className="text-[var(--rn-text-muted)] font-normal">(optional)</span>
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Optional (e.g. admin@homelab.local)"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                  />
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={activeMode === 'login' ? 1 : 8}
                  autoComplete={activeMode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={activeMode === 'login' ? 'Enter your password' : 'Minimum 8 characters'}
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {activeMode === 'setup' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                >
                  Confirm password
                </label>
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                />
              </div>
            )}

            {activeMode === 'login' && (
              <label
                htmlFor="auth-remember-me"
                className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-[var(--rn-text-secondary)]"
              >
                <input
                  id="auth-remember-me"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border border-[var(--rn-border)] bg-[var(--rn-bg-surface)] accent-[var(--rn-accent)] cursor-pointer"
                />
                <span>Keep me signed in on this device</span>
              </label>
            )}

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-60 text-sm font-medium text-white transition-colors"
            >
              <span>
                {submitting
                  ? activeMode === 'login'
                    ? 'Signing in...'
                    : 'Generating E2EE keys...'
                  : activeMode === 'setup'
                    ? 'Initialize Admin Account'
                    : 'Sign In'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {activeMode !== 'setup' && (
            <p className="mt-6 text-xs text-[var(--rn-text-muted)] leading-relaxed">
              Public sign-up is disabled. Accounts are created exclusively by your TrueNAS
              administrator, who can also grant <strong className="text-[var(--rn-text-secondary)]">User+</strong>{' '}
              server-creation access.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
