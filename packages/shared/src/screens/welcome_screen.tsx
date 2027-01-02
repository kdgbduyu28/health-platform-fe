import { usePathname } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { type AppRole, roleDisplayName } from '../models/app_role';
import { useMyClinics, useMyMemberships, useMyProfile, useMyStaffRequests, useRouteBrandClinic, useRouteClinicSlug } from '../queries/clinic';
import { useCurrentUser, useKiosk, usePasswordResetInProgress, usePlatform } from '../state/platform';
import { useStore } from '../state/store';
import { ClinicMark } from '../theme/brand';
import { useAppTheme } from '../theme/clinic_theme';
import { headingLevel } from '../ui/heading';
import { Icon } from '../ui/icon';
import { Gap } from '../ui/kit';

/// Shows WelcomeScreen over the page a fresh sign-in leads to, until they
/// press Continue (see Platform.justSignedIn).
///
/// The page itself stays in place underneath, hidden: the router has to keep
/// running to take them there, and it can load meanwhile.
export function WelcomeGate({ children }: { children: ReactNode }) {
  const { justSignedIn } = usePlatform();
  const fresh = useStore(justSignedIn);
  const user = useCurrentUser();
  const resetting = usePasswordResetInProgress();
  const kiosk = useKiosk();
  // Not over the policies, which open from the sign-in screens, nor over the
  // clinic's QR form, which can create an account on its last page.
  const elsewhere = /^\/(privacy|terms)$|^\/[^/]+\/form\//.test(usePathname());
  const showing = fresh && user != null && !resetting && kiosk == null && !elsewhere;
  return (
    <>
      <View style={{ flex: 1, display: showing ? 'none' : 'flex' }}>{children}</View>
      {showing && <WelcomeScreen onContinue={() => justSignedIn.set(false)} />}
    </>
  );
}

function WelcomeScreen({ onContinue }: { onContinue: () => void }) {
  const { colors } = useAppTheme();
  const { app } = usePlatform();
  const brand = useRouteBrandClinic();
  const slug = useRouteClinicSlug();
  const user = useCurrentUser();
  const profile = useMyProfile().value ?? null;
  const clinics = useMyClinics();
  const here = clinics.value?.find((c) => c.slug === slug) ?? null;
  // Their role there, not the app's name: admins use the front desk app too.
  const role = useMyMemberships().value?.find((m) => m.clinicId === here?.id)?.role;
  const waiting = (useMyStaffRequests().value ?? []).some((r) => r.status === 'pending');

  const fullName = profile?.fullName || (user?.user_metadata?.full_name as string | undefined) || null;
  const body =
    here != null
      ? `${roleDisplayName(app === 'patient' ? app : (role ?? app))} at ${here.name}`
      : // Could not be told (offline, say): the page behind explains.
        clinics.hasValue
        ? nextStep(app, waiting)
        : null;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
    >
      <View style={{ width: '100%', maxWidth: 420, alignSelf: 'center' }}>
        <View style={{ alignItems: 'center' }}>
          <ClinicMark clinic={brand} size={72} />
        </View>
        <Gap size={24} />
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
          <Icon name="check-circle-outline" size={28} color={colors.primary} />
          <Text {...headingLevel(1)} variant="headlineSmall" style={{ fontWeight: '700' }}>
            You&apos;re signed in
          </Text>
        </View>
        <Gap size={16} />
        {fullName != null && (
          <Text variant="titleMedium" style={{ textAlign: 'center', fontWeight: '600' }}>
            {fullName}
          </Text>
        )}
        {user?.email != null && <Text style={{ textAlign: 'center', color: colors.onSurfaceVariant }}>{user.email}</Text>}
        {body != null && <Text style={{ marginTop: 12, textAlign: 'center', color: colors.onSurfaceVariant, lineHeight: 20 }}>{body}</Text>}
        <Gap size={28} />
        <Button mode="contained" onPress={onContinue} contentStyle={{ height: 52 }}>
          Continue
        </Button>
      </View>
    </ScrollView>
  );
}

/// What an account that is not at this clinic yet does next.
function nextStep(app: AppRole, waiting: boolean): string {
  switch (app) {
    case 'patient':
      return 'Next, join your clinic with the code it gave you.';
    case 'doctor':
    case 'assistant':
      return waiting
        ? "Your request to join is waiting for the clinic's admin to approve it."
        : "Next, enter the staff code your clinic's admin gave you.";
    case 'admin':
      return "Next, ask the clinic's administrator to add this account.";
  }
}
