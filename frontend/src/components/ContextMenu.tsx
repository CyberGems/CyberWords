import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Copy, Redo2, Scissors, TextSelect, Trash2, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import clsx from 'clsx';
import { createHistory, isOutsideValue, recordEdit, type HistoryState } from '../lib/undoHistory';
import { isTabKey, menuNavigationAction, menuNavigationIndex } from '../lib/menuKeyboard';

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

  const visible = position && adjusted?.for === position ? adjusted : null;

  // Moving focus into the menu on open makes it usable from the keyboard: the
  // first enabled item owns the focus, the arrow keys move it and Escape
  // restores it to the field in the hook's closeMenu. The clipboard probe is
  // asynchronous, so the menu can render once with every action disabled and
  // enable Paste a moment later; re-run when options change unless a menu item
  // already owns focus, so navigation is never stolen mid-use.
  useEffect(() => {
    if (!visible) return;
    const menu = menuRef.current;
    if (!menu || menu.contains(document.activeElement)) return;
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
    );
    items[0]?.focus();
  }, [visible, options]);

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

  const moveFocus = (action: ReturnType<typeof menuNavigationAction>) => {
    if (!action) return;
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []
    );
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = menuNavigationIndex(action, current, items.length);
    items[next]?.focus();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (isTabKey(event.key)) {
      // The menu is a transient surface: leave to the field that opened it
      // instead of walking through menu items with Tab.
      event.preventDefault();
      onClose();
      return;
    }
    const action = menuNavigationAction(event.key);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    moveFocus(action);
  };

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

  if (!position || !visible) return null;

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left: visible.x, top: visible.y }}
      role="menu"
      aria-orientation="vertical"
      onKeyDown={onMenuKeyDown}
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

  const selectionNow = useCallback(() => {
    const element = fieldRef.current;
    const current = element?.value ?? value;
    const start = element?.selectionStart ?? 0;
    const end = element?.selectionEnd ?? 0;
    return { current, start, end, selected: current.slice(start, end) };
  }, [fieldRef, value]);

  const undo = useCallback(() => {
    const history = historyRef.current;
    if (history.index <= 0) return;
    history.index -= 1;
    const previous = history.stack[history.index];
    commit(previous, false);
    restoreSelection(previous.length, previous.length);
  }, [commit, restoreSelection]);

  const redo = useCallback(() => {
    const history = historyRef.current;
    if (history.index >= history.stack.length - 1) return;
    history.index += 1;
    const next = history.stack[history.index];
    commit(next, false);
    restoreSelection(next.length, next.length);
  }, [commit, restoreSelection]);

  const cutRange = useCallback(
    (start: number, end: number, selected: string, current: string) => {
      if (end <= start) return;
      // Copy first, then remove: a clipboard failure still cuts locally, the
      // same behaviour the menu action has always had.
      void clipboardWrite(selected).catch(() => {});
      replaceRange(start, end, '', current);
    },
    [replaceRange]
  );

  const copyRange = useCallback((selected: string) => {
    if (!selected) return;
    void clipboardWrite(selected).catch(() => {});
  }, []);

  const selectRange = useCallback(
    (current: string) => {
      if (current.length === 0) return;
      restoreSelection(0, current.length);
    },
    [restoreSelection]
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<TextFieldElement>) => {
      if (!event.ctrlKey) return;
      if (event.altKey) return;
      if (event.shiftKey) return;
      const selection = selectionNow();
      if (event.ctrlKey && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'x') {
        event.preventDefault();
        cutRange(selection.start, selection.end, selection.selected, selection.current);
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        copyRange(selection.selected);
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        void clipboardRead()
          .then((text) => {
            if (text.length === 0) return;
            replaceRange(selection.start, selection.end, text, selection.current);
          })
          .catch(() => {});
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        selectRange(selection.current);
      }
    },
    [copyRange, cutRange, redo, replaceRange, selectRange, selectionNow, undo]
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
    fieldRef.current?.focus({ preventScroll: true });
  }, [fieldRef]);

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
        onClick: undo,
      },
      {
        label: t('contextMenu.redo'),
        icon: <Redo2 size={14} />,
        shortcut: 'Ctrl+Y',
        disabled: !canRedo,
        onClick: redo,
      },
      {
        label: t('contextMenu.cut'),
        icon: <Scissors size={14} />,
        shortcut: 'Ctrl+X',
        disabled: !hasSelection,
        onClick: () => cutRange(start, end, selected, current),
      },
      {
        label: t('contextMenu.copy'),
        icon: <Copy size={14} />,
        shortcut: 'Ctrl+C',
        disabled: !hasSelection,
        onClick: () => copyRange(selected),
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
        onClick: () => selectRange(current),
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
    handleKeyDown,
  };
}
