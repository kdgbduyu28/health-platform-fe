import { format } from 'date-fns';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import type { PatientIntake } from '../models/patient_intake';
import { useIntake } from '../queries/misc';
import { useAppTheme, withAlpha } from '../theme/clinic_theme';
import { Icon } from '../ui/icon';
import { AppCard, ListTile } from '../ui/kit';

/// What the information form says to watch out for, as (label, answer).
export function alertLines(i: PatientIntake): [string, string][] {
  // The labels already end with the "other" answer, so it appears once.
  const allergies = allergyText(i);
  const conditions = i.conditionLabels.map((l) => l.trim()).filter((l) => l !== '').join(', ');
  return [
    ...(allergies !== '' ? [['Allergies', allergies] as [string, string]] : []),
    ...(conditions !== '' ? [['Conditions', conditions] as [string, string]] : []),
    ...(i.takesMedications ? [['Medicines', i.medications?.trim() ? i.medications.trim() : 'Yes, not listed'] as [string, string]] : []),
    ...(i.underTreatment ? [['Under treatment', i.treatmentDetails?.trim() ? i.treatmentDetails.trim() : 'Yes'] as [string, string]] : []),
    ...(i.pregnant === true ? [['Pregnant', 'Yes'] as [string, string]] : []),
    ...(i.nursing === true ? [['Nursing', 'Yes'] as [string, string]] : []),
  ];
}

function allergyText(i: PatientIntake): string {
  return i.allergyLabels.map((l) => l.trim()).filter((l) => l !== '').join(', ');
}

/// Allergies, conditions, medicines and the like from the information form,
/// on top of a chart and of a visit because they change what anyone may do.
/// [onFillIn] leads to the form when there is none.
export function MedicalAlerts({ patientId, onFillIn }: { patientId: string; onFillIn?: () => void }) {
  const { colors } = useAppTheme();
  const intakeAsync = useIntake(patientId);
  const intake = intakeAsync.value;
  if (intakeAsync.isLoading && intake == null) return null;
  if (intakeAsync.hasError && intake == null) {
    // Never silence: a page with no box would read as "nothing to watch for".
    return (
      <AppCard style={{ marginBottom: 12 }}>
        <ListTile
          leading={<Icon name="error-outline" color={colors.error} />}
          title="Medical alerts could not be loaded"
          subtitle="Ask the patient about allergies before treating them."
        />
      </AppCard>
    );
  }
  if (intake == null) {
    return (
      <AppCard style={{ marginBottom: 12 }}>
        <ListTile
          leading={<Icon name="assignment-late" color={colors.outline} />}
          title="No information form on file"
          subtitle="Allergies and conditions are unknown."
          trailing={onFillIn == null ? undefined : <Button onPress={onFillIn}>Fill in</Button>}
        />
      </AppCard>
    );
  }
  const lines = alertLines(intake);
  const alert = lines.length > 0;
  const color = alert ? colors.error : colors.primary;
  return (
    <View
      style={{
        marginBottom: 12,
        padding: 16,
        borderRadius: 16,
        backgroundColor: alert ? withAlpha(colors.errorContainer, 90 / 255) : colors.surfaceContainerLow,
        borderWidth: 1,
        borderColor: withAlpha(color, (alert ? 90 : 40) / 255),
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name={alert ? 'medical-information' : 'verified-user'} size={18} color={color} />
        <Text style={{ flex: 1, fontWeight: '700', color }}>{alert ? 'Medical alerts' : 'No medical alerts'}</Text>
        <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Form {format(intake.updatedAt, 'MMM d, y')}</Text>
      </View>
      {lines.map(([label, text]) => (
        <Text key={label} style={{ marginTop: 8 }}>
          <Text style={{ fontWeight: '700' }}>{label}: </Text>
          {text}
        </Text>
      ))}
      {!alert && <Text style={{ marginTop: 6, color: colors.onSurfaceVariant }}>No allergies, conditions or medicines declared.</Text>}
    </View>
  );
}

/// One line beside anything that prescribes: what they are allergic to, that
/// nobody has asked, or nothing when they declared none.
export function AllergyLine({ patientId }: { patientId: string }) {
  const { colors } = useAppTheme();
  const intakeAsync = useIntake(patientId);
  const intake = intakeAsync.value;
  if (intake == null && intakeAsync.isLoading) return null;
  const allergies = intake == null ? '' : allergyText(intake);
  if (intake != null && allergies === '') return null;
  const known = intake != null;
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 10,
        backgroundColor: known ? colors.errorContainer : colors.surfaceContainerHigh,
      }}
    >
      <Icon name={known ? 'warning-amber' : 'help-outline'} size={18} color={known ? colors.onErrorContainer : colors.onSurfaceVariant} />
      <Text style={{ flex: 1, color: known ? colors.onErrorContainer : colors.onSurfaceVariant, fontWeight: known ? '700' : '400' }}>
        {known ? `Allergic to: ${allergies}` : 'Allergies unknown: no information form on file.'}
      </Text>
    </View>
  );
}
