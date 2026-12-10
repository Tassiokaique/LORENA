/**
 * Barramento leve de notificações (Toasts) e diálogos de confirmação,
 * compatível com React no navegador e seguro para importação direta em testes Node.
 */

const toastListeners = new Set();
const confirmListeners = new Set();
const toastTimers = new Map();

let activeToasts = [];
let toastSeq = 0;
let activeConfirm = null;
let pendingConfirmResolver = null;

function emitToasts() {
  const snapshot = [...activeToasts];
  for (const listener of toastListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignora erros em listeners individuais
    }
  }
}

function emitConfirm() {
  const snapshot = activeConfirm ? { ...activeConfirm } : null;
  for (const listener of confirmListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignora erros em listeners individuais
    }
  }
}

/**
 * Remove um toast específico da tela e cancela seu timer pendente.
 *
 * @param {string} id
 */
export function dismissToast(id) {
  const timer = toastTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    toastTimers.delete(id);
  }
  const next = activeToasts.filter((t) => t.id !== id);
  if (next.length !== activeToasts.length) {
    activeToasts = next;
    emitToasts();
  }
}

/**
 * Dispara um toast global no sistema.
 *
 * @param {string} message
 * @param {{ type?: 'info' | 'success' | 'warning' | 'error', durationMs?: number }} [options]
 * @returns {string} ID do toast criado
 */
export function notify(message, { type = 'info', durationMs = 4200 } = {}) {
  const text = typeof message === 'string' ? message.trim() : String(message ?? '').trim();
  if (!text) return '';

  toastSeq += 1;
  const id = `toast-${Date.now()}-${toastSeq}`;
  const toast = { id, message: text, type };

  activeToasts = [...activeToasts.slice(-4), toast];
  emitToasts();

  if (Number.isFinite(durationMs) && durationMs > 0) {
    const timer = setTimeout(() => {
      dismissToast(id);
    }, durationMs);
    toastTimers.set(id, timer);
  }

  return id;
}

export function notifySuccess(message, opts = {}) {
  return notify(message, { ...opts, type: 'success' });
}

export function notifyError(message, opts = {}) {
  return notify(message, { ...opts, type: 'error', durationMs: opts.durationMs ?? 5500 });
}

export function notifyWarning(message, opts = {}) {
  return notify(message, { ...opts, type: 'warning', durationMs: opts.durationMs ?? 5000 });
}

export function notifyInfo(message, opts = {}) {
  return notify(message, { ...opts, type: 'info' });
}

/**
 * Inscreve um listener na lista de toasts ativos e retorna a função de cancelamento.
 *
 * @param {(toasts: Array<{ id: string, message: string, type: string }>) => void} listener
 * @returns {() => void}
 */
export function subscribeToasts(listener) {
  if (typeof listener !== 'function') return () => {};
  toastListeners.add(listener);
  listener([...activeToasts]);
  return () => {
    toastListeners.delete(listener);
  };
}

/**
 * Inscreve um listener no estado do diálogo de confirmação e retorna a função de cancelamento.
 *
 * @param {(dialog: object | null) => void} listener
 * @returns {() => void}
 */
export function subscribeConfirm(listener) {
  if (typeof listener !== 'function') return () => {};
  confirmListeners.add(listener);
  listener(activeConfirm ? { ...activeConfirm } : null);
  return () => {
    confirmListeners.delete(listener);
  };
}

/**
 * Resolve o diálogo de confirmação atual (`true` = confirmado, `false` = cancelado).
 *
 * @param {boolean} result
 */
export function resolveConfirm(result) {
  const resolver = pendingConfirmResolver;
  pendingConfirmResolver = null;
  activeConfirm = null;
  emitConfirm();
  if (typeof resolver === 'function') {
    resolver(Boolean(result));
  }
}

/**
 * Abre o modal global de confirmação e retorna uma Promise<boolean>.
 * Se não houver nenhum `FeedbackHost` montado, recorre ao `window.confirm` (ou `true` em testes sem DOM).
 *
 * @param {{ title?: string, message?: string, confirmLabel?: string, cancelLabel?: string, variant?: 'danger' | 'primary' }} [options]
 * @returns {Promise<boolean>}
 */
export function confirmAction({
  title = 'Confirmar ação',
  message = '',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  variant = 'danger',
} = {}) {
  if (confirmListeners.size === 0) {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      return Promise.resolve(Boolean(window.confirm(message || title)));
    }
    return Promise.resolve(true);
  }

  if (typeof pendingConfirmResolver === 'function') {
    pendingConfirmResolver(false);
    pendingConfirmResolver = null;
  }

  return new Promise((resolve) => {
    pendingConfirmResolver = resolve;
    activeConfirm = {
      title,
      message,
      confirmLabel,
      cancelLabel,
      variant,
    };
    emitConfirm();
  });
}
