import type { ComponentProps } from 'react';
import { Dialog } from 'react-native-paper';

/// Spread on a Text to make it a heading, so a screen reader can list the
/// headings and jump between them. It changes nothing that shows.
///
/// 1 is what the whole screen is, once per screen: [Page] does it for a plain
/// title. 2 is a section of it, or the title of a dialog or sheet (which is
/// also what names it, see ModalBox); 3 is a part of a section.
export function headingLevel(level: 1 | 2 | 3) {
  return { role: 'heading' as const, 'aria-level': level };
}

/// A dialog's title. Paper's own is a heading with no level, which the web
/// takes for the title of the whole page.
export function DialogTitle(props: ComponentProps<typeof Dialog.Title>) {
  return <Dialog.Title {...{ 'aria-level': 2 }} {...props} />;
}
