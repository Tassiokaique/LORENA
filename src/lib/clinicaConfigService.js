import { STORAGE_KEYS } from './constants.js';
import { onlyDigits } from './formatters.js';
import { alterarSenhaAdmin } from './authCrypto.js';
import { secureStorage } from './secureStorage.js';
import { supabase as defaultSupabase, isSupabaseConfigured } from './supabase.js';

function isNetworkOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function canUseRemote(client) {
  return Boolean(client && (client !== defaultSupabase || isSupabaseConfigured) && isNetworkOnline());
}

/**
 * Indica se o usuário preencheu uma nova senha administrativa para alteração.
 *
 * @param {string | null | undefined} novaSenhaAdmin
 * @returns {boolean}
 */
export function shouldTriggerAdminPasswordUpdate(novaSenhaAdmin) {
  return typeof novaSenhaAdmin === 'string' && novaSenhaAdmin.trim().length > 0;
}

/**
 * Constrói o payload de atualização de `clinica_config`, sem nunca incluir `senha_admin`.
 *
 * @param {string | number | null | undefined} whatsappClinica
 * @returns {{ whatsapp_clinica: string }}
 */
export function buildClinicaConfigUpdatePayload(whatsappClinica) {
  return {
    whatsapp_clinica: String(whatsappClinica ?? '').trim(),
  };
}

/**
 * Valida o formulário de configurações da clínica antes de persistir no servidor.
 * Permite salvar apenas o WhatsApp quando `novaSenhaAdmin` está vazio.
 *
 * @param {object} [params]
 * @param {string} [params.whatsappClinica]
 * @param {string} [params.novaSenhaAdmin]
 * @returns {{ ok: boolean, erro?: string }}
 */
export function validateClinicaConfigForm({ whatsappClinica = '', novaSenhaAdmin = '' } = {}) {
  if (shouldTriggerAdminPasswordUpdate(novaSenhaAdmin) && novaSenhaAdmin.trim().length < 6) {
    return {
      ok: false,
      erro: 'A nova senha de acesso deve ter pelo menos 6 caracteres.',
    };
  }

  const whatsTrimmed = String(whatsappClinica ?? '').trim();
  if (whatsTrimmed && onlyDigits(whatsTrimmed).length < 10) {
    return {
      ok: false,
      erro: 'Informe um WhatsApp válido com DDD (mínimo 10 dígitos).',
    };
  }

  return { ok: true };
}

/**
 * Carrega exclusivamente `whatsapp_clinica` de `clinica_config` (id = 1),
 * sem jamais selecionar `senha_admin`.
 *
 * @param {object} [options]
 * @param {object | null} [options.supabase]
 * @returns {Promise<{ whatsappClinica: string, offline: boolean, erro?: string }>}
 */
export async function carregarWhatsappClinica({ supabase = defaultSupabase } = {}) {
  if (!canUseRemote(supabase) || typeof supabase.from !== 'function') {
    return { whatsappClinica: '', offline: true };
  }

  try {
    const query = supabase
      .from('clinica_config')
      .select('whatsapp_clinica')
      .eq('id', 1);

    const result =
      typeof query.maybeSingle === 'function'
        ? await query.maybeSingle()
        : await query.single();

    const { data, error } = result || {};
    if (error) {
      return {
        whatsappClinica: '',
        offline: false,
        erro: error.message || 'Erro ao carregar configurações da clínica.',
      };
    }

    return {
      whatsappClinica: data?.whatsapp_clinica || '',
      offline: false,
    };
  } catch (err) {
    return {
      whatsappClinica: '',
      offline: false,
      erro: err?.message || 'Erro ao carregar configurações da clínica.',
    };
  }
}

/**
 * Persiste configurações da clínica:
 * 1. Quando `novaSenhaAdmin` é informada, chama `alterarSenhaAdmin` PRIMEIRO para validar a senha atual,
 *    atualizar o hash no PostgreSQL e renovar `ADMIN_PWD` local antes do header `x-admin-key` ser enviado.
 * 2. Atualiza `whatsapp_clinica` independentemente (mesmo quando a senha não foi alterada ou quando acabou de ser alterada).
 * 3. Nunca re-hasheia ou grava `senha_admin` diretamente pelo cliente e nunca simula sucesso offline.
 *
 * @param {object} [params]
 * @param {string} [params.whatsappClinica='']
 * @param {string} [params.novaSenhaAdmin='']
 * @param {string} [params.senhaAtual='']
 * @param {object | null} [params.supabase]
 * @param {Function} [params.alterarSenhaFn]
 * @param {Function} [params.getStoredAdminPwd]
 */
export async function salvarConfigClinica({
  whatsappClinica = '',
  novaSenhaAdmin = '',
  senhaAtual = '',
  supabase = defaultSupabase,
  alterarSenhaFn = alterarSenhaAdmin,
  getStoredAdminPwd = () => secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD, ''),
} = {}) {
  const validation = validateClinicaConfigForm({ whatsappClinica, novaSenhaAdmin });
  if (!validation.ok) {
    return {
      ok: false,
      passwordUpdated: false,
      whatsappUpdated: false,
      erro: validation.erro,
    };
  }

  const wantsPwd = shouldTriggerAdminPasswordUpdate(novaSenhaAdmin);

  if (!canUseRemote(supabase)) {
    return {
      ok: false,
      passwordUpdated: false,
      whatsappUpdated: false,
      offline: true,
      erro: 'Conexão com o servidor indisponível para salvar configurações.',
    };
  }

  if (wantsPwd) {
    const storedPwd = String(getStoredAdminPwd() || '').trim();
    const currentPwd = String(senhaAtual || '').trim() || storedPwd;
    const pwdRes = await alterarSenhaFn(supabase, currentPwd, novaSenhaAdmin.trim());

    if (!pwdRes?.ok) {
      return {
        ok: false,
        passwordUpdated: false,
        whatsappUpdated: false,
        bloqueado: Boolean(pwdRes?.bloqueado),
        erro: pwdRes?.erro || 'Erro ao atualizar senha administrativa.',
      };
    }
  }

  const payload = buildClinicaConfigUpdatePayload(whatsappClinica);

  try {
    const updateQuery = supabase
      .from('clinica_config')
      .update(payload)
      .eq('id', 1);

    const updateRes =
      typeof updateQuery.select === 'function'
        ? await updateQuery.select('id, whatsapp_clinica')
        : await updateQuery;

    if (updateRes?.error) {
      return {
        ok: false,
        passwordUpdated: wantsPwd,
        whatsappUpdated: false,
        erro: updateRes.error.message || 'Erro ao salvar WhatsApp da clínica.',
      };
    }

    if (Array.isArray(updateRes?.data) && updateRes.data.length === 0) {
      const upsertRes = await supabase
        .from('clinica_config')
        .upsert({ id: 1, ...payload }, { onConflict: 'id' });

      if (upsertRes?.error) {
        return {
          ok: false,
          passwordUpdated: wantsPwd,
          whatsappUpdated: false,
          erro: upsertRes.error.message || 'Erro ao salvar WhatsApp da clínica.',
        };
      }
    }

    return {
      ok: true,
      passwordUpdated: wantsPwd,
      whatsappUpdated: true,
      whatsappClinica: payload.whatsapp_clinica,
      offline: false,
    };
  } catch (err) {
    return {
      ok: false,
      passwordUpdated: wantsPwd,
      whatsappUpdated: false,
      erro: err?.message || 'Erro inesperado ao salvar configurações.',
    };
  }
}
