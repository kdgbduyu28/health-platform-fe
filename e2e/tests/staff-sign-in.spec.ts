import type { Page } from '@playwright/test';

import { appUrl } from '../env';
import { continueIn, expect, expectAccessible, giveFrontDesk, signIn, test } from '../fixtures';
import { clinicName, frontDesk, slug, staffPin, totpCode } from '../sample';

const signInPage = `${appUrl('assistant')}/${slug}/sign-in`;
const atCheckIn = new RegExp(`/${slug}/check-in$`);

/// What the front desk sees once in.
const checkIn = (page: Page) => page.getByPlaceholder('Search patient by name or phone…');
const locked = (page: Page) => page.getByText('Locked', { exact: true });

async function typePin(page: Page, pin: string): Promise<void> {
  for (const digit of pin) await page.getByRole('button', { name: digit, exact: true }).click();
}

test('the front desk signs in, after a wrong password', async ({ page, backend }) => {
  giveFrontDesk(backend, frontDesk);
  await page.goto(signInPage);
  await expect(page.getByText(`Sign in to ${clinicName}`)).toBeVisible();
  await expectAccessible(page);

  await signIn(page, frontDesk.email, 'wrong-password');
  await expect(page.getByText('Invalid login credentials')).toBeVisible();
  await expectAccessible(page);

  await signIn(page, frontDesk.email);
  await expect(page.getByText(`Assistant at ${clinicName}`)).toBeVisible();
  await expect(checkIn(page)).toBeHidden();
  await expectAccessible(page);
  await continueIn(page);
  await expect(page).toHaveURL(atCheckIn);
  await expect(checkIn(page)).toBeVisible();

  // Said once per sign-in, not every time the app opens.
  await page.reload();
  await expect(checkIn(page)).toBeVisible();
  await expect(page.getByText("You're signed in")).toHaveCount(0);
});

test('an account with an authenticator is asked for its code first', async ({ page, backend }) => {
  giveFrontDesk(backend, { ...frontDesk, twoStep: true });
  await page.goto(signInPage);
  await signIn(page, frontDesk.email);

  const code = page.getByLabel('6-digit code', { exact: true });
  await expect(page.getByText('Two-step sign-in', { exact: true })).toBeVisible();
  await expect(checkIn(page)).toHaveCount(0);
  await expectAccessible(page);

  const next = page.getByRole('button', { name: 'Continue', exact: true });
  await code.fill('123');
  await next.click();
  await expect(page.getByText('Enter the 6-digit code your authenticator app shows now.')).toBeVisible();
  // Said to be wrong, and why, and ready to be typed again.
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await expect(code).toHaveAccessibleDescription('Enter the 6-digit code your authenticator app shows now.');
  await expect(code).toBeFocused();

  await code.fill('000000');
  await next.click();
  await expect(page.getByText('Invalid TOTP code entered')).toBeVisible();
  await expectAccessible(page);

  // Going round by another address does not get past it.
  await page.goto(`${appUrl('assistant')}/${slug}/patients`);
  await expect(page.getByText('Two-step sign-in', { exact: true })).toBeVisible();

  await code.fill(totpCode);
  await next.click();
  await continueIn(page);
  await expect(page).toHaveURL(new RegExp(`/${slug}/patients$`));
  await expect(page.getByText('Two-step sign-in', { exact: true })).toHaveCount(0);
});

test.describe('idle lock', () => {
  test.beforeEach(async ({ page }) => {
    // The page's clock, so ten minutes can pass in none.
    await page.clock.install();
  });

  test('locks after ten minutes and opens with the staff PIN', async ({ page, backend }) => {
    giveFrontDesk(backend, frontDesk);
    await page.goto(signInPage);
    await signIn(page, frontDesk.email);
    await continueIn(page);
    await expect(checkIn(page)).toBeVisible();

    await page.clock.fastForward('05:00');
    await expect(locked(page)).toHaveCount(0);
    await page.clock.fastForward('06:00');
    await expect(locked(page)).toBeVisible();
    await expect(page.getByText('Enter your 4-digit staff PIN to carry on.')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Locked' })).toBeFocused();
    // Escape is not a way past it.
    await page.keyboard.press('Escape');
    await expect(locked(page)).toBeVisible();
    await expectAccessible(page);

    // Covered is not enough: the keyboard must not reach the records beneath either.
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const escaped = await page.evaluate(() => {
        const focused = document.activeElement;
        return focused != null && focused !== document.body && focused.closest('[aria-modal="true"]') == null;
      });
      expect(escaped, `Tab ${i + 1} left the lock screen`).toBe(false);
    }

    await typePin(page, '0000');
    await expect(page.getByText('Wrong PIN')).toBeVisible();
    await expect(locked(page)).toBeVisible();

    await typePin(page, staffPin);
    await expect(locked(page)).toHaveCount(0);
    await expect(checkIn(page)).toBeVisible();
    expect(backend.sent('rpc/verify_staff_pin')).toEqual([{ p_pin: '0000' }, { p_pin: staffPin }]);
  });

  test('without a PIN, asks to sign in again', async ({ page, backend }) => {
    giveFrontDesk(backend, frontDesk);
    backend.rpc.has_staff_pin = () => false;
    await page.goto(signInPage);
    await signIn(page, frontDesk.email);
    await continueIn(page);
    await expect(checkIn(page)).toBeVisible();

    await page.clock.fastForward('11:00');
    await expect(page.getByText('This account has no staff PIN')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Sign in again' }).click();
    await expect(page.getByText(`Sign in to ${clinicName}`)).toBeVisible();
  });

  test('left overnight, signs out', async ({ page, backend }) => {
    giveFrontDesk(backend, frontDesk);
    await page.goto(signInPage);
    await signIn(page, frontDesk.email);
    await continueIn(page);
    await expect(checkIn(page)).toBeVisible();

    await page.clock.fastForward('08:01:00');
    await expect(page.getByText(`Sign in to ${clinicName}`)).toBeVisible();
    await expect(checkIn(page)).toHaveCount(0);
  });
});
