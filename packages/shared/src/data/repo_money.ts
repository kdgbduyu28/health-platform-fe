import { type EstimateLine, TreatmentEstimate } from '../models/estimate';
import { BillingSummary, Invoice, type PaymentMethod } from '../models/invoice';
import { LedgerEntry, LedgerSummary } from '../models/ledger';
import { Prescription, type RxItem, rxItemToJson } from '../models/prescription';
import { formatDay } from '../util/dates';

import { type Json, RepositoryBase, must, run, trimOrNull } from './repository_base';
import { RecordsRepository } from './repo_records';

/// The roster and catalogue, billing, prices and the ledger, prescriptions and estimates.
export class MoneyRepository extends RecordsRepository {
  // ── Roster, catalogue and time off (admins; a doctor their own schedule) ──

  /// Adds a doctor to [clinicId]'s roster.
  addDoctor(args: {
    clinicId: string;
    name: string;
    specialty: string;
    weekdays: number[];
    timeSlots: string[];
  }): Promise<void> {
    return run(
      this.db.from('doctors').insert({
        clinic_id: args.clinicId,
        full_name: args.name,
        specialty: args.specialty,
        available_weekdays: args.weekdays,
        available_time_slots: args.timeSlots,
      }),
    );
  }

  /// Changes a roster row. The database lets a doctor change only their own
  /// weekdays and time slots; everything else is the admin's.
  updateDoctor(doctorId: string, changes: Json): Promise<void> {
    return run(this.db.from('doctors').update(changes).eq('id', doctorId));
  }

  addService(args: {
    clinicId: string;
    name: string;
    durationMinutes: number;
    price?: number | null;
    recallMonths?: number | null;
  }): Promise<void> {
    return run(
      this.db.from('services').insert({
        clinic_id: args.clinicId,
        name: args.name,
        duration_minutes: args.durationMinutes,
        price: args.price ?? null,
        recall_months: args.recallMonths ?? null,
      }),
    );
  }

  /// Services are retired (`is_active: false`), never deleted: past visits
  /// point at them.
  updateService(serviceId: string, changes: Json): Promise<void> {
    return run(this.db.from('services').update(changes).eq('id', serviceId));
  }

  /// Books leave for [doctorId], or closes the whole clinic when it is null.
  addTimeOff(args: {
    clinicId: string;
    doctorId?: string | null;
    startsOn: Date;
    endsOn: Date;
    reason?: string | null;
  }): Promise<void> {
    return run(
      this.db.from('doctor_time_off').insert({
        clinic_id: args.clinicId,
        doctor_id: args.doctorId ?? null,
        starts_on: formatDay(args.startsOn),
        ends_on: formatDay(args.endsOn),
        reason: trimOrNull(args.reason),
      }),
    );
  }

  deleteTimeOff(id: string): Promise<void> {
    return run(this.db.from('doctor_time_off').delete().eq('id', id));
  }

  async updateMyProfile(changes: { fullName?: string; phone?: string }): Promise<void> {
    const uid = await this.uid();
    if (uid == null) return;
    await run(
      this.db
        .from('profiles')
        .update({
          ...(changes.fullName != null ? { full_name: changes.fullName } : {}),
          ...(changes.phone != null ? { phone: changes.phone } : {}),
        })
        .eq('id', uid),
    );
  }


  // ── Billing ───────────────────────────────────────────────────────────────
  // The database computes every total and moves every status; see
  // 20260924120100_billing. The front desk and admins write, other staff
  // read, a patient reads their own bills once issued.

  /// Bills at [clinicId], newest first.
  async fetchInvoices(clinicId: string): Promise<Invoice[]> {
    const rows = await must(
      this.db
        .from('invoices')
        .select(RepositoryBase.invoiceSelect)
        .eq('clinic_id', clinicId)
        .order('created_at', { ascending: false })
        .limit(300),
    );
    return (rows as Json[]).map(Invoice.fromJson);
  }

  /// Bills on one chart, newest first. For a patient, RLS already leaves out
  /// drafts.
  async fetchPatientInvoices(patientId: string): Promise<Invoice[]> {
    const rows = await must(
      this.db
        .from('invoices')
        .select(RepositoryBase.invoiceSelect)
        .eq('patient_id', patientId)
        .order('created_at', { ascending: false }),
    );
    return (rows as Json[]).map(Invoice.fromJson);
  }

