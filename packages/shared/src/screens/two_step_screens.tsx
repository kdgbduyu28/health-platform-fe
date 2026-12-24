import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Image, Platform, ScrollView, View } from 'react-native';
import { ActivityIndicator, Button, Divider, IconButton, Text } from 'react-native-paper';

import { cleanTotpCode } from '../auth/mfa';
import { supportEmail } from '../config/support';
import { isStaffRole } from '../models/app_role';
import type { Authenticator, AuthenticatorSetup } from '../models/security';
import { useRouteBrandClinic } from '../queries/clinic';
import { useAuthState, useCurrentUserId, usePlatform } from '../state/platform';
import { ClinicMark } from '../theme/brand';
import { useAppTheme } from '../theme/clinic_theme';
import { describeError } from '../ui/async_view';
import { TextField } from '../ui/fields';
import { focusFirstInvalid } from '../ui/focus_invalid';
import { headingLevel } from '../ui/heading';
import { Icon } from '../ui/icon';
import { AppCard, Gap, ListTile } from '../ui/kit';
import { type Close, useOverlay } from '../ui/overlay';
import { Page } from '../ui/page';

/// Two-step sign-in, the second step: the password was right, and the
/// account wants a code from its authenticator app too. Shown in place of
/// the sign-in form while the session waits for it (see auth/mfa).
export function TwoStepChallengeScreen() {
  const { colors } = useAppTheme();
  const { repo } = usePlatform();
  const clinic = useRouteBrandClinic();
  const email = useAuthState().session?.user.email ?? 'this account';
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    const clean = cleanTotpCode(code);
    if (clean == null) {
      setError('Enter the 6-digit code your authenticator app shows now.');
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Raises the session to aal2; the router opens the app from there.
      await repo.verifyAuthenticatorCode(clean);
    } catch (e) {
      setError(describeError(e));
      setCode('');
      focusFirstInvalid();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: '100%', maxWidth: 420, alignSelf: 'center' }}>
        <View style={{ alignItems: 'center' }}>
          <ClinicMark clinic={clinic} size={64} />
        </View>
        <Text {...headingLevel(1)} variant="headlineSmall" style={{ marginTop: 20, fontWeight: '700', textAlign: 'center' }}>
          Two-step sign-in
        </Text>
        <Text style={{ marginTop: 8, textAlign: 'center', color: colors.onSurfaceVariant, lineHeight: 20 }}>
          {`Open the authenticator app on your phone and enter the 6-digit code it shows for ${email}.`}
        </Text>
        <Gap size={24} />
        <TextField
          label="6-digit code"
          icon="phonelink-lock"
          value={code}
          onChangeText={(v) => {
            setCode(v);
            setError(null);
          }}
          error={error}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          autoFocus
          maxLength={7}
          onSubmit={submit}
        />
        <Gap size={16} />
        <Button mode="contained" onPress={submit} disabled={busy} contentStyle={{ height: 52 }}>
          {busy ? <ActivityIndicator size={20} /> : 'Continue'}
        </Button>
        <Gap size={8} />
        <Button disabled={busy} onPress={() => void repo.signOut()}>
          Use a different account
        </Button>
        <Gap size={16} />
        <Text variant="bodySmall" style={{ textAlign: 'center', color: colors.onSurfaceVariant, lineHeight: 18 }}>
          {`Lost your phone? Email ${supportEmail} from your account's email address. Two-step sign-in is turned off for you once we have checked it is you.`}
        </Text>
      </View>
    </ScrollView>
  );
}

/// Holds a staff app at the set-up screen while a clinic this account works
/// at requires two-step sign-in and the session has not passed it.
export function MfaRequirementGate({ children }: { children: ReactNode }) {
  const { app, repo } = usePlatform();
  const uid = useCurrentUserId();
  const qc = useQueryClient();
  const req = useQuery({
    queryKey: ['mfaRequirement', uid],
    queryFn: () => repo.fetchMfaRequirement(),
    enabled: uid != null && isStaffRole(app),
    staleTime: 60_000,
  });
  if (uid == null || !isStaffRole(app) || req.data == null) return <>{children}</>;
  if (!req.data.requiredByClinic || req.data.satisfied) return <>{children}</>;
  return (
    <AddAuthenticatorPage
      required
      close={() => {
        // Turned on: the session is now aal2, and everything else that was
        // refused meanwhile is fetched again.
        void qc.invalidateQueries();
      }}
    />
  );
}

