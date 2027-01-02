import type { Session } from '@supabase/supabase-js';
import { describe, expect, test } from 'vitest';

import { clinicSlugOf } from '../src/app/paths';
import { type RedirectInput, decideRedirect } from '../src/app/redirect';
import { authStateFor, isFreshSignIn, isFullySignedIn } from '../src/auth/mfa';
import type { AppRole } from '../src/models/app_role';
import { Clinic } from '../src/models/clinic';
import { ClinicPage } from '../src/models/clinic_page';
import { ClinicMembership } from '../src/models/membership';
import { Patient } from '../src/models/patient';
import { type AsyncValue, asyncData } from '../src/queries/async_value';

// Sign-in as the shell sees it: Supabase reports a session, authStateFor
// works out whether a two-step code is still owed, isFullySignedIn decides
// whether the router treats the visitor as signed in, and decideRedirect
// sends them on.

const b64url = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const session = (aal: 'aal1' | 'aal2', verifiedFactor: boolean): Session =>
  ({
    access_token: `${b64url({ alg: 'HS256' })}.${b64url({ sub: 'u1', aal })}.sig`,
    user: { id: 'u1', factors: verifiedFactor ? [{ status: 'verified' }] : [] },
  }) as unknown as Session;

const dtouch = Clinic.fromJson({ id: 'dt', name: 'D-Touch Dental Clinic', slug: 'dtouchdental', type: 'dental', clinic_type: { display_name: 'Dental' } });
const chart = new Patient('chart-dt', 'person-1', 'dt', 'Juan dela Cruz', '0917', '', null, null, null, null, null, null, true);
const doctorAt = ClinicMembership.fromJson({ profile_id: 'u1', clinic_id: 'dt', role: 'doctor', branch_locked: false });

/// Follows redirects from [location] the way the router does.
function land(location: string, app: AppRole, signedIn: boolean): string {
  let at = location;
  for (let hops = 0; hops < 10; hops++) {
    const [path, query = ''] = at.split('?');
    const slug = clinicSlugOf(path);
    const input: RedirectInput = {
      app,
      hasLanding: app === 'patient',
      path,
      search: query === '' ? '' : `?${query}`,
      signedIn,
      kiosk: null,
      lastClinicSlug: null,
      clinics: asyncData(signedIn ? [dtouch] : []),
      clinicPage: asyncData(slug === 'dtouchdental' ? new ClinicPage(dtouch) : null) as AsyncValue<ClinicPage | null>,
      memberships: asyncData(app === 'patient' ? [] : [doctorAt]),
      myPatients: asyncData(app === 'patient' ? [chart] : []),
    };
    const d = decideRedirect(input);
    if (d.kind === 'stay') return at;
    if (d.kind === 'wait') throw new Error(`waiting at ${at}`);
    at = d.to;
  }
  throw new Error(`redirect loop from ${location}`);
}

const signedInAs = (s: Session | null, resetting = false) => isFullySignedIn(authStateFor(s), resetting);

describe('sign-in state', () => {
  test('no session is signed out', () => {
    expect(authStateFor(null)).toEqual({ ready: true, session: null, mfaPending: false });
    expect(signedInAs(null)).toBe(false);
  });

  test('a password alone signs in an account without an authenticator', () => {
    const s = session('aal1', false);
    expect(authStateFor(s).mfaPending).toBe(false);
    expect(signedInAs(s)).toBe(true);
  });

  test('an account with an authenticator still owes its code after the password', () => {
    const s = session('aal1', true);
    expect(authStateFor(s).mfaPending).toBe(true);
    expect(signedInAs(s)).toBe(false);
  });

  test('the code entered (aal2), the session counts', () => {
    expect(signedInAs(session('aal2', true))).toBe(true);
  });

  test('a password-reset link signs in, but not as far as the app is concerned', () => {
    expect(signedInAs(session('aal1', false), true)).toBe(false);
    expect(signedInAs(session('aal2', true), true)).toBe(false);
  });
});

describe('a fresh sign-in, which gets the "You\'re signed in" page', () => {
  const opening = { ready: false, session: null, mfaPending: false };
  const signedOut = authStateFor(null);
  const plain = session('aal1', false);

  test('a password typed just now', () => {
    expect(isFreshSignIn(signedOut, plain, false)).toBe(true);
  });

  test('not opening the app on a saved session, nor a renewed token', () => {
    expect(isFreshSignIn(opening, plain, false)).toBe(false);
    expect(isFreshSignIn(authStateFor(plain), session('aal1', false), false)).toBe(false);
  });

  test('coming back from Google', () => {
    expect(isFreshSignIn(opening, plain, true)).toBe(true);
  });

  test('a two-step code entered, even after a reload between the steps', () => {
    expect(isFreshSignIn(authStateFor(session('aal1', true)), session('aal2', true), false)).toBe(true);
  });

  test('not signing out', () => {
    expect(isFreshSignIn(authStateFor(plain), null, false)).toBe(false);
  });
});

describe('where sign-in lands', () => {
  test('signed out, a deep link asks for sign-in and remembers the way back', () => {
    expect(land('/dtouchdental/appointments', 'patient', signedInAs(null))).toBe('/dtouchdental/sign-in?next=%2Fdtouchdental%2Fappointments');
  });

  test('waiting on the two-step code, the patient is still held at sign-in', () => {
    const pending = signedInAs(session('aal1', true));
    expect(land('/dtouchdental/appointments', 'patient', pending)).toBe('/dtouchdental/sign-in?next=%2Fdtouchdental%2Fappointments');
  });

  test('once the code is entered, sign-in follows ?next=', () => {
    const done = signedInAs(session('aal2', true));
    expect(land('/dtouchdental/sign-in?next=%2Fdtouchdental%2Fappointments', 'patient', done)).toBe('/dtouchdental/appointments');
  });

  test('staff waiting on the code stay on their sign-in too', () => {
    const pending = signedInAs(session('aal1', true));
    expect(land('/dtouchdental/schedule', 'doctor', pending)).toMatch(/^\/dtouchdental\/sign-in/);
    const done = signedInAs(session('aal2', true));
    expect(land('/dtouchdental/sign-in', 'doctor', done)).not.toMatch(/sign-in/);
  });
});
