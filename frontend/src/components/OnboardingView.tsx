import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Check, CheckCircle2, Globe, Keyboard, Monitor, Search } from 'lucide-react';

import { SOURCE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { LANGUAGE_OPTIONS } from '../i18n/languages';
import type { Settings } from '../types';
import { TintPicker } from './TintPicker';

interface OnboardingViewProps {
  settings: Settings;
  effectiveTheme: 'cyberwords' | 'gray' | 'light';
  onChange: (next: Settings) => void;
  onFinish: () => void;
}

const THEME_OPTIONS = ['cyberwords', 'gray', 'light', 'system'] as const;

export function OnboardingView({
  settings,
  effectiveTheme,
  onChange,
  onFinish,
}: OnboardingViewProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState<0 | 1 | 2>(0);

  const steps = [
    t('onboarding.steps.welcome'),
    t('onboarding.steps.capture'),
    t('onboarding.steps.ready'),
  ];

  const update = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Step dots header */}
      <div className="flex shrink-0 items-center justify-center gap-3 border-b border-border/60 bg-background/35 px-4 py-2">
        {steps.map((label, index) => {
          const active = index === step;
          const done = index < step;
          return (
            <div
              key={label}
              className={`flex items-center gap-1.5 text-[12.5px] font-medium transition-colors ${
                active ? 'text-foreground' : done ? 'text-primary' : 'text-muted-foreground'
              }`}
            >
              <span
                className={`block h-2 rounded-full transition-all ${
                  active ? 'w-5 bg-primary' : done ? 'w-2 bg-primary/70' : 'w-2 bg-border'
                }`}
              />
              <span>{label}</span>
            </div>
          );
        })}
      </div>

      {/* Step body */}
      <div className="scroll-area flex flex-1 flex-col gap-3 px-4 py-3.5 fade-in">
        {step === 0 && (
          <>
            {/* The mark stands on its own. A tinted, bordered box around an
                icon that already has its own rounded square doubled the frame
                and made it look boxed-in rather than branded. */}
            <img
              src="/icon.png"
              alt=""
              className="mx-auto h-11 w-11 rounded-xl object-contain"
              draggable={false}
            />

            <div className="space-y-1 text-center">
              <h2 className="text-[16px] font-bold tracking-tight text-foreground">
                {t('onboarding.step1Title')}
              </h2>
              <p className="mx-auto max-w-[360px] text-[13px] leading-relaxed text-muted-foreground">
                {t('onboarding.step1Sub')}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {t('onboarding.step1Language')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {LANGUAGE_OPTIONS.map((lang) => {
                  const active = settings.ui_language === lang.value;
                  return (
                    <button
                      key={lang.value}
                      type="button"
                      onClick={() => update({ ui_language: lang.value })}
                      className={`rounded-lg border px-3 py-2 text-[13px] font-semibold transition-colors ${
                        active
                          ? 'border-primary bg-primary/15 text-foreground'
                          : 'border-border bg-input/70 text-muted-foreground hover:border-primary/50 hover:text-foreground'
                      }`}
                    >
                      {lang.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {t('onboarding.step1Theme')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {THEME_OPTIONS.map((theme) => {
                  const active = settings.theme === theme;
                  return (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => update({ theme })}
                      className={`flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'border-primary bg-primary/15'
                          : 'border-border bg-input/70 hover:border-primary/50'
                      }`}
                    >
                      <span className="text-[13px] font-semibold text-foreground">
                        {t(`settings.themes.${theme}`)}
                      </span>
                      <span className="text-[12px] leading-snug text-muted-foreground">
                        {t(`onboarding.themeDesc.${theme}`)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* The same accent row Settings draws, active on every theme so
                  the first-run flow is never stuck with the default tint. */}
              <div className="pt-1">
                <TintPicker settings={settings} effectiveTheme={effectiveTheme} onChange={update} />
              </div>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <div className="space-y-1 text-center">
              <h2 className="text-[16px] font-bold tracking-tight text-foreground">
                {t('onboarding.step2Title')}
              </h2>
              <p className="mx-auto max-w-[360px] text-[13px] leading-relaxed text-muted-foreground">
                {t('onboarding.step2Sub')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="block text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {t('onboarding.step2Source')}
                </label>
                <select
                  value={settings.source_language}
                  onChange={(event) => update({ source_language: event.target.value })}
                  className="w-full rounded-lg border border-border bg-input px-2 py-1.5 text-[13px] outline-none focus:border-primary/60"
                >
                  {SOURCE_LANGUAGES.map((language) => (
                    <option key={language.value} value={language.value}>
                      {language.value === 'auto' ? t('panel.autoDetect') : language.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {t('onboarding.step2Target')}
                </label>
                <select
                  value={settings.target_language}
                  onChange={(event) => update({ target_language: event.target.value })}
                  className="w-full rounded-lg border border-border bg-input px-2 py-1.5 text-[13px] outline-none focus:border-primary/60"
                >
                  {TARGET_LANGUAGES.map((language) => (
                    <option key={language.value} value={language.value}>
                      {language.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-border bg-input/60 p-2.5">
              <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {t('onboarding.step2Shortcuts')}
              </div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-foreground">{t('onboarding.step2LookupLabel')}</span>
                <kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 text-[12.5px] font-semibold text-primary">
                  {settings.lookup_shortcut}
                </kbd>
              </div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-foreground">{t('onboarding.step2SearchLabel')}</span>
                <kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 text-[12.5px] font-semibold text-primary">
                  {settings.search_shortcut}
                </kbd>
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-input/60 px-3 py-2.5 transition-colors hover:border-primary/50">
              <input
                type="checkbox"
                checked={settings.shift_click_enabled}
                onChange={(event) => update({ shift_click_enabled: event.target.checked })}
                className="sr-only"
              />
              <span
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                  settings.shift_click_enabled
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-input text-transparent'
                }`}
                aria-hidden="true"
              >
                <Check size={11} strokeWidth={2.6} />
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-foreground">
                  {t('onboarding.step2ClickCapture', {
                    modifier: settings.shift_click_modifier,
                  })}
                </span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">
                  {t('onboarding.step2ClickCaptureHint')}
                </span>
              </span>
            </label>
          </>
        )}

        {step === 2 && (
          <>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-primary/35 bg-primary/15 text-primary">
              <CheckCircle2 size={24} />
            </div>

            <div className="space-y-1 text-center">
              <h2 className="text-[16px] font-bold tracking-tight text-foreground">
                {t('onboarding.step3Title')}
              </h2>
              <p className="mx-auto max-w-[360px] text-[13px] leading-relaxed text-muted-foreground">
                {t('onboarding.step3Sub')}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-input/60 px-3 py-2 text-[13px] text-foreground">
                <Keyboard size={14} className="mt-0.5 shrink-0 text-primary" />
                <span>
                  {t('onboarding.step3TipCursor', { shortcut: settings.lookup_shortcut })}
                </span>
              </div>
              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-input/60 px-3 py-2 text-[13px] text-foreground">
                <Search size={14} className="mt-0.5 shrink-0 text-primary" />
                <span>
                  {t('onboarding.step3TipSearch', { shortcut: settings.search_shortcut })}
                </span>
              </div>
              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-input/60 px-3 py-2 text-[13px] text-foreground">
                <Monitor size={14} className="mt-0.5 shrink-0 text-primary" />
                <span>{t('onboarding.step3TipTray')}</span>
              </div>
            </div>

            <p className="mt-auto text-center text-[12.5px] text-muted-foreground">
              <Globe size={11} className="mr-1 inline align-[-2px]" />
              {t('onboarding.step3Hint')}
            </p>
          </>
        )}
      </div>

      {/* Footer nav */}
      <div className="flex shrink-0 items-center justify-between border-t border-border/60 bg-background/35 px-4 py-2.5">
        <button
          type="button"
          onClick={onFinish}
          className="rounded-lg px-2 py-1 text-[12.5px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          {t('onboarding.skip')}
        </button>

        <div className="flex items-center gap-2">
          {step > 0 && (
            <button
              type="button"
              onClick={() =>
                setStep((current) => (current > 0 ? ((current - 1) as 0 | 1 | 2) : current))
              }
              className="update-secondary"
            >
              {t('onboarding.back')}
            </button>
          )}
          {step < 2 ? (
            <button
              type="button"
              onClick={() =>
                setStep((current) => (current < 2 ? ((current + 1) as 0 | 1 | 2) : current))
              }
              className="update-primary"
            >
              <span>{t('onboarding.next')}</span>
              <ArrowRight size={12} />
            </button>
          ) : (
            <button type="button" onClick={onFinish} className="update-primary">
              <span>{t('onboarding.finish')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
