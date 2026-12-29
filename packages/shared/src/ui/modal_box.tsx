import type { ReactNode } from 'react';

/// Native: nothing to add. See modal_box.web.tsx.
export function ModalBox({ children }: { children: ReactNode; label?: string; onEscape?: () => void }) {
  return <>{children}</>;
}
