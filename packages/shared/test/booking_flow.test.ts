import { describe, expect, test } from 'vitest';

import { checkBooking, firstBookableDay, isBookableDay, patientBookingWindowDays } from '../src/calendar/booking_check';
import { HealthRepository } from '../src/data/health_repository';
import { Appointment } from '../src/models/appointment';
import type { AppointmentStatus } from '../src/models/appointment_status';
import { Doctor } from '../src/models/doctor';
import { Patient } from '../src/models/patient';
import { fakeSupabase } from './support/fake_supabase';

// Booking: which days a patient may pick, the slots the database offers,
// what the desk is warned about (overlaps), and the row that is written.

const santos = new Doctor('d1', 'c1', 'Maria Santos', 'General Dentistry', [1, 3, 5], ['09:00', '09:30', '10:00', '10:30']);
const anyDay = new Doctor('d2', 'c1', 'Jose Reyes', 'Orthodontics', [], []);
const chart = (id: string) => new Patient(`chart-${id}`, `person-${id}`, 'c1', `Patient ${id}`, '0917', '');

function visit(id: string, at: Date, opts: { minutes?: number; status?: AppointmentStatus; patient?: string; doctor?: Doctor } = {}) {
  return new Appointment(id, 'c1', chart(opts.patient ?? id), opts.doctor ?? santos, at, 'Cleaning', opts.status ?? 'confirmed', null, null, null, opts.minutes ?? 30);
}

/// A Monday at least a week out.
const monday = (() => {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
  const weekday = d.getDay() === 0 ? 7 : d.getDay();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (weekday - 1));
})();
const at = (day: Date, h: number, m = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

describe('picking a day', () => {
  test('the picker opens on the next day the doctor works, never today', () => {
    // Santos works Mon/Wed/Fri. From a Monday the next is Wednesday.
    expect(firstBookableDay(monday, santos)).toEqual(plusDays(monday, 2));
    // From a Friday, the following Monday.
    expect(firstBookableDay(plusDays(monday, 4), santos)).toEqual(plusDays(monday, 7));
  });

  test('a doctor with no weekdays set, or none chosen yet: tomorrow', () => {
    expect(firstBookableDay(monday, anyDay)).toEqual(plusDays(monday, 1));
    expect(firstBookableDay(monday, null)).toEqual(plusDays(monday, 1));
  });

  test('only the doctor’s weekdays can be picked', () => {
    expect(isBookableDay(monday, santos)).toBe(true);
    expect(isBookableDay(plusDays(monday, 1), santos)).toBe(false);
    expect(isBookableDay(plusDays(monday, 5), santos)).toBe(false);
    expect(isBookableDay(plusDays(monday, 1), null)).toBe(true);
  });

  test('patients book up to two months ahead', () => {
    expect(patientBookingWindowDays).toBe(60);
  });
});

describe('overlaps', () => {
  const rows = [visit('a', at(monday, 9), { minutes: 60 })]; // 9:00–10:00
  const check = (start: Date, minutes = 30, extra: Appointment[] = [], patientId?: string) =>
    checkBooking({ start, minutes, doctor: santos, appointments: [...rows, ...extra], timeOff: [], patientId, patientName: 'Juan' });

  test('a slot inside, or straddling, a visit is refused', () => {
    expect(check(at(monday, 9, 30)).blocking).toHaveLength(1);
    expect(check(at(monday, 8, 45), 30).blocking).toHaveLength(1);
    expect(check(at(monday, 9, 45), 30).blocking).toHaveLength(1);
  });

  test('back-to-back is fine: a visit ending at 10 leaves 10:00 free', () => {
    expect(check(at(monday, 10)).blocking).toEqual([]);
    expect(check(at(monday, 8, 30)).blocking).toEqual([]);
  });

  test('cancelled visits free their time; pending ones hold it', () => {
    const c = (status: AppointmentStatus) =>
      checkBooking({ start: at(monday, 10), minutes: 30, doctor: santos, appointments: [visit('b', at(monday, 10), { status })], timeOff: [] }).blocking.length;
    expect(c('cancelled')).toBe(0);
    expect(c('pending')).toBe(1);
  });

  test('another doctor’s visit only blocks when it is the same patient', () => {
    const other = visit('o', at(monday, 10), { doctor: anyDay, patient: 'p' });
    expect(check(at(monday, 10), 30, [other]).blocking).toEqual([]);
    const clash = check(at(monday, 10), 30, [other], 'chart-p');
    expect(clash.blocking).toHaveLength(1);
    expect(clash.blocking[0]).toContain('Juan already has a visit');
  });
});

describe('the booking itself', () => {
  test('slots are asked of the database for the doctor, day and service', async () => {
    const fake = fakeSupabase((q) => ({ data: 'fn' in q ? ['2030-01-07T01:00:00Z', '2030-01-07T01:30:00Z'] : [], error: null }));
    const repo = new HealthRepository(fake.client);
    const slots = await repo.fetchAvailableSlots({ doctorId: 'd1', day: new Date(2030, 0, 7), serviceId: 's1' });
    expect(fake.rpcs).toEqual([{ fn: 'available_slots', params: { p_doctor_id: 'd1', p_date: '2030-01-07', p_service_id: 's1' } }]);
    expect(slots.map((s) => s.toISOString())).toEqual(['2030-01-07T01:00:00.000Z', '2030-01-07T01:30:00.000Z']);
  });

  test('moving a visit passes it along so it does not block itself', async () => {
    const fake = fakeSupabase();
    await new HealthRepository(fake.client).fetchAvailableSlots({ doctorId: 'd1', day: new Date(2030, 0, 7), ignoreAppointmentId: 'appt-9' });
    expect(fake.rpcs[0].params).toMatchObject({ p_ignore: 'appt-9', p_service_id: null });
  });

  test('a patient’s booking is written pending, at exactly the slot offered', async () => {
    const fake = fakeSupabase(() => ({ data: null, error: null }));
    const slot = new Date('2030-01-07T01:30:00Z');
    await new HealthRepository(fake.client).book({ clinicId: 'c1', patientId: 'chart-1', doctorId: 'd1', serviceId: 's1', serviceName: 'Cleaning', scheduledAt: slot });
    expect(fake.inserts('appointments')).toEqual([
      {
        clinic_id: 'c1',
        patient_id: 'chart-1',
        doctor_id: 'd1',
        service_id: 's1',
        service_name: 'Cleaning',
        scheduled_at: '2030-01-07T01:30:00.000Z',
        status: 'pending',
      },
    ]);
  });

  test('a slot taken first comes back as an error the screen can show', async () => {
    const fake = fakeSupabase(() => ({ data: null, error: { message: 'That time was just taken.', code: 'P0001' } }));
    const repo = new HealthRepository(fake.client);
    await expect(
      repo.book({ clinicId: 'c1', patientId: 'chart-1', doctorId: 'd1', serviceName: 'Cleaning', scheduledAt: new Date('2030-01-07T01:30:00Z') }),
    ).rejects.toMatchObject({ name: 'DatabaseError', code: 'P0001', message: 'That time was just taken.' });
  });
});
