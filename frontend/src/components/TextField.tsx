import { useEffect, useRef, useState } from 'react';
import { ContextMenu, useTextFieldContextMenu } from './ContextMenu';

interface TextFieldProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: () => void;
  spellCheck?: boolean;
  ariaLabel?: string;
  /** Increment to move focus into the field from outside. */
  focusSignal?: number;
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
  spellCheck = false,
  ariaLabel,
  focusSignal,
}: TextFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const { menuPos, options, closeMenu, onContextMenu, handleChange } = useTextFieldContextMenu(
    inputRef,
    value,
    onChange
  );

  useEffect(() => {
    if (focusSignal === undefined) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [focusSignal]);

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        // The joining space matters: without it the caller's last class and
        // the focus state fuse into one invalid token and the field loses its
        // styling entirely.
        className={focused ? `${className} is-focused` : className}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        autoFocus={autoFocus}
        spellCheck={spellCheck}
        autoComplete="off"
        autoCorrect="off"
        onChange={(event) => handleChange(event as React.ChangeEvent<HTMLInputElement>)}
        onContextMenu={onContextMenu}
        onFocus={() => {
          setFocused(true);
          onFocus?.();
        }}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
      />
      <ContextMenu position={menuPos} options={options} onClose={closeMenu} />
    </>
  );
}
