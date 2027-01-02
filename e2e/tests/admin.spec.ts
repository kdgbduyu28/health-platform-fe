import type { Page } from '@playwright/test';

import { type Backend, Reply } from '../backend';
import { appUrl } from '../env';
import { continueIn, expect, expectAccessible, expectKeepsFocus, giveStaff, signIn, test } from '../fixtures';
import { admin, doctor, ids, service, slug } from '../sample';

/// Opens [path] signed out, and signs in on the way there.
async function open(page: Page, backend: Backend, path: string): Promise<void> {
  giveStaff(backend, admin, 'admin');
  await page.goto(`${appUrl('admin')}/${slug}${path}`);
  await signIn(page, admin.email);
  await continueIn(page);
  await expect(page).toHaveURL(new RegExp(`/${slug}${path}$`));
}

test('an admin signs in to the dashboard', async ({ page, backend }) => {
  await open(page, backend, '/dashboard');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  await expect(page.getByRole('heading', { level: 2, name: "Today's Overview" })).toBeVisible();
  await expectAccessible(page);
});

test('an admin adds a service, after leaving out its name', async ({ page, backend }) => {
  backend.writes['POST services'] = () => new Reply(201);
  await open(page, backend, '/settings/services');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Services');
  await expect(page.getByText(service.name, { exact: true })).toBeVisible();
  await expectAccessible(page);

  const opener = page.getByRole('button', { name: 'Add service' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Add service', exact: true });
  const name = dialog.getByLabel('Name', { exact: true });
  await expect(name).toBeFocused();
  await expectAccessible(page);
  await expectKeepsFocus(page, 'Add service');

  const add = dialog.getByRole('button', { name: 'Add', exact: true });
  await add.click();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription('Enter a name');
  await expect(name).toBeFocused();
  await expectAccessible(page);
  expect(backend.sent('POST services')).toEqual([]);

  // This one is only left by its own buttons, so that a stray key does not
  // lose what was typed.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();

  await name.fill('Sample cleaning');
  await add.click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(backend.sent('POST services')).toEqual([expect.objectContaining({ name: 'Sample cleaning' })]);
});

/// A row of staff_invites for the sample doctor.
const invite = (over: object) => ({
  id: 'sample-invite',
  clinic_id: ids.clinic,
  role: 'doctor',
  code: 'SAMPLE22',
  label: `Dr. ${doctor.full_name}`,
  status: 'open',
  expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
  doctor_id: ids.doctor,
  ...over,
});

test('an admin gives a doctor on the roster a code, then approves them', async ({ page, backend }) => {
  backend.rpc.create_staff_invite = () => {
    backend.tables.staff_invites = [invite({})];
    return invite({});
  };
  await open(page, backend, '/settings/doctors');
  await expect(page.getByText('No login yet')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: `Give code for Dr. ${doctor.full_name}` }).click();
  const issued = page.getByRole('dialog', { name: 'Staff code ready' });
  await expect(issued.getByText('SAMPLE22')).toBeVisible();
  await expectAccessible(page);
  expect(backend.sent('rpc/create_staff_invite')).toEqual([
    { p_clinic_id: ids.clinic, p_role: 'doctor', p_label: `Dr. ${doctor.full_name}`, p_doctor_id: ids.doctor },
  ]);
  await issued.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: `Show code for Dr. ${doctor.full_name}` })).toBeVisible();

  // The doctor enters it in their own app.
  backend.tables.staff_invites = [
    invite({ status: 'pending', redeemer_name: 'T. Sample', redeemer_email: 'doctor@example.test', redeemed_at: new Date().toISOString() }),
  ];
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: 'Waiting for your approval' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  // Their own roster entry is already picked, so nothing is left to choose.
  const approve = page.getByRole('dialog', { name: 'Approve T. Sample' });
  await expect(approve.getByLabel('Specialty', { exact: true })).toHaveCount(0);
  await expectAccessible(page);
  await approve.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('T. Sample joined as doctor')).toBeVisible();
  expect(backend.sent('rpc/decide_staff_request')).toEqual([
    { p_invite_id: 'sample-invite', p_approve: true, p_doctor_id: ids.doctor, p_specialty: null },
  ]);
});

test('an admin gets a code for a doctor who registered on their own', async ({ page, backend }) => {
  backend.rpc.create_staff_invite = () => invite({ doctor_id: null, label: null });
  await open(page, backend, '/settings/doctors');
  await page.getByRole('button', { name: 'Add doctor' }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: /They already have an account/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Code for a doctor' });
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('dialog', { name: 'Staff code ready' }).getByText('SAMPLE22')).toBeVisible();
  expect(backend.sent('rpc/create_staff_invite')).toEqual([{ p_clinic_id: ids.clinic, p_role: 'doctor', p_label: null }]);
});
