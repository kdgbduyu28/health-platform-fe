import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Button, Dialog, Text } from 'react-native-paper';

import { ContentWidth } from '../app/adaptive';
import { useQuickBookSheet } from '../calendar/quick_book_sheet';
import { type RecallEntry, type RecallStage, recallStage } from '../models/desk';
import type { Patient } from '../models/patient';
import { invalidateRecall, useRecallList } from '../queries/desk';
import { useRepository } from '../state/platform';
import { useAppTheme } from '../theme/clinic_theme';
import { AsyncView, describeError } from '../ui/async_view';
import { TextField } from '../ui/fields';
import { DialogTitle } from '../ui/heading';
import { AppCard, EmptyState, MenuButton, Tabs } from '../ui/kit';
import { type Close, useOverlay } from '../ui/overlay';
import { BarAction, Page } from '../ui/page';
import { addDays } from '../util/dates';
import { relativeDay } from './patient_history_screen';

const stageLabel: Record<RecallStage, string> = { call: 'To call', contacted: 'Contacted', booked: 'Booked' };
const emptyText: Record<RecallStage, string> = {
  call: 'Nobody is waiting for a call. Patients appear here a month before they are due back.',
  contacted: 'Patients you have reached, who have not booked yet, appear here.',
  booked: 'Patients on this list who have booked again appear here until their visit.',
};

/// Who is due back, soonest first, for the desk to work through by phone:
/// call, write down what they said, book them, or take them off the list.
///
/// A patient leaves it by coming in. Someone taken off comes back only after
/// their next visit. How soon a patient is due follows each service's own
/// interval, or else the clinic's.
export function RecallListScreen({ onOpenPatient }: { onOpenPatient: (patient: Patient) => void }) {
  const qc = useQueryClient();
  const list = useRecallList();
  const [stage, setStage] = useState<RecallStage>('call');
  const count = (s: RecallStage) => (list.value ?? []).filter((e) => recallStage(e) === s).length;
  return (
    <Page
      title="Recall list"
      back="/patients"
      maxWidth={ContentWidth.list}
      actions={<BarAction icon="refresh" label="Refresh" onPress={() => invalidateRecall(qc)} />}
      belowAppBar={
        <Tabs
          value={stage}
          onChange={setStage}
          tabs={(Object.keys(stageLabel) as RecallStage[]).map((s) => ({ value: s, label: list.hasValue ? `${stageLabel[s]} (${count(s)})` : stageLabel[s] }))}
        />
      }
    >
      <AsyncView value={list} padded onRetry={() => invalidateRecall(qc)}>
        {(all) => {
          const shown = all.filter((e) => recallStage(e) === stage);
          if (shown.length === 0) return <EmptyState icon="event-repeat" title={stageLabel[stage]} message={emptyText[stage]} />;
          return (
            <View style={{ gap: 8 }}>
              {shown.map((e) => (
                <RecallCard key={e.patient.id} entry={e} onOpen={() => onOpenPatient(e.patient)} />
              ))}
            </View>
          );
        }}
      </AsyncView>
    </Page>
  );
}

