import {
  AppCard,
  type Clinic,
  Icon,
  ListTile,
  type PrivacyRequest,
  TextField,
  describeError,
  useAppTheme,
  useOverlay,
  useRepository,
  DialogTitle,
  headingLevel,
} from '@health/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Dialog, Divider, Text } from 'react-native-paper';

import { SwitchRow } from './roster_widgets';
import { SectionTitle } from './settings_bits';

/// Saves one of the clinic's on/off settings and refreshes the clinic.
function useClinicSwitch(clinic: Clinic) {
  const repo = useRepository();
  const qc = useQueryClient();
  const overlay = useOverlay();
  const [busy, setBusy] = useState(false);
  const save = async (column: string, value: boolean, done: string) => {
    setBusy(true);
    try {
      await repo.updateClinic(clinic.id, { [column]: value });
      await qc.invalidateQueries({ queryKey: ['visibleClinics'] });
      overlay.snack(done);
    } catch (e) {
      overlay.snack(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, save };
}

/// Clinic settings → Text messages: reminders by text, booking without an
/// account, and the texts sent lately.
export function TextMessagesSection({ clinic }: { clinic: Clinic }) {
  const { colors } = useAppTheme();
  const repo = useRepository();
  const overlay = useOverlay();
  const { busy, save } = useClinicSwitch(clinic);
  const sentThisMonth = useQuery({ queryKey: ['smsCount', clinic.id], queryFn: () => repo.countSmsThisMonth(clinic.id) });

  const showLog = () => void overlay.showSheet((close) => <SmsLogSheet clinic={clinic} close={() => close()} />);

  return (
    <View>
      <SectionTitle>Text messages</SectionTitle>
      <AppCard padding={16}>
        <SwitchRow
          title="Text reminders"
          subtitle="The day before a confirmed visit, by text to the patient's mobile — walk-ins without an account too. Patients can stop them in their Settings."
          value={clinic.smsReminders}
          disabled={busy}
          onChange={(v) => void save('sms_reminders', v, v ? 'Text reminders on' : 'Text reminders off')}
        />
        <Divider style={{ marginVertical: 8 }} />
        <SwitchRow
          title="Booking without an account"
          subtitle="Your public page lets anyone request a visit with their name and mobile number, confirmed by a code sent by text. Requests arrive as pending for you to confirm."
          value={clinic.guestBooking}
          disabled={busy}
          onChange={(v) => void save('guest_booking', v, v ? 'Booking without an account on' : 'Booking without an account off')}
        />
      </AppCard>
      <AppCard style={{ marginTop: 8 }}>
        <ListTile
          leading={<Icon name="sms" />}
          title="Texts sent"
          subtitle={
            sentThisMonth.data == null
              ? 'This month'
              : `${sentThisMonth.data} this month`
          }
          trailing={<Icon name="chevron-right" color={colors.onSurfaceVariant} />}
          onPress={showLog}
        />
      </AppCard>
    </View>
  );
}

function SmsLogSheet({ clinic, close }: { clinic: Clinic; close: () => void }) {
  const { colors } = useAppTheme();
  const repo = useRepository();
  const log = useQuery({ queryKey: ['smsLog', clinic.id], queryFn: () => repo.fetchSmsLog(clinic.id) });
  const statusColor = { sent: colors.primary, failed: colors.error, queued: colors.outline, sending: colors.outline };
  return (
    <View style={{ padding: 16, gap: 8 }}>
      <Text {...headingLevel(2)} variant="titleLarge" style={{ fontWeight: '700' }}>
        Texts sent
      </Text>
      {log.isLoading && <Text style={{ color: colors.onSurfaceVariant }}>Loading…</Text>}
      {log.error != null && <Text style={{ color: colors.error }}>{describeError(log.error)}</Text>}
      {log.data?.length === 0 && <Text style={{ color: colors.onSurfaceVariant }}>No texts yet.</Text>}
      {(log.data ?? []).map((m) => (
        <View key={m.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontWeight: '600' }}>{m.phone}</Text>
            <Text style={{ color: statusColor[m.status], fontWeight: '600' }}>{m.status}</Text>
          </View>
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            {(m.sentAt ?? m.createdAt).toLocaleString()}
          </Text>
          <Text style={{ marginTop: 4 }}>{m.body}</Text>
          {m.error != null && m.status === 'failed' && (
            <Text variant="bodySmall" style={{ marginTop: 2, color: colors.error }}>
              {m.error}
            </Text>
          )}
        </View>
      ))}
      <Button onPress={close} style={{ alignSelf: 'flex-end' }}>
        Close
      </Button>
    </View>
  );
}

/// Clinic settings → Staff sign-in: whether two-step sign-in is compulsory.
export function StaffSignInSection({ clinic }: { clinic: Clinic }) {
  const overlay = useOverlay();
  const { busy, save } = useClinicSwitch(clinic);
  const toggle = async (v: boolean) => {
    if (v) {
      const ok = await overlay.confirm({
        title: 'Require two-step sign-in?',
        message:
          'Everyone on your staff, you included, will need an authenticator app on their phone. Anyone who has not set one up is asked to before they can see anything. Set yours up first in Settings → Security.',
        confirmLabel: 'Require it',
      });
      if (!ok) return;
    }
    await save('require_staff_mfa', v, v ? 'Two-step sign-in is now required' : 'Two-step sign-in is optional again');
  };
  return (
    <View>
      <SectionTitle>Staff sign-in</SectionTitle>
      <AppCard padding={16}>
        <SwitchRow
          title="Require two-step sign-in"
          subtitle="Staff sign in with their password and a code from an authenticator app. Strongly recommended: staff accounts can see patients' records."
          value={clinic.requireStaffMfa}
          disabled={busy}
          onChange={(v) => void toggle(v)}
        />
      </AppCard>
    </View>
  );
}

/// Clinic settings → Privacy requests: patients asking for their account and
/// data to be deleted, and the record of their downloads.
export function PrivacyRequestsSection() {
  const { colors } = useAppTheme();
  const repo = useRepository();
  const overlay = useOverlay();
  const qc = useQueryClient();
  const requests = useQuery({ queryKey: ['privacyRequests'], queryFn: () => repo.fetchPrivacyRequests() });
  const list = requests.data ?? [];
  const open = list.filter((r) => r.status === 'open');
  const closed = list.filter((r) => r.status !== 'open').slice(0, 10);

  const resolve = async (r: PrivacyRequest) => {
    const done = await overlay.showDialog<boolean>((close) => <ResolveDialog request={r} close={close} />);
    if (done) void qc.invalidateQueries({ queryKey: ['privacyRequests'] });
  };

  return (
    <View>
      <SectionTitle>Privacy requests</SectionTitle>
      <AppCard>
        {requests.error != null ? (
          <Text style={{ padding: 16, color: colors.error }}>{describeError(requests.error)}</Text>
        ) : list.length === 0 ? (
          <Text style={{ padding: 16, color: colors.onSurfaceVariant }}>
            None yet. When a patient downloads their data or asks for their account to be deleted, it shows here. The Data
            Privacy Act expects an answer within 30 days.
          </Text>
        ) : (
          <>
            {open.map((r) => (
              <ListTile
                key={r.id}
                leading={<Icon name="person-remove" color={colors.error} />}
                title={`${r.requesterName} asks to be deleted`}
                subtitle={[r.createdAt.toLocaleDateString(), r.requesterEmail, r.details].filter(Boolean).join(' · ')}
                trailing={<Button onPress={() => void resolve(r)}>Answer</Button>}
              />
            ))}
            {open.length > 0 && closed.length > 0 && <Divider />}
            {closed.map((r) => (
              <ListTile
                key={r.id}
                dense
                leading={<Icon name={r.kind === 'export' ? 'download' : 'person-remove'} color={colors.onSurfaceVariant} />}
                title={`${r.requesterName}: ${r.kind === 'export' ? 'downloaded their data' : `deletion ${r.status}`}`}
                subtitle={[r.createdAt.toLocaleDateString(), r.resolutionNote].filter(Boolean).join(' · ')}
              />
            ))}
          </>
        )}
      </AppCard>
    </View>
  );
}

function ResolveDialog({ request, close }: { request: PrivacyRequest; close: (done?: boolean) => void }) {
  const { colors } = useAppTheme();
  const repo = useRepository();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = async (status: 'done' | 'declined') => {
    setBusy(true);
    setError(null);
    try {
      await repo.resolvePrivacyRequest(request.id, status, note.trim() === '' ? null : note.trim());
      close(true);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DialogTitle>{`${request.requesterName}'s request`}</DialogTitle>
      <Dialog.Content>
        <Text style={{ lineHeight: 20 }}>
          They asked for their account and data to be deleted
          {request.details != null ? `: "${request.details}"` : '.'}
        </Text>
        <Text style={{ marginTop: 12, color: colors.onSurfaceVariant, lineHeight: 20 }}>
          Patient records may have to be kept for years by law, even when an account is closed. Decide what you will do, do
          it, then mark it done; or decline and say why. The patient sees your note. Removing the account itself is done by
          the platform operator: email them once you have decided.
        </Text>
        <TextField
          label="Note to the patient"
          value={note}
          onChangeText={setNote}
          multiline
          minLines={2}
          style={{ marginTop: 12 }}
          error={error}
        />
      </Dialog.Content>
      <Dialog.Actions>
        <Button disabled={busy} onPress={() => close(false)}>
          Later
        </Button>
        <Button disabled={busy} onPress={() => void answer('declined')}>
          Decline
        </Button>
        <Button mode="contained" disabled={busy} onPress={() => void answer('done')}>
          Mark done
        </Button>
      </Dialog.Actions>
    </>
  );
}
