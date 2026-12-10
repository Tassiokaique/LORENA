import { STORAGE_KEYS } from './constants.js';
import { supabase, isSupabaseConfigured } from './supabase.js';
import { secureStorage } from './secureStorage.js';
import {
  withExponentialBackoff,
  enqueuePendingMutation,
  enqueuePendingDelete,
} from './resilience.js';
import { onlyDigits, formatDateBR, buildWhatsAppUrl } from './formatters.js';

function isNetworkOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function canUseRemote(client) {
  return Boolean(
    client &&
      typeof client.from === 'function' &&
      (client !== supabase || isSupabaseConfigured) &&
      isNetworkOnline()
  );
}

function ordenarPacientesPorNome(lista) {
  return [...lista].sort((a, b) =>
    String(a?.nome || '').localeCompare(String(b?.nome || ''), 'pt-BR')
  );
}

function sanitizePacientePayload(payload) {
  if (!payload || typeof payload !== 'object') return {};
  const { id, isOffline, ...rest } = payload;
  return rest;
}

/**
 * Gera um código de acesso numérico seguro de 4 a 6 dígitos usando `crypto.getRandomValues`
 * (ou `Math.random` como fallback seguro), garantindo primeiro dígito não nulo.
 *
 * @param {number} [digitos=6]
 * @returns {string}
 */
export function gerarCodigoAcessoPaciente(digitos = 6) {
  const safeDigits = Math.min(6, Math.max(4, Math.floor(Number(digitos) || 6)));
  const min = Math.pow(10, safeDigits - 1);
  const span = 9 * min;

  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoApi.getRandomValues(buf);
    return String(min + (buf[0] % span));
  }

  return String(Math.floor(min + Math.random() * span));
}

/**
 * Filtra pacientes por nome, CPF (somente quando há dígitos na busca, corrigindo `includes('')`)
 * ou telefone.
 *
 * @param {Array<object>} pacientes
 * @param {string} [termoBusca='']
 * @returns {Array<object>}
 */
export function filtrarPacientes(pacientes, termoBusca = '') {
  if (!Array.isArray(pacientes)) return [];

  const termoTrimmed = typeof termoBusca === 'string' ? termoBusca.trim() : '';
  if (!termoTrimmed) return [...pacientes];

  const termoLower = termoTrimmed.toLowerCase();
  const termoDigits = onlyDigits(termoTrimmed);

  return pacientes.filter((p) => {
    if (!p || typeof p !== 'object') return false;

    const nome = String(p.nome || '').toLowerCase();
    if (nome.includes(termoLower)) return true;

    const telRaw = String(p.telefone || '').toLowerCase();
    if (telRaw.includes(termoLower)) return true;

    if (termoDigits.length > 0) {
      const cpfDigits = onlyDigits(p.cpf);
      const telDigits = onlyDigits(p.telefone);
      if (cpfDigits.includes(termoDigits) || telDigits.includes(termoDigits)) {
        return true;
      }
    }

    return false;
  });
}

/**
 * Formata o resumo textual completo da anamnese clínica para cópia ou impressão,
 * usando datas locais sem deslocamento UTC e ignorando respostas em branco.
 *
 * @param {object | null | undefined} paciente
 * @param {object | null | undefined} anamnese
 * @param {Array<object>} [perguntas=[]]
 * @returns {string}
 */
