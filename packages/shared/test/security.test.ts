import type { Session } from '@supabase/supabase-js';
import { describe, expect, test } from 'vitest';

import { cleanTotpCode, decodeJwtPayload, hasVerifiedFactor, sessionAal, sessionNeedsMfa } from '../src/auth/mfa';
import { defaultIdleLockMinutes, idleLockMinutesFromWire, idleSignOutHours, idleVerdict } from '../src/state/idle_lock';
import { AppPreferences } from '../src/state/preferences';

// UTF-8, as a real token is; btoa alone would write Latin-1.
const b64url = (o: object) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const token = (claims: object) => `${b64url({ alg: 'HS256' })}.${b64url(claims)}.sig`;

function session(aal: string, factors: { status: string }[] = []): Session {
  return {
    access_token: token({ sub: 'u1', aal, name: 'Doña Ñora' }),
    user: { id: 'u1', factors },
  } as unknown as Session;
}

describe('two-step sign-in', () => {
  test('reads the assurance level from the access token', () => {
    expect(sessionAal(null)).toBeNull();
    expect(sessionAal(session('aal1'))).toBe('aal1');
    expect(sessionAal(session('aal2'))).toBe('aal2');
    expect(sessionAal({ access_token: 'garbage', user: {} } as unknown as Session)).toBe('aal1');
  });

  test('decodes non-ASCII claims', () => {
    expect(decodeJwtPayload(session('aal1').access_token)?.name).toBe('Doña Ñora');
  });

  test('asks for the code only when the account has a verified authenticator and the session has not passed it', () => {
    expect(sessionNeedsMfa(null)).toBe(false);
    expect(sessionNeedsMfa(session('aal1'))).toBe(false);
    expect(sessionNeedsMfa(session('aal1', [{ status: 'unverified' }]))).toBe(false);
    expect(sessionNeedsMfa(session('aal1', [{ status: 'verified' }]))).toBe(true);
    expect(sessionNeedsMfa(session('aal2', [{ status: 'verified' }]))).toBe(false);
    expect(hasVerifiedFactor(session('aal2', [{ status: 'unverified' }, { status: 'verified' }]))).toBe(true);
  });

  test('takes a code with spaces, and nothing but six digits', () => {
    expect(cleanTotpCode('123 456')).toBe('123456');
    expect(cleanTotpCode(' 123456 ')).toBe('123456');
    expect(cleanTotpCode('12345')).toBeNull();
    expect(cleanTotpCode('12345a')).toBeNull();
  });
});

describe('the idle lock', () => {
  const min = 60_000;

  test('locks after the chosen minutes, and signs out after hours', () => {
    const t = 1_000_000_000_000;
    expect(idleVerdict(t, null, 10)).toBe('active');
    expect(idleVerdict(t, t - 9 * min, 10)).toBe('active');
    expect(idleVerdict(t, t - 10 * min, 10)).toBe('lock');
    expect(idleVerdict(t, t - 10 * min, 15)).toBe('active');
    expect(idleVerdict(t, t - idleSignOutHours * 60 * min, 10)).toBe('signOut');
  });

  test('only offers the listed waits', () => {
    expect(idleLockMinutesFromWire(null)).toBe(defaultIdleLockMinutes);
    expect(idleLockMinutesFromWire('15')).toBe(15);
    expect(idleLockMinutesFromWire('7')).toBe(defaultIdleLockMinutes);
  });

  test('records activity per app without re-rendering the preference readers', () => {
    const p = AppPreferences.memory();
    const before = p.version.get();
    p.setLastActivity('doctor', 123);
    expect(p.lastActivity('doctor')).toBe(123);
    expect(p.lastActivity('admin')).toBeNull();
    expect(p.version.get()).toBe(before);
    p.setIdleLockMinutes(30);
    expect(p.idleLockMinutes).toBe(30);
    expect(p.version.get()).toBe(before + 1);
  });
});
