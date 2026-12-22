import { buildDayCloseHtml } from '../src/billing/day_close_print';
import { buildFormPosterHtml } from '../src/billing/form_poster';
import { Clinic } from '../src/models/clinic';
import { ClinicalNote } from '../src/models/clinical_note';
import { cashForDrawer, dayCloseFromJson, duplicateReasonText, possibleDuplicateFromJson, recallEntryFromJson, recallStage, waitingFormFromJson } from '../src/models/desk';
import { Payment } from '../src/models/invoice';
import { Patient } from '../src/models/patient';
import { movedEnough, signaturePath, signaturePoint } from '../src/models/signature';
import { elapsedLabel } from '../src/util/dates';
import { qrPath } from '../src/util/qr';

const clinic = Clinic.fromJson({ id: 'c', name: 'Tooth & <Co>', slug: 'tooth', type: 'dental', clinic_type: { display_name: 'Dental' } });
const chart = (extra: object = {}) => ({ id: 'p1', person_id: 'pe1', clinic_id: 'c', person: { full_name: 'Ana Cruz', phone: '0917' }, ...extra });

const visit = { id: 'v1', patient_name: 'Ana <b>', service_name: 'Cleaning', doctor_name: 'Reyes', scheduled_at: '2026-12-22T01:00:00Z', status: 'confirmed' };
const dayJson = {
  date: '2026-12-22',
  collected: 1500,
  payment_count: 3,
  by_method: { gcash: { total: 500, count: 1 }, cash: { total: 1000, count: 2 } },
  no_receipt_count: 1,
  expenses: 300,
  cash_expenses: 200,
  visit_count: 4,
  completed_count: 2,
  no_show_count: 1,
  cancelled_count: 0,
  open_visits: [visit],
  unbilled_visits: [{ ...visit, id: 'v2', has_draft: true }],
  unpaid_bills: [{ id: 'i1', number: 'INV-1', patient_name: 'Ben', total: 900, balance: 400 }],
  voided_payments: [],
  new_patients: [{ id: 'p9', name: 'Carla' }],
};

describe('closing the day', () => {
  test('cash comes first, and the drawer gets cash less cash expenses', () => {
    const day = dayCloseFromJson(dayJson);
    expect(day.byMethod.map((m) => m.method)[0]).toBe('cash');
    expect(cashForDrawer(day)).toBe(800);
    expect(day.unbilledVisits[0].hasDraft).toBe(true);
  });

  test('a payment method this build does not know still counts', () => {
    const day = dayCloseFromJson({ ...dayJson, by_method: { seashells: { total: 5, count: 1 } } });
    expect(day.byMethod).toEqual([{ method: 'other', total: 5, count: 1 }]);
  });

  test('the sheet carries every section, escaped, and leaves out empty ones', () => {
    const html = buildDayCloseHtml({ clinic, day: dayCloseFromJson(dayJson), printedBy: 'Dana' });
    expect(html).toContain('Tooth &amp; &lt;Co&gt;');
    expect(html).toContain('Ana &lt;b&gt;');
    expect(html).not.toContain('Ana <b>');
    expect(html).toContain('Bills not fully paid (1)');
    expect(html).toContain('draft bill not issued');
    expect(html).not.toContain('Payments voided');
    expect(html).toContain('by Dana');
  });
});

describe('recall list', () => {
  const entry = { patient: chart(), due_at: '2026-12-01T00:00:00Z', service_name: 'Cleaning', last_visit_at: '2026-06-01T00:00:00Z' };
  test('booked beats contacted beats to call', () => {
    expect(recallStage(recallEntryFromJson(entry))).toBe('call');
    const contacted = { ...entry, contacted_at: '2026-12-02T00:00:00Z', note: 'after payday' };
    expect(recallStage(recallEntryFromJson(contacted))).toBe('contacted');
    expect(recallStage(recallEntryFromJson({ ...contacted, next_visit_at: '2027-01-02T00:00:00Z' }))).toBe('booked');
  });
});

describe('possible duplicates', () => {
  test('says why, and that a chart is archived', () => {
    const d = possibleDuplicateFromJson(chart({ reasons: ['phone', 'name', 'something new'], archived_at: '2026-01-01T00:00:00Z' }));
    expect(d.patient.name).toBe('Ana Cruz');
    expect(duplicateReasonText(d)).toBe('Same phone number · Same name · Archived');
  });
});

describe('waiting forms', () => {
  test('read as a patient and an intake', () => {
    const f = waitingFormFromJson({
      id: 's1',
      clinic_id: 'c',
      person: { full_name: 'Ana Cruz', phone: '0917 555 0142', date_of_birth: '1990-05-04', sex: 'female' },
      intake: { allergies: ['penicillin'], allergies_other: 'shrimp', conditions: [], takes_medications: false, under_treatment: false, signed_name: 'Ana Cruz' },
      submitted_at: '2026-12-22T01:00:00Z',
      profile_id: null,
    });
    expect(f.patient.name).toBe('Ana Cruz');
    expect(f.patient.dateOfBirth?.getDate()).toBe(4);
    expect(f.intake.allergyLabels).toContain('shrimp');
    expect(f.intake.allergyLabels).toHaveLength(2);
    expect(f.intake.source).toBe('qr_form');
    expect(f.hasAccount).toBe(false);
  });
});

