import {
  AppCard,
  AsyncView,
  ContentWidth,
  type Doctor,
  DoctorAvatar,
  Icon,
  ListTile,
  Page,
  SelectField,
  TextField,
  type WorkingHours,
  Wrap,
  describeError,
  describeTimeSlots,
  formatClock,
  formatWeekdays,
  generateTimeSlots,
  invalidateCatalog,
  type StaffInvite,
  parseClock,
  useAppTheme,
  useCurrentClinicId,
  useOverlay,
  useRepository,
  useRoster,
  useStaffInvites,
  useTimePicker,
  workingHoursOf,
  ChoiceChip,
  focusFirstInvalid,
  headingLevel,
} from '@health/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { EditorDialog, SwitchRow, Tag } from './roster_widgets';
import { RequestCard, useStaffCodes } from './staff_access_section';

/// `/:clinic/settings/doctors` — the roster, and each doctor's working week.
///
/// What a doctor can be booked for comes from here: their weekdays and the
/// start times on each (see `public.available_slots`). Doctors are
/// deactivated rather than removed; their past visits still point at them.
///
/// A roster entry is not a login. A doctor with an account of their own gets
/// one by entering a code from here and being approved, also here (see
/// useStaffCodes).
export function DoctorsScreen() {
  const { colors } = useAppTheme();
  const qc = useQueryClient();
  const overlay = useOverlay();
  const roster = useRoster();
  const codes = useStaffCodes();
  const invites = (useStaffInvites().value ?? []).filter((i) => i.role === 'doctor');
  const pending = invites.filter((i) => i.status === 'pending');
  const now = new Date();
  const openCodeFor = (d: Doctor) => invites.find((i) => i.doctorId === d.id && i.status === 'open' && !i.isExpired(now)) ?? null;

  const edit = async (doctor: Doctor | null) => {
    const saved = await overlay.showDialog<boolean>((close) => <DoctorEditor doctor={doctor} close={close} />, { dismissible: false });
    if (saved) invalidateCatalog(qc);
  };

  const add = async () => {
    const how = await overlay.showSheet<'details' | 'code'>((close) => <AddDoctorSheet close={close} />, { label: 'Add doctor' });
    if (how === 'details') await edit(null);
    else if (how === 'code') await codes.newCode('doctor');
  };

  return (
    <Page title="Doctors" back="/settings" maxWidth={ContentWidth.list} fab={{ icon: 'person-add-alt-1', label: 'Add doctor', onPress: () => void add() }}>
      {pending.length > 0 && (
        <View style={{ gap: 8, marginBottom: 16 }}>
          <Text {...headingLevel(2)} variant="titleMedium" style={{ fontWeight: '700' }}>
            Waiting for your approval
          </Text>
          {pending.map((r) => (
            <RequestCard key={r.id} request={r} onApprove={() => void codes.decide(r, true)} onDecline={() => void codes.decide(r, false)} />
          ))}
        </View>
      )}
      <AsyncView value={roster} padded onRetry={() => void qc.invalidateQueries({ queryKey: ['roster'] })}>
        {(doctors) =>
          doctors.length === 0 ? (
            <Text style={{ padding: 32, textAlign: 'center' }}>No doctors yet. Add one so patients have someone to book.</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {doctors.map((d) => (
                <AppCard key={d.id}>
                  <ListTile
                    onPress={() => void edit(d)}
                    leading={<DoctorAvatar doctor={d} />}
                    title={<Text style={{ fontWeight: '600', color: d.isActive ? undefined : colors.outline }}>Dr. {d.name}</Text>}
                    subtitle={[
                      ...(d.specialty !== '' ? [d.specialty] : []),
                      d.availableWeekdays.length === 0 ? 'No working days' : formatWeekdays(d.availableWeekdays),
                      describeTimeSlots(d.availableTimeSlots),
                    ].join('\n')}
                    trailing={d.isActive ? <Icon name="edit" /> : <Tag label="Inactive" />}
                  />
                  {d.profileId == null && (
                    <NoLoginRow
                      doctor={d}
                      waiting={pending.some((r) => r.doctorId === d.id)}
                      code={openCodeFor(d)}
                      onGive={() => void codes.issue({ role: 'doctor', label: `Dr. ${d.name}`, doctorId: d.id })}
                      onShow={(invite) => void codes.show(invite)}
                    />
                  )}
                </AppCard>
              ))}
            </View>
          )
        }
      </AsyncView>
    </Page>
  );
}

