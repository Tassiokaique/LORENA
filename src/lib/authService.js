import { CLINIC_WHATSAPP_DEFAULT, MASTER_ADMIN_CPF, STORAGE_KEYS } from './constants.js';
import { onlyDigits, buildWhatsAppUrl } from './formatters.js';
import { validarSenhaAdmin, limparCredenciaisAdminLocal } from './authCrypto.js';
import { verificarBloqueio, registrarFalha, limparTentativas } from './rateLimiter.js';
import { secureStorage } from './secureStorage.js';
import { supabase as defaultSupabase, isSupabaseConfigured } from './supabase.js';

function isNetworkOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function canUseRemote(client) {
  return Boolean(client && (client !== defaultSupabase || isSupabaseConfigured) && isNetworkOnline());
}

function isRateLimitRpcError(error) {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || error.details || error.hint || '');
  return code === 'P0001' || /bloquead|muitas tentativas/i.test(msg);
}

function parseServerLockoutTiming(error) {
  const msg = String(
    error?.message ||
      error?.details ||
      'Muitas tentativas incorretas. Acesso bloqueado temporariamente.'
  );
  const secMatch = msg.match(/(\d+)\s*segundos?/i);
  const minMatch = msg.match(/(\d+)\s*minutos?/i);
  const segundosRestantes = secMatch
    ? Number(secMatch[1])
    : minMatch
      ? Number(minMatch[1]) * 60
      : 900;
  const minutosRestantes = Math.max(1, Math.ceil(segundosRestantes / 60));
  return { msg, segundosRestantes, minutosRestantes };
}

/**
 * Normaliza um telefone brasileiro para comparação canônica (espelha `public._normalizar_telefone_br`),
 * removendo não-dígitos, zeros iniciais, DDI 55 e zero de tronco pós-55 sem remover o DDD 55 (RS).
 *
 * @param {string | number | null | undefined} raw
 * @returns {string}
 */
export function normalizarTelefoneBR(raw) {
  let digits = onlyDigits(raw).replace(/^0+/, '');
  if (!digits) return '';

  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2).replace(/^0+/, '');
  }

  return digits;
}

/**
 * Busca um paciente autenticado no cache local usando correspondência exata de PIN e
 * telefone brasileiro canônico (>= 10 dígitos) ou CPF completo (11 dígitos).
 * Rejeita correspondências parciais por sufixo.
 *
 * @param {Array<object>} listaPacientes
 * @param {string} identificador
 * @param {string} codigoAcesso
 * @returns {object | null}
 */
export function buscarPacienteNoCache(listaPacientes, identificador, codigoAcesso) {
  if (!Array.isArray(listaPacientes) || listaPacientes.length === 0) return null;

  const codLimpo = typeof codigoAcesso === 'string' ? codigoAcesso.trim() : String(codigoAcesso ?? '').trim();
  const idDigits = onlyDigits(identificador);
  const idTelNorm = normalizarTelefoneBR(idDigits);

  if (!codLimpo || (idTelNorm.length < 10 && idDigits.length !== 11)) {
    return null;
  }

  return (
    listaPacientes.find((p) => {
      if (!p || typeof p !== 'object') return false;
      if (String(p.codigo_acesso ?? '').trim() !== codLimpo) return false;

      const telNorm = normalizarTelefoneBR(p.telefone);
      const cpfDigits = onlyDigits(p.cpf);

      const matchTelefone = idTelNorm.length >= 10 && telNorm.length >= 10 && telNorm === idTelNorm;
      const matchCpf = idDigits.length === 11 && cpfDigits.length === 11 && cpfDigits === idDigits;

      return matchTelefone || matchCpf;
    }) || null
  );
}

/**
 * Recupera a sessão persistida no `secureStorage`.
 *
 * @returns {object | null}
 */
export function obterSessaoSalva() {
  try {
    const sessao = secureStorage.getItem(STORAGE_KEYS.SESSAO, null);
    return sessao && typeof sessao === 'object' ? sessao : null;
  } catch {
    return null;
  }
}

/**
 * Salva a sessão no `secureStorage`.
 *
 * @param {object | null} sessao
 */
export function salvarSessao(sessao) {
  if (!sessao || typeof sessao !== 'object') {
    secureStorage.removeItem(STORAGE_KEYS.SESSAO);
    return;
  }
  secureStorage.setItem(STORAGE_KEYS.SESSAO, sessao);
}

