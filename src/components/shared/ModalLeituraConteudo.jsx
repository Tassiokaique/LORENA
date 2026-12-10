import React, { useState, useEffect } from 'react';
import { X, Calendar, Share2, ImageOff } from 'lucide-react';
import ModalShell from './ModalShell.jsx';
import {
  isVideoMedia,
  getMediaDateLabel,
  getConteudoBody,
  buildConteudoWhatsAppUrl,
} from './sharedHelpers.js';

export { getConteudoBody, buildConteudoWhatsAppUrl } from './sharedHelpers.js';

/**
 * Modal de leitura completa para orientações e artigos informativos,
 * compatível com `corpo` e legado `conteudo`, mídia de capa (imagem ou vídeo) e compartilhamento WhatsApp.
 */
export default function ModalLeituraConteudo({
  conteudo,
  onClose,
  whatsappClinica = '',
  onShareWhatsApp = null,
  shareLabel = 'Enviar Orientação no WhatsApp',
  closeLabel = 'Fechar',
}) {
  const [mediaError, setMediaError] = useState(false);

  useEffect(() => {
    setMediaError(false);
  }, [conteudo?.id, conteudo?.imagem_url]);

  if (!conteudo) return null;

  const coverUrl =
    typeof conteudo.imagem_url === 'string' && conteudo.imagem_url.trim()
      ? conteudo.imagem_url.trim()
      : '';
  const isCoverVideo = coverUrl
    ? isVideoMedia({ url: coverUrl, tipo: conteudo.tipo })
    : false;
  const bodyText = getConteudoBody(conteudo);
  const dateLabel = getMediaDateLabel(conteudo);
  const whatsAppUrl = buildConteudoWhatsAppUrl(conteudo, whatsappClinica);

  return (
    <ModalShell
      isOpen={Boolean(conteudo)}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      showCloseButton={false}
      bodyClassName="p-0 overflow-y-auto flex-1"
      ariaLabel={conteudo.titulo || 'Leitura de Conteúdo'}
      closeLabel={closeLabel}
    >
      {coverUrl && !mediaError && (
        isCoverVideo ? (
          <video
            src={coverUrl}
            controls
            playsInline
            onError={() => setMediaError(true)}
            className="w-full max-h-64 bg-black object-contain"
          />
        ) : (
          <img
            src={coverUrl}
            alt={conteudo.titulo || 'Imagem do artigo'}
            onError={() => setMediaError(true)}
            className="w-full h-52 object-cover"
          />
        )
      )}

      {coverUrl && mediaError && (
        <div className="bg-stone-100 border-b border-stone-200 px-6 py-3 flex items-center gap-2 text-xs text-stone-500">
          <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Mídia de capa indisponível</span>
        </div>
      )}

      <div className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-1 rounded-full bg-[#FAF5F0] border border-[#EADBCE] text-[#8C5C4A] text-xs font-bold">
              {conteudo.categoria || 'Orientações'}
            </span>
            {dateLabel && (
              <span className="inline-flex items-center gap-1 text-xs text-stone-400">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                {dateLabel}
              </span>
            )}
          </div>

          {typeof onClose === 'function' && (
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              title={closeLabel}
              className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <h2 className="text-lg sm:text-xl font-extrabold text-[#5A3E2D] leading-tight">
          {conteudo.titulo}
        </h2>

        {conteudo.resumo && (
          <p className="text-xs sm:text-sm text-[#8C5C4A] font-medium">
            {conteudo.resumo}
          </p>
        )}

        <div className="text-sm text-stone-700 leading-relaxed whitespace-pre-line border-t border-stone-100 pt-4">
          {bodyText}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-4 border-t border-stone-100">
          {typeof onShareWhatsApp === 'function' ? (
            <button
              type="button"
              onClick={() => onShareWhatsApp(conteudo)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>{shareLabel}</span>
            </button>
          ) : whatsAppUrl ? (
            <a
              href={whatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>{shareLabel}</span>
            </a>
          ) : (
            <span />
          )}

          {typeof onClose === 'function' && (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 bg-[#FAF5F0] hover:bg-[#F3ECE2] text-[#5A3E2D] text-xs font-bold rounded-xl border border-[#EADBCE] transition-all cursor-pointer"
            >
              {closeLabel}
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
