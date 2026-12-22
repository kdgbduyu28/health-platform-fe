import { Appointment } from '../models/appointment';
import type { AppointmentStatus } from '../models/appointment_status';
import { Clinic } from '../models/clinic';
import { ClinicPage } from '../models/clinic_page';
import { ClinicalNote } from '../models/clinical_note';
import { type DentalCode, type DentalEntryStatus, DentalEntry, type ToothSurface } from '../models/dental_chart';
import { Doctor } from '../models/doctor';
import { ClinicMembership } from '../models/membership';
import { Patient, type PatientFlag, PatientPage, type PatientSort } from '../models/patient';
import { Profile } from '../models/profile';
import { Service } from '../models/service';
import { TimeOff } from '../models/time_off';
import { formatDay } from '../util/dates';

import { type Json, RepositoryBase, must, run, trimOrNull, utc } from './repository_base';

/// Reads and writes of clinics, patients and visits.
export class CoreRepository extends RepositoryBase {
  // ── Reads ─────────────────────────────────────────────────────────────────

  /// Every clinic this user belongs to, as staff or as a patient. RLS does
  /// the scoping; a signed-in user attached to nothing gets an empty list.
  async fetchClinics(): Promise<Clinic[]> {
    const rows = await must(this.db.from('clinics').select(RepositoryBase.clinicSelect).order('name'));
    return (rows as Json[]).map(Clinic.fromJson);
  }

  /// The public page of the active clinic at [slug], or null if there is
  /// none. Works signed out: it is the only thing `anon` may read.
  async fetchClinicPage(slug: string): Promise<ClinicPage | null> {
    const row = await must(this.db.rpc('clinic_by_slug', { p_slug: slug }));
    return row == null ? null : ClinicPage.fromJson(row as Json);
  }

  async fetchMyProfile(): Promise<Profile | null> {
    const uid = await this.uid();
    if (uid == null) return null;
    const row = await must(this.db.from('profiles').select().eq('id', uid).maybeSingle());
    return row == null ? null : Profile.fromJson(row);
  }

  /// The signed-in account's staff roles, one per clinic.
  async fetchMyMemberships(): Promise<ClinicMembership[]> {
    const uid = await this.uid();
    if (uid == null) return [];
    const rows = await must(
      this.db.from('clinic_memberships').select('profile_id, clinic_id, role, branch_locked').eq('profile_id', uid),
    );
    return (rows as Json[]).map(ClinicMembership.fromJson);
  }

  /// Every chart the signed-in account holds — one per clinic joined.
  ///
  /// Two steps rather than one filtered embed: staff can also read the charts
  /// at their clinics, so "patients I can see" is not "my charts". Filtering
  /// on the person's account link is what separates the two.
  async fetchMyPatients(): Promise<Patient[]> {
    const uid = await this.uid();
    if (uid == null) return [];
    const person = await must(this.db.from('persons').select('id').eq('profile_id', uid).maybeSingle());
    if (person == null) return [];
    const rows = await must(
      this.db
        .from('patients')
        .select(`${RepositoryBase.patientSelect}, intake:patient_intakes(updated_at)`)
        .eq('person_id', (person as Json).id),
    );
    return (rows as Json[]).map(Patient.fromJson);
  }

  /// Roster rows linked to the signed-in account — one per clinic they
  /// practise at.
  async fetchMyDoctors(): Promise<Doctor[]> {
    const uid = await this.uid();
    if (uid == null) return [];
    const rows = await must(this.db.from('doctors').select().eq('profile_id', uid));
    return (rows as Json[]).map(Doctor.fromJson);
  }

  /// The appointments the signed-in user may see from [since] on — the
  /// working set every screen filters. Older visits are read a page at a time
  /// with [fetchPastAppointments], so a clinic's years of history never load
  /// up front.
  async fetchAppointments(since: Date): Promise<Appointment[]> {
    const rows = await must(
      this.db
        .from('appointments')
        .select(RepositoryBase.appointmentSelect)
        .gte('scheduled_at', utc(since))
        .order('scheduled_at', { ascending: true }),
    );
    return (rows as Json[]).map(Appointment.fromJson);
  }

