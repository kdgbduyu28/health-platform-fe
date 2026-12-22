import { type QueryClient, useQuery } from '@tanstack/react-query';

import type { DayClose, IntakeFormLink, PossibleDuplicate, RecallEntry, WaitingForm } from '../models/desk';
import { useCurrentUserId, useRepository } from '../state/platform';
import { formatDay } from '../util/dates';
import { type AsyncValue, fromQuery } from './async_value';
import { useDebounced } from './catalog';
import { useCurrentClinicId } from './clinic';

/// One day's money and loose ends. Asked afresh every time it is opened: it
/// is read to be acted on.
export function useDayClose(day: Date): AsyncValue<DayClose | null> {
  const repo = useRepository();
  const clinicId = useCurrentClinicId();
  return fromQuery(
    useQuery({
      queryKey: ['dayClose', clinicId, formatDay(day)],
      queryFn: () => (clinicId == null ? null : repo.fetchDayClose(clinicId, day)),
      staleTime: 0,
      refetchOnMount: 'always',
    }),
  );
}

export function useRecallList(): AsyncValue<RecallEntry[]> {
  const repo = useRepository();
  const clinicId = useCurrentClinicId();
  return fromQuery(
    useQuery({
      queryKey: ['recallList', clinicId],
      queryFn: () => (clinicId == null ? [] : repo.fetchRecallList(clinicId)),
      refetchOnMount: 'always',
    }),
  );
}

/// Charts that may already be the person being typed in, a moment after
/// typing stops. Empty until there is a full number or a name to go on.
export function usePossibleDuplicates(who: { fullName: string; phone: string; dateOfBirth?: string | null }, enabled = true): PossibleDuplicate[] {
  const repo = useRepository();
  const clinicId = useCurrentClinicId();
  const name = useDebounced(who.fullName.trim(), 300);
  const phone = useDebounced(who.phone.trim(), 300);
  const dob = who.dateOfBirth ?? null;
  const enough = phone.replace(/\D/g, '').length >= 7 || name.includes(' ');
  const on = enabled && enough && clinicId != null;
  const found = useQuery({
    queryKey: ['possibleDuplicates', clinicId, name, phone, dob],
    queryFn: () => repo.findPossibleDuplicates(clinicId!, { fullName: name, phone, dateOfBirth: dob }),
    enabled: on,
  }).data;
  return on ? (found ?? []) : [];
}

/// The clinic's form address, for its QR code. Null: never turned on.
export function useIntakeFormLink(): AsyncValue<IntakeFormLink | null> {
  const repo = useRepository();
  const clinicId = useCurrentClinicId();
  return fromQuery(
    useQuery({ queryKey: ['intakeFormLink', clinicId], queryFn: () => (clinicId == null ? null : repo.fetchIntakeFormLink(clinicId)) }),
  );
}

/// Forms sent from the public page, waiting for the desk.
export function useWaitingForms(enabled = true): AsyncValue<WaitingForm[]> {
  const repo = useRepository();
  const clinicId = useCurrentClinicId();
  return fromQuery(
    useQuery({
      queryKey: ['waitingForms', clinicId],
      queryFn: () => (clinicId == null ? [] : repo.fetchWaitingForms(clinicId)),
      enabled,
      refetchOnMount: 'always',
      refetchInterval: 60_000,
    }),
  );
}

/// The signed-in account's forms no clinic has looked at yet.
export function useMyWaitingForms(): { clinicName: string; submittedAt: Date }[] {
  const repo = useRepository();
  const uid = useCurrentUserId();
  return useQuery({ queryKey: ['myWaitingForms', uid], queryFn: () => repo.fetchMyWaitingForms(), enabled: uid != null }).data ?? [];
}

/// After anything that moves someone on or off the recall list.
export function invalidateRecall(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ['recallList'] });
  void qc.invalidateQueries({ queryKey: ['patientTable'] });
}
