/**
 * Utilitário de Proteção contra Força Bruta e Rate Limiting no Cliente
 * Mitiga ataques de enumeração e força bruta em PINs de acesso (CVSS 7.5).
 */
import { STORAGE_KEYS } from './constants.js';

const MAX_TENTATIVAS = 5;
const TEMPO_BLOQUEIO_MS = 15 * 60 * 1000; // 15 minutos
const MINUTOS_BLOQUEIO_PADRAO = Math.ceil(TEMPO_BLOQUEIO_MS / (60 * 1000));
const SEGUNDOS_BLOQUEIO_PADRAO = Math.ceil(TEMPO_BLOQUEIO_MS / 1000);

const memoryFallbackStore = new Map();

function getStorageBackend() {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.localStorage &&
      typeof globalThis.localStorage.getItem === 'function' &&
      typeof globalThis.localStorage.setItem === 'function'
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Fallback em memória quando localStorage não está disponível
  }

  return {
    getItem: (key) => (memoryFallbackStore.has(key) ? memoryFallbackStore.get(key) : null),
    setItem: (key, value) => {
      memoryFallbackStore.set(key, String(value));
    },
  };
}

/**
 * Normaliza o identificador sem colapsar chaves alfanuméricas (ex.: 'admin:auth', 'admin_login')
 * para string vazia, enquanto agrupa formatos numéricos equivalentes (ex.: telefone/CPF).
 */
export function normalizarIdentificadorRateLimit(identificador) {
  if (typeof identificador !== 'string') return '';
  const trimmed = identificador.trim();
  if (!trimmed) return '';

  if (/[a-zA-Z]/.test(trimmed)) {
    return trimmed.toLowerCase().replace(/[^a-z0-9_.:@-]/g, '');
  }

  return trimmed.replace(/\D/g, '');
}

function readRateLimitStore() {
  try {
    const storage = getStorageBackend();
    const raw = storage.getItem(STORAGE_KEYS.RATE_LIMIT_PREFIX);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeRateLimitStore(data) {
  try {
    const storage = getStorageBackend();
    storage.setItem(STORAGE_KEYS.RATE_LIMIT_PREFIX, JSON.stringify(data));
  } catch (e) {
    console.warn('Erro ao salvar rate limiter:', e);
  }
}

function getRegistro(idLimpo) {
  const data = readRateLimitStore();
  return data[idLimpo] || null;
}

function salvarRegistro(idLimpo, registro) {
  const data = readRateLimitStore();
  if (registro) {
    data[idLimpo] = registro;
  } else {
    delete data[idLimpo];
  }
  writeRateLimitStore(data);
}

/**
 * Verifica se o identificador está bloqueado temporariamente por excesso de tentativas.
 * Retorna { bloqueado: boolean, minutosRestantes: number, segundosRestantes: number }
 */
export function verificarBloqueio(identificador, now = Date.now()) {
  const idLimpo = normalizarIdentificadorRateLimit(identificador);
  if (!idLimpo) {
    return { bloqueado: false, minutosRestantes: 0, segundosRestantes: 0 };
  }

  const reg = getRegistro(idLimpo);
  if (!reg || !reg.bloqueadoAte) {
    return { bloqueado: false, minutosRestantes: 0, segundosRestantes: 0 };
  }

  if (now >= reg.bloqueadoAte) {
    salvarRegistro(idLimpo, null);
    return { bloqueado: false, minutosRestantes: 0, segundosRestantes: 0 };
  }

  const deltaMs = reg.bloqueadoAte - now;
  return {
    bloqueado: true,
    minutosRestantes: Math.ceil(deltaMs / (60 * 1000)),
    segundosRestantes: Math.ceil(deltaMs / 1000),
  };
}

/**
 * Registra uma falha de autenticação.
 * Aplica atraso progressivo (slowdown) e bloqueia após MAX_TENTATIVAS.
 */
export async function registrarFalha(identificador, options = {}) {
  const idLimpo = normalizarIdentificadorRateLimit(identificador);
  if (!idLimpo) {
    return {
      bloqueado: false,
      minutosRestantes: 0,
      segundosRestantes: 0,
      tentativasRestantes: MAX_TENTATIVAS,
    };
  }

  const agora = typeof options.now === 'number' ? options.now : Date.now();
  let reg = getRegistro(idLimpo);

  if (!reg || (agora - reg.ultimoErro > TEMPO_BLOQUEIO_MS)) {
    reg = { tentativas: 1, ultimoErro: agora, bloqueadoAte: null };
  } else {
    reg.tentativas += 1;
    reg.ultimoErro = agora;
  }

  if (reg.tentativas >= MAX_TENTATIVAS) {
    reg.bloqueadoAte = agora + TEMPO_BLOQUEIO_MS;
    salvarRegistro(idLimpo, reg);
    return {
      bloqueado: true,
      minutosRestantes: MINUTOS_BLOQUEIO_PADRAO,
      segundosRestantes: SEGUNDOS_BLOQUEIO_PADRAO,
      tentativasRestantes: 0,
    };
  }

  salvarRegistro(idLimpo, reg);

  const aplicarSlowdown = options.skipDelay !== true && options.applySlowdown !== false;
  if (aplicarSlowdown && reg.tentativas >= 3) {
    const delayMs = (reg.tentativas - 2) * 1000; // 1s a 2s
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  return {
    bloqueado: false,
    minutosRestantes: 0,
    segundosRestantes: 0,
    tentativasRestantes: Math.max(0, MAX_TENTATIVAS - reg.tentativas),
  };
}

/**
 * Limpa o histórico de tentativas após sucesso na autenticação.
 */
export function limparTentativas(identificador) {
  const idLimpo = normalizarIdentificadorRateLimit(identificador);
  if (!idLimpo) return;
  salvarRegistro(idLimpo, null);
}
