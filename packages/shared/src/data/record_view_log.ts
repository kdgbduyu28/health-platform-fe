import type { SupabaseClient } from '@supabase/supabase-js';

import type { RecordViewSource } from '../models/record_view';

/// Puts on record that the signed-in member of staff opened this patient's
/// record. The database keeps one per person per chart per 15 minutes. Never
/// throws and never waits: a log line that fails must not stop anyone
/// reading a chart.
export function logRecordView(
  client: Pick<SupabaseClient, 'rpc'>,
  patientId: string,
  source: RecordViewSource,
): void {
  try {
    void Promise.resolve(client.rpc('log_record_view', { p_patient_id: patientId, p_source: source })).catch(() => undefined);
  } catch {
    // As above.
  }
}
