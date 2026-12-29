/// Focus for dialogs, sheets and overlay pages on the web. Used by
/// modal_box.web.tsx only: native has its own.
///
/// One set of listeners serves them all, and only the topmost acts. What is
/// drawn above it (a menu it opened, a snackbar, the idle lock) comes later
/// in the document and is left alone; what is beneath comes earlier and is
/// out of bounds.
export type Modal = {
  box: HTMLElement;
  /// Where the focus goes back to, best first.
  openers: Element[];
  /// What had the focus last inside the box.
  last: HTMLElement | null;
  /// The fields someone typed in, also those of an earlier step of the box.
  typedIn: Set<HTMLInputElement | HTMLTextAreaElement>;
  onEscape?: () => void;
};

const stack: Modal[] = [];
let nextTitle = 1;

/// Who would get the focus back if a modal opened now: what has it, then
/// those the modal already open would give it to, as what has it may be gone
/// by then (a menu item, a button of the dialog before).
export function openersNow(): Element[] {
  const active = document.activeElement;
  return [...(active == null || active === document.body ? [] : [active]), ...(stack.at(-1)?.openers ?? [])];
}

/// Turns [box] into the topmost modal. Answers it and how to close it.
export function openModal(box: HTMLElement, openers: Element[]): [Modal, () => void] {
  const modal: Modal = { box, openers, last: null, typedIn: new Set() };
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  // Paper makes the whole dialog a live region: every change in it would be
  // read out. Opening it moves the focus there, which says enough.
  box.removeAttribute('aria-live');
  // Focusable by script only, for a dialog with no field to start in.
  box.tabIndex = -1;
  box.style.outline = 'none';
  nameByTitle(box);
  // A title can come late, after what it names has loaded.
  const titles = new MutationObserver(() => nameByTitle(box));
  titles.observe(box, { childList: true, subtree: true });

  if (stack.length === 0) {
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('input', onInput, { capture: true });
    // On the way down: React Native Web's text fields keep keys to themselves.
    document.addEventListener('keydown', onKeyDown, { capture: true });
  }
  stack.push(modal);
  // Not over a field that took the focus by itself, nor over the idle lock.
  if (box.contains(document.activeElement)) modal.last = document.activeElement as HTMLElement;
  else if (!isLocked(box)) box.focus({ preventScroll: true });

  const close = () => {
    titles.disconnect();
    stack.splice(stack.indexOf(modal), 1);
    if (stack.length === 0) {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('input', onInput, { capture: true });
      document.removeEventListener('keydown', onKeyDown, { capture: true });
    }
    const active = document.activeElement;
    if (active !== document.body && active != null && !box.contains(active)) return;
    // Once it is gone, unless something else took the focus meanwhile.
    setTimeout(() => {
      if (document.activeElement != null && document.activeElement !== document.body) return;
      const back = openers.find((e): e is HTMLElement => e instanceof HTMLElement && isReachable(e));
      back?.focus({ preventScroll: true });
    }, 0);
  };
  return [modal, close];
}

/// Beneath the idle lock, which makes everything under it inert.
const isLocked = (box: HTMLElement) => box.closest('[inert]') != null;

const isReachable = (e: HTMLElement) => e.isConnected && e.getClientRects().length > 0 && e.closest('[inert]') == null;

function nameByTitle(box: HTMLElement) {
  const by = box.getAttribute('aria-labelledby');
  if (by != null && box.contains(document.getElementById(by))) return;
  const title = box.querySelector('h1, h2, h3');
  if (title == null) {
    box.removeAttribute('aria-labelledby');
    return;
  }
  if (title.id === '') title.id = `dialog-title-${nextTitle++}`;
  box.setAttribute('aria-labelledby', title.id);
}

function onFocusIn(e: FocusEvent) {
  const top = stack.at(-1);
  if (top == null || !(e.target instanceof HTMLElement) || isLocked(top.box)) return;
  if (top.box.contains(e.target)) {
    top.last = e.target;
    return;
  }
  if (top.box.compareDocumentPosition(e.target) & Node.DOCUMENT_POSITION_FOLLOWING) return;
  // A menu that opened the dialog gives the focus back to its own button as
  // it closes. That button is where the dialog should give it back to.
  top.openers.push(e.target);
  const back = top.last != null && isReachable(top.last) ? top.last : top.box;
  back.focus({ preventScroll: true });
}

function onInput(e: Event) {
  const top = stack.at(-1);
  const field = e.target;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  if (top?.box.contains(field)) top.typedIn.add(field);
}

/// Escape is easily pressed by habit, so it never throws away typed text, such
/// as the notes of a visit. The box's own buttons still close it.
const holdsTypedText = (modal: Modal) => Array.from(modal.typedIn).some((f) => f.value.trim() !== '');

function onKeyDown(e: KeyboardEvent) {
  const top = stack.at(-1);
  if (top == null || (e.key !== 'Escape' && e.key !== 'Tab') || e.isComposing || isLocked(top.box)) return;
  const active = document.activeElement;
  const lost = active == null || active === document.body;
  // In a menu above the dialog, which has keys of its own.
  if (!lost && !top.box.contains(active)) return;
  // Date and time fields move between their parts with Tab, and like selects
  // close their own pop-up with Escape.
  const hasPopUp = active instanceof HTMLSelectElement;
  const hasParts = active instanceof HTMLInputElement && ['date', 'time', 'datetime-local', 'month'].includes(active.type);

  if (e.key === 'Escape') {
    if (e.repeat || hasPopUp || hasParts || top.onEscape == null || holdsTypedText(top)) return;
    e.preventDefault();
    top.onEscape();
    return;
  }
  if (hasParts || e.ctrlKey || e.altKey || e.metaKey) return;
  const stops = Array.from(
    top.box.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, iframe, [tabindex]'),
  ).filter((s) => s.tabIndex >= 0 && !s.matches(':disabled') && s.getClientRects().length > 0);
  const first = stops[0];
  const end = stops.at(-1);
  if (first == null || end == null) {
    e.preventDefault();
    return;
  }
  // Round again, rather than out into the page beneath.
  if (e.shiftKey ? lost || active === top.box || active === first : lost || active === end) {
    e.preventDefault();
    (e.shiftKey ? end : first).focus();
  }
}
