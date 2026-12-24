import type { Settings } from '../types';

/**
 * Fields that Rust commands own.
 *
 * The backend persists them directly (`set_panel_pinned`, `skip_update`,
 * `mark_tray_pin_tip_seen`), so the renderer mirrors them for display but must
 * never push a stale copy back through `save_settings`. Merging only these
 * fields keeps local edits such as theme or language intact while the backend
 * value wins.
 */
export type BackendOwnedSettings = Pick<
  Settings,
  'pinned' | 'skipped_update_version' | 'has_seen_tray_pin_tip'
>;

/** The fields the Settings view sends; backend-owned ones are omitted. */
export type SettingsUpdate = Omit<Settings, keyof BackendOwnedSettings>;

export function toSettingsUpdate(settings: Settings): SettingsUpdate {
  const update: Partial<Settings> = { ...settings };
  delete update.pinned;
  delete update.skipped_update_version;
  delete update.has_seen_tray_pin_tip;
  return update as SettingsUpdate;
}

export function mergeBackendOwnedSettings(
  current: Settings,
  incoming: BackendOwnedSettings
): Settings {
  if (
    current.pinned === incoming.pinned &&
    current.skipped_update_version === incoming.skipped_update_version &&
    current.has_seen_tray_pin_tip === incoming.has_seen_tray_pin_tip
  ) {
    return current;
  }
  return {
    ...current,
    pinned: incoming.pinned,
    skipped_update_version: incoming.skipped_update_version,
    has_seen_tray_pin_tip: incoming.has_seen_tray_pin_tip,
  };
}
