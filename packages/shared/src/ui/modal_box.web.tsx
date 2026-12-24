import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { type Modal, openModal, openersNow } from './modal_focus';

/// Makes the one element inside it a modal dialog to the keyboard and to
/// screen readers: it says it is one, is named by its first heading, takes
/// the focus when it opens, keeps it, and gives it back when it closes.
/// [label] names it if it has no heading.
///
/// [onEscape] is what the Escape key does. Leave it out for whatever may not
/// be dismissed.
export function ModalBox({ children, label, onEscape }: { children: ReactNode; label?: string; onEscape?: () => void }) {
  const wrapper = useRef<View>(null);
  // Before anything inside is drawn: an autoFocus field takes the focus
  // earlier than any effect here could look.
  const [openers] = useState(openersNow);
  const modal = useRef<Modal | null>(null);

  useLayoutEffect(() => {
    const box = (wrapper.current as unknown as HTMLElement | null)?.firstElementChild;
    if (!(box instanceof HTMLElement)) return;
    if (label != null) box.setAttribute('aria-label', label);
    const [opened, close] = openModal(box, openers);
    modal.current = opened;
    return close;
  }, [openers, label]);

  // The latest one each time, without opening the dialog again for it.
  useLayoutEffect(() => {
    if (modal.current) modal.current.onEscape = onEscape;
  });

  // Takes no part in the layout: its child sits where it would have sat.
  return (
    <View ref={wrapper} style={{ display: 'contents' }}>
      {children}
    </View>
  );
}