  async fetchInvoice(invoiceId: string): Promise<Invoice | null> {
    const row = await must(
      this.db.from('invoices').select(RepositoryBase.invoiceSelect).eq('id', invoiceId).maybeSingle(),
    );
    return row == null ? null : Invoice.fromJson(row);
  }

  /// The visit's live bill — not a voided one — or null.
  async fetchAppointmentInvoice(appointmentId: string): Promise<Invoice | null> {
    const row = await must(
      this.db
        .from('invoices')
        .select(RepositoryBase.invoiceSelect)
        .eq('appointment_id', appointmentId)
        .neq('status', 'void')
        .maybeSingle(),
    );
    return row == null ? null : Invoice.fromJson(row);
  }

  /// A draft for the visit with its service as the first line, or its
  /// existing bill. Returns the bill's id.
  async createInvoiceForAppointment(appointmentId: string): Promise<string> {
    return (await must(this.db.rpc('create_invoice_for_appointment', { p_appointment_id: appointmentId }))) as string;
  }

  /// An empty draft for a chart, not tied to a visit.
  async createInvoice(args: { clinicId: string; patientId: string }): Promise<string> {
    const row = await must(
      this.db.from('invoices').insert({ clinic_id: args.clinicId, patient_id: args.patientId }).select('id').single(),
    );
    return (row as Json).id;
  }

  addInvoiceItem(args: {
    invoiceId: string;
    clinicId: string;
    description: string;
    unitPrice: number;
    quantity?: number;
    serviceId?: string | null;
  }): Promise<void> {
    return run(
      this.db.from('invoice_items').insert({
        invoice_id: args.invoiceId,
        clinic_id: args.clinicId,
        description: args.description.trim(),
        unit_price: args.unitPrice,
        quantity: args.quantity ?? 1,
        service_id: args.serviceId ?? null,
      }),
    );
  }

  updateInvoiceItem(itemId: string, args: { description: string; unitPrice: number; quantity: number }): Promise<void> {
    return run(
      this.db
        .from('invoice_items')
        .update({ description: args.description.trim(), unit_price: args.unitPrice, quantity: args.quantity })
        .eq('id', itemId),
    );
  }

  deleteInvoiceItem(itemId: string): Promise<void> {
    return run(this.db.from('invoice_items').delete().eq('id', itemId));
  }

  /// The discount on a draft, with the senior citizen or PWD ID it was given
  /// on. Zero clears it.
  setInvoiceDiscount(invoiceId: string, args: { amount: number; reason?: string | null; idNumber?: string | null }): Promise<void> {
    return run(
      this.db
        .from('invoices')
        .update({
          discount_amount: args.amount,
          discount_reason: args.amount === 0 ? null : trimOrNull(args.reason),
          discount_id_number: args.amount === 0 ? null : trimOrNull(args.idNumber),
        })
        .eq('id', invoiceId),
    );
  }

  setInvoiceNotes(invoiceId: string, notes: string | null): Promise<void> {
    return run(this.db.from('invoices').update({ notes: trimOrNull(notes) }).eq('id', invoiceId));
  }

  /// Numbers and locks the bill; returns its number.
  async issueInvoice(invoiceId: string): Promise<string> {
    return (await must(this.db.rpc('issue_invoice', { p_invoice_id: invoiceId }))) as string;
  }

  voidInvoice(invoiceId: string, reason: string): Promise<void> {
    return run(this.db.rpc('void_invoice', { p_invoice_id: invoiceId, p_reason: reason }));
  }

  /// Drafts only; the database refuses the rest.
  deleteInvoice(invoiceId: string): Promise<void> {
    return run(this.db.from('invoices').delete().eq('id', invoiceId));
  }

  recordPayment(args: {
    invoiceId: string;
    clinicId: string;
    amount: number;
    method: PaymentMethod;
    reference?: string | null;
    receiptNumber?: string | null;
  }): Promise<void> {
    return run(
      this.db.from('payments').insert({
        invoice_id: args.invoiceId,
        clinic_id: args.clinicId,
        amount: args.amount,
        method: args.method,
        reference: trimOrNull(args.reference),
        receipt_number: trimOrNull(args.receiptNumber),
      }),
    );
  }

