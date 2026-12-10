import { supabase, isSupabaseConfigured } from './supabase.js';
import { getLocalDateISO, parseCurrencyInput, formatDateBR } from './formatters.js';
import {
  withExponentialBackoff,
  getLocalCache,
  setLocalCache,
  enqueuePendingTransaction,
  enqueuePendingDelete,
  sanitizeTransacaoPayload,
} from './resilience.js';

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

function raceTimeout(promise, timeoutMs) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }

  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      reject(new Error('Tempo limite excedido ao consultar transações.'));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId !== undefined) clearTimeout(timerId);
  });
}

/**
 * Arredonda valores monetários para 2 casas decimais evitando imprecisão IEEE-754.
 *
 * @param {number} value
 * @returns {number}
 */
export function roundCents(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

/**
 * Normaliza valores financeiros numéricos ou strings BRL/US para `number` finito (ou `NaN`).
 *
 * @param {number | string | null | undefined} raw
 * @returns {number}
 */
export function normalizarValorFinanceiro(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  return parseCurrencyInput(raw);
}

/**
 * Calcula entradas, saídas e saldo com precisão em centavos.
 *
 * @param {Array<object>} transacoes
 * @returns {{ entradas: number, saidas: number, saldo: number }}
 */
export function calcularResumoFinanceiro(transacoes) {
  if (!Array.isArray(transacoes) || transacoes.length === 0) {
    return { entradas: 0, saidas: 0, saldo: 0 };
  }

  let entradasCents = 0;
  let saidasCents = 0;

  for (const item of transacoes) {
    if (!item || typeof item !== 'object') continue;
    const valorNum = normalizarValorFinanceiro(item.valor);
    if (!Number.isFinite(valorNum)) continue;

    const cents = Math.round(valorNum * 100);
    if (item.tipo === 'entrada') {
      entradasCents += cents;
    } else if (item.tipo === 'saida') {
      saidasCents += cents;
    }
  }

  const entradas = entradasCents / 100;
  const saidas = saidasCents / 100;
  const saldo = (entradasCents - saidasCents) / 100;

  return { entradas, saidas, saldo };
}

/**
 * Resolve o nome do paciente associado a uma transação, seja pelo join `pacientes.nome`
 * ou pela lista de pacientes em memória.
 *
 * @param {object | null | undefined} transacao
 * @param {Array<object>} [pacientes=[]]
 * @returns {string}
 */
export function resolverNomePacienteTransacao(transacao, pacientes = []) {
  if (!transacao || typeof transacao !== 'object') return '';
  if (transacao.pacientes?.nome) return String(transacao.pacientes.nome);
  if (transacao.paciente_id && Array.isArray(pacientes)) {
    const pid = String(transacao.paciente_id);
    const encontrado = pacientes.find((p) => p && String(p.id) === pid);
    if (encontrado?.nome) return String(encontrado.nome);
  }
  return '';
}

/**
 * Filtra transações por tipo, categoria, paciente, mês (`YYYY-MM` ou `'todos'`) e termo de busca.
 *
 * @param {Array<object>} transacoes
 * @param {{ tipo?: string, categoria?: string, pacienteId?: string, busca?: string, mes?: string, pacientes?: Array<object> }} [filtros]
 * @returns {Array<object>}
 */
export function filtrarTransacoes(
  transacoes,
  { tipo = 'todos', categoria = 'Todas', pacienteId = '', busca = '', mes = 'todos', pacientes = [] } = {}
) {
  if (!Array.isArray(transacoes)) return [];

  const termo = typeof busca === 'string' ? busca.trim().toLowerCase() : '';
  const pidFiltro = pacienteId ? String(pacienteId) : '';
  const mesFiltro = typeof mes === 'string' && /^\d{4}-\d{2}$/.test(mes.trim()) ? mes.trim() : '';

  return transacoes.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    if (mesFiltro && !String(item.data || '').startsWith(mesFiltro)) return false;
    if (tipo && tipo !== 'todos' && item.tipo !== tipo) return false;
    if (categoria && categoria !== 'Todas' && item.categoria !== categoria) return false;
    if (pidFiltro && String(item.paciente_id || '') !== pidFiltro) return false;
    if (termo) {
      const desc = String(item.descricao || '').toLowerCase();
      const cat = String(item.categoria || '').toLowerCase();
      const pacNome = resolverNomePacienteTransacao(item, pacientes).toLowerCase();
      if (!desc.includes(termo) && !cat.includes(termo) && !pacNome.includes(termo)) {
        return false;
      }
    }
    return true;
  });
}

