import {
  AsyncView,
  ContentWidth,
  Gap,
  HumanCheck,
  type IntakeSubmission,
  Notice,
  Page,
  Patient,
  PatientIntakeForm,
  PoliciesBox,
  TextField,
  appOrigin,
  describeError,
  fromQuery,
  privacyPolicyVersion,
  termsVersion,
  useAppTheme,
  useClinicNav,
  useForm,
  useHumanCheck,
  useIsSignedIn,
  useMyProfile,
  useRepository,
  useRouteClinicSlug,
  headingLevel,
} from '@health/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { ActivityIndicator, Button, Text } from 'react-native-paper';

/// What is kept of a form once it is sent: enough to thank the patient and
/// offer an account. The answers themselves are gone from this device.
type Sent = {
  /// Ties the form to an account made now. Null when they already had one.
  claim: string | null;
  name: string;
  email: string;
  /// The form is about someone else: a child, say.
  byGuardian: boolean;
};

/// `/:clinic/form/:code`: the page behind a clinic's QR code. Anyone who has
/// it fills in the whole patient information form, without an account, and
/// sends it to the front desk. Then, if they like, an account: the clinic
/// connects it to their record when it adds them.
///
/// Nothing typed here is kept in the browser, and nothing about the clinic's
/// patients is shown: not even whether this person is one.
export function PublicFormScreen({ code }: { code: string }) {
  const nav = useClinicNav();
  const repo = useRepository();
  const qc = useQueryClient();
  const slug = useRouteClinicSlug() ?? '';
  const signedIn = useIsSignedIn();
  const profile = useMyProfile();
  const [sent, setSent] = useState<Sent | null>(null);
  const info = fromQuery(
    useQuery({ queryKey: ['intakeFormInfo', slug, code], queryFn: () => repo.fetchIntakeFormInfo(slug, code), staleTime: 60_000 }),
  );

  if (sent != null) return <Thanks sent={sent} slug={slug} clinicName={info.value?.clinicName ?? 'The clinic'} />;

  // A signed-in sender's name and email are filled in, so wait for them: the
  // form reads them only once.
  const loadingMe = signedIn && !profile.hasValue && !profile.hasError;
  const me = signedIn ? (profile.value ?? null) : null;

  const submit = async (form: IntakeSubmission) => {
    const claim = await repo.submitIntakeForm(slug, code, form);
    void qc.invalidateQueries({ queryKey: ['myWaitingForms'] });
    const guardian = form.intake.filled_by_guardian === true;
    setSent({
      claim: signedIn ? null : claim,
      name: String((guardian ? form.intake.guardian_name : form.person.full_name) ?? ''),
      email: String((guardian ? form.intake.guardian_email : form.person.email) ?? ''),
      byGuardian: guardian,
    });
  };

  return (
    <Page title={info.value?.clinicName ?? 'Patient form'} subtitle={info.value == null ? undefined : 'Patient information form'} back={false} scroll={false}>
      <AsyncView value={info} padded onRetry={() => void qc.invalidateQueries({ queryKey: ['intakeFormInfo'] })}>
        {(i) =>
          i == null ? (
            <Closed onOpenClinic={() => nav.go('')} />
          ) : loadingMe ? (
            <ActivityIndicator style={{ marginTop: 48 }} />
          ) : (
            <>
              <Notice icon="assignment-ind" tone="primary" style={{ borderRadius: 0 }}>
                {`This goes straight to ${i.clinicName}'s front desk. It takes about 3 minutes, and you do not need an account.`}
              </Notice>
              <PatientIntakeForm
                audience="patient"
                clinicName={i.clinicName}
                isDental={i.isDental}
                patient={me == null ? null : new Patient('', '', '', me.fullName, '', me.email ?? '')}
                submitLabel="Send"
                onSubmit={submit}
              />
            </>
          )
        }
      </AsyncView>
    </Page>
  );
}

function Closed({ onOpenClinic }: { onOpenClinic: () => void }) {
  return (
    <Notice icon="qr-code-2" tone="warning" style={{ margin: 16 }} action={<Button onPress={onOpenClinic}>Clinic page</Button>}>
      This form is closed, or its code has been replaced. Ask the front desk for the new one.
    </Notice>
  );
}

