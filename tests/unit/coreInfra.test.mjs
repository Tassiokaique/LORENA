import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { STORAGE_KEYS, STORAGE_BUCKET_PRONTUARIOS } from '../../src/lib/constants.js';
import { criptografar, descriptografar, secureStorage } from '../../src/lib/secureStorage.js';
import {
  isSupabaseConfigured,
  getAdminToken,
  getPacienteAuthHeaders,
  getDynamicAuthHeaders,
  createSupabaseFetch,
} from '../../src/lib/supabase.js';
import {
  hashSenhaSha256,
  validarSenhaAdmin,
  salvarCredencialAdminLocal,
  limparCredenciaisAdminLocal,
  alterarSenhaAdmin,
} from '../../src/lib/authCrypto.js';
import {
  normalizarIdentificadorRateLimit,
  verificarBloqueio,
  registrarFalha,
  limparTentativas,
} from '../../src/lib/rateLimiter.js';
import {
  withExponentialBackoff,
  getLocalCache,
  setLocalCache,
  getPendingQueue,
  enqueuePendingTransaction,
  enqueuePendingMutation,
  enqueuePendingUpdate,
  enqueuePendingDelete,
  clearPendingQueue,
  syncPendingQueue,
  sanitizeTransacaoPayload,
} from '../../src/lib/resilience.js';
import {
  extrairCaminhoStorage,
  extrairExpiracaoTokenJwt,
  obterUrlSegura,
  resolverMidiasSeguras,
  limparCacheUrlsAssinadas,
} from '../../src/lib/storageService.js';
import {
  PERGUNTAS_PADRAO,
  ALERTA_CLINICO_MAP,
  getPerguntasAnamnese,
  salvarPerguntasAnamnese,
  gerarResumoAlertaClinico,
  getAnamnesePaciente,
  salvarAnamnesePaciente,
  montarDadosAnamnese,
} from '../../src/lib/anamneseService.js';
import {
  isRunningInTauri,
  getPlatformInfo,
  isDesktopMode,
} from '../../src/lib/tauriBridge.ts';

function createMockLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(String(k)),
    clear: () => store.clear(),
    _store: store,
  };
}

function makeFakeJwt(expSeconds) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds, url: 'prontuarios/x' })).toString('base64url');
  return `${header}.${payload}.assinatura`;
}

let originalLocalStorageDescriptor;
let originalWindowDescriptor;
let originalNavigatorDescriptor;

beforeEach(() => {
  originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  Object.defineProperty(globalThis, 'localStorage', {
    value: createMockLocalStorage(),
    configurable: true,
    writable: true,
  });
  limparCacheUrlsAssinadas();
});

afterEach(() => {
  if (originalLocalStorageDescriptor) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDescriptor);
  } else {
    delete globalThis.localStorage;
  }

  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  } else {
    delete globalThis.window;
  }

  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor);
  } else {
    delete globalThis.navigator;
  }
});

describe('secureStorage.js', () => {
  it('preserva tipos em round-trip inclusive strings numéricas ("123456"), booleans, zeros e acentos', () => {
    const casos = [
      '123456',
      '05493992590',
      'true',
      'false',
      '',
      0,
      false,
      'Dra. Lorena Dourado — Avaliação & Cirurgia',
      { id: 'pac-1', codigo_acesso: '004219', ativo: true },
      ['a', 1, null],
    ];

    for (const valor of casos) {
      const cifrado = criptografar(valor);
      assert.ok(cifrado.startsWith('enc:v1:'));
      const decifrado = descriptografar(cifrado);
      assert.deepEqual(decifrado, valor);
      assert.equal(typeof decifrado, typeof valor);
    }

    assert.ok(globalThis.localStorage.getItem(STORAGE_KEYS.DEVICE_ENTROPY));
  });

  it('detecta adulteração de integridade e hex inválido retornando padrão', () => {
    const cifrado = criptografar({ segredo: 'clinico' });
    const partes = cifrado.split(':');
    const ultimoChar = partes[4].slice(-1) === '0' ? '1' : '0';
    const adulterado = `${partes[0]}:${partes[1]}:${partes[2]}:${partes[3]}:${partes[4].slice(0, -1)}${ultimoChar}`;

    assert.equal(descriptografar(adulterado, 'FALLBACK'), 'FALLBACK');
    assert.equal(descriptografar('enc:v1:ivcurto:0000:abcd', null), null);
    assert.equal(descriptografar('enc:v1:00112233445566778899aabbccddeeff:0000:zzzz', 'PADRAO'), 'PADRAO');
  });

  it('suporta migração legada e funciona sem localStorage global (fallback em memória)', () => {
    assert.deepEqual(descriptografar('{"legado":true}'), { legado: true });
    assert.equal(descriptografar('texto-legado'), 'texto-legado');

    secureStorage.setItem('chave_teste', '123456');
    assert.equal(secureStorage.getItem('chave_teste'), '123456');
    assert.equal(typeof secureStorage.getItem('chave_teste'), 'string');

    secureStorage.setItem('chave_teste', null);
    assert.equal(secureStorage.getItem('chave_teste', 'vazio'), 'vazio');

    delete globalThis.localStorage;
    secureStorage.setItem('mem_key', { ok: 1 });
    assert.deepEqual(secureStorage.getItem('mem_key'), { ok: 1 });
    secureStorage.removeItem('mem_key');
    assert.equal(secureStorage.getItem('mem_key', null), null);
    secureStorage.clear();
  });
});

