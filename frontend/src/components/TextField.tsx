import { useEffect, useRef, useState, type RefObject } from 'react';
import { ContextMenu, useTextFieldContextMenu } from './ContextMenu';

interface TextFieldProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  spellCheck?: boolean;
  ariaLabel?: string;
  /** Increment to move focus into the field from outside. */
  focusSignal?: number;
  /** Text-like inputs only: a numeric field is still an editable text field. */
  type?: 'text' | 'search' | 'number';
  min?: number;
  max?: number;
  step?: number;
  /** Optional external ref for the inner input, used by dialog focus traps. */
  inputRef?: RefObject<HTMLInputElement>;
  'aria-keyshortcuts'?: string;
}

/**
 * The single text input used across CyberWords.
 *
 * Every surface that needs typing goes through this component so the styled
 * context menu, the controlled undo stack and the themed styling cannot drift
 * apart between the search bar and the settings fields.
 */
export function TextField({
  value,
  onChange,
  placeholder,
  className = '',
  autoFocus = false,
  onKeyDown,
  onFocus,
  onBlur,
  spellCheck = false,
  ariaLabel,
  focusSignal,
  type = 'text',
  min,
  max,
  step,
  inputRef: externalInputRef,
  'aria-keyshortcuts': ariaKeyShortcuts,
}: TextFieldProps) {
  const localInputRef = useRef<HTMLInputElement>(null);
  const inputRef = externalInputRef ?? localInputRef;
  const [focused, setFocused] = useState(false);
  const { menuPos, options, closeMenu, onContextMenu, handleChange, handleKeyDown } =
    useTextFieldContextMenu(inputRef, value, onChange);

  useEffect(() => {
    if (focusSignal === undefined) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [focusSignal, inputRef]);

  return (
    <>
      <input
        ref={inputRef}
        type={type}
        // The joining space matters: without it the caller's last class and
        // the focus state fuse into one invalid token and the field loses its
        // styling entirely.
        className={focused ? `${className} is-focused` : className}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        aria-keyshortcuts={ariaKeyShortcuts}
        autoFocus={autoFocus}
        spellCheck={spellCheck}
        autoComplete="off"
        autoCorrect="off"
        min={type === 'number' ? min : undefined}
        max={type === 'number' ? max : undefined}
        step={type === 'number' ? step : undefined}
        onChange={(event) => handleChange(event as React.ChangeEvent<HTMLInputElement>)}
        onContextMenu={onContextMenu}
        onFocus={() => {
          setFocused(true);
          onFocus?.();
        }}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        onKeyDown={(event) => {
          handleKeyDown(event);
          if (!event.defaultPrevented) onKeyDown?.(event);
        }}
      />
      <ContextMenu position={menuPos} options={options} onClose={closeMenu} />
    </>
  );
}
