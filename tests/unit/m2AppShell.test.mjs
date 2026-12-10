import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as ReactNS from 'react';
import React from 'react';
import { createRoot } from 'react-dom/client';
import * as ReactDOMServerNS from 'react-dom/server';
import * as ReactDOMClientNS from 'react-dom/client';
import * as JsxRuntimeNS from 'react/jsx-runtime';
import * as LucideNS from 'lucide-react';
import { build as esbuild } from 'esbuild';

import {
  CLINIC_WHATSAPP_DEFAULT,
  MASTER_ADMIN_CPF,
  STORAGE_KEYS,
} from '../../src/lib/constants.js';
import { secureStorage } from '../../src/lib/secureStorage.js';
import { getAdminToken } from '../../src/lib/supabase.js';
import { salvarCredencialAdminLocal } from '../../src/lib/authCrypto.js';
import { obterSessaoSalva, salvarSessao } from '../../src/lib/authService.js';

import {
  isVideoMedia,
  getMediaUrl,
  getMediaCaption,
  getMediaDateLabel,
  getConteudoBody,
  buildConteudoWhatsAppUrl,
  filterComparableImages,
  getComparableItemKey,
  resolveComparablePair,
} from '../../src/components/shared/sharedHelpers.js';

import {
  detectIsDesktop,
  sanitizeAdminSearchParams,
  getInitialSession,
  getSessionModeResolution,
  buildMasterAdminSessionData,
  useAppSession,
} from '../../src/hooks/useAppSession.js';

import {
  ADMIN_SUBPAGE_IDS,
  ADMIN_MODULES,
  ADMIN_NAV_TABS,
  sanitizeAdminSubpage,
  resolveAdminPopstateTarget,
  useAdminNavigation,
} from '../../src/hooks/useAdminNavigation.js';

import {
  shouldTriggerAdminPasswordUpdate,
  buildClinicaConfigUpdatePayload,
  validateClinicaConfigForm,
  carregarWhatsappClinica,
  salvarConfigClinica,
} from '../../src/lib/clinicaConfigService.js';

function createMockLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(String(k)),
    clear: () => store.clear(),
  };
}

function createMockDomEnvironment(initialSearch = '') {
  const windowListeners = new Map();
  const pushCalls = [];
  const replaceCalls = [];
  let backCalls = 0;

  const createNoopElement = (tagName = 'DIV', ownerDoc = null) => {
    const el = {
      nodeType: 1,
      tagName: String(tagName).toUpperCase(),
      nodeName: String(tagName).toUpperCase(),
      style: {},
      attributes: {},
      children: [],
      childNodes: [],
      ownerDocument: ownerDoc,
      parentNode: null,
      value: '',
      defaultValue: '',
      selected: false,
      get options() {
        return el.children.filter((c) => c.tagName === 'OPTION');
      },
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
      focus() {},
      blur() {},
      setAttribute(name, value) {
        el.attributes[name] = String(value);
      },
      removeAttribute(name) {
        delete el.attributes[name];
      },
      contains() {
        return false;
      },
    };
    return el;
  };

  function MockHTMLIFrameElement() {}

  const mockWindow = {
    HTMLIFrameElement: MockHTMLIFrameElement,
    location: {
      origin: 'https://portal.lorena.local',
      pathname: '/',
      search: initialSearch,
      hash: '',
    },
    scrollTo() {},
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
      back() {
        backCalls += 1;
      },
    },
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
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
    createElementNS(_ns, tag) {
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
    getBackCalls: () => backCalls,
    getListenerCount: (type) => windowListeners.get(type)?.size || 0,
  };
}

function createStackHistoryEnv(initialState = null, { asyncPopstate = false } = {}) {
  const env = createMockDomEnvironment();
  const stack = [{ state: initialState, url: '/' }];
  let index = 0;
  env.mockWindow.history.state = initialState;

  env.mockWindow.history.pushState = (state, title, url) => {
    stack.splice(index + 1);
    stack.push({ state, url: url ?? stack[index].url });
    index = stack.length - 1;
    env.pushCalls.push({ state, title, url });
    env.mockWindow.history.state = state;
  };

  env.mockWindow.history.replaceState = (state, title, url) => {
    stack[index] = { state, url: url ?? stack[index].url };
    env.replaceCalls.push({ state, title, url });
    env.mockWindow.history.state = state;
  };

  env.mockWindow.history.back = () => {
    if (index > 0) {
      index -= 1;
      const entry = stack[index];
      env.mockWindow.history.state = entry.state;
      const dispatch = () => {
        env.mockWindow.dispatchEvent({ type: 'popstate', state: entry.state });
      };
      if (asyncPopstate) {
        setTimeout(dispatch, 0);
      } else {
        dispatch();
      }
    }
  };

  return {
    ...env,
    getStack: () => stack.slice(),
    getIndex: () => index,
  };
}

const nodeRequire = createRequire(import.meta.url);

