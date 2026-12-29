import type { ReactNode } from 'react';

/// Native: nothing to add. Paper gives its chips and segmented buttons an
/// accessibilityState, which Android and iOS read. The web needs help: see
/// pressed_state.web.tsx.
export function PressedState({ children }: { pressed: readonly boolean[]; label?: string; children: ReactNode }) {
  return <>{children}</>;
}
