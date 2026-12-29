import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import { ActivityIndicator, Button, ProgressBar, Text } from 'react-native-paper';

import type { Appointment } from '../models/appointment';
import type { ClinicalNote } from '../models/clinical_note';
import type { Patient } from '../models/patient';
import { useAppointmentActions } from '../queries/appointments';
import { type AsyncValue, asyncData, mapAsync } from '../queries/async_value';
import { useCanSeeClinicalNotes, useChartNote, useVisitNote } from '../queries/clinical';
import { useRepository } from '../state/platform';
import { useAppTheme } from '../theme/clinic_theme';
import { describeError } from '../ui/async_view';
import { TextField } from '../ui/fields';
import { Icon, type IconName } from '../ui/icon';
import { useOverlay } from '../ui/overlay';

/// The chart's standing medical note. Clinicians only; renders nothing for
/// anyone else.
export function ChartNoteSection({ patient }: { patient: Patient }) {
  const allowed = useCanSeeClinicalNotes().value ?? false;
  const note = useChartNote(patient.id);
  const repo = useRepository();
  const qc = useQueryClient();
  if (!allowed) return null;
  return (
    <View style={{ marginBottom: 12 }}>
      <NoteCard
        title="Medical notes"
        icon="medical-information"
        caption="Allergies and conditions every visit should know about. Doctors and admins only."
        hint="e.g. Allergic to latex"
        emptyText="Nothing on file."
        value={mapAsync(note, (n) => n?.body ?? null)}
        updatedAt={note.value?.updatedAt ?? null}
        onRetry={() => void qc.invalidateQueries({ queryKey: ['chartNote'] })}
        onSave={async (body) => {
          await repo.saveChartNote({ patientId: patient.id, clinicId: patient.clinicId, body });
          await qc.invalidateQueries({ queryKey: ['chartNote'] });
        }}
      />
    </View>
  );
}

/// The consultation note on one appointment. Clinicians only.
///
/// Once signed it is locked, for good and for everyone. What is learned later
/// goes under it as an addendum, dated and named.
export function VisitNoteSection({ appointment }: { appointment: Appointment }) {
  const allowed = useCanSeeClinicalNotes().value ?? false;
  const note = useVisitNote(appointment.id);
  const repo = useRepository();
  const qc = useQueryClient();
  const overlay = useOverlay();
  if (!allowed) return null;
  const current = note.value ?? null;
  const signed = current?.isSigned ?? false;
  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ['visitNote'] }), qc.invalidateQueries({ queryKey: ['patientHistory'] })]);

  const sign = async () => {
    const ok = await overlay.confirm({
      title: 'Sign this note?',
      message: 'It is locked under your name and can never be edited again, by anyone. You can still add to it.',
      confirmLabel: 'Sign and lock',
    });
    if (!ok) return;
    try {
      await repo.signVisitNote(appointment.id);
      overlay.snack('Note signed');
    } catch (e) {
      overlay.snack(describeError(e));
    } finally {
      await refresh();
    }
  };
  return (
    <View style={{ marginBottom: 12 }}>
      <NoteCard
        title="Consultation notes"
        icon="assignment"
        caption="Doctors and admins only. The patient never sees these."
        hint="Findings, treatment, follow-up…"
        emptyText="No consultation notes yet."
        value={mapAsync(note, (n) => n?.body ?? null)}
        updatedAt={signed ? null : (current?.updatedAt ?? null)}
        onRetry={() => void qc.invalidateQueries({ queryKey: ['visitNote'] })}
        onSave={
          signed
            ? undefined
            : async (body) => {
                await repo.saveVisitNote({ appointmentId: appointment.id, clinicId: appointment.clinicId, body });
                await refresh();
              }
        }
        footer={
          current == null || current.body.trim() === '' ? undefined : signed ? (
            <SignedFooter
              note={current}
              onAdd={async (body) => {
                await repo.addNoteAddendum({ appointmentId: appointment.id, clinicId: appointment.clinicId, body });
                await refresh();
              }}
            />
          ) : (
            <Button compact icon="lock-outline" onPress={() => void sign()} style={{ marginTop: 8, alignSelf: 'flex-start' }}>
              Sign and lock
            </Button>
          )
        }
      />
    </View>
  );
}

