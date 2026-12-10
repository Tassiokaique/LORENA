import React from 'react';
import { ChevronRight, Sparkles } from 'lucide-react';

/**
 * Item de Menu em Formato de Lista Arredondada em 3D
 * Ocupa toda a largura da tela com toque confortável e acabamento luxuoso.
 */
export default function CardMenu3D({
  icon: Icon,
  badgeText,
  title,
  subtitle,
  onClick,
  gradient = 'from-[#5A3E2D] to-[#3D281C]',
  iconBg = 'bg-[#FAF5F0]',
  iconColor = 'text-[#5A3E2D]',
  highlight = false,
  className = ''
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative w-full text-left p-4 sm:p-5 rounded-2xl sm:rounded-3xl transition-all duration-300 transform hover:-translate-y-0.5 active:scale-[0.99] select-none overflow-hidden flex items-center justify-between gap-3.5 sm:gap-4 ${
        highlight
          ? 'bg-gradient-to-r from-[#5A3E2D] via-[#482F21] to-[#2E1B11] text-white shadow-[0_12px_28px_-6px_rgba(90,62,45,0.35)] border border-[#E2C17C]/40'
          : 'bg-white text-stone-800 shadow-[0_6px_20px_-4px_rgba(90,62,45,0.08)] border border-[#EADBCE] hover:border-[#D8C4B2] hover:shadow-[0_12px_24px_-4px_rgba(90,62,45,0.14)]'
      } ${className}`}
    >
      {/* Brilho Superior Curvo (Glass Gloss) */}
      <div className="absolute top-0 left-4 right-4 h-1/2 bg-gradient-to-b from-white/15 to-transparent rounded-t-2xl pointer-events-none" />

      {/* Reflexo Dinâmico ao passar o mouse */}
      <div className="absolute inset-0 rounded-2xl sm:rounded-3xl overflow-hidden pointer-events-none">
        <div className="absolute -inset-full w-[200%] h-[200%] bg-gradient-to-r from-transparent via-white/15 to-transparent -rotate-45 translate-x-[-120%] group-hover:translate-x-[120%] transition-transform duration-1000" />
      </div>

      {/* Lado Esquerdo: Ícone 3D Redondo com Relevo Tátil */}
      <div
        className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl sm:rounded-full flex items-center justify-center shadow-[0_6px_14px_rgba(0,0,0,0.1)] border flex-shrink-0 transition-transform group-hover:scale-105 duration-300 ${
          highlight
            ? 'bg-gradient-to-br from-[#FFE7AF] via-[#E2C17C] to-[#C99C48] text-[#2E1B11] border-[#FFF5D6]'
            : `${iconBg} ${iconColor} border-[#EADBCE]`
        }`}
      >
        <Icon className="h-6 w-6 sm:h-7 sm:w-7" />
      </div>

      {/* Centro: Título e Subtítulo Explicativo */}
      <div className="relative z-10 flex-1 min-w-0 pr-1">
        <div className="flex items-center gap-2">
          <h3
            className={`text-sm sm:text-base font-extrabold tracking-tight truncate ${
              highlight ? 'text-[#FAF5F0]' : 'text-[#5A3E2D]'
            }`}
          >
            {title}
          </h3>
        </div>
        <p
          className={`text-xs sm:text-sm truncate mt-0.5 ${
            highlight ? 'text-[#D8C4B2]' : 'text-stone-500'
          }`}
        >
          {subtitle}
        </p>
      </div>

      {/* Lado Direito: Badge Arredondada + Botão Seta Redondo */}
      <div className="relative z-10 flex items-center gap-2 flex-shrink-0">
        {badgeText && (
          <span
            className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full shadow-xs ${
              highlight
                ? 'bg-white/20 text-[#FFE7AF] border border-white/20'
                : 'bg-[#FAF5F0] text-[#5A3E2D] border border-[#EADBCE]'
            }`}
          >
            <Sparkles className="h-2.5 w-2.5 flex-shrink-0" />
            <span>{badgeText}</span>
          </span>
        )}
        <div
          className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-all shadow-2xs ${
            highlight
              ? 'bg-white/20 text-[#FFE7AF] group-hover:bg-white/30'
              : 'bg-[#FAF5F0] text-[#8C5C4A] group-hover:bg-[#5A3E2D] group-hover:text-white'
          }`}
        >
          <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 transform group-hover:translate-x-0.5 transition-transform" />
        </div>
      </div>
    </button>
  );
}