const MESES_PT_LABELS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

/**
 * Desloca uma string `YYYY-MM` em `deltaMeses` inteiros (ex.: `-1`, `+1`),
 * tratando corretamente viradas de ano. Se inválida, recorre ao mês local atual.
 *
 * @param {string} mesISO
 * @param {number} [deltaMeses=0]
 * @returns {string}
 */
export function deslocarMesISO(mesISO, deltaMeses = 0) {
  const baseMatch = typeof mesISO === 'string' ? /^(\d{4})-(\d{2})$/.exec(mesISO.trim()) : null;
  let ano;
  let mes;

  if (baseMatch) {
    ano = Number(baseMatch[1]);
    mes = Number(baseMatch[2]);
    if (mes < 1 || mes > 12) {
      const hojeISO = getLocalDateISO();
      const [hAno, hMes] = hojeISO.split('-');
      ano = Number(hAno);
      mes = Number(hMes);
    }
  } else {
    const hojeISO = getLocalDateISO();
    const [hAno, hMes] = hojeISO.split('-');
    ano = Number(hAno);
    mes = Number(hMes);
  }

  const delta = Number.isFinite(Number(deltaMeses)) ? Math.trunc(Number(deltaMeses)) : 0;
  const alvo = new Date(ano, mes - 1 + delta, 1);
  return `${String(alvo.getFullYear()).padStart(4, '0')}-${String(alvo.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Formata uma competência `'YYYY-MM'` como `'Mês / YYYY'` em português,
 * ou retorna `'Todos os períodos'` quando `mesISO === 'todos'` ou vazio.
 *
 * @param {string} mesISO
 * @returns {string}
 */
export function formatarMesAnoLabel(mesISO) {
  if (!mesISO || mesISO === 'todos') return 'Todos os períodos';
  const match = typeof mesISO === 'string' ? /^(\d{4})-(\d{2})$/.exec(mesISO.trim()) : null;
  if (!match) return 'Todos os períodos';

  const ano = match[1];
  const mesIdx = Number(match[2]) - 1;
  if (mesIdx < 0 || mesIdx > 11) return 'Todos os períodos';

  return `${MESES_PT_LABELS[mesIdx]} / ${ano}`;
}

function sanitizarCelulaCsvTexto(valor) {
  let texto = String(valor ?? '');
  if (/^[=+\-@\t\r]/.test(texto)) {
    texto = `'${texto}`;
  }
  if (/[;"\r\n]/.test(texto)) {
    return `"${texto.replace(/"/g, '""')}"`;
  }
  return texto;
}

/**
 * Gera conteúdo CSV com BOM UTF-8 e separador `;` para exportação financeira em Excel PT-BR.
 *
 * @param {Array<object>} transacoes
 * @param {Array<object>} [pacientes=[]]
 * @returns {string}
 */
export function gerarCsvFinanceiro(transacoes, pacientes = []) {
  const linhas = ['Data;Descrição;Paciente;Categoria;Tipo;Valor'];
  const lista = Array.isArray(transacoes) ? transacoes : [];

  for (const item of lista) {
    if (!item || typeof item !== 'object') continue;
    const dataBR = formatDateBR(item.data) || String(item.data || '');
    const descricao = sanitizarCelulaCsvTexto(item.descricao || '');
    const pacienteNome = sanitizarCelulaCsvTexto(resolverNomePacienteTransacao(item, pacientes));
    const categoria = sanitizarCelulaCsvTexto(item.categoria || '');
    const tipoLabel = item.tipo === 'saida' ? 'Saída' : 'Entrada';

    const valorNum = normalizarValorFinanceiro(item.valor);
    const valorValido = Number.isFinite(valorNum) ? roundCents(valorNum) : 0;
    const valorSinalizado = item.tipo === 'saida' ? -Math.abs(valorValido) : valorValido;
    const valorFormatado = valorSinalizado.toFixed(2).replace('.', ',');

    linhas.push([dataBR, descricao, pacienteNome, categoria, tipoLabel, valorFormatado].join(';'));
  }

  return `\uFEFF${linhas.join('\r\n')}`;
}

