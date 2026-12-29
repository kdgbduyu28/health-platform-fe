/// A clinic, its people and its catalogue, all made up, in the shapes
/// PostgREST answers with.

export const slug = 'sample-clinic';
export const clinicName = 'Sample Clinic';
export const formCode = 'SAMPLECODE';
export const password = 'not-a-real-password';

export const ids = {
  clinic: '00000000-0000-4000-8000-000000000001',
  service: '00000000-0000-4000-8000-000000000002',
  doctor: '00000000-0000-4000-8000-000000000003',
  patientUser: '00000000-0000-4000-8000-000000000004',
  staffUser: '00000000-0000-4000-8000-000000000005',
  person: '00000000-0000-4000-8000-000000000006',
  chart: '00000000-0000-4000-8000-000000000007',
  factor: '00000000-0000-4000-8000-000000000008',
  guestVisit: '00000000-0000-4000-8000-000000000009',
  doctorUser: '00000000-0000-4000-8000-000000000010',
  adminUser: '00000000-0000-4000-8000-000000000011',
};

export const clinic = {
  id: ids.clinic,
  name: clinicName,
  slug,
  type: 'dental',
  clinic_type: { display_name: 'Dental clinic', icon_name: null, chart_kind: 'dental' },
  timezone: 'Asia/Manila',
  seed_color: null,
  contact_phone: '000 000 0000',
  address: '1 Sample Street',
  is_active: true,
  guest_booking: true,
};

export const service = {
  id: ids.service,
  clinic_id: ids.clinic,
  name: 'Sample check-up',
  duration_minutes: 30,
  price: 500,
  is_active: true,
};

/// Works every day, so the first day offered is always bookable.
export const doctor = {
  id: ids.doctor,
  clinic_id: ids.clinic,
  full_name: 'Testa Sample',
  specialty: 'Sample dentistry',
  available_weekdays: [1, 2, 3, 4, 5, 6, 7],
  available_time_slots: ['9:00 AM', '10:30 AM'],
  is_active: true,
};

export type Account = {
  id: string;
  email: string;
  fullName: string;
  /// Has an authenticator app, so signing in takes a code too.
  twoStep: boolean;
};

export const patient: Account = {
  id: ids.patientUser,
  email: 'patient@example.test',
  fullName: 'Pat Example',
  twoStep: false,
};

export const frontDesk: Account = {
  id: ids.staffUser,
  email: 'frontdesk@example.test',
  fullName: 'Desk Example',
  twoStep: false,
};

/// The account behind the sample [doctor].
export const doctorAccount: Account = {
  id: ids.doctorUser,
  email: 'doctor@example.test',
  fullName: 'Testa Sample',
  twoStep: false,
};

export const admin: Account = {
  id: ids.adminUser,
  email: 'admin@example.test',
  fullName: 'Addie Example',
  twoStep: false,
};

export const totpCode = '123456';
export const smsCode = '654321';
export const staffPin = '4321';
