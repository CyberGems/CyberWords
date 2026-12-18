/**
 * Standard menu key navigation shared by CyberWords menus. Keeping the key
 * names here, outside the menu components, keeps widget navigation separate
 * from the app's shortcut inventory.
 */
export type MenuNavigationAction = 'next' | 'previous' | 'first' | 'last';

export function menuNavigationAction(key: string): MenuNavigationAction | null {
  switch (key) {
    case 'ArrowDown':
      return 'next';
    case 'ArrowUp':
      return 'previous';
    case 'Home':
      return 'first';
    case 'End':
      return 'last';
    default:
      return null;
  }
}

export function menuNavigationIndex(
  action: MenuNavigationAction,
  current: number,
  count: number
): number {
  if (count <= 0) return -1;
  if (action === 'first') return 0;
  if (action === 'last') return count - 1;
  const base = current < 0 ? (action === 'next' ? -1 : 0) : current;
  return (base + (action === 'next' ? 1 : -1) + count) % count;
}

export function isTabKey(key: string): boolean {
  return key === 'Tab';
}
