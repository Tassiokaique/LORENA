import {
  STORAGE_BUCKET_PRONTUARIOS,
  STORAGE_PUBLIC_PREFIX,
} from './constants.js';
import { supabase, isSupabaseConfigured } from './supabase.js';
import { obterUrlSegura, extrairCaminhoStorage } from './storageService.js';

export const MEDIA_LIMITS = Object.freeze({
  IMAGE_MAX_BYTES: 15 * 1024 * 1024,
  VIDEO_MAX_BYTES: 100 * 1024 * 1024,
  PRONTUARIO_MAX_BYTES: 35 * 1024 * 1024,
});

const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'm4v', 'avi', 'mkv']);

const MIME_TO_EXT = Object.freeze({
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-msvideo': 'avi',
});

function isNetworkOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function canUseRemoteStorage(client) {
  return Boolean(
    client &&
      client.storage &&
      typeof client.storage.from === 'function' &&
      (client !== supabase || isSupabaseConfigured) &&
      isNetworkOnline()
  );
}

/**
 * Detecta se o arquivo/URL representa um vídeo (`'video'`) ou imagem (`'foto'`).
 *
 * @param {File | { name?: string, type?: string, size?: number } | string | null | undefined} fileOuUrl
 * @param {string} [categoria='']
 * @returns {'video' | 'foto'}
 */
export function detectarTipoMidia(fileOuUrl, categoria = '') {
  if (typeof categoria === 'string' && /v[íi]deo/i.test(categoria)) {
    return 'video';
  }

  if (!fileOuUrl) return 'foto';

  if (typeof fileOuUrl === 'string') {
    const lower = fileOuUrl.trim().toLowerCase();
    if (lower.startsWith('data:video/')) return 'video';
    const cleanPath = lower.split('#')[0].split('?')[0];
    const dotIdx = cleanPath.lastIndexOf('.');
    if (dotIdx !== -1) {
      const ext = cleanPath.slice(dotIdx + 1);
      if (VIDEO_EXTENSIONS.has(ext)) return 'video';
    }
    return 'foto';
  }

  if (typeof fileOuUrl === 'object') {
    const mime = typeof fileOuUrl.type === 'string' ? fileOuUrl.type.toLowerCase() : '';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('image/')) return 'foto';

    const nome = typeof fileOuUrl.name === 'string' ? fileOuUrl.name.toLowerCase() : '';
    const dotIdx = nome.lastIndexOf('.');
    if (dotIdx !== -1 && VIDEO_EXTENSIONS.has(nome.slice(dotIdx + 1))) {
      return 'video';
    }
  }

  return 'foto';
}

/**
 * Sanitiza um caminho de pasta no bucket removendo barras extras e segmentos `.` ou `..`.
 *
 * @param {string} pasta
 * @returns {string}
 */
export function sanitizarPastaStorage(pasta) {
  if (typeof pasta !== 'string') return '';
  return pasta
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

/**
 * Extrai a extensão segura do arquivo ou usa o MIME type / fallback padrão.
 *
 * @param {File | { name?: string, type?: string } | null | undefined} file
 * @param {'video' | 'foto'} [tipo='foto']
 * @returns {string}
 */
export function extrairExtensaoSegura(file, tipo = 'foto') {
  const nome = typeof file?.name === 'string' ? file.name.trim() : '';
  const dotIdx = nome.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < nome.length - 1) {
    const ext = nome.slice(dotIdx + 1).toLowerCase();
    if (/^[a-z0-9]{1,10}$/.test(ext)) {
      return ext;
    }
  }

  const mime = typeof file?.type === 'string' ? file.type.toLowerCase().split(';')[0].trim() : '';
  if (mime && MIME_TO_EXT[mime]) {
    return MIME_TO_EXT[mime];
  }

  return tipo === 'video' ? 'mp4' : 'jpg';
}

/**
 * Gera um nome de arquivo único e seguro para armazenamento no Storage.
 *
 * @param {File | { name?: string, type?: string } | null | undefined} file
 * @param {{ prefixo?: string, now?: number, randomFn?: () => number }} [options]
 * @returns {string}
 */
