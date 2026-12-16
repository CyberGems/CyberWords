import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Copy, Redo2, Scissors, TextSelect, Trash2, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import clsx from 'clsx';
import { createHistory, isOutsideValue, recordEdit, type HistoryState } from '../lib/undoHistory';

export interface ContextMenuOption {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  shortcut?: string;
}

interface ContextMenuProps {
  position: { x: number; y: number } | null;
  options: ContextMenuOption[];
  onClose: () => void;
}

/**
 * The app's own context menu. Rendered inside the panel so it inherits the
 * active theme tokens and never falls back to the WebView's default menu.
 */
export function ContextMenu({ position, options, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  // Tagged with the position it was measured for: a stale measure never shows
  // on the next open, so the effect does not have to reset it.
  const [adjusted, setAdjusted] = useState<{
    x: number;
    y: number;
    for: ContextMenuProps['position'];
  } | null>(null);

  // Flip the menu when it would overflow the panel, which is small.
  useEffect(() => {
    if (!position) return;
    const node = menuRef.current;
    if (!node) {
      setAdjusted({ ...position, for: position });
      return;
    }
    const rect = node.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - 6;
    const maxY = window.innerHeight - rect.height - 6;
    setAdjusted({
      x: Math.max(6, Math.min(position.x, maxX)),
      y: Math.max(6, Math.min(position.y, maxY)),
      for: position,
    });
  }, [position, options.length]);

  useEffect(() => {
    if (!position) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Consume Escape so a type="search" field underneath does not also
        // run its native clear action while the menu closes.
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    // Capture phase so the panel's own Esc handler does not also fire.
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [position, onClose]);

  const visible = position && adjusted?.for === position ? adjusted : null;
  if (!position || !visible) return null;

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left: visible.x, top: visible.y }}
      role="menu"
      onContextMenu={(event) => event.preventDefault()}
    >
      {options.map((option, index) => (
        <button
          key={`${option.label}-${index}`}
          type="button"
          role="menuitem"
          className={clsx('context-menu-item', option.danger && 'is-danger')}
          disabled={option.disabled}
          onClick={() => {
            if (option.disabled) return;
            option.onClick();
            onClose();
          }}
        >
          <span className="flex h-4 w-4 items-center justify-center opacity-70">{option.icon}</span>
          <span className="truncate">{option.label}</span>
          {option.shortcut && <span className="context-menu-shortcut">{option.shortcut}</span>}
        </button>
      ))}
    </div>
  );
}

interface SelectionSnapshot {
  start: number;
  end: number;
  selected: string;
  current: string;
  // Captured when the menu opens: the menu closes after every action, so the
  // render never has to read the history ref.
  canUndo: boolean;
  canRedo: boolean;
}

type TextFieldElement = HTMLInputElement | HTMLTextAreaElement;

