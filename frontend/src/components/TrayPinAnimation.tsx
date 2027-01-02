import { useEffect, useLayoutEffect, useRef, useState } from 'react';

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
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLSpanElement>(null);

  // The dragged icon must land on the centre of the open slot. The slot sits
  // left of the system-tray icons, so its centre depends on the taskbar layout
  // (clock width, font metrics) and on the slot opening to the left: a fixed
  // offset dropped the icon a few pixels to the right, outside the slot. Read
  // both boxes and feed the drop offset to the keyframes through CSS variables.
  // Half of the open slot width, matching cwTrayPinSlotGlow's 24px.
  const OPEN_SLOT_HALF = 12;
  const DRAG_END_X = 23;
  const DRAG_END_Y = 67;
  const CURSOR_END_X = 24;
  const CURSOR_END_Y = 2;

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const drag = dragRef.current;
    const slot = slotRef.current;
    if (!stage || !drag || !slot) return;

    const place = () => {
      const stageRect = stage.getBoundingClientRect();
      const slotRect = slot.getBoundingClientRect();
      if (stageRect.width <= 0 || slotRect.width <= 0) return;
      const innerLeft = stageRect.left + stage.clientLeft;
      const innerTop = stageRect.top + stage.clientTop;
      // The slot's right edge does not move when it opens to the left, so the
      // open centre is always that edge minus half the open width.
      const slotCenterX = slotRect.right - innerLeft - OPEN_SLOT_HALF;
      const slotCenterY = slotRect.top + slotRect.height / 2 - innerTop;
      const dragCenterX = drag.offsetLeft + drag.offsetWidth / 2;
      const dragCenterY = drag.offsetTop + drag.offsetHeight / 2;
      const endX = slotCenterX - dragCenterX;
      const endY = slotCenterY - dragCenterY;
      stage.style.setProperty('--cw-drag-end-x', `${endX.toFixed(2)}px`);
      stage.style.setProperty('--cw-drag-end-y', `${endY.toFixed(2)}px`);
      // Keep the pointer over the icon it carries, as before the correction.
      stage.style.setProperty(
        '--cw-cursor-end-x',
        `${(CURSOR_END_X + endX - DRAG_END_X).toFixed(2)}px`
      );
      stage.style.setProperty(
        '--cw-cursor-end-y',
        `${(CURSOR_END_Y + endY - DRAG_END_Y).toFixed(2)}px`
      );
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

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
      ref={stageRef}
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

        <span ref={slotRef} className="cw-tray-pin-slot-target">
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

      <div ref={dragRef} className="cw-tray-pin-drag">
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