  /// One appointment, however old. Null if it does not exist or RLS hides it.
  async fetchAppointment(id: string): Promise<Appointment | null> {
    const row = await must(
      this.db.from('appointments').select(RepositoryBase.appointmentSelect).eq('id', id).maybeSingle(),
    );
    return row == null ? null : Appointment.fromJson(row);
  }

  /// Visits at [clinicId] that start in [from, to), oldest first — one
  /// calendar page, however far back. RLS still decides whose.
  async fetchAppointmentsBetween(clinicId: string, from: Date, to: Date): Promise<Appointment[]> {
    const rows = await must(
      this.db
        .from('appointments')
        .select(RepositoryBase.appointmentSelect)
        .eq('clinic_id', clinicId)
        .gte('scheduled_at', utc(from))
        .lt('scheduled_at', utc(to))
        .order('scheduled_at', { ascending: true }),
    );
    return (rows as Json[]).map(Appointment.fromJson);
  }

  /// Visits at [clinicId] before [before], newest first: rows [offset] to
  /// [offset] + [limit] − 1. Narrowed to one doctor or one chart when given.
  async fetchPastAppointments(args: {
    clinicId: string;
    before: Date;
    doctorId?: string | null;
    patientId?: string | null;
    offset?: number;
    limit?: number;
  }): Promise<Appointment[]> {
    const offset = args.offset ?? 0;
    const limit = args.limit ?? 20;
    let q = this.db
      .from('appointments')
      .select(RepositoryBase.appointmentSelect)
      .eq('clinic_id', args.clinicId)
      .lt('scheduled_at', utc(args.before));
    if (args.doctorId != null) q = q.eq('doctor_id', args.doctorId);
    if (args.patientId != null) q = q.eq('patient_id', args.patientId);
    const rows = await must(
      q.order('scheduled_at', { ascending: false }).order('id').range(offset, offset + limit - 1),
    );
    return (rows as Json[]).map(Appointment.fromJson);
  }

  async fetchDoctors(clinicId: string): Promise<Doctor[]> {
    const rows = await must(
      this.db.from('doctors').select().eq('clinic_id', clinicId).eq('is_active', true).order('full_name'),
    );
    return (rows as Json[]).map(Doctor.fromJson);
  }

  async fetchServices(clinicId: string): Promise<Service[]> {
    const rows = await must(
      this.db.from('services').select().eq('clinic_id', clinicId).eq('is_active', true).order('name'),
    );
    return (rows as Json[]).map(Service.fromJson);
  }

  /// The times [doctorId] can still take a [serviceId]-long visit on [day]
  /// (the clinic's calendar day), from `public.available_slots`: working days
  /// only, nobody's leave, nothing past, nothing overlapping.
  ///
  /// [ignoreAppointmentId] leaves one visit out — the one being moved — so it
  /// does not block the times around its own.
  async fetchAvailableSlots(args: {
    doctorId: string;
    day: Date;
    serviceId?: string | null;
    ignoreAppointmentId?: string | null;
  }): Promise<Date[]> {
    const rows = await must(
      this.db.rpc('available_slots', {
        p_doctor_id: args.doctorId,
        p_date: formatDay(args.day),
        p_service_id: args.serviceId ?? null,
        ...(args.ignoreAppointmentId != null ? { p_ignore: args.ignoreAppointmentId } : {}),
      }),
    );
    return ((rows ?? []) as string[]).map((t) => new Date(t));
  }

  /// The whole roster at [clinicId], inactive doctors included. Admin view.
  async fetchRoster(clinicId: string): Promise<Doctor[]> {
    const rows = await must(this.db.from('doctors').select().eq('clinic_id', clinicId).order('full_name'));
    return (rows as Json[]).map(Doctor.fromJson);
  }

