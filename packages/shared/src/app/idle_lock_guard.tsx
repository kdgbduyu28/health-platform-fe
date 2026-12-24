import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Portal, Text } from 'react-native-paper';

import { isFullySignedIn } from '../auth/mfa';
import { isStaffRole } from '../models/app_role';
import { useRouteBrandClinic } from '../queries/clinic';
import { StaffPinUnlock } from '../screens/staff_pin';
import { idleTickMs, idleVerdict } from '../state/idle_lock';
import { useAuthState, useCurrentUser, useCurrentUserId, useKiosk, usePasswordResetInProgress, usePlatform } from '../state/platform';
import { preferences, usePreference } from '../state/preferences';
import { ClinicMark } from '../theme/brand';
import { useAppTheme } from '../theme/clinic_theme';
import { inertOutside } from './inert_outside';
import { headingLevel } from '../ui/heading';

/// Locks a staff app nobody has used for a while (see state/idle_lock), and
/// signs it out after much longer. Wraps everything the app draws; the lock
/// screen sits above every dialog and sheet, which stay open beneath it so
/// unlocking loses nothing.
///
/// Not in the patient app (a patient's own phone), not while the tablet is
/// handed to a patient (the staff PIN already guards that), and not on the
/// sign-in screens.
export function IdleLockGuard({ children }: { children: ReactNode }) {
  const { app, repo } = usePlatform();
  const auth = useAuthState();
  const resetting = usePasswordResetInProgress();
  const kiosk = useKiosk();
  const minutes = usePreference((p) => p.idleLockMinutes);
  const signedIn = isFullySignedIn(auth, resetting);
  const watching = isStaffRole(app) && signedIn && kiosk == null;

  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false);
  lockedRef.current = locked;
  const lastWrite = useRef(0);

  /// Someone used the app. Written down at most once per tick.
  const touch = useCallback(() => {
    if (lockedRef.current) return;
    const now = Date.now();
    if (now - lastWrite.current < idleTickMs) return;
    lastWrite.current = now;
    preferences.setLastActivity(app, now);
  }, [app]);

  // On the web: any key, click, scroll or pointer movement, anywhere —
  // dialogs included, which draw outside this view.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'];
    for (const e of events) window.addEventListener(e, touch, { passive: true, capture: true });
    return () => {
      for (const e of events) window.removeEventListener(e, touch, { capture: true });
    };
  }, [touch]);

  useEffect(() => {
    if (!watching) {
      setLocked(false);
      return;
    }
    if (preferences.lastActivity(app) == null) preferences.setLastActivity(app, Date.now());
    const check = () => {
      const verdict = idleVerdict(Date.now(), preferences.lastActivity(app), minutes);
      if (verdict === 'signOut') void repo.signOut();
      else if (verdict === 'lock') setLocked(true);
    };
    // At once too: opening the app after a long absence must not show a
    // single frame of records.
    check();
    const timer = setInterval(check, idleTickMs);
    // A tab in the background, or a phone asleep, runs its timers late.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [watching, minutes, app, repo]);

  const unlock = useCallback(() => {
    const now = Date.now();
    lastWrite.current = now;
    preferences.setLastActivity(app, now);
    setLocked(false);
  }, [app]);

  return (
    <View
      style={{ flex: 1 }}
      // On Android, where there is no window to listen to: every touch
      // passes through here first. Never claims it.
      onStartShouldSetResponderCapture={() => {
        touch();
        return false;
      }}
    >
      {children}
      {watching && locked && (
        <Portal>
          <IdleLockScreen onUnlocked={unlock} />
        </Portal>
      )}
    </View>
  );
}

function IdleLockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const { colors } = useAppTheme();
  const { repo } = usePlatform();
  const clinic = useRouteBrandClinic();
  const email = useCurrentUser()?.email ?? 'You';
  const uid = useCurrentUserId();
  const hasPin = useQuery({
    queryKey: ['hasStaffPin', uid],
    queryFn: () => repo.hasStaffPin(),
    enabled: uid != null,
  });

  // The records beneath are still on the page, so take them out of reach of
  // the keyboard and screen readers too, not only out of sight.
  const screen = useRef<View>(null);
  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || !screen.current) return;
    const lock = screen.current as unknown as HTMLElement;
    const undo = inertOutside(lock);
    // Into the lock, so a screen reader says what happened. Unlocking puts
    // the focus back where it was.
    lock.tabIndex = -1;
    lock.style.outline = 'none';
    lock.focus({ preventScroll: true });
    return undo;
  }, []);

  return (
    <View
      ref={screen}
      accessibilityViewIsModal
      // The web ignores the line above, so say it in ARIA as well.
      role="dialog"
      aria-modal
      aria-label="Locked"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]}
    >
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}>
        <View style={{ width: '100%', maxWidth: 420, alignSelf: 'center', alignItems: 'center' }}>
          <ClinicMark clinic={clinic} size={64} />
          <Text {...headingLevel(1)} variant="headlineSmall" style={{ marginTop: 20, fontWeight: '700', textAlign: 'center' }}>
            Locked
          </Text>
          <Text style={{ marginTop: 8, marginBottom: 24, textAlign: 'center', color: colors.onSurfaceVariant, lineHeight: 20 }}>
            {`Nobody has used this screen for a while, so patient records are hidden. ${email} is still signed in.`}
          </Text>
          {hasPin.data === true ? (
            <StaffPinUnlock onUnlocked={onUnlocked} />
          ) : hasPin.isLoading ? (
            <ActivityIndicator />
          ) : (
            <Text style={{ textAlign: 'center', color: colors.onSurfaceVariant, lineHeight: 20 }}>
              This account has no staff PIN, so sign in again to carry on. Set one in Settings to unlock with four digits next
              time.
            </Text>
          )}
          <View style={{ height: 16 }} />
          <Button
            mode={hasPin.data === true ? 'text' : 'contained'}
            onPress={() => void repo.signOut()}
            contentStyle={{ height: 48 }}
          >
            {hasPin.data === true ? 'Not you? Sign out' : 'Sign in again'}
          </Button>
        </View>
      </ScrollView>
    </View>
  );
}
