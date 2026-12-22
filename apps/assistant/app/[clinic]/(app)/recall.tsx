import { RecallListScreen, useClinicNav } from '@health/shared';

export default function Recall() {
  const nav = useClinicNav();
  return <RecallListScreen onOpenPatient={(p) => nav.push(`/patients/${p.id}`)} />;
}
