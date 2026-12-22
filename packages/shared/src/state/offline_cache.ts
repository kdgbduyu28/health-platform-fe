import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import type { Query, QueryClient } from '@tanstack/react-query';
import { type PersistedClient, persistQueryClient, removeOldestQuery } from '@tanstack/react-query-persist-client';

import type { AppRole } from '../models/app_role';
import { decodeOffline, encodeOffline } from './offline_codec';

/// Keeps what the signed-in user last loaded in this browser, so a clinic
/// whose internet drops still sees today's schedule, its patients and their
/// charts — read-only — instead of a spinner.
///
/// What is kept, and for whom:
/// - One account at a time. The cache is stored under the account's id, and
///   signing in as anyone else, signing out, or opening the app with an
///   expired session wipes every other copy this app keeps here.
/// - Only what the front desk or a doctor needs to carry on reading. Private
///   clinical notes, signed file links, money reports and search results are
///   never written to the device.
/// - For a day at most; older copies are dropped unread.
///
/// Web only: the Android builds have no localStorage, and get no cache.
export type OfflineCache = {
  /// Called on every change of signed-in account (null: nobody).
  follow(uid: string | null): void;
};

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/// Bumped when the shape of cached data changes, so an old copy is never
/// read back into newer code.
const BUSTER = 'v2';

export function createOfflineCache(queryClient: QueryClient, app: AppRole, storage = browserStorage()): OfflineCache {
  const prefix = `hp-offline:${app}:`;
  let current: string | null | undefined;
  let stop: (() => void) | null = null;

  const removeAllExcept = (keep: string | null) => {
    if (storage == null) return;
    const doomed: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k != null && k.startsWith(prefix) && k !== keep) doomed.push(k);
    }
    for (const k of doomed) storage.removeItem(k);
  };

  return {
    follow(uid) {
      if (uid === current) return;
      current = uid;
      stop?.();
      stop = null;
      if (storage == null) return;
      if (uid == null) {
        removeAllExcept(null);
        return;
      }
      const key = `${prefix}${uid}`;
      removeAllExcept(key);
      const persister = createSyncStoragePersister({
        storage,
        key,
        throttleTime: 2000,
        retry: removeOldestQuery,
        serialize: writeClient,
        deserialize: (text) => decodeOffline(JSON.parse(text)) as PersistedClient,
      });
      const [unsubscribe] = persistQueryClient({
        queryClient,
        persister,
        maxAge: MAX_AGE_MS,
        buster: BUSTER,
        dehydrateOptions: { shouldDehydrateQuery: (q: Query) => q.state.status === 'success' && keepsOffline(q.queryKey) },
      });
      stop = unsubscribe;
    },
  };
}

/// One entry that cannot be written is left out; the rest are still kept.
function writeClient(client: PersistedClient): string {
  const queries = client.clientState.queries.flatMap((q) => {
    try {
      return [encodeOffline(q)];
    } catch (e) {
      console.warn('Not kept offline:', q.queryKey[0], e);
      return [];
    }
  });
  return JSON.stringify({ ...client, clientState: { mutations: [], queries } });
}

/// The queries worth reading while offline. Anything not named here stays
/// in memory only.
const kept = new Set([
  // Who this is and where they work: the router needs these to open a page.
  'visibleClinics',
  'memberships',
  'myPatients',
  'myDoctors',
  'profile',
  'clinicPage',
  // The day's work.
  'appointments',
  'appointment',
  'calendarRange',
  'doctors',
  'services',
  'roster',
  'timeOff',
  'catalogue',
  // Patients and their charts.
  'patient',
  'patientTable',
  'patientCount',
  'dentalEntries',
  'intake',
  'patientInvoices',
  'estimates',
  'prescriptions',
]);

export function keepsOffline(key: readonly unknown[]): boolean {
  const head = key[0];
  if (typeof head !== 'string') return false;
  // History is kept only in the form without private notes.
  if (head === 'patientHistory') return key[2] === false;
  return kept.has(head);
}

function browserStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}