/**
 * Encerra a sessão atual removendo `SESSAO`, `ADMIN_TOKEN`, `ADMIN_PWD` e `ADMIN_HASH` do `secureStorage`
 * e revogando o token temporário no servidor quando online.
 */
export function encerrarSessao(supabaseClient = defaultSupabase) {
  const sessaoAtual = obterSessaoSalva();
  const temToken = Boolean(secureStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN, null));
  if (sessaoAtual?.tipo === 'admin' && temToken && canUseRemote(supabaseClient) && typeof supabaseClient.rpc === 'function') {
    Promise.resolve(supabaseClient.rpc('encerrar_sessao_admin')).catch(() => {});
  }
  secureStorage.removeItem(STORAGE_KEYS.SESSAO);
  limparCredenciaisAdminLocal();
}

/**
 * Autentica a dentista/administradora com rate limiting local + validação via `authCrypto.js`
 * (capturando bloqueios `P0001` do servidor em uma única chamada RPC).
 *
 * @param {object} [params]
 * @param {string} params.senha
 * @param {string} [params.identificadorRateLimit='admin:auth']
 * @param {object | null} [params.supabase]
 * @param {boolean} [params.persistirSessao=true]
 * @param {object | null} [params.sessaoExtra=null]
 * @param {object} [params.rateLimitOptions={}]
 * @returns {Promise<{ ok: boolean, erro?: string, bloqueado?: boolean, segundosRestantes?: number, minutosRestantes?: number, tentativasRestantes?: number }>}
 */
export async function autenticarAdmin({
  senha,
  identificadorRateLimit = 'admin:auth',
  supabase = defaultSupabase,
  persistirSessao = true,
  sessaoExtra = null,
  rateLimitOptions = {},
} = {}) {
  const bloqueio = verificarBloqueio(identificadorRateLimit, rateLimitOptions?.now);
  if (bloqueio.bloqueado) {
    return {
      ok: false,
      bloqueado: true,
      segundosRestantes: bloqueio.segundosRestantes,
      minutosRestantes: bloqueio.minutosRestantes,
      erro: `Muitas tentativas incorretas. Acesso bloqueado temporariamente. Tente novamente em ${bloqueio.minutosRestantes || 1} minuto(s).`,
    };
  }

  const senhaLimpa = typeof senha === 'string' ? senha.trim() : '';
  if (!senhaLimpa) {
    return {
      ok: false,
      erro: 'Por favor, informe a senha de acesso.',
    };
  }

  let serverLockoutError = null;
  let clientForAuth = null;

  if (canUseRemote(supabase) && typeof supabase.rpc === 'function') {
    const rpcIntercepted = async (fnName, params) => {
      try {
        const res = await supabase.rpc(fnName, params);
        if (res?.error && isRateLimitRpcError(res.error)) {
          serverLockoutError = res.error;
        }
        return res;
      } catch (err) {
        if (isRateLimitRpcError(err)) {
          serverLockoutError = err;
        }
        throw err;
      }
    };

    clientForAuth = Object.assign(Object.create(Object.getPrototypeOf(supabase)), supabase, {
      rpc: rpcIntercepted,
    });
  }

  let isValid = false;
  try {
    isValid = await validarSenhaAdmin(clientForAuth, senhaLimpa);
  } catch (err) {
    if (isRateLimitRpcError(err)) {
      serverLockoutError = err;
      isValid = false;
    } else {
      return {
        ok: false,
        erro: 'Erro ao validar senha administrativa. Tente novamente.',
      };
    }
  }

  if (serverLockoutError) {
    const { msg, segundosRestantes, minutosRestantes } = parseServerLockoutTiming(serverLockoutError);
    return {
      ok: false,
      bloqueado: true,
      segundosRestantes,
      minutosRestantes,
      erro: msg,
    };
  }

  if (!isValid) {
    const falha = await registrarFalha(identificadorRateLimit, rateLimitOptions);
    if (falha.bloqueado) {
      return {
        ok: false,
        bloqueado: true,
        segundosRestantes: falha.segundosRestantes,
        minutosRestantes: falha.minutosRestantes,
        tentativasRestantes: 0,
        erro: 'Limite de tentativas excedido. Acesso bloqueado por 15 minutos por segurança.',
      };
    }

    return {
      ok: false,
      bloqueado: false,
      segundosRestantes: 0,
      minutosRestantes: 0,
      tentativasRestantes: falha.tentativasRestantes,
      erro: `Senha incorreta. Verifique suas credenciais de dentista. (${falha.tentativasRestantes} tentativa(s) restante(s))`,
    };
  }

  limparTentativas(identificadorRateLimit);

  if (persistirSessao !== false) {
    salvarSessao({
      tipo: 'admin',
      ...(sessaoExtra && typeof sessaoExtra === 'object' ? sessaoExtra : {}),
    });
  }

  return { ok: true };
}