describe('supabase.js', () => {
  it('importa em Node ESM sem variáveis Vite e isola cabeçalhos dinâmicos por papel', () => {
    assert.equal(typeof isSupabaseConfigured, 'boolean');

    // 1. Anônimo
    assert.equal(getAdminToken(), null);
    assert.deepEqual(getPacienteAuthHeaders(), {});
    assert.deepEqual(getDynamicAuthHeaders(), {});

    // 2. Sessão admin
    secureStorage.setItem(STORAGE_KEYS.SESSAO, { tipo: 'admin' });
    secureStorage.setItem(STORAGE_KEYS.ADMIN_PWD, '123456');
    assert.equal(getAdminToken(), '123456');
    assert.deepEqual(getDynamicAuthHeaders(), { 'x-admin-key': '123456' });
    assert.deepEqual(getPacienteAuthHeaders(), {});

    // 3. Sessão paciente
    secureStorage.setItem(STORAGE_KEYS.SESSAO, {
      tipo: 'paciente',
      paciente: { id: 'uuid-pac-1', codigo_acesso: '654321' },
    });
    assert.equal(getAdminToken(), null);
    assert.deepEqual(getPacienteAuthHeaders(), {
      'x-paciente-id': 'uuid-pac-1',
      'x-paciente-codigo': '654321',
    });
    assert.deepEqual(getDynamicAuthHeaders(), {
      'x-paciente-id': 'uuid-pac-1',
      'x-paciente-codigo': '654321',
    });
  });

  it('createSupabaseFetch injeta cabeçalhos dinâmicos sem sobrescrever cabeçalhos explícitos', async () => {
    const chamadas = [];
    const customFetch = createSupabaseFetch(async (url, opts) => {
      chamadas.push({ url, headers: Object.fromEntries(opts.headers.entries()) });
      return { ok: true };
    });

    secureStorage.setItem(STORAGE_KEYS.SESSAO, {
      tipo: 'paciente',
      paciente: { id: 'pac-99', codigo_acesso: '112233' },
    });

    await customFetch('https://api.example/rest/v1/pacientes', {
      headers: { 'x-paciente-codigo': 'EXPLICITO' },
    });

    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0].headers['x-paciente-id'], 'pac-99');
    assert.equal(chamadas[0].headers['x-paciente-codigo'], 'EXPLICITO');
    assert.equal(chamadas[0].headers['x-admin-key'], undefined);
  });
});

