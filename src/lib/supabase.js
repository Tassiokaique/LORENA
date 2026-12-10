import { createClient } from '@supabase/supabase-js';
import { STORAGE_KEYS } from './constants.js';
import { secureStorage } from './secureStorage.js';

function getSupabaseEnv() {
  const env =
    typeof import.meta !== 'undefined' && import.meta && import.meta.env
      ? import.meta.env
      : {};
  return {
    supabaseUrl: env.VITE_SUPABASE_URL || '',
    supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY || '',
  };
}

const { supabaseUrl, supabaseAnonKey } = getSupabaseEnv();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseUrl !== 'https://sua-id.supabase.co'
);

function readLocalStorageFallback(key) {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.localStorage &&
      typeof globalThis.localStorage.getItem === 'function'
    ) {
      return globalThis.localStorage.getItem(key);
    }
  } catch {
    // Ignora falha em ambientes sem localStorage
  }
  return null;
}

function getSessaoAtual() {
  try {
    const sessao = secureStorage.getItem(STORAGE_KEYS.SESSAO, null);
    return sessao && typeof sessao === 'object' ? sessao : null;
  } catch {
    return null;
  }
}

/**
 * Retorna a chave administrativa salva quando uma sessão de admin estiver autenticada.
 * Esse cabeçalho é transmitido com segurança para validar políticas RLS específicas no PostgreSQL.
 */
export function getAdminToken() {
  try {
    const sessao = getSessaoAtual();
    if (sessao?.tipo === 'admin') {
      const sessionToken =
        secureStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN, null) ??
        readLocalStorageFallback(STORAGE_KEYS.ADMIN_TOKEN);
      if (sessionToken !== null && sessionToken !== undefined) {
        const normalizedToken = String(sessionToken).trim();
        if (normalizedToken) return normalizedToken;
      }

      const saved =
        secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD, null) ??
        readLocalStorageFallback(STORAGE_KEYS.ADMIN_PWD);
      if (saved === null || saved === undefined) return null;
      const normalized = String(saved).trim();
      return normalized || null;
    }
  } catch (e) {
    console.warn('Erro ao ler token administrativo:', e);
  }
  return null;
}

/**
 * Retorna os cabeçalhos de titularidade do paciente (`x-paciente-id` e `x-paciente-codigo`)
 * exigidos pelas políticas RLS `is_paciente_owner` no PostgreSQL.
 */
export function getPacienteAuthHeaders() {
  try {
    const sessao = getSessaoAtual();
    if (sessao?.tipo === 'paciente' && sessao?.paciente?.id && sessao?.paciente?.codigo_acesso) {
      const pacienteId = String(sessao.paciente.id).trim();
      const pacienteCodigo = String(sessao.paciente.codigo_acesso).trim();
      if (pacienteId && pacienteCodigo) {
        return {
          'x-paciente-id': pacienteId,
          'x-paciente-codigo': pacienteCodigo,
        };
      }
    }
  } catch (e) {
    console.warn('Erro ao ler cabeçalhos do paciente:', e);
  }
  return {};
}

/**
 * Resolve dinamicamente os cabeçalhos de autenticação conforme o tipo de sessão ativa.
 */
export function getDynamicAuthHeaders() {
  const sessao = getSessaoAtual();
  if (sessao?.tipo === 'admin') {
    const token = getAdminToken();
    return token ? { 'x-admin-key': token } : {};
  }
  if (sessao?.tipo === 'paciente') {
    return getPacienteAuthHeaders();
  }
  return {};
}

/**
 * Cria um wrapper de `fetch` que injeta cabeçalhos dinâmicos de RLS sem sobrescrever cabeçalhos explícitos.
 */
export function createSupabaseFetch(fetchImpl = (...args) => globalThis.fetch(...args)) {
  return (url, options = {}) => {
    const headers = new Headers(options?.headers || {});
    const dynamicHeaders = getDynamicAuthHeaders();

    for (const [key, value] of Object.entries(dynamicHeaders)) {
      if (value && !headers.has(key)) {
        headers.set(key, value);
      }
    }

    return fetchImpl(url, { ...options, headers });
  };
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        fetch: createSupabaseFetch(),
      },
    })
  : null;