/**
 * Agrupa transações por categoria acumulando entradas, saídas e saldo líquido em centavos.
 *
 * @param {Array<object>} transacoes
 * @returns {Record<string, { entradas: number, saidas: number, saldo: number, count: number }>}
 */
export function agruparTransacoesPorCategoria(transacoes) {
  if (!Array.isArray(transacoes)) return {};

  const grupos = {};
  for (const item of transacoes) {
    if (!item || typeof item !== 'object') continue;
    const cat = String(item.categoria || 'Outros');
    if (!grupos[cat]) {
      grupos[cat] = { entradas: 0, saidas: 0, saldo: 0, count: 0 };
    }
    const valorNum = normalizarValorFinanceiro(item.valor);
    if (Number.isFinite(valorNum)) {
      if (item.tipo === 'entrada') {
        grupos[cat].entradas = roundCents(grupos[cat].entradas + valorNum);
      } else if (item.tipo === 'saida') {
        grupos[cat].saidas = roundCents(grupos[cat].saidas + valorNum);
      }
      grupos[cat].saldo = roundCents(grupos[cat].entradas - grupos[cat].saidas);
    }
    grupos[cat].count += 1;
  }

  return grupos;
}

/**
 * Carrega transações do Supabase (com backoff e timeout) ou recorre ao cache local seguro.
 *
 * @param {object | null} [supabaseClient=supabase]
 * @param {{ timeoutMs?: number, maxRetries?: number, retryDelayMs?: number }} [options]
 * @returns {Promise<{ transacoes: Array<object>, offline: boolean, erro?: string }>}
 */
export async function carregarTransacoesComCache(
  supabaseClient = supabase,
  { timeoutMs = 4000, maxRetries = 2, retryDelayMs = 200 } = {}
) {
  const local = getLocalCache();

  if (!canUseRemote(supabaseClient)) {
    return { transacoes: local, offline: true };
  }

  try {
    const { data, error } = await withExponentialBackoff(
      () =>
        raceTimeout(
          supabaseClient
            .from('transacoes')
            .select('*, pacientes(nome)')
            .order('data', { ascending: false })
            .order('created_at', { ascending: false }),
          timeoutMs
        ),
      maxRetries,
      retryDelayMs
    );

    if (!error && Array.isArray(data)) {
      setLocalCache(data);
      return { transacoes: data, offline: false };
    }

    const fallbackRes = await supabaseClient
      .from('transacoes')
      .select('*')
      .order('data', { ascending: false });

    if (!fallbackRes?.error && Array.isArray(fallbackRes?.data)) {
      setLocalCache(fallbackRes.data);
      return { transacoes: fallbackRes.data, offline: false };
    }

    const erroMsg =
      fallbackRes?.error?.message ||
      error?.message ||
      'Falha ao carregar transações do servidor.';
    return { transacoes: local, offline: true, erro: erroMsg };
  } catch (err) {
    return {
      transacoes: local,
      offline: true,
      erro: err?.message || 'Falha ao carregar transações do servidor.',
    };
  }
}

/**
 * Valida, normaliza e registra uma transação no Supabase, com fallback automático para
 * cache local + fila de sincronização offline (`enqueuePendingTransaction`).
 *
 * @param {object} [params]
 * @param {object} params.payload
 * @param {object | null} [params.supabase=supabase]
 * @param {string | null} [params.pacienteNome=null]
 * @param {boolean} [params.forceOffline=false]
 * @param {number} [params.now=Date.now()]
 * @returns {Promise<{ transacao: object | null, offline: boolean, erro?: string }>}
 */
