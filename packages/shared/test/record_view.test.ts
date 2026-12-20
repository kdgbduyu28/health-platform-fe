import { describe, expect, it, vi } from 'vitest';

import { logRecordView } from '../src/data/record_view_log';
import { RecordView } from '../src/models/record_view';

const row = (extra: Record<string, unknown> = {}) => ({
  id: '7',
  patient_id: 'p1',
  patient_name: 'Maria Reyes',
  actor_name: 'Maria Santos',
  actor_role: 'doctor',
  source: 'visit',
  created_at: '2026-12-20T03:00:00Z',
  ...extra,
});

describe('RecordView', () => {
  it('says who opened it and from where', () => {
    const v = RecordView.fromJson(row());
    expect(v.id).toBe(7);
    expect(v.byLine).toBe('Maria Santos (Doctor)');
    expect(v.sourceLabel).toBe('Opened a visit');
    expect(RecordView.fromJson(row({ actor_role: 'assistant' })).byLine).toBe('Maria Santos (Front desk)');
  });

  it('copes with a deleted chart and a person with no name', () => {
    const v = RecordView.fromJson(row({ patient_name: null, actor_name: null, actor_role: null, source: 'chart' }));
    expect(v.patientName).toBeNull();
    expect(v.byLine).toBe('Former user');
    expect(v.sourceLabel).toBe('Opened the patient page');
  });
});

describe('logRecordView', () => {
  it('calls log_record_view with the chart and where it was opened', () => {
    const rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
    logRecordView({ rpc } as never, 'p1', 'chart');
    expect(rpc).toHaveBeenCalledWith('log_record_view', { p_patient_id: 'p1', p_source: 'chart' });
  });

  it('never throws, even when sending does', () => {
    expect(() => logRecordView({ rpc: () => { throw new Error('down'); } } as never, 'p1', 'chart')).not.toThrow();
    expect(() => logRecordView({ rpc: () => Promise.reject(new Error('down')) } as never, 'p1', 'chart')).not.toThrow();
  });
});
