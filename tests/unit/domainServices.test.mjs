import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import {
  CLINIC_WHATSAPP_DEFAULT,
  MASTER_ADMIN_CPF,
  STORAGE_BUCKET_PRONTUARIOS,
  STORAGE_KEYS,
} from '../../src/lib/constants.js';
import { getLocalDateISO } from '../../src/lib/formatters.js';
import { secureStorage } from '../../src/lib/secureStorage.js';
import { getAdminToken, getPacienteAuthHeaders } from '../../src/lib/supabase.js';
import { salvarCredencialAdminLocal } from '../../src/lib/authCrypto.js';
import {
  getLocalCache,
  setLocalCache,
  getPendingQueue,
  clearPendingQueue,
} from '../../src/lib/resilience.js';
import { limparCacheUrlsAssinadas } from '../../src/lib/storageService.js';

import { useHistoryNavigation } from '../../src/hooks/useHistoryNavigation.js';
import {
  normalizarTelefoneBR,
  buscarPacienteNoCache,
  obterSessaoSalva,
  salvarSessao,
  encerrarSessao,
  autenticarAdmin,
  autenticarUsuario,
  solicitarReenvioPin,
  cadastrarPaciente,
} from '../../src/lib/authService.js';
import {
  MEDIA_LIMITS,
  detectarTipoMidia,
  sanitizarPastaStorage,
  extrairExtensaoSegura,
  gerarNomeArquivoSeguro,
  validarArquivoMidia,
  lerArquivoComoDataUrl,
  uploadArquivoSeguro,
  removerArquivoSeguro,
} from '../../src/lib/mediaUploadService.js';
import {
  roundCents,
  normalizarValorFinanceiro,
  calcularResumoFinanceiro,
  resolverNomePacienteTransacao,
  filtrarTransacoes,
  agruparTransacoesPorCategoria,
  carregarTransacoesComCache,
  registrarTransacaoComFallback,
  excluirTransacaoComFallback,
} from '../../src/lib/financeiroService.js';
import {
  gerarCodigoAcessoPaciente,
  filtrarPacientes,
  formatarResumoAnamnese,
  buildLinkAcessoPortalWhatsApp,
  carregarPacientesComCache,
  criarPacienteComFallback,
  excluirPacienteComFallback,
} from '../../src/lib/pacientesService.js';

function createMockLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(String(k)),
    clear: () => store.clear(),
  };
}

function createMockDomEnvironment() {
  const windowListeners = new Map();
  const pushCalls = [];
  const replaceCalls = [];
  const addCalls = [];
  const removeCalls = [];

  const createNoopElement = (tagName = 'DIV', ownerDoc = null) => {
    const el = {
      nodeType: 1,
      tagName: String(tagName).toUpperCase(),
      nodeName: String(tagName).toUpperCase(),
      style: {},
      children: [],
      childNodes: [],
      ownerDocument: ownerDoc,
      parentNode: null,
      appendChild(child) {
        child.parentNode = el;
        el.children.push(child);
        el.childNodes.push(child);
        return child;
      },
      removeChild(child) {
        el.children = el.children.filter((c) => c !== child);
        el.childNodes = el.childNodes.filter((c) => c !== child);
        child.parentNode = null;
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = el;
        const idx = el.childNodes.indexOf(ref);
        if (idx === -1) {
          el.childNodes.push(child);
        } else {
          el.childNodes.splice(idx, 0, child);
        }
        return child;
      },
      addEventListener() {},
      removeEventListener() {},
      setAttribute() {},
      removeAttribute() {},
      contains() {
        return false;
      },
    };
    return el;
  };

  function MockHTMLIFrameElement() {}

  const mockWindow = {
    HTMLIFrameElement: MockHTMLIFrameElement,
    location: { origin: 'https://portal.lorena.local', search: '' },
    history: {
      state: null,
      pushState(state, title, url) {
        pushCalls.push({ state, title, url });
        mockWindow.history.state = state;
      },
      replaceState(state, title, url) {
        replaceCalls.push({ state, title, url });
        mockWindow.history.state = state;
      },
    },
    addEventListener(type, fn) {
      addCalls.push({ type, fn });
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      removeCalls.push({ type, fn });
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const listeners = Array.from(windowListeners.get(event.type) || []);
      for (const fn of listeners) {
        fn(event);
      }
      return true;
    },
  };

  const mockDocument = {
    nodeType: 9,
    defaultView: mockWindow,
    activeElement: null,
    documentElement: null,
    createElement(tag) {
      return createNoopElement(tag, mockDocument);
    },
    createTextNode(text) {
      return { nodeType: 3, nodeValue: String(text), ownerDocument: mockDocument };
    },
    createComment(text) {
      return { nodeType: 8, nodeValue: String(text), ownerDocument: mockDocument };
    },
    addEventListener() {},
    removeEventListener() {},
  };

  mockDocument.documentElement = createNoopElement('HTML', mockDocument);
  const container = createNoopElement('DIV', mockDocument);
  mockWindow.document = mockDocument;

  return {
    mockWindow,
    mockDocument,
    container,
    pushCalls,
    replaceCalls,
    addCalls,
    removeCalls,
    getListenerCount: (type) => windowListeners.get(type)?.size || 0,
  };
}

let savedDescriptors = {};
const MANAGED_GLOBALS = [
  'localStorage',
  'window',
  'document',
  'navigator',
  'FileReader',
  'crypto',
  'IS_REACT_ACT_ENVIRONMENT',
];

