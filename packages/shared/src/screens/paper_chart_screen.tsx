import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { PatientColumn, readPatientRow } from '../import_export/patient_columns';
import { VisitColumn, readVisitRow } from '../import_export/visit_columns';
import type { ImportMatch } from '../models/data_import';
import { invalidatePatientLists, useDoctors } from '../queries/catalog';
import { useCurrentClinic } from '../queries/clinic';
import { usePlatform } from '../state/platform';
import { useAppTheme } from '../theme/clinic_theme';
import { describeError } from '../ui/async_view';
import { ChoiceChip } from '../ui/choice';
import { TextField } from '../ui/fields';
import { headingLevel } from '../ui/heading';
import { AppCard, Gap, Notice, Wrap } from '../ui/kit';
import type { Close } from '../ui/overlay';
import { Page } from '../ui/page';

/// The columns the form fills, in the order its cells are passed.
const chartColumns = [
  PatientColumn.chartNumber,
  PatientColumn.fullName,
  PatientColumn.phone,
  PatientColumn.dateOfBirth,
  PatientColumn.sex,
  PatientColumn.address,
  PatientColumn.allergies,
  PatientColumn.conditions,
  PatientColumn.medications,
  PatientColumn.chartNote,
  PatientColumn.openingBalance,
] as const;

const visitColumns = [VisitColumn.patientId, VisitColumn.date, VisitColumn.doctor, VisitColumn.service, VisitColumn.status, VisitColumn.visitNote] as const;

type Fields = {
  chartNumber: string;
  name: string;
  phone: string;
  birthday: string;
  sex: string;
  address: string;
  allergies: string;
  conditions: string;
  medications: string;
  notes: string;
  balance: string;
  lastVisit: string;
  lastVisitDoctor: string;
  lastVisitWork: string;
};

const empty: Fields = {
  chartNumber: '',
  name: '',
  phone: '',
  birthday: '',
  sex: '',
  address: '',
  allergies: '',
  conditions: '',
  medications: '',
  notes: '',
  balance: '',
  lastVisit: '',
  lastVisitDoctor: '',
  lastVisitWork: '',
};

