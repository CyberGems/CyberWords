import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronUp, X } from 'lucide-react';

import { TrayPinAnimation } from './TrayPinAnimation';
import { Tooltip } from './Tooltip';

interface TrayPinViewProps {
  automatic: boolean;
  onDismiss: (dontShow: boolean) => void;
  onOpenSettings: (dontShow: boolean) => void;
  onResize?: (height: number) => void;
}

export function TrayPinView({ automatic, onDismiss, onOpenSettings, onResize }: TrayPinViewProps) {
  const { t, i18n } = useTranslation();
  const [dontShow, setDontShow] = useState(automatic);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastHeightRef = useRef<number>(0);

  useEffect(() => {
    setDontShow(automatic);
  }, [automatic]);

  useLayoutEffect(() => {
    const node = contentRef.current;
    if (!node || !onResize) return;

    const measure = () => {
      const next = Math.min(400, Math.max(210, Math.ceil(node.getBoundingClientRect().height) + 2));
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
        <img
          src="/icon.png"
          alt=""
          className="h-6 w-6 shrink-0 rounded-md object-contain"
          draggable={false}
        />
        <h2 className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-foreground">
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

      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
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
        <label className="inline-flex cursor-pointer select-none items-center gap-2 pt-0.5">
          <input
            type="checkbox"
            checked={dontShow}
            onChange={(event) => setDontShow(event.target.checked)}
            className="sr-only"
          />
          <span
            className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
              dontShow
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-input text-transparent'
            }`}
            aria-hidden="true"
          >
            <Check size={11} strokeWidth={2.6} />
          </span>
          <span className="text-[11px] text-muted-foreground">{t('trayPin.dontShow')}</span>
        </label>
      )}

      <div className="flex items-center justify-end gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => onDismiss(automatic && dontShow)}
          className="update-secondary"
        >
          {t('trayPin.gotIt')}
        </button>
        <button
          type="button"
          onClick={() => onOpenSettings(automatic && dontShow)}
          className="update-primary"
        >
          {t('trayPin.openSettings')}
        </button>
      </div>
    </div>
  );
}