async function loadJsxModule(entryPoint, overrides = {}) {
  const externals = [
    'react',
    'react-dom',
    'react-dom/server',
    'react-dom/client',
    'react/jsx-runtime',
    'lucide-react',
    ...Object.keys(overrides),
  ];
  const result = await esbuild({
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    define: { 'import.meta.env': 'undefined' },
    logLevel: 'silent',
    external: externals,
  });

  const sharedDeps = {
    react: ReactNS,
    'react-dom/server': ReactDOMServerNS,
    'react-dom/client': ReactDOMClientNS,
    'react/jsx-runtime': JsxRuntimeNS,
    'lucide-react': LucideNS,
    ...overrides,
  };

  const customRequire = (id) => {
    if (Object.prototype.hasOwnProperty.call(sharedDeps, id)) {
      return sharedDeps[id];
    }
    return nodeRequire(id);
  };

  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', result.outputFiles[0].text);
  fn(customRequire, mod, mod.exports);
  return mod.exports;
}

function findNode(root, predicate) {
  if (!root || typeof root !== 'object') return null;
  if (predicate(root)) return root;
  for (const child of root.children || []) {
    const found = findNode(child, predicate);
    if (found) return found;
  }
  return null;
}

function getReactProps(el) {
  if (!el) return null;
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
  return key ? el[key] : null;
}

