import { useTranslation } from 'react-i18next';
import type { Settings } from '../types';
import { TINTS, type TintId } from '../lib/tints';

interface TintPickerProps {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
}

// A tint id from the settings may be anything a profile stored, including an id
// from a newer build; the row highlights the default in that case.
function normalizeSelected(value: string): TintId {
  return TINTS.some((tint) => tint.id === value) ? (value as TintId) : 'cyan';
}

// The swatch shows the colour the selected face would actually paint, so the
// row never advertises a neon accent while the pale face would darken it.
function settleSwatch(tint: (typeof TINTS)[number], theme: string): string {
  return `hsl(${theme === 'light' ? tint.light.hsl : tint.cyberwords.hsl})`;
}

/**
 * The accent swatches, shared by Settings and the first-run walkthrough so the
 * two cannot drift apart. The gray face is monochrome by design, so the row is
 * dimmed there rather than hidden: the palette stays discoverable.
 */
export function TintPicker({ settings, onChange }: TintPickerProps) {
  const { t } = useTranslation();
  const disabled = settings.theme === 'gray';
  const selectedId = normalizeSelected(settings.accent_tint);

  return (
    <div className="space-y-1">
      <div className="text-[13px]">{t('settings.accentTint')}</div>
      <div
        className="flex flex-wrap gap-1.5"
        role="radiogroup"
        aria-label={t('settings.accentTint')}
        aria-disabled={disabled}
      >
        {TINTS.map((tint) => {
          const selected = selectedId === tint.id;
          const label = t(`settings.tints.${tint.id}`);
          return (
            <button
              key={tint.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={label}
              disabled={disabled}
              onClick={() => onChange({ accent_tint: tint.id as TintId })}
              className={`h-6 w-6 rounded-full border transition-transform ${
                selected ? 'ring-2 ring-offset-1 ring-offset-card ring-foreground/60' : ''
              } ${disabled ? 'cursor-not-allowed opacity-40' : 'hover:scale-110'}`}
              style={{ backgroundColor: settleSwatch(tint, settings.theme) }}
            />
          );
        })}
      </div>
    </div>
  );
}