  /// The whole catalogue at [clinicId], retired services included. Admin view.
  async fetchCatalogue(clinicId: string): Promise<Service[]> {
    const rows = await must(this.db.from('services').select().eq('clinic_id', clinicId).order('name'));
    return (rows as Json[]).map(Service.fromJson);
  }

  /// Leave and closures at [clinicId] that have not ended yet. Staff only.
  async fetchTimeOff(clinicId: string): Promise<TimeOff[]> {
    const rows = await must(
      this.db
        .from('doctor_time_off')
        .select()
        .eq('clinic_id', clinicId)
        .gte('ends_on', formatDay(new Date()))
        .order('starts_on'),
    );
    return (rows as Json[]).map(TimeOff.fromJson);
  }

  /// One page of the charts at [clinicId] matching [query] (name, email, or
  /// phone however typed) and carrying every one of [filters], sorted by
  /// [sort] (name by default), with each chart's visits, balance and remarks.
  /// Searched in the database: see `public.search_patients`.
  async searchPatients(
    clinicId: string,
    opts: {
      query?: string | null;
      offset?: number;
      limit?: number;
      filters?: ReadonlySet<PatientFlag>;
      sort?: PatientSort;
      descending?: boolean;
    } = {},
  ): Promise<PatientPage> {
    const filters = opts.filters ?? new Set<PatientFlag>();
    const sort = opts.sort ?? 'name';
    const row = await must(
      this.db.rpc('search_patients', {
        p_clinic_id: clinicId,
        p_query: opts.query ?? null,
        p_limit: opts.limit ?? 30,
        p_offset: opts.offset ?? 0,
        // Only when asked for, so the pickers keep working on a database
        // without them.
        ...(filters.size > 0 ? { p_filters: [...filters] } : {}),
        ...(sort !== 'name' ? { p_sort: sort } : {}),
        ...(opts.descending ? { p_desc: true } : {}),
      }),
    );
    return PatientPage.fromJson(row as Json);
  }

  /// One chart, with its person. Null if it does not exist or RLS hides it.
  async fetchPatient(patientId: string): Promise<Patient | null> {
    const row = await must(
      this.db.from('patients').select(RepositoryBase.patientSelect).eq('id', patientId).maybeSingle(),
    );
    return row == null ? null : Patient.fromJson(row);
  }

  /// Every appointment on one chart, newest first.
  ///
  /// With [withVisitNotes] each one carries its consultation note. Ask for
  /// that only as a clinician: RLS returns no notes to anyone else, so the
  /// embed would come back empty and look like "no notes written".
  async fetchPatientHistory(patientId: string, withVisitNotes = false): Promise<Appointment[]> {
    const rows = await must(
      this.db
        .from('appointments')
        .select(withVisitNotes ? RepositoryBase.historySelect : RepositoryBase.appointmentSelect)
        .eq('patient_id', patientId)
        .order('scheduled_at', { ascending: false }),
    );
    return (rows as Json[]).map(Appointment.fromJson);
  }

  /// The standing medical note on a chart. Clinicians only.
  async fetchChartNote(patientId: string): Promise<ClinicalNote | null> {
    const row = await must(this.db.from('chart_notes').select().eq('patient_id', patientId).maybeSingle());
    return ClinicalNote.fromNullableJson(row);
  }

  /// The consultation note on one appointment. Clinicians only.
  async fetchVisitNote(appointmentId: string): Promise<ClinicalNote | null> {
    const row = await must(
      this.db.from('visit_notes').select('*, addenda:visit_note_addenda(*)').eq('appointment_id', appointmentId).maybeSingle(),
    );
    return ClinicalNote.fromNullableJson(row);
  }

  /// Every entry on a chart's dental chart, notes included. Staff at the
  /// clinic only; a patient reads theirs with [fetchMyDentalChart].
  async fetchDentalEntries(patientId: string): Promise<DentalEntry[]> {
    const rows = await must(
      this.db.from('dental_chart_entries').select().eq('patient_id', patientId).order('created_at'),
    );
    return (rows as Json[]).map(DentalEntry.fromJson);
  }