function setGlobalValue(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  savedDescriptors = {};
  for (const key of MANAGED_GLOBALS) {
    savedDescriptors[key] = Object.getOwnPropertyDescriptor(globalThis, key);
  }
  setGlobalValue('localStorage', createMockLocalStorage());
  limparCacheUrlsAssinadas();
  clearPendingQueue();
});

afterEach(() => {
  for (const key of MANAGED_GLOBALS) {
    const desc = savedDescriptors[key];
    if (desc) {
      Object.defineProperty(globalThis, key, desc);
    } else {
      delete globalThis[key];
    }
  }
});

describe('useHistoryNavigation.js', () => {
  it('funciona com segurança em SSR/Node sem window e trata push/replace como no-op', () => {
    delete globalThis.window;

    let api = null;
    function SsrProbe() {
      api = useHistoryNavigation({ onBackPopstate: () => {} });
      return React.createElement('div', null, 'ssr-ok');
    }

    const html = renderToString(React.createElement(SsrProbe));
    assert.match(html, /ssr-ok/);
    assert.equal(typeof api.pushHistoryLayer, 'function');
    assert.equal(typeof api.replaceHistoryLayer, 'function');

    assert.doesNotThrow(() => {
      api.pushHistoryLayer('sobre');
      api.replaceHistoryLayer({ portal: true }, '#menu');
    });
  });

  it('formata hashes/objetos em pushHistoryLayer e replaceHistoryLayer com DOM montado', async () => {
    const env = createMockDomEnvironment();
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    let hookApi = null;
    function Probe({ onBack, enabled }) {
      hookApi = useHistoryNavigation({ onBackPopstate: onBack, enabled });
      return null;
    }

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(Probe, { onBack: () => {}, enabled: true }));
    });

    hookApi.pushHistoryLayer('sobre');
    hookApi.pushHistoryLayer('#artigo');
    hookApi.pushHistoryLayer({ portal: true, aba: 'agenda' }, '#agenda');
    hookApi.replaceHistoryLayer('inicio');
    hookApi.replaceHistoryLayer({ portal: true, aba: 'menu' }, '#menu');

    assert.deepEqual(env.pushCalls, [
      { state: { layer: 'sobre' }, title: '', url: '#sobre' },
      { state: { layer: '#artigo' }, title: '', url: '#artigo' },
      { state: { portal: true, aba: 'agenda' }, title: '', url: '#agenda' },
    ]);
    assert.deepEqual(env.replaceCalls, [
      { state: { layer: 'inicio' }, title: '', url: '#inicio' },
      { state: { portal: true, aba: 'menu' }, title: '', url: '#menu' },
    ]);

    await React.act(async () => {
      root.unmount();
    });
  });

  it('evita stale closures via useRef e remove/recria listener no toggle de enabled e unmount', async () => {
    const env = createMockDomEnvironment();
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    const calls1 = [];
    const calls2 = [];
    const cb1 = (ev) => calls1.push(ev.tag);
    const cb2 = (ev) => calls2.push(ev.tag);

    let hookApi = null;
    function Probe({ onBack, enabled }) {
      hookApi = useHistoryNavigation({ onBackPopstate: onBack, enabled });
      return null;
    }

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(Probe, { onBack: cb1, enabled: true }));
    });

    const pushRefInicial = hookApi.pushHistoryLayer;
    assert.equal(env.addCalls.length, 1);
    assert.equal(env.getListenerCount('popstate'), 1);

    // Atualiza apenas onBackPopstate sem recriar listener
    await React.act(async () => {
      root.render(React.createElement(Probe, { onBack: cb2, enabled: true }));
    });
    assert.equal(env.addCalls.length, 1);
    assert.equal(hookApi.pushHistoryLayer, pushRefInicial);

    env.mockWindow.dispatchEvent({ type: 'popstate', tag: 'ev-1' });
    assert.deepEqual(calls1, []);
    assert.deepEqual(calls2, ['ev-1']);

    // Desabilita navegação por histórico
    await React.act(async () => {
      root.render(React.createElement(Probe, { onBack: cb2, enabled: false }));
    });
    assert.equal(env.removeCalls.length, 1);
    assert.equal(env.removeCalls[0].fn, env.addCalls[0].fn);
    assert.equal(env.getListenerCount('popstate'), 0);

    env.mockWindow.dispatchEvent({ type: 'popstate', tag: 'ev-ignored' });
    hookApi.pushHistoryLayer('nao-deve-entrar');
    assert.deepEqual(calls2, ['ev-1']);
    assert.equal(env.pushCalls.length, 0);

    // Reabilita e depois desmonta
    await React.act(async () => {
      root.render(React.createElement(Probe, { onBack: cb2, enabled: true }));
    });
    assert.equal(env.addCalls.length, 2);
    assert.equal(env.getListenerCount('popstate'), 1);

    env.mockWindow.dispatchEvent({ type: 'popstate', tag: 'ev-2' });
    assert.deepEqual(calls2, ['ev-1', 'ev-2']);

    await React.act(async () => {
      root.unmount();
    });
    assert.equal(env.removeCalls.length, 2);
    assert.equal(env.removeCalls[1].fn, env.addCalls[1].fn);
    assert.equal(env.getListenerCount('popstate'), 0);

    env.mockWindow.dispatchEvent({ type: 'popstate', tag: 'ev-after-unmount' });
    assert.deepEqual(calls2, ['ev-1', 'ev-2']);
  });
});