/// Under a doctor nobody can sign in as yet: the way to give them a code, or
/// where the one they were given stands.
function NoLoginRow({
  doctor,
  waiting,
  code,
  onGive,
  onShow,
}: {
  doctor: Doctor;
  waiting: boolean;
  code: StaffInvite | null;
  onGive: () => void;
  onShow: (invite: StaffInvite) => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 8, paddingBottom: 8 }}>
      <Text style={{ flex: 1, fontSize: 13, color: colors.onSurfaceVariant }}>
        {waiting ? 'Waiting for your approval' : code != null ? 'Code issued, not used yet' : 'No login yet'}
      </Text>
      {!waiting && (
        <Button
          icon="key"
          accessibilityLabel={`${code != null ? 'Show code' : 'Give code'} for Dr. ${doctor.name}`}
          onPress={() => (code != null ? onShow(code) : onGive())}
        >
          {code != null ? 'Show code' : 'Give code'}
        </Button>
      )}
    </View>
  );
}

function AddDoctorSheet({ close }: { close: (how?: 'details' | 'code') => void }) {
  return (
    <View style={{ paddingBottom: 16 }}>
      <Text {...headingLevel(2)} variant="titleMedium" style={{ fontWeight: '700', paddingHorizontal: 16, paddingBottom: 8 }}>
        Add doctor
      </Text>
      <ListTile
        leading={<Icon name="edit" />}
        title="Add their details myself"
        subtitle="Patients can book them straight away. You can give them a code to sign in later."
        onPress={() => close('details')}
      />
      <ListTile
        leading={<Icon name="key" />}
        title="They already have an account"
        subtitle="Get a code to send them. They enter it in the Doctor app, then you approve them here."
        onPress={() => close('code')}
      />
    </View>
  );
}

const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const steps = [10, 15, 20, 30, 45, 60];