  /// The signed-in patient's own dental chart, without the clinic's notes.
  async fetchMyDentalChart(patientId: string): Promise<DentalEntry[]> {
    const rows = await must(this.db.rpc('patient_dental_chart', { p_patient_id: patientId }));
    return ((rows ?? []) as Json[]).map(DentalEntry.fromJson);
  }

  /// Everyone on staff at [clinicId], with their name and email. Readable by
  /// the clinic's admins.
  async fetchStaff(clinicId: string): Promise<ClinicMembership[]> {
    const rows = await must(
      this.db
        .from('clinic_memberships')
        .select('profile_id, clinic_id, role, branch_locked, profile:profiles(full_name, email)')
        .eq('clinic_id', clinicId),
    );
    return (rows as Json[])
      .map(ClinicMembership.fromJson)
      .sort((a, b) => (a.fullName ?? '').localeCompare(b.fullName ?? ''));
  }


  // ── Writes ────────────────────────────────────────────────────────────────

  /// Books an appointment.
  ///
  /// [status] is left at pending for patient bookings — RLS rejects anything
  /// else from a patient — while staff may pass `confirmed` for a walk-in.
  async book(args: {
    clinicId: string;
    patientId: string;
    doctorId: string;
    serviceName: string;
    scheduledAt: Date;
    serviceId?: string | null;
    status?: AppointmentStatus;
  }): Promise<void> {
    await run(
      this.db.from('appointments').insert({
        clinic_id: args.clinicId,
        patient_id: args.patientId,
        doctor_id: args.doctorId,
        service_id: args.serviceId ?? null,
        service_name: args.serviceName,
        scheduled_at: utc(args.scheduledAt),
        status: args.status ?? 'pending',
      }),
    );
  }

  /// Books a visit that already happened but was never entered, returning
  /// its id. It goes in confirmed, the furthest the database lets a new visit
  /// start; [completeRecordedVisit] takes it the rest of the way. Staff
  /// bookings notify nobody, and nothing stops a past time for staff.
  async recordPastVisit(args: {
    clinicId: string;
    patientId: string;
    doctorId: string;
    serviceName: string;
    scheduledAt: Date;
    serviceId?: string | null;
  }): Promise<string> {
    const row = await must(
      this.db
        .from('appointments')
        .insert({
          clinic_id: args.clinicId,
          patient_id: args.patientId,
          doctor_id: args.doctorId,
          service_id: args.serviceId ?? null,
          service_name: args.serviceName,
          scheduled_at: utc(args.scheduledAt),
          status: 'confirmed',
        })
        .select('id')
        .single(),
    );
    return (row as Json).id;
  }

  /// Walks a recorded visit from confirmed to completed. Anyone on staff may.
  /// The completed time is stamped as now.
  completeRecordedVisit(appointmentId: string): Promise<string | null> {
    return this.completeVisit(appointmentId);
  }

  /// Marks a visit done with the services performed — service id → how many
  /// times — and puts them on its draft bill at the catalogue price. Returns
  /// the visit's bill, or null when it has none (no services, no bill).
  /// Called again on a completed visit, it corrects the services.
  async completeVisit(appointmentId: string, services: ReadonlyMap<string, number> = new Map()): Promise<string | null> {
    const id = await must(
      this.db.rpc('complete_visit', {
        p_appointment_id: appointmentId,
        p_services: [...services.entries()].map(([serviceId, quantity]) => ({ service_id: serviceId, quantity })),
      }),
    );
    return (id as string | null) ?? null;
  }

  updateStatus(appointmentId: string, status: AppointmentStatus): Promise<void> {
    return run(this.db.from('appointments').update({ status }).eq('id', appointmentId));
  }

