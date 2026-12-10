import { formatDateBR, buildWhatsAppUrl } from '../../lib/formatters.js';

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'webm',
  'mov',
  'm4v',
  'ogg',
  'ogv',
  'avi',
  'mkv',
]);

function extractExtensionFromUrl(url) {
  const clean = String(url || '')
    .trim()
    .toLowerCase()
    .split('#')[0]
    .split('?')[0];
  if (!clean) return '';
  const lastSegment = clean.split('/').pop() || '';
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx === -1 || dotIdx === lastSegment.length - 1) return '';
  return lastSegment.slice(dotIdx + 1);
}

/**
 * Detecta se um item de mídia (objeto ou URL/data-URL) corresponde a um vídeo.
 * Não confia apenas na categoria textual para evitar falso positivo em capas de imagem.
 *
 * @param {string | Record<string, any> | null | undefined} media
 * @returns {boolean}
 */
export function isVideoMedia(media) {
  if (!media) return false;

  if (typeof media === 'string') {
    const normalized = media.trim().toLowerCase();
    if (!normalized) return false;
    if (normalized.startsWith('data:video/')) return true;
    return VIDEO_EXTENSIONS.has(extractExtensionFromUrl(normalized));
  }

  if (typeof media === 'object') {
    const tipo = String(media.tipo || '').trim().toLowerCase();
    if (tipo === 'video') return true;

    const mime = String(media.mimeType || media.type || '').trim().toLowerCase();
    if (mime.startsWith('video/')) return true;

    const candidateUrl = getMediaUrl(media);
    if (candidateUrl) {
      return isVideoMedia(candidateUrl);
    }
  }

  return false;
}

/**
 * Extrai a URL principal de um objeto de mídia (`url` ou `imagem_url`).
 *
 * @param {Record<string, any> | null | undefined} media
 * @returns {string}
 */
export function getMediaUrl(media) {
  if (!media || typeof media !== 'object') return '';
  if (typeof media.url === 'string' && media.url.trim()) {
    return media.url.trim();
  }
  if (typeof media.imagem_url === 'string' && media.imagem_url.trim()) {
    return media.imagem_url.trim();
  }
  return '';
}

/**
 * Extrai a legenda de um objeto de mídia priorizando `observacao` sobre o campo legado `descricao`.
 *
 * @param {Record<string, any> | null | undefined} media
 * @returns {string}
 */
export function getMediaCaption(media) {
  if (!media || typeof media !== 'object') return '';
  if (typeof media.observacao === 'string' && media.observacao.trim().length > 0) {
    return media.observacao.trim();
  }
  if (typeof media.descricao === 'string' && media.descricao.trim().length > 0) {
    return media.descricao.trim();
  }
  return '';
}

/**
 * Formata a data de registro de uma mídia em `DD/MM/YYYY` ou preserva rótulo textual (ex.: `'Outubro 2026'`).
 *
 * @param {Record<string, any> | null | undefined} media
 * @returns {string}
 */
export function getMediaDateLabel(media) {
  if (!media || typeof media !== 'object') return '';
  const candidates = [media.data_registro, media.data, media.created_at];

  for (const candidate of candidates) {
    if (!candidate) continue;

    if (candidate instanceof Date) {
      const formatted = formatDateBR(candidate);
      if (formatted) return formatted;
      continue;
    }

    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (!trimmed) continue;
      if (
        /^\d{4}-\d{2}-\d{2}(?:$|[T\s])/.test(trimmed) ||
        /^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)
      ) {
        const formatted = formatDateBR(trimmed);
        if (formatted) return formatted;
        continue;
      }
      return trimmed;
    }

    const formatted = formatDateBR(candidate);
    if (formatted) return formatted;
  }

  return '';
}

/**
 * Retorna o corpo textual de um conteúdo informativo priorizando `corpo` sobre o campo legado `conteudo`.
 *
 * @param {Record<string, any> | null | undefined} conteudo
 * @returns {string}
 */