describe('authService.js', () => {
  it('normalizarTelefoneBR e buscarPacienteNoCache aplicam correspondência exata sem match por sufixo', () => {
    assert.equal(normalizarTelefoneBR('+55 (074) 98108-4027'), '74981084027');
    assert.equal(normalizarTelefoneBR('(55) 99988-7766'), '55999887766');
    assert.equal(normalizarTelefoneBR('074981084027'), '74981084027');

    const pacientes = [
      { id: 'p1', nome: 'Maria', telefone: '(74) 98108-4027', cpf: '123.456.789-01', codigo_acesso: '654321' },
    ];

    assert.equal(buscarPacienteNoCache(pacientes, '5574981084027', '654321')?.id, 'p1');
    assert.equal(buscarPacienteNoCache(pacientes, '12345678901', '654321')?.id, 'p1');
    assert.equal(buscarPacienteNoCache(pacientes, '4027', '654321'), null);
    assert.equal(buscarPacienteNoCache(pacientes, '74981084027', '000000'), null);
  });

  it('rejeita credenciais vazias sem chamar supabase.rpc ou queimar tentativas', async () => {
    let rpcCalls = 0;
    const mockSupabase = {
      rpc: async () => {
        rpcCalls += 1;
        return { data: null, error: null };
      },
    };

    const vazio = await autenticarUsuario({
      identificador: '',
      codigoAcesso: '1234',
      supabase: mockSupabase,
    });
    assert.equal(vazio.ok, false);
    assert.equal(rpcCalls, 0);

    const adminVazio = await autenticarAdmin({ senha: '   ', supabase: mockSupabase });
    assert.equal(adminVazio.ok, false);
    assert.equal(rpcCalls, 0);
  });

  it('roteia MASTER_ADMIN_CPF para admin, captura P0001 em uma única chamada RPC e respeita isMasterAllowed=false', async () => {
    let rpcCalls = 0;
    let lastRpcFn = null;
    const mockSupabaseOk = {
      rpc: async (fn, params) => {
        rpcCalls += 1;
        lastRpcFn = fn;
        if (fn === 'verificar_senha_admin') {
          return { data: params.p_senha === 'senhaForte!', error: null };
        }
        return { data: [], error: null };
      },
    };

    const masterOk = await autenticarUsuario({
      identificador: '054.939.925-90',
      codigoAcesso: 'senhaForte!',
      supabase: mockSupabaseOk,
    });

    assert.equal(masterOk.ok, true);
    assert.equal(masterOk.tipo, 'admin');
    assert.equal(masterOk.isMaster, true);
    assert.equal(masterOk.cpf, MASTER_ADMIN_CPF);
    assert.equal(lastRpcFn, 'verificar_senha_admin');
    assert.equal(rpcCalls, 1);
    assert.equal(getAdminToken(), 'senhaForte!');

    // Bloqueio P0001 no servidor na 1ª tentativa sem chamar verificar_senha_admin duas vezes
    rpcCalls = 0;
    const mockSupabaseLockout = {
      rpc: async () => {
        rpcCalls += 1;
        return {
          data: null,
          error: {
            code: 'P0001',
            message: 'Acesso administrativo bloqueado por 420 segundos.',
          },
        };
      },
    };

    const bloqueioSrv = await autenticarUsuario({
      identificador: MASTER_ADMIN_CPF,
      codigoAcesso: 'qualquer',
      supabase: mockSupabaseLockout,
    });
    assert.equal(rpcCalls, 1);
    assert.equal(bloqueioSrv.ok, false);
    assert.equal(bloqueioSrv.bloqueado, true);
    assert.equal(bloqueioSrv.segundosRestantes, 420);

    // isMasterAllowed: false trata o mesmo CPF como paciente comum
    rpcCalls = 0;
    const mockPatientLookup = {
      rpc: async (fn, params) => {
        rpcCalls += 1;
        lastRpcFn = fn;
        return {
          data: [{ id: 'pac-master-disabled', nome: 'Paciente', codigo_acesso: params.p_codigo }],
          error: null,
        };
      },
    };

    const pacLogin = await autenticarUsuario({
      identificador: MASTER_ADMIN_CPF,
      codigoAcesso: '112233',
      isMasterAllowed: false,
      supabase: mockPatientLookup,
    });
    assert.equal(rpcCalls, 1);
    assert.equal(lastRpcFn, 'identificar_paciente');
    assert.equal(pacLogin.ok, true);
    assert.equal(pacLogin.tipo, 'paciente');
  });

  it('autenticarUsuario aplica rate limit em falhas de master, paciente online (P0001 sem fallback) e offline', async () => {
    const t0 = 1_700_000_000_000;
    const mockWrongAdmin = {
      rpc: async () => ({ data: false, error: null }),
    };

    for (let i = 0; i < 4; i++) {
      const r = await autenticarUsuario({
        identificador: MASTER_ADMIN_CPF,
        codigoAcesso: 'errada',
        supabase: mockWrongAdmin,
        rateLimitOptions: { skipDelay: true, now: t0 },
      });
      assert.equal(r.ok, false);
      assert.equal(r.bloqueado, false);
    }

    const quintaMaster = await autenticarUsuario({
      identificador: MASTER_ADMIN_CPF,
      codigoAcesso: 'errada',
      supabase: mockWrongAdmin,
      rateLimitOptions: { skipDelay: true, now: t0 },
    });
    assert.equal(quintaMaster.ok, false);
    assert.equal(quintaMaster.bloqueado, true);

    // Paciente online com sucesso limpa tentativas e gera headers RLS
    const mockPacienteOnline = {
      rpc: async (fn, params) => {
        if (fn === 'identificar_paciente' && params.p_codigo === '889900') {
          return {
            data: [{ id: 'pac-77', nome: 'Ana Paula', telefone: '74981084027', codigo_acesso: '889900' }],
            error: null,
          };
        }
        return { data: [], error: null };
      },
    };

    const resPacOnline = await autenticarUsuario({
      identificador: '(74) 98108-4027',
      codigoAcesso: '889900',
      supabase: mockPacienteOnline,
    });
    assert.equal(resPacOnline.ok, true);
    assert.equal(resPacOnline.offline, false);
    assert.deepEqual(getPacienteAuthHeaders(), {
      'x-paciente-id': 'pac-77',
      'x-paciente-codigo': '889900',
    });

    // Servidor P0001 em identificar_paciente não recorre ao cache offline
    secureStorage.setItem(STORAGE_KEYS.PACIENTES_CACHE, [
      { id: 'pac-88', nome: 'Lucas', telefone: '74999990000', cpf: '11122233344', codigo_acesso: '123456' },
    ]);
    const mockPacLockout = {
      rpc: async () => ({
        data: null,
        error: { code: 'P0001', message: 'Muitas tentativas. Bloqueado por 300 segundos.' },
      }),
    };
    const pacBloqSrv = await autenticarUsuario({
      identificador: '74999990000',
      codigoAcesso: '123456',
      supabase: mockPacLockout,
    });
    assert.equal(pacBloqSrv.ok, false);
    assert.equal(pacBloqSrv.bloqueado, true);
    assert.equal(pacBloqSrv.segundosRestantes, 300);

    // Modo offline via navigator.onLine = false com correspondência canônica e rejeição de sufixo
    setGlobalValue('navigator', { onLine: false });
    const sufixoCurto = await autenticarUsuario({
      identificador: '0000',
      codigoAcesso: '123456',
      supabase: mockPacienteOnline,
      rateLimitOptions: { skipDelay: true, now: t0 },
    });
    assert.equal(sufixoCurto.ok, false);
    assert.equal(sufixoCurto.offline, true);

    const offlineOk = await autenticarUsuario({
      identificador: '+55 (074) 99999-0000',
      codigoAcesso: '123456',
      supabase: mockPacienteOnline,
    });
    assert.equal(offlineOk.ok, true);
    assert.equal(offlineOk.offline, true);
    assert.equal(offlineOk.paciente.id, 'pac-88');

    // Rate limit offline após 5 falhas
    for (let i = 0; i < 5; i++) {
      const fail = await autenticarUsuario({
        identificador: '11122233344',
        codigoAcesso: 'errado',
        supabase: null,
        rateLimitOptions: { skipDelay: true, now: t0 },
      });
      if (i === 4) {
        assert.equal(fail.bloqueado, true);
      }
    }
  });

  it('autenticarAdmin valida offline via hash, controla persistirSessao e encerrarSessao limpa todas credenciais', async () => {
    await salvarCredencialAdminLocal('lorena2026');

    const semPersistir = await autenticarAdmin({
      senha: 'lorena2026',
      identificadorRateLimit: 'admin_login',
      supabase: null,
      persistirSessao: false,
    });
    assert.equal(semPersistir.ok, true);
    assert.equal(obterSessaoSalva(), null);

    const comPersistir = await autenticarAdmin({
      senha: 'lorena2026',
      identificadorRateLimit: 'admin_login',
      supabase: null,
      persistirSessao: true,
    });
    assert.equal(comPersistir.ok, true);
    assert.equal(obterSessaoSalva()?.tipo, 'admin');
    assert.equal(getAdminToken(), 'lorena2026');

    encerrarSessao();
    assert.equal(secureStorage.getItem(STORAGE_KEYS.SESSAO, null), null);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD, null), null);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_HASH, null), null);
    assert.equal(getAdminToken(), null);
    assert.deepEqual(getPacienteAuthHeaders(), {});

    salvarSessao({ tipo: 'paciente', paciente: { id: 'p-1', codigo_acesso: '1111' } });
    assert.deepEqual(getPacienteAuthHeaders(), { 'x-paciente-id': 'p-1', 'x-paciente-codigo': '1111' });
    encerrarSessao();
    assert.deepEqual(getPacienteAuthHeaders(), {});
  });

  it('solicitarReenvioPin e cadastrarPaciente cobrem fluxos online, conflito, bloqueio e offline', async () => {
    const pinInvalido = await solicitarReenvioPin({ identificador: '123' });
    assert.equal(pinInvalido.ok, false);

    const mockReenvioBloq = {
      rpc: async () => ({
        data: { ok: false, bloqueado: true, segundos_restantes: 180, erro: 'Aguarde 3 minutos.' },
        error: null,
      }),
    };
    const pinBloq = await solicitarReenvioPin({ identificador: '74981084027', supabase: mockReenvioBloq });
    assert.equal(pinBloq.ok, false);
    assert.equal(pinBloq.bloqueado, true);
    assert.equal(pinBloq.segundosRestantes, 180);

    const mockReenvioOk = {
      rpc: async () => ({
        data: { ok: true, whatsapp_clinica: '74991112222', mensagem: 'Solicitação registrada.' },
        error: null,
      }),
    };
    const pinOk = await solicitarReenvioPin({ identificador: '74981084027', supabase: mockReenvioOk });
    assert.equal(pinOk.ok, true);
    assert.equal(pinOk.whatsappClinica, '74991112222');
    assert.match(pinOk.whatsappUrl, /^https:\/\/wa\.me\/5574991112222\?text=/);

    const pinOffline = await solicitarReenvioPin({ identificador: '74981084027', supabase: null });
    assert.equal(pinOffline.ok, true);
    assert.equal(pinOffline.offline, true);
    assert.equal(pinOffline.whatsappClinica, CLINIC_WHATSAPP_DEFAULT);

    // cadastrarPaciente
    const cadInvalido = await cadastrarPaciente({ nome: 'A', telefone: '74981084027', codigoAcesso: '1234' });
    assert.equal(cadInvalido.ok, false);

    const mockCadOk = {
      rpc: async (_fn, params) => ({
        data: {
          ok: true,
          paciente: {
            id: 'pac-novo',
            nome: params.p_nome,
            telefone: params.p_telefone,
            codigo_acesso: params.p_codigo_acesso,
            cpf: params.p_cpf,
          },
        },
        error: null,
      }),
    };
    const cadOk = await cadastrarPaciente({
      nome: 'Carla Dias',
      telefone: '(74) 98888-7777',
      codigoAcesso: '445566',
      cpf: '123.456.789-09',
      supabase: mockCadOk,
    });
    assert.equal(cadOk.ok, true);
    assert.equal(cadOk.offline, false);
    assert.equal(obterSessaoSalva()?.paciente?.id, 'pac-novo');

    // Conflito offline com paciente já cacheado
    const cadConflito = await cadastrarPaciente({
      nome: 'Outra Carla',
      telefone: '5574988887777',
      codigoAcesso: '998877',
      supabase: null,
    });
    assert.equal(cadConflito.ok, false);
    assert.equal(cadConflito.conflito, true);

    const cadOfflineOk = await cadastrarPaciente({
      nome: 'Bruno Souza',
      telefone: '(74) 97777-6666',
      codigoAcesso: '223344',
      supabase: null,
    });
    assert.equal(cadOfflineOk.ok, true);
    assert.equal(cadOfflineOk.offline, true);
    assert.match(cadOfflineOk.paciente.id, /^offline-/);
  });
});