/// Copying one paper chart into the app, at the front desk: the folder's
/// number, who it is, what matters medically, what they still owe, and
/// their last visit. Goes in as a one-row import, so the same checks apply
/// (a chart number already used, someone who looks the same) and the
/// clinic's Import page can undo it.
///
/// Closes with the chart id; [again] keeps the page open for the next
/// folder in the pile.
export function PaperChartScreen({ close }: { close: Close<string> }) {
  const { colors } = useAppTheme();
  const { repo } = usePlatform();
  const qc = useQueryClient();
  const clinic = useCurrentClinic().value ?? null;
  const doctors = useDoctors().value ?? [];
  const [f, setF] = useState<Fields>(empty);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [match, setMatch] = useState<ImportMatch | null>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const set = (k: keyof Fields) => (v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setMatch(null);
  };

  const patientRow = (action?: { action: 'create' | 'update'; matchId?: string }) => {
    const row = readPatientRow(
      [f.chartNumber, f.name, f.phone, f.birthday, f.sex, f.address, f.allergies, f.conditions, f.medications, f.notes, f.balance].map((s) =>
        s.trim(),
      ),
      chartColumns,
      1,
    );
    if (action != null) {
      row.json.action = action.action;
      if (action.matchId != null) row.json.match_id = action.matchId;
    }
    return row;
  };

  const save = async (action?: { action: 'create' | 'update'; matchId?: string }, again = false) => {
    if (clinic == null || busy) return;
    const row = patientRow(action);
    const problems = [...row.errors];
    const doctorsByName = new Map(doctors.map((d) => [d.name, d.id] as const));
    const wantsVisit = f.lastVisit.trim() !== '';
    if (wantsVisit && f.lastVisitDoctor === '') problems.push('Pick the doctor of the last visit.');
    if (problems.length > 0) {
      setErrors(problems);
      return;
    }
    setBusy(true);
    setErrors([]);
    try {
      // A dry run first: a chart number in use or a look-alike stops here,
      // with nothing written.
      if (action == null) {
        const [check] = await repo.importRows({ kind: 'patients', clinicId: clinic.id, rows: [row.json] });
        if (check?.outcome === 'duplicate' && check.match != null) {
          setMatch(check.match);
          return;
        }
        if (check?.outcome === 'error') {
          setErrors([check.message ?? 'This chart could not be saved.']);
          return;
        }
      }
      const batch = await repo.startImport({ clinicId: clinic.id, fileName: `Paper chart: ${row.name}`, kind: 'patients' });
      const [result] = await repo.importRows({ kind: 'patients', clinicId: clinic.id, rows: [row.json], batchId: batch });
      if (result == null || result.patientId == null || result.outcome === 'error' || result.outcome === 'duplicate') {
        setErrors([result?.message ?? 'This chart could not be saved.']);
        return;
      }
      const patientId = result.patientId;
      if (wantsVisit) {
        const visit = readVisitRow(
          [patientId, f.lastVisit.trim(), f.lastVisitDoctor, f.lastVisitWork.trim(), 'Completed', ''],
          visitColumns,
          1,
          doctorsByName,
        );
        if (visit.errors.length > 0) {
          setErrors([`The chart is saved, but not the last visit: ${visit.errors.join(' ')}`]);
          invalidatePatientLists(qc);
          return;
        }
        const visitBatch = await repo.startImport({ clinicId: clinic.id, fileName: `Paper chart: ${row.name}`, kind: 'visits' });
        const [v] = await repo.importRows({ kind: 'visits', clinicId: clinic.id, rows: [visit.json], batchId: visitBatch });
        if (v?.outcome === 'error') {
          setErrors([`The chart is saved, but not the last visit: ${v.message ?? ''}`]);
          invalidatePatientLists(qc);
          return;
        }
      }
      invalidatePatientLists(qc);
      if (again) {
        setSaved((s) => [row.name, ...s]);
        setF(empty);
        setMatch(null);
      } else {
        close(patientId);
      }
    } catch (e) {
      setErrors([describeError(e)]);
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, k: keyof Fields, extra: Partial<Parameters<typeof TextField>[0]> = {}) => (
    <TextField label={label} value={f[k]} onChangeText={set(k)} {...extra} />
  );

  return (
    <Page title="Copy a paper chart" onBack={() => close()} maxWidth={640} padding={16}>
      {saved.length > 0 && (
        <Notice icon="check-circle">{`Saved: ${saved.slice(0, 3).join(', ')}${saved.length > 3 ? ` and ${saved.length - 3} more` : ''}`}</Notice>
      )}
      <Text style={{ color: colors.onSurfaceVariant, lineHeight: 20 }}>
        Type what is on the folder. Only the name is needed; the patient can fill in the rest of their health history on the
        tablet at their next visit.
      </Text>
      <Gap size={12} />
      <AppCard padding={16}>
        {field('Chart / folder no.', 'chartNumber', { icon: 'folder-open' })}
        <Gap size={12} />
        {field('Full name', 'name', { icon: 'person-outline', autoFocus: true })}
        <Gap size={12} />
        {field('Mobile number', 'phone', { icon: 'phone-iphone', keyboardType: 'phone-pad' })}
        <Gap size={12} />
        {field('Birthday', 'birthday', { icon: 'cake', placeholder: 'MM/DD/YYYY' })}
        <Gap size={12} />
        <Wrap align="flex-start">
          {(['Female', 'Male'] as const).map((s) => (
            <ChoiceChip key={s} mode="outlined" selected={f.sex === s} onPress={() => set('sex')(f.sex === s ? '' : s)}>
              {s}
            </ChoiceChip>
          ))}
        </Wrap>
        <Gap size={12} />
        {field('Address', 'address', { icon: 'place' })}
      </AppCard>
      <Gap size={12} />
      <AppCard padding={16}>
        {field('Allergies', 'allergies', { icon: 'warning-amber', placeholder: 'Penicillin; latex' })}
        <Gap size={12} />
        {field('Medical conditions', 'conditions', { icon: 'favorite-border', placeholder: 'Hypertension; diabetes' })}
        <Gap size={12} />
        {field('Medicines', 'medications', { icon: 'medication' })}
        <Gap size={12} />
        {field('Clinic notes', 'notes', { icon: 'sticky-note-2', multiline: true, minLines: 2 })}
        <Gap size={12} />
        {field('Balance still owed (₱)', 'balance', { icon: 'payments', keyboardType: 'decimal-pad' })}
      </AppCard>
      <Gap size={12} />
      <AppCard padding={16}>
        <Text {...headingLevel(2)} variant="titleSmall" style={{ fontWeight: '700' }}>
          Last visit (optional)
        </Text>
        <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant, marginBottom: 8 }}>
          So recall reminders know when they are due.
        </Text>
        {field('Date', 'lastVisit', { icon: 'event', placeholder: 'MM/DD/YYYY' })}
        <Gap size={8} />
        <Wrap align="flex-start">
          {doctors.map((d) => (
            <ChoiceChip
              key={d.id}
              mode="outlined"
              selected={f.lastVisitDoctor === d.name}
              onPress={() => set('lastVisitDoctor')(f.lastVisitDoctor === d.name ? '' : d.name)}
            >
              {`Dr. ${d.name}`}
            </ChoiceChip>
          ))}
        </Wrap>
        <Gap size={8} />
        {field('What was done', 'lastVisitWork', { icon: 'medical-services', placeholder: 'Cleaning' })}
      </AppCard>

      {errors.length > 0 && (
        <View role="alert" style={{ marginTop: 12 }}>
          {errors.map((e) => (
            <Text key={e} style={{ color: colors.error }}>
              {e}
            </Text>
          ))}
        </View>
      )}

      {match != null ? (
        <AppCard padding={16} style={{ marginTop: 12, borderColor: colors.tertiary, borderWidth: 1 }}>
          <Text style={{ fontWeight: '700' }}>This looks like a patient already here</Text>
          <Text style={{ marginTop: 4 }}>
            {[match.name, match.chartNumber && `chart ${match.chartNumber}`, match.phone, match.dateOfBirth?.toLocaleDateString()]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <Button mode="contained" disabled={busy} onPress={() => void save({ action: 'update', matchId: match.id })}>
              Same person: add to their chart
            </Button>
            <Button mode="outlined" disabled={busy} onPress={() => void save({ action: 'create' })}>
              Different person
            </Button>
          </View>
        </AppCard>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          <Button mode="contained" disabled={busy || f.name.trim() === ''} onPress={() => void save()}>
            Save
          </Button>
          <Button mode="outlined" disabled={busy || f.name.trim() === ''} onPress={() => void save(undefined, true)}>
            Save and copy another
          </Button>
        </View>
      )}
      <Text variant="bodySmall" style={{ marginTop: 16, color: colors.outline, lineHeight: 18 }}>
        Each chart is recorded under Import / export, where it can be undone if it was a mistake.
      </Text>
    </Page>
  );
}
