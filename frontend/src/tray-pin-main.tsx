import React from 'react';
import ReactDOM from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import i18n from './i18n/config';
import './index.css';
import { TrayPinView } from './components/TrayPinView';
import { trayPinDontShow } from './state/trayPinState';
import { applyThemeClass } from './hooks/useTheme';
import { installKeyboardFocus } from './lib/keyboardFocus';
import type { Settings } from './types';

/** Transparent padding plus the card's 1 px border on each side. */
// 44px transparent bleed on both sides plus the 1px border of the card.
const CARD_CHROME = 44 * 2 + 2;

applyThemeClass('cyberwords');
installKeyboardFocus();

function TrayPinWindow() {
  const [automatic, setAutomatic] = React.useState(true);

  const applySettings = React.useCallback((settings: Settings) => {
    applyThemeClass(settings.theme, settings.accent_tint);
    if (settings.ui_language && i18n.language !== settings.ui_language) {
      void i18n.changeLanguage(settings.ui_language);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    let unlistenState: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;

    void invoke<Settings>('get_settings')
      .then((loaded) => {
        if (active) applySettings(loaded);
      })
      .catch(() => {
        /* defaults already applied by the theme bootstrap */
      });

    void invoke<boolean>('tray_pin_tip_automatic')
      .then((value) => {
        if (active && typeof value === 'boolean') setAutomatic(value);
      })
      .catch(() => {
        /* the event below carries the value when the command is unavailable */
      });

    void listen<{ automatic?: boolean }>('tray-pin-tip-state', (event) => {
      if (!active) return;
      if (typeof event.payload?.automatic === 'boolean') {
        setAutomatic(event.payload.automatic);
      }
      void invoke<Settings>('get_settings')
        .then((loaded) => {
          if (active) applySettings(loaded);
        })
        .catch(() => {});
    }).then((off) => {
      if (active) unlistenState = off;
      else off();
    });

    void listen<Settings>('settings-changed', (event) => {
      if (active && event.payload) applySettings(event.payload);
    }).then((off) => {
      if (active) unlistenSettings = off;
      else off();
    });

    return () => {
      active = false;
      unlistenState?.();
      unlistenSettings?.();
    };
  }, [applySettings]);

  const close = React.useCallback(
    async (dontShow: boolean, openSettings: boolean) => {
      if (automatic && dontShow) {
        await invoke('mark_tray_pin_tip_seen').catch(() => {});
      }
      if (openSettings) {
        await invoke('open_tray_pin_settings').catch(() => {});
        return;
      }
      await invoke('hide_tray_pin_tip').catch(() => {});
    },
    [automatic]
  );

  const closeRef = React.useRef(close);
  React.useEffect(() => {
    closeRef.current = close;
  }, [close]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        void closeRef.current(trayPinDontShow.current, false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const handleResize = React.useCallback((height: number) => {
    void invoke('resize_tray_pin_tip', { height: height + CARD_CHROME }).catch(() => {});
  }, []);

  return (
    <div className="tray-pin-window">
      <div className="panel-surface select-none">
        <TrayPinView
          automatic={automatic}
          onDismiss={(dontShow) => void close(dontShow, false)}
          onOpenSettings={(dontShow) => void close(dontShow, true)}
          onResize={handleResize}
        />
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <TrayPinWindow />
  </React.StrictMode>
);
