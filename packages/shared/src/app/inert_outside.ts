/// Web only: makes everything on the page except [element] unreachable, by
/// keyboard, pointer and screen reader alike, and returns the undo.
///
/// Covering a screen hides it from sight only: Tab still walks into the
/// buttons and fields beneath. So every neighbour of the element, and of each
/// of its ancestors, gets `inert`, including any that appear later (a dialog
/// that was still opening). The undo touches only what this call changed.
export function inertOutside(element: HTMLElement): () => void {
  const changed = new Set<HTMLElement>();
  const apply = () => {
    let inside: HTMLElement = element;
    while (inside !== document.body && inside.parentElement) {
      for (const node of Array.from(inside.parentElement.children)) {
        if (node === inside || !(node instanceof HTMLElement) || node.hasAttribute('inert')) continue;
        node.setAttribute('inert', '');
        changed.add(node);
      }
      inside = inside.parentElement;
    }
  };

  const before = document.activeElement;
  apply();
  if (before instanceof HTMLElement && !element.contains(before)) before.blur();

  const observer = new MutationObserver(apply);
  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
    for (const node of changed) node.removeAttribute('inert');
    if (before instanceof HTMLElement && before.isConnected) before.focus();
  };
}
