import { invoke } from '@tauri-apps/api/core';

export type HelpLinkTarget = 'wiki' | 'faq' | 'changelog' | 'issues' | 'website' | 'donate';

/**
 * Opens an external Help destination through the Rust allowlist. The renderer
 * never passes a raw URL, so the Help menus cannot become a generic opener.
 */
export async function openHelpLink(target: HelpLinkTarget): Promise<void> {
  await invoke('open_about_link', { target });
}