describe('signed notes', () => {
  test('read back with their addenda, oldest first', () => {
    const note = ClinicalNote.fromJson({
      body: 'Filled 36.',
      signed_at: '2026-12-01T00:00:00Z',
      signed_by_name: 'Dr. Reyes',
      addenda: [
        { id: 'b', body: 'Second', author_name: null, created_at: '2026-12-05T04:00:00Z' },
        { id: 'a', body: 'Tooth 37, not 36.', author_name: 'Dr. Reyes', created_at: '2026-12-02T04:00:00Z' },
      ],
    });
    expect(note.isSigned).toBe(true);
    expect(note.fullText).toBe('Filled 36.\n\nAdded Dec 2, 2026 by Dr. Reyes: Tooth 37, not 36.\n\nAdded Dec 5, 2026: Second');
  });
  test('an unsigned note is just itself', () => {
    const note = ClinicalNote.fromJson({ body: 'Draft' });
    expect(note.isSigned).toBe(false);
    expect(note.fullText).toBe('Draft');
  });
});

describe('receipts and archiving', () => {
  test('come from the database, or are null', () => {
    const payment = { id: 'x', amount: 5, method: 'cash', received_at: '2026-12-01T00:00:00Z' };
    expect(Payment.fromJson(payment).receiptNumber).toBeNull();
    expect(Payment.fromJson({ ...payment, receipt_number: '0042' }).receiptNumber).toBe('0042');
    expect(Patient.fromJson(chart()).archivedAt).toBeNull();
    expect(Patient.fromJson(chart({ archived_at: '2026-12-01T00:00:00Z' })).archivedAt).not.toBeNull();
  });
});

describe('drawn signatures', () => {
  // What the database accepts (20261222120300).
  const accepted = /^[ML0-9 .]+$/;
  test('any touch lands inside the canvas', () => {
    expect(signaturePoint(-20, 900, 300)).toEqual([0, 200]);
    expect(signaturePoint(150, 50, 300)).toEqual([300, 100]);
    expect(signaturePoint(9999, 10.4, 600)).toEqual([600, 10]);
  });
  test('the path uses only what the database takes', () => {
    const path = signaturePath([[[1, 2], [3, 4]], [[9, 9]], []]);
    expect(path).toBe('M1 2L3 4M9 9L9 9');
    expect(path).toMatch(accepted);
    expect(signaturePath([])).toBeNull();
    expect(signaturePath([[]])).toBeNull();
  });
  test('an endless scribble stays under the limit', () => {
    const long = Array.from({ length: 20_000 }, (_, i) => [i % 600, i % 200] as const);
    const path = signaturePath([long])!;
    expect(path.length).toBeLessThanOrEqual(30_000);
    expect(path).toMatch(accepted);
  });
  test('a still finger adds nothing', () => {
    expect(movedEnough([5, 5], [6, 6])).toBe(false);
    expect(movedEnough([5, 5], [8, 5])).toBe(true);
  });
});

describe('waiting time', () => {
  const from = new Date(2026, 11, 22, 14, 0);
  const after = (min: number) => elapsedLabel(from, new Date(from.getTime() + min * 60_000));
  test('reads like a clock on the wall', () => {
    expect(after(0.5)).toBe('just now');
    expect(after(12)).toBe('12 min');
    expect(after(60)).toBe('1 h');
    expect(after(65)).toBe('1 h 5 min');
    // The device's clock is behind the server's.
    expect(after(-3)).toBe('just now');
  });
});

describe('QR code', () => {
  const url = 'https://rowphpatient.pages.dev/dtouchdental/form/ABCDEFGHJKMN';
  test('has a margin of four on every side', () => {
    const { size, path } = qrPath(url);
    const starts = [...path.matchAll(/M(\d+) (\d+)h(\d+)/g)].map((m) => m.slice(1).map(Number));
    expect(Math.min(...starts.map((s) => s[0]))).toBe(4);
    expect(Math.min(...starts.map((s) => s[1]))).toBe(4);
    expect(Math.max(...starts.map((s) => s[0] + s[2]))).toBe(size - 4);
    expect(Math.max(...starts.map((s) => s[1] + 1))).toBe(size - 4);
  });
  test('is on the poster, with the address in words', () => {
    const html = buildFormPosterHtml({ clinic, url });
    expect(html).toContain(qrPath(url).path);
    expect(html).toContain('rowphpatient.pages.dev/dtouchdental/form/ABCDEFGHJKMN');
    expect(html).toContain('Tooth &amp; &lt;Co&gt;');
  });
});