/**
 * Autentica paciente (por WhatsApp/CPF + PIN) ou conta mestre da clínica quando `isMasterAllowed = true`.
 * Suporta RPC online (`identificar_paciente`) com rate limiting e fallback offline seguro no cache.
 *
 * @param {object} [params]
 * @param {string} params.identificador
 * @param {string} params.codigoAcesso
 * @param {object | null} [params.supabase]
 * @param {boolean} [params.isMasterAllowed=true]
 * @param {boolean} [params.persistirSessao=true]
 * @param {object} [params.rateLimitOptions={}]
 */
export async function autenticarUsuario({
  identificador,
  codigoAcesso,
  supabase = defaultSupabase,
  isMasterAllowed = true,
  persistirSessao = true,
  rateLimitOptions = {},
} = {}) {
  const idDigits = onlyDigits(identificador);
  const codLimpo = typeof codigoAcesso === 'string' ? codigoAcesso.trim() : String(codigoAcesso ?? '').trim();

  if (!idDigits || !codLimpo) {
    return {
      ok: false,
      erro: 'Informe seu WhatsApp (ou CPF) e o código de acesso.',
    };
  }

  const masterDigits = onlyDigits(MASTER_ADMIN_CPF);
  if (isMasterAllowed && masterDigits && idDigits === masterDigits) {
    const masterMeta = {
      isMaster: true,
      nome: 'Dra. Lorena Dourado',
      cpf: masterDigits,
      telefone: CLINIC_WHATSAPP_DEFAULT,
    };

    const resAdmin = await autenticarAdmin({
      senha: codLimpo,
      identificadorRateLimit: 'admin:auth',
      supabase,
      persistirSessao,
      sessaoExtra: masterMeta,
      rateLimitOptions,
    });

    if (resAdmin.ok) {
      return {
        ok: true,
        tipo: 'admin',
        ...masterMeta,
      };
    }

    return {
      ok: false,
      bloqueado: Boolean(resAdmin.bloqueado),
      segundosRestantes: resAdmin.segundosRestantes || 0,
      minutosRestantes: resAdmin.minutosRestantes || 0,
      tentativasRestantes: resAdmin.tentativasRestantes,
      erro: resAdmin.bloqueado
        ? resAdmin.erro
        : 'Credenciais inválidas. Verifique os dados informados.',
    };
  }

  const idTelNorm = normalizarTelefoneBR(idDigits);
  const rlKey = idTelNorm || idDigits;

  const bloqueio = verificarBloqueio(rlKey, rateLimitOptions?.now);
  if (bloqueio.bloqueado) {
    return {
      ok: false,
      bloqueado: true,
      segundosRestantes: bloqueio.segundosRestantes,
      minutosRestantes: bloqueio.minutosRestantes,
      erro: `Muitas tentativas incorretas. Conta temporariamente bloqueada por segurança. Tente novamente em ${bloqueio.minutosRestantes || 1} minuto(s).`,
    };
  }

  let pacienteEncontrado = null;
  let offline = false;

  if (canUseRemote(supabase) && typeof supabase.rpc === 'function') {
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('identificar_paciente', {
        p_identificador: idDigits,
        p_codigo: codLimpo,
      });

      if (rpcError) {
        if (isRateLimitRpcError(rpcError)) {
          const { msg, segundosRestantes, minutosRestantes } = parseServerLockoutTiming(rpcError);
          return {
            ok: false,
            bloqueado: true,
            segundosRestantes,
            minutosRestantes,
            erro: msg,
          };
        }

        return {
          ok: false,
          erro: 'Não foi possível verificar seu acesso agora. Tente novamente.',
        };
      }

      pacienteEncontrado = Array.isArray(rpcData) ? (rpcData[0] ?? null) : (rpcData || null);
    } catch (err) {
      if (isRateLimitRpcError(err)) {
        const { msg, segundosRestantes, minutosRestantes } = parseServerLockoutTiming(err);
        return {
          ok: false,
          bloqueado: true,
          segundosRestantes,
          minutosRestantes,
          erro: msg,
        };
      }

      return {
        ok: false,
        erro: 'Não foi possível verificar seu acesso agora. Tente novamente.',
      };
    }
  } else {
    offline = true;
    const cache = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
    pacienteEncontrado = buscarPacienteNoCache(cache, idDigits, codLimpo);
  }

  if (!pacienteEncontrado) {
    const falha = await registrarFalha(rlKey, rateLimitOptions);
    if (falha.bloqueado) {
      return {
        ok: false,
        bloqueado: true,
        segundosRestantes: falha.segundosRestantes,
        minutosRestantes: falha.minutosRestantes,
        tentativasRestantes: 0,
        offline,
        erro: 'Limite de tentativas excedido (5 tentativas). Sua conta foi bloqueada por 15 minutos por segurança.',
      };
    }

    return {
      ok: false,
      bloqueado: false,
      segundosRestantes: 0,
      minutosRestantes: 0,
      tentativasRestantes: falha.tentativasRestantes,
      offline,
      erro: `Dados não encontrados. Verifique seu telefone/CPF e o código. (${falha.tentativasRestantes} tentativa(s) restante(s))`,
    };
  }

  limparTentativas(rlKey);

  if (persistirSessao !== false) {
    salvarSessao({ tipo: 'paciente', paciente: pacienteEncontrado });
  }

  return {
    ok: true,
    tipo: 'paciente',
    paciente: pacienteEncontrado,
    offline,
  };
}

