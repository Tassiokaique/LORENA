import React, { useEffect, useId } from 'react';
import { X } from 'lucide-react';

/**
 * Contêiner modal acessível e reutilizável com fechamento por Escape/backdrop e suporte a bottom-sheet mobile.
 */
export default function ModalShell({
  isOpen,
  onClose,
  title = null,
  subtitle = null,
  icon = null,
  headerContent = null,
  maxWidthClass = 'max-w-md',
  headerClassName = 'bg-[#5A3E2D] p-5 text-white',
  panelClassName = '',
  bodyClassName = 'p-6 overflow-y-auto flex-1',
  closeLabel = 'Fechar',
  showCloseButton = true,
  closeOnBackdrop = true,
  closeOnEscape = true,
  mobileSheet = false,
  zIndexClass = 'z-50',
  ariaLabel,
  footer = null,
  children,
}) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen || !closeOnEscape || typeof window === 'undefined') {
      return undefined;
    }

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeOnEscape, onClose]);

  if (!isOpen) return null;

  const hasStandardHeader = Boolean(title || subtitle || icon);
  const renderHeader = Boolean(headerContent || hasStandardHeader);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={title && !headerContent ? titleId : undefined}
      aria-label={!title || headerContent ? ariaLabel || closeLabel : undefined}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget && typeof onClose === 'function') {
          onClose();
        }
      }}
      className={`fixed inset-0 ${zIndexClass} flex ${
        mobileSheet ? 'items-end sm:items-center p-0 sm:p-4' : 'items-center justify-center p-4'
      } justify-center bg-black/60 backdrop-blur-md animate-backdrop-smooth`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-white ${
          mobileSheet
            ? 'rounded-t-3xl sm:rounded-3xl animate-sheet-mobile'
            : 'rounded-3xl animate-modal-smooth'
        } ${maxWidthClass} w-full max-h-[92vh] flex flex-col shadow-2xl border border-[#EADBCE] overflow-hidden ${panelClassName}`.trim()}
      >
        {renderHeader && (
          <div className={`relative shrink-0 ${headerClassName}`.trim()}>
            {headerContent ? (
              <>
                {headerContent}
                {showCloseButton && typeof onClose === 'function' && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={closeLabel}
                    title={closeLabel}
                    className="absolute top-4 right-4 p-1.5 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                )}
              </>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {icon && <div className="shrink-0">{icon}</div>}
                  <div className="min-w-0">
                    {title && (
                      <h3 id={titleId} className="font-extrabold text-sm sm:text-base text-[#FAF5F0] truncate">
                        {title}
                      </h3>
                    )}
                    {subtitle && (
                      <p className="text-[11px] text-[#D8C4B2] truncate">{subtitle}</p>
                    )}
                  </div>
                </div>
                {showCloseButton && typeof onClose === 'function' && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={closeLabel}
                    title={closeLabel}
                    className="p-1.5 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className={bodyClassName}>{children}</div>

        {footer && <div className="shrink-0">{footer}</div>}
      </div>
    </div>
  );
}
