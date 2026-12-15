import { type ImportKind, ImportBatch, ImportRowResult, type UndoImportResult } from '../models/data_import';
import { Patient } from '../models/patient';
import { type IntakeSource, type IntakeSubmission, PatientIntake } from '../models/patient_intake';

import { type Json, must, run } from './repository_base';
import { CoreRepository } from './repo_core';

/// The patient information form, the front desk tablet's PIN, and CSV import/export.
export class RecordsRepository extends CoreRepository {
  // ── Patient information form ──────────────────────────────────────────────

  /// The form on file for one chart, or null if it was never filled in.
  async fetchIntake(patientId: string): Promise<PatientIntake | null> {
    const row = await must(this.db.from('patient_intakes').select().eq('patient_id', patientId).maybeSingle());
    return row == null ? null : PatientIntake.fromJson(row);
  }

  /// A new patient at [clinicId], with no visit booked: their person, their
  /// chart and (when given) their form in one transaction. Returns the chart
  /// id. Front desk and admins only; the database checks.
  async registerPatient(args: { clinicId: string; form: IntakeSubmission; source: IntakeSource }): Promise<string> {
    const id = await must(
      this.db.rpc('register_patient', {
        p_clinic_id: args.clinicId,
        p_person: args.form.person,
        p_intake: args.form.intake,
        p_source: args.source,
      }),
    );
    return id as string;
  }

  /// Saves the form for an existing chart — the patient's own, or one at the
  /// caller's clinic — updating the person's details with it.
  savePatientIntake(args: { patientId: string; form: IntakeSubmission; source: IntakeSource }): Promise<void> {
    return run(
      this.db.rpc('save_patient_intake', {
        p_patient_id: args.patientId,
        p_person: args.form.person,
        p_intake: args.form.intake,
        p_source: args.source,
      }),
    );
  }


  // ── Staff PIN (taking the front desk tablet back) ────────────────────────

  async hasStaffPin(): Promise<boolean> {
    return ((await must(this.db.rpc('has_staff_pin'))) as boolean | null) ?? false;
  }

  setStaffPin(pin: string): Promise<void> {
    return run(this.db.rpc('set_staff_pin', { p_pin: pin }));
  }

  /// True for the signed-in account's PIN. Throws once too many wrong ones
  /// have been tried, with the wait in the message.
  async verifyStaffPin(pin: string): Promise<boolean> {
    return ((await must(this.db.rpc('verify_staff_pin', { p_pin: pin }))) as boolean | null) ?? false;
  }


  // ── Patients, visits and dental charts in and out as CSV ─────────────────

  /// Starts recording an import of [fileName] at [clinicId]; the rows then go
  /// in with [importRows]. Returns the batch id.
  async startImport(args: { clinicId: string; fileName: string; kind?: ImportKind }): Promise<string> {
    return (await must(
      this.db.rpc('start_import', {
        p_clinic_id: args.clinicId,
        p_kind: args.kind ?? 'patients',
        p_file_name: args.fileName,
      }),
    )) as string;
  }

  /// Imports up to 500 rows (the JSON the `read…Row` functions make) of
  /// [kind] into [clinicId]: `import_patients`, `import_visits` or
  /// `import_dental`. Without [batchId] it is a dry run: every row is checked
  /// by the database and nothing is kept.
  async importRows(args: {
    kind: ImportKind;
    clinicId: string;
    rows: Json[];
    batchId?: string | null;
  }): Promise<ImportRowResult[]> {
    const out = await must(
      this.db.rpc(`import_${args.kind}`, {
        p_clinic_id: args.clinicId,
        p_rows: args.rows,
        p_batch_id: args.batchId ?? null,
      }),
    );
    return ((out ?? []) as Json[]).map(ImportRowResult.fromJson);
  }

  /// The clinic's imports, newest first.
  async fetchImportBatches(clinicId: string): Promise<ImportBatch[]> {
    const rows = await must(
      this.db
        .from('import_batches')
        .select()
        .eq('clinic_id', clinicId)
        .order('created_at', { ascending: false })
        .limit(20),
    );
    return (rows as Json[]).map(ImportBatch.fromJson);
  }

  /// Removes what an import added, if nothing has happened to it since.
  /// Throws, with the reason, otherwise.
  async undoImport(batchId: string): Promise<UndoImportResult> {
    const out = (await must(this.db.rpc('undo_import', { p_batch_id: batchId }))) as Json;
    return { removed: out?.removed ?? 0, keptUpdates: out?.kept_updates ?? 0 };
  }

  /// One page of [clinicId]'s [kind] for a file. The first page puts the
  /// export on the clinic's record. Clinical notes come back only for doctors
  /// and admins.
  async exportRows(kind: ImportKind, clinicId: string, opts: { limit?: number; offset?: number } = {}): Promise<Json[]> {
    const out = await must(
      this.db.rpc(`export_${kind}`, {
        p_clinic_id: clinicId,
        p_limit: opts.limit ?? 500,
        p_offset: opts.offset ?? 0,
      }),
    );
    return (out ?? []) as Json[];
  }

  /// A doctor who has left, for the visits they saw: on the roster but
  /// inactive, so nobody books them. Admins. Returns the roster id.
  async addFormerDoctor(clinicId: string, name: string): Promise<string> {
    const row = await must(
      this.db
        .from('doctors')
        .insert({ clinic_id: clinicId, full_name: name, specialty: '', available_time_slots: [], is_active: false })
        .select('id')
        .single(),
    );
    return (row as Json).id;
  }

}
