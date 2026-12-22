import { parseDay, parseTime, parseTimeOrNull } from '../util/dates';
import type { PaymentMethod } from './invoice';
import { paymentMethods } from './invoice';
import { parseMoney } from './money';
import { Patient } from './patient';
import { type IntakeSubmission, PatientIntake } from './patient_intake';

type Json = Record<string, any>;

// ── Closing the day ─────────────────────────────────────────────────────────

export type DayVisit = {
  id: string;
  patientName: string;
  serviceName: string;
  doctorName: string;
  scheduledAt: Date;
  /// Started a bill that was never issued. Only on visits not billed.
  hasDraft: boolean;
};

/// One day at the clinic, from `public.day_close` (20261222120000): what came
/// in, and what is still to be tidied up before going home. Every figure is
/// the database's.
export type DayClose = {
  date: Date;
  collected: number;
  paymentCount: number;
  byMethod: { method: PaymentMethod; total: number; count: number }[];
  /// Payments with no official receipt number written down.
  noReceiptCount: number;
  expenses: number;
  cashExpenses: number;
  visitCount: number;
  completedCount: number;
  noShowCount: number;
  cancelledCount: number;
  openVisits: DayVisit[];
  unbilledVisits: DayVisit[];
  unpaidBills: { id: string; number: string | null; patientName: string; total: number; balance: number }[];
  voidedPayments: {
    id: string;
    invoiceId: string;
    number: string | null;
    patientName: string;
    amount: number;
    method: PaymentMethod;
    reason: string | null;
    voidedBy: string | null;
  }[];
  newPatients: { id: string; name: string }[];
};

/// A method this build does not know yet counts as "other" rather than
/// failing the whole page.
function method(wire: string): PaymentMethod {
  return (paymentMethods as readonly string[]).includes(wire) ? (wire as PaymentMethod) : 'other';
}

function dayVisit(json: Json): DayVisit {
  return {
    id: json.id,
    patientName: json.patient_name ?? '',
    serviceName: json.service_name ?? '',
    doctorName: json.doctor_name ?? '',
    scheduledAt: parseTime(json.scheduled_at),
    hasDraft: json.has_draft === true,
  };
}

export function dayCloseFromJson(json: Json): DayClose {
  const list = (key: string) => (json[key] ?? []) as Json[];
  const byMethod = Object.entries((json.by_method ?? {}) as Record<string, Json>)
    .map(([m, v]) => ({ method: method(m), total: parseMoney(v.total), count: Number(v.count ?? 0) }))
    .sort((a, b) => paymentMethods.indexOf(a.method) - paymentMethods.indexOf(b.method));
  return {
    date: parseDay(json.date),
    collected: parseMoney(json.collected),
    paymentCount: json.payment_count ?? 0,
    byMethod,
    noReceiptCount: json.no_receipt_count ?? 0,
    expenses: parseMoney(json.expenses),
    cashExpenses: parseMoney(json.cash_expenses),
    visitCount: json.visit_count ?? 0,
    completedCount: json.completed_count ?? 0,
    noShowCount: json.no_show_count ?? 0,
    cancelledCount: json.cancelled_count ?? 0,
    openVisits: list('open_visits').map(dayVisit),
    unbilledVisits: list('unbilled_visits').map(dayVisit),
    unpaidBills: list('unpaid_bills').map((b) => ({
      id: b.id,
      number: b.number ?? null,
      patientName: b.patient_name ?? '',
      total: parseMoney(b.total),
      balance: parseMoney(b.balance),
    })),
    voidedPayments: list('voided_payments').map((p) => ({
      id: p.id,
      invoiceId: p.invoice_id,
      number: p.number ?? null,
      patientName: p.patient_name ?? '',
      amount: parseMoney(p.amount),
      method: method(p.method),
      reason: p.reason ?? null,
      voidedBy: p.voided_by ?? null,
    })),
    newPatients: list('new_patients').map((p) => ({ id: p.id, name: p.name ?? '' })),
  };
}