function DoctorEditor({ doctor, close }: { doctor: Doctor | null; close: (saved?: boolean) => void }) {
  const { colors } = useAppTheme();
  const repo = useRepository();
  const clinicId = useCurrentClinicId();
  const pickTime = useTimePicker();
  const isNew = doctor == null;
  const [name, setName] = useState(doctor?.name ?? '');
  const [specialty, setSpecialty] = useState(doctor?.specialty ?? '');
  const [weekdays, setWeekdays] = useState<Set<number>>(() => new Set(doctor == null ? [1, 2, 3, 4, 5] : doctor.availableWeekdays));
  const [active, setActive] = useState(doctor?.isActive ?? true);
  const [prc, setPrc] = useState(doctor?.prcLicenseNo ?? '');
  const [ptr, setPtr] = useState(doctor?.ptrNo ?? '');
  const [s2, setS2] = useState(doctor?.s2LicenseNo ?? '');
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; specialty?: string }>({});

  /// The hours as first time / last time / every N minutes. Starts from the
  /// doctor's current times when they fit that shape.
  const slots0 = doctor?.availableTimeSlots ?? [];
  const pattern = workingHoursOf(slots0);
  const [hours, setHours] = useState<WorkingHours>(pattern ?? { first: 9 * 60, last: 16 * 60 + 30, step: 30 });
  /// The doctor's current times do not fit a first/last/step pattern (a
  /// lunch break, say). They are kept unless the admin edits the hours.
  const [keepIrregular, setKeepIrregular] = useState(slots0.length > 0 && pattern == null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slots = keepIrregular ? slots0 : generateTimeSlots(hours);

  const pick = async (first: boolean) => {
    const current = first ? hours.first : hours.last;
    const picked = await pickTime({ initial: formatClock(current) });
    const m = picked == null ? null : parseClock(picked);
    if (m == null) return;
    setKeepIrregular(false);
    setHours(
      first
        ? { first: m, last: hours.last < m ? m : hours.last, step: hours.step }
        : { first: hours.first > m ? m : hours.first, last: m, step: hours.step },
    );
  };

  const save = async () => {
    if (busy) return;
    const errs = {
      name: name.trim() === '' ? 'Enter a name' : undefined,
      specialty: specialty.trim() === '' ? 'Enter a specialty' : undefined,
    };
    setFieldErrors(errs);
    if (errs.name != null || errs.specialty != null) {
      focusFirstInvalid();
      return;
    }
    if (weekdays.size === 0 && active) {
      setError('Pick at least one working day.');
      return;
    }
    if (slots.length === 0 && active) {
      setError('Set at least one start time.');
      return;
    }
    setBusy(true);
    setError(null);
    const days = [...weekdays].sort((a, b) => a - b);
    try {
      if (doctor == null) {
        await repo.addDoctor({ clinicId: clinicId!, name: name.trim(), specialty: specialty.trim(), weekdays: days, timeSlots: slots });
      } else {
        await repo.updateDoctor(doctor.id, {
          full_name: name.trim(),
          specialty: specialty.trim(),
          available_weekdays: days,
          available_time_slots: slots,
          is_active: active,
          prc_license_no: prc.trim() || null,
          ptr_no: ptr.trim() || null,
          s2_license_no: s2.trim() || null,
        });
      }
      close(true);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  };

  return (
    <EditorDialog
      title={isNew ? 'Add doctor' : `Edit Dr. ${doctor.name}`}
      saveLabel={isNew ? 'Add' : 'Save'}
      busy={busy}
      onCancel={() => close(false)}
      onSave={() => void save()}
    >
      <TextField label="Full name" placeholder='Maria Santos (no "Dr.")' value={name} onChangeText={setName} autoFocus={isNew} autoCapitalize="words" error={fieldErrors.name} />
      <View style={{ height: 12 }} />
      <TextField label="Specialty" value={specialty} onChangeText={setSpecialty} autoCapitalize="words" error={fieldErrors.specialty} />
      {/* Printed on their prescriptions. A new doctor gets them on the next
          edit, or adds them from a visit. */}
      {!isNew && (
        <>
          <Text {...headingLevel(3)} variant="titleSmall" style={{ marginTop: 20, marginBottom: 8 }}>
            Licence numbers
          </Text>
          <TextField label="PRC licence no." value={prc} onChangeText={setPrc} maxLength={40} />
          <View style={{ height: 12 }} />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <TextField label="PTR no." value={ptr} onChangeText={setPtr} maxLength={40} />
            </View>
            <View style={{ flex: 1 }}>
              <TextField label="S2 no." value={s2} onChangeText={setS2} maxLength={40} />
            </View>
          </View>
        </>
      )}
      <Text {...headingLevel(3)} variant="titleSmall" style={{ marginTop: 20, marginBottom: 8 }}>
        Working days
      </Text>
      <Wrap spacing={6} runSpacing={6} align="flex-start">
        {dayNames.map((label, i) => {
          const d = i + 1;
          const on = weekdays.has(d);
          return (
            <ChoiceChip
              key={d}
              mode="outlined"
              selected={on}
              showSelectedCheck
              onPress={() => {
                const next = new Set(weekdays);
                if (on) next.delete(d);
                else next.add(d);
                setWeekdays(next);
              }}
            >
              {label}
            </ChoiceChip>
          );
        })}
      </Wrap>
      <Text {...headingLevel(3)} variant="titleSmall" style={{ marginTop: 20, marginBottom: 8 }}>
        Hours
      </Text>
      {keepIrregular && (
        <Text style={{ color: colors.onSurfaceVariant, fontSize: 13, marginBottom: 8 }}>
          Keeps the current {slots0.length} start times ({slots0.join(', ')}). Change the hours below to replace them with an even schedule.
        </Text>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button mode="outlined" style={{ flex: 1 }} onPress={() => void pick(true)}>
          First {formatClock(hours.first)}
        </Button>
        <Button mode="outlined" style={{ flex: 1 }} onPress={() => void pick(false)}>
          Last {formatClock(hours.last)}
        </Button>
      </View>
      <SelectField
        style={{ marginTop: 8 }}
        label="Every"
        value={steps.includes(hours.step) ? hours.step : 30}
        options={steps.map((m) => ({ value: m, label: `${m} minutes` }))}
        onChange={(m) => {
          setKeepIrregular(false);
          setHours({ ...hours, step: m });
        }}
      />
      <Text style={{ marginTop: 8, color: colors.onSurfaceVariant, fontSize: 12 }}>
        {slots.length} start times a day. The last start time is the latest a visit can begin; longer services only fit where the doctor is free for
        their whole length.
      </Text>
      {!isNew && (
        <View style={{ marginTop: 12 }}>
          <SwitchRow
            title="Taking bookings"
            subtitle="Off hides this doctor from booking. Visits already booked stay booked."
            value={active}
            onChange={setActive}
          />
        </View>
      )}
      {error != null && <Text role="alert" style={{ marginTop: 12, color: colors.error }}>{error}</Text>}
    </EditorDialog>
  );
}
