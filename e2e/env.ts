/// Where the browser tests' builds are served and what they talk to: this
/// machine only. The Supabase address answers nothing (no server listens
/// there); the tests answer for it in the browser (see fixtures.ts).
export const host = '127.0.0.1';

/// The apps under test, and the port each is served on.
export const ports = { patient: 4311, assistant: 4312, doctor: 4313, admin: 4314 };

export const supabaseUrl = `http://${host}:54399`;

export const appUrl = (app: keyof typeof ports) => `http://${host}:${ports[app]}`;

/// What the apps are built with. Every setting that has a live default in
/// packages/shared/src/config/supabase_config.ts is replaced here.
export const buildEnv = {
  EXPO_PUBLIC_SUPABASE_URL: supabaseUrl,
  EXPO_PUBLIC_SUPABASE_KEY: 'e2e-not-a-real-key',
  EXPO_PUBLIC_VAPID_PUBLIC_KEY: 'e2e-not-a-real-key',
  EXPO_PUBLIC_TURNSTILE_SITE_KEY: 'off',
  EXPO_PUBLIC_PATIENT_APP_URL: appUrl('patient'),
  EXPO_PUBLIC_RELEASE: 'e2e',
};
