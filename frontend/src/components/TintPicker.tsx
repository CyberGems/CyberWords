import { useTranslation } from 'react-i18next';
import type { Settings } from '../types';
import { TINTS, fillOf, type TintFace, type TintId } from '../lib/tints';
import { Tooltip } from './Tooltip';

interface TintPickerProps {
  settings: Settings;
  effectiveTheme?: TintFace;
  onChange: (patch: Partial<Settings>) => void;
}

// A tint id from the settings may be anything a profile stored, including an id
// from a newer build; the row highlights the default in that case.
function normalizeSelected(value: string): TintId {
  return TINTS.some((tint) => tint.id === value) ? (value as TintId) : 'cyan';
}

function resolvePickerFace(theme: string, effectiveTheme?: TintFace): TintFace {
  if (effectiveTheme) return effectiveTheme;
  if (theme === 'light') return 'light';
  if (theme === 'gray') return 'gray';
  return 'cyberwords';
}

// The swatch shows the colour the selected face would actually paint, so the
// row never advertises a dark-face accent while Gray or Light adjusts it.
function settleSwatch(tint: (typeof TINTS)[number], face: TintFace): string {
  return `hsl(${fillOf(tint, face)})`;
}

/**
 * The accent swatches, shared by Settings and the first-run walkthrough so the
 * two cannot drift apart. Active across every face (cyberwords, gray, light);
 * the silver swatch provides pure monochrome Gray when desired.
 */
export function TintPicker({ settings, effectiveTheme, onChange }: TintPickerProps) {
  const { t } = useTranslation();
  const selectedId = normalizeSelected(settings.accent_tint);
  const face = resolvePickerFace(settings.theme, effectiveTheme);

  return (
    <div className="space-y-1">
      <div className="text-[13px]">{t('settings.accentTint')}</div>
      <p className="text-[11.5px] text-muted-foreground">{t('settings.accentTintDescription')}</p>
      <div
        className="flex flex-wrap gap-1.5"
        role="radiogroup"
        aria-label={t('settings.accentTint')}
      >
        {TINTS.map((tint) => {
          const selected = selectedId === tint.id;
          const label = t(`settings.tints.${tint.id}`);
          return (
            <Tooltip key={tint.id} label={label} placement="top">
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={label}
                onClick={() => onChange({ accent_tint: tint.id as TintId })}
                className={`h-6 w-6 rounded-full border transition-transform hover:scale-110 ${
                  selected ? 'ring-2 ring-foreground/60 ring-offset-1 ring-offset-card' : ''
                }`}
                style={{ backgroundColor: settleSwatch(tint, face) }}
              />
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}
