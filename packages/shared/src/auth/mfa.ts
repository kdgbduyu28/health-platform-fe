import type { Session } from '@supabase/supabase-js';

/// Two-step sign-in: a password (or Google, or an emailed code) and then a
/// 6-digit code from an authenticator app.
///
/// Supabase marks each session's access token with how it was proved:
/// `aal1` after the first step, `aal2` once an authenticator code was also
/// checked. An account with a verified authenticator is refused by the
/// database at `aal1` (see the backend's mfa_and_problem_reports migration),
/// so the apps treat such a session as not signed in yet and ask for the
/// code. Worked out from the session alone, without a network call, so the
/// router can decide on the spot.

export type AssuranceLevel = 'aal1' | 'aal2';

/// The assurance level [session]'s access token carries; null signed out.
export function sessionAal(session: Session | null): AssuranceLevel | null {
  if (session == null) return null;
  return decodeJwtPayload(session.access_token)?.aal === 'aal2' ? 'aal2' : 'aal1';
}

/// Whether the account behind [session] has an authenticator it has
/// finished setting up.
export function hasVerifiedFactor(session: Session | null): boolean {
  return (session?.user.factors ?? []).some((f) => f.status === 'verified');
}

/// Signed in with a password, but the account wants its authenticator code
/// too before anything is shown.
export function sessionNeedsMfa(session: Session | null): boolean {
  return session != null && hasVerifiedFactor(session) && sessionAal(session) !== 'aal2';
}

/// What the apps hold about sign-in once Supabase has reported a session
/// (see AuthState in state/platform).
export function authStateFor(session: Session | null): { ready: true; session: Session | null; mfaPending: boolean } {
  return { ready: true, session, mfaPending: sessionNeedsMfa(session) };
}

/// Signed in as far as the router and the idle lock are concerned: a
/// session, its two-step code entered if the account has one, and not in
/// the middle of a password reset (which signs the user in before they have
/// chosen a new password).
export function isFullySignedIn(auth: { session: Session | null; mfaPending: boolean }, resettingPassword: boolean): boolean {
  return auth.session != null && !auth.mfaPending && !resettingPassword;
}

/// Whether going from [before] to [next] is a person signing in just now,
/// rather than the app opening on a saved session or a token being renewed.
///
/// [returning]: this page was opened by coming back from Google or from the
/// emailed confirmation link, so its first session is a new one.
export function isFreshSignIn(
  before: { ready: boolean; session: Session | null; mfaPending: boolean },
  next: Session | null,
  returning: boolean,
): boolean {
  if (next == null) return false;
  if (!before.ready) return returning;
  if (before.session?.user.id !== next.user.id) return true;
  // The same session, its two-step code now entered.
  return before.mfaPending && !sessionNeedsMfa(next);
}

/// An authenticator code as typed: digits only, spaces allowed.
export function cleanTotpCode(raw: string): string | null {
  const digits = raw.replace(/\s+/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

/// The middle part of a JWT, read without checking its signature: only to
/// decide what to show. The database checks the real thing.
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, '=');
    const json = decodeURIComponent(
      Array.from(globalThis.atob(padded), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''),
    );
    const value = JSON.parse(json);
    return value != null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