describe('authCrypto.js', () => {
  it('gera hash SHA-256 exato em Node e trata entradas inválidas', async () => {
    const hash = await hashSenhaSha256('  123456  ');
    assert.equal(hash, '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92');
    assert.equal(await hashSenhaSha256(''), '');
    assert.equal(await hashSenhaSha256('   '), '');
    assert.equal(await hashSenhaSha256(null), '');
    assert.equal(await hashSenhaSha256(123456), '');
  });

  it('respeita bloqueio P0001 do servidor sem recorrer ao hash offline', async () => {
    await salvarCredencialAdminLocal('segredo123');
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD), 'segredo123');

    const mockSupabaseLockout = {
      rpc: async () => ({
        data: null,
        error: {
          code: 'P0001',
          message: 'Muitas tentativas incorretas. Acesso administrativo bloqueado temporariamente.',
        },
      }),
    };

    const permitido = await validarSenhaAdmin(mockSupabaseLockout, 'segredo123');
    assert.equal(permitido, false);
  });

  it('valida online, valida offline via hash e altera/limpa credenciais', async () => {
    const mockOnlineOk = {
      rpc: async (fn, params) => {
        if (fn === 'verificar_senha_admin') return { data: params.p_senha === 'novaSenha99', error: null };
        if (fn === 'alterar_senha_admin') return { data: params.p_nova_senha === 'novaSenha99', error: null };
        return { data: null, error: null };
      },
    };

    assert.equal(await validarSenhaAdmin(mockOnlineOk, 'novaSenha99'), true);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD), 'novaSenha99');

    // Offline fallback com hash salvo
    assert.equal(await validarSenhaAdmin(null, 'novaSenha99'), true);
    assert.equal(await validarSenhaAdmin(null, 'errada'), false);

    // Alteração e limpeza
    const curto = await alterarSenhaAdmin(mockOnlineOk, 'novaSenha99', '123');
    assert.equal(curto.ok, false);
    const alterado = await alterarSenhaAdmin(mockOnlineOk, 'novaSenha99', 'novaSenha99');
    assert.equal(alterado.ok, true);

    limparCredenciaisAdminLocal();
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_HASH), null);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD), null);
  });
});

describe('rateLimiter.js', () => {
  it('separa identificadores não-numéricos de numéricos e evita colisão de buckets', async () => {
    assert.equal(normalizarIdentificadorRateLimit('admin:auth'), 'admin:auth');
    assert.equal(normalizarIdentificadorRateLimit('admin_login'), 'admin_login');
    assert.equal(normalizarIdentificadorRateLimit('other_admin'), 'other_admin');
    assert.equal(normalizarIdentificadorRateLimit('admin_1'), 'admin_1');
    assert.equal(normalizarIdentificadorRateLimit('1'), '1');
    assert.equal(normalizarIdentificadorRateLimit('(74) 98108-4027'), '74981084027');

    for (let i = 0; i < 4; i++) {
      const res = await registrarFalha('admin_login', { skipDelay: true });
      assert.equal(res.bloqueado, false);
    }
    const quinto = await registrarFalha('admin_login', { skipDelay: true });
    assert.equal(quinto.bloqueado, true);
    assert.equal(quinto.minutosRestantes, 15);
    assert.equal(quinto.segundosRestantes, 900);

    assert.equal(verificarBloqueio('admin_login').bloqueado, true);
    assert.equal(verificarBloqueio('other_admin').bloqueado, false);
    assert.equal(verificarBloqueio('admin:auth').bloqueado, false);
  });

  it('agrupa formatos equivalentes de telefone, expira bloqueio após 15 min e limpa tentativas', async () => {
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) {
      await registrarFalha('(74) 98108-4027', { skipDelay: true, now: t0 });
    }

    const bloqueio = verificarBloqueio('74981084027', t0 + 1000);
    assert.equal(bloqueio.bloqueado, true);
    assert.equal(bloqueio.segundosRestantes, 899);

    const expirado = verificarBloqueio('74981084027', t0 + 15 * 60 * 1000 + 1);
    assert.equal(expirado.bloqueado, false);

    await registrarFalha('74981084027', { skipDelay: true, now: t0 });
    limparTentativas('(74) 98108-4027');
    assert.equal(verificarBloqueio('74981084027', t0).bloqueado, false);
  });
});