/// Settings → Security: the account's authenticators, and the way to add or
/// remove one.
export function TwoStepCard() {
  const { colors } = useAppTheme();
  const { app, repo } = usePlatform();
  const overlay = useOverlay();
  const uid = useCurrentUserId();
  const qc = useQueryClient();
  const factors = useQuery({
    queryKey: ['authenticators', uid],
    queryFn: () => repo.fetchAuthenticators(),
    enabled: uid != null,
  });
  const list = factors.data ?? [];
  const on = list.length > 0;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['authenticators'] });

  const add = async () => {
    const added = await overlay.showPage<boolean>((close) => <AddAuthenticatorPage close={close} />);
    refresh();
    if (added) overlay.snack(on ? 'Authenticator added' : 'Two-step sign-in is on');
  };

  const remove = async (f: Authenticator) => {
    const last = list.length === 1;
    const ok = await overlay.confirm({
      title: last ? 'Turn off two-step sign-in?' : `Remove ${f.name}?`,
      message: last
        ? 'Signing in will take only your password again. Anyone who learns it could then open this account.'
        : 'Its codes stop working. Your other authenticator still does.',
      confirmLabel: last ? 'Turn off' : 'Remove',
      destructive: true,
    });
    if (!ok) return;
    try {
      await repo.removeAuthenticator(f.id);
      overlay.snack(last ? 'Two-step sign-in is off' : 'Authenticator removed');
    } catch (e) {
      overlay.snack(`Could not remove it: ${describeError(e)}`);
    } finally {
      refresh();
    }
  };

  const subtitle = factors.isLoading
    ? 'Checking…'
    : factors.error != null
      ? `Could not check: ${describeError(factors.error)}`
      : on
        ? 'On. Each sign-in also asks for a code from your authenticator app.'
        : isStaffRole(app)
          ? "Off. Strongly recommended: this account can see patients' records."
          : 'Off. Adds a code from an authenticator app to each sign-in.';

  return (
    <AppCard>
      <ListTile
        leading={<Icon name={on ? 'verified-user' : 'gpp-maybe'} color={on ? colors.primary : colors.error} />}
        title="Two-step sign-in"
        subtitle={subtitle}
        trailing={
          !on && !factors.isLoading ? (
            <Button mode="contained-tonal" onPress={() => void add()}>
              Turn on
            </Button>
          ) : undefined
        }
      />
      {on && (
        <>
          <Divider />
          {list.map((f) => (
            <ListTile
              key={f.id}
              leading={<Icon name="phonelink-lock" color={colors.onSurfaceVariant} />}
              title={f.name}
              subtitle={`Added ${f.createdAt.toLocaleDateString()}`}
              trailing={
                <IconButton icon="delete-outline" accessibilityLabel={`Remove ${f.name}`} onPress={() => void remove(f)} />
              }
            />
          ))}
          <ListTile
            leading={<Icon name="add" color={colors.primary} />}
            title="Add another authenticator"
            subtitle="A second phone, in case you lose this one"
            onPress={() => void add()}
          />
        </>
      )}
    </AppCard>
  );
}

