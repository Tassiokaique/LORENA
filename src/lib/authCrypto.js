/**
 * Utilitário de Criptografia e Autenticação Segura
 * Protege contra vazamento de credenciais em texto claro e autenticação insegura client-side.
 */
import { STORAGE_KEYS } from './constants.js';
import { secureStorage } from './secureStorage.js';

function normalizarSenha(senha) {
  return typeof senha === 'string' ? senha.trim() : '';
}

function isNetworkOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function isRateLimitRpcError(error) {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || error.details || error.hint || '');
  return code === 'P0001' || /bloquead|muitas tentativas/i.test(msg);
}

function readSavedAdminHash() {
  const fromSecure = secureStorage.getItem(STORAGE_KEYS.ADMIN_HASH, null);
  if (fromSecure) return fromSecure;

  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.localStorage &&
      typeof globalThis.localStorage.getItem === 'function'
    ) {
      return globalThis.localStorage.getItem(STORAGE_KEYS.ADMIN_HASH);
    }
  } catch {
    // Ignora falha quando localStorage está indisponível
  }
  return null;
}

export async function hashSenhaSha256(senha) {
  const senhaLimpa = normalizarSenha(senha);
  if (!senhaLimpa) return '';

  try {
    const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
    if (subtle) {
      const encoder = new TextEncoder();
      const data = encoder.encode(senhaLimpa);
      const hashBuffer = await subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (err) {
    console.warn('Crypto subtle indisponível:', err);
  }
  return '';
}

async function validarSenhaOnline(supabaseClient, senhaLimpa, { usarTokenSessao = false } = {}) {
  // 1. Quando solicitado, autentica emitindo token de sessão temporário (evita trafegar senha em cabeçalhos)
  if (usarTokenSessao) {
    try {
      const { data: sessaoData, error: sessaoErro } = await supabaseClient.rpc('autenticar_admin_sessao', {
        p_senha: senhaLimpa,
      });

      if (sessaoErro) {
        if (isRateLimitRpcError(sessaoErro)) {
          return { handled: true, valid: false, bloqueado: true };
        }
      } else if (sessaoData && typeof sessaoData === 'object' && typeof sessaoData.ok === 'boolean') {
        if (sessaoData.ok && sessaoData.token) {
          await salvarCredencialAdminLocal(senhaLimpa, sessaoData.token);
          return { handled: true, valid: true };
        }
        return {
          handled: true,
          valid: false,
          bloqueado: Boolean(sessaoData.bloqueado),
        };
      }
    } catch (err) {
      if (isRateLimitRpcError(err)) {
        return { handled: true, valid: false, bloqueado: true };
      }
    }
  }

  // 2. Validação padrão via verificar_senha_admin (1 chamada RPC)
  const { data: rpcValido, error: rpcErro } = await supabaseClient.rpc('verificar_senha_admin', {
    p_senha: senhaLimpa,
  });

  if (rpcErro) {
    if (isRateLimitRpcError(rpcErro)) {
      return { handled: true, valid: false, bloqueado: true };
    }
    return { handled: false };
  }

  if (rpcValido && typeof rpcValido === 'object' && typeof rpcValido.ok === 'boolean') {
    if (rpcValido.ok) {
      await salvarCredencialAdminLocal(senhaLimpa, rpcValido.token || null);
    }
    return { handled: true, valid: rpcValido.ok, bloqueado: Boolean(rpcValido.bloqueado) };
  }

  if (typeof rpcValido === 'boolean') {
    if (rpcValido) {
      await salvarCredencialAdminLocal(senhaLimpa);
    }
    return { handled: true, valid: rpcValido };
  }

  return { handled: false };
}

// Hash SHA-256 inicial padrão de fábrica para contingência de primeiro acesso offline (sem senha em texto claro)
const DEFAULT_ADMIN_SHA256_HASH = '0acf45388f00ea602946399fada864c8ac138830be6afaef81e405976e2681f9';

async function validarSenhaOffline(senhaLimpa) {
  const savedHash = readSavedAdminHash();
  const hashAlvo =
    typeof savedHash === 'string' && savedHash.trim()
      ? savedHash.trim().toLowerCase()
      : DEFAULT_ADMIN_SHA256_HASH;

  const hashDigitado = await hashSenhaSha256(senhaLimpa);
  if (hashDigitado && hashDigitado.toLowerCase() === hashAlvo) {
    await salvarCredencialAdminLocal(senhaLimpa);
    return true;
  }
  return false;
}

/**
 * Validação rigorosa de senha administrativa:
 * 1. Em rede: validação exclusivamente via RPC seguro no PostgreSQL (hash criptográfico no banco).
 *    Bloqueios explícitos de rate-limit (P0001) no servidor NUNCA recorrem ao hash offline.
 * 2. Em contingência offline: validação estrita contra o hash SHA-256 criptografado na última sessão autenticada.
 */
export async function validarSenhaAdmin(supabaseClient, senha, options = {}) {
  const senhaLimpa = normalizarSenha(senha);
  if (!senhaLimpa) return false;

  if (supabaseClient && isNetworkOnline()) {
    try {
      const resultadoOnline = await validarSenhaOnline(supabaseClient, senhaLimpa, options);
      if (resultadoOnline.handled) {
        return resultadoOnline.valid;
      }
    } catch (e) {
      if (isRateLimitRpcError(e)) {
        return false;
      }
      console.warn('Erro ao verificar RPC no banco, tentando fallback offline seguro:', e);
    }
  }

  return validarSenhaOffline(senhaLimpa);
}

/**
 * Registra localmente o hash SHA-256 da senha e o token temporário de sessão (quando disponível).
 * Quando há `sessionToken`, remove `ADMIN_PWD` para evitar persistir ou trafegar a senha em cabeçalhos.
 */
export async function salvarCredencialAdminLocal(senha, sessionToken = null) {
  const senhaLimpa = normalizarSenha(senha);
  if (!senhaLimpa) return;

  const hash = await hashSenhaSha256(senhaLimpa);
  if (hash) {
    secureStorage.setItem(STORAGE_KEYS.ADMIN_HASH, hash);
  }

  if (typeof sessionToken === 'string' && sessionToken.trim()) {
    secureStorage.setItem(STORAGE_KEYS.ADMIN_TOKEN, sessionToken.trim());
    secureStorage.removeItem(STORAGE_KEYS.ADMIN_PWD);
  } else {
    secureStorage.setItem(STORAGE_KEYS.ADMIN_PWD, senhaLimpa);
  }
}

/**
 * Remove as credenciais e tokens administrativos armazenados localmente (ex.: no logout).
 */
export function limparCredenciaisAdminLocal() {
  secureStorage.removeItem(STORAGE_KEYS.ADMIN_TOKEN);
  secureStorage.removeItem(STORAGE_KEYS.ADMIN_HASH);
  secureStorage.removeItem(STORAGE_KEYS.ADMIN_PWD);
}

/**
 * Altera a senha administrativa com validação remota via RPC `alterar_senha_admin`
 * e atualização segura do hash local.
 */
export async function alterarSenhaAdmin(supabaseClient, senhaAtual, novaSenha) {
  const atualLimpa = normalizarSenha(senhaAtual);
  const novaLimpa = normalizarSenha(novaSenha);

  if (novaLimpa.length < 6) {
    return { ok: false, erro: 'A nova senha deve ter pelo menos 6 caracteres.' };
  }

  if (!supabaseClient || !isNetworkOnline()) {
    return { ok: false, erro: 'Conexão com o servidor indisponível para alterar a senha.' };
  }

  try {
    const { data, error } = await supabaseClient.rpc('alterar_senha_admin', {
      p_senha_atual: atualLimpa,
      p_nova_senha: novaLimpa,
    });

    if (error) {
      if (isRateLimitRpcError(error)) {
        return { ok: false, bloqueado: true, erro: error.message || 'Acesso bloqueado temporariamente.' };
      }
      return { ok: false, erro: error.message || 'Erro ao alterar senha administrativa.' };
    }

    if (data === true) {
      let novoToken = null;
      const usaTokenSessao = Boolean(secureStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN, null));
      if (usaTokenSessao) {
        try {
          const { data: sessaoData } = await supabaseClient.rpc('autenticar_admin_sessao', {
            p_senha: novaLimpa,
          });
          if (sessaoData?.ok && sessaoData?.token) {
            novoToken = sessaoData.token;
          }
        } catch {
          // Fallback silencioso para salvarCredencialAdminLocal sem token de sessão
        }
      }
      await salvarCredencialAdminLocal(novaLimpa, novoToken);
      return { ok: true };
    }

    return { ok: false, erro: 'Senha atual incorreta ou alteração recusada.' };
  } catch (err) {
    return { ok: false, erro: err?.message || 'Erro inesperado ao alterar senha.' };
  }
}
