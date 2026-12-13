/**
 * Accent tints.
 *
 * Every theme of the app carries a primary colour, written as the `H S% L%`
 * triplet the Tailwind tokens use, plus an `R, G, B` triplet that the
 * translucent borders and glows read. A single colour cannot serve both faces:
 * the neon cyan that fills a dark card disappears on a warm off-white one, and
 * the pale face's darkened cyan disappears on a dark card. Each tint therefore
 * carries one entry per face.
 *
 * CyberWords ships four theme modes; three of them paint a tint:
 *
 * - `cyberwords` is the app's own dark face.
 * - `gray` is the neutral silver face; it is not tinted, by design.
 * - `light` is the warm, pale face.
 * - `system` resolves to `cyberwords` or `light`, so it follows whichever one
 *   the OS chose.
 *
 * The values are not free: each one was picked by moving lightness until it
 * cleared 4.5:1 both as text on every surface of its face and as a fill behind
 * that face's `--primary-foreground`. `scripts/smoke.mjs` measures all of them
 * (the accent checks), so a tint can be added or nudged only if it spends that
 * budget.
 */

export const TINT_IDS = ['cyan', 'teal', 'blue', 'violet', 'green', 'amber', 'rose'] as const;

export type TintId = (typeof TINT_IDS)[number];

export const DEFAULT_TINT: TintId = 'cyan';

/** A face a tint can paint. `gray` is the neutral one and never tinted. */
export type TintFace = 'cyberwords' | 'light';

export interface TintColors {
  /** `H S% L%`, the form the Tailwind tokens are written in. */
  hsl: string;
  /** The same colour as `R, G, B`, for the alpha-based borders. */
  rgb: string;
  /** The colour a label on a filled button takes. */
  onAccent: string;
}

export interface Tint {
  id: TintId;
  cyberwords: TintColors;
  light: TintColors;
}

// The label ink each face already defines for its accent fill: near-black on
// the two dark faces, off-white on the pale one.
const DARK_ON_ACCENT = '230 26% 8%';
const LIGHT_ON_ACCENT = '40 24% 97%';

const entry = (id: TintId, cyberwords: [string, string], light: [string, string]): Tint => ({
  id,
  cyberwords: {
    hsl: cyberwords[0],
    rgb: cyberwords[1],
    onAccent: DARK_ON_ACCENT,
  },
  light: {
    hsl: light[0],
    rgb: light[1],
    onAccent: LIGHT_ON_ACCENT,
  },
});

export const TINTS: readonly Tint[] = [
  // Cyan is the app's identity and stays the default.
  entry('cyan', ['187 95% 37%', '5, 163, 184'], ['187 95% 26%', '3, 115, 129']),
  entry('teal', ['172 80% 37%', '19, 170, 150'], ['172 80% 25%', '13, 115, 101']),
  entry('blue', ['212 85% 62%', '76, 153, 240'], ['212 85% 43%', '16, 103, 203']),
  entry('violet', ['268 70% 70%', '175, 125, 232'], ['268 70% 55%', '135, 60, 221']),
  entry('green', ['146 70% 40%', '31, 173, 92'], ['146 70% 27%', '21, 117, 62']),
  entry('amber', ['38 85% 43%', '203, 135, 16'], ['38 85% 30%', '142, 94, 11']),
  entry('rose', ['348 80% 67%', '238, 104, 130'], ['348 80% 45%', '207, 23, 60']),
];

/**
 * Resolves a stored id. The settings file is a SQLite row that a profile can be
 * edited by hand, so anything that is not a known id falls back to the default
 * instead of leaving the app without an accent.
 */
export function normalizeTintId(value: unknown): TintId {
  return TINTS.some((tint) => tint.id === value) ? (value as TintId) : DEFAULT_TINT;
}

export function getTint(id: unknown): Tint {
  const normalized = normalizeTintId(id);
  return TINTS.find((tint) => tint.id === normalized)!;
}

/**
 * Resolves `system` to the face it landed on, the same way `useTheme` does.
 * Kept here so the tint and the theme never disagree about which face is up.
 */
export function tintFaceOf(theme: string, systemIsDark: boolean): 'cyberwords' | 'gray' | 'light' {
  if (theme === 'light') return 'light';
  if (theme === 'gray') return 'gray';
  if (theme === 'system') return systemIsDark ? 'cyberwords' : 'light';
  return 'cyberwords';
}

/**
 * The colour variables a tint writes, or `null` for the neutral face.
 *
 * The gray theme is silver by design, so a tint has nothing to say there and
 * the caller leaves the CSS as it is.
 */
export function tintVars(
  id: unknown,
  face: 'cyberwords' | 'gray' | 'light'
): Record<string, string> | null {
  if (face === 'gray') return null;
  const colors = getTint(id)[face];
  return {
    '--primary': colors.hsl,
    '--primary-rgb': colors.rgb,
    '--ring': colors.hsl,
    '--primary-foreground': colors.onAccent,
  };
}
