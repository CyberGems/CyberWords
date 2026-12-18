import { useEffect, useRef } from 'react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';

interface ConfirmDialogProps {
  /** Message to show; the buttons carry their own labels. */
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Styles the confirm button as a destructive action. */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * The panel's own confirmation dialog.
 *
 * `window.confirm` renders the WebView's native dialog: it ignores the app
 * theme, its buttons follow the browser language rather than the interface
 * language, and on Windows it is drawn outside the borderless card. This is a
 * small in-panel replacement, so a confirmation looks like the rest of the app
 * in every theme.
 *
 * Escape cancels. Focus starts on the confirm button, Tab and Shift+Tab stay
 * inside the card, and closing restores focus to the control that opened it.
 */
export function ConfirmDialog({
  message,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(dialogRef, { initialFocus: confirmRef });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Capture phase: the panel's own Escape handler would otherwise also run
      // and close the whole surface behind the dialog.
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel]);

  return (
    <div
      className="confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        // Only a click on the backdrop itself cancels; a click inside the card
        // must not dismiss it.
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className="confirm-card"
        role="alertdialog"
        aria-modal="true"
        aria-label={message}
      >
        <p className="text-[13px] leading-snug text-foreground">{message}</p>
        <div className="mt-3 flex items-center justify-end gap-2">
          <button type="button" className="update-secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={danger ? 'update-primary is-danger' : 'update-primary'}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