/// Under a signed note: who signed it, what was added since, and a way to add
/// more.
function SignedFooter({ note, onAdd }: { note: ClinicalNote; onAdd: (body: string) => Promise<void> }) {
  const { colors } = useAppTheme();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    if (busy || draft.trim() === '') return;
    setBusy(true);
    setError(null);
    try {
      await onAdd(draft.trim());
      setAdding(false);
      setDraft('');
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="lock" size={14} color={colors.primary} />
        <Text style={{ flex: 1, fontSize: 12, color: colors.primary }}>
          Signed{note.signedByName == null ? '' : ` by ${note.signedByName}`}, {format(note.signedAt!, 'MMM d, y · h:mm a')}
        </Text>
      </View>
      {note.addenda.map((a) => (
        <View key={a.id} style={{ marginTop: 10, paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: colors.outlineVariant }}>
          <Text selectable>{a.body}</Text>
          <Text style={{ marginTop: 2, fontSize: 11, color: colors.outline }}>
            Added{a.authorName == null ? '' : ` by ${a.authorName}`}, {format(a.createdAt, 'MMM d, y · h:mm a')}
          </Text>
        </View>
      ))}
      {adding ? (
        <View style={{ marginTop: 12 }}>
          <TextField
            autoFocus
            multiline
            minLines={2}
            label="Add to this note"
            helperText="Saved with your name and the time. It cannot be edited or removed."
            autoCapitalize="sentences"
            maxLength={10000}
            value={draft}
            onChangeText={setDraft}
          />
          {error != null && <Text role="alert" style={{ marginTop: 8, color: colors.error, fontSize: 13 }}>{error}</Text>}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <Button disabled={busy} onPress={() => setAdding(false)}>
              Cancel
            </Button>
            <Button mode="contained" disabled={busy || draft.trim() === ''} onPress={() => void add()}>
              {busy ? <ActivityIndicator size={18} /> : 'Add'}
            </Button>
          </View>
        </View>
      ) : (
        <Button compact icon="add" onPress={() => setAdding(true)} style={{ marginTop: 8, alignSelf: 'flex-start' }}>
          Add to this note
        </Button>
      )}
    </View>
  );
}

/// What the doctor wants the patient to read about this visit.
///
/// Clinicians can edit it. Other staff see it read-only when there is one —
/// it is not clinical, and the front desk may be asked about it.
export function PatientNoteSection({ appointment }: { appointment: Appointment }) {
  const canWrite = useCanSeeClinicalNotes().value ?? false;
  const actions = useAppointmentActions();
  const note = appointment.patientNote;
  if (!canWrite && note == null) return null;
  return (
    <View style={{ marginBottom: 12 }}>
      <NoteCard
        title="Note to patient"
        icon="chat-bubble-outline"
        caption="The patient sees this in their app."
        hint="Aftercare, instructions, what to bring next time…"
        emptyText="No note for the patient."
        value={asyncData(note)}
        onSave={canWrite ? (body) => actions.updatePatientNote(appointment.id, body) : undefined}
      />
    </View>
  );
}

/// A titled note with an Edit → Save flow, for a value that may still be
/// loading or may have failed.
export function NoteCard({
  title,
  icon,
  value,
  caption,
  hint,
  emptyText = 'No notes yet.',
  updatedAt,
  onSave,
  onRetry,
  footer,
}: {
  title: string;
  icon: IconName;
  /// The note text. Null or blank means there is none.
  value: AsyncValue<string | null>;
  caption?: string;
  hint?: string;
  emptyText?: string;
  updatedAt?: Date | null;
  /// Receives the trimmed text; an empty string clears the note. Absent
  /// makes the card read-only.
  onSave?: (body: string) => Promise<void>;
  onRetry?: () => void;
  /// Under the text, while it is not being edited.
  footer?: ReactNode;
}) {
  const { colors } = useAppTheme();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = value.value?.trim() ?? '';
  const hasText = text !== '';

  const save = async () => {
    if (onSave == null || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(draft.trim());
      setEditing(false);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ padding: 16, borderRadius: 16, backgroundColor: colors.surfaceContainerLow }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name={icon} size={16} color={colors.onSurfaceVariant} />
        <Text style={{ flex: 1, fontWeight: '600', color: colors.onSurfaceVariant, fontSize: 12 }}>{title}</Text>
        {onSave != null && value.hasValue && (
          <Button
            compact
            icon={editing ? 'close' : 'edit'}
            disabled={busy}
            onPress={() => {
              setEditing((e) => !e);
              setError(null);
              if (!editing) setDraft(text);
            }}
          >
            {editing ? 'Cancel' : hasText ? 'Edit' : 'Add'}
          </Button>
        )}
      </View>
      {caption != null && <Text style={{ fontSize: 11, color: colors.outline }}>{caption}</Text>}
      <View style={{ height: 8 }} />
      {!value.hasValue && value.hasError ? (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, color: colors.error, fontSize: 13 }}>{describeError(value.error)}</Text>
          {onRetry && <Button onPress={onRetry}>Retry</Button>}
        </View>
      ) : !value.hasValue ? (
        <ProgressBar indeterminate style={{ height: 2 }} />
      ) : editing ? (
        <>
          <TextField value={draft} onChangeText={setDraft} autoFocus multiline minLines={3} placeholder={hint} autoCapitalize="sentences" />
          {error != null && <Text role="alert" style={{ marginTop: 8, color: colors.error, fontSize: 13 }}>{error}</Text>}
          <View style={{ marginTop: 8, alignItems: 'flex-end' }}>
            <Button mode="contained" disabled={busy} onPress={save}>
              {busy ? <ActivityIndicator size={18} /> : 'Save'}
            </Button>
          </View>
        </>
      ) : (
        <>
          <Text selectable style={{ color: hasText ? colors.onSurface : colors.outline }}>
            {hasText ? text : emptyText}
          </Text>
          {hasText && updatedAt != null && (
            <Text style={{ marginTop: 6, fontSize: 11, color: colors.outline }}>Updated {format(updatedAt, 'MMM d, y')}</Text>
          )}
          {footer}
        </>
      )}
    </View>
  );
}
