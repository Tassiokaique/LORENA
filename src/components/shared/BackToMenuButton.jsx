import React from 'react';
import { ChevronLeft } from 'lucide-react';

/**
 * Botão padronizado para retornar ao menu principal (subpágina ou cabeçalho).
 */
export default function BackToMenuButton({
  onClick,
  label = 'Voltar ao Menu Principal',
  variant = 'subpage',
  title,
  className = '',
  disabled = false,
  ...rest
}) {
  const baseClass =
    variant === 'header'
      ? 'inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 bg-[#FAF5F0] hover:bg-[#F3ECE2] text-[#5A3E2D] border border-[#EADBCE] text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer'
      : 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-all shadow-xs cursor-pointer';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title || label}
      className={`${baseClass} ${className}`.trim()}
      {...rest}
    >
      <ChevronLeft className="h-4 w-4 text-[#8C5C4A] shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