function RecallCard({ entry: e, onOpen }: { entry: RecallEntry; onOpen: () => void }) {
  const { colors } = useAppTheme();
  const qc = useQueryClient();
  const repo = useRepository();
  const overlay = useOverlay();
  const book = useQuickBookSheet();
  const p = e.patient;
  const stage = recallStage(e);
  const overdue = e.dueAt.getTime() < Date.now();

  const follow = async (action: 'contacted' | 'dismissed' | 'clear', done: string, note?: string) => {
    try {
      await repo.setRecallFollowup(p.id, action, note);
      overlay.snack(done);
    } catch (err) {
      overlay.snack(describeError(err));
    } finally {
      invalidateRecall(qc);
    }
  };
  const contacted = async () => {
    const note = await overlay.showDialog<string>((close) => <ContactedDialog name={p.name} initial={e.note} close={close} />);
    if (note != null) await follow('contacted', `Noted for ${p.name}`, note);
  };
  const dismiss = async () => {
    const ok = await overlay.confirm({
      title: `Take ${p.name} off the list?`,
      message: 'They will not be listed or reminded again until after their next visit here.',
      confirmLabel: 'Take off',
    });
    if (ok) await follow('dismissed', `${p.name} taken off the list`);
  };
  const bookVisit = async () => {
    const tomorrow = addDays(new Date(), 1);
    const start = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 9);
    if (await book(start, null, p)) invalidateRecall(qc);
  };

  return (
    <AppCard padding={16}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '600', fontSize: 16 }}>{p.name}</Text>
          <Text style={{ color: overdue ? colors.error : colors.onSurfaceVariant }}>
            Due {format(e.dueAt, 'MMM d, y')} · {relativeDay(e.dueAt)}
          </Text>
          <Text style={{ fontSize: 13, color: colors.onSurfaceVariant }}>
            After {e.serviceName} · last visit {format(e.lastVisitAt, 'MMM d, y')}
          </Text>
          {p.phone === '' && <Text style={{ fontSize: 13, color: colors.onSurfaceVariant }}>No phone number on file</Text>}
          {e.remindedAt != null && (
            <Text style={{ fontSize: 13, color: colors.onSurfaceVariant }}>Reminded in the app {format(e.remindedAt, 'MMM d')}</Text>
          )}
          {e.contactedAt != null && (
            <Text style={{ marginTop: 6 }}>
              <Text style={{ fontWeight: '600' }}>
                Contacted {format(e.contactedAt, 'MMM d')}
                {e.contactedBy == null ? '' : ` by ${e.contactedBy}`}
              </Text>
              {e.note == null ? '' : `: ${e.note}`}
            </Text>
          )}
          {e.nextVisitAt != null && <Text style={{ marginTop: 6, fontWeight: '600' }}>Booked {format(e.nextVisitAt, 'EEE, MMM d · h:mm a')}</Text>}
        </View>
        <MenuButton
          items={[
            { label: 'Open chart', icon: 'folder-open', onPress: onOpen },
            ...(e.contactedAt != null ? [{ label: 'Back to “To call”', icon: 'undo' as const, onPress: () => void follow('clear', 'Moved back to “To call”') }] : []),
            ...(stage !== 'booked' ? [{ label: 'Take off the list', icon: 'person-off' as const, onPress: () => void dismiss() }] : []),
          ]}
        />
      </View>
      {stage !== 'booked' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {p.phone !== '' && (
            <Button mode="outlined" icon="phone" onPress={() => void Linking.openURL(`tel:${p.phone.replace(/[^\d+]/g, '')}`)}>
              {p.phone}
            </Button>
          )}
          <Button mode="outlined" icon="check" onPress={() => void contacted()}>
            {e.contactedAt == null ? 'Contacted' : 'Contacted again'}
          </Button>
          <Button mode="contained-tonal" icon="event-available" onPress={() => void bookVisit()}>
            Book
          </Button>
        </View>
      )}
    </AppCard>
  );
}

function ContactedDialog({ name, initial, close }: { name: string; initial: string | null; close: Close<string> }) {
  const [note, setNote] = useState(initial ?? '');
  return (
    <>
      <DialogTitle>Contacted {name}</DialogTitle>
      <Dialog.Content>
        <TextField
          autoFocus
          label="What did they say? (optional)"
          placeholder="e.g. Will call back after payday"
          multiline
          minLines={2}
          maxLength={500}
          autoCapitalize="sentences"
          value={note}
          onChangeText={setNote}
        />
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={() => close()}>Cancel</Button>
        <Button mode="contained" onPress={() => close(note.trim())}>
          Save
        </Button>
      </Dialog.Actions>
    </>
  );
}
