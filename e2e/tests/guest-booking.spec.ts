import { appUrl } from '../env';
import { expect, expectAccessible, test } from '../fixtures';
import { clinic, ids, service, slug, smsCode } from '../sample';

test('a visitor books without an account, with a code sent by text', async ({ page, backend }) => {
  await page.goto(`${appUrl('patient')}/${slug}`);
  await page.getByRole('button', { name: 'Book an appointment' }).click();
  await expect(page).toHaveURL(new RegExp(`/${slug}/guest-book$`));

  const send = page.getByRole('button', { name: 'Text me a code' });
  await expect(send).toBeDisabled();
  await page.getByRole('button', { name: service.name }).click();
  await page.getByRole('button', { name: 'Dr. Testa Sample' }).click();
  await page.getByRole('button', { name: 'Pick a date' }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.getByRole('button', { name: '9:00 AM' }).click();
  await page.getByLabel('Full name', { exact: true }).fill('Guest Example');
  await page.getByLabel('Mobile number', { exact: true }).fill('0900 000 0000');
  await expectAccessible(page);
  await send.click();

  const code = page.getByLabel('Code from the text', { exact: true });
  await expect(code).toBeVisible();
  // The details are locked while the code is out. Their labels are greyed
  // out with them, which WCAG allows but axe cannot tell from drawn text.
  await expectAccessible(page, { skip: ['color-contrast'] });
  await code.fill('000 000');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByText('That code is not right. Check the text and try again.')).toBeVisible();

  await code.fill(smsCode);
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByText('Request sent')).toBeVisible();
  await expect(page.getByText(`${service.name} with Dr. Testa Sample`)).toBeVisible();
  await expectAccessible(page);

  const day = backend.sent('rpc/guest_available_slots')[0].p_date;
  expect(backend.sent('rpc/start_guest_booking')).toEqual([{ p_slug: slug, p_phone: '0900 000 0000' }]);
  expect(backend.sent('rpc/confirm_guest_booking').map((b) => b.p_code)).toEqual(['000000', smsCode]);
  expect(backend.sent('rpc/confirm_guest_booking')[1]).toEqual({
    p_slug: slug,
    p_phone: '0900 000 0000',
    p_code: smsCode,
    p_full_name: 'Guest Example',
    p_doctor_id: ids.doctor,
    p_service_id: ids.service,
    p_scheduled_at: new Date(`${day}T09:00:00+08:00`).toISOString(),
  });
});

test('a clinic that does not take guests asks for an account', async ({ page, backend }) => {
  backend.rpc.clinic_by_slug = () => ({ ...clinic, guest_booking: false, services: [], doctors: [] });
  await page.goto(`${appUrl('patient')}/${slug}/guest-book`);
  await expect(page.getByText('takes bookings from patients with an account')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Text me a code' })).toHaveCount(0);
  await expectAccessible(page);
});
