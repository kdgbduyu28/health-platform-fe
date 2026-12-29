import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { View } from 'react-native';

/// Marks the buttons inside [children], in order, as pressed or not
/// (`aria-pressed`), so a screen reader hears what the colour shows.
///
/// Paper says which chip or segment is chosen in `accessibilityState`, which
/// React Native Web drops, and has no way to hand its inner button anything
/// else. So the attribute is set on the page itself. React never sees it, and
/// so never takes it off.
///
/// [label] names the buttons as a group: "Theme" for Auto, Light, Dark.
///
/// The box around them is `display: contents`: it takes no part in the
/// layout, which stays as it was without it.
export function PressedState({ pressed, label, children }: { pressed: readonly boolean[]; label?: string; children: ReactNode }) {
  const box = useRef<View>(null);
  // After every render: which are pressed, and how many there are, may change.
  useLayoutEffect(() => {
    const buttons = (box.current as unknown as HTMLElement | null)?.querySelectorAll('button');
    pressed.forEach((on, i) => buttons?.[i]?.setAttribute('aria-pressed', String(on)));
  });
  return (
    <View ref={box} role={label == null ? undefined : 'group'} aria-label={label} style={{ display: 'contents' }}>
      {children}
    </View>
  );
}