export function getConteudoBody(conteudo) {
  if (!conteudo || typeof conteudo !== 'object') return '';
  if (typeof conteudo.corpo === 'string' && conteudo.corpo.trim().length > 0) {
    return conteudo.corpo;
  }
  if (typeof conteudo.conteudo === 'string' && conteudo.conteudo.trim().length > 0) {
    return conteudo.conteudo;
  }
  return '';
}

/**
 * Monta o link `https://wa.me/...` formatado para compartilhamento ou dúvida sobre uma orientação.
 *
 * @param {Record<string, any> | null | undefined} conteudo
 * @param {string} [phone='']
 * @returns {string}
 */
export function buildConteudoWhatsAppUrl(conteudo, phone = '') {
  if (!conteudo || typeof conteudo !== 'object') return '';
  const titulo = typeof conteudo.titulo === 'string' ? conteudo.titulo.trim() : '';
  const body = getConteudoBody(conteudo).trim();
  const resumo = typeof conteudo.resumo === 'string' ? conteudo.resumo.trim() : '';

  const mensagem = [
    '🦷 *Orientação Odontológica - Dra. Lorena*',
    titulo ? `📌 *${titulo}*` : '',
    body || resumo,
  ]
    .filter(Boolean)
    .join('\n\n');

  return buildWhatsAppUrl(phone, mensagem);
}

/**
 * Filtra mídias válidas de imagem (excluindo vídeos e registros sem URL) e separa em `antes` e `depois`.
 *
 * @param {Array<Record<string, any>> | null | undefined} midias
 * @returns {{ antes: Array<Record<string, any>>, depois: Array<Record<string, any>> }}
 */
export function filterComparableImages(midias) {
  if (!Array.isArray(midias)) {
    return { antes: [], depois: [] };
  }

  const antes = [];
  const depois = [];

  for (const m of midias) {
    if (!m || typeof m !== 'object') continue;
    if (!getMediaUrl(m)) continue;
    if (isVideoMedia(m)) continue;

    const categoria = String(m.categoria || '').trim().toLowerCase();
    if (categoria === 'antes') {
      antes.push(m);
    } else if (categoria === 'depois') {
      depois.push(m);
    }
  }

  return { antes, depois };
}

/**
 * Gera uma chave estável e única para identificar um item no comparador Antes & Depois,
 * utilizando `id` quando presente ou fallback determinístico por índice/URL.
 *
 * @param {Record<string, any> | null | undefined} item
 * @param {number} [index=0]
 * @returns {string}
 */
export function getComparableItemKey(item, index = 0) {
  if (item && item.id !== undefined && item.id !== null && String(item.id) !== '') {
    return String(item.id);
  }
  const url = getMediaUrl(item);
  return url ? `idx-${index}:${url}` : `idx-${index}`;
}

/**
 * Resolve o par selecionado (`fotoAntes`, `fotoDepois`) para o comparador visual de Antes & Depois.
 *
 * @param {Array<Record<string, any>> | null | undefined} midias
 * @param {string | number} [antesId='']
 * @param {string | number} [depoisId='']
 * @returns {{
 *   antes: Array<Record<string, any>>,
 *   depois: Array<Record<string, any>>,
 *   fotoAntes: Record<string, any> | null,
 *   fotoDepois: Record<string, any> | null,
 *   hasPair: boolean
 * }}
 */
export function resolveComparablePair(midias, antesId = '', depoisId = '') {
  const { antes, depois } = filterComparableImages(midias);
  const antesKey = antesId !== null && antesId !== undefined ? String(antesId) : '';
  const depoisKey = depoisId !== null && depoisId !== undefined ? String(depoisId) : '';

  const fotoAntes =
    (antesKey
      ? antes.find((f, idx) => getComparableItemKey(f, idx) === antesKey)
      : null) ||
    antes[0] ||
    null;

  const fotoDepois =
    (depoisKey
      ? depois.find((f, idx) => getComparableItemKey(f, idx) === depoisKey)
      : null) ||
    depois[0] ||
    null;

  return {
    antes,
    depois,
    fotoAntes,
    fotoDepois,
    hasPair: Boolean(fotoAntes && fotoDepois),
  };
}
