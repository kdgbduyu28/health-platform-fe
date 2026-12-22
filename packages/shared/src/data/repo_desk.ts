import {
  type DayClose,
  type IntakeFormInfo,
  type IntakeFormLink,
  type PossibleDuplicate,
  type RecallEntry,
  type WaitingForm,
  dayCloseFromJson,
  possibleDuplicateFromJson,
  recallEntryFromJson,
  waitingFormFromJson,
} from '../models/desk';
import type { IntakeSubmission } from '../models/patient_intake';
import { formatDay } from '../util/dates';

import { AccountRepository } from './repo_account';
import { type Json, must, run, trimOrNull } from './repository_base';

/// The front desk's daily work: closing the day, calling patients back,
/// archiving, spotting duplicates, signed notes, and the public form.
export class DeskRepository extends AccountRepository {
  // ── Closing the day ───────────────────────────────────────────────────────

  /// Front desk and admins; the database refuses anyone else.
  async fetchDayClose(clinicId: string, day: Date): Promise<DayClose> {
    return dayCloseFromJson((await must(this.db.rpc('day_close', { p_clinic_id: clinicId, p_date: formatDay(day) }))) as Json);
  }


  // ── Recall list ───────────────────────────────────────────────────────────

  /// Everyone due back within [days] from now, soonest first.
  async fetchRecallList(clinicId: string, days = 30): Promise<RecallEntry[]> {
    const rows = await must(this.db.rpc('recall_list', { p_clinic_id: clinicId, p_days: days }));
    return ((rows ?? []) as Json[]).map(recallEntryFromJson);
  }

  /// `contacted` with a note, `dismissed` until their next visit, or `clear`
  /// to undo either.
  setRecallFollowup(patientId: string, action: 'contacted' | 'dismissed' | 'clear', note?: string | null): Promise<void> {
    return run(this.db.rpc('set_recall_followup', { p_patient_id: patientId, p_action: action, p_note: trimOrNull(note) }));
  }


  // ── Charts ────────────────────────────────────────────────────────────────

  /// Refused while they have a visit coming up.
  setPatientArchived(patientId: string, archived: boolean): Promise<void> {
    return run(this.db.rpc('set_patient_archived', { p_patient_id: patientId, p_archived: archived }));
  }

  /// Charts that may already be this person, archived ones included.
  async findPossibleDuplicates(
    clinicId: string,
    who: { fullName: string; phone: string; dateOfBirth?: string | null },
  ): Promise<PossibleDuplicate[]> {
    const rows = await must(
      this.db.rpc('find_possible_duplicates', {
        p_clinic_id: clinicId,
        p_full_name: who.fullName,
        p_phone: who.phone,
        p_date_of_birth: who.dateOfBirth ?? null,
      }),
    );
    return ((rows ?? []) as Json[]).map(possibleDuplicateFromJson);
  }


  // ── Signed visit notes ────────────────────────────────────────────────────

  /// Locks the note under the signed-in clinician's name. There is no undo.
  signVisitNote(appointmentId: string): Promise<void> {
    return run(this.db.rpc('sign_visit_note', { p_appointment_id: appointmentId }));
  }

  addNoteAddendum(args: { appointmentId: string; clinicId: string; body: string }): Promise<void> {
    return run(
      this.db.from('visit_note_addenda').insert({ appointment_id: args.appointmentId, clinic_id: args.clinicId, body: args.body.trim() }),
    );
  }


  // ── The public patient form ───────────────────────────────────────────────

  /// The clinic's form address, or null if it was never turned on. Staff.
  async fetchIntakeFormLink(clinicId: string): Promise<IntakeFormLink | null> {
    const row = await must(this.db.from('intake_form_links').select('code, enabled').eq('clinic_id', clinicId).maybeSingle());
    return row == null ? null : { code: (row as Json).code, enabled: (row as Json).enabled };
  }

  /// Admins. `replace` makes a new code; the old address stops working.
  setIntakeFormLink(clinicId: string, action: 'on' | 'off' | 'replace'): Promise<void> {
    return run(this.db.rpc('set_intake_form_link', { p_clinic_id: clinicId, p_action: action }));
  }

  /// Null when the address no longer works. Readable signed out.
  async fetchIntakeFormInfo(slug: string, code: string): Promise<IntakeFormInfo | null> {
    const r = (await must(this.db.rpc('intake_form_info', { p_slug: slug, p_code: code }))) as Json | null;
    return r == null ? null : { clinicName: r.clinic_name, isDental: r.is_dental === true };
  }

  /// Sends the form to the clinic's front desk. Answers a claim, good for a
  /// day, that ties it to an account created right after (see signUp).
  async submitIntakeForm(slug: string, code: string, form: IntakeSubmission): Promise<string> {
    return (await must(
      this.db.rpc('submit_intake_form', { p_slug: slug, p_code: code, p_person: form.person, p_intake: form.intake }),
    )) as string;
  }

  /// Forms waiting for the desk, oldest first.
  async fetchWaitingForms(clinicId: string): Promise<WaitingForm[]> {
    const rows = await must(
      this.db
        .from('intake_submissions')
        // By name: the claim's hash is not readable, so `*` is refused.
        .select('id, clinic_id, person, intake, submitted_at, profile_id')
        .eq('clinic_id', clinicId)
        .eq('status', 'pending')
        .order('submitted_at'),
    );
    return ((rows ?? []) as Json[]).map(waitingFormFromJson);
  }

  /// Files a form: on [patientId]'s chart, or as a new patient without one.
  /// Answers the chart's id.
  async acceptWaitingForm(id: string, patientId?: string | null): Promise<string> {
    return (await must(this.db.rpc('accept_intake_submission', { p_id: id, p_patient_id: patientId ?? null }))) as string;
  }

  discardWaitingForm(id: string): Promise<void> {
    return run(this.db.rpc('discard_intake_submission', { p_id: id }));
  }

  /// The signed-in account's own forms no clinic has looked at yet.
  async fetchMyWaitingForms(): Promise<{ clinicName: string; submittedAt: Date }[]> {
    const rows = await must(this.db.rpc('my_waiting_forms'));
    return ((rows ?? []) as Json[]).map((r) => ({ clinicName: r.clinic_name, submittedAt: new Date(r.submitted_at) }));
  }
}
