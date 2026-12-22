import { PatientFormsScreen, useClinicNav } from '@health/shared';

export default function PatientForms() {
  const nav = useClinicNav();
  return <PatientFormsScreen onOpenPatient={(id) => nav.push(`/patients/${id}`)} />;
}
