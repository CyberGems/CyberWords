import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';

type Placement = 'top' | 'bottom' | 'left' | 'right';

interface TooltipProps {
  /** Bilingual help text, or a node that includes shortcut chips. */
  label: ReactNode;
  /**
   * The chord that triggers the same action, shown as a chip after the label
   * and on the same line, as the suite tooltips do.
   */
  shortcut?: string;
  placement?: Placement;
  /** A single element, cloned so flex layouts are preserved. */
  children: ReactElement;
  /** When true the child is rendered untouched, for disabled controls. */
  disabled?: boolean;
  delay?: number;
}

const GAP = 8;
const MARGIN = 8;
const ACTIVE_EVENT = 'cyberwords:tooltip-active';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * The suite tooltip: a small glass card anchored to one control.
 *
 * It follows the CyberPaste pattern on purpose, so the two apps feel the same:
 * the child sits inside a `display: contents` wrapper so flex layouts stay
 * intact without cloning or touching child refs, the card lives in a portal and
 * is clamped to the viewport, it flips when there is no room, only one tooltip
 * shows at a time, and it hides on scroll, click or resize. Text fields keep
 * their own context menu; this is only for contextual help on controls.
 *
 * The accessible name stays on the control itself (`aria-label` or visible
 * text). A tooltip never replaces it.
 */
export function Tooltip({
  label,
  shortcut,
  placement = 'bottom',
  children,
  disabled = false,
  delay = 300,
}: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    arrow: number;
    side: Placement;
  } | null>(null);
  const wrapperRef = useRef<HTMLSpanElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const id = useId();

  const clearTimer = useCallback(() => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setVisible(false);
    setPos(null);
  }, [clearTimer]);

  const show = useCallback(
    (immediate = false) => {
      if (disabled || label === undefined || label === null || label === '') return;
      clearTimer();
      timer.current = window.setTimeout(
        () => {
          setVisible(true);
          // Another tooltip that is already up steps aside.
          window.dispatchEvent(new CustomEvent(ACTIVE_EVENT, { detail: id }));
        },
        immediate ? 0 : delay
      );
    },
    [disabled, label, delay, clearTimer, id]
  );

  // A disabled tooltip is not rendered: reset its state during render (the
  // documented alternative to an effect) and only clear the pending timer in
  // an effect, where touching a ref is allowed.
  const [wasDisabled, setWasDisabled] = useState(disabled);
  if (wasDisabled !== disabled) {
    setWasDisabled(disabled);
    if (disabled) {
      setVisible(false);
      setPos(null);
    }
  }

  useEffect(() => {
    if (disabled) clearTimer();
  }, [disabled, clearTimer]);

  useEffect(() => {
    const onActive = (event: Event) => {
      if ((event as CustomEvent).detail !== id) hide();
    };
    const onGlobal = () => hide();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hide();
    };
    window.addEventListener(ACTIVE_EVENT, onActive);
    window.addEventListener('scroll', onGlobal, true);
    window.addEventListener('wheel', onGlobal, true);
    window.addEventListener('resize', onGlobal);
    window.addEventListener('blur', onGlobal);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener(ACTIVE_EVENT, onActive);
      window.removeEventListener('scroll', onGlobal, true);
      window.removeEventListener('wheel', onGlobal, true);
      window.removeEventListener('resize', onGlobal);
      window.removeEventListener('blur', onGlobal);
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimer();
    };
  }, [id, hide, clearTimer]);

  useEffect(() => {
    if (disabled) return;
    const target = wrapperRef.current?.firstElementChild as HTMLElement | null;
    if (!target) return;
    const onEnter = () => show();
    const onLeave = () => hide();
    const onFocusIn = () => show(true);
    const onFocusOut = () => hide();
    const onClick = () => hide();
    target.setAttribute('data-has-tooltip', 'true');
    target.addEventListener('mouseenter', onEnter);
    target.addEventListener('mouseleave', onLeave);
    target.addEventListener('focusin', onFocusIn);
    target.addEventListener('focusout', onFocusOut);
    target.addEventListener('click', onClick);
    return () => {
      target.removeAttribute('data-has-tooltip');
      target.removeEventListener('mouseenter', onEnter);
      target.removeEventListener('mouseleave', onLeave);
      target.removeEventListener('focusin', onFocusIn);
      target.removeEventListener('focusout', onFocusOut);
      target.removeEventListener('click', onClick);
    };
  }, [disabled, show, hide]);

  // Measure once the card is in the DOM, then clamp and flip it into view.
  useLayoutEffect(() => {
    if (!visible) return;
    const anchor = wrapperRef.current?.firstElementChild as HTMLElement | null;
    const card = cardRef.current;
    if (!anchor || !card) return;

    const a = anchor.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let side = placement;
    if (side === 'top' && a.top - GAP - c.height < MARGIN) side = 'bottom';
    else if (side === 'bottom' && a.bottom + GAP + c.height > vh - MARGIN) side = 'top';

    let top = 0;
    let left = 0;
    if (side === 'top') {
      top = a.top - GAP - c.height;
      left = a.left + a.width / 2 - c.width / 2;
    } else if (side === 'bottom') {
      top = a.bottom + GAP;
      left = a.left + a.width / 2 - c.width / 2;
    } else if (side === 'left') {
      left = a.left - GAP - c.width;
      top = a.top + a.height / 2 - c.height / 2;
    } else {
      left = a.right + GAP;
      top = a.top + a.height / 2 - c.height / 2;
    }

    left = clamp(left, MARGIN, Math.max(MARGIN, vw - c.width - MARGIN));
    top = clamp(top, MARGIN, Math.max(MARGIN, vh - c.height - MARGIN));
    const arrow =
      side === 'top' || side === 'bottom'
        ? clamp(a.left + a.width / 2 - left, 12, Math.max(12, c.width - 12))
        : clamp(a.top + a.height / 2 - top, 12, Math.max(12, c.height - 12));

    setPos({ top, left, arrow, side });
  }, [visible, placement]);

  if (disabled) return children;

  const arrowStyle = (() => {
    if (!pos) return undefined;
    if (pos.side === 'bottom') return { top: -4, left: pos.arrow };
    if (pos.side === 'top') return { bottom: -4, left: pos.arrow };
    if (pos.side === 'right') return { left: -4, top: pos.arrow };
    return { right: -4, top: pos.arrow };
  })();

  return (
    <>
      <span ref={wrapperRef} style={{ display: 'contents' }}>
        {children}
      </span>
      {visible &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={cardRef}
            role="tooltip"
            className="tooltip-card"
            style={{
              top: pos ? pos.top : -9999,
              left: pos ? pos.left : -9999,
              visibility: pos ? 'visible' : 'hidden',
            }}
          >
            {shortcut ? (
              <span className="tooltip-label-with-shortcut">
                <span>{label}</span>
                <kbd className="tooltip-shortcut-key">{shortcut}</kbd>
              </span>
            ) : (
              label
            )}
            <span
              className={`tooltip-arrow tooltip-arrow--${pos?.side ?? placement}`}
              style={arrowStyle}
            />
          </div>,
          document.body
        )}
    </>
  );
}