export function formatarResumoAnamnese(paciente, anamnese, perguntas = []) {
  if (!anamnese || typeof anamnese !== 'object') return '';

  const dataRef = anamnese.dataAtualizacao || anamnese.dataCriacao;
  const dataStr = formatDateBR(dataRef) || 'Não informada';

  const linhas = [
    'FICHA CLÍNICA & ANAMNESE - ODONTOLOGIA',
    `Paciente: ${paciente?.nome || anamnese.pacienteNome || 'Paciente'}`,
    `Telefone: ${paciente?.telefone || 'Não informado'} | CPF: ${paciente?.cpf || 'Não informado'}`,
    `Última Atualização: ${dataStr}`,
    '----------------------------------------------------',
  ];

  if (anamnese.alertaClinico) {
    linhas.push(`ALERTA MÉDICO/ODONTOLÓGICO: ${anamnese.alertaClinico}`);
    linhas.push('----------------------------------------------------');
  }

  const respostas = anamnese.respostas && typeof anamnese.respostas === 'object' ? anamnese.respostas : {};
  (Array.isArray(perguntas) ? perguntas : []).forEach((p, idx) => {
    if (!p || !p.id) return;
    const resp = respostas[p.id];
    const obs = typeof resp?.observacao === 'string' ? resp.observacao.trim() : '';
    const hasResposta = Boolean(resp && (resp.resposta || obs));
    if (!hasResposta) return;

    linhas.push(`${idx + 1}. [${p.categoria || 'Geral'}] ${p.texto || ''}`);
    const respostaTexto = resp.resposta ? String(resp.resposta).toUpperCase() : 'Livre';
    linhas.push(`   Resposta: ${respostaTexto}${obs ? ` - Detalhes: "${obs}"` : ''}`);
  });

  const obsGerais = typeof anamnese.observacoesGerais === 'string' ? anamnese.observacoesGerais.trim() : '';
  if (obsGerais) {
    linhas.push('----------------------------------------------------');
    linhas.push(`Observações Clínicas Gerais: ${obsGerais}`);
  }

  return linhas.join('\n');
}

/**
 * Monta a URL `https://wa.me/...` pronta para enviar ao paciente seu link e PIN de acesso ao portal.
 *
 * @param {object | null | undefined} paciente
 * @param {string} [originUrl='']
 * @returns {string}
 */
export function buildLinkAcessoPortalWhatsApp(paciente, originUrl = '') {
  if (!paciente || !paciente.telefone) return '';

  const primeiroNome = String(paciente.nome || 'Paciente').trim().split(/\s+/)[0] || 'Paciente';
  const urlPortal =
    originUrl ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  const loginIdentificador = paciente.telefone || paciente.cpf || '';
  const codigo = paciente.codigo_acesso || 'Solicite à clínica';

  const texto =
    `Olá, ${primeiroNome}! 😊\n\n` +
    `Agora você tem acesso ao seu *Portal do Paciente - Dra. Lorena*, onde pode acompanhar suas consultas, ver fotos da sua evolução e ler orientações!\n\n` +
    `🔗 Acesse: ${urlPortal}\n` +
    `📱 Seu login (WhatsApp ou CPF): *${loginIdentificador}*\n` +
    `🔑 Seu Código de Acesso: *${codigo}*`;

  return buildWhatsAppUrl(paciente.telefone, texto);
}

/**
 * Carrega a lista de pacientes do Supabase (com backoff) e atualiza o cache criptografado,
 * recorrendo ao cache local quando offline ou em caso de falha.
 *
 * @param {object | null} [supabaseClient=supabase]
 * @param {{ maxRetries?: number, retryDelayMs?: number }} [options]
 * @returns {Promise<{ pacientes: Array<object>, offline: boolean, erro?: string }>}
 */
export async function carregarPacientesComCache(
  supabaseClient = supabase,
  { maxRetries = 2, retryDelayMs = 250 } = {}
) {
  const cached = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
  const cachedList = Array.isArray(cached) ? cached : [];

  if (!canUseRemote(supabaseClient)) {
    return { pacientes: cachedList, offline: true };
  }

  try {
    const { data, error } = await withExponentialBackoff(
      () =>
        supabaseClient
          .from('pacientes')
          .select('*')
          .order('nome', { ascending: true }),
      maxRetries,
      retryDelayMs
    );

    if (!error && Array.isArray(data)) {
      secureStorage.setItem(STORAGE_KEYS.PACIENTES_CACHE, data);
      return { pacientes: data, offline: false };
    }

    return {
      pacientes: cachedList,
      offline: true,
      erro: error?.message || 'Falha ao carregar pacientes.',
    };
  } catch (err) {
    return {
      pacientes: cachedList,
      offline: true,
      erro: err?.message || 'Falha ao carregar pacientes.',
    };
  }
}

/**
 * Cria um novo paciente no Supabase (ou no cache local + fila offline em caso de indisponibilidade).
 *
 * @param {object} [params]
 * @param {object} params.payload
 * @param {object | null} [params.supabase=supabase]
 * @param {boolean} [params.forceOffline=false]
 * @param {number} [params.now=Date.now()]
 * @returns {Promise<{ paciente: object | null, offline: boolean, erro?: string }>}
 */
