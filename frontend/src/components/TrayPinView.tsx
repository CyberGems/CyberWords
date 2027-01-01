import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronUp, Settings, ThumbsUp, X } from 'lucide-react';

import { BrandIcon } from './BrandIcon';
import { TrayPinAnimation } from './TrayPinAnimation';
import { Tooltip } from './Tooltip';
import { trayPinDontShow } from '../state/trayPinState';

const DEFAULT_PRIMARY_FILL = 'var(--tray-pin-fill-fallback)';

function withReadableWhiteText(r: number, g: number, b: number): string {
  const linearize = (value: number): number => {
    const v = value / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const toHex = (value: number): string => value.toString(16).padStart(2, '0');

  for (let step = 100; step >= 0; step -= 1) {
    const cr = Math.round((r * step) / 100);
    const cg = Math.round((g * step) / 100);
    const cb = Math.round((b * step) / 100);
    const luminance = 0.2126 * linearize(cr) + 0.7152 * linearize(cg) + 0.0722 * linearize(cb);
    if (1.05 / (luminance + 0.05) >= 4.5) {
      return `#${toHex(cr)}${toHex(cg)}${toHex(cb)}`;
    }
  }

  return 'var(--tray-pin-dark)';
}

function readPrimaryFill(): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return DEFAULT_PRIMARY_FILL;
  }
  const raw = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--primary-rgb')
    .trim();
  const match = raw.match(/(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)/);
  if (!match) return DEFAULT_PRIMARY_FILL;
  const clamp = (value: string) => Math.min(255, Math.max(0, Math.round(Number(value))));
  return withReadableWhiteText(clamp(match[1]), clamp(match[2]), clamp(match[3]));
}

interface TrayPinViewProps {
  automatic: boolean;
  onDismiss: (dontShow: boolean) => void;
  onOpenSettings: (dontShow: boolean) => void;
  onResize?: (height: number) => void;
}

export function TrayPinView({ automatic, onDismiss, onOpenSettings, onResize }: TrayPinViewProps) {
  const { t, i18n } = useTranslation();
  const [dontShow, setDontShow] = useState(automatic);
  const [primaryFill, setPrimaryFill] = useState<string>(readPrimaryFill);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastHeightRef = useRef<number>(0);

  useEffect(() => {
    const root = document.documentElement;
    let rafId: number | null = null;

    const scheduleSync = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const next = readPrimaryFill();
        setPrimaryFill((prev) => (prev === next ? prev : next));
      });
    };

    scheduleSync();
    const observer = new MutationObserver(scheduleSync);
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'style'] });

    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // The checkbox follows the prop until the user changes it: adjusting the
  // state during render is the documented alternative to a syncing effect.
  const [syncedAutomatic, setSyncedAutomatic] = useState(automatic);
  if (syncedAutomatic !== automatic) {
    setSyncedAutomatic(automatic);
    setDontShow(automatic);
  }

  useEffect(() => {
    trayPinDontShow.current = dontShow;
  }, [dontShow]);

  useLayoutEffect(() => {
    const node = contentRef.current;
    if (!node || !onResize) return;

    const measure = () => {
      const next = Math.min(440, Math.max(210, Math.ceil(node.getBoundingClientRect().height) + 2));
      if (next !== lastHeightRef.current) {
        lastHeightRef.current = next;
        onResize(next);
      }
    };

    measure();
    const rafId = window.requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [onResize, automatic, i18n.language]);

  return (
    <div ref={contentRef} className="flex flex-col gap-2.5 px-4 py-3.5 fade-in">
      <div className="flex items-start gap-2.5" data-tauri-drag-region="deep">
        <BrandIcon className="h-6 w-6 shrink-0 select-none" />
        <h2 className="min-w-0 flex-1 text-sm font-semibold leading-snug text-foreground">
          {t('trayPin.title')}
        </h2>
        <Tooltip label={t('common.close')}>
          <button
            type="button"
            className="icon-button -mr-1 -mt-0.5"
            onClick={() => onDismiss(automatic && dontShow)}
            aria-label={t('common.close')}
          >
            <X size={13} />
          </button>
        </Tooltip>
      </div>

      <p className="text-[13.5px] leading-[18px] text-muted-foreground">
        {t('trayPin.bodyPrefix')}{' '}
        <span
          className="inline-flex h-[17px] w-[17px] items-center justify-center rounded border border-border bg-secondary align-[-3px] text-foreground"
          aria-hidden="true"
        >
          <ChevronUp size={11} />
        </span>
        {t('trayPin.bodySuffix')}
      </p>

      <TrayPinAnimation iconSrc="/icon.png" />

      {automatic && (
        <label className="group inline-flex cursor-pointer select-none items-center gap-2 pt-0.5">
          <input
            type="checkbox"
            checked={dontShow}
            onChange={(event) => setDontShow(event.target.checked)}
            className="peer sr-only"
          />
          <span
            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background ${
              dontShow
                ? ''
                : 'border-border bg-input text-transparent group-hover:border-primary/70'
            }`}
            style={
              dontShow
                ? {
                    backgroundColor: primaryFill,
                    borderColor: primaryFill,
                    color: 'var(--tray-pin-ink)',
                  }
                : undefined
            }
            aria-hidden="true"
          >
            <Check
              size={12}
              strokeWidth={3}
              className={`transition-[opacity,transform] duration-150 ${
                dontShow ? 'scale-100 opacity-100' : 'scale-75 opacity-0'
              }`}
            />
          </span>
          <span className="text-xs text-muted-foreground transition-colors hover:text-foreground">
            {t('trayPin.dontShow')}
          </span>
        </label>
      )}

      <div className="flex flex-nowrap items-center justify-end gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => onOpenSettings(automatic && dontShow)}
          className="update-secondary inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
        >
          <Settings size={12} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
          {t('trayPin.openSettings')}
        </button>
        <button
          type="button"
          onClick={() => onDismiss(automatic && dontShow)}
          className="update-primary inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
          style={{
            backgroundColor: primaryFill,
            borderColor: primaryFill,
            color: 'var(--tray-pin-ink)',
          }}
        >
          <ThumbsUp size={12} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
          {t('trayPin.gotIt')}
        </button>
      </div>
    </div>
  );
}