/// Adding an authenticator: scan, then type the first code to prove it
/// works. Until that code is accepted nothing changes for the account.
///
/// [required]: shown in place of the app because the clinic requires
/// two-step sign-in — no way back, only on, or signing out.
export function AddAuthenticatorPage({ close, required = false }: { close: Close<boolean>; required?: boolean }) {
  const { colors } = useAppTheme();
  const { repo, appName } = usePlatform();
  const clinic = useRouteBrandClinic();
  const issuer = clinic?.name ?? appName;
  const setup = useQuery<AuthenticatorSetup>({
    queryKey: ['authenticatorSetup'],
    queryFn: () => repo.startAuthenticator(issuer),
    // A new secret every time the page opens, never a cached one.
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (busy || setup.data == null) return;
    const clean = cleanTotpCode(code);
    if (clean == null) {
      setError('Enter the 6-digit code the app shows now.');
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await repo.confirmAuthenticator(setup.data.factorId, clean);
      close(true);
    } catch (e) {
      setError(describeError(e));
      setCode('');
      focusFirstInvalid();
    } finally {
      setBusy(false);
    }
  };

  const step = (n: number, text: string) => (
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: 14,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.primaryContainer,
        }}
      >
        <Text style={{ fontWeight: '700', color: colors.onPrimaryContainer }}>{n}</Text>
      </View>
      <Text style={{ flex: 1, lineHeight: 20, paddingTop: 4 }}>{text}</Text>
    </View>
  );

  return (
    <Page
      title={required ? 'Set up two-step sign-in' : 'Turn on two-step sign-in'}
      maxWidth={480}
      padding={24}
      onBack={required ? undefined : () => close(false)}
      back={required ? false : undefined}
    >
      {required && (
        <Text style={{ lineHeight: 20, color: colors.onSurfaceVariant }}>
          {`${clinic?.name ?? 'Your clinic'} requires two-step sign-in for its staff, because staff accounts can see patients' records. It takes two minutes.`}
        </Text>
      )}
      {step(1, 'On your phone, install an authenticator app: Google Authenticator, Microsoft Authenticator or 2FAS are all free.')}
      {step(2, 'In the app, add an account and scan this code.')}
      <View style={{ alignItems: 'center', marginVertical: 20 }}>
        {setup.isLoading ? (
          <ActivityIndicator style={{ height: 200 }} />
        ) : setup.error != null ? (
          <Text style={{ color: colors.error, textAlign: 'center' }}>{`Could not start: ${describeError(setup.error)}`}</Text>
        ) : setup.data != null ? (
          <>
            {Platform.OS === 'web' ? (
              <View style={{ padding: 12, borderRadius: 12, backgroundColor: '#ffffff' }}>
                <Image source={{ uri: setup.data.qrCode }} style={{ width: 200, height: 200 }} accessibilityLabel="QR code to scan" />
              </View>
            ) : null}
            <Text variant="bodySmall" style={{ marginTop: 12, color: colors.onSurfaceVariant, textAlign: 'center' }}>
              Can&apos;t scan it? Choose &quot;enter a setup key&quot; in the app and type:
            </Text>
            <Text selectable style={{ marginTop: 4, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined, letterSpacing: 1 }}>
              {setup.data.secret.replace(/(.{4})/g, '$1 ').trim()}
            </Text>
          </>
        ) : null}
      </View>
      {step(3, 'Type the 6-digit code the app now shows, to check it works.')}
      <Gap size={12} />
      <TextField
        label="6-digit code"
        icon="phonelink-lock"
        value={code}
        onChangeText={(v) => {
          setCode(v);
          setError(null);
        }}
        error={error}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        maxLength={7}
        disabled={setup.data == null}
        onSubmit={confirm}
      />
      <Gap size={16} />
      <Button mode="contained" onPress={confirm} disabled={busy || setup.data == null} contentStyle={{ height: 52 }}>
        {busy ? <ActivityIndicator size={20} /> : 'Turn on'}
      </Button>
      <Gap size={16} />
      <Text variant="bodySmall" style={{ color: colors.outline, lineHeight: 18 }}>
        From now on, signing in asks for your password and then a code from this app. Keep the phone safe; if you lose it,
        email {supportEmail}. Adding a second phone as a backup saves you that.
      </Text>
      {required && (
        <Button style={{ marginTop: 16 }} onPress={() => void repo.signOut()}>
          Sign out
        </Button>
      )}
    </Page>
  );
}
