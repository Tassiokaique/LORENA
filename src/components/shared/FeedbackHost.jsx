import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import {
  subscribeToasts,
  subscribeConfirm,
  dismissToast,
  resolveConfirm,
} from '../../lib/feedback.js';

const TOAST_STYLES = {
  success: {
    container: 'bg-white border-emerald-200 text-stone-800 shadow-lg',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Icon: CheckCircle2,
    iconCls: 'text-emerald-600',
  },
  error: {
    container: 'bg-white border-rose-200 text-stone-800 shadow-lg',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    Icon: AlertCircle,
    iconCls: 'text-rose-600',
  },
  warning: {
    container: 'bg-[#FFFDF9] border-amber-300 text-stone-800 shadow-lg',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    Icon: AlertTriangle,
    iconCls: 'text-amber-600',
  },
  info: {
    container: 'bg-[#FAF5F0] border-[#EADBCE] text-[#5A3E2D] shadow-lg',
    badge: 'bg-white text-[#8C5C4A] border-[#EADBCE]',
    Icon: Info,
    iconCls: 'text-[#8C5C4A]',
  },
};

/**
 * Renderiza globalmente os Toasts de feedback e o Modal de Confirmação
 * seguindo a identidade visual Chocolate & Dourado da clínica.
 */
export default function FeedbackHost() {
  const [toasts, setToasts] = useState([]);
  const [confirmDialog, setConfirmDialog] = useState(null);

  useEffect(() => {
    const unsubToasts = subscribeToasts(setToasts);
    const unsubConfirm = subscribeConfirm(setConfirmDialog);
    return () => {
      unsubToasts();
      unsubConfirm();
    };
  }, []);

  useEffect(() => {
    if (!confirmDialog || typeof window === 'undefined') return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        resolveConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmDialog]);

  return (
    <>
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-4 right-4 z-[90] max-w-sm w-[calc(100vw-2rem)] space-y-2 pointer-events-none no-print"
        >
          {toasts.map((toast) => {
            const style = TOAST_STYLES[toast.type] || TOAST_STYLES.info;
            const Icon = style.Icon;
            return (
              <div
                key={toast.id}
                role="status"
                className={`pointer-events-auto flex items-start gap-2.5 p-3.5 rounded-2xl border animate-modal-smooth ${style.container}`}
              >
                <div className={`p-1.5 rounded-xl border shrink-0 ${style.badge}`}>
                  <Icon className={`h-4 w-4 ${style.iconCls}`} aria-hidden="true" />
                </div>
                <p className="text-xs sm:text-[13px] font-semibold leading-snug flex-1 pt-0.5 whitespace-pre-line">
                  {toast.message}
                </p>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Fechar aviso"
                  className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100/70 transition-colors cursor-pointer shrink-0"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={confirmDialog.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) resolveConfirm(false);
          }}
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-backdrop-smooth no-print"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-[#EADBCE] overflow-hidden animate-modal-smooth"
          >
            <div className="bg-gradient-to-r from-[#5A3E2D] to-[#3D281C] px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-[#FFE7AF]" aria-hidden="true" />
                <h3 className="text-sm sm:text-base font-extrabold text-[#FAF5F0]">
                  {confirmDialog.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => resolveConfirm(false)}
                aria-label="Fechar"
                className="p-1 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              <p className="text-xs sm:text-sm text-stone-700 leading-relaxed whitespace-pre-line">
                {confirmDialog.message}
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EADBCE]/60">
                <button
                  type="button"
                  onClick={() => resolveConfirm(false)}
                  className="px-4 py-2 rounded-xl border border-[#EADBCE] bg-[#FAF5F0] hover:bg-[#F3E8DE] text-[#5A3E2D] text-xs font-bold transition-colors cursor-pointer"
                >
                  {confirmDialog.cancelLabel || 'Cancelar'}
                </button>
                <button
                  type="button"
                  onClick={() => resolveConfirm(true)}
                  className={`px-4 py-2 rounded-xl text-white text-xs font-extrabold shadow-sm transition-all cursor-pointer ${
                    confirmDialog.variant === 'primary'
                      ? 'bg-[#5A3E2D] hover:bg-[#473022]'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {confirmDialog.confirmLabel || 'Confirmar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