/**
 * Solicita o reenvio de PIN via RPC segura `solicitar_reenvio_pin` e retorna o link WhatsApp pronto.
 *
 * @param {object} [params]
 * @param {string} params.identificador
 * @param {object | null} [params.supabase]
 */
export async function solicitarReenvioPin({ identificador, supabase = defaultSupabase } = {}) {
  const idDigits = onlyDigits(identificador);
  const idTelNorm = normalizarTelefoneBR(idDigits);

  if (idTelNorm.length < 10 && idDigits.length !== 11) {
    return {
      ok: false,
      whatsappClinica: CLINIC_WHATSAPP_DEFAULT,
      whatsappUrl: buildWhatsAppUrl(CLINIC_WHATSAPP_DEFAULT),
      erro: 'Informe um telefone válido com DDD ou CPF completo.',
    };
  }

  const msgWhatsApp = `Olá Dra. Lorena! Esqueci meu PIN de acesso ao Portal do Paciente. Meu identificador cadastrado é: ${idDigits}`;

  if (canUseRemote(supabase) && typeof supabase.rpc === 'function') {
    try {
      const { data, error } = await supabase.rpc('solicitar_reenvio_pin', {
        p_identificador: idDigits,
      });

      const whatsappClinica = data?.whatsapp_clinica || CLINIC_WHATSAPP_DEFAULT;
      const whatsappUrl = buildWhatsAppUrl(whatsappClinica, msgWhatsApp);

      if (error) {
        return {
          ok: false,
          whatsappClinica,
          whatsappUrl,
          erro: error.message || 'Não foi possível registrar sua solicitação agora.',
        };
      }

      if (data && (data.bloqueado || data.ok === false)) {
        return {
          ok: false,
          bloqueado: Boolean(data.bloqueado),
          segundosRestantes: Number(data.segundos_restantes || 0),
          whatsappClinica,
          whatsappUrl,
          erro: data.erro || data.mensagem || 'Não foi possível solicitar o reenvio do PIN.',
        };
      }

      return {
        ok: true,
        whatsappClinica,
        whatsappUrl,
        mensagem:
          data?.mensagem ||
          'Se o cadastro existir, sua solicitação foi registrada para reenvio via WhatsApp da clínica.',
      };
    } catch (err) {
      return {
        ok: false,
        whatsappClinica: CLINIC_WHATSAPP_DEFAULT,
        whatsappUrl: buildWhatsAppUrl(CLINIC_WHATSAPP_DEFAULT, msgWhatsApp),
        erro: err?.message || 'Erro ao solicitar reenvio de PIN.',
      };
    }
  }

  return {
    ok: true,
    offline: true,
    whatsappClinica: CLINIC_WHATSAPP_DEFAULT,
    whatsappUrl: buildWhatsAppUrl(CLINIC_WHATSAPP_DEFAULT, msgWhatsApp),
    mensagem: 'Sem conexão com o servidor. Entre em contato pelo WhatsApp da clínica.',
  };
}

