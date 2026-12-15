import { describe, expect, test } from 'vitest';

import { clinicSlugOf } from '../src/app/paths';
import { HealthRepository } from '../src/data/health_repository';
import { Clinic, clinicAtSlug } from '../src/models/clinic';
import { ClinicMembership, eligibleClinicIds } from '../src/models/membership';
import { Patient } from '../src/models/patient';
import { fakeSupabase } from './support/fake_supabase';

// Switching clinics is a change of URL: the slug picks a clinic out of the
// ones this user may use the app at, and its id goes into every query and
// write. These follow the id from the URL into what is sent to Supabase.

const clinic = (id: string, slug: string) => Clinic.fromJson({ id, name: slug, slug, type: 'dental', clinic_type: { display_name: 'Dental' } });
const main = clinic('c-main', 'dtouchdental');
const branch = clinic('c-branch', 'dtouch-makati');
const elsewhere = clinic('c-other', 'brightsmile');
const all = [main, branch, elsewhere];

const staff = (clinicId: string, role: 'doctor' | 'assistant' | 'admin') =>
  ClinicMembership.fromJson({ profile_id: 'u1', clinic_id: clinicId, role, branch_locked: false });
const chartAt = (clinicId: string) => new Patient(`chart-${clinicId}`, 'person-1', clinicId, 'Juan', '0917', '');

/// What useCurrentClinicId returns at [path] for a user who may use the app
/// at [allowed].
const currentClinicId = (path: string, allowed: string[]) =>
  clinicAtSlug(
    all.filter((c) => allowed.includes(c.id)),
    clinicSlugOf(path),
  )?.id ?? null;

describe('the current clinic', () => {
  test('is the one in the URL', () => {
    const mine = [main.id, branch.id];
    expect(currentClinicId('/dtouchdental/schedule', mine)).toBe('c-main');
    expect(currentClinicId('/dtouch-makati/schedule', mine)).toBe('c-branch');
  });

  test('is none at a clinic this app may not be used at, or outside any clinic', () => {
    expect(currentClinicId('/brightsmile/schedule', [main.id])).toBeNull();
    expect(currentClinicId('/', [main.id])).toBeNull();
    expect(currentClinicId('/privacy', [main.id])).toBeNull();
  });

  test('slugs are matched case-insensitively through the path', () => {
    expect(currentClinicId('/DTouchDental/home', [main.id])).toBe('c-main');
  });

  test('the running app narrows which clinics count', () => {
    const memberships = [staff('c-main', 'doctor'), staff('c-branch', 'assistant')];
    const charts = [chartAt('c-other')];
    expect(eligibleClinicIds('doctor', charts, memberships)).toEqual(['c-main']);
    expect(eligibleClinicIds('assistant', charts, memberships)).toEqual(['c-branch']);
    expect(eligibleClinicIds('patient', charts, memberships)).toEqual(['c-other']);
  });
});

describe('the clinic id reaches every query', () => {
  const day = (d: number) => new Date(2030, 0, d);

  async function openClinic(repo: HealthRepository, clinicId: string) {
    await repo.fetchDoctors(clinicId);
    await repo.fetchServices(clinicId);
    await repo.fetchAppointmentsBetween(clinicId, day(7), day(14));
    await repo.fetchTimeOff(clinicId);
    await repo.fetchInvoices(clinicId);
    await repo.fetchStaff(clinicId);
  }

  test('reads filter on the clinic open', async () => {
    const fake = fakeSupabase();
    await openClinic(new HealthRepository(fake.client), 'c-main');
    for (const table of ['doctors', 'services', 'appointments', 'doctor_time_off', 'invoices', 'clinic_memberships']) {
      expect(fake.eqs(table, 'clinic_id'), table).toEqual(['c-main']);
    }
  });

  test('after switching, only the new clinic is asked for', async () => {
    const fake = fakeSupabase();
    const repo = new HealthRepository(fake.client);
    const from = currentClinicId('/dtouchdental/schedule', [main.id, branch.id])!;
    const to = currentClinicId('/dtouch-makati/schedule', [main.id, branch.id])!;
    await openClinic(repo, from);
    const before = fake.queries.length;
    await openClinic(repo, to);
    const after = fake.queries.slice(before);
    const ids = after.flatMap((q) => q.calls.filter((c) => c.method === 'eq' && c.args[0] === 'clinic_id').map((c) => c.args[1]));
    expect(ids.length).toBe(after.length);
    expect(new Set(ids)).toEqual(new Set(['c-branch']));
  });

  test('RPCs scoped to a clinic carry its id', async () => {
    const fake = fakeSupabase((q) => ({ data: 'fn' in q ? { patients: [], total: 0 } : [], error: null }));
    const repo = new HealthRepository(fake.client);
    await repo.searchPatients('c-branch', { query: 'juan', limit: 8 }).catch(() => undefined);
    expect(fake.rpcs.map((r) => (r.params as Record<string, unknown>).p_clinic_id)).toEqual(['c-branch']);
  });

  test('writes are stamped with the clinic open', async () => {
    const fake = fakeSupabase(() => ({ data: { id: 'new' }, error: null }));
    const repo = new HealthRepository(fake.client);
    await repo.book({ clinicId: 'c-branch', patientId: 'chart-1', doctorId: 'd1', serviceName: 'Cleaning', scheduledAt: new Date('2030-01-07T01:00:00Z') });
    await repo.createInvoice({ clinicId: 'c-branch', patientId: 'chart-1' });
    expect((fake.inserts('appointments')[0] as Record<string, unknown>).clinic_id).toBe('c-branch');
    expect((fake.inserts('invoices')[0] as Record<string, unknown>).clinic_id).toBe('c-branch');
  });
});
