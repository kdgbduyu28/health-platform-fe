import { addMonths } from 'date-fns';

import type { Appointment } from './appointment';
import type { Invoice } from './invoice';
import { type AttentionReason, type Patient, type PatientFlag } from './patient';

/// The remarks on one chart, worked out from what the patient page has
/// already loaded. Mirrors `public.search_patients`, so the page and the list
/// agree.
export function patientRemarks(args: {
  patient: Patient;
  visits: Appointment[];
  invoices: Invoice[];
  plannedCount: number;
  recallMonths: number;
  /// Services with a recall interval of their own, by id.
  serviceRecallMonths?: ReadonlyMap<string, number>;
  now?: Date;
}): { flags: Set<PatientFlag>; attention: Set<AttentionReason> } {
  const at = args.now ?? new Date();
  const t = at.getTime();
  const hasNext = args.visits.some((a) => a.dateTime.getTime() > t && a.status !== 'cancelled' && a.status !== 'no_show');
  const over = args.visits
    .filter((a) => a.dateTime.getTime() <= t && (a.status === 'completed' || a.status === 'no_show'))
    .sort((a, b) => b.dateTime.getTime() - a.dateTime.getTime());
  const owed = args.invoices.filter((v) => v.status === 'issued' && v.balance > 0);
  const age = args.patient.age;

  const attention = new Set<AttentionReason>();
  if (args.plannedCount > 0 && !hasNext) attention.add('unbooked_plan');
  if (over.length > 0 && over[0].status === 'no_show') attention.add('no_show');
  const thirtyDaysAgo = t - 30 * 86_400_000;
  if (owed.some((v) => (v.issuedAt ?? v.createdAt).getTime() < thirtyDaysAgo)) attention.add('overdue_balance');

  // Due back at the soonest of: each service with its own interval, from the
  // last time they had it; and the clinic's interval from their last visit,
  // unless that visit's service has its own.
  const months = (a: Appointment) => (a.serviceId == null ? undefined : args.serviceRecallMonths?.get(a.serviceId));
  const due: number[] = [];
  const counted = new Set<string>();
  const done = args.visits.filter((a) => a.status === 'completed').sort((a, b) => b.dateTime.getTime() - a.dateTime.getTime());
  done.forEach((a, i) => {
    const own = months(a);
    if (own == null) {
      if (i === 0) due.push(addMonths(a.dateTime, args.recallMonths).getTime());
    } else if (!counted.has(a.serviceId!)) {
      counted.add(a.serviceId!);
      due.push(addMonths(a.dateTime, own).getTime());
    }
  });

  const flags = new Set<PatientFlag>();
  const archived = args.patient.archivedAt != null;
  if (due.some((d) => d < t) && !hasNext && !archived) flags.add('recall');
  if (owed.length > 0) flags.add('balance');
  if (args.patient.phone.trim() === '' && args.patient.email.trim() === '') flags.add('no_contact');
  if (attention.size > 0) flags.add('attention');
  if (age != null) flags.add(age < 18 ? 'pedia' : 'adult');
  if (archived) flags.add('archived');
  return { flags, attention };
}
