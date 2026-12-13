/**
 * Collapse provider notices for the card.
 *
 * The backend writes each notice as "Provider: message". One line per provider
 * is what the user needs: a provider that reported two problems must not push
 * every other provider off the list, and the full text stays available as a
 * tooltip. Notices that do not follow the shape (the missing-translation line,
 * a message with no provider) are still grouped by their own text, so nothing
 * is hidden.
 */

export interface NoticeGroup {
  /** The provider name, or the whole notice when it has no prefix. */
  label: string;
  /** Every notice in this group, in the order the backend reported them. */
  all: string[];
}

export function groupNotices(notices: readonly string[]): NoticeGroup[] {
  const groups = new Map<string, string[]>();
  for (const notice of notices) {
    // A colon inside a URL or a message ("https://…", "timed out: 12s") is not
    // a provider separator; only the text before the first colon is.
    const separator = notice.indexOf(':');
    const label = separator > 0 ? notice.slice(0, separator) : notice;
    const existing = groups.get(label);
    if (existing) existing.push(notice);
    else groups.set(label, [notice]);
  }
  return [...groups.entries()].map(([label, all]) => ({ label, all }));
}