/// Cash taken less cash paid out: what the day added to the drawer. The
/// drawer's own starting cash is not known here.
export function cashForDrawer(day: DayClose): number {
  const cash = day.byMethod.filter((m) => m.method === 'cash').reduce((s, m) => s + m.total, 0);
  return cash - day.cashExpenses;
}

// ── The recall list ─────────────────────────────────────────────────────────

/// Someone due back, from `public.recall_list` (20261222120100).
export type RecallEntry = {
  patient: Patient;
  dueAt: Date;
  /// The service that makes them due.
  serviceName: string;
  lastVisitAt: Date;
  /// Already booked again.
  nextVisitAt: Date | null;
  contactedAt: Date | null;
  contactedBy: string | null;
  note: string | null;
  /// Last reminded in the patient app.
  remindedAt: Date | null;
  hasAccount: boolean;
};

export function recallEntryFromJson(json: Json): RecallEntry {
  return {
    patient: Patient.fromJson(json.patient),
    dueAt: parseTime(json.due_at),
    serviceName: json.service_name ?? '',
    lastVisitAt: parseTime(json.last_visit_at),
    nextVisitAt: parseTimeOrNull(json.next_visit_at),
    contactedAt: parseTimeOrNull(json.contacted_at),
    contactedBy: json.contacted_by ?? null,
    note: json.note ?? null,
    remindedAt: parseTimeOrNull(json.reminded_at),
    hasAccount: json.has_account === true,
  };
}

/// Where someone on the recall list stands: still to call, called and
/// waiting on them, or booked.
export type RecallStage = 'call' | 'contacted' | 'booked';
export function recallStage(e: RecallEntry): RecallStage {
  if (e.nextVisitAt != null) return 'booked';
  return e.contactedAt != null ? 'contacted' : 'call';
}

// ── Possible duplicates ─────────────────────────────────────────────────────

export type DuplicateReason = 'phone' | 'birthday' | 'name';
export type PossibleDuplicate = { patient: Patient; reasons: DuplicateReason[] };

const duplicateReasonLabel: Record<DuplicateReason, string> = {
  phone: 'Same phone number',
  birthday: 'Same name and birthday',
  name: 'Same name',
};

export function possibleDuplicateFromJson(json: Json): PossibleDuplicate {
  return {
    patient: Patient.fromJson(json),
    reasons: ((json.reasons ?? []) as string[]).filter((r): r is DuplicateReason => r in duplicateReasonLabel),
  };
}

/// "Same phone number · Same name · Archived".
export function duplicateReasonText(d: PossibleDuplicate): string {
  return [...d.reasons.map((r) => duplicateReasonLabel[r]), ...(d.patient.archivedAt != null ? ['Archived'] : [])].join(' · ');
}

// ── The public patient form ─────────────────────────────────────────────────

/// The address behind the clinic's QR code. Null fields never happen: a
/// clinic without one has no row.
export type IntakeFormLink = { code: string; enabled: boolean };

/// What the public page needs to show the form.
export type IntakeFormInfo = { clinicName: string; isDental: boolean };

/// A form sent from the public page, waiting for the desk.
export type WaitingForm = {
  id: string;
  /// Read as a patient and an intake, so the review shows them exactly as a
  /// chart would. Neither exists yet: their ids are empty.
  patient: Patient;
  intake: PatientIntake;
  submittedAt: Date;
  /// The sender has an account, which adding them as a new patient links.
  hasAccount: boolean;
};

export function waitingFormFromJson(json: Json): WaitingForm {
  const at = json.submitted_at as string;
  const intake = (json.intake ?? {}) as IntakeSubmission['intake'];
  return {
    id: json.id,
    patient: Patient.fromJson({ id: '', person_id: '', clinic_id: json.clinic_id, person: json.person ?? {} }),
    intake: PatientIntake.fromJson({
      ...intake,
      patient_id: '',
      under_treatment: intake.under_treatment === true,
      takes_medications: intake.takes_medications === true,
      signed_name: intake.signed_name ?? '',
      consent_at: at,
      updated_at: at,
      source: 'qr_form',
    }),
    submittedAt: parseTime(at),
    hasAccount: json.profile_id != null,
  };
}
