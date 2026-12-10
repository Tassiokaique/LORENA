// Protocolo de Resiliência e Tolerância a Falhas
import { STORAGE_KEYS } from './constants.js';
import { secureStorage } from './secureStorage.js';

/**
 * Remove campos efêmeros/relacionais da UI antes de enviar registros da tabela `transacoes` ao PostgreSQL.
 */
export function sanitizeTransacaoPayload(item) {
  if (!item || typeof item !== 'object') return {};
  const { id, isOffline, pacientes, ...rest } = item;
  return rest;
}

function gerarQueueId() {
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizarItemFila(item) {
  if (item && typeof item === 'object' && item.operacao && item.tabela) {
    return {
      ...item,
      queueId: item.queueId || gerarQueueId(),
      payload:
        item.tabela === 'transacoes' && item.payload
          ? sanitizeTransacaoPayload(item.payload)
          : item.payload,
    };
  }

  return {
    queueId: gerarQueueId(),
    tabela: 'transacoes',
    operacao: 'insert',
    payload: sanitizeTransacaoPayload(item),
    localId: item?.id ? String(item.id) : undefined,
    createdAt: item?.created_at || new Date().toISOString(),
  };
}

/**
 * Camada 1: Retentativa com Exponential Backoff e Jitter.
 * Quando `baseDelayMs <= 0`, não aplica jitter nem atraso artificial (ideal para testes).
 */
export async function withExponentialBackoff(fn, maxRetries = 2, baseDelayMs = 250) {
  if (typeof fn !== 'function') {
    throw new TypeError('O parâmetro fn deve ser uma função.');
  }

  const safeMaxRetries = Number.isFinite(maxRetries) && maxRetries >= 0 ? Math.floor(maxRetries) : 0;
  const safeBaseDelay = Number.isFinite(baseDelayMs) && baseDelayMs > 0 ? baseDelayMs : 0;

  let attempt = 0;
  while (attempt <= safeMaxRetries) {
    try {
      return await fn();
    } catch (error) {
      attempt += 1;
      if (attempt > safeMaxRetries) throw error;

      if (safeBaseDelay > 0) {
        const jitter = Math.random() * Math.min(100, safeBaseDelay);
        const delay = Math.pow(2, attempt - 1) * safeBaseDelay + jitter;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
}

/**
 * Camada 2: Armazenamento Local (Cache Offline e Fila de Sincronização)
 */
export function getLocalCache() {
  try {
    const data = secureStorage.getItem(STORAGE_KEYS.TRANSACOES_CACHE, []);
    return Array.isArray(data) ? data : [];
  } catch (e) {
    console.error('Falha ao ler cache local seguro:', e);
    return [];
  }
}

export function setLocalCache(transacoes) {
  try {
    secureStorage.setItem(STORAGE_KEYS.TRANSACOES_CACHE, transacoes);
  } catch (e) {
    console.error('Falha ao salvar no cache local seguro:', e);
  }
}

export function getPendingQueue() {
  try {
    const data = secureStorage.getItem(STORAGE_KEYS.TRANSACOES_QUEUE, []);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function savePendingQueue(queue) {
  if (!Array.isArray(queue) || queue.length === 0) {
    secureStorage.removeItem(STORAGE_KEYS.TRANSACOES_QUEUE);
    return;
  }
  secureStorage.setItem(STORAGE_KEYS.TRANSACOES_QUEUE, queue);
}

/**
 * Enfileira uma mutação offline tipada (`insert` | `update` | `delete`) em ordem FIFO.
 */
export function enqueuePendingMutation(mutacao) {
  try {
    if (!mutacao || !mutacao.tabela || !mutacao.operacao) return null;
    const queue = getPendingQueue();
    const item = normalizarItemFila({
      ...mutacao,
      createdAt: mutacao.createdAt || new Date().toISOString(),
    });
    queue.push(item);
    savePendingQueue(queue);
    return item;
  } catch (e) {
    console.error('Falha ao enfileirar mutação offline:', e);
    return null;
  }
}

/**
 * Enfileira criação de transação offline (mantém assinatura legada).
 */
export function enqueuePendingTransaction(transaction) {
  return enqueuePendingMutation({
    tabela: 'transacoes',
    operacao: 'insert',
    payload: sanitizeTransacaoPayload(transaction),
    localId: transaction?.id ? String(transaction.id) : undefined,
    createdAt: transaction?.created_at || new Date().toISOString(),
  });
}

/**
 * Enfileira atualização offline; se o registro ainda for `offline-*` pendente na fila, atualiza o insert local.
 */
export function enqueuePendingUpdate(id, payload, tabela = 'transacoes') {
  if (!id) return null;
  const idStr = String(id);
  const sanitized = tabela === 'transacoes' ? sanitizeTransacaoPayload(payload) : { ...(payload || {}) };

  try {
    if (idStr.startsWith('offline-')) {
      const queue = getPendingQueue();
      const idx = queue.findIndex((raw) => {
        const item = normalizarItemFila(raw);
        return item.tabela === tabela && item.operacao === 'insert' && item.localId === idStr;
      });
      if (idx !== -1) {
        const current = normalizarItemFila(queue[idx]);
        current.payload = { ...(current.payload || {}), ...sanitized };
        queue[idx] = current;
        savePendingQueue(queue);
        return current;
      }
      return null;
    }

    return enqueuePendingMutation({
      tabela,
      operacao: 'update',
      payload: sanitized,
      filtro: { id: idStr },
    });
  } catch (e) {
    console.error('Falha ao enfileirar atualização offline:', e);
    return null;
  }
}

/**
 * Enfileira exclusão offline; cancela inserts locais `offline-*` ainda não sincronizados sem chamar exclusão remota.
 */
export function enqueuePendingDelete(id, tabela = 'transacoes') {
  if (!id) return null;
  const idStr = String(id);

  try {
    const queue = getPendingQueue();
    const hadPendingLocalInsert = queue.some((raw) => {
      const item = normalizarItemFila(raw);
      return item.tabela === tabela && item.operacao === 'insert' && item.localId === idStr;
    });

    if (hadPendingLocalInsert || idStr.startsWith('offline-')) {
      const filtered = queue.filter((raw) => {
        const item = normalizarItemFila(raw);
        return !(item.tabela === tabela && item.localId === idStr);
      });
      savePendingQueue(filtered);
      if (idStr.startsWith('offline-') || hadPendingLocalInsert) {
        return null;
      }
    }

    return enqueuePendingMutation({
      tabela,
      operacao: 'delete',
      filtro: { id: idStr },
    });
  } catch (e) {
    console.error('Falha ao enfileirar exclusão offline:', e);
    return null;
  }
}

export function clearPendingQueue() {
  try {
    secureStorage.removeItem(STORAGE_KEYS.TRANSACOES_QUEUE);
  } catch (e) {
    console.error('Falha ao limpar fila:', e);
  }
}

async function executarMutacao(supabaseClient, mutacao) {
  const tableRef = supabaseClient.from(mutacao.tabela);

  if (mutacao.operacao === 'insert') {
    const payload =
      mutacao.tabela === 'transacoes'
        ? sanitizeTransacaoPayload(mutacao.payload)
        : mutacao.payload;
    const { error } = await tableRef.insert([payload]);
    if (error) throw error;
    return;
  }

  if (mutacao.operacao === 'update') {
    const payload =
      mutacao.tabela === 'transacoes'
        ? sanitizeTransacaoPayload(mutacao.payload)
        : mutacao.payload;
    let query = tableRef.update(payload);
    for (const [col, val] of Object.entries(mutacao.filtro || {})) {
      query = query.eq(col, val);
    }
    const { error } = await query;
    if (error) throw error;
    return;
  }

  if (mutacao.operacao === 'delete') {
    let query = tableRef.delete();
    for (const [col, val] of Object.entries(mutacao.filtro || {})) {
      query = query.eq(col, val);
    }
    const { error } = await query;
    if (error) throw error;
    return;
  }

  throw new Error(`Operação de sincronização desconhecida: ${mutacao.operacao}`);
}

/**
 * Sincroniza mutações feitas offline em ordem FIFO, persistindo progresso parcial em caso de falha.
 */
export async function syncPendingQueue(supabase) {
  const rawQueue = getPendingQueue();
  if (!rawQueue.length || !supabase) return 0;

  let syncedCount = 0;
  const remaining = [];

  for (const rawItem of rawQueue) {
    const mutacao = normalizarItemFila(rawItem);
    try {
      await executarMutacao(supabase, mutacao);
      syncedCount += 1;
    } catch (e) {
      console.warn('Falha temporária ao sincronizar item da fila pendente:', e);
      remaining.push(mutacao);
    }
  }

  savePendingQueue(remaining);
  return syncedCount;
}
