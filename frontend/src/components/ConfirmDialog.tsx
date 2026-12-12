import { useEffect, useRef } from 'react';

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
 * Escape cancels. The dialog is modal in the sense that it takes focus when it
 * opens; the panel stays a single surface, so there is no focus trap to build.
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

  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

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
      <div className="confirm-card" role="alertdialog" aria-modal="true" aria-label={message}>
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
