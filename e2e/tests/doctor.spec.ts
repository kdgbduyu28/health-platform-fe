import type { Page } from '@playwright/test';

import type { Backend } from '../backend';
import { appUrl } from '../env';
import { continueIn, expect, expectAccessible, expectKeepsFocus, giveStaff, signIn, test } from '../fixtures';
import { doctorAccount, slug } from '../sample';

/// Opens [path] signed out, and signs in on the way there.
async function open(page: Page, backend: Backend, path: string): Promise<void> {
  giveStaff(backend, doctorAccount, 'doctor');
  await page.goto(`${appUrl('doctor')}/${slug}${path}`);
  await signIn(page, doctorAccount.email);
  await continueIn(page);
  await expect(page).toHaveURL(new RegExp(`/${slug}${path}$`));
}

test('a doctor signs in to their schedule', async ({ page, backend }) => {
  await open(page, backend, '/schedule');
  // One main heading, and it says where this is.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Schedule');
  await expectAccessible(page);

  const today = page.getByRole('tab', { name: 'Today (0)' });
  const past = page.getByRole('tab', { name: 'Past' });
  await expect(today).toHaveAttribute('aria-selected', 'true');
  await expect(past).toHaveAttribute('aria-selected', 'false');
  await past.click();
  await expect(past).toHaveAttribute('aria-selected', 'true');
  await expect(today).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByText('No past appointments')).toBeVisible();
  await expectAccessible(page);
});

test('the settings say which choice is on', async ({ page, backend }) => {
  await open(page, backend, '/preferences');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
  await expect(page.getByRole('heading', { level: 2, name: 'Appearance' })).toBeVisible();
  await expectAccessible(page);

  const size = page.getByRole('group', { name: 'Text size' });
  await expect(size.locator('[aria-pressed="true"]')).toHaveCount(1);
  const last = size.getByRole('button').last();
  await expect(last).toHaveAttribute('aria-pressed', 'false');
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(size.locator('[aria-pressed="true"]')).toHaveCount(1);
});

test('a dialog takes the keyboard, points at mistakes, and gives the keyboard back', async ({ page, backend }) => {
  await open(page, backend, '/preferences');
  const opener = page.getByRole('button', { name: 'Change password' });
  await opener.click();

  const dialog = page.getByRole('dialog', { name: 'Change password', exact: true });
  const field = dialog.getByLabel('New password', { exact: true });
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(field).toBeFocused();
  await expectAccessible(page);
  await expectKeepsFocus(page, 'Change password');

  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription('At least 6 characters');
  await expect(field).toBeFocused();
  await expectAccessible(page);

  // A stray Escape does not lose what was typed, wherever the focus is by then.
  await field.fill('abc');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(field).toHaveValue('abc');

  await field.fill('');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});
