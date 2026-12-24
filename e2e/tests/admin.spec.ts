import type { Page } from '@playwright/test';

import { type Backend, Reply } from '../backend';
import { appUrl } from '../env';
import { expect, expectAccessible, expectKeepsFocus, giveStaff, signIn, test } from '../fixtures';
import { admin, service, slug } from '../sample';

/// Opens [path] signed out, and signs in on the way there.
async function open(page: Page, backend: Backend, path: string): Promise<void> {
  giveStaff(backend, admin, 'admin');
  await page.goto(`${appUrl('admin')}/${slug}${path}`);
  await signIn(page, admin.email);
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