function Thanks({ sent, slug, clinicName }: { sent: Sent; slug: string; clinicName: string }) {
  const nav = useClinicNav();
  const signedIn = useIsSignedIn();
  const [created, setCreated] = useState(false);
  return (
    <Page title={clinicName} back={false} maxWidth={ContentWidth.form}>
      <Text {...headingLevel(2)} variant="headlineSmall" style={{ fontWeight: '700' }}>
        Form sent. Thank you!
      </Text>
      <Text style={{ marginTop: 8, lineHeight: 20 }}>
        {`${clinicName} has your answers. If you are at the clinic, tell the front desk you have sent it. To change something, tell them too.`}
      </Text>
      {signedIn ? (
        <>
          <Text style={{ marginTop: 16, lineHeight: 20 }}>Your account opens the clinic&apos;s pages once the front desk has added you.</Text>
          <Button mode="contained" style={{ marginTop: 16 }} onPress={() => nav.go('/home')}>
            Continue
          </Button>
        </>
      ) : created ? (
        <Notice icon="mark-email-read" tone="primary" style={{ marginTop: 24 }}>
          Account created. Open the link in the email we sent you, then sign in. Your visits and records appear once the front desk has added you.
        </Notice>
      ) : (
        sent.claim != null && <CreateAccount sent={sent} claim={sent.claim} slug={slug} onCreated={() => setCreated(true)} />
      )}
    </Page>
  );
}

/// Optional, and after the form on purpose: nobody is made to have an account
/// to be a patient.
function CreateAccount({ sent, claim, slug, onCreated }: { sent: Sent; claim: string; slug: string; onCreated: () => void }) {
  const { colors } = useAppTheme();
  const repo = useRepository();
  const check = useHumanCheck();
  const form = useForm({ fullName: sent.name, email: sent.email, password: '' });
  const [agreed, setAgreed] = useState(false);
  const [agreedError, setAgreedError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // An account belongs to the patient it is linked to. A parent's would open
  // as if they were the child.
  if (sent.byGuardian) return null;

  const submit = async () => {
    if (busy) return;
    const ok = form.validate({
      fullName: (v) => (v.trim() === '' ? 'Enter your name' : null),
      email: (v) => (!v.includes('@') ? 'Enter a valid email' : null),
      password: (v) => (v.length < 6 ? 'At least 6 characters' : null),
    });
    setAgreedError(agreed ? null : 'Tick the box to agree to the Terms and Conditions');
    if (!ok || !agreed) return;
    setBusy(true);
    setError(null);
    let captchaToken: string | null = null;
    try {
      captchaToken = await check.token();
      const origin = appOrigin();
      await repo.signUp(form.values.email.trim(), form.values.password, form.values.fullName.trim(), {
        captchaToken,
        privacyPolicyVersion,
        termsVersion,
        intakeClaim: claim,
        returnTo: origin == null ? undefined : `${origin}/${slug}/sign-in`,
      });
      onCreated();
    } catch (e) {
      setError(describeError(e));
    } finally {
      // Each token is good for one request.
      if (captchaToken != null) check.reset();
      setBusy(false);
    }
  };

  return (
    <>
      <Text {...headingLevel(2)} variant="titleMedium" style={{ marginTop: 32, fontWeight: '700' }}>
        Want an account?
      </Text>
      <Text style={{ marginTop: 4, marginBottom: 16, lineHeight: 20, color: colors.onSurfaceVariant }}>
        Optional. Book visits, get reminders, and see your bills and prescriptions. We already have your name, so choose a password.
      </Text>
      <TextField
        label="Full name"
        icon="person-outline"
        autoCapitalize="words"
        autoComplete="name"
        value={form.values.fullName}
        onChangeText={form.set('fullName')}
        error={form.errors.fullName}
      />
      <Gap size={12} />
      <TextField
        label="Email"
        icon="mail-outline"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        value={form.values.email}
        onChangeText={form.set('email')}
        error={form.errors.email}
      />
      <Gap size={12} />
      <TextField
        label="Password"
        icon="lock-outline"
        secure
        autoComplete="new-password"
        value={form.values.password}
        onChangeText={form.set('password')}
        error={form.errors.password}
        onSubmit={submit}
      />
      <Gap size={12} />
      <PoliciesBox
        value={agreed}
        disabled={busy}
        error={agreedError}
        onChange={(v) => {
          setAgreed(v);
          if (v) setAgreedError(null);
        }}
      />
      {error != null && (
        <View role="alert">
          <Notice icon="error-outline" tone="error" style={{ marginTop: 16 }}>
            {error}
          </Notice>
        </View>
      )}
      <HumanCheck controller={check} action="sign-up" alwaysVisible />
      <Button mode="contained" disabled={busy} onPress={() => void submit()} style={{ marginTop: 16 }} contentStyle={{ height: 52 }}>
        {busy ? <ActivityIndicator size={20} /> : 'Create account'}
      </Button>
    </>
  );
}