let savedDescriptors = {};
const MANAGED_GLOBALS = [
  'localStorage',
  'window',
  'document',
  'navigator',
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

describe('sharedHelpers.js', () => {
  it('isVideoMedia detecta vídeos por tipo, mime, data-URL e extensão sem falso positivo em capas', () => {
    assert.equal(isVideoMedia(null), false);
    assert.equal(isVideoMedia(undefined), false);
    assert.equal(isVideoMedia({ tipo: 'video', url: 'https://cdn.local/arquivo' }), true);
    assert.equal(isVideoMedia({ mimeType: 'video/quicktime' }), true);
    assert.equal(isVideoMedia('https://cdn.local/exame.MP4?token=abc#t=2'), true);
    assert.equal(isVideoMedia('https://cdn.local/demo.webm'), true);
    assert.equal(isVideoMedia('https://cdn.local/clip.mov?v=1'), true);
    assert.equal(isVideoMedia('data:video/mp4;base64,AAAA'), true);

    assert.equal(isVideoMedia('https://cdn.local/foto.jpg?token=123'), false);
    assert.equal(
      isVideoMedia({
        categoria: 'Procedimentos (Vídeos)',
        imagem_url: 'https://cdn.local/capa.jpg',
      }),
      false
    );
    assert.equal(
      isVideoMedia({
        url: '',
        imagem_url: 'https://cdn.local/demo.mp4?token=xyz',
      }),
      true
    );
    assert.equal(
      isVideoMedia({
        url: '   ',
        imagem_url: 'https://cdn.local/foto.jpg',
      }),
      false
    );
  });

  it('getMediaUrl, getMediaCaption, getMediaDateLabel e getConteudoBody aplicam precedência canônica', () => {
    assert.equal(getMediaUrl({ url: ' https://a.com/1.jpg ', imagem_url: 'https://a.com/2.jpg' }), 'https://a.com/1.jpg');
    assert.equal(getMediaUrl({ imagem_url: ' https://a.com/2.jpg ' }), 'https://a.com/2.jpg');
    assert.equal(getMediaUrl(null), '');

    assert.equal(getMediaCaption({ observacao: ' Obs atual ', descricao: 'Legado' }), 'Obs atual');
    assert.equal(getMediaCaption({ observacao: '   ', descricao: ' Descrição legado ' }), 'Descrição legado');
    assert.equal(getMediaCaption({}), '');

    assert.equal(getMediaDateLabel({ data_registro: '2026-04-15' }), '15/04/2026');
    assert.equal(getMediaDateLabel({ data: 'Outubro 2026' }), 'Outubro 2026');
    assert.equal(getMediaDateLabel({ data_registro: '   ', data: 'Outubro 2026' }), 'Outubro 2026');
    assert.equal(
      getMediaDateLabel({ data_registro: '', data: '   ', created_at: '2026-04-15T10:00:00Z' }),
      '15/04/2026'
    );
    assert.equal(getMediaDateLabel({ data: 'October 2026' }), 'October 2026');
    assert.equal(getMediaDateLabel({}), '');

    assert.equal(getConteudoBody({ corpo: 'Texto oficial', conteudo: 'Legado' }), 'Texto oficial');
    assert.equal(getConteudoBody({ corpo: '   ', conteudo: 'Conteúdo legado' }), 'Conteúdo legado');
    assert.equal(getConteudoBody(null), '');
  });

  it('buildConteudoWhatsAppUrl formata link com e sem telefone', () => {
    const semTelefone = buildConteudoWhatsAppUrl({
      titulo: 'Pós-Operatório',
      corpo: 'Evite alimentos quentes.',
    });
    assert.match(semTelefone, /^https:\/\/wa\.me\/\?text=/);
    assert.match(decodeURIComponent(semTelefone), /Pós-Operatório/);
    assert.match(decodeURIComponent(semTelefone), /Evite alimentos quentes\./);

    const comTelefone = buildConteudoWhatsAppUrl(
      { titulo: 'Higiene', resumo: 'Use fio dental.' },
      '(74) 98108-4027'
    );
    assert.match(comTelefone, /^https:\/\/wa\.me\/5574981084027\?text=/);
  });

  it('filterComparableImages e resolveComparablePair excluem vídeos e resolvem pares selecionados', () => {
    const midias = [
      { id: 'v1', tipo: 'video', categoria: 'Antes', url: 'https://cdn.local/v1.mp4' },
      { id: 'v2', categoria: 'Depois', url: 'https://cdn.local/v2.webm?token=1' },
      { id: 'sem-url', tipo: 'foto', categoria: 'Antes', url: '   ' },
      { id: 'a1', tipo: 'foto', categoria: 'antes', url: 'https://cdn.local/a1.jpg' },
      { id: 'a2', tipo: 'foto', categoria: 'Antes', url: 'https://cdn.local/a2.jpg' },
      { id: 'd1', tipo: 'foto', categoria: 'Depois', url: 'https://cdn.local/d1.jpg' },
      { id: 'd2', tipo: 'foto', categoria: 'depois', url: 'https://cdn.local/d2.jpg' },
    ];

    const filtered = filterComparableImages(midias);
    assert.deepEqual(filtered.antes.map((m) => m.id), ['a1', 'a2']);
    assert.deepEqual(filtered.depois.map((m) => m.id), ['d1', 'd2']);

    const defaultPair = resolveComparablePair(midias);
    assert.equal(defaultPair.hasPair, true);
    assert.equal(defaultPair.fotoAntes?.id, 'a1');
    assert.equal(defaultPair.fotoDepois?.id, 'd1');

    const selectedPair = resolveComparablePair(midias, 'a2', 'd2');
    assert.equal(selectedPair.fotoAntes?.id, 'a2');
    assert.equal(selectedPair.fotoDepois?.id, 'd2');

    const incompletePair = resolveComparablePair([{ id: 'a1', categoria: 'Antes', url: 'https://cdn.local/a1.jpg' }]);
    assert.equal(incompletePair.hasPair, false);

    const unkeyed = [
      { categoria: 'Antes', titulo: 'Foto 1', url: 'https://cdn.local/a1.jpg' },
      { categoria: 'Antes', titulo: 'Foto 2', url: 'https://cdn.local/a2.jpg' },
      { categoria: 'Depois', titulo: 'Depois 1', url: 'https://cdn.local/d1.jpg' },
    ];
    const key0 = getComparableItemKey(unkeyed[0], 0);
    const key1 = getComparableItemKey(unkeyed[1], 1);
    assert.notEqual(key0, key1);
    assert.equal(resolveComparablePair(unkeyed, key1, '').fotoAntes?.url, 'https://cdn.local/a2.jpg');

    const withFallbackVideo = filterComparableImages([
      { id: 'v-fb', categoria: 'Antes', url: '', imagem_url: 'https://cdn.local/demo.mp4?token=xyz' },
      { id: 'a1', categoria: 'Antes', url: 'https://cdn.local/a1.jpg' },
    ]);
    assert.deepEqual(withFallbackVideo.antes.map((m) => m.id), ['a1']);
  });
});

describe('useAppSession.js', () => {
  it('helpers puros detectam desktop, higienizam ?admin, resolvem sessão e constroem Conta Mestre', () => {
    assert.equal(detectIsDesktop(true, ''), true);
    assert.equal(detectIsDesktop(false, '?software=true'), true);
    assert.equal(detectIsDesktop(false, '?aba=agenda'), false);

    assert.deepEqual(sanitizeAdminSearchParams('?software=true&admin=true&tab=1'), {
      changed: true,
      nextSearch: '?software=true&tab=1',
    });
    assert.deepEqual(sanitizeAdminSearchParams('?admin=1'), {
      changed: true,
      nextSearch: '',
    });
    assert.deepEqual(sanitizeAdminSearchParams('?software=true'), {
      changed: false,
      nextSearch: '?software=true',
    });

    const fakeSession = { tipo: 'paciente', paciente: { id: 'p1' } };
    assert.equal(getInitialSession({ isDesktop: true, readSession: () => fakeSession }), null);
    assert.deepEqual(getInitialSession({ isDesktop: false, readSession: () => fakeSession }), fakeSession);

    const adminPainel = getSessionModeResolution({ tipo: 'admin' }, 'dentista');
    assert.equal(adminPainel.exibirPainelDentista, true);
    assert.equal(adminPainel.exibirBannerPreviewPaciente, false);

    const adminPreview = getSessionModeResolution({ tipo: 'admin' }, 'paciente');
    assert.equal(adminPreview.exibirPainelDentista, false);
    assert.equal(adminPreview.exibirBannerPreviewPaciente, true);

    const pacRes = getSessionModeResolution(fakeSession, 'auto');
    assert.equal(pacRes.isPacienteSession, true);
    assert.equal(pacRes.pacienteAtual?.id, 'p1');

    const master = buildMasterAdminSessionData();
    assert.equal(master.tipo, 'admin');
    assert.equal(master.isMaster, true);
    assert.equal(master.cpf, MASTER_ADMIN_CPF);
    assert.equal(master.telefone, CLINIC_WHATSAPP_DEFAULT);
  });

  it('useAppSession limpa ?admin da URL e handleLogout chama encerrarSessao() removendo ADMIN_PWD e ADMIN_HASH', async () => {
    const env = createMockDomEnvironment('?software=false&admin=true');
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    await salvarCredencialAdminLocal('senhaAdmin123');
    salvarSessao({ tipo: 'admin', isMaster: true });

    let hookApi = null;
    function Probe() {
      hookApi = useAppSession();
      return null;
    }

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(Probe));
    });

    assert.equal(env.replaceCalls.length, 1);
    assert.equal(env.replaceCalls[0].url, '/?software=false');
    assert.equal(hookApi.exibirPainelDentista, true);
    assert.equal(getAdminToken(), 'senhaAdmin123');

    await React.act(async () => {
      hookApi.handleLogout();
    });

    assert.equal(hookApi.sessao, null);
    assert.equal(obterSessaoSalva(), null);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.SESSAO, null), null);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD, null), null);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_HASH, null), null);
    assert.equal(getAdminToken(), null);

    await React.act(async () => {
      root.unmount();
    });
  });
});

