/// After a form was sent back with mistakes: puts the keyboard, and with it
/// the screen reader and the scroll position, on the first field that is
/// wrong. Call it once the errors are set; it waits for them to be drawn.
///
/// Finds fields marked by fieldAria, and groups of choices marked
/// `data-invalid`, whose first button it takes.
export function focusFirstInvalid(): void {
  // Longer than nothing: React Native Web lets go of the field Enter was
  // pressed in a moment after the submit handler has run.
  setTimeout(() => {
    // An open dialog's own form, not the page's beneath it.
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).filter((d) => !d.closest('[inert]'));
    const form = dialogs.at(-1) ?? document;
    for (const wrong of Array.from(form.querySelectorAll<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]'))) {
      // Drawn at all: pages further back in the stack are still in the document.
      if (wrong.getClientRects().length === 0) continue;
      const field = wrong.dataset.invalid === 'true' ? wrong.querySelector<HTMLElement>('button, [role="checkbox"]') : wrong;
      if (field == null) continue;
      field.focus();
      return;
    }
  }, 50);
}
