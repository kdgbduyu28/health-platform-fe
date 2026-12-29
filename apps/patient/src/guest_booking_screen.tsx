import {
  AppCard,
  ContentWidth,
  type Doctor,
  Page,
  type Service,
  TextField,
  Wrap,
  addDays,
  describeError,
  isoWeekday,
  startOfDay,
  useAppTheme,
  useClinicNav,
  useClinicPage,
  useDatePicker,
  useRepository,
  useRouteClinicSlug,
  ChoiceChip,
  headingLevel,
} from '@health/shared';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useState } from 'react';
import { View } from 'react-native';
import { ActivityIndicator, Button, Text } from 'react-native-paper';

/// `/:clinic/guest-book`: requesting a visit without an account, at a clinic
/// that allows it. Pick what, who and when; give a name and mobile number;
/// type the code that arrives by text. The request lands as pending, and
/// the clinic confirms it (and reminds by text, when it sends reminders).
export function GuestBookingScreen() {
  const { colors } = useAppTheme();
  const nav = useClinicNav();
  const repo = useRepository();
  const slug = useRouteClinicSlug() ?? '';
  const page = useClinicPage(slug).value ?? null;
  const pickDate = useDatePicker();

  const [service, setService] = useState<Service | null>(null);
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [day, setDay] = useState<Date | null>(null);
  const [slot, setSlot] = useState<Date | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState(false);

  const slots = useQuery({
    queryKey: ['guestSlots', slug, doctor?.id, day?.toDateString(), service?.id],
    queryFn: () => repo.fetchGuestSlots({ slug, doctorId: doctor!.id, day: day!, serviceId: service?.id ?? null }),
    enabled: doctor != null && day != null,
  });

  if (page == null) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }
  const clinic = page.clinic;

  if (!clinic.guestBooking) {
    return (
      <Page title="Book a visit" maxWidth={ContentWidth.form} onBack={() => nav.go('')}>
        <Text style={{ lineHeight: 20 }}>
          {`${clinic.name} takes bookings from patients with an account. Sign in or create one to book.`}
        </Text>
        <Button mode="contained" style={{ marginTop: 16 }} onPress={() => nav.go('/sign-in')}>
          Sign in
        </Button>
      </Page>
    );
  }

  if (booked) {
    return (
      <Page title="Request sent" maxWidth={ContentWidth.form} onBack={() => nav.go('')}>
        <Text {...headingLevel(2)} variant="titleMedium" style={{ fontWeight: '700' }}>
          {`${service?.name} with Dr. ${doctor?.name}`}
        </Text>
        <Text style={{ marginTop: 4 }}>{slot != null ? format(slot, "EEEE, MMMM d 'at' h:mm a") : ''}</Text>
        <Text style={{ marginTop: 16, lineHeight: 20, color: colors.onSurfaceVariant }}>
          {`${clinic.name} will confirm your visit. ${
            clinic.smsReminders ? 'You will get a text reminder the day before. ' : ''
          }To change or cancel it, call ${clinic.contactPhone ?? 'the clinic'}.`}
        </Text>
        <Button mode="outlined" style={{ marginTop: 24 }} onPress={() => nav.go('/sign-in?mode=sign-up')}>
          Create an account to see your visits
        </Button>
      </Page>
    );
  }

  const ready = service != null && doctor != null && slot != null && name.trim() !== '' && phone.trim() !== '';

  const sendCode = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await repo.sendGuestBookingCode(slug, phone);
      setCodeSent(true);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await repo.confirmGuestBooking({
        slug,
        phone,
        code: code.replace(/\s+/g, ''),
        fullName: name,
        doctorId: doctor!.id,
        serviceId: service!.id,
        startsAt: slot!,
      });
      if (ok) setBooked(true);
      else setError('That code is not right. Check the text and try again.');
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const heading = (text: string) => (
    <Text {...headingLevel(2)} variant="titleMedium" style={{ marginTop: 20, marginBottom: 8, fontWeight: '700' }}>
      {text}
    </Text>
  );

  return (
    <Page title="Book a visit" subtitle={clinic.name} maxWidth={ContentWidth.form} onBack={() => nav.go('')}>
      <Text style={{ color: colors.onSurfaceVariant, lineHeight: 20 }}>
        No account needed: we text you a code to confirm it is your number.
      </Text>

      {heading('What for?')}
      <Wrap align="flex-start">
        {page.services.map((s) => (
          <ChoiceChip
            key={s.id}
            mode="outlined"
            selected={s.id === service?.id}
            disabled={codeSent}
            onPress={() => {
              setService(s);
              setSlot(null);
            }}
          >
            {s.name}
          </ChoiceChip>
        ))}
      </Wrap>

      {heading('With whom?')}
      {page.doctors.length === 0 && (
        <Text style={{ color: colors.onSurfaceVariant }}>
          {`Online booking opens once the clinic lists its doctors. For now, call ${clinic.contactPhone ?? 'the clinic'} to book.`}
        </Text>
      )}
      <Wrap align="flex-start">
        {page.doctors.map((d) => (
          <ChoiceChip
            key={d.id}
            mode="outlined"
            selected={d.id === doctor?.id}
            disabled={codeSent}
            onPress={() => {
              setDoctor(d);
              setDay(null);
              setSlot(null);
            }}
          >
            {`Dr. ${d.name}`}
          </ChoiceChip>
        ))}
      </Wrap>

      {doctor != null && (
        <>
          {heading('When?')}
          <Button
            mode="outlined"
            icon="calendar-today"
            disabled={codeSent}
            contentStyle={{ height: 48 }}
            onPress={async () => {
              const today = startOfDay(new Date());
              const picked = await pickDate({
                initial: day ?? addDays(today, 1),
                first: today,
                last: addDays(today, 60),
                selectable: (d) => doctor.availableWeekdays.includes(isoWeekday(d)),
              });
              if (picked) {
                setDay(picked);
                setSlot(null);
              }
            }}
          >
            {day == null ? 'Pick a date' : format(day, 'EEEE, MMMM d')}
          </Button>
          {day != null && (
            <View style={{ marginTop: 12 }}>
              {slots.isLoading ? (
                <ActivityIndicator />
              ) : slots.error != null ? (
                <Text style={{ color: colors.error }}>{describeError(slots.error)}</Text>
              ) : (slots.data ?? []).length === 0 ? (
                <Text style={{ color: colors.onSurfaceVariant }}>No times left that day. Try another date.</Text>
              ) : (
                <Wrap align="flex-start">
                  {(slots.data ?? []).map((s) => (
                    <ChoiceChip
                      key={s.getTime()}
                      mode="outlined"
                      selected={s.getTime() === slot?.getTime()}
                      disabled={codeSent}
                      onPress={() => setSlot(s)}
                    >
                      {format(s, 'h:mm a')}
                    </ChoiceChip>
                  ))}
                </Wrap>
              )}
            </View>
          )}
        </>
      )}

      {heading('Your details')}
      <AppCard padding={16}>
        <TextField label="Full name" icon="person-outline" value={name} onChangeText={setName} autoComplete="name" disabled={codeSent} />
        <View style={{ height: 12 }} />
        <TextField
          label="Mobile number"
          icon="phone-iphone"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          placeholder="0917 123 4567"
          disabled={codeSent}
        />
        {codeSent && (
          <>
            <View style={{ height: 12 }} />
            <TextField
              label="Code from the text"
              icon="pin"
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={7}
              autoFocus
              onSubmit={confirm}
            />
          </>
        )}
      </AppCard>

      {error != null && <Text role="alert" style={{ marginTop: 12, color: colors.error }}>{error}</Text>}

      <Button
        mode="contained"
        style={{ marginTop: 20 }}
        contentStyle={{ height: 52 }}
        disabled={!ready || busy || (codeSent && code.trim() === '')}
        onPress={codeSent ? confirm : sendCode}
      >
        {busy ? <ActivityIndicator size={20} /> : codeSent ? 'Confirm booking' : 'Text me a code'}
      </Button>
      {codeSent && (
        <Button
          disabled={busy}
          onPress={() => {
            setCodeSent(false);
            setCode('');
            setError(null);
          }}
        >
          Change details or send a new code
        </Button>
      )}
      <Text variant="bodySmall" style={{ marginTop: 16, color: colors.onSurfaceVariant, lineHeight: 18 }}>
        By booking you agree that the clinic keeps your name and number to arrange your visit, as its Privacy Policy explains.
      </Text>
    </Page>
  );
}
