import { useEffect, useState } from 'react';

import './TrayPinAnimation.css';

interface TrayPinAnimationProps {
  iconSrc?: string;
}

/**
 * Animated mini-desktop demonstration showing how to drag an app icon out of
 * the Windows system-tray overflow menu onto the visible taskbar.
 */
export function TrayPinAnimation({ iconSrc = '/icon.png' }: TrayPinAnimationProps) {
  const [iconReady, setIconReady] = useState(false);

  // Hold the choreography until the app icon is decoded, then let it start
  // from the top so the first run never shows an empty source cell.
  useEffect(() => {
    let active = true;
    const markReady = () => {
      if (active) setIconReady(true);
    };
    if (typeof Image === 'undefined') {
      markReady();
      return;
    }
    const probe = new Image();
    probe.onload = markReady;
    probe.onerror = markReady;
    probe.src = iconSrc;
    if (typeof probe.decode === 'function') {
      probe.decode().then(markReady).catch(markReady);
    }
    const timer = window.setTimeout(markReady, 1500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [iconSrc]);

  return (
    <div
      className={iconReady ? 'cw-tray-pin-stage is-ready' : 'cw-tray-pin-stage'}
      aria-hidden="true"
    >
      <div className="cw-tray-pin-desktop-glow" />

      <div className="cw-tray-pin-flyout">
        <div className="cw-tray-pin-tile">
          <span className="cw-tray-pin-placeholder" />
        </div>
        <div className="cw-tray-pin-tile is-source">
          <img src={iconSrc} alt="" draggable={false} />
        </div>
        <div className="cw-tray-pin-tile">
          <span className="cw-tray-pin-placeholder" />
        </div>
        <div className="cw-tray-pin-tile">
          <span className="cw-tray-pin-placeholder" />
        </div>
        <div className="cw-tray-pin-tile">
          <span className="cw-tray-pin-placeholder" />
        </div>
        <div className="cw-tray-pin-tile">
          <span className="cw-tray-pin-placeholder" />
        </div>
      </div>

      <div className="cw-tray-pin-taskbar">
        <span className="cw-tray-pin-chevron">
          <svg viewBox="0 0 12 12">
            <path
              d="M3 7.5 6 4.5l3 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>

        <span className="cw-tray-pin-slot-target">
          <img src={iconSrc} alt="" draggable={false} />
        </span>

        <span className="cw-tray-pin-sys">
          <svg viewBox="0 0 12 12">
            <path
              d="M1.5 4.8a6.8 6.8 0 0 1 9 0M3.3 7a4.3 4.3 0 0 1 5.4 0M5.2 9.2a1.3 1.3 0 0 1 1.6 0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span className="cw-tray-pin-sys">
          <svg viewBox="0 0 12 12">
            <path d="M2 4.6h2l2.6-2.1v7L4 7.4H2z" fill="currentColor" />
            <path
              d="M8.4 4.2a2.6 2.6 0 0 1 0 3.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span className="cw-tray-pin-clock">14:30</span>
      </div>

      <div className="cw-tray-pin-drag">
        <img src={iconSrc} alt="" draggable={false} />
      </div>

      <div className="cw-tray-pin-cursor">
        <svg viewBox="0 0 18 22">
          <path
            d="M2.2 1.8 14.8 11.4 9.1 12.2 11.7 18.1 9.5 19.1 6.9 13.2 2.2 16.5 Z"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}
