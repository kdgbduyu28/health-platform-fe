import { DayCloseScreen, useClinicNav } from '@health/shared';

export default function DayClose() {
  const nav = useClinicNav();
  return (
    <DayCloseScreen
      onOpenVisit={(id) => nav.push(`/appointments/${id}`)}
      onOpenInvoice={(id) => nav.push(`/billing/${id}`)}
      onOpenPatient={(id) => nav.push(`/patients/${id}`)}
    />
  );
}
