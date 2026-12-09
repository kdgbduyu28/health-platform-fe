import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createOfflineCache, keepsOffline } from '../src/state/offline_cache';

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