describe('mediaUploadService.js', () => {
  it('helpers puros detectam tipo de mídia, sanitizam pasta/extensão e validam limites', () => {
    assert.equal(detectarTipoMidia({ type: 'video/mp4', name: 'x.bin' }), 'video');
    assert.equal(detectarTipoMidia('https://cdn.local/exame.MOV?token=abc'), 'video');
    assert.equal(detectarTipoMidia('data:video/webm;base64,AAA'), 'video');
    assert.equal(detectarTipoMidia('foto.jpg', 'Vídeo Educativo'), 'video');
    assert.equal(detectarTipoMidia({ type: 'image/png', name: 'sorriso.png' }), 'foto');

    assert.equal(sanitizarPastaStorage('/../pac-1/../../segredo/'), 'pac-1/segredo');
    assert.equal(extrairExtensaoSegura({ name: 'EXAME.PNG', type: 'image/png' }), 'png');
    assert.equal(extrairExtensaoSegura({ name: 'semextensao', type: 'video/quicktime' }, 'video'), 'mov');

    const nome = gerarNomeArquivoSeguro(
      { name: 'foto.webp', type: 'image/webp' },
      { prefixo: 'midia/01!', now: 1700000000000, randomFn: () => 0.123456 }
    );
    const expectedRand = Math.floor(0.123456 * 1e8)
      .toString(36)
      .padStart(4, '0');
    assert.equal(nome, `midia01_1700000000000-${expectedRand}.webp`);

    const tipoNegado = validarArquivoMidia(
      { name: 'doc.pdf', type: 'application/pdf', size: 100 },
      { tiposPermitidos: ['image/', 'video/'] }
    );
    assert.equal(tipoNegado.ok, false);

    const grande = validarArquivoMidia(
      { name: 'grande.jpg', type: 'image/jpeg', size: MEDIA_LIMITS.IMAGE_MAX_BYTES + 1 }
    );
    assert.equal(grande.ok, false);
  });

  it('lerArquivoComoDataUrl resolve em onload e rejeita em onerror, onabort e ausência de FileReader', async () => {
    delete globalThis.FileReader;
    await assert.rejects(
      () => lerArquivoComoDataUrl({ name: 'a.jpg' }),
      /FileReader indisponível/
    );

    let mode = 'load';
    class MockFileReader {
      constructor() {
        this.result = null;
        this.error = null;
      }
      readAsDataURL() {
        queueMicrotask(() => {
          if (mode === 'load') {
            this.result = 'data:image/jpeg;base64,QUFB';
            this.onload?.();
          } else if (mode === 'error') {
            this.error = new Error('Falha de leitura simulada');
            this.onerror?.();
          } else if (mode === 'abort') {
            this.onabort?.();
          }
        });
      }
    }
    setGlobalValue('FileReader', MockFileReader);

    assert.equal(await lerArquivoComoDataUrl({ name: 'ok.jpg' }), 'data:image/jpeg;base64,QUFB');

    mode = 'error';
    await assert.rejects(() => lerArquivoComoDataUrl({ name: 'err.jpg' }), /Falha de leitura simulada/);

    mode = 'abort';
    await assert.rejects(() => lerArquivoComoDataUrl({ name: 'abort.jpg' }), /abortada/);
  });

  it('uploadArquivoSeguro valida tamanho antes de enviar, usa createSignedUrl (nunca getPublicUrl) e trata fallback offline', async () => {
    let uploadChamado = 0;
    let publicUrlChamado = 0;
    let bucketUsado = null;

    class MockFileReader {
      readAsDataURL() {
        queueMicrotask(() => {
          this.result = 'data:image/png;base64,OFFLINE';
          this.onload?.();
        });
      }
    }
    setGlobalValue('FileReader', MockFileReader);

    const mockSupabaseStorage = {
      storage: {
        from: (bucket) => {
          bucketUsado = bucket;
          return {
            upload: async (caminho) => {
              uploadChamado += 1;
              return { data: { path: caminho }, error: null };
            },
            createSignedUrl: async (caminho, ttl) => ({
              data: { signedUrl: `https://signed.local/storage/v1/object/sign/prontuarios/${caminho}?ttl=${ttl}` },
              error: null,
            }),
            getPublicUrl: () => {
              publicUrlChamado += 1;
              return { data: { publicUrl: 'https://invalido' } };
            },
            remove: async (caminhos) => ({ data: caminhos, error: null }),
          };
        },
      },
    };

    // Rejeição precoce por tamanho sem tocar storage ou FileReader
    const oversize = await uploadArquivoSeguro({
      file: { name: 'enorme.jpg', type: 'image/jpeg', size: 5000 },
      maxBytes: 1024,
      supabase: mockSupabaseStorage,
    });
    assert.equal(oversize.caminho, null);
    assert.equal(oversize.urlTemporaria, null);
    assert.ok(oversize.erro);
    assert.equal(uploadChamado, 0);

    // Upload online bem-sucedido retorna caminho canônico e urlTemporaria assinada
    const onlineRes = await uploadArquivoSeguro({
      file: { name: 'rx.png', type: 'image/png', size: 512 },
      pasta: '../pac-1/',
      prefixo: 'pront',
      supabase: mockSupabaseStorage,
    });
    assert.equal(bucketUsado, STORAGE_BUCKET_PRONTUARIOS);
    assert.equal(uploadChamado, 1);
    assert.equal(publicUrlChamado, 0);
    assert.match(onlineRes.caminho, /^pac-1\/pront_.*\.png$/);
    assert.match(onlineRes.urlTemporaria, /^https:\/\/signed\.local\/storage\/v1\/object\/sign\/prontuarios\/pac-1\//);

    // Modo offline retorna base64Fallback
    setGlobalValue('navigator', { onLine: false });
    const offlineRes = await uploadArquivoSeguro({
      file: { name: 'foto.png', type: 'image/png', size: 256 },
      supabase: mockSupabaseStorage,
    });
    assert.equal(offlineRes.caminho, null);
    assert.equal(offlineRes.urlTemporaria, 'data:image/png;base64,OFFLINE');
    assert.equal(offlineRes.base64Fallback, 'data:image/png;base64,OFFLINE');

    // Falha de upload com allowOfflineFallback=false retorna erro sem base64
    setGlobalValue('navigator', { onLine: true });
    const mockSupabaseErro = {
      storage: {
        from: () => ({
          upload: async () => ({ data: null, error: { message: 'Permissão negada no bucket' } }),
        }),
      },
    };
    const semFallback = await uploadArquivoSeguro({
      file: { name: 'foto.png', type: 'image/png', size: 256 },
      supabase: mockSupabaseErro,
      allowOfflineFallback: false,
    });
    assert.equal(semFallback.caminho, null);
    assert.equal(semFallback.urlTemporaria, null);
    assert.match(semFallback.erro, /Permissão negada/);

    const comFallback = await uploadArquivoSeguro({
      file: { name: 'foto.png', type: 'image/png', size: 256 },
      supabase: mockSupabaseErro,
      allowOfflineFallback: true,
    });
    assert.equal(comFallback.caminho, null);
    assert.equal(comFallback.base64Fallback, 'data:image/png;base64,OFFLINE');
    assert.match(comFallback.erro, /Permissão negada/);

    // Remoção de arquivo a partir de URL assinada
    const rem = await removerArquivoSeguro(
      'https://proj.supabase.co/storage/v1/object/sign/prontuarios/pac-1/rx.png?token=xyz',
      mockSupabaseStorage
    );
    assert.equal(rem.ok, true);
    assert.equal(rem.caminho, 'pac-1/rx.png');
  });
});

describe('financeiroService.js', () => {
  it('calcula resumo com precisão em centavos, agrupa e filtra transações', () => {
    assert.equal(roundCents(0.1 + 0.2), 0.3);
    assert.equal(normalizarValorFinanceiro('R$ 1.250,50'), 1250.5);

    const lista = [
      { id: '1', tipo: 'entrada', valor: 0.1, categoria: 'Consulta', descricao: 'Avaliação', pacientes: { nome: 'Maria' } },
      { id: '2', tipo: 'entrada', valor: '0,20', categoria: 'Consulta', descricao: 'Retorno', paciente_id: 'p2' },
      { id: '3', tipo: 'saida', valor: 'R$ 1.000,50', categoria: 'Materiais', descricao: 'Resina' },
      { id: '4', tipo: 'entrada', valor: 'invalido', categoria: 'Outros', descricao: 'Ignorar' },
    ];

    assert.deepEqual(calcularResumoFinanceiro([]), { entradas: 0, saidas: 0, saldo: 0 });
    assert.deepEqual(calcularResumoFinanceiro(null), { entradas: 0, saidas: 0, saldo: 0 });
    assert.deepEqual(calcularResumoFinanceiro(lista), {
      entradas: 0.3,
      saidas: 1000.5,
      saldo: -1000.2,
    });

    assert.equal(resolverNomePacienteTransacao(lista[0]), 'Maria');
    assert.equal(resolverNomePacienteTransacao(lista[1], [{ id: 'p2', nome: 'Carlos' }]), 'Carlos');

    const filtradas = filtrarTransacoes(lista, { tipo: 'entrada', categoria: 'Consulta', busca: 'retorno' });
    assert.equal(filtradas.length, 1);
    assert.equal(filtradas[0].id, '2');

    const grupos = agruparTransacoesPorCategoria(lista);
    assert.equal(grupos.Consulta.entradas, 0.3);
    assert.equal(grupos.Consulta.count, 2);
    assert.equal(grupos.Materiais.saidas, 1000.5);
  });

  it('carregarTransacoesComCache usa fallback sem join FK e cache local quando offline', async () => {
    setLocalCache([{ id: 'cached-1', descricao: 'Cache', valor: 50, tipo: 'entrada' }]);

    const offlineRes = await carregarTransacoesComCache(null);
    assert.equal(offlineRes.offline, true);
    assert.equal(offlineRes.transacoes[0].id, 'cached-1');

    let tentativasJoin = 0;
    const mockFallbackSelect = {
      from: () => ({
        select: (cols) => ({
          order: () => {
            if (cols.includes('pacientes')) {
              tentativasJoin += 1;
              return {
                order: async () => ({ data: null, error: { message: 'Could not find a relationship' } }),
              };
            }
            return Promise.resolve({
              data: [{ id: 'srv-1', descricao: 'Sem join', valor: 200, tipo: 'entrada' }],
              error: null,
            });
          },
        }),
      }),
    };

    const res = await carregarTransacoesComCache(mockFallbackSelect, { maxRetries: 1, retryDelayMs: 0 });
    assert.equal(tentativasJoin, 1);
    assert.equal(res.offline, false);
    assert.equal(res.transacoes[0].id, 'srv-1');
    assert.equal(getLocalCache()[0].id, 'srv-1');
  });

  it('registrarTransacaoComFallback e excluirTransacaoComFallback integram resiliência, BRL e fila offline', async () => {
    // Validações
    const invalidValor = await registrarTransacaoComFallback({
      payload: { descricao: 'Teste', tipo: 'entrada', valor: 'abc' },
      supabase: null,
    });
    assert.equal(invalidValor.transacao, null);
    assert.ok(invalidValor.erro);

    const invalidDesc = await registrarTransacaoComFallback({
      payload: { descricao: '   ', tipo: 'entrada', valor: 100 },
      supabase: null,
    });
    assert.equal(invalidDesc.transacao, null);

    // Online com sanitização e parse BRL
    let insertedRow = null;
    const mockInsertOk = {
      from: () => ({
        insert: (rows) => {
          insertedRow = rows[0];
          return {
            select: async () => ({
              data: [{ ...rows[0], id: 'tx-online-1', pacientes: { nome: 'Paula' } }],
              error: null,
            }),
          };
        },
      }),
    };

    const onlineRes = await registrarTransacaoComFallback({
      payload: {
        id: 'efemero',
        isOffline: true,
        pacientes: { nome: 'Paula' },
        descricao: 'Implante',
        tipo: 'entrada',
        valor: '1.250,50',
      },
      supabase: mockInsertOk,
      now: 1700000000000,
    });

    assert.equal(onlineRes.offline, false);
    assert.equal(onlineRes.transacao.id, 'tx-online-1');
    assert.equal(insertedRow.valor, 1250.5);
    assert.equal(insertedRow.data, getLocalDateISO(new Date(1700000000000)));
    assert.equal('id' in insertedRow, false);
    assert.equal('isOffline' in insertedRow, false);
    assert.equal('pacientes' in insertedRow, false);

    // Offline cria registro offline-* e enfileira em TRANSACOES_QUEUE
    const offlineReg = await registrarTransacaoComFallback({
      payload: { descricao: 'Limpeza', tipo: 'entrada', valor: '300,00' },
      supabase: null,
      pacienteNome: 'João',
      now: 1700000001000,
    });
    assert.equal(offlineReg.offline, true);
    assert.equal(offlineReg.transacao.id, 'offline-1700000001000');
    assert.equal(offlineReg.transacao.isOffline, true);
    assert.equal(getPendingQueue().length, 1);

    // Excluir offline-* cancela insert pendente na fila sem criar delete remoto
    const delOffline = await excluirTransacaoComFallback({
      id: 'offline-1700000001000',
      supabase: null,
    });
    assert.equal(delOffline.ok, true);
    assert.equal(getPendingQueue().length, 0);

    // Excluir ID remoto enquanto offline enfileira delete
    const delRemoteOffline = await excluirTransacaoComFallback({
      id: 'tx-online-1',
      supabase: null,
    });
    assert.equal(delRemoteOffline.ok, true);
    assert.equal(delRemoteOffline.offline, true);
    assert.equal(getPendingQueue().length, 1);
    assert.equal(getPendingQueue()[0].operacao, 'delete');
    assert.deepEqual(getPendingQueue()[0].filtro, { id: 'tx-online-1' });

    // Excluir ID remoto online executa .delete().eq()
    let deletedId = null;
    const mockDeleteOk = {
      from: () => ({
        delete: () => ({
          eq: async (_col, val) => {
            deletedId = val;
            return { error: null };
          },
        }),
      }),
    };
    const delRemoteOnline = await excluirTransacaoComFallback({
      id: 'tx-online-2',
      supabase: mockDeleteOk,
    });
    assert.equal(delRemoteOnline.ok, true);
    assert.equal(delRemoteOnline.offline, false);
    assert.equal(deletedId, 'tx-online-2');
  });
});

describe('pacientesService.js', () => {
  it('gerarCodigoAcessoPaciente usa CSPRNG/fallback e filtrarPacientes corrige bug de CPF vazio', () => {
    const pin6 = gerarCodigoAcessoPaciente(6);
    const pin4 = gerarCodigoAcessoPaciente(4);
    assert.match(pin6, /^[1-9]\d{5}$/);
    assert.match(pin4, /^[1-9]\d{3}$/);

    delete globalThis.crypto;
    const pinFallback = gerarCodigoAcessoPaciente(6);
    assert.match(pinFallback, /^[1-9]\d{5}$/);

    const pacientes = [
      { id: '1', nome: 'Carlos Eduardo', cpf: '054.939.925-90', telefone: '(74) 98108-4027' },
      { id: '2', nome: 'Ana Beatriz', cpf: '111.222.333-44', telefone: '(71) 99999-1111' },
    ];

    // Regressão: busca alfabética sem dígitos não pode casar CPF via includes('')
    assert.deepEqual(filtrarPacientes(pacientes, 'Maria'), []);
    assert.equal(filtrarPacientes(pacientes, 'Ana').length, 1);
    assert.equal(filtrarPacientes(pacientes, '054939').length, 1);
    assert.equal(filtrarPacientes(pacientes, '98108').length, 1);
    assert.equal(filtrarPacientes(pacientes, '').length, 2);
  });

  it('formatarResumoAnamnese formata data sem deslocamento UTC e pula respostas em branco', () => {
    assert.equal(formatarResumoAnamnese({}, null, []), '');

    const texto = formatarResumoAnamnese(
      { nome: 'Maria Clara', telefone: '74981084027', cpf: '123.456.789-00' },
      {
        dataAtualizacao: '2026-12-06',
        alertaClinico: '⚠️ [ALERTA CLÍNICO] ALERGIA: Dipirona',
        observacoesGerais: 'Preferência por atendimento matutino.',
        respostas: {
          p1: { resposta: 'sim', observacao: 'Dipirona' },
          p2: { resposta: null, observacao: '   ' },
          p3: { resposta: null, observacao: 'Usa aparelho noturno' },
        },
      },
      [
        { id: 'p1', categoria: 'Alergias', texto: 'Possui alergias?' },
        { id: 'p2', categoria: 'Geral', texto: 'Pergunta em branco' },
        { id: 'p3', categoria: 'Hábitos', texto: 'Observações extras' },
      ]
    );

    assert.match(texto, /Última Atualização: 06\/12\/2026/);
    assert.match(texto, /ALERTA MÉDICO\/ODONTOLÓGICO: ⚠️ \[ALERTA CLÍNICO\] ALERGIA: Dipirona/);
    assert.match(texto, /1\. \[Alergias\] Possui alergias\?/);
    assert.match(texto, /Resposta: SIM - Detalhes: "Dipirona"/);
    assert.doesNotMatch(texto, /Pergunta em branco/);
    assert.match(texto, /Resposta: Livre - Detalhes: "Usa aparelho noturno"/);
    assert.match(texto, /Observações Clínicas Gerais: Preferência por atendimento matutino\./);

    const waUrl = buildLinkAcessoPortalWhatsApp(
      { nome: 'Maria Clara', telefone: '(74) 98108-4027', codigo_acesso: '654321' },
      'https://clinica.local'
    );
    assert.match(waUrl, /^https:\/\/wa\.me\/5574981084027\?text=/);
  });

  it('carregarPacientesComCache, criarPacienteComFallback e excluirPacienteComFallback gerenciam cache e fila offline', async () => {
    let attempts = 0;
    const mockRetryPacientes = {
      from: () => ({
        select: () => ({
          order: async () => {
            attempts += 1;
            if (attempts === 1) throw new Error('Instabilidade transitória');
            return {
              data: [{ id: 'p-srv', nome: 'Zuleica', telefone: '74981084027', codigo_acesso: '112233' }],
              error: null,
            };
          },
        }),
      }),
    };

    const carregado = await carregarPacientesComCache(mockRetryPacientes, { maxRetries: 2, retryDelayMs: 0 });
    assert.equal(attempts, 2);
    assert.equal(carregado.offline, false);
    assert.equal(carregado.pacientes[0].id, 'p-srv');
    assert.equal(secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, [])[0].id, 'p-srv');

    const fallbackOffline = await carregarPacientesComCache(null);
    assert.equal(fallbackOffline.offline, true);
    assert.equal(fallbackOffline.pacientes[0].id, 'p-srv');

    // Criar offline mantém ordenação alfabética e enfileira mutação
    const criadoOffline = await criarPacienteComFallback({
      payload: { nome: 'Amanda Silva', telefone: '74999998888' },
      supabase: null,
      now: 1700000002000,
    });
    assert.equal(criadoOffline.offline, true);
    assert.equal(criadoOffline.paciente.id, 'offline-1700000002000');
    assert.match(criadoOffline.paciente.codigo_acesso, /^[1-9]\d{5}$/);
    const cacheAtual = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
    assert.deepEqual(
      cacheAtual.map((p) => p.nome),
      ['Amanda Silva', 'Zuleica']
    );
    assert.equal(getPendingQueue().length, 1);
    assert.equal(getPendingQueue()[0].tabela, 'pacientes');

    // Excluir offline-* cancela insert pendente
    const delOffline = await excluirPacienteComFallback({
      id: 'offline-1700000002000',
      supabase: null,
    });
    assert.equal(delOffline.ok, true);
    assert.equal(getPendingQueue().length, 0);

    // Excluir remoto offline enfileira delete
    const delRemotoOff = await excluirPacienteComFallback({
      id: 'p-srv',
      supabase: null,
    });
    assert.equal(delRemotoOff.ok, true);
    assert.equal(delRemotoOff.offline, true);
    assert.equal(getPendingQueue().length, 1);
    assert.equal(getPendingQueue()[0].operacao, 'delete');
    assert.equal(getPendingQueue()[0].tabela, 'pacientes');
  });
});