describe('useAdminNavigation.js', () => {
  it('ADMIN_MODULES contém exatamente 8 módulos (6 subpáginas + 2 ações) e resolve popstate com segurança', () => {
    assert.equal(ADMIN_MODULES.length, 8);
    const ids = ADMIN_MODULES.map((m) => m.id);
    assert.equal(new Set(ids).size, 8);
    assert.equal(ADMIN_MODULES.filter((m) => m.kind === 'subpage').length, 6);
    assert.equal(ADMIN_MODULES.filter((m) => m.kind === 'action').length, 2);

    assert.equal(ADMIN_SUBPAGE_IDS.length, 6);
    assert.equal(ADMIN_NAV_TABS.length, 7);

    assert.equal(sanitizeAdminSubpage('agenda'), 'agenda');
    assert.equal(sanitizeAdminSubpage('menu'), 'menu');
    assert.equal(sanitizeAdminSubpage('desconhecida'), 'menu');

    assert.equal(resolveAdminPopstateTarget({ adminAba: 'financeiro' }), 'financeiro');
    assert.equal(resolveAdminPopstateTarget({ adminAba: 'invalida' }), 'menu');
    assert.equal(resolveAdminPopstateTarget(null), 'menu');
    assert.equal(resolveAdminPopstateTarget({ aba: 'consultas' }), null);
  });

  it('useAdminNavigation registra histórico, reage a popstate quando habilitado e volta ao menu via history.back()', async () => {
    const env = createMockDomEnvironment();
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    let navApi = null;
    function Probe({ enabled }) {
      navApi = useAdminNavigation({ enabled });
      return null;
    }

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(Probe, { enabled: true }));
    });

    assert.equal(navApi.abaAtiva, 'menu');

    await React.act(async () => {
      navApi.navegarParaAbaGestor('agenda');
    });
    assert.equal(navApi.abaAtiva, 'agenda');
    assert.deepEqual(env.pushCalls[0], {
      state: { adminAba: 'agenda' },
      title: '',
      url: '#gestao-agenda',
    });

    await React.act(async () => {
      navApi.navegarParaAbaGestor('menu');
    });
    assert.equal(env.getBackCalls(), 1);

    await React.act(async () => {
      env.mockWindow.dispatchEvent({ type: 'popstate', state: { adminAba: 'pacientes' } });
    });
    assert.equal(navApi.abaAtiva, 'pacientes');

    // Quando desabilitado (ex.: preview modo paciente), não intercepta popstate
    await React.act(async () => {
      root.render(React.createElement(Probe, { enabled: false }));
    });
    await React.act(async () => {
      env.mockWindow.dispatchEvent({ type: 'popstate', state: null });
    });
    assert.equal(navApi.abaAtiva, 'pacientes');

    await React.act(async () => {
      root.unmount();
    });
  });

  it('useAdminNavigation retorna sempre para menu após visitar 2+ subpáginas e após sair de estado { aba } do PortalPaciente', async () => {
    const env = createStackHistoryEnv({ aba: 'consultas' });
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    let navApi = null;
    function Probe() {
      navApi = useAdminNavigation({ enabled: true });
      return null;
    }

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(Probe));
    });

    await React.act(async () => {
      navApi.navegarParaAbaGestor('agenda');
    });
    assert.equal(navApi.abaAtiva, 'agenda');

    await React.act(async () => {
      navApi.navegarParaAbaGestor('pacientes');
    });
    assert.equal(navApi.abaAtiva, 'pacientes');
    assert.deepEqual(env.mockWindow.history.state, { adminAba: 'pacientes' });

    await React.act(async () => {
      navApi.navegarParaAbaGestor('menu');
    });
    assert.equal(navApi.abaAtiva, 'menu');
    assert.deepEqual(env.mockWindow.history.state, { adminAba: 'menu' });
    assert.equal(env.getIndex(), 0);

    await React.act(async () => {
      root.unmount();
    });
  });

  it('useAdminNavigation mantém abaAtiva em menu após round-trip "Ver Paciente" com popstate assíncrono (Probe 1D)', async () => {
    const env = createStackHistoryEnv(null, { asyncPopstate: true });
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    let navApi = null;
    function Probe({ enabled }) {
      navApi = useAdminNavigation({ enabled });
      return null;
    }

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(Probe, { enabled: true }));
    });

    await React.act(async () => {
      navApi.navegarParaAbaGestor('agenda');
    });
    assert.equal(navApi.abaAtiva, 'agenda');

    // Simula entrada em Modo Paciente e navegação interna do PortalPaciente
    await React.act(async () => {
      root.render(React.createElement(Probe, { enabled: false }));
      env.mockWindow.history.pushState({ aba: 'consultas' }, '', '#consultas');
    });

    // Retorno ao painel de gestão -> subpágina pacientes -> retorno ao menu com popstate assíncrono
    await React.act(async () => {
      root.render(React.createElement(Probe, { enabled: true }));
    });
    await React.act(async () => {
      navApi.navegarParaAbaGestor('pacientes');
    });
    assert.equal(navApi.abaAtiva, 'pacientes');

    await React.act(async () => {
      navApi.navegarParaAbaGestor('menu');
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    assert.equal(navApi.abaAtiva, 'menu');
    assert.deepEqual(env.mockWindow.history.state, { adminAba: 'menu' });

    await React.act(async () => {
      root.unmount();
    });
  });

  it('useAdminNavigation protege contra duplo clique rápido antes do commit do React (Probe 1E-doubleclick)', async () => {
    const env = createStackHistoryEnv(null);
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    let navApi = null;
    function Probe() {
      navApi = useAdminNavigation({ enabled: true });
      return null;
    }

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(Probe));
    });

    // Duplo clique rápido em 'agenda' no mesmo tick antes do re-render
    await React.act(async () => {
      navApi.navegarParaAbaGestor('agenda');
      navApi.navegarParaAbaGestor('agenda');
    });

    assert.equal(navApi.abaAtiva, 'agenda');
    assert.deepEqual(env.getStack(), [
      { state: null, url: '/' },
      { state: { adminAba: 'agenda' }, url: '#gestao-agenda' },
    ]);

    // Troca rápida menu -> pacientes -> menu no mesmo tick não duplica back()
    await React.act(async () => {
      navApi.navegarParaAbaGestor('menu');
      navApi.navegarParaAbaGestor('menu');
    });
    assert.equal(navApi.abaAtiva, 'menu');
    assert.equal(env.getIndex(), 0);

    // Transição rápida menu -> agenda -> pacientes no mesmo tick mantém apenas 2 entradas na pilha
    await React.act(async () => {
      navApi.navegarParaAbaGestor('agenda');
      navApi.navegarParaAbaGestor('pacientes');
    });
    assert.equal(navApi.abaAtiva, 'pacientes');
    assert.deepEqual(env.getStack(), [
      { state: null, url: '/' },
      { state: { adminAba: 'pacientes' }, url: '#gestao-pacientes' },
    ]);

    await React.act(async () => {
      root.unmount();
    });
  });

  it('useAdminNavigation resolve updater funcional fora de setAbaAtiva sob React.StrictMode (Probe 1H)', async () => {
    const env = createStackHistoryEnv(null);
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    let navApi = null;
    function Probe() {
      navApi = useAdminNavigation({ enabled: true });
      return null;
    }

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(React.StrictMode, null, React.createElement(Probe)));
    });

    await React.act(async () => {
      navApi.navegarParaAbaGestor('agenda');
    });
    assert.equal(navApi.abaAtiva, 'agenda');

    await React.act(async () => {
      navApi.setAbaAtiva((prev) => (prev === 'agenda' ? 'pacientes' : 'financeiro'));
    });
    assert.equal(navApi.abaAtiva, 'pacientes');

    await React.act(async () => {
      root.unmount();
    });
  });
});

