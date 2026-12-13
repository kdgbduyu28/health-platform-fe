/// The staff apps lock themselves when nobody has touched them for a while,
/// so a front desk PC or tablet left open does not show patients' records to
/// whoever walks past. Unlocking takes the staff PIN (or signing in again);
/// left much longer, the app signs out altogether.
///
/// This is a screen lock, not a sign-out: the session stays in the browser,
/// so it guards against a passer-by, not against someone with the device's
/// developer tools. The long sign-out and two-step sign-in cover the rest.

/// How long, in minutes, before the app locks. Per device.
export const idleLockChoices = [5, 10, 15, 30] as const;
export type IdleLockMinutes = (typeof idleLockChoices)[number];
export const defaultIdleLockMinutes: IdleLockMinutes = 10;

/// Idle this long, the app signs out instead: overnight, say.
export const idleSignOutHours = 8;

/// Activity is written down at most this often, and the clock checked as
/// often.
export const idleTickMs = 15_000;

export type IdleVerdict = 'active' | 'lock' | 'signOut';

/// What to do at [now], given the last time anyone used this app on this
/// device ([lastActivity], ms; null if never recorded).
export function idleVerdict(now: number, lastActivity: number | null, lockMinutes: number): IdleVerdict {
  if (lastActivity == null) return 'active';
  const idle = now - lastActivity;
  if (idle >= idleSignOutHours * 3_600_000) return 'signOut';
  if (idle >= lockMinutes * 60_000) return 'lock';
  return 'active';
}

export function idleLockMinutesFromWire(value: string | null): IdleLockMinutes {
  const n = Number(value);
  return (idleLockChoices as readonly number[]).includes(n) ? (n as IdleLockMinutes) : defaultIdleLockMinutes;
}
