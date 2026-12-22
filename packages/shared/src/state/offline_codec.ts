import { Appointment } from '../models/appointment';
import { Clinic } from '../models/clinic';
import { ClinicPage } from '../models/clinic_page';
import { DentalEntry } from '../models/dental_chart';
import { Doctor } from '../models/doctor';
import { TreatmentEstimate } from '../models/estimate';
import { Invoice, InvoiceItem, Payment } from '../models/invoice';
import { ClinicMembership } from '../models/membership';
import { Patient, PatientListing, PatientPage } from '../models/patient';
import { IntakeGuardian, PatientIntake } from '../models/patient_intake';
import { Prescription } from '../models/prescription';
import { Profile } from '../models/profile';
import { Service } from '../models/service';
import { TimeOff } from '../models/time_off';

/// Writes loaded data to text and reads it back as what it was.
///
/// Plain JSON is not enough: a Set of allergies comes back as an empty
/// object, a date as text, and a Patient without its methods. A screen given
/// those either stops working or, worse, shows a patient with no allergies.
///
/// The models that may be written, by the name they are stored under. The
/// names are spelled out because a release build renames the classes.
const models = {
  Appointment,
  Clinic,
  ClinicMembership,
  ClinicPage,
  DentalEntry,
  Doctor,
  IntakeGuardian,
  Invoice,
  InvoiceItem,
  Patient,
  PatientIntake,
  PatientListing,
  PatientPage,
  Payment,
  Prescription,
  Profile,
  Service,
  TimeOff,
  TreatmentEstimate,
};

const nameOf = new Map<unknown, string>(Object.entries(models).map(([name, model]) => [model.prototype, name]));
const prototypeOf = new Map<string, object>(Object.entries(models).map(([name, model]) => [name, model.prototype]));

/// Marks a value that plain JSON could not carry.
const TAG = '$kind';

/// Throws on a kind of object it does not know, rather than write a copy that
/// would come back broken.
export function encodeOffline(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'function') throw new TypeError('A function cannot be kept offline');
    return value;
  }
  if (Array.isArray(value)) return value.map(encodeOffline);
  if (value instanceof Date) return { [TAG]: 'Date', value: value.getTime() };
  if (value instanceof Set) return { [TAG]: 'Set', value: [...value].map(encodeOffline) };
  if (value instanceof Map) return { [TAG]: 'Map', value: [...value].map(([k, v]) => [encodeOffline(k), encodeOffline(v)]) };
  const proto: unknown = Object.getPrototypeOf(value);
  const fields = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encodeOffline(v)]));
  if (proto === Object.prototype || proto === null) return fields;
  const name = nameOf.get(proto);
  if (name == null) throw new TypeError(`${(value as object).constructor?.name} is not in the offline list`);
  return { [TAG]: name, value: fields };
}

export function decodeOffline(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(decodeOffline);
  const source = value as Record<string, unknown>;
  const kind = source[TAG];
  if (typeof kind !== 'string') return decodeFields(source);
  switch (kind) {
    case 'Date':
      return new Date(source.value as number);
    case 'Set':
      return new Set((source.value as unknown[]).map(decodeOffline));
    case 'Map':
      return new Map((source.value as [unknown, unknown][]).map(([k, v]) => [decodeOffline(k), decodeOffline(v)]));
  }
  const proto = prototypeOf.get(kind);
  if (proto == null) throw new TypeError(`${kind} is not in the offline list`);
  return Object.assign(Object.create(proto) as object, decodeFields(source.value as Record<string, unknown>));
}

function decodeFields(source: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(source).map(([k, v]) => [k, decodeOffline(v)]));
}
