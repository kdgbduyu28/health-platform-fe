import { appUrl } from '../env';
import { expect, expectAccessible, test } from '../fixtures';
import { clinicName, formCode, slug } from '../sample';

const formPage = `${appUrl('patient')}/${slug}/form/${formCode}`;

test('anyone with the QR code fills in and sends the patient form', async ({ page, backend }) => {
  await page.goto(formPage);
  const next = page.getByRole('button', { name: 'Next' });
  const answer = (question: string, choice: string) =>
    page.getByRole('group', { name: question }).getByRole('button', { name: choice, exact: true }).click();

  // About you
  await expect(page.getByText('Step 1 of 4')).toBeVisible();
  await expectAccessible(page);
  await next.click();
  await expect(page.getByText('Required').first()).toBeVisible();
  await expect(page.getByText('Please choose one')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Full name *', { exact: true }).fill('Form Example');
  await page.getByLabel('Your birthday *', { exact: true }).fill('04021990');
  await expect(page.getByLabel('Your birthday *', { exact: true })).toHaveValue('04/02/1990');
  await answer('Sex', 'Male');
  await next.click();

  // Contact
  await expect(page.getByText('Step 2 of 4')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Mobile number *', { exact: true }).fill('09000000000');
  await next.click();

  // Health
  await expect(page.getByText('Step 3 of 4')).toBeVisible();
  await expectAccessible(page);
  await answer('Are you being treated by a doctor right now?', 'No');
  await answer('Are you taking any medicines?', 'No');
  await page.getByRole('button', { name: 'Penicillin' }).click();
  await next.click();

  // Review and consent
  await expect(page.getByText('Step 4 of 4')).toBeVisible();
  const agree = page.getByRole('checkbox', { name: `I agree to ${clinicName} collecting and using it` });
  await expect(agree).not.toBeChecked();
  await agree.click();
  await expect(agree).toBeChecked();
  await page.getByLabel('Type your full name to sign *', { exact: true }).fill('Form Example');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Send your information?')).toBeVisible();
  expect(backend.sent('rpc/submit_intake_form')).toEqual([]);
  // The dialog's own Send, drawn after the form's.
  await page.getByRole('button', { name: 'Send' }).last().click();

  await expect(page.getByText('Form sent. Thank you!')).toBeVisible();
  await expect(page.getByText('Want an account?')).toBeVisible();
  await expectAccessible(page);

  const [sent] = backend.sent('rpc/submit_intake_form');
  expect(sent).toMatchObject({
    p_slug: slug,
    p_code: formCode,
    p_person: { full_name: 'Form Example', date_of_birth: '1990-04-02', sex: 'male', phone: '09000000000' },
    p_intake: {
      under_treatment: false,
      takes_medications: false,
      allergies: ['penicillin'],
      filled_by_guardian: false,
      signed_name: 'Form Example',
      consent: true,
    },
  });
  // Often filled in on a borrowed phone: nothing typed may stay behind.
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(kept).not.toContain('Form Example');
});

test('a replaced or closed code shows no form', async ({ page, backend }) => {
  backend.rpc.intake_form_info = () => null;
  await page.goto(formPage);
  await expect(page.getByText('This form is closed, or its code has been replaced.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toHaveCount(0);
  await expectAccessible(page);
});
