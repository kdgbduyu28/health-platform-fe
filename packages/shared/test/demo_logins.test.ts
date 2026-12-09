import { afterEach, describe, expect, it, vi } from 'vitest';

import { appRoles } from '../src/models/app_role';

/// The module reads the flag as it loads, so each case imports it afresh.
const load = async (flag?: string) => {
  vi.resetModules();
  if (flag === undefined) vi.stubEnv('EXPO_PUBLIC_DEMO_LOGINS', undefined as unknown as string);
  else vi.stubEnv('EXPO_PUBLIC_DEMO_LOGINS', flag);
  return import('../src/config/demo_logins');
};

afterEach(() => vi.unstubAllEnvs());

describe('demo logins, built with EXPO_PUBLIC_DEMO_LOGINS=on', () => {
  it('gives every app at least one account, and only its own', async () => {
    const { demoLoginsFor } = await load('on');
    for (const app of appRoles) {
      const logins = demoLoginsFor(app);
      expect(logins.length).toBeGreaterThan(0);
      expect(logins.every((d) => d.app === app)).toBe(true);
    }
  });

  it('offers the two admins in the admin app', async () => {
    const { demoLoginsFor } = await load('on');
    expect(demoLoginsFor('admin').map((d) => d.email)).toEqual(['admin@clinic.ph', 'admin@brightsmile.ph']);
  });

  it('lists each account once', async () => {
    const { demoLogins } = await load('on');
    expect(new Set(demoLogins.map((d) => d.email)).size).toBe(demoLogins.length);
  });
});

describe('demo logins, in a normal build', () => {
  it('are off, with no accounts and no password', async () => {
    for (const flag of [undefined, 'off', 'yes']) {
      const m = await load(flag);
      expect(m.demoLoginsEnabled).toBe(false);
      expect(m.demoLogins).toEqual([]);
      expect(m.demoPassword).toBe('');
    }
  });
});
