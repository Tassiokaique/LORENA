import React, { useState, useEffect } from 'react';
import { X, ImageOff, VideoOff } from 'lucide-react';
import {
  isVideoMedia,
  getMediaUrl,
  getMediaCaption,
  getMediaDateLabel,
} from './sharedHelpers.js';

export { isVideoMedia, getMediaCaption, getMediaDateLabel } from './sharedHelpers.js';

/**
 * Lightbox em tela cheia para visualização de fotos e reprodução de vídeos clínicos,
 * com suporte a legenda (`observacao || descricao`), tecla Escape e fallback de erro.
 */
export default function MediaLightbox({
  media,
  onClose,
  autoPlayVideo = true,
  errorMessage = 'Não foi possível carregar esta mídia.',
  titleFallback = 'Visualização de Mídia',
  footer = null,
}) {
  const url = getMediaUrl(media);
  const isVideo = isVideoMedia(media);
  const caption = getMediaCaption(media);
  const dateLabel = getMediaDateLabel(media);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [url, media?.id]);

  useEffect(() => {
    if (!media || typeof window === 'undefined') return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [media, onClose]);

  if (!media) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={media.titulo || titleFallback}
      onClick={(e) => {
        if (e.target === e.currentTarget && typeof onClose === 'function') {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-backdrop-smooth"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-4xl w-full max-h-[90vh] flex flex-col justify-between animate-lightbox-zoom"
      >
        <div className="flex items-center justify-between gap-3 text-white pb-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            {media.categoria && (
              <span className="px-2.5 py-0.5 bg-white/20 rounded-full text-xs font-semibold shrink-0">
                {media.categoria}
              </span>
            )}
            <h4 className="font-bold text-sm truncate">
              {media.titulo || titleFallback}
            </h4>
            {dateLabel && (
              <span className="text-xs text-stone-300 shrink-0">{dateLabel}</span>
            )}
          </div>
          {typeof onClose === 'function' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar visualização"
              title="Fechar visualização"
              className="p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer shrink-0"
            >
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex-1 my-2 flex items-center justify-center max-h-[72vh] overflow-hidden">
          {!url || hasError ? (
            <div className="bg-stone-900/90 border border-white/15 rounded-2xl p-8 text-center text-white/80 space-y-2 max-w-md w-full">
              {isVideo ? (
                <VideoOff className="h-10 w-10 mx-auto text-stone-400" aria-hidden="true" />
              ) : (
                <ImageOff className="h-10 w-10 mx-auto text-stone-400" aria-hidden="true" />
              )}
              <p className="text-xs sm:text-sm font-semibold">{errorMessage}</p>
            </div>
          ) : isVideo ? (
            <video
              src={url}
              controls
              playsInline
              autoPlay={autoPlayVideo}
              onError={() => setHasError(true)}
              className="max-h-[72vh] max-w-full rounded-2xl shadow-2xl bg-black"
            />
          ) : (
            <img
              src={url}
              alt={media.titulo || media.categoria || titleFallback}
              onError={() => setHasError(true)}
              className="max-h-[72vh] max-w-full object-contain rounded-2xl shadow-2xl"
            />
          )}
        </div>

        {caption && (
          <div className="mt-2 p-3 bg-white/10 rounded-xl text-white/95 text-xs text-center backdrop-blur-xs">
            {caption}
          </div>
        )}

        {footer && <div className="mt-3">{footer}</div>}
      </div>
    </div>
  );
}