/**
 * Cadastra um novo paciente utilizando a RPC segura `cadastrar_paciente` (ou cache local offline),
 * atualiza `PACIENTES_CACHE` e persiste a sessão quando solicitado.
 *
 * @param {object} [params]
 * @param {string} params.nome
 * @param {string} params.telefone
 * @param {string} params.codigoAcesso
 * @param {string | null} [params.cpf=null]
 * @param {object | null} [params.supabase]
 * @param {boolean} [params.persistirSessao=true]
 */
export async function cadastrarPaciente({
  nome,
  telefone,
  codigoAcesso,
  cpf = null,
  supabase = defaultSupabase,
  persistirSessao = true,
} = {}) {
  const nomeLimpo = typeof nome === 'string' ? nome.trim() : '';
  const telLimpo = typeof telefone === 'string' ? telefone.trim() : String(telefone ?? '').trim();
  const telNorm = normalizarTelefoneBR(telLimpo);
  const codLimpo = typeof codigoAcesso === 'string' ? codigoAcesso.trim() : String(codigoAcesso ?? '').trim();
  const cpfDigits = onlyDigits(cpf);
  const cpfLimpo = cpfDigits ? cpfDigits : null;

  if (nomeLimpo.length < 2) {
    return { ok: false, erro: 'Informe um nome válido.' };
  }
  if (telNorm.length < 10) {
    return { ok: false, erro: 'Informe um telefone válido com DDD.' };
  }
  if (codLimpo.length < 4 || codLimpo.length > 6) {
    return { ok: false, erro: 'O código de acesso deve ter entre 4 e 6 caracteres.' };
  }
  if (cpfDigits.length > 0 && cpfDigits.length !== 11) {
    return { ok: false, erro: 'CPF inválido.' };
  }

  const salvarNoCache = (paciente) => {
    const cacheAtual = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
    const lista = Array.isArray(cacheAtual) ? cacheAtual : [];
    const atualizado = [paciente, ...lista.filter((p) => p?.id !== paciente.id)];
    secureStorage.setItem(STORAGE_KEYS.PACIENTES_CACHE, atualizado);
  };

  if (canUseRemote(supabase) && typeof supabase.rpc === 'function') {
    try {
      const { data, error } = await supabase.rpc('cadastrar_paciente', {
        p_nome: nomeLimpo,
        p_telefone: telLimpo,
        p_codigo_acesso: codLimpo,
        p_cpf: cpfLimpo,
      });

      if (error) {
        return {
          ok: false,
          erro: error.message || 'Erro ao cadastrar paciente.',
        };
      }

      if (data && data.ok === false) {
        return {
          ok: false,
          conflito: Boolean(data.conflito),
          bloqueado: Boolean(data.bloqueado),
          segundosRestantes: Number(data.segundos_restantes || 0),
          erro: data.erro || 'Não foi possível concluir o cadastro.',
        };
      }

      const paciente = data?.paciente || null;
      if (!paciente) {
        return { ok: false, erro: 'Resposta inválida ao cadastrar paciente.' };
      }

      salvarNoCache(paciente);
      if (persistirSessao !== false) {
        salvarSessao({ tipo: 'paciente', paciente });
      }

      return {
        ok: true,
        paciente,
        offline: false,
      };
    } catch (err) {
      return {
        ok: false,
        erro: err?.message || 'Erro inesperado ao cadastrar paciente.',
      };
    }
  }

  const cacheAtual = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
  const lista = Array.isArray(cacheAtual) ? cacheAtual : [];
  const conflito = lista.some((p) => {
    const pTel = normalizarTelefoneBR(p?.telefone);
    const pCpf = onlyDigits(p?.cpf);
    return (
      (telNorm.length >= 10 && pTel === telNorm) ||
      (cpfDigits.length === 11 && pCpf === cpfDigits)
    );
  });

  if (conflito) {
    return {
      ok: false,
      conflito: true,
      offline: true,
      erro: 'Já existe um cadastro com estes dados. Utilize seu código de acesso ou solicite o reenvio do PIN.',
    };
  }

  const novoPaciente = {
    id: `offline-${Date.now()}`,
    nome: nomeLimpo,
    telefone: telLimpo,
    cpf: cpfLimpo,
    codigo_acesso: codLimpo,
    created_at: new Date().toISOString(),
    isOffline: true,
  };

  salvarNoCache(novoPaciente);
  if (persistirSessao !== false) {
    salvarSessao({ tipo: 'paciente', paciente: novoPaciente });
  }

  return {
    ok: true,
    paciente: novoPaciente,
    offline: true,
  };
}