  /// Moves a visit that has not started to [scheduledAt] — and, for staff, to
  /// [doctorId]. A patient may take only an offered time, and their visit
  /// goes back to pending for the clinic to confirm; staff keep its status.
  reschedule(appointmentId: string, scheduledAt: Date, doctorId?: string | null): Promise<void> {
    return run(
      this.db.rpc('reschedule_appointment', {
        p_appointment_id: appointmentId,
        p_scheduled_at: utc(scheduledAt),
        p_doctor_id: doctorId ?? null,
      }),
    );
  }

  /// Sets the note the patient reads on this appointment; blank clears it.
  /// The database lets only the clinic's doctors and admins change it.
  updatePatientNote(appointmentId: string, note: string | null): Promise<void> {
    return run(this.db.from('appointments').update({ patient_note: trimOrNull(note) }).eq('id', appointmentId));
  }

  /// Writes the standing medical note on a chart. An empty [body] clears it;
  /// the row stays, so who cleared it is still on record. Clinicians only.
  saveChartNote(args: { patientId: string; clinicId: string; body: string }): Promise<void> {
    return run(
      this.db
        .from('chart_notes')
        .upsert({ patient_id: args.patientId, clinic_id: args.clinicId, body: args.body }, { onConflict: 'patient_id' }),
    );
  }

  /// Writes the consultation note on an appointment. Clinicians only.
  saveVisitNote(args: { appointmentId: string; clinicId: string; body: string }): Promise<void> {
    return run(
      this.db
        .from('visit_notes')
        .upsert(
          { appointment_id: args.appointmentId, clinic_id: args.clinicId, body: args.body },
          { onConflict: 'appointment_id' },
        ),
    );
  }

  /// Charts one thing about one tooth. Doctors and admins only; the database
  /// also refuses work marked done at a visit the patient did not attend.
  addDentalEntry(args: {
    clinicId: string;
    patientId: string;
    tooth: number;
    code: DentalCode;
    status: DentalEntryStatus;
    surfaces?: ReadonlySet<ToothSurface>;
    appointmentId?: string | null;
    note?: string | null;
  }): Promise<void> {
    return run(
      this.db.from('dental_chart_entries').insert({
        clinic_id: args.clinicId,
        patient_id: args.patientId,
        appointment_id: args.appointmentId ?? null,
        tooth: args.tooth,
        code: args.code,
        status: args.status,
        surfaces: [...(args.surfaces ?? [])],
        note: trimOrNull(args.note),
      }),
    );
  }

  /// Marks planned work done at [appointmentId].
  completeDentalEntry(entryId: string, appointmentId: string): Promise<void> {
    return run(
      this.db
        .from('dental_chart_entries')
        .update({ status: 'done', appointment_id: appointmentId })
        .eq('id', entryId),
    );
  }

  deleteDentalEntry(entryId: string): Promise<void> {
    return run(this.db.from('dental_chart_entries').delete().eq('id', entryId));
  }

  /// Registers a walk-in and books their appointment in one transaction,
  /// returning the new appointment id.
  ///
  /// The `book_walk_in` function creates the person, their chart at this
  /// clinic, and the appointment together, so losing the double-booking race
  /// leaves nothing half-made behind. It is SECURITY INVOKER, so RLS still
  /// decides whether this caller may register a patient at this clinic at
  /// all.
  async bookWalkIn(args: {
    clinicId: string;
    fullName: string;
    phone: string;
    doctorId: string;
    serviceName: string;
    scheduledAt: Date;
    serviceId?: string | null;
    email?: string | null;
  }): Promise<string> {
    const id = await must(
      this.db.rpc('book_walk_in', {
        p_clinic_id: args.clinicId,
        p_full_name: args.fullName,
        p_phone: args.phone,
        p_doctor_id: args.doctorId,
        p_service_name: args.serviceName,
        p_scheduled_at: utc(args.scheduledAt),
        p_service_id: args.serviceId ?? null,
        p_email: args.email ?? null,
      }),
    );
    return id as string;
  }

}
