import AxeBuilder from '@axe-core/playwright';
import { type Page, test as base, expect } from '@playwright/test';

import { Backend } from './backend';
import { appUrl, ports, supabaseUrl } from './env';
import { type Account, clinic, doctor, ids, patient, password, service } from './sample';

export { expect };

const appOrigins = Object.keys(ports).map((app) => appUrl(app as keyof typeof ports));

/// Every test gets a [backend], asked for or not, and with it the guard: the
/// product is live for a real clinic, so a request to anywhere but the local
/// builds and the stand-in backend is stopped before it leaves the browser,
/// and fails the test that made it.
export const test = base.extend<{ backend: Backend }>({
  backend: [
    async ({ context }, provide) => {
      const backend = new Backend();
      await context.route('**/*', async (route) => {
        const { origin, protocol } = new URL(route.request().url());
        if (origin === supabaseUrl) return backend.handle(route);
        if (appOrigins.includes(origin) || protocol === 'data:' || protocol === 'blob:') return route.continue();
        backend.blocked.push(`${route.request().method()} ${route.request().url()}`);
        return route.abort('blockedbyclient');
      });
      // Never connected to a server. Realtime's own socket is left open and
      // silent; any other counts as a leak.
      await context.routeWebSocket(
        () => true,
        (ws) => {
          if (new URL(ws.url()).host === new URL(supabaseUrl).host) return;
          backend.blocked.push(`WebSocket ${ws.url()}`);
          void ws.close();
        },
      );
      await provide(backend);
      expect(backend.blocked, 'requests to a host other than this machine').toEqual([]);
    },
    { auto: true },
  ],
});

/// The patient holds a chart at the clinic, with the information form done.
export function givePatientChart(backend: Backend): void {
  backend.accounts = [patient];
  Object.assign(backend.tables, {
    clinics: [clinic],
    services: [service],
    doctors: [doctor],
    persons: [{ id: ids.person }],
    profiles: [{ id: patient.id, full_name: patient.fullName, email: patient.email, phone: null }],
    patients: [
      {
        id: ids.chart,
        person_id: ids.person,
        clinic_id: ids.clinic,
        person: { id: ids.person, full_name: patient.fullName, email: patient.email, phone: '09000000000' },
        intake: { updated_at: '2026-01-01T00:00:00Z' },
      },
    ],
  });
}

/// [account] works the front desk at the clinic.
export function giveFrontDesk(backend: Backend, account: Account): void {
  giveStaff(backend, account, 'assistant');
}

/// [account] works at the clinic as [role]. A doctor is the one on the roster.
export function giveStaff(backend: Backend, account: Account, role: 'doctor' | 'assistant' | 'admin'): void {
  backend.accounts = [account];
  Object.assign(backend.tables, {
    clinics: [clinic],
    services: [service],
    doctors: [{ ...doctor, profile_id: role === 'doctor' ? account.id : null }],
    profiles: [{ id: account.id, full_name: account.fullName, email: account.email, phone: null }],
    clinic_memberships: [{ profile_id: account.id, clinic_id: ids.clinic, role, branch_locked: false }],
  });
}

/// Fills in the sign-in form on screen and sends it.
export async function signIn(page: Page, email: string, withPassword = password): Promise<void> {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(withPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/// Past the page that says the sign-in worked, to where it was going.
export async function continueIn(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: "You're signed in" })).toBeVisible();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

/// Tab, however often, stays inside the open dialog [name].
export async function expectKeepsFocus(page: Page, name: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name, exact: true });
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab');
    const inside = await dialog.evaluate((box) => box.contains(document.activeElement));
    expect(inside, `Tab ${i + 1} left "${name}"`).toBe(true);
  }
}

/// No WCAG 2.1 A or AA problem that axe can find on the page as it stands.
/// [skip] names rules left out, each with its reason where it is used.
export async function expectAccessible(page: Page, { skip = [] }: { skip?: string[] } = {}): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .disableRules(skip)
    .analyze();
  const found = violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.map((n) => `  ${n.html.slice(0, 200)}`).join('\n')}`);
  expect(found, 'accessibility problems').toEqual([]);
}