  /// Writes down, corrects or clears the official receipt given for a
  /// payment. The only thing about one that can change.
  setPaymentReceipt(paymentId: string, number: string | null): Promise<void> {
    return run(this.db.rpc('set_payment_receipt', { p_payment_id: paymentId, p_number: trimOrNull(number) }));
  }

  /// Admins only.
  voidPayment(paymentId: string, reason: string): Promise<void> {
    return run(this.db.rpc('void_payment', { p_payment_id: paymentId, p_reason: reason }));
  }

  async fetchBillingSummary(clinicId: string, range: { from: Date; to: Date }): Promise<BillingSummary> {
    const row = await must(
      this.db.rpc('billing_summary', {
        p_clinic_id: clinicId,
        p_from: formatDay(range.from),
        p_to: formatDay(range.to),
      }),
    );
    return BillingSummary.fromJson(row as Json);
  }


  // ── Prices, expenses and the ledger ───────────────────────────────────────
  // 20260930120000_payments_ledger. The front desk and admins.

  /// Null clears the price.
  setServicePrice(serviceId: string, price: number | null): Promise<void> {
    return run(this.db.rpc('set_service_price', { p_service_id: serviceId, p_price: price }));
  }

  async fetchLedgerSummary(clinicId: string, range: { from: Date; to: Date }): Promise<LedgerSummary> {
    const row = await must(
      this.db.rpc('ledger_summary', {
        p_clinic_id: clinicId,
        p_from: formatDay(range.from),
        p_to: formatDay(range.to),
      }),
    );
    return LedgerSummary.fromJson(row as Json);
  }

  /// Payments and expenses in the range, newest first.
  async fetchLedgerEntries(clinicId: string, range: { from: Date; to: Date }): Promise<LedgerEntry[]> {
    const rows = await must(
      this.db.rpc('ledger_entries', {
        p_clinic_id: clinicId,
        p_from: formatDay(range.from),
        p_to: formatDay(range.to),
      }),
    );
    return ((rows ?? []) as Json[]).map(LedgerEntry.fromJson);
  }

  addExpense(args: {
    clinicId: string;
    spentOn: Date;
    category: string;
    amount: number;
    method: PaymentMethod;
    description?: string | null;
    reference?: string | null;
  }): Promise<void> {
    return run(
      this.db.from('expenses').insert({
        clinic_id: args.clinicId,
        spent_on: formatDay(args.spentOn),
        category: args.category,
        amount: args.amount,
        method: args.method,
        description: args.description ?? null,
        reference: args.reference ?? null,
      }),
    );
  }

  /// Admins only.
  voidExpense(expenseId: string, reason: string): Promise<void> {
    return run(this.db.rpc('void_expense', { p_expense_id: expenseId, p_reason: reason }));
  }


  // ── Prescriptions ────────────────────────────────────────────────────────
  // 20261102120100_prescriptions. Written by the prescribing doctor; read by
  // clinicians and the patient (who never sees a voided one).

  /// One chart's prescriptions, newest first.
  async fetchPatientPrescriptions(patientId: string): Promise<Prescription[]> {
    const rows = await must(
      this.db.from('prescriptions').select(Prescription.select).eq('patient_id', patientId).order('issued_at', { ascending: false }),
    );
    return (rows as Json[]).map(Prescription.fromJson);
  }

  /// Those written at one visit, oldest first.
  async fetchVisitPrescriptions(appointmentId: string): Promise<Prescription[]> {
    const rows = await must(
      this.db.from('prescriptions').select(Prescription.select).eq('appointment_id', appointmentId).order('issued_at'),
    );
    return (rows as Json[]).map(Prescription.fromJson);
  }

  async fetchPrescription(id: string): Promise<Prescription | null> {
    const row = await must(this.db.from('prescriptions').select(Prescription.select).eq('id', id).maybeSingle());
    return row == null ? null : Prescription.fromJson(row as Json);
  }

