import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import './TrayPinAnimation.css';

interface TrayPinAnimationProps {
  iconSrc?: string;
}

// Half of the open slot width, matching cwTrayPinSlotGlow's 24px.
const OPEN_SLOT_HALF = 12;
// Arrow tip inside the cursor SVG viewBox (18x22) and the hold offset: how
// far the tip sits above-left of the icon centre while the pointer carries it.
const CURSOR_TIP = { x: 2.2, y: 1.8, viewW: 18, viewH: 22 };
const CURSOR_HOLD = { x: -6, y: -5 };

/**
 * Animated mini-desktop demonstration showing how to drag an app icon out of
 * the Windows system-tray overflow menu onto the visible taskbar.
 */
export function TrayPinAnimation({ iconSrc = '/icon.png' }: TrayPinAnimationProps) {
  const [iconReady, setIconReady] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLSpanElement>(null);
  const chevronRef = useRef<HTMLSpanElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);

  // The dragged icon must land on the centre of the open slot and the pointer
  // must click the middle of the chevron button. Both boxes depend on the
  // taskbar layout (clock width, font metrics) and on the slot opening to the
  // left, so fixed offsets missed them. Read the real boxes with the
  // choreography parked at its first frame and feed the offsets to the
  // keyframes through CSS variables.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const place = () => {
      const drag = dragRef.current;
      const slot = slotRef.current;
      const chevron = chevronRef.current;
      const cursor = cursorRef.current;
      if (!drag || !slot || !chevron || !cursor) return;

      const tracks =
        typeof stage.getAnimations === 'function' ? stage.getAnimations({ subtree: true }) : [];
      const parked = tracks
        .filter((track) => typeof track.currentTime === 'number')
        .map((track) => ({ track, at: track.currentTime as number }));
      for (const item of parked) {
        try {
          // Only move the clock. pause()/play() overrides the CSS
          // animation-play-state, so the choreography stays frozen after is-ready.
          item.track.currentTime = 0;
        } catch {
          /* keep the unfinished frame */
        }
      }

      try {
        const stageRect = stage.getBoundingClientRect();
        if (stageRect.width <= 0) return;
        const innerLeft = stageRect.left + stage.clientLeft;
        const innerTop = stageRect.top + stage.clientTop;
        const slotRect = slot.getBoundingClientRect();
        const chevronRect = chevron.getBoundingClientRect();
        // The slot's right edge does not move when it opens to the left, so
        // the open centre is always that edge minus half the open width. At
        // the first frame the slot is closed and the chevron is at rest.
        const slotCenter = {
          x: slotRect.right - innerLeft - OPEN_SLOT_HALF,
          y: slotRect.top + slotRect.height / 2 - innerTop,
        };
        const chevronCenter = {
          x: chevronRect.left - innerLeft + chevronRect.width / 2,
          y: chevronRect.top - innerTop + chevronRect.height / 2,
        };
        const dragCenter = {
          x: drag.offsetLeft + drag.offsetWidth / 2,
          y: drag.offsetTop + drag.offsetHeight / 2,
        };
        const cursorBox = {
          x: cursor.offsetLeft,
          y: cursor.offsetTop,
          w: cursor.offsetWidth,
          h: cursor.offsetHeight,
        };
        const glyph = Math.min(cursorBox.w / CURSOR_TIP.viewW, cursorBox.h / CURSOR_TIP.viewH);
        const tip = {
          x: cursorBox.x + (cursorBox.w - CURSOR_TIP.viewW * glyph) / 2 + CURSOR_TIP.x * glyph,
          y: cursorBox.y + (cursorBox.h - CURSOR_TIP.viewH * glyph) / 2 + CURSOR_TIP.y * glyph,
        };
        const set = (name: string, point: { x: number; y: number }) => {
          stage.style.setProperty(`--cw-${name}-x`, `${point.x.toFixed(2)}px`);
          stage.style.setProperty(`--cw-${name}-y`, `${point.y.toFixed(2)}px`);
        };
        const aim = (target: { x: number; y: number }) => ({
          x: target.x + CURSOR_HOLD.x - tip.x,
          y: target.y + CURSOR_HOLD.y - tip.y,
        });
        set('drag-end', {
          x: slotCenter.x - dragCenter.x,
          y: slotCenter.y - dragCenter.y,
        });
        set('cursor-chev', {
          x: chevronCenter.x - tip.x,
          y: chevronCenter.y - tip.y,
        });
        set('cursor-pick', aim(dragCenter));
        set('cursor-drop', aim(slotCenter));
      } finally {
        for (const item of parked) {
          try {
            item.track.currentTime = item.at;
          } catch {
            /* restore the best state we can */
          }
        }
      }
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(place).catch(() => {});
    }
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
        <span ref={chevronRef} className="cw-tray-pin-chevron">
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

      <div ref={cursorRef} className="cw-tray-pin-cursor">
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