describe('resilience.js', () => {
  it('withExponentialBackoff faz retentativas sem jitter quando baseDelayMs <= 0', async () => {
    let tentativas = 0;
    const resultado = await withExponentialBackoff(
      async () => {
        tentativas += 1;
        if (tentativas < 3) throw new Error('falha transitória');
        return 'ok';
      },
      2,
      0
    );
    assert.equal(resultado, 'ok');
    assert.equal(tentativas, 3);

    await assert.rejects(
      () =>
        withExponentialBackoff(
          async () => {
            throw new Error('sempre falha');
          },
          1,
          0
        ),
      /sempre falha/
    );
  });

  it('sanitiza payloads de transacoes, cancela inserts offline deletados e preserva progresso parcial FIFO', async () => {
    setLocalCache([{ id: '1', valor: 100 }]);
    assert.deepEqual(getLocalCache(), [{ id: '1', valor: 100 }]);

    const limpo = sanitizeTransacaoPayload({
      id: 'offline-1',
      isOffline: true,
      pacientes: { nome: 'Maria' },
      descricao: 'Limpeza',
      valor: 250,
    });
    assert.deepEqual(limpo, { descricao: 'Limpeza', valor: 250 });

    // Enfileira transação offline e outra que será deletada antes do sync
    enqueuePendingTransaction({
      id: 'offline-10',
      isOffline: true,
      pacientes: { nome: 'Ana' },
      descricao: 'Consulta',
      valor: 150,
      tipo: 'entrada',
    });
    enqueuePendingTransaction({
      id: 'offline-20',
      isOffline: true,
      pacientes: { nome: 'Pedro' },
      descricao: 'Cancelada',
      valor: 80,
      tipo: 'entrada',
    });
    enqueuePendingUpdate('offline-10', { valor: 180 });
    enqueuePendingDelete('offline-20');
    enqueuePendingMutation({
      tabela: 'transacoes',
      operacao: 'delete',
      filtro: { id: 'remoto-99' },
    });

    assert.equal(getPendingQueue().length, 2);

    const operacoesExecutadas = [];
    let chamadas = 0;
    const mockSupabase = {
      from: (tabela) => ({
        insert: async (rows) => {
          chamadas += 1;
          operacoesExecutadas.push({ op: 'insert', tabela, rows });
          return { error: null };
        },
        delete: () => ({
          eq: async (col, val) => {
            chamadas += 1;
            operacoesExecutadas.push({ op: 'delete', tabela, col, val });
            return { error: new Error('falha temporária no delete') };
          },
        }),
      }),
    };

    const sincronizados = await syncPendingQueue(mockSupabase);
    assert.equal(chamadas, 2);
    assert.equal(sincronizados, 1);
    assert.deepEqual(operacoesExecutadas[0].rows[0], {
      descricao: 'Consulta',
      valor: 180,
      tipo: 'entrada',
    });
    // Apenas o delete remoto que falhou permanece na fila
    const restante = getPendingQueue();
    assert.equal(restante.length, 1);
    assert.equal(restante[0].operacao, 'delete');

    clearPendingQueue();
    assert.deepEqual(getPendingQueue(), []);
  });
});

