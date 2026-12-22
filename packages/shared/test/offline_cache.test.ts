import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ClinicalNote } from '../src/models/clinical_note';
import { Patient, PatientListing, PatientPage } from '../src/models/patient';
import { PatientIntake } from '../src/models/patient_intake';
import { createOfflineCache, keepsOffline } from '../src/state/offline_cache';
import { decodeOffline, encodeOffline } from '../src/state/offline_codec';

/// A Storage that lives in a Map, like a browser's localStorage.
class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  keys() {
    return [...this.map.keys()];
  }
}

afterEach(() => vi.useRealTimers());

describe('keepsOffline', () => {
  it('keeps the schedule, patients and charts', () => {
    expect(keepsOffline(['calendarRange', 'c1', 1, 2])).toBe(true);
    expect(keepsOffline(['patient', 'u1', 'p1'])).toBe(true);
    expect(keepsOffline(['dentalEntries', 'u1', 'doctor', 'p1'])).toBe(true);
    expect(keepsOffline(['visibleClinics', 'u1'])).toBe(true);
  });

  it('never writes private notes, file links, money reports or searches to the device', () => {
    expect(keepsOffline(['chartNote', 'p1', true])).toBe(false);
    expect(keepsOffline(['visitNote', 'a1', true])).toBe(false);
    expect(keepsOffline(['attachmentUrl', 'path'])).toBe(false);
    expect(keepsOffline(['ledgerSummary', 'c1', 1, 2])).toBe(false);
    expect(keepsOffline(['clinicReport', 'c1', 1, 2])).toBe(false);
    expect(keepsOffline(['patientSearch', 'c1', 'ana'])).toBe(false);
    expect(keepsOffline(['calendarFeedUrl', 'u1'])).toBe(false);
  });

  it('keeps visit history only without the notes', () => {
    expect(keepsOffline(['patientHistory', 'p1', false])).toBe(true);
    expect(keepsOffline(['patientHistory', 'p1', true])).toBe(false);
  });
});

describe('createOfflineCache', () => {
  const settle = async () => {
    // The persister writes on a throttle.
    await vi.advanceTimersByTimeAsync(5000);
  };

  it('stores what one account loaded, and only what it may keep', async () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const qc = new QueryClient();
    createOfflineCache(qc, 'assistant', storage).follow('u1');
    await settle();
    qc.setQueryData(['calendarRange', 'c1', 1, 2], [{ id: 'visit-1' }]);
    qc.setQueryData(['visitNote', 'a1', true], 'private');
    await settle();
    expect(storage.keys()).toEqual(['hp-offline:assistant:u1']);
    const saved = storage.getItem('hp-offline:assistant:u1') ?? '';
    expect(saved).toContain('visit-1');
    expect(saved).not.toContain('private');
  });

  it('wipes the copy on sign-out, and another account never reads it', async () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const qc = new QueryClient();
    const cache = createOfflineCache(qc, 'assistant', storage);
    cache.follow('u1');
    await settle();
    qc.setQueryData(['patient', 'u1', 'p1'], { name: 'Ana' });
    await settle();
    expect(storage.keys()).toEqual(['hp-offline:assistant:u1']);

    cache.follow('u2');
    await settle();
    expect(storage.keys().some((k) => k.endsWith(':u1'))).toBe(false);

    cache.follow(null);
    expect(storage.keys()).toEqual([]);
  });

  it('opened with an expired session, forgets whoever was here before', () => {
    const storage = new MemoryStorage();
    storage.setItem('hp-offline:doctor:u1', '{}');
    storage.setItem('hp-offline:admin:u1', '{}');
    createOfflineCache(new QueryClient(), 'doctor', storage).follow(null);
    // Another app's copy is that app's to manage.
    expect(storage.keys()).toEqual(['hp-offline:admin:u1']);
  });

  it('reads the copy back for the same account', async () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const first = new QueryClient();
    createOfflineCache(first, 'assistant', storage).follow('u1');
    await settle();
    first.setQueryData(['roster', 'c1'], ['Dr Santos']);
    await settle();

    const second = new QueryClient();
    createOfflineCache(second, 'assistant', storage).follow('u1');
    await settle();
    expect(second.getQueryData(['roster', 'c1'])).toEqual(['Dr Santos']);
  });
});

describe('what is read back', () => {
  const intake = () =>
    new PatientIntake(
      'p1', null, null, null, false, null, true, 'Salbutamol', new Set(['penicillin'] as const), 'shrimp', new Set(['asthma'] as const),
      null, null, null, null, null, new Date(2026, 11, 12), 'Ana Cruz', 'patient_app', new Date(2026, 11, 12),
    );
  const page = () =>
    new PatientPage(
      [new PatientListing(new Patient('p1', 'pe1', 'c1', 'Ana Cruz', '0917 555 0142', '', new Date(1990, 4, 4)), 1)],
      1,
      new Map([['recall', 1]] as const),
    );

  it('is the same kind of thing that was saved', async () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const first = new QueryClient();
    createOfflineCache(first, 'admin', storage).follow('u1');
    await vi.advanceTimersByTimeAsync(5000);
    first.setQueryData(['intake', 'u1', 'p1'], intake());
    first.setQueryData(['patientTable', 'c1'], page());
    await vi.advanceTimersByTimeAsync(5000);

    const second = new QueryClient();
    createOfflineCache(second, 'admin', storage).follow('u1');
    await vi.advanceTimersByTimeAsync(5000);
    const form = second.getQueryData<PatientIntake>(['intake', 'u1', 'p1']);
    expect(form).toBeInstanceOf(PatientIntake);
    expect(form).toEqual(intake());
    // An allergy lost here is a patient who looks safe to prescribe for.
    expect(form?.allergyLabels).toEqual(intake().allergyLabels);
    expect(form?.hasAllergies).toBe(true);
    const table = second.getQueryData<PatientPage>(['patientTable', 'c1']);
    expect(table).toEqual(page());
    expect(table?.counts.get('recall')).toBe(1);
    expect(table?.patients[0]?.patient.dateOfBirth).toEqual(new Date(1990, 4, 4));
  });

  it('leaves out an entry it cannot write, and keeps the rest', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = new MemoryStorage();
    const qc = new QueryClient();
    createOfflineCache(qc, 'doctor', storage).follow('u1');
    await vi.advanceTimersByTimeAsync(5000);
    qc.setQueryData(['appointment', 'u1', 'a1'], { note: Object.assign(Object.create(ClinicalNote.prototype) as object, { body: 'private' }) });
    qc.setQueryData(['roster', 'c1'], ['Dr Santos']);
    await vi.advanceTimersByTimeAsync(5000);
    const saved = storage.getItem('hp-offline:doctor:u1') ?? '';
    expect(saved).toContain('Dr Santos');
    expect(saved).not.toContain('private');
    warn.mockRestore();
  });

  it('refuses a kind of object it does not know', () => {
    expect(() => encodeOffline(new MemoryStorage())).toThrow();
    expect(() => decodeOffline({ $kind: 'Nothing', value: {} })).toThrow();
  });
});