async function clipboardWrite(text: string) {
  try {
    await invoke('copy_to_clipboard', { text });
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

async function clipboardRead(): Promise<string> {
  try {
    return await invoke<string>('read_clipboard');
  } catch {
    return navigator.clipboard.readText();
  }
}

/**
 * Shared handler every editable text field in the app routes through.
 *
 * It gives the field its own undo/redo stack, because a controlled React
 * input loses the browser's native history the moment a keystroke is
 * intercepted. Actions that cannot apply (no history, nothing selected, an
 * empty clipboard) are disabled rather than silently doing nothing.
 */
export function useTextFieldContextMenu(
  fieldRef: React.RefObject<TextFieldElement | null>,
  value: string,
  setValue: (next: string) => void
) {
  const { t } = useTranslation();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [snapshot, setSnapshot] = useState<SelectionSnapshot | null>(null);
  const [clipboardAvailable, setClipboardAvailable] = useState(false);
  const historyRef = useRef<HistoryState>(createHistory(value));
  const clipboardTextRef = useRef<string | null>(null);

  // A value replaced from outside (a different word in the search field, a
  // settings reload) must start the stack again, or Undo would walk back into
  // text the user never typed here.
  const lastValueRef = useRef(value);
  useEffect(() => {
    if (lastValueRef.current === value) return;
    lastValueRef.current = value;
    if (isOutsideValue(historyRef.current, value)) {
      historyRef.current = createHistory(value);
    }
  }, [value]);

  const commit = useCallback(
    (next: string, record: boolean) => {
      if (record) recordEdit(historyRef.current, next);
      setValue(next);
    },
    [setValue]
  );

  const restoreSelection = useCallback(
    (start: number, end: number) => {
      requestAnimationFrame(() => {
        const element = fieldRef.current;
        if (!element) return;
        element.focus();
        try {
          element.setSelectionRange(start, end);
        } catch {
          /* some input types reject selection */
        }
      });
    },
    [fieldRef]
  );

  const replaceRange = useCallback(
    (start: number, end: number, insertion: string, current: string) => {
      const next = current.slice(0, start) + insertion + current.slice(end);
      commit(next, true);
      const caret = start + insertion.length;
      restoreSelection(caret, caret);
    },
    [commit, restoreSelection]
  );

  const handleChange = useCallback(
    (event: React.ChangeEvent<TextFieldElement>) => {
      commit(event.target.value, true);
    },
    [commit]
  );

  const onContextMenu = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const element = fieldRef.current;
      const current = element?.value ?? value;
      const start = element?.selectionStart ?? 0;
      const end = element?.selectionEnd ?? 0;
      const history = historyRef.current;
      setSnapshot({
        start,
        end,
        selected: current.slice(start, end),
        current,
        canUndo: history.index > 0,
        canRedo: history.index < history.stack.length - 1,
      });
      clipboardTextRef.current = null;
      setClipboardAvailable(false);
      setMenuPos({ x: event.clientX, y: event.clientY });
      void clipboardRead()
        .then((text) => {
          clipboardTextRef.current = text;
          setClipboardAvailable(text.length > 0);
        })
        .catch(() => {
          clipboardTextRef.current = null;
          setClipboardAvailable(false);
        });
    },
    [fieldRef, value]
  );

  const closeMenu = useCallback(() => {
    setMenuPos(null);
    setSnapshot(null);
    clipboardTextRef.current = null;
    setClipboardAvailable(false);
  }, []);

  const options: ContextMenuOption[] = (() => {
    if (!snapshot) return [];
    const { start, end, selected, current, canUndo, canRedo } = snapshot;
    const hasSelection = end > start;

    return [
      {
        label: t('contextMenu.undo'),
        icon: <Undo2 size={14} />,
        shortcut: 'Ctrl+Z',
        disabled: !canUndo,
        onClick: () => {
          if (!canUndo) return;
          const history = historyRef.current;
          history.index -= 1;
          const previous = history.stack[history.index];
          commit(previous, false);
          restoreSelection(previous.length, previous.length);
        },
      },
      {
        label: t('contextMenu.redo'),
        icon: <Redo2 size={14} />,
        shortcut: 'Ctrl+Y',
        disabled: !canRedo,
        onClick: () => {
          if (!canRedo) return;
          const history = historyRef.current;
          history.index += 1;
          const next = history.stack[history.index];
          commit(next, false);
          restoreSelection(next.length, next.length);
        },
      },
      {
        label: t('contextMenu.cut'),
        icon: <Scissors size={14} />,
        shortcut: 'Ctrl+X',
        disabled: !hasSelection,
        onClick: async () => {
          if (!hasSelection) return;
          try {
            await clipboardWrite(selected);
          } catch {
            /* still remove the text locally */
          }
          replaceRange(start, end, '', current);
        },
      },
      {
        label: t('contextMenu.copy'),
        icon: <Copy size={14} />,
        shortcut: 'Ctrl+C',
        disabled: !hasSelection,
        onClick: async () => {
          if (!hasSelection) return;
          try {
            await clipboardWrite(selected);
          } catch {
            /* ignore */
          }
        },
      },
      {
        label: t('contextMenu.paste'),
        icon: <ClipboardPaste size={14} />,
        shortcut: 'Ctrl+V',
        disabled: !clipboardAvailable,
        onClick: () => {
          const text = clipboardTextRef.current;
          if (text === null) return;
          replaceRange(start, end, text, current);
        },
      },
      {
        label: t('contextMenu.selectAll'),
        icon: <TextSelect size={14} />,
        shortcut: 'Ctrl+A',
        disabled: current.length === 0,
        onClick: () => restoreSelection(0, current.length),
      },
      {
        label: t('contextMenu.delete'),
        icon: <Trash2 size={14} />,
        danger: true,
        disabled: !hasSelection,
        onClick: () => {
          if (!hasSelection) return;
          replaceRange(start, end, '', current);
        },
      },
    ];
  })();

  return {
    menuPos,
    options,
    closeMenu,
    onContextMenu,
    handleChange,
  };
}
