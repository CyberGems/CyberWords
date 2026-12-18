import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

interface DialogFocusTrapOptions {
  /** Element that takes focus when the dialog opens, instead of the first control. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Focus target used when the element that opened the dialog no longer exists. */
  restoreFallback?: RefObject<HTMLElement | null>;
}

function focusableControls(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (control) =>
      !control.closest('[inert]') &&
      control.getAttribute('tabindex') !== '-1' &&
      control.getClientRects().length > 0
  );
}

/**
 * Shared modal focus management for CyberWords dialogs.
 *
 * Captures the opener during the first render, before React can apply an
 * autofocus inside the dialog, moves focus into the dialog, keeps Tab and
 * Shift+Tab cycling inside it, and restores focus to the opener when the
 * dialog closes. The capture point matters: a passive or layout effect would
 * see a field inside the dialog and restore to a node that is gone on close.
 */
export function useDialogFocusTrap(
  dialogRef: RefObject<HTMLElement | null>,
  { initialFocus, restoreFallback }: DialogFocusTrapOptions = {}
): void {
  const [opener] = useState<HTMLElement | null>(() => {
    if (typeof document === 'undefined') return null;
    return document.activeElement instanceof HTMLElement ? document.activeElement : null;
  });

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
    if (dialog.contains(document.activeElement)) return;
    const target = initialFocus?.current ?? focusableControls(dialog)[0] ?? dialog;
    target.focus({ preventScroll: true });
  }, [dialogRef, initialFocus]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const controls = focusableControls(dialog);
      if (controls.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const first = controls[0];
      const last = controls[controls.length - 1];
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const index = active ? controls.indexOf(active) : -1;
      if (event.shiftKey) {
        if (index <= 0) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (index === -1 || index === controls.length - 1) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    // Keep stray focus inside the modal: a click or a delayed focus target
    // behind the veil must not pull the keyboard out of the dialog.
    const onFocusIn = (event: FocusEvent) => {
      if (dialog.contains(event.target as Node)) return;
      const target = focusableControls(dialog)[0] ?? dialog;
      target.focus({ preventScroll: true });
    };

    const fallback = restoreFallback?.current ?? null;
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      const target = opener && opener.isConnected && !dialog.contains(opener) ? opener : fallback;
      if (target && target.isConnected) target.focus({ preventScroll: true });
    };
  }, [dialogRef, opener, restoreFallback]);
}
