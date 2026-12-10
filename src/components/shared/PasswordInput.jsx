import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/**
 * Campo de senha / PIN com alternância de visibilidade acessível (Eye / EyeOff).
 */
export default function PasswordInput({
  value,
  onChange,
  placeholder = '',
  maxLength,
  minLength,
  inputMode,
  autoComplete,
  required = false,
  autoFocus = false,
  id,
  name,
  className = '',
  inputClassName = '',
  toggleClassName = '',
  ariaLabel,
  disabled = false,
  leftIcon = null,
  variant = 'light',
  defaultVisible = false,
  showLabel = 'Ver senha',
  hideLabel = 'Ocultar senha',
  ...rest
}) {
  const [visible, setVisible] = useState(Boolean(defaultVisible));

  const baseInput =
    variant === 'dark'
      ? 'w-full py-3.5 bg-[#2B1A11] border border-[#E2C17C]/30 focus:border-[#E2C17C] focus:ring-2 focus:ring-[#E2C17C]/25 rounded-2xl text-sm text-[#FAF5F0] placeholder-[#8A7564] outline-none transition-all shadow-inner'
      : 'w-full py-2.5 text-sm border border-stone-300 rounded-xl bg-stone-50 text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#A38F7A]';

  const padLeft = leftIcon ? 'pl-10' : 'pl-3.5';

  return (
    <div className={`relative ${className}`.trim()}>
      {leftIcon && (
        <div className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-stone-400">
          {leftIcon}
        </div>
      )}

      <input
        id={id}
        name={name}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        maxLength={maxLength}
        minLength={minLength}
        inputMode={inputMode}
        autoComplete={autoComplete}
        required={required}
        autoFocus={autoFocus}
        disabled={disabled}
        aria-label={ariaLabel}
        className={`${baseInput} ${padLeft} pr-10 ${inputClassName}`.trim()}
        {...rest}
      />

      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        disabled={disabled}
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        title={visible ? hideLabel : showLabel}
        className={`absolute inset-y-0 right-0 pr-3 flex items-center transition-colors cursor-pointer disabled:opacity-50 ${
          variant === 'dark'
            ? 'text-[#A38F7A] hover:text-[#E2C17C]'
            : 'text-stone-400 hover:text-stone-700'
        } ${toggleClassName}`.trim()}
      >
        {visible ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
