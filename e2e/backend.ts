import type { Route } from '@playwright/test';

import { type Account, clinic, clinicName, doctor, ids, password, service, smsCode, staffPin, totpCode } from './sample';

type Json = Record<string, any>;

/// An answer other than 200: `new Reply(409, { code: '23505', … })`.
export class Reply {
  constructor(
    readonly status: number,
    readonly body?: unknown,
  ) {}
}

/// One request the app made: `rpc/start_guest_booking`, `POST appointments`,
/// `auth/token`…
export type Call = { name: string; body: Json };

const year = 365 * 24 * 3600;

/// A token the apps can read, signed by nobody.
function token(account: Account, aal: 'aal1' | 'aal2'): string {
  const part = (value: Json) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  return [
    part({ alg: 'HS256', typ: 'JWT' }),
    part({ sub: account.id, email: account.email, role: 'authenticated', aud: 'authenticated', aal, iat: now, exp: now + year }),
    'unsigned',
  ].join('.');
}

/// Stands in for Supabase, inside the browser: every request to its address
/// ends here. A test changes what it holds before opening a page, and reads
/// back [calls].
export class Backend {
  readonly calls: Call[] = [];
  /// Requests to anywhere but the app and this. Any one fails the test.
  readonly blocked: string[] = [];

  /// Who can sign in, all with the sample password.
  accounts: Account[] = [];
  private current: Account | null = null;
  private aal: 'aal1' | 'aal2' = 'aal1';

  /// What each table reads as. RLS and filters are the database's own tests'
  /// business: put in only what the account would see.
  readonly tables: Record<string, Json[]> = {};

  /// What each database function answers.
  readonly rpc: Record<string, (args: Json) => unknown> = {
    clinic_by_slug: (a) => (a.p_slug === clinic.slug ? { ...clinic, services: [service], doctors: [doctor] } : null),
    available_slots: (a) => this.slots(a.p_date),
    guest_available_slots: (a) => this.slots(a.p_date),
    start_guest_booking: () => null,
    confirm_guest_booking: (a) => (a.p_code === smsCode ? ids.guestVisit : null),
    intake_form_info: () => ({ clinic_name: clinicName, is_dental: true }),
    submit_intake_form: () => 'sample-claim',
    search_patients: () => ({ patients: [], total: 0 }),
    has_staff_pin: () => true,
    verify_staff_pin: (a) => a.p_pin === staffPin,
    my_mfa_requirement: () => ({ required_by_clinic: false, satisfied: true }),
  };

  /// What a write to a table answers, by `POST appointments` and the like.
  /// One that is not here fails: a test should know what it saves.
  readonly writes: Record<string, (body: Json) => unknown> = {};

  /// The bodies sent under [name], in order.
  sent(name: string): Json[] {
    return this.calls.filter((c) => c.name === name).map((c) => c.body);
  }

  /// 9:00 and 10:30 in Manila.
  private slots(day: string): string[] {
    return [`${day}T09:00:00+08:00`, `${day}T10:30:00+08:00`];
  }

  async handle(route: Route): Promise<void> {
    const request = route.request();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': (await request.headerValue('access-control-request-headers')) ?? '*',
      'access-control-expose-headers': '*',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });

    const url = new URL(request.url());
    const body = (request.postData() ? request.postDataJSON() : {}) as Json;
    const answer = url.pathname.startsWith('/auth/v1/')
      ? this.auth(request.method(), url, body)
      : this.rest(request.method(), url, body);
    const reply = answer instanceof Reply ? answer : new Reply(200, answer);
    if (reply.body === undefined) return route.fulfill({ status: reply.status, headers });
    return route.fulfill({ status: reply.status, headers, contentType: 'application/json', body: JSON.stringify(reply.body) });
  }

  private rest(method: string, url: URL, body: Json): unknown {
    const name = url.pathname.replace('/rest/v1/', '');
    if (name.startsWith('rpc/')) {
      this.calls.push({ name, body });
      // A function no test cares about answers null, which the apps read as
      // "nothing".
      return this.rpc[name.slice('rpc/'.length)]?.(body) ?? null;
    }
    if (method === 'GET' || method === 'HEAD') return this.tables[name] ?? [];
    const write = `${method} ${name}`;
    this.calls.push({ name: write, body });
    return this.writes[write]?.(body) ?? new Reply(501, { message: `The test has no answer for ${write}`, code: 'E2E' });
  }

  private auth(method: string, url: URL, body: Json): unknown {
    const path = url.pathname.replace('/auth/v1/', '');
    this.calls.push({ name: `auth/${path}`, body });

    if (path === 'settings') return { external: { google: false } };
    if (path === 'logout') {
      this.current = null;
      return new Reply(204);
    }
    if (path === 'token' && url.searchParams.get('grant_type') === 'password') {
      const account = this.accounts.find((a) => a.email === body.email);
      if (account == null || body.password !== password) {
        return new Reply(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      this.current = account;
      return this.session('aal1');
    }
    if (this.current == null) return new Reply(401, { error_code: 'no_authorization', msg: 'Not signed in' });
    if (path === 'token') return this.session(this.aal); // a refresh
    if (path === 'user' && method === 'GET') return this.user(this.current);
    if (path === `factors/${ids.factor}/challenge`) {
      return { id: 'sample-challenge', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 };
    }
    if (path === `factors/${ids.factor}/verify`) {
      if (body.code !== totpCode) return new Reply(422, { error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' });
      return this.session('aal2');
    }
    return new Reply(501, { error_code: 'e2e', msg: `The test has no answer for ${method} auth/${path}` });
  }

  /// No `expires_at`: the client works it out by the page's own clock, which
  /// a test may have moved.
  private session(aal: 'aal1' | 'aal2'): Json {
    const account = this.current!;
    this.aal = aal;
    return {
      access_token: token(account, aal),
      token_type: 'bearer',
      expires_in: 3600,
      refresh_token: 'sample-refresh-token',
      user: this.user(account),
    };
  }

  private user(account: Account): Json {
    const at = '2026-01-01T00:00:00Z';
    return {
      id: account.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: account.email,
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: { full_name: account.fullName },
      created_at: at,
      factors: account.twoStep
        ? [{ id: ids.factor, factor_type: 'totp', status: 'verified', friendly_name: 'Sample authenticator', created_at: at, updated_at: at }]
        : [],
    };
  }
}
