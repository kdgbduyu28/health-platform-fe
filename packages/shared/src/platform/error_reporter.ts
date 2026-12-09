import type { SupabaseClient } from '@supabase/supabase-js';

import type { AppRole } from '../models/app_role';

/// Sends crashes and uncaught errors to the platform's own database
/// (health-platform-be: report_client_error), so a problem at a clinic is
/// seen without waiting for someone to call about it.
///
/// Our own table rather than an error-tracking service: a message can quote
/// a patient's details, and those stay with us.
///
/// Quiet by design: at most [MAX_PER_LOAD] reports per page load, the same
/// message once, nothing at all in development, and a report that cannot be
/// sent is dropped — reporting must never become a second error.
export type ErrorReporter = {
  report(error: unknown, extra?: { componentStack?: string | null }): void;
};

const MAX_PER_LOAD = 10;

/// The build, set by scripts/release.sh. Written out in full so Expo
/// inlines it.
const release = process.env.EXPO_PUBLIC_RELEASE ?? 'dev';

export function createErrorReporter(
  supabase: Pick<SupabaseClient, 'rpc'>,
  app: AppRole,
  { enabled = !isDev() }: { enabled?: boolean } = {},
): ErrorReporter {
  const seen = new Set<string>();

  const report: ErrorReporter['report'] = (error, extra) => {
    if (!enabled || seen.size >= MAX_PER_LOAD) return;
    const { message, stack } = describe(error);
    if (message === '' || ignored(message) || seen.has(message)) return;
    seen.add(message);
    const fullStack = [stack, extra?.componentStack].filter(Boolean).join('\n--- component stack ---\n') || null;
    try {
      void Promise.resolve(
        supabase.rpc('report_client_error', {
          p_app: app,
          p_message: message,
          p_stack: fullStack,
          p_path: currentPath(),
          p_release: release,
          p_user_agent: typeof navigator === 'undefined' ? null : (navigator.userAgent ?? null),
        }),
      ).catch(() => undefined);
    } catch {
      // See the note above: never a second error.
    }
  };

  return { report };
}

/// Catches what nothing else did: errors thrown outside React and promises
/// rejected with no handler. Returns a function that stops listening.
export function listenForUncaughtErrors(reporter: ErrorReporter): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => undefined;
  const onError = (e: ErrorEvent) => reporter.report(e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => reporter.report(e.reason);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}

export function describe(error: unknown): { message: string; stack: string | null } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`.trim(), stack: error.stack ?? null };
  if (typeof error === 'string') return { message: error.trim(), stack: null };
  if (error == null) return { message: '', stack: null };
  try {
    return { message: JSON.stringify(error).slice(0, 1000), stack: null };
  } catch {
    return { message: String(error), stack: null };
  }
}

/// Noise that says nothing about our code: the network dropping (the
/// offline banner covers that) and browser extensions.
function ignored(message: string): boolean {
  return (
    /Failed to fetch|NetworkError|Load failed|network request failed/i.test(message) ||
    /ResizeObserver loop/i.test(message) ||
    /^Script error\.?$/i.test(message)
  );
}

/// The page, without its query string: that can hold a sign-in code.
function currentPath(): string | null {
  if (typeof window === 'undefined' || !window.location) return null;
  return window.location.pathname ?? null;
}

function isDev(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__;
}
