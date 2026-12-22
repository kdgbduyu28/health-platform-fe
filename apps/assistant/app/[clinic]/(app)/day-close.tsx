import { DayCloseScreen, useClinicNav } from '@health/shared';

export default function DayClose() {
  const nav = useClinicNav();
  return (
    <DayCloseScreen
      // This app has no page for one visit: the desk works from check-in.
      onOpenVisit={() => nav.go('/check-in')}
      onOpenInvoice={(id) => nav.push(`/billing/${id}`)}
      onOpenPatient={(id) => nav.push(`/patients/${id}`)}
    />
  );
}
