import { createElement, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { useAppTheme } from '../theme/clinic_theme';
import { Icon } from '../ui/icon';
import { HumanCheckController } from './human_check_controller';

const scriptUrl = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type TurnstileApi = {
  render(container: HTMLElement, options: Record<string, unknown>): string | undefined;
  reset(id: string): void;
  remove(id: string): void;
};

/// The Turnstile script, loaded once per page and only when a screen asks
/// for it, so signed-in pages never fetch it.
let loading: Promise<TurnstileApi> | null = null;

function turnstileApi(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.onload = () => resolve((window as unknown as { turnstile: TurnstileApi }).turnstile);
    script.onerror = () => {
      loading = null; // let the next widget try again
      reject(
        new Error(
          'The security check could not load. Check your connection, or allow challenges.cloudflare.com if a content blocker is on.',
        ),
      );
    };
    document.head.append(script);
  });
  return loading;
}

/// One controller per form, for its lifetime.
export function useHumanCheck(): HumanCheckController {
  const ref = useRef<HumanCheckController | null>(null);
  ref.current ??= new HumanCheckController();
  return ref.current;
}

/// Where a controller's Turnstile widget sits in a form.
///
/// The check runs unseen, and Cloudflare's own box appears only when it wants
/// a click. [alwaysVisible] adds a line saying how the check stands, which
/// does not flicker while a later token is fetched. Without it sign-in stays
/// quiet until someone gets the password wrong a few times.
export function HumanCheck({
  controller,
  action,
  alwaysVisible = true,
}: {
  controller: HumanCheckController;
  /// Shows up in Cloudflare's analytics: `sign-in`, `sign-up`, `reset`.
  /// Fixed for the widget's life: changing it would run the check again.
  action: string;
  alwaysVisible?: boolean;
}) {
  const { colors, dark } = useAppTheme();
  const host = useRef<HTMLDivElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [firstAction] = useState(action);
  const state = useSyncExternalStore(controller.subscribe, () => controller.state);

  useEffect(() => {
    if (!controller.enabled || host.current == null) return;
    const container = host.current;
    let id: string | undefined;
    let api: TurnstileApi | null = null;
    let removed = false;
    const reset = () => {
      if (id != null) api?.reset(id);
    };
    controller.attach(reset);
    turnstileApi()
      .then((t) => {
        if (removed) return;
        api = t;
        id = t.render(container, {
          sitekey: controller.siteKey,
          action: firstAction,
          theme: dark ? 'dark' : 'light',
          // Hidden until Cloudflare actually needs a click.
          appearance: 'interaction-only',
          size: 'flexible',
          // Fetched when the form is next sent, not every few minutes.
          'refresh-expired': 'manual',
          callback: (token: string) => !removed && controller.gotToken(token),
          'expired-callback': () => !removed && controller.lostToken(),
          'error-callback': (code?: unknown) => {
            if (!removed) {
              controller.failed(`The security check could not finish${code == null ? '' : ` (${String(code)})`}.`);
            }
          },
          'before-interactive-callback': () => !removed && controller.setInteractive(true),
          'after-interactive-callback': () => !removed && controller.setInteractive(false),
        });
      })
      .catch((e: Error) => !removed && controller.failed(e.message));
    return () => {
      removed = true;
      controller.detach(reset);
      if (id != null) api?.remove(id);
      container.innerHTML = '';
    };
  }, [controller, firstAction, dark, attempt]);

  if (!controller.enabled) return null;
  const shown = state.interactive;
  return (
    <View>
      {/* Kept on the page at 1px while hidden: the check still has to run. */}
      <View style={{ marginTop: shown ? 16 : 0, height: shown ? 65 : 1, overflow: 'hidden' }}>
        {createElement('div', { ref: host, style: { width: '100%', height: '100%' } })}
      </View>
      {alwaysVisible && !state.interactive && state.error == null && (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 16, gap: 8 }}>
          <Icon name="shield" size={18} color={state.passed ? colors.primary : colors.onSurfaceVariant} />
          <Text role="status" style={{ flex: 1, color: colors.onSurfaceVariant, fontSize: 13 }}>
            {state.passed ? 'Security check passed' : 'Running a quick security check…'}
          </Text>
        </View>
      )}
      {state.error != null && (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 8 }}>
          <Icon name="shield" size={18} color={colors.error} />
          <Text role="alert" style={{ flex: 1, color: colors.error, fontSize: 13 }}>{state.error}</Text>
          <Button onPress={() => setAttempt((a) => a + 1)}>Retry</Button>
        </View>
      )}
    </View>
  );
}
