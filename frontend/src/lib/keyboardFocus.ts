/**
 * Keyboard focus markers are opt-in.
 *
 * A WebView can place focus on a control when a window opens or is restored
 * (for example the close button left focused by the last closing click) and
 * still match `:focus-visible`. The panel should not paint a focus marker for
 * that stray focus; the marker belongs to an explicit Tab gesture. Setting
 * `keyboard-focus` on the root only on Tab, and clearing it on any pointer
 * press or window blur, scopes every focus style in index.css to that gesture.
 */

export const KEYBOARD_FOCUS_CLASS = 'keyboard-focus';

export function installKeyboardFocus(): () => void {
  if (typeof document === 'undefined') return () => {};
  const root = document.documentElement;
  const clear = () => root.classList.remove(KEYBOARD_FOCUS_CLASS);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    root.classList.add(KEYBOARD_FOCUS_CLASS);
  };
  const onPointerDown = () => clear();
  const onWindowBlur = () => clear();

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('mousedown', onPointerDown, true);
  window.addEventListener('blur', onWindowBlur);
  return () => {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('mousedown', onPointerDown, true);
    window.removeEventListener('blur', onWindowBlur);
    clear();
  };
}