export async function registrarTransacaoComFallback({
  payload,
  supabase: supabaseClient = supabase,
  pacienteNome = null,
  forceOffline = false,
  now = Date.now(),
} = {}) {
  const descricao = typeof payload?.descricao === 'string' ? payload.descricao.trim() : '';
  if (!descricao) {
    return { transacao: null, offline: false, erro: 'Informe a descrição da transação.' };
  }

  const tipo = payload?.tipo;
  if (tipo !== 'entrada' && tipo !== 'saida') {
    return { transacao: null, offline: false, erro: 'Tipo de transação inválido.' };
  }

  const valorNum = normalizarValorFinanceiro(payload?.valor);
  if (!Number.isFinite(valorNum) || valorNum <= 0) {
    return { transacao: null, offline: false, erro: 'Informe um valor financeiro válido maior que zero.' };
  }

  const dataNormalizada = payload?.data || getLocalDateISO(new Date(now));
  const categoriaNormalizada = payload?.categoria || 'Outros';
  const pacienteIdNormalizado = payload?.paciente_id || null;

  const dbPayload = sanitizeTransacaoPayload({
    ...payload,
    descricao,
    valor: roundCents(valorNum),
    tipo,
    categoria: categoriaNormalizada,
    data: dataNormalizada,
    paciente_id: pacienteIdNormalizado,
  });

  const nomeUi = payload?.pacientes?.nome || pacienteNome || null;

  const prependToCache = (tx) => {
    const atual = getLocalCache();
    setLocalCache([tx, ...atual.filter((item) => item?.id !== tx.id)]);
  };

  const criarRegistroOffline = (erroMsg) => {
    const localTx = {
      ...dbPayload,
      pacientes: nomeUi ? { nome: nomeUi } : null,
      id: `offline-${now}`,
      created_at: new Date(now).toISOString(),
      isOffline: true,
    };
    prependToCache(localTx);
    enqueuePendingTransaction(localTx);
    return {
      transacao: localTx,
      offline: true,
      ...(erroMsg ? { erro: erroMsg } : {}),
    };
  };

  if (!forceOffline && canUseRemote(supabaseClient)) {
    try {
      const insertBuilder = supabaseClient.from('transacoes').insert([dbPayload]);
      let res;
      if (typeof insertBuilder?.select === 'function') {
        res = await insertBuilder.select('*, pacientes(nome)');
        if (res?.error && /relationship|pacientes/i.test(String(res.error.message || ''))) {
          res = await supabaseClient.from('transacoes').insert([dbPayload]).select('*');
        }
      } else {
        res = await insertBuilder;
      }

      if (!res?.error) {
        const created = Array.isArray(res?.data) ? res.data[0] : res?.data;
        const finalTx = created || {
          ...dbPayload,
          ...(nomeUi ? { pacientes: { nome: nomeUi } } : {}),
        };
        if (finalTx && nomeUi && !finalTx.pacientes?.nome) {
          finalTx.pacientes = { nome: nomeUi };
        }
        prependToCache(finalTx);
        return {
          transacao: finalTx,
          offline: false,
        };
      }

      return criarRegistroOffline(res.error.message || 'Falha ao salvar transação no servidor.');
    } catch (err) {
      return criarRegistroOffline(err?.message || 'Falha ao salvar transação no servidor.');
    }
  }

  return criarRegistroOffline();
}

/**
 * Exclui uma transação do cache local e do Supabase; quando offline ou em falha remota,
 * enfileira a exclusão via `enqueuePendingDelete` (ou cancela inserts `offline-*` pendentes).
 *
 * @param {object} [params]
 * @param {string} params.id
 * @param {object | null} [params.supabase=supabase]
 * @param {boolean} [params.forceOffline=false]
 * @returns {Promise<{ ok: boolean, offline: boolean, erro?: string }>}
 */
export async function excluirTransacaoComFallback({
  id,
  supabase: supabaseClient = supabase,
  forceOffline = false,
} = {}) {
  if (!id) {
    return { ok: false, offline: false, erro: 'ID da transação obrigatório.' };
  }

  const idStr = String(id);
  const atualizado = getLocalCache().filter((item) => String(item?.id || '') !== idStr);
  setLocalCache(atualizado);

  if (idStr.startsWith('offline-')) {
    enqueuePendingDelete(idStr, 'transacoes');
    return { ok: true, offline: true };
  }

  if (forceOffline || !canUseRemote(supabaseClient)) {
    enqueuePendingDelete(idStr, 'transacoes');
    return { ok: true, offline: true };
  }

  try {
    const { error } = await supabaseClient.from('transacoes').delete().eq('id', idStr);
    if (error) {
      enqueuePendingDelete(idStr, 'transacoes');
      return {
        ok: true,
        offline: true,
        erro: error.message || 'Falha ao excluir transação no servidor.',
      };
    }

    return { ok: true, offline: false };
  } catch (err) {
    enqueuePendingDelete(idStr, 'transacoes');
    return {
      ok: true,
      offline: true,
      erro: err?.message || 'Falha ao excluir transação no servidor.',
    };
  }
}
