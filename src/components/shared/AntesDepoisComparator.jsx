import React, { useState, useEffect } from 'react';
import { Sparkles, X, ImageOff } from 'lucide-react';
import {
  filterComparableImages,
  resolveComparablePair,
  getComparableItemKey,
  getMediaUrl,
  getMediaCaption,
  getMediaDateLabel,
} from './sharedHelpers.js';

export {
  filterComparableImages,
  resolveComparablePair,
  getComparableItemKey,
} from './sharedHelpers.js';

/**
 * Comparador lado a lado de imagens Antes & Depois com seletores individuais e fallback seguro.
 * Vídeos são filtrados automaticamente via `filterComparableImages`.
 */
export default function AntesDepoisComparator({
  midias = [],
  title = 'Comparativo de Transformação (Antes & Depois)',
  emptyMessage = 'Para comparar, cadastre pelo menos 1 foto classificada como "Antes" e 1 foto como "Depois".',
  onClose = null,
  onSelectMedia = null,
  variant = 'light',
  className = '',
}) {
  const [fotoAntesId, setFotoAntesId] = useState('');
  const [fotoDepoisId, setFotoDepoisId] = useState('');
  const [antesError, setAntesError] = useState(false);
  const [depoisError, setDepoisError] = useState(false);

  const { antes, depois, fotoAntes, fotoDepois, hasPair } = resolveComparablePair(
    midias,
    fotoAntesId,
    fotoDepoisId
  );

  const antesUrl = getMediaUrl(fotoAntes);
  const depoisUrl = getMediaUrl(fotoDepois);

  useEffect(() => {
    setAntesError(false);
  }, [antesUrl]);

  useEffect(() => {
    setDepoisError(false);
  }, [depoisUrl]);

  const isDark = variant === 'dark';

  const containerClass = isDark
    ? 'bg-slate-900 rounded-2xl p-4 sm:p-5 text-white border border-slate-800 space-y-4 animate-screen-enter'
    : 'bg-white p-5 rounded-3xl border border-[#EADBCE] shadow-sm text-[#5A3E2D] space-y-4 animate-screen-enter';

  const selectClass = isDark
    ? 'bg-slate-800 border border-slate-700 text-xs text-white rounded-lg px-2.5 py-1.5 outline-none max-w-[180px]'
    : 'bg-[#FAF5F0] border border-[#EADBCE] text-xs text-[#5A3E2D] rounded-lg px-2.5 py-1.5 outline-none max-w-[180px]';

  const frameClass = isDark
    ? 'aspect-4/3 bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 relative'
    : 'aspect-4/3 bg-[#FAF5F0] rounded-2xl overflow-hidden border border-[#EADBCE] relative';

  const renderSlot = ({
    slotLabel,
    badgeLabel,
    badgeClass,
    list,
    selectedItem,
    selectedUrl,
    hasImgError,
    onImgError,
    onChangeId,
    selectAriaLabel,
  }) => {
    const caption = getMediaCaption(selectedItem);
    const dateLabel = getMediaDateLabel(selectedItem);
    const selectedIdx = selectedItem ? list.indexOf(selectedItem) : -1;
    const selectedValue =
      selectedItem && selectedIdx !== -1 ? getComparableItemKey(selectedItem, selectedIdx) : '';

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${badgeClass}`}>
            {badgeLabel}
          </span>

          {list.length > 1 && (
            <select
              aria-label={selectAriaLabel}
              value={selectedValue}
              onChange={(e) => onChangeId(e.target.value)}
              className={selectClass}
            >
              {list.map((item, idx) => {
                const itemKey = getComparableItemKey(item, idx);
                return (
                  <option key={itemKey} value={itemKey}>
                    {item.titulo || getMediaDateLabel(item) || `${slotLabel} #${idx + 1}`}
                  </option>
                );
              })}
            </select>
          )}
        </div>

        <div
          onClick={() => {
            if (typeof onSelectMedia === 'function' && selectedItem) {
              onSelectMedia(selectedItem);
            }
          }}
          className={`${frameClass} ${typeof onSelectMedia === 'function' ? 'cursor-pointer group' : ''}`.trim()}
        >
          {!selectedUrl || hasImgError ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-stone-400 p-4 text-center">
              <ImageOff className="h-7 w-7 opacity-75" aria-hidden="true" />
              <span className="text-xs font-semibold">Imagem indisponível</span>
            </div>
          ) : (
            <img
              src={selectedUrl}
              alt={selectedItem?.titulo || slotLabel}
              onError={onImgError}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          )}
        </div>

        {(selectedItem?.titulo || dateLabel || caption) && (
          <div className={`text-xs space-y-0.5 ${isDark ? 'text-slate-300' : 'text-stone-600'}`}>
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="truncate">{selectedItem?.titulo || slotLabel}</span>
              {dateLabel && <span className="text-[11px] opacity-80 shrink-0">{dateLabel}</span>}
            </div>
            {caption && <p className="text-[11px] opacity-85 line-clamp-2">{caption}</p>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`${containerClass} ${className}`.trim()}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className={`h-4 w-4 shrink-0 ${isDark ? 'text-amber-400' : 'text-[#C99C48]'}`} aria-hidden="true" />
          <h4 className="font-extrabold text-sm sm:text-base truncate">{title}</h4>
        </div>

        {typeof onClose === 'function' && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar comparador"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0 ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                : 'bg-[#FAF5F0] hover:bg-[#F3ECE2] text-[#5A3E2D] border border-[#EADBCE]'
            }`}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Fechar</span>
          </button>
        )}
      </div>

      {!hasPair ? (
        <div
          className={`p-4 rounded-2xl text-xs sm:text-sm text-center ${
            isDark
              ? 'bg-slate-800/70 text-slate-300 border border-slate-700'
              : 'bg-[#FAF5F0] text-[#8C5C4A] border border-[#EADBCE]'
          }`}
        >
          {emptyMessage}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {renderSlot({
            slotLabel: 'Antes do Tratamento',
            badgeLabel: 'Antes',
            badgeClass: isDark ? 'bg-amber-500/20 text-amber-300' : 'bg-amber-100 text-amber-800',
            list: antes,
            selectedItem: fotoAntes,
            selectedUrl: antesUrl,
            hasImgError: antesError,
            onImgError: () => setAntesError(true),
            onChangeId: setFotoAntesId,
            selectAriaLabel: 'Selecionar foto Antes',
          })}
          {renderSlot({
            slotLabel: 'Resultado / Depois',
            badgeLabel: 'Depois',
            badgeClass: isDark ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-100 text-emerald-800',
            list: depois,
            selectedItem: fotoDepois,
            selectedUrl: depoisUrl,
            hasImgError: depoisError,
            onImgError: () => setDepoisError(true),
            onChangeId: setFotoDepoisId,
            selectAriaLabel: 'Selecionar foto Depois',
          })}
        </div>
      )}
    </div>
  );
}