export function gerarNomeArquivoSeguro(
  file,
  { prefixo = '', now = Date.now(), randomFn = Math.random } = {}
) {
  const tipo = detectarTipoMidia(file);
  const ext = extrairExtensaoSegura(file, tipo);
  const prefixoLimpo =
    typeof prefixo === 'string' ? prefixo.replace(/[^a-zA-Z0-9_-]/g, '') : '';
  const rand = Math.floor(randomFn() * 1e8)
    .toString(36)
    .padStart(4, '0');
  const base = `${now}-${rand}`;
  return prefixoLimpo ? `${prefixoLimpo}_${base}.${ext}` : `${base}.${ext}`;
}

/**
 * Valida o arquivo quanto a existência, tipo MIME permitido e limite de tamanho em bytes.
 *
 * @param {File | { name?: string, type?: string, size?: number } | null | undefined} file
 * @param {{ maxBytes?: number, tiposPermitidos?: string[] }} [options]
 * @returns {{ ok: boolean, tipo?: 'video' | 'foto', erro?: string }}
 */
export function validarArquivoMidia(file, { maxBytes, tiposPermitidos } = {}) {
  if (!file || typeof file !== 'object') {
    return { ok: false, erro: 'Nenhum arquivo selecionado.' };
  }

  const tipo = detectarTipoMidia(file);
  const mime = typeof file.type === 'string' ? file.type.toLowerCase() : '';

  if (Array.isArray(tiposPermitidos) && tiposPermitidos.length > 0 && mime) {
    const permitido = tiposPermitidos.some((prefixo) =>
      mime.startsWith(String(prefixo).toLowerCase())
    );
    if (!permitido) {
      return { ok: false, erro: 'Tipo de arquivo não permitido.' };
    }
  }

  const limiteEfetivo =
    typeof maxBytes === 'number' && maxBytes > 0
      ? maxBytes
      : tipo === 'video'
        ? MEDIA_LIMITS.VIDEO_MAX_BYTES
        : MEDIA_LIMITS.IMAGE_MAX_BYTES;

  const tamanho = Number(file.size ?? 0);
  if (Number.isFinite(tamanho) && tamanho > limiteEfetivo) {
    const maxMb = Math.round((limiteEfetivo / (1024 * 1024)) * 10) / 10;
    return {
      ok: false,
      erro: `Arquivo muito grande. O limite máximo permitido é de ${maxMb} MB.`,
    };
  }

  return { ok: true, tipo };
}

/**
 * Lê um arquivo como Data URL usando `FileReader`, rejeitando de forma limpa em `onerror` e `onabort`.
 *
 * @param {Blob | File | any} file
 * @returns {Promise<string>}
 */
export function lerArquivoComoDataUrl(file) {
  if (!file || typeof file !== 'object') {
    return Promise.reject(new Error('Arquivo inválido para leitura.'));
  }

  const ReaderCtor = typeof globalThis !== 'undefined' ? globalThis.FileReader : undefined;
  if (typeof ReaderCtor !== 'function') {
    return Promise.reject(new Error('FileReader indisponível neste ambiente.'));
  }

  return new Promise((resolve, reject) => {
    try {
      const reader = new ReaderCtor();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Resultado inválido ao ler arquivo.'));
        }
      };
      reader.onerror = () => {
        reject(
          reader.error instanceof Error
            ? reader.error
            : new Error('Erro ao ler o arquivo localmente.')
        );
      };
      reader.onabort = () => {
        reject(new Error('Leitura do arquivo abortada.'));
      };
      reader.readAsDataURL(file);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Falha ao iniciar leitura do arquivo.'));
    }
  });
}

