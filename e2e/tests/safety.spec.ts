import { appUrl, supabaseUrl } from '../env';
import { expect, test } from '../fixtures';
import { slug } from '../sample';

/// The guard itself: were it to stop working, the other tests would pass all
/// the same, and could be talking to a real clinic.
test('a request or socket to another host is stopped and noticed', async ({ page, backend }) => {
  await page.goto(`${appUrl('patient')}/${slug}`);
  const outcome = await page.evaluate(async () => {
    const request = await fetch('https://outside.example/').then(
      () => 'answered',
      () => 'stopped',
    );
    const socket = await new Promise<string>((resolve) => {
      const ws = new WebSocket('wss://outside.example/');
      ws.onmessage = () => resolve('answered');
      ws.onclose = () => resolve('stopped');
    });
    return { request, socket };
  });
  expect(outcome).toEqual({ request: 'stopped', socket: 'stopped' });
  expect(backend.blocked).toEqual(['GET https://outside.example/', 'WebSocket wss://outside.example/']);
  // Expected here, and only here.
  backend.blocked.length = 0;
});

test('the apps talk to the stand-in backend', async ({ page, backend }) => {
  const asked = page.waitForRequest((r) => r.url().endsWith('/rpc/clinic_by_slug'));
  await page.goto(`${appUrl('patient')}/${slug}`);
  expect(new URL((await asked).url()).origin).toBe(supabaseUrl);
  await expect(page.getByRole('button', { name: 'Book an appointment' })).toBeVisible();
  expect(backend.sent('rpc/clinic_by_slug')).toContainEqual({ p_slug: slug });
});
