import type { Page } from '@playwright/test';

import { Reply } from '../backend';
import { appUrl } from '../env';
import { continueIn, expect, expectAccessible, givePatientChart, signIn, test } from '../fixtures';
import { ids, patient, service, slug } from '../sample';

/// Opens the booking page signed out, signs in, and picks everything up to
/// the last step.
async function bookUpToConfirm(page: Page, { checkEachStep = false } = {}): Promise<void> {
  const check = async () => {
    if (checkEachStep) await expectAccessible(page);
  };
  await page.goto(`${appUrl('patient')}/${slug}/book`);
  await expect(page).toHaveURL(new RegExp(`/${slug}/sign-in\\?next=`));
  await signIn(page, patient.email);
  await continueIn(page);
  await expect(page).toHaveURL(new RegExp(`/${slug}/book$`));

  await expect(page.getByText('Select a service')).toBeVisible();
  await check();
  await page.getByRole('button', { name: service.name }).click();

  await expect(page.getByText('Choose a doctor')).toBeVisible();
  await check();
  await page.getByRole('button', { name: 'Dr. Testa Sample' }).click();

  await page.getByRole('button', { name: 'Select date' }).click();
  await expect(page.getByText('Pick a day')).toBeVisible();
  await check();
  // The doctor's next working day is already picked.
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.getByRole('button', { name: '10:30 AM' })).toBeVisible();
  await check();
  await page.getByRole('button', { name: '9:00 AM' }).click();
  await expect(page.getByText('Confirm appointment')).toBeVisible();
}

test('a patient signs in and requests a visit', async ({ page, backend }) => {
  givePatientChart(backend);
  backend.writes['POST appointments'] = () => new Reply(201);

  await bookUpToConfirm(page, { checkEachStep: true });
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Confirm Booking' }).click();

  await expect(page.getByText('Appointment requested. The clinic will confirm it.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${slug}/appointments$`));
  const day = backend.sent('rpc/available_slots')[0].p_date;
  expect(backend.sent('POST appointments')).toEqual([
    {
      clinic_id: ids.clinic,
      patient_id: ids.chart,
      doctor_id: ids.doctor,
      service_id: ids.service,
      service_name: service.name,
      scheduled_at: new Date(`${day}T09:00:00+08:00`).toISOString(),
      status: 'pending',
    },
  ]);
});

test('a time someone else just took sends the patient back to the times', async ({ page, backend }) => {
  givePatientChart(backend);
  backend.writes['POST appointments'] = () =>
    new Reply(409, { code: '23505', message: 'duplicate key value violates unique constraint "appointments_no_double_booking"' });

  await bookUpToConfirm(page);
  await page.getByRole('button', { name: 'Confirm Booking' }).click();

  await expect(page.getByText('That time slot has just been taken. Please pick another.')).toBeVisible();
  await expect(page.getByRole('button', { name: '10:30 AM' })).toBeVisible();
});
