import { defineConfig, devices } from '@playwright/test';

import { appUrl, ports } from './e2e/env';

const ci = !!process.env.CI;

/// The browser tests: the real web builds, against a made-up clinic. Nothing
/// here reaches the live project; see e2e/fixtures.ts.
export default defineConfig({
  testDir: './e2e/tests',
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  workers: ci ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: ci ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    locale: 'en-PH',
    // The clinics are in Manila, and the apps show the device's time.
    timezoneId: 'Asia/Manila',
    // The push worker would make requests the tests cannot see.
    serviceWorkers: 'block',
    contextOptions: { reducedMotion: 'reduce' },
    launchOptions: {
      // The second lock on the door: this browser cannot look up any host.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
    },
    trace: 'retain-on-failure',
  },
  webServer: (Object.keys(ports) as (keyof typeof ports)[]).map((app) => ({
    command: `node e2e/serve.mjs ${app}`,
    url: appUrl(app),
    reuseExistingServer: false,
  })),
});
