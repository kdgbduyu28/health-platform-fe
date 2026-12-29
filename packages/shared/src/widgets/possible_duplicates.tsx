import { View } from 'react-native';
import { Button, Dialog, Text } from 'react-native-paper';

import { type PossibleDuplicate, duplicateReasonText } from '../models/desk';
import type { Patient } from '../models/patient';
import { useAppTheme } from '../theme/clinic_theme';
import { DialogTitle } from '../ui/heading';
import { Icon } from '../ui/icon';
import { ListTile } from '../ui/kit';
import type { Close } from '../ui/overlay';
import { formatDay } from '../util/dates';

/// "Same name · 0917 555 0142 · born 1990-05-04", to tell two people with
/// one name apart.
function details(d: PossibleDuplicate): string {
  const p = d.patient;
  return [
    duplicateReasonText(d),
    ...(p.chartNumber != null ? [`Chart no. ${p.chartNumber}`] : []),
    ...(p.phone !== '' ? [p.phone] : []),
    ...(p.dateOfBirth != null ? [`born ${formatDay(p.dateOfBirth)}`] : []),
  ].join(' · ');
}

/// Charts that may already be the person at hand, each with one button.
export function PossibleDuplicateTiles({
  matches,
  action,
  onPick,
}: {
  matches: PossibleDuplicate[];
  action: string;
  onPick: (patient: Patient) => void;
}) {
  const { colors } = useAppTheme();
  return (
    <>
      {matches.map((m) => (
        <ListTile
          key={m.patient.id}
          paddingHorizontal={0}
          leading={<Icon name="info-outline" color={colors.tertiary} />}
          title={m.patient.name}
          subtitle={details(m)}
          trailing={
            <Button mode="contained-tonal" compact onPress={() => onPick(m.patient)}>
              {action}
            </Button>
          }
        />
      ))}
    </>
  );
}

/// Asked before saving a new patient who looks like one on file. Closes with
/// the chart to open instead, 'new' to go ahead, or nothing to go back.
export function DuplicateDialog({ matches, close }: { matches: PossibleDuplicate[]; close: Close<Patient | 'new'> }) {
  return (
    <>
      <DialogTitle>Already a patient?</DialogTitle>
      <Dialog.Content>
        <Text>
          {matches.length === 1 ? 'This chart looks' : 'These charts look'} like the same person. Two charts split a patient&apos;s history, so check before adding
          another.
        </Text>
        <View style={{ marginTop: 8 }}>
          <PossibleDuplicateTiles matches={matches} action="Open" onPick={close} />
        </View>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={() => close()}>Go back</Button>
        <Button onPress={() => close('new')}>Add as new</Button>
      </Dialog.Actions>
    </>
  );
}
