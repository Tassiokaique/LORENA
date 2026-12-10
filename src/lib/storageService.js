import { STORAGE_BUCKET_PRONTUARIOS } from './constants.js';
import { supabase } from './supabase.js';

// Cache em memória de Signed URLs com timestamp de expiração para máxima performance
const signedUrlCache = new Map();

export function limparCacheUrlsAssinadas() {
  signedUrlCache.clear();
}

function safeDecodeURIComponent(valor) {
  try {
    return decodeURIComponent(valor);
  } catch {
    return valor;
  }
}

function stripQueryAndHash(valor) {
  return valor.split('#')[0].split('?')[0];
}

function decodeBase64Url(segment) {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  if (typeof atob === 'function') {
    return atob(padded);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }
  return '';
}

/**
 * Extrai o timestamp `exp` (em ms) do JWT contido no query param `token=` de uma URL assinada do Supabase.
 * Retorna `null` se o token estiver ausente, malformado ou sem `exp` numérico.
 */
export function extrairExpiracaoTokenJwt(url) {
  if (!url || typeof url !== 'string') return null;

  let token = '';
  try {
    const parsed = new URL(url, 'https://placeholder.local');
    token = parsed.searchParams.get('token') || '';
  } catch {
    const match = url.match(/[?&]token=([^&#]+)/);
    token = match ? match[1] : '';
  }

  if (!token) return null;
  const parts = token.split('.');
  if (parts.length < 2 || !parts[1]) return null;

  try {
    const jsonText = decodeBase64Url(parts[1]);
    if (!jsonText) return null;
    const payload = JSON.parse(jsonText);
    if (typeof payload?.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Extrai o caminho relativo do objeto dentro do bucket `prontuarios`.
 * Exemplo: 'https://.../storage/v1/object/public/prontuarios/123/foto.jpg' -> '123/foto.jpg'
 * Retorna `null` para `data:`, `blob:`, assets estáticos locais (`/dra-lorena.jpg`) e URLs externas.
 */
export function extrairCaminhoStorage(urlOuCaminho) {
  if (!urlOuCaminho || typeof urlOuCaminho !== 'string') return null;

  const trimmed = urlOuCaminho.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return null;
  }

  const bucketSegment = `/${STORAGE_BUCKET_PRONTUARIOS}/`;
  const idx = trimmed.indexOf(bucketSegment);
  if (idx !== -1) {
    const rawPath = stripQueryAndHash(trimmed.slice(idx + bucketSegment.length)).replace(/^\/+/, '');
    const decoded = safeDecodeURIComponent(rawPath).trim();
    return decoded || null;
  }

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/')
  ) {
    return null;
  }

  let relPath = stripQueryAndHash(trimmed);
  const bucketPrefix = `${STORAGE_BUCKET_PRONTUARIOS}/`;
  if (relPath.startsWith(bucketPrefix)) {
    relPath = relPath.slice(bucketPrefix.length);
  }
  relPath = relPath.replace(/^\/+/, '');
  const decoded = safeDecodeURIComponent(relPath).trim();
  return decoded || null;
}

/**
 * Converte com segurança uma URL pública, assinada (reassinando se expirada/inválida) ou caminho relativo
 * em uma Signed URL temporária válida.
 *
 * @param {string} urlOuCaminho Caminho ou URL da mídia
 * @param {number} expiresIn Validade em segundos (padrão: 86400 = 24 horas)
 * @param {object} supabaseClient Cliente Supabase opcional para injeção em testes
 * @returns {Promise<string | null>} URL assinada válida para visualização ou `null` se inválido/falhar
 */
export async function obterUrlSegura(urlOuCaminho, expiresIn = 86400, supabaseClient = supabase) {
  if (!urlOuCaminho || typeof urlOuCaminho !== 'string') return null;

  const trimmed = urlOuCaminho.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  const caminho = extrairCaminhoStorage(trimmed);
  if (!caminho) {
    if (
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('/')
    ) {
      return trimmed;
    }
    return null;
  }

  const ttl = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 86400;
  const safetyMarginSec = ttl > 10 ? Math.min(300, Math.floor(ttl * 0.1)) : 0;
  const safetyMarginMs = safetyMarginSec * 1000;
  const cacheKey = `${caminho}_${ttl}`;

  const emCache = signedUrlCache.get(cacheKey);
  if (emCache && emCache.expiraEm > Date.now()) {
    return emCache.url;
  }

  if (trimmed.includes('/storage/v1/object/sign/')) {
    const tokenExpMs = extrairExpiracaoTokenJwt(trimmed);
    const agora = Date.now();
    if (tokenExpMs !== null && tokenExpMs - safetyMarginMs > agora) {
      const ttlExpMs = agora + Math.max(0, ttl - safetyMarginSec) * 1000;
      signedUrlCache.set(cacheKey, {
        url: trimmed,
        expiraEm: Math.min(tokenExpMs - safetyMarginMs, ttlExpMs),
      });
      return trimmed;
    }
  }

  if (!supabaseClient?.storage) {
    return null;
  }

  try {
    const { data, error } = await supabaseClient.storage
      .from(STORAGE_BUCKET_PRONTUARIOS)
      .createSignedUrl(caminho, ttl);

    if (!error && data?.signedUrl) {
      signedUrlCache.set(cacheKey, {
        url: data.signedUrl,
        expiraEm: Date.now() + Math.max(0, ttl - safetyMarginSec) * 1000,
      });
      return data.signedUrl;
    }
  } catch (err) {
    console.warn('Falha ao gerar Signed URL segura para prontuário:', err);
  }

  return null;
}

/**
 * Resolve em lote as URLs assinadas de uma lista de mídias de prontuário ou conteúdos.
 *
 * @param {Array} midias Lista de mídias/itens
 * @param {number} expiresIn Validade em segundos
 * @param {object} supabaseClient Cliente Supabase opcional
 * @param {string} campo Nome do campo de URL/caminho (padrão: `'url'`)
 * @returns {Promise<Array>} Lista com URLs assinadas e protegidas
 */
export async function resolverMidiasSeguras(
  midias,
  expiresIn = 86400,
  supabaseClient = supabase,
  campo = 'url'
) {
  if (!Array.isArray(midias) || midias.length === 0) return [];

  return Promise.all(
    midias.map(async (m) => {
      if (!m || typeof m !== 'object') return m;
      const valor = m[campo];
      if (!valor) return { ...m };
      const urlSegura = await obterUrlSegura(valor, expiresIn, supabaseClient);
      return {
        ...m,
        [campo]: urlSegura ?? valor,
      };
    })
  );
}