/**
 * Faz upload seguro para o bucket privado `'prontuarios'`, retornando sempre o `caminho` canônico
 * para persistência no banco e `urlTemporaria` assinada via `obterUrlSegura` (NUNCA `getPublicUrl`).
 * Em contingência offline/falha (quando `allowOfflineFallback = true`), retorna `base64Fallback`.
 *
 * @param {object} [params]
 * @param {File | { name?: string, type?: string, size?: number }} params.file
 * @param {string} [params.pasta=STORAGE_PUBLIC_PREFIX]
 * @param {number} [params.maxBytes]
 * @param {string[]} [params.tiposPermitidos]
 * @param {object | null} [params.supabase]
 * @param {number} [params.expiresIn=86400]
 * @param {boolean} [params.allowOfflineFallback=true]
 * @param {string} [params.prefixo='']
 * @returns {Promise<{ caminho: string | null, urlTemporaria: string | null, base64Fallback?: string, erro?: string }>}
 */
export async function uploadArquivoSeguro({
  file,
  pasta = STORAGE_PUBLIC_PREFIX,
  maxBytes,
  tiposPermitidos,
  supabase: supabaseClient = supabase,
  expiresIn = 86400,
  allowOfflineFallback = true,
  prefixo = '',
} = {}) {
  const validacao = validarArquivoMidia(file, { maxBytes, tiposPermitidos });
  if (!validacao.ok) {
    return {
      caminho: null,
      urlTemporaria: null,
      erro: validacao.erro,
    };
  }

  const pastaLimpa = sanitizarPastaStorage(pasta);
  const nomeArquivo = gerarNomeArquivoSeguro(file, { prefixo });
  const caminho = pastaLimpa ? `${pastaLimpa}/${nomeArquivo}` : nomeArquivo;

  let uploadErrMsg = '';

  if (canUseRemoteStorage(supabaseClient)) {
    try {
      const { error: uploadError } = await supabaseClient.storage
        .from(STORAGE_BUCKET_PRONTUARIOS)
        .upload(caminho, file, { cacheControl: '3600', upsert: false });

      if (!uploadError) {
        const urlTemporaria = await obterUrlSegura(caminho, expiresIn, supabaseClient);
        return {
          caminho,
          urlTemporaria: urlTemporaria || null,
        };
      }

      uploadErrMsg = uploadError.message || 'Falha ao enviar arquivo para o armazenamento.';
      if (!allowOfflineFallback) {
        return {
          caminho: null,
          urlTemporaria: null,
          erro: uploadErrMsg,
        };
      }
    } catch (err) {
      uploadErrMsg = err?.message || 'Falha ao enviar arquivo para o armazenamento.';
      if (!allowOfflineFallback) {
        return {
          caminho: null,
          urlTemporaria: null,
          erro: uploadErrMsg,
        };
      }
    }
  } else if (!allowOfflineFallback) {
    return {
      caminho: null,
      urlTemporaria: null,
      erro: 'Sem conexão com o armazenamento.',
    };
  }

  try {
    const dataUrl = await lerArquivoComoDataUrl(file);
    return {
      caminho: null,
      urlTemporaria: dataUrl,
      base64Fallback: dataUrl,
      ...(uploadErrMsg ? { erro: uploadErrMsg } : {}),
    };
  } catch (err) {
    return {
      caminho: null,
      urlTemporaria: null,
      erro: err?.message || uploadErrMsg || 'Falha ao ler arquivo localmente.',
    };
  }
}

/**
 * Remove um arquivo do bucket privado `'prontuarios'` a partir do caminho ou URL assinada/pública.
 *
 * @param {string} urlOuCaminho
 * @param {object | null} [supabaseClient=supabase]
 * @returns {Promise<{ ok: boolean, caminho: string | null, erro?: string }>}
 */
export async function removerArquivoSeguro(urlOuCaminho, supabaseClient = supabase) {
  const caminho = extrairCaminhoStorage(urlOuCaminho);
  if (!caminho || !canUseRemoteStorage(supabaseClient)) {
    return { ok: false, caminho };
  }

  try {
    const { error } = await supabaseClient.storage
      .from(STORAGE_BUCKET_PRONTUARIOS)
      .remove([caminho]);

    if (error) {
      return {
        ok: false,
        caminho,
        erro: error.message || 'Falha ao remover arquivo do armazenamento.',
      };
    }

    return { ok: true, caminho };
  } catch (err) {
    return {
      ok: false,
      caminho,
      erro: err?.message || 'Falha ao remover arquivo do armazenamento.',
    };
  }
}