  /// Writes one in [doctorId]'s name — the signed-in doctor's own roster row.
  async writePrescription(args: {
    clinicId: string;
    patientId: string;
    doctorId: string;
    appointmentId?: string | null;
    items: RxItem[];
    notes?: string | null;
  }): Promise<string> {
    const row = await must(
      this.db
        .from('prescriptions')
        .insert({
          clinic_id: args.clinicId,
          patient_id: args.patientId,
          doctor_id: args.doctorId,
          appointment_id: args.appointmentId ?? null,
          items: args.items.map(rxItemToJson),
          notes: args.notes?.trim() || null,
        })
        .select('id')
        .single(),
    );
    return (row as Json).id as string;
  }

  voidPrescription(id: string, reason: string): Promise<void> {
    return run(this.db.rpc('void_prescription', { p_id: id, p_reason: reason }));
  }


  // ── Treatment estimates ──────────────────────────────────────────────────
  // 20261106120000_treatment_estimates. Staff write and read them; a patient
  // reads their own once sent.

  /// One chart's estimates, newest first.
  async fetchPatientEstimates(patientId: string): Promise<TreatmentEstimate[]> {
    const rows = await must(
      this.db.from('treatment_estimates').select(TreatmentEstimate.select).eq('patient_id', patientId).order('created_at', { ascending: false }),
    );
    return (rows as Json[]).map(TreatmentEstimate.fromJson);
  }

  /// Accepted estimates at the clinic that no bill has been made from yet,
  /// oldest decision first.
  async fetchUnbilledEstimates(clinicId: string): Promise<TreatmentEstimate[]> {
    const rows = await must(
      this.db
        .from('treatment_estimates')
        .select(TreatmentEstimate.select)
        .eq('clinic_id', clinicId)
        .eq('status', 'accepted')
        .is('invoice_id', null)
        .order('decided_at'),
    );
    return (rows as Json[]).map(TreatmentEstimate.fromJson);
  }

  async fetchEstimate(id: string): Promise<TreatmentEstimate | null> {
    const row = await must(this.db.from('treatment_estimates').select(TreatmentEstimate.select).eq('id', id).maybeSingle());
    return row == null ? null : TreatmentEstimate.fromJson(row as Json);
  }

  /// Creates a draft, or rewrites one: its title, notes, validity and every
  /// line. Answers its id.
  async saveEstimateDraft(args: {
    id?: string | null;
    clinicId: string;
    patientId: string;
    title: string | null;
    notes: string | null;
    validUntil: Date | null;
    lines: EstimateLine[];
  }): Promise<string> {
    const head = {
      title: args.title?.trim() || null,
      notes: args.notes?.trim() || null,
      valid_until: args.validUntil == null ? null : formatDay(args.validUntil),
    };
    let id = args.id ?? null;
    if (id == null) {
      const row = await must(
        this.db
          .from('treatment_estimates')
          .insert({ clinic_id: args.clinicId, patient_id: args.patientId, ...head })
          .select('id')
          .single(),
      );
      id = (row as Json).id as string;
    } else {
      await run(this.db.from('treatment_estimates').update(head).eq('id', id));
      await run(this.db.from('estimate_items').delete().eq('estimate_id', id));
    }
    if (args.lines.length > 0) {
      await run(
        this.db.from('estimate_items').insert(
          args.lines.map((l, i) => ({
            estimate_id: id,
            clinic_id: args.clinicId,
            service_id: l.serviceId,
            dental_entry_id: l.dentalEntryId,
            tooth: l.tooth,
            description: l.description.trim(),
            quantity: l.quantity,
            unit_price: l.unitPrice,
            position: i,
          })),
        ),
      );
    }
    return id;
  }

  deleteEstimateDraft(id: string): Promise<void> {
    return run(this.db.from('treatment_estimates').delete().eq('id', id));
  }

  sendEstimate(id: string): Promise<void> {
    return run(this.db.rpc('send_estimate', { p_id: id }));
  }

  decideEstimate(id: string, accept: boolean): Promise<void> {
    return run(this.db.rpc('decide_estimate', { p_id: id, p_accept: accept }));
  }

  voidEstimate(id: string, reason: string): Promise<void> {
    return run(this.db.rpc('void_estimate', { p_id: id, p_reason: reason }));
  }

  /// The draft bill an accepted estimate becomes. Answers the bill's id.
  async estimateToInvoice(id: string): Promise<string> {
    const invoiceId = await must(this.db.rpc('estimate_to_invoice', { p_id: id }));
    return invoiceId as unknown as string;
  }

}