describe('clinicaConfigService.js', () => {
  it('helpers puros validam formulário e nunca incluem senha_admin no payload', () => {
    assert.equal(shouldTriggerAdminPasswordUpdate(''), false);
    assert.equal(shouldTriggerAdminPasswordUpdate('   '), false);
    assert.equal(shouldTriggerAdminPasswordUpdate(null), false);
    assert.equal(shouldTriggerAdminPasswordUpdate('novaSenha1'), true);

    const payload = buildClinicaConfigUpdatePayload(' 74981084027 ');
    assert.deepEqual(payload, { whatsapp_clinica: '74981084027' });
    assert.equal('senha_admin' in payload, false);

    assert.equal(validateClinicaConfigForm({ whatsappClinica: '74981084027', novaSenhaAdmin: '' }).ok, true);
    assert.equal(validateClinicaConfigForm({ whatsappClinica: '', novaSenhaAdmin: '12345' }).ok, false);
    assert.equal(validateClinicaConfigForm({ whatsappClinica: '12345', novaSenhaAdmin: '' }).ok, false);
    assert.equal(validateClinicaConfigForm({ whatsappClinica: '(74) 98108-4027', novaSenhaAdmin: 'segura123' }).ok, true);
  });

  it('carregarWhatsappClinica seleciona apenas whatsapp_clinica (jamais senha_admin)', async () => {
    let selectedCols = null;
    const mockSupabase = {
      from(table) {
        assert.equal(table, 'clinica_config');
        return {
          select(cols) {
            selectedCols = cols;
            return {
              eq(col, val) {
                assert.equal(col, 'id');
                assert.equal(val, 1);
                return {
                  maybeSingle: async () => ({
                    data: { whatsapp_clinica: '74999998888' },
                    error: null,
                  }),
                };
              },
            };
          },
        };
      },
    };

    const res = await carregarWhatsappClinica({ supabase: mockSupabase });
    assert.equal(selectedCols, 'whatsapp_clinica');
    assert.equal(selectedCols.includes('senha_admin'), false);
    assert.equal(res.whatsappClinica, '74999998888');
    assert.equal(res.offline, false);

    const offlineRes = await carregarWhatsappClinica({ supabase: null });
    assert.equal(offlineRes.offline, true);
    assert.equal(offlineRes.whatsappClinica, '');
  });

  it('salvarConfigClinica salva apenas WhatsApp sem alterar senha quando novaSenhaAdmin está vazio', async () => {
    let alterarChamado = 0;
    let updatePayloads = [];

    const mockSupabase = {
      from(table) {
        assert.equal(table, 'clinica_config');
        return {
          update(payload) {
            updatePayloads.push(payload);
            return {
              eq(col, val) {
                assert.equal(col, 'id');
                assert.equal(val, 1);
                return {
                  select: async () => ({
                    data: [{ id: 1, ...payload }],
                    error: null,
                  }),
                };
              },
            };
          },
        };
      },
    };

    const res = await salvarConfigClinica({
      whatsappClinica: '74991234567',
      novaSenhaAdmin: '',
      supabase: mockSupabase,
      alterarSenhaFn: async () => {
        alterarChamado += 1;
        return { ok: true };
      },
    });

    assert.equal(res.ok, true);
    assert.equal(res.passwordUpdated, false);
    assert.equal(res.whatsappUpdated, true);
    assert.equal(alterarChamado, 0);
    assert.deepEqual(updatePayloads, [{ whatsapp_clinica: '74991234567' }]);
  });

  it('salvarConfigClinica executa alterarSenhaAdmin ANTES de atualizar whatsapp_clinica e aborta se senha falhar', async () => {
    await salvarCredencialAdminLocal('senhaAntiga');
    salvarSessao({ tipo: 'admin' });

    const callOrder = [];
    let tokenSeenDuringWhatsappUpdate = null;

    const mockSupabase = {
      rpc: async (fn, params) => {
        callOrder.push(`rpc:${fn}`);
        if (fn === 'alterar_senha_admin' && params.p_senha_atual === 'senhaAntiga') {
          return { data: true, error: null };
        }
        return { data: false, error: null };
      },
      from() {
        return {
          update(payload) {
            callOrder.push('update:clinica_config');
            tokenSeenDuringWhatsappUpdate = getAdminToken();
            assert.equal('senha_admin' in payload, false);
            return {
              eq() {
                return {
                  select: async () => ({ data: [{ id: 1, ...payload }], error: null }),
                };
              },
            };
          },
        };
      },
    };

    const okRes = await salvarConfigClinica({
      whatsappClinica: '74988887777',
      novaSenhaAdmin: 'senhaNova99',
      supabase: mockSupabase,
    });

    assert.equal(okRes.ok, true);
    assert.equal(okRes.passwordUpdated, true);
    assert.equal(okRes.whatsappUpdated, true);
    assert.deepEqual(callOrder, ['rpc:alterar_senha_admin', 'update:clinica_config']);
    assert.equal(tokenSeenDuringWhatsappUpdate, 'senhaNova99');

    // Se alterarSenhaAdmin falhar, NÃO deve atualizar whatsapp_clinica
    let whatsappTocado = false;
    const mockFailPwd = {
      rpc: async () => ({ data: false, error: null }),
      from() {
        whatsappTocado = true;
        return {};
      },
    };

    const failRes = await salvarConfigClinica({
      whatsappClinica: '74988887777',
      novaSenhaAdmin: 'outraSenha123',
      senhaAtual: 'errada',
      supabase: mockFailPwd,
    });

    assert.equal(failRes.ok, false);
    assert.equal(failRes.passwordUpdated, false);
    assert.equal(failRes.whatsappUpdated, false);
    assert.equal(whatsappTocado, false);
  });

  it('salvarConfigClinica faz fallback para upsert sem senha_admin quando linha id=1 não existe e falha honestamente offline', async () => {
    const upsertPayloads = [];
    const mockInsertRow = {
      from() {
        return {
          update() {
            return {
              eq() {
                return {
                  select: async () => ({ data: [], error: null }),
                };
              },
            };
          },
          upsert: async (payload) => {
            upsertPayloads.push(payload);
            return { data: [payload], error: null };
          },
        };
      },
    };

    const upsertRes = await salvarConfigClinica({
      whatsappClinica: '74981084027',
      novaSenhaAdmin: '',
      supabase: mockInsertRow,
    });
    assert.equal(upsertRes.ok, true);
    assert.deepEqual(upsertPayloads, [{ id: 1, whatsapp_clinica: '74981084027' }]);
    assert.equal('senha_admin' in upsertPayloads[0], false);

    setGlobalValue('navigator', { onLine: false });
    const offlineRes = await salvarConfigClinica({
      whatsappClinica: '74981084027',
      novaSenhaAdmin: '',
      supabase: mockInsertRow,
    });
    assert.equal(offlineRes.ok, false);
    assert.equal(offlineRes.offline, true);
  });
});

