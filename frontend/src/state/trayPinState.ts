// Shared mirror of the tray-pin "Don't show again" checkbox.
// TrayPinView owns the value; the popup entry reads it on Escape so dismissing
// the tip with the keyboard honors the checkbox, like every other dismiss path.
export const trayPinDontShow = {
  current: true,
};