export async function criarPacienteComFallback({
  payload,
  supabase: supabaseClient = supabase,
  forceOffline = false,
  now = Date.now(),
} = {}) {
  const nomeLimpo = typeof payload?.nome === 'string' ? payload.nome.trim() : '';
  if (nomeLimpo.length < 2) {
    return {
      paciente: null,
      offline: false,
      erro: 'Informe o nome completo do paciente (mínimo 2 caracteres).',
    };
  }

  const codigoAcesso = String(payload?.codigo_acesso || '').trim() || gerarCodigoAcessoPaciente(6);
  const dadosLimpos = sanitizePacientePayload({
    ...payload,
    nome: nomeLimpo,
    codigo_acesso: codigoAcesso,
  });

  const atualizarCacheComPaciente = (novoPaciente) => {
    const atual = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
    const lista = Array.isArray(atual) ? atual : [];
    const semDuplicata = lista.filter((p) => p?.id !== novoPaciente.id);
    const ordenado = ordenarPacientesPorNome([...semDuplicata, novoPaciente]);
    secureStorage.setItem(STORAGE_KEYS.PACIENTES_CACHE, ordenado);
  };

  const criarOffline = (erroMsg) => {
    const localId = `offline-${now}`;
    const localPaciente = {
      ...dadosLimpos,
      id: localId,
      created_at: new Date(now).toISOString(),
      isOffline: true,
    };
    atualizarCacheComPaciente(localPaciente);
    enqueuePendingMutation({
      tabela: 'pacientes',
      operacao: 'insert',
      payload: dadosLimpos,
      localId,
      createdAt: localPaciente.created_at,
    });
    return {
      paciente: localPaciente,
      offline: true,
      ...(erroMsg ? { erro: erroMsg } : {}),
    };
  };

  if (!forceOffline && canUseRemote(supabaseClient)) {
    try {
      const insertBuilder = supabaseClient.from('pacientes').insert([dadosLimpos]);
      const res =
        typeof insertBuilder?.select === 'function'
          ? await insertBuilder.select()
          : await insertBuilder;

      if (!res?.error) {
        const created = Array.isArray(res?.data) ? res.data[0] : res?.data;
        const finalPaciente = created || { ...dadosLimpos };
        atualizarCacheComPaciente(finalPaciente);
        return {
          paciente: finalPaciente,
          offline: false,
        };
      }

      return criarOffline(res.error.message || 'Falha ao cadastrar paciente no servidor.');
    } catch (err) {
      return criarOffline(err?.message || 'Falha ao cadastrar paciente no servidor.');
    }
  }

  return criarOffline();
}

/**
 * Exclui um paciente do cache local e do Supabase (ou enfileira exclusão offline).
 *
 * @param {object} [params]
 * @param {string} params.id
 * @param {object | null} [params.supabase=supabase]
 * @param {boolean} [params.forceOffline=false]
 * @returns {Promise<{ ok: boolean, offline: boolean, erro?: string }>}
 */
export async function excluirPacienteComFallback({
  id,
  supabase: supabaseClient = supabase,
  forceOffline = false,
} = {}) {
  if (!id) {
    return { ok: false, offline: false, erro: 'ID do paciente obrigatório.' };
  }

  const idStr = String(id);
  const atual = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
  const lista = Array.isArray(atual) ? atual : [];
  secureStorage.setItem(
    STORAGE_KEYS.PACIENTES_CACHE,
    lista.filter((p) => String(p?.id || '') !== idStr)
  );

  if (idStr.startsWith('offline-')) {
    enqueuePendingDelete(idStr, 'pacientes');
    return { ok: true, offline: true };
  }

  if (forceOffline || !canUseRemote(supabaseClient)) {
    enqueuePendingDelete(idStr, 'pacientes');
    return { ok: true, offline: true };
  }

  try {
    const { error } = await supabaseClient.from('pacientes').delete().eq('id', idStr);
    if (error) {
      enqueuePendingDelete(idStr, 'pacientes');
      return {
        ok: true,
        offline: true,
        erro: error.message || 'Falha ao excluir paciente no servidor.',
      };
    }

    return { ok: true, offline: false };
  } catch (err) {
    enqueuePendingDelete(idStr, 'pacientes');
    return {
      ok: true,
      offline: true,
      erro: err?.message || 'Falha ao excluir paciente no servidor.',
    };
  }
}
