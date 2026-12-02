import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronUp } from 'lucide-react';

import { TrayPinAnimation } from './TrayPinAnimation';

interface TrayPinViewProps {
  automatic: boolean;
  onDismiss: (dontShow: boolean) => void;
  onOpenSettings: (dontShow: boolean) => void;
}

export function TrayPinView({
  automatic,
  onDismiss,
  onOpenSettings,
}: TrayPinViewProps) {
  const { t } = useTranslation();
  const [dontShow, setDontShow] = useState(automatic);

  useEffect(() => {
    setDontShow(automatic);
  }, [automatic]);

  return (
    <div className="scroll-area fade-in flex flex-col gap-3 px-4 py-3">
      <div className="flex items-center gap-2.5">
        <img
          src="/icon.png"
          alt=""
          className="h-6 w-6 shrink-0 rounded-md object-contain"
          draggable={false}
        />
        <h2 className="text-[13px] font-semibold leading-snug text-foreground">
          {t('trayPin.title')}
        </h2>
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
        <label className="inline-flex cursor-pointer items-center gap-2 select-none">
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
          <span className="text-[11px] text-muted-foreground">
            {t('trayPin.dontShow')}
          </span>
        </label>
      )}

      <div className="mt-auto flex items-center justify-end gap-2 pt-1">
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
