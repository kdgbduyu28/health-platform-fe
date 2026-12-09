import type { AppRole } from '../models/app_role';

/// The demo accounts made by health-platform-be's
/// supabase/dev/create_demo_users.sql, offered on the sign-in screen while
/// the platform is a showcase. Keep the two in step.
///
/// Off unless a build asks for them with EXPO_PUBLIC_DEMO_LOGINS=on: the
/// live apps hold a real clinic's patients, and a public password on their
/// sign-in screen is an open door. Build with the flag only for a showcase
/// that points at its own Supabase project with the demo accounts in it.
export type DemoLogin = {
  email: string;
  label: string;
  detail: string;
  app: AppRole;
};

/// Whether this build shows the demo logins. Off unless built with
/// EXPO_PUBLIC_DEMO_LOGINS=on. Written out in full so Expo inlines it.
export const demoLoginsEnabled = process.env.EXPO_PUBLIC_DEMO_LOGINS === 'on';

// Both below sit behind the flag so a normal build folds them away: the
// minifier sees `false ? … : …` and the accounts and password never reach
// the bundle at all, not merely the screen.

/// The one password the script gives every demo account.
export const demoPassword = demoLoginsEnabled ? 'demo1234' : '';

export const demoLogins: readonly DemoLogin[] = demoLoginsEnabled
  ? [
      { email: 'juan@email.com', label: 'Juan dela Cruz', detail: 'Patient with charts at 3 clinics', app: 'patient' },
      { email: 'santos@clinic.ph', label: 'Dr Maria Santos', detail: 'Doctor at D-Touch', app: 'doctor' },
      { email: 'frontdesk@clinic.ph', label: 'Front desk', detail: 'Assistant at D-Touch', app: 'assistant' },
      { email: 'admin@clinic.ph', label: 'Clinic admin', detail: 'Admin at D-Touch, ClearVision, Little Stars', app: 'admin' },
      { email: 'admin@brightsmile.ph', label: 'BrightSmile admin', detail: 'Admin at BrightSmile only', app: 'admin' },
    ]
  : [];

/// The demo accounts meant for [app]. The others would sign in and land on
/// "no access", so they are left out.
export function demoLoginsFor(app: AppRole): DemoLogin[] {
  return demoLogins.filter((d) => d.app === app);
}