describe('storageService.js', () => {
  it('extrairCaminhoStorage normaliza caminhos e ignora data:, blob:, assets locais e URLs externas', () => {
    assert.equal(extrairCaminhoStorage('123/foto.jpg'), '123/foto.jpg');
    assert.equal(extrairCaminhoStorage(`${STORAGE_BUCKET_PRONTUARIOS}/123/foto.jpg?v=1`), '123/foto.jpg');
    assert.equal(
      extrairCaminhoStorage('https://proj.supabase.co/storage/v1/object/public/prontuarios/pac%201/foto.jpg?t=1#h'),
      'pac 1/foto.jpg'
    );
    assert.equal(
      extrairCaminhoStorage('https://proj.supabase.co/storage/v1/object/sign/prontuarios/pac1/exame.png?token=abc'),
      'pac1/exame.png'
    );
    assert.equal(extrairCaminhoStorage('123/arquivo%ZZinvalido.jpg'), '123/arquivo%ZZinvalido.jpg');
    assert.equal(extrairCaminhoStorage('data:image/png;base64,AAA'), null);
    assert.equal(extrairCaminhoStorage('blob:http://localhost/123'), null);
    assert.equal(extrairCaminhoStorage('/dra-lorena.jpg'), null);
    assert.equal(extrairCaminhoStorage('https://cdn.example.com/imagem.jpg'), null);
  });

  it('reassina URLs /object/sign/ expiradas/inválidas e respeita cache com TTL curto', async () => {
    const agoraSeg = Math.floor(Date.now() / 1000);
    const urlExpirada = `https://proj.supabase.co/storage/v1/object/sign/prontuarios/pac1/foto.jpg?token=${makeFakeJwt(agoraSeg - 60)}`;
    const urlTokenFalso = 'https://proj.supabase.co/storage/v1/object/sign/prontuarios/pac1/foto2.jpg?token=old';
    const urlAtiva = `https://proj.supabase.co/storage/v1/object/sign/prontuarios/pac1/ativa.jpg?token=${makeFakeJwt(agoraSeg + 7200)}`;

    assert.ok(extrairExpiracaoTokenJwt(urlAtiva) > Date.now());
    assert.equal(extrairExpiracaoTokenJwt(urlTokenFalso), null);

    let assinaturas = 0;
    const mockSupabase = {
      storage: {
        from: () => ({
          createSignedUrl: async (caminho, ttl) => {
            assinaturas += 1;
            return {
              data: { signedUrl: `https://signed.local/${caminho}?ttl=${ttl}&n=${assinaturas}` },
              error: null,
            };
          },
        }),
      },
    };

    const resExpirada = await obterUrlSegura(urlExpirada, 3600, mockSupabase);
    assert.match(resExpirada, /^https:\/\/signed\.local\/pac1\/foto\.jpg/);
    assert.equal(assinaturas, 1);

    const resTokenFalso = await obterUrlSegura(urlTokenFalso, 3600, mockSupabase);
    assert.match(resTokenFalso, /^https:\/\/signed\.local\/pac1\/foto2\.jpg/);
    assert.equal(assinaturas, 2);

    // URL ativa não chama createSignedUrl
    const resAtiva = await obterUrlSegura(urlAtiva, 3600, mockSupabase);
    assert.equal(resAtiva, urlAtiva);
    assert.equal(assinaturas, 2);

    // Cache com TTL curto (60s < 300s) usa cache dentro da janela e re-assina após expirar
    const realDateNow = Date.now;
    let fakeNow = 2_000_000_000_000;
    Date.now = () => fakeNow;
    try {
      const s1 = await obterUrlSegura('pac1/curta.jpg', 60, mockSupabase);
      const s2 = await obterUrlSegura('pac1/curta.jpg', 60, mockSupabase);
      assert.equal(s1, s2);
      assert.equal(assinaturas, 3);

      fakeNow += 55_000;
      const s3 = await obterUrlSegura('pac1/curta.jpg', 60, mockSupabase);
      assert.notEqual(s3, s1);
      assert.equal(assinaturas, 4);
    } finally {
      Date.now = realDateNow;
    }

    const resolvidas = await resolverMidiasSeguras(
      [null, { id: 'm1', url: '/dra-lorena.jpg' }, { id: 'm2', url: 'pac1/curta.jpg' }],
      60,
      mockSupabase
    );
    assert.equal(resolvidas[0], null);
    assert.equal(resolvidas[1].url, '/dra-lorena.jpg');
    assert.match(resolvidas[2].url, /^https:\/\/signed\.local\/pac1\/curta\.jpg/);
  });
});

