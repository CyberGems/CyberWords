import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, HelpCircle, Info, Keyboard, Pin } from 'lucide-react';
import { TITLEBAR_HOTKEYS } from '../lib/hotkeys';
import {
  isTabKey,
  menuNavigationAction,
  menuNavigationIndex,
  type MenuNavigationAction,
} from '../lib/menuKeyboard';
import { Tooltip } from './Tooltip';

interface HelpMenuProps {
  onOpenShortcuts: () => void;
  onShowOnboarding: () => void;
  onShowTrayPin: () => void;
  onShowAbout: () => void;
}

/**
 * The panel header's Help menu. It is a real menu button with arrow-key
 * navigation, so keyboard users can open it with Enter, Space or either arrow
 * and reach every entry. Activating an entry moves focus to the trigger before
 * the menu unmounts, which keeps the shortcuts sheet's focus restore pointed
 * at a control that is still in the document.
 */
export function HelpMenu({
  onOpenShortcuts,
  onShowOnboarding,
  onShowTrayPin,
  onShowAbout,
}: HelpMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<'first' | 'last'>('first');
  const menuId = useId();

  const getTrigger = () =>
    wrapperRef.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]') ?? null;
  const getItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  const openMenu = (focus: 'first' | 'last') => {
    pendingFocusRef.current = focus;
    setOpen(true);
  };

  const closeMenu = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) getTrigger()?.focus();
  };

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const items = Array.from(
      menuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    );
    if (items.length === 0) return;
    const target = pendingFocusRef.current === 'last' ? items[items.length - 1] : items[0];
    pendingFocusRef.current = 'first';
    target.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (wrapperRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const moveFocus = (action: MenuNavigationAction) => {
    const items = getItems();
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = menuNavigationIndex(action, current, items.length);
    items[next]?.focus();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (isTabKey(event.key)) {
      // The menu unmounts; park focus on the trigger so the browser's default
      // Tab moves from a real control instead of dropping focus to <body>.
      closeMenu();
      return;
    }
    const action = menuNavigationAction(event.key);
    if (!action) return;
    event.preventDefault();
    moveFocus(action);
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const action = menuNavigationAction(event.key);
    if (action === 'next' || action === 'previous') {
      event.preventDefault();
      if (open) {
        const items = getItems();
        const target = action === 'next' ? items[0] : items[items.length - 1];
        target?.focus();
      } else {
        openMenu(action === 'next' ? 'first' : 'last');
      }
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      closeMenu();
    }
  };

  return (
    <div ref={wrapperRef} className="relative flex items-center">
      <Tooltip label={t('help.title')} disabled={open}>
        <button
          type="button"
          className={open ? 'icon-button is-active' : 'icon-button'}
          onClick={() => {
            if (open) closeMenu();
            else openMenu('first');
          }}
          onKeyDown={onTriggerKeyDown}
          aria-label={t('help.title')}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
        >
          <HelpCircle size={12} aria-hidden="true" />
        </button>
      </Tooltip>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t('help.title')}
          className="help-menu"
          onKeyDown={onMenuKeyDown}
        >
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            aria-keyshortcuts={TITLEBAR_HOTKEYS.shortcuts}
            onClick={() => {
              getTrigger()?.focus();
              setOpen(false);
              onOpenShortcuts();
            }}
          >
            <span
              className="flex h-4 w-4 items-center justify-center opacity-70"
              aria-hidden="true"
            >
              <Keyboard size={13} />
            </span>
            <span className="truncate">{t('shortcutsSheet.title')}</span>
            <kbd className="shortcuts-key ml-auto" aria-hidden="true">
              {TITLEBAR_HOTKEYS.shortcuts}
            </kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => {
              getTrigger()?.focus();
              setOpen(false);
              onShowOnboarding();
            }}
          >
            <span
              className="flex h-4 w-4 items-center justify-center opacity-70"
              aria-hidden="true"
            >
              <BookOpen size={13} />
            </span>
            <span className="truncate">{t('settings.showOnboarding')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => {
              getTrigger()?.focus();
              setOpen(false);
              onShowTrayPin();
            }}
          >
            <span
              className="flex h-4 w-4 items-center justify-center opacity-70"
              aria-hidden="true"
            >
              <Pin size={13} />
            </span>
            <span className="truncate">{t('trayPin.pinAction')}</span>
          </button>
          <div className="context-menu-separator" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => {
              getTrigger()?.focus();
              setOpen(false);
              onShowAbout();
            }}
          >
            <span
              className="flex h-4 w-4 items-center justify-center opacity-70"
              aria-hidden="true"
            >
              <Info size={13} />
            </span>
            <span className="truncate">{t('about.title')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
