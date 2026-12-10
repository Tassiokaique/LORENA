import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import BackToMenuButton from '../shared/BackToMenuButton.jsx';

/**
 * Fallback de carregamento exibido durante o code-splitting das subpáginas via `React.lazy`.
 */
export function AdminSubpageLoadingFallback({ message = 'Carregando módulo...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center gap-3 text-[#8C5C4A]">
      <Loader2 className="h-7 w-7 animate-spin text-[#C99C48]" aria-hidden="true" />
      <p className="text-xs sm:text-sm font-semibold">{message}</p>
    </div>
  );
}

/**
 * Invólucro compartilhado para todas as subpáginas do painel clínico com botão de retorno e `Suspense`.
 */
export default function AdminSubpageLayout({
  onBackToMenu,
  backLabel = 'Voltar ao Menu de Gestão',
  showBackButton = true,
  children,
}) {
  return (
    <div className="space-y-4 animate-screen-enter">
      {showBackButton && (
        <div className="no-print">
          <BackToMenuButton onClick={onBackToMenu} label={backLabel} />
        </div>
      )}
      <Suspense fallback={<AdminSubpageLoadingFallback />}>
        {children}
      </Suspense>
    </div>
  );
}