describe('Componentes M2a (ModalLeituraConteudo, AntesDepoisComparator, ModalConfigClinica)', () => {
  it('ModalLeituraConteudo preserva datas textuais como "Outubro 2026" sem converter para 01/01/2026', async () => {
    const { default: ModalLeituraConteudo } = await loadJsxModule(
      'src/components/shared/ModalLeituraConteudo.jsx'
    );

    const htmlTextual = ReactDOMServerNS.renderToString(
      React.createElement(ModalLeituraConteudo, {
        conteudo: { id: 'c1', titulo: 'Artigo', corpo: 'Texto clínico', data: 'Outubro 2026' },
        onClose: () => {},
      })
    );
    assert.equal(htmlTextual.includes('Outubro 2026'), true);
    assert.equal(htmlTextual.includes('01/01/2026'), false);

    const htmlIso = ReactDOMServerNS.renderToString(
      React.createElement(ModalLeituraConteudo, {
        conteudo: { id: 'c2', titulo: 'Artigo ISO', corpo: 'Texto', created_at: '2026-04-15T14:30:00Z' },
        onClose: () => {},
      })
    );
    assert.equal(htmlIso.includes('15/04/2026'), true);
  });

  it('AntesDepoisComparator gera chaves distintas para fotos sem id e alterna seleção entre elas', async () => {
    const { default: AntesDepoisComparator } = await loadJsxModule(
      'src/components/shared/AntesDepoisComparator.jsx'
    );

    const midias = [
      { categoria: 'Antes', titulo: 'Foto 1', url: 'https://cdn.local/a1.jpg' },
      { categoria: 'Antes', titulo: 'Foto 2', url: 'https://cdn.local/a2.jpg' },
      { categoria: 'Depois', titulo: 'Depois 1', url: 'https://cdn.local/d1.jpg' },
    ];

    const html = ReactDOMServerNS.renderToString(
      React.createElement(AntesDepoisComparator, { midias })
    );
    const values = Array.from(html.matchAll(/<option[^>]*value="([^"]*)"/g)).map((m) => m[1]);
    assert.equal(values.length, 2);
    assert.notEqual(values[0], '');
    assert.notEqual(values[1], '');
    assert.notEqual(values[0], values[1]);

    const env = createMockDomEnvironment();
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(React.createElement(AntesDepoisComparator, { midias }));
    });

    const selectEl = findNode(env.container, (el) => el.tagName === 'SELECT');
    assert.ok(selectEl, 'Select de fotos Antes deve estar renderizado');
    await React.act(async () => {
      getReactProps(selectEl).onChange({ target: { value: values[1] } });
    });

    const imgs = [];
    (function collectImgs(node) {
      if (!node || typeof node !== 'object') return;
      if (node.tagName === 'IMG') imgs.push(node);
      for (const c of node.children || []) collectImgs(c);
    })(env.container);

    assert.equal(imgs.some((img) => img.attributes.src === 'https://cdn.local/a2.jpg'), true);

    await React.act(async () => {
      root.unmount();
    });
  });

  it('ModalConfigClinica limpa campos de senha e atualiza exigirSenhaAtual após sucesso parcial (passwordUpdated=true, ok=false)', async () => {
    const calls = [];
    let nextResult = {
      ok: false,
      passwordUpdated: true,
      whatsappUpdated: false,
      erro: 'Timeout ao salvar WhatsApp.',
    };

    const { default: ModalConfigClinica } = await loadJsxModule(
      'src/components/app/ModalConfigClinica.jsx',
      {
        '../../lib/clinicaConfigService.js': {
          shouldTriggerAdminPasswordUpdate,
          salvarConfigClinica: async (params) => {
            calls.push(params);
            if (nextResult.passwordUpdated) {
              secureStorage.setItem(STORAGE_KEYS.ADMIN_PWD, params.novaSenhaAdmin.trim());
            }
            return nextResult;
          },
        },
      }
    );

    const env = createMockDomEnvironment();
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    let closed = false;
    let savedWhats = '';
    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(
        React.createElement(ModalConfigClinica, {
          isOpen: true,
          onClose: () => {
            closed = true;
          },
          whatsappClinica: '74981084027',
          onWhatsappSaved: (w) => {
            savedWhats = w;
          },
        })
      );
    });

    const newPwdInput = findNode(
      env.container,
      (el) => el.tagName === 'INPUT' && el.attributes.id === 'config-nova-senha-admin'
    );
    await React.act(async () => {
      getReactProps(newPwdInput).onChange({ target: { value: 'novaSenha99' } });
    });

    const formEl = findNode(env.container, (el) => el.tagName === 'FORM');
    await React.act(async () => {
      await getReactProps(formEl).onSubmit({ preventDefault() {} });
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].novaSenhaAdmin, 'novaSenha99');
    assert.equal(closed, false);

    // Após falha parcial com passwordUpdated=true, o campo novaSenhaAdmin deve ter sido limpo
    const newPwdAfter = findNode(
      env.container,
      (el) => el.tagName === 'INPUT' && el.attributes.id === 'config-nova-senha-admin'
    );
    assert.equal(newPwdAfter.value, '');

    // Retentativa deve enviar novaSenhaAdmin vazio (atualiza apenas WhatsApp)
    nextResult = {
      ok: true,
      passwordUpdated: false,
      whatsappUpdated: true,
      whatsappClinica: '74981084027',
    };
    const formRetry = findNode(env.container, (el) => el.tagName === 'FORM');
    await React.act(async () => {
      await getReactProps(formRetry).onSubmit({ preventDefault() {} });
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[1].novaSenhaAdmin, '');
    assert.equal(savedWhats, '74981084027');
    assert.equal(closed, true);

    await React.act(async () => {
      root.unmount();
    });
  });

  it('ModalConfigClinica não fecha por Escape, backdrop, botão X ou Cancelar enquanto salvando === true e fecha apenas uma vez ao concluir (Probe 5C)', async () => {
    let resolveSave = null;
    const { default: ModalConfigClinica } = await loadJsxModule(
      'src/components/app/ModalConfigClinica.jsx',
      {
        '../../lib/clinicaConfigService.js': {
          shouldTriggerAdminPasswordUpdate,
          salvarConfigClinica: () =>
            new Promise((resolve) => {
              resolveSave = resolve;
            }),
        },
      }
    );

    const env = createMockDomEnvironment();
    setGlobalValue('window', env.mockWindow);
    setGlobalValue('document', env.mockDocument);
    setGlobalValue('IS_REACT_ACT_ENVIRONMENT', true);

    let closeCount = 0;
    const root = createRoot(env.container);
    await React.act(async () => {
      root.render(
        React.createElement(ModalConfigClinica, {
          isOpen: true,
          onClose: () => {
            closeCount += 1;
          },
          whatsappClinica: '74981084027',
        })
      );
    });

    assert.ok(
      findNode(
        env.container,
        (el) => el.tagName === 'BUTTON' && el.attributes?.['aria-label'] === 'Fechar configurações'
      )
    );

    const formEl = findNode(env.container, (el) => el.tagName === 'FORM');
    let submitPromise = null;
    await React.act(async () => {
      submitPromise = getReactProps(formEl).onSubmit({ preventDefault() {} });
    });

    assert.equal(
      findNode(
        env.container,
        (el) => el.tagName === 'BUTTON' && el.attributes?.['aria-label'] === 'Fechar configurações'
      ),
      null
    );

    const dialogEl = findNode(env.container, (el) => el.attributes?.role === 'dialog');
    const cancelBtn = findNode(
      env.container,
      (el) =>
        el.tagName === 'BUTTON' &&
        el.attributes?.type === 'button' &&
        getReactProps(el)?.children === 'Cancelar'
    );
    assert.ok(dialogEl);
    assert.ok(cancelBtn);
    assert.equal(getReactProps(cancelBtn).disabled, true);

    await React.act(async () => {
      env.mockWindow.dispatchEvent({ type: 'keydown', key: 'Escape', stopPropagation() {} });
      getReactProps(dialogEl).onClick({ target: dialogEl, currentTarget: dialogEl });
      getReactProps(cancelBtn).onClick();
    });
    assert.equal(closeCount, 0);

    await React.act(async () => {
      resolveSave({
        ok: true,
        passwordUpdated: false,
        whatsappUpdated: true,
        whatsappClinica: '74981084027',
      });
      await submitPromise;
    });
    assert.equal(closeCount, 1);

    await React.act(async () => {
      root.unmount();
    });
  });
});
