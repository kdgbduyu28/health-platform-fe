import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { Button, Dialog, Divider, Switch, Text } from 'react-native-paper';

import { useCurrentUserId, usePlatform } from '../state/platform';
import { useAppTheme } from '../theme/clinic_theme';
import { describeError } from '../ui/async_view';
import { TextField } from '../ui/fields';
import { DialogTitle } from '../ui/heading';
import { Icon } from '../ui/icon';
import { AppCard, ListTile } from '../ui/kit';
import { type Close, useOverlay } from '../ui/overlay';

/// Patient Settings → whether reminders also come by text.
export function TextRemindersCard() {
  const { colors } = useAppTheme();
  const { repo } = usePlatform();
  const overlay = useOverlay();
  const qc = useQueryClient();
  const uid = useCurrentUserId();
  const optOut = useQuery({ queryKey: ['smsOptOut', uid], queryFn: () => repo.fetchMySmsOptOut(), enabled: uid != null });
  const on = optOut.data === false;
  const toggle = async (next: boolean) => {
    try {
      await repo.setMySmsOptOut(!next);
      await qc.invalidateQueries({ queryKey: ['smsOptOut'] });
    } catch (e) {
      overlay.snack(`Could not save: ${describeError(e)}`);
    }
  };
  return (
    <AppCard>
      <ListTile
        leading={<Icon name="sms" color={colors.onSurfaceVariant} />}
        title="Text reminders"
        subtitle="A text the day before a visit, when your clinic sends them. Codes you ask for still come."
        holdsControl
        onPress={optOut.data == null ? undefined : () => void toggle(!on)}
        trailing={<Switch accessibilityLabel="Text reminders" value={on} disabled={optOut.data == null} onValueChange={(v) => void toggle(v)} />}
      />
    </AppCard>
  );
}

/// Patient Settings → Your data: a copy of everything, and asking for the
/// account to be deleted (Data Privacy Act, RA 10173).
export function YourDataCard() {
  const { colors } = useAppTheme();
  const { repo } = usePlatform();
  const overlay = useOverlay();
  const qc = useQueryClient();
  const uid = useCurrentUserId();
  const [busy, setBusy] = useState(false);
  const requests = useQuery({ queryKey: ['privacyRequests', uid], queryFn: () => repo.fetchPrivacyRequests(), enabled: uid != null });
  const deletion = (requests.data ?? []).find((r) => r.kind === 'delete');

  const download = async () => {
    setBusy(true);
    try {
      const data = await repo.exportMyData();
      const name = `my-health-records-${new Date().toISOString().slice(0, 10)}.json`;
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        overlay.snack('Your data is downloading');
      } else {
        overlay.snack('Open the app in a web browser to download your data.');
      }
      void qc.invalidateQueries({ queryKey: ['privacyRequests'] });
    } catch (e) {
      overlay.snack(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const askToDelete = async () => {
    const sent = await overlay.showDialog<boolean>((close) => <DeleteRequestDialog close={close} />);
    if (sent) {
      void qc.invalidateQueries({ queryKey: ['privacyRequests'] });
      overlay.snack('Request sent to your clinic');
    }
  };

  const deletionStatus =
    deletion == null
      ? null
      : deletion.status === 'open'
        ? `Asked on ${deletion.createdAt.toLocaleDateString()}. Your clinic will answer within 30 days.`
        : `${deletion.status === 'done' ? 'Done' : 'Declined'}${deletion.resolutionNote ? `: ${deletion.resolutionNote}` : '.'}`;

  return (
    <AppCard>
      <ListTile
        leading={<Icon name="download" color={colors.onSurfaceVariant} />}
        title="Download my data"
        subtitle="Everything this app holds about you, as a file"
        onPress={busy ? undefined : () => void download()}
      />
      <Divider />
      <ListTile
        leading={<Icon name="person-remove" color={colors.error} />}
        title="Ask to delete my account"
        subtitle={deletionStatus ?? 'Your clinic decides what it must keep by law, and tells you'}
        onPress={deletion?.status === 'open' ? undefined : () => void askToDelete()}
      />
    </AppCard>
  );
}

function DeleteRequestDialog({ close }: { close: Close<boolean> }) {
  const { colors } = useAppTheme();
  const { repo } = usePlatform();
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await repo.requestAccountDeletion(details.trim() === '' ? null : details.trim());
      close(true);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DialogTitle>Delete your account?</DialogTitle>
      <Dialog.Content>
        <Text style={{ lineHeight: 20 }}>
          This sends a request to every clinic that has your records. They will close your account and delete what they can.
          Some records, like your treatment history, may have to be kept by law; the clinic will tell you what and why.
        </Text>
        <View style={{ height: 12 }} />
        <TextField label="Anything to add (optional)" value={details} onChangeText={setDetails} multiline minLines={2} error={error} />
        <Text variant="bodySmall" style={{ marginTop: 8, color: colors.outline }}>
          Download your data first if you want a copy.
        </Text>
      </Dialog.Content>
      <Dialog.Actions>
        <Button disabled={busy} onPress={() => close(false)}>
          Cancel
        </Button>
        <Button mode="contained" buttonColor={colors.error} disabled={busy} onPress={() => void send()}>
          Send request
        </Button>
      </Dialog.Actions>
    </>
  );
}