describe('anamneseService.js', () => {
  it('gerarResumoAlertaClinico usa ALERTA_CLINICO_MAP, faz trim e ignora anamnese-12', () => {
    assert.equal(Object.keys(ALERTA_CLINICO_MAP).length, 7);
    assert.equal(gerarResumoAlertaClinico(null), '');

    const resumo = gerarResumoAlertaClinico({
      'anamnese-1': { resposta: 'sim', observacao: '   Dipirona   ' },
      'anamnese-3': { resposta: 'sim', observacao: '   ' },
      'anamnese-8': { resposta: 'sim', observacao: '  Bruxismo noturno ' },
      'anamnese-12': { resposta: 'sim', observacao: 'Clareamento' },
    });

    assert.equal(
      resumo,
      '⚠️ [ALERTA CLÍNICO] ALERGIA: Dipirona • CARDIOVASCULAR • Bruxismo noturno'
    );
  });

  it('carrega/salva perguntas usando secureStorage e propaga erros do Supabase', async () => {
    const padrao = await getPerguntasAnamnese(null);
    assert.equal(padrao.length, PERGUNTAS_PADRAO.length);

    const mockErroSave = {
      from: () => ({
        select: () => ({
          eq: () => ({
            limit: async () => ({ data: [], error: null }),
          }),
        }),
        insert: async () => ({ error: new Error('Permissão negada no Supabase') }),
      }),
    };

    await assert.rejects(
      () => salvarPerguntasAnamnese([{ id: 'p1', texto: 'Teste' }], mockErroSave),
      /Permissão negada/
    );

    // Cache seguro local foi salvo antes da tentativa remota
    assert.deepEqual(
      secureStorage.getItem(STORAGE_KEYS.ANAMNESE_PERGUNTAS),
      [{ id: 'p1', texto: 'Teste' }]
    );
  });

  it('salvarAnamnesePaciente bloqueia fallback quando RPC retorna ok:false e envia p_codigo', async () => {
    let directUpdateChamado = false;
    let codigoRecebido = null;

    secureStorage.setItem(STORAGE_KEYS.SESSAO, {
      tipo: 'paciente',
      paciente: { id: 'pac-1', codigo_acesso: '778899' },
    });

    const mockRpcNegado = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
            eq: () => ({
              order: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        }),
        update: () => {
          directUpdateChamado = true;
          return { eq: async () => ({ error: null }) };
        },
      }),
      rpc: async (_fn, params) => {
        codigoRecebido = params.p_codigo;
        return {
          data: {
            ok: false,
            bloqueado: true,
            segundos_restantes: 420,
            erro: 'Acesso não autorizado para alterar a anamnese.',
          },
          error: null,
        };
      },
    };

    await assert.rejects(
      () =>
        salvarAnamnesePaciente(
          'pac-1',
          'Maria Silva',
          { 'anamnese-1': { resposta: 'sim', observacao: 'Látex' } },
          'Obs',
          mockRpcNegado
        ),
      (err) => err.bloqueado === true && err.segundosRestantes === 420
    );

    assert.equal(codigoRecebido, '778899');
    assert.equal(directUpdateChamado, false);

    const montado = montarDadosAnamnese({
      pacienteId: 'pac-1',
      pacienteNome: 'Maria',
      respostas: {},
      agora: '2026-12-06T12:00:00.000Z',
    });
    assert.equal(montado.dataCriacao, '2026-12-06T12:00:00.000Z');
  });

  it('getAnamnesePaciente prioriza pacientes.anamnese e recorre a conteudos/cache', async () => {
    const anamneseSalva = { pacienteId: 'pac-2', alertaClinico: 'OK' };
    const mockClient = {
      from: (tabela) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () =>
              tabela === 'pacientes'
                ? { data: { anamnese: anamneseSalva }, error: null }
                : { data: null, error: null },
          }),
        }),
      }),
    };

    const res = await getAnamnesePaciente('pac-2', mockClient);
    assert.deepEqual(res, anamneseSalva);
    assert.deepEqual(secureStorage.getItem(STORAGE_KEYS.ANAMNESE_PREFIX + 'pac-2'), anamneseSalva);
  });
});

describe('tauriBridge.ts & src/types/index.ts', () => {
  it('detecta ambiente web/PWA vs Tauri Desktop com segurança em Node', async () => {
    assert.equal(isRunningInTauri(), false);
    assert.equal(isDesktopMode(), false);
    assert.deepEqual(await getPlatformInfo(), {
      isNativeDesktop: false,
      platform: 'web-pwa',
    });

    globalThis.window = { __TAURI_INTERNALS__: {} };
    assert.equal(isRunningInTauri(), true);
    assert.equal(isDesktopMode(), true);
    assert.deepEqual(await getPlatformInfo(), {
      isNativeDesktop: true,
      platform: 'windows-tauri-rust',
    });

    globalThis.window = { location: { search: '?software=true' } };
    assert.equal(isRunningInTauri(), false);
    assert.equal(isDesktopMode(), true);
  });

  it('mantém interfaces TypeScript alinhadas ao schema.sql', async () => {
    const typesContent = await fs.readFile(path.resolve('src/types/index.ts'), 'utf8');
    for (const expected of [
      'export interface Paciente',
      'anamnese?:',
      'export interface Consulta',
      'nome_paciente_avulso?:',
      'export type Transacao = TransacaoFinanceira',
      'observacao?:',
      'corpo: string',
      'isMaster?: boolean',
      'export interface AnamnesePaciente',
      'export interface PlatformInfo',
      'export interface MutacaoOffline',
    ]) {
      assert.ok(typesContent.includes(expected), `Esperado encontrar "${expected}" em src/types/index.ts`);
    }
  });
});
