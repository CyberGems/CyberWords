/**
 * Accent tints.
 *
 * Every theme of the app carries a primary colour, written as the `H S% L%`
 * triplet the Tailwind tokens use, plus an `R, G, B` triplet that the
 * translucent borders and glows read. A single colour cannot serve every face:
 * the cyan that fills the midnight card disappears on a warm off-white one, and
 * the pale face's darkened cyan disappears on a dark card or neutral gray one.
 * Each tint therefore carries one entry per face.
 *
 * CyberWords ships four theme modes across three rendered faces, and all three
 * accept every accent tint:
 *
 * - `cyberwords` is the app's own dark face.
 * - `gray` is the neutral graphite face; choose the `silver` tint for pure monochrome Gray.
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

export const TINT_IDS = [
  'cyan',
  'teal',
  'blue',
  'violet',
  'green',
  'amber',
  'rose',
  'silver',
] as const;

export type TintId = (typeof TINT_IDS)[number];

export const DEFAULT_TINT: TintId = 'cyan';

/** A face a tint can paint: every shipped face accepts every tint. */
export type TintFace = 'cyberwords' | 'gray' | 'light';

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
  gray: TintColors;
  light: TintColors;
}

// The label ink each face already defines for its accent fill: near-black on
// the two dark faces, charcoal on the graphite face, off-white on the pale one.
const DARK_ON_ACCENT = '230 26% 8%';
const GRAY_ON_ACCENT = '220 8% 16%';
const LIGHT_ON_ACCENT = '40 24% 97%';

const entry = (
  id: TintId,
  cyberwords: [string, string],
  gray: [string, string],
  light: [string, string]
): Tint => ({
  id,
  cyberwords: {
    hsl: cyberwords[0],
    rgb: cyberwords[1],
    onAccent: DARK_ON_ACCENT,
  },
  gray: {
    hsl: gray[0],
    rgb: gray[1],
    onAccent: GRAY_ON_ACCENT,
  },
  light: {
    hsl: light[0],
    rgb: light[1],
    onAccent: LIGHT_ON_ACCENT,
  },
});

export const TINTS: readonly Tint[] = [
  // Cyan is the app's identity and stays the default.
  entry(
    'cyan',
    ['187 95% 37%', '5, 163, 184'],
    ['187 95% 46%', '6, 203, 229'],
    ['187 95% 26%', '3, 115, 129']
  ),
  entry(
    'teal',
    ['172 80% 37%', '19, 170, 150'],
    ['172 80% 45%', '23, 207, 182'],
    ['172 80% 25%', '13, 115, 101']
  ),
  entry(
    'blue',
    ['212 85% 62%', '76, 153, 240'],
    ['212 85% 75%', '137, 188, 245'],
    ['212 85% 43%', '16, 103, 203']
  ),
  entry(
    'violet',
    ['268 70% 70%', '175, 125, 232'],
    ['268 70% 81%', '204, 173, 240'],
    ['268 70% 55%', '135, 60, 221']
  ),
  entry(
    'green',
    ['146 70% 40%', '31, 173, 92'],
    ['146 70% 49%', '37, 212, 113'],
    ['146 70% 27%', '21, 117, 62']
  ),
  entry(
    'amber',
    ['38 85% 43%', '203, 135, 16'],
    ['38 85% 57%', '239, 170, 52'],
    ['38 85% 30%', '142, 94, 11']
  ),
  entry(
    'rose',
    ['348 80% 67%', '238, 104, 130'],
    ['348 80% 80%', '245, 163, 180'],
    ['348 80% 45%', '207, 23, 60']
  ),
  entry(
    'silver',
    ['220 7% 68%', '168, 171, 179'],
    ['220 7% 73%', '181, 185, 191'],
    ['220 7% 38%', '90, 95, 104']
  ),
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
export function tintFaceOf(theme: string, systemIsDark: boolean): TintFace {
  if (theme === 'light') return 'light';
  if (theme === 'gray') return 'gray';
  if (theme === 'system') return systemIsDark ? 'cyberwords' : 'light';
  return 'cyberwords';
}

/**
 * The colour variables a tint writes for the active face (`cyberwords`, `gray`,
 * or `light`).
 */
export function tintVars(id: unknown, face: TintFace): Record<string, string> {
  const colors = getTint(id)[face];
  return {
    '--primary': colors.hsl,
    '--primary-rgb': colors.rgb,
    '--ring': colors.hsl,
    '--primary-foreground': colors.onAccent,
  };
}
