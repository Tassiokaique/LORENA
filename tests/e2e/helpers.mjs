import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire, registerHooks } from 'node:module';
import esbuild from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
export const SRC_DIR = path.join(PROJECT_ROOT, 'src');

const require = createRequire(import.meta.url);
const babelParser = require('@babel/parser');
const REAL_SUPABASE_PATH = require.resolve('@supabase/supabase-js');
const REAL_SUPABASE_URL = pathToFileURL(REAL_SUPABASE_PATH).href + '?real_supabase=1';

const ASSET_EXTENSIONS = new Set([
  '.css', '.scss', '.sass', '.less',
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico', '.woff', '.woff2', '.ttf'
]);

const RESOLVE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.json'];

// Initialize global env containers safely
if (!globalThis.__VITE_ENV__) {
  globalThis.__VITE_ENV__ = {
    VITE_SUPABASE_URL: '',
    VITE_SUPABASE_ANON_KEY: '',
    MODE: 'test',
    DEV: false,
    PROD: true,
  };
}
if (!globalThis.__E2E_MOCKS__) {
  globalThis.__E2E_MOCKS__ = {};
}

// ============================================================================
// 1. ONE-TIME NODE 24 SYNCHRONOUS LOADER (registerHooks + esbuild)
// ============================================================================
let hooksInstalled = false;

function resolveWithExtensions(basePath) {
  if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) {
    return basePath;
  }
  for (const ext of RESOLVE_EXTENSIONS) {
    const candidate = basePath + ext;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  if (fs.existsSync(basePath) && fs.statSync(basePath).isDirectory()) {
    for (const ext of RESOLVE_EXTENSIONS) {
      const idx = path.join(basePath, 'index' + ext);
      if (fs.existsSync(idx) && fs.statSync(idx).isFile()) {
        return idx;
      }
    }
  }
  return null;
}

export function ensureE2ELoader() {
  if (hooksInstalled) return;
  hooksInstalled = true;

  registerHooks({
    resolve(specifier, context, nextResolve) {
      // Allow real @supabase/supabase-js bypass
      if (specifier.includes('real_supabase=1')) {
        return nextResolve(specifier, context);
      }

      // Virtual & native stubs
      if (specifier === 'virtual:pwa-register' || specifier === 'virtual:pwa-register/react') {
        return { shortCircuit: true, url: 'e2e-stub://virtual-pwa-register' };
      }
      if (specifier.startsWith('@tauri-apps/api')) {
        return { shortCircuit: true, url: `e2e-stub://tauri/${encodeURIComponent(specifier)}` };
      }
      if (specifier === '@supabase/supabase-js') {
        return { shortCircuit: true, url: 'e2e-stub://supabase-js' };
      }
      if (specifier === 'sharp') {
        return { shortCircuit: true, url: 'e2e-stub://sharp' };
      }
      if (specifier === '@imgly/background-removal-node') {
        return { shortCircuit: true, url: 'e2e-stub://imgly-bg' };
      }

      // Check asset extensions
      const cleanSpec = specifier.split('?')[0].split('#')[0];
      const ext = path.extname(cleanSpec).toLowerCase();
      if (ASSET_EXTENSIONS.has(ext) && ext !== '.json') {
        return { shortCircuit: true, url: `e2e-stub://asset/${encodeURIComponent(cleanSpec)}` };
      }

      // Resolve relative imports inside project (including extensionless .js/.jsx/.ts/.tsx)
      if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
        const parentUrlObj = new URL(context.parentURL);
        const parentDir = path.dirname(fileURLToPath(parentUrlObj));
        const queryIdx = specifier.indexOf('?');
        const specPath = queryIdx >= 0 ? specifier.slice(0, queryIdx) : specifier;
        const specQuery = queryIdx >= 0 ? specifier.slice(queryIdx) : parentUrlObj.search;

        const absCandidate = path.resolve(parentDir, specPath);
        const resolvedFile = resolveWithExtensions(absCandidate);
        if (resolvedFile) {
          const targetExt = path.extname(resolvedFile).toLowerCase();
          if (ASSET_EXTENSIONS.has(targetExt) && targetExt !== '.json') {
            return { shortCircuit: true, url: `e2e-stub://asset/${encodeURIComponent(resolvedFile)}` };
          }
          return {
            shortCircuit: true,
            url: pathToFileURL(resolvedFile).href + (specQuery || '')
          };
        }
      }

      return nextResolve(specifier, context);
    },

    load(url, context, nextLoad) {
      if (url === 'e2e-stub://virtual-pwa-register') {
        return {
          shortCircuit: true,
          format: 'module',
          source: 'export function registerSW() { return () => {}; } export default { registerSW };'
        };
      }

      if (url.startsWith('e2e-stub://tauri/')) {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export async function invoke(...args) {
              if (globalThis.__E2E_MOCKS__?.tauriInvoke) return globalThis.__E2E_MOCKS__.tauriInvoke(...args);
              return null;
            }
            export async function convertFileSrc(p) { return p; }
            export const isTauri = () => Boolean(globalThis.__E2E_MOCKS__?.isTauri);
          `
        };
      }

      if (url === 'e2e-stub://supabase-js') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realPkg from ${JSON.stringify(REAL_SUPABASE_URL)};
            export function createClient(supabaseUrl, supabaseKey, options) {
              if (globalThis.__E2E_MOCKS__?.createClient) {
                return globalThis.__E2E_MOCKS__.createClient(supabaseUrl, supabaseKey, options);
              }
              return realPkg.createClient(supabaseUrl, supabaseKey, options);
            }
            export default { createClient };
          `
        };
      }

      if (url === 'e2e-stub://sharp') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export default function sharpProxy(...args) {
              const impl = globalThis.__E2E_MOCKS__?.sharp;
              if (typeof impl === 'function') return impl(...args);
              throw new Error('sharp mock not configured on globalThis.__E2E_MOCKS__.sharp');
            }
          `
        };
      }

      if (url === 'e2e-stub://imgly-bg') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export async function removeBackground(...args) {
              const impl = globalThis.__E2E_MOCKS__?.removeBackground;
              if (typeof impl === 'function') return impl(...args);
              throw new Error('@imgly/background-removal-node mock not configured');
            }
          `
        };
      }

      if (url.startsWith('e2e-stub://asset/')) {
        const assetPath = decodeURIComponent(url.slice('e2e-stub://asset/'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `export default ${JSON.stringify(assetPath)};`
        };
      }

      if (url.startsWith('file:')) {
        const fileUrlObj = new URL(url);
        const filePath = fileURLToPath(fileUrlObj);
        const relToRoot = path.relative(PROJECT_ROOT, filePath);
        const insideProject = !relToRoot.startsWith('..') && !path.isAbsolute(relToRoot);
        const inNodeModules = relToRoot.split(path.sep).includes('node_modules');
        const inTests = relToRoot.startsWith('tests' + path.sep);

        if (insideProject && !inNodeModules && !inTests) {
          const ext = path.extname(filePath).toLowerCase();
          if (ext === '.json') {
            const raw = fs.readFileSync(filePath, 'utf8');
            return {
              shortCircuit: true,
              format: 'module',
              source: `export default ${raw};`
            };
          }
          if (['.js', '.jsx', '.ts', '.tsx', '.mjs'].includes(ext)) {
            const raw = fs.readFileSync(filePath, 'utf8');
            const loaderMap = {
              '.js': 'jsx',
              '.jsx': 'jsx',
              '.ts': 'ts',
              '.tsx': 'tsx',
              '.mjs': 'js'
            };
            const transformed = esbuild.transformSync(raw, {
              sourcefile: filePath,
              loader: loaderMap[ext] || 'jsx',
              format: 'esm',
              jsx: 'automatic',
              target: 'node22',
              define: {
                'import.meta.env': 'globalThis.__VITE_ENV__'
              }
            });
            return {
              shortCircuit: true,
              format: 'module',
              source: transformed.code
            };
          }
        }
      }

      return nextLoad(url, context);
    }
  });
}

ensureE2ELoader();

/**
 * Dynamically loads a module relative to PROJECT_ROOT without crashing file discovery
 * if the module does not yet exist or throws during evaluation.
 */
export async function tryLoadModule(relPath, { cacheBust } = {}) {
  ensureE2ELoader();
  const absCandidate = path.resolve(PROJECT_ROOT, relPath);
  const abs = resolveWithExtensions(absCandidate);
  if (!abs) {
    return {
      ok: false,
      missing: true,
      path: absCandidate,
      error: new Error(`Missing module: ${relPath}`)
    };
  }
  try {
    const suffix = cacheBust ? `?e2e=${encodeURIComponent(String(cacheBust))}` : '';
    const mod = await import(pathToFileURL(abs).href + suffix);
    return { ok: true, missing: false, path: abs, mod };
  } catch (error) {
    return { ok: false, missing: false, path: abs, error };
  }
}

export async function requireModule(relPath, opts) {
  const res = await tryLoadModule(relPath, opts);
  assert.ok(res.ok, `Expected module "${relPath}" to load cleanly: ${res.error?.message || res.error}`);
  return res.mod;
}

// ============================================================================
// 2. BROWSER ENVIRONMENT & STORAGE STUBS
// ============================================================================
class MemoryStorage {
  constructor() {
    this._map = new Map();
  }
  get length() {
    return this._map.size;
  }
  key(index) {
    return Array.from(this._map.keys())[index] ?? null;
  }
  getItem(k) {
    const key = String(k);
    return this._map.has(key) ? this._map.get(key) : null;
  }
  setItem(k, v) {
    this._map.set(String(k), String(v));
  }
  removeItem(k) {
    this._map.delete(String(k));
  }
  clear() {
    this._map.clear();
  }
}

let savedDescriptors = null;

function saveGlobalDescriptor(target, prop) {
  return { target, prop, desc: Object.getOwnPropertyDescriptor(target, prop) };
}

function restoreGlobalDescriptors(list) {
  for (const item of list) {
    if (item.desc) {
      Object.defineProperty(item.target, item.prop, item.desc);
    } else {
      delete item.target[item.prop];
    }
  }
}

export function setupBrowserEnv(opts = {}) {
  const {
    online = true,
    env = {
      VITE_SUPABASE_URL: 'https://mock.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'mock-anon-key',
      MODE: 'test',
      DEV: false,
      PROD: true,
    },
    locationHref = 'https://app.dralorenadourado.local/',
    fetchImpl = null,
    clipboardImpl = null,
    confirmResult = true,
    isTauri = false,
    tauriInvoke = null,
    instantTimers = false,
    supabaseMock = null,
  } = opts;

  if (!savedDescriptors) {
    savedDescriptors = [
      saveGlobalDescriptor(globalThis, 'window'),
      saveGlobalDescriptor(globalThis, 'document'),
      saveGlobalDescriptor(globalThis, 'localStorage'),
      saveGlobalDescriptor(globalThis, 'sessionStorage'),
      saveGlobalDescriptor(globalThis, 'location'),
      saveGlobalDescriptor(globalThis, 'history'),
      saveGlobalDescriptor(globalThis, 'alert'),
      saveGlobalDescriptor(globalThis, 'confirm'),
      saveGlobalDescriptor(globalThis, 'open'),
      saveGlobalDescriptor(globalThis, 'print'),
      saveGlobalDescriptor(globalThis, 'scrollTo'),
      saveGlobalDescriptor(globalThis, 'FileReader'),
      saveGlobalDescriptor(globalThis, 'addEventListener'),
      saveGlobalDescriptor(globalThis, 'removeEventListener'),
      saveGlobalDescriptor(globalThis, 'dispatchEvent'),
      saveGlobalDescriptor(globalThis, 'matchMedia'),
      saveGlobalDescriptor(globalThis, 'fetch'),
      saveGlobalDescriptor(globalThis, 'setTimeout'),
      saveGlobalDescriptor(globalThis, 'clearTimeout'),
      saveGlobalDescriptor(globalThis.navigator, 'onLine'),
      saveGlobalDescriptor(globalThis.navigator, 'clipboard'),
      saveGlobalDescriptor(globalThis.URL, 'createObjectURL'),
      saveGlobalDescriptor(globalThis.URL, 'revokeObjectURL'),
    ];
  }

  const localStorage = new MemoryStorage();
  const sessionStorage = new MemoryStorage();

  const spies = {
    alerts: [],
    confirms: [],
    opens: [],
    prints: 0,
    scrollTos: [],
    clipboardWrites: [],
    historyPushCalls: [],
    historyReplaceCalls: [],
    historyBackCalls: 0,
    createdObjectUrls: [],
    revokedObjectUrls: [],
    fetchCalls: [],
    activeTimeouts: new Set(),
  };

  const parsedUrl = new URL(locationHref);
  const locationObj = {
    href: parsedUrl.href,
    origin: parsedUrl.origin,
    protocol: parsedUrl.protocol,
    host: parsedUrl.host,
    hostname: parsedUrl.hostname,
    pathname: parsedUrl.pathname,
    search: parsedUrl.search,
    hash: parsedUrl.hash,
    reloadCalls: 0,
    reload() {
      this.reloadCalls += 1;
    },
    assign(nextUrl) {
      const u = new URL(nextUrl, this.href);
      this.href = u.href;
      this.pathname = u.pathname;
      this.search = u.search;
      this.hash = u.hash;
    }
  };

  const listeners = new Map();
  const addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
  };
  const removeEventListener = (type, fn) => {
    listeners.get(type)?.delete(fn);
  };
  const dispatchEvent = (evtOrType) => {
    const evt = typeof evtOrType === 'string' ? { type: evtOrType } : evtOrType;
    const set = listeners.get(evt.type);
    if (!set) return true;
    for (const fn of Array.from(set)) {
      fn(evt);
    }
    return true;
  };

  const historyStack = [{ state: null, url: locationObj.href }];
  let historyIndex = 0;

  const updateLocationFromUrl = (nextUrl) => {
    if (nextUrl === undefined || nextUrl === null) return;
    const u = new URL(String(nextUrl), locationObj.origin + locationObj.pathname);
    locationObj.href = u.href;
    locationObj.pathname = u.pathname;
    locationObj.search = u.search;
    locationObj.hash = u.hash;
  };

  const historyObj = {
    get length() {
      return historyStack.length;
    },
    get state() {
      return historyStack[historyIndex]?.state ?? null;
    },
    pushState(state, title, url) {
      historyStack.splice(historyIndex + 1);
      historyStack.push({ state, url });
      historyIndex = historyStack.length - 1;
      updateLocationFromUrl(url);
      spies.historyPushCalls.push({ state, title, url });
    },
    replaceState(state, title, url) {
      historyStack[historyIndex] = {
        state,
        url: url !== undefined ? url : historyStack[historyIndex]?.url
      };
      updateLocationFromUrl(url);
      spies.historyReplaceCalls.push({ state, title, url });
    },
    back() {
      spies.historyBackCalls += 1;
      if (historyIndex > 0) {
        historyIndex -= 1;
        updateLocationFromUrl(historyStack[historyIndex]?.url);
        dispatchEvent({ type: 'popstate', state: historyStack[historyIndex]?.state ?? null });
      } else {
        dispatchEvent({ type: 'popstate', state: null });
      }
    }
  };

  let blobCounter = 0;
  URL.createObjectURL = (file) => {
    blobCounter += 1;
    const url = `blob:e2e-mock-${blobCounter}`;
    spies.createdObjectUrls.push({ url, file });
    return url;
  };
  URL.revokeObjectURL = (url) => {
    spies.revokedObjectUrls.push(url);
  };

  class MockFileReader {
    constructor() {
      this.result = null;
      this.error = null;
      this.onload = null;
      this.onerror = null;
      this.onabort = null;
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    _emit(type, payload) {
      const handler = this[`on${type}`];
      if (typeof handler === 'function') handler.call(this, payload);
      const set = this._listeners.get(type);
      if (set) {
        for (const fn of set) fn.call(this, payload);
      }
    }
    readAsDataURL(file) {
      queueMicrotask(() => {
        if (file?.__simulateError || globalThis.__E2E_FILE_READER_MODE__ === 'error') {
          this.error = new Error(file?.__errorMessage || 'Simulated FileReader error');
          this._emit('error', { target: this, error: this.error });
          return;
        }
        if (file?.__simulateAbort || globalThis.__E2E_FILE_READER_MODE__ === 'abort') {
          this._emit('abort', { target: this });
          return;
        }
        this.result = file?.__dataUrl || 'data:image/png;base64,bW9jay1kYXRh';
        this._emit('load', { target: this });
      });
    }
  }

  Object.defineProperty(globalThis.navigator, 'onLine', {
    value: online,
    configurable: true,
    writable: true
  });

  Object.defineProperty(globalThis.navigator, 'clipboard', {
    value: {
      writeText: async (text) => {
        spies.clipboardWrites.push(text);
        if (typeof clipboardImpl === 'function') {
          return clipboardImpl(text);
        }
      }
    },
    configurable: true,
    writable: true
  });

  globalThis.localStorage = localStorage;
  globalThis.sessionStorage = sessionStorage;
  globalThis.location = locationObj;
  globalThis.history = historyObj;
  globalThis.alert = (msg) => { spies.alerts.push(String(msg)); };
  globalThis.confirm = (msg) => {
    spies.confirms.push(String(msg));
    return typeof confirmResult === 'function' ? confirmResult(msg) : Boolean(confirmResult);
  };
  globalThis.open = (url, target) => {
    spies.opens.push({ url: String(url), target });
    return {};
  };
  globalThis.print = () => { spies.prints += 1; };
  globalThis.scrollTo = (x, y) => { spies.scrollTos.push([x, y]); };
  globalThis.FileReader = MockFileReader;
  globalThis.addEventListener = addEventListener;
  globalThis.removeEventListener = removeEventListener;
  globalThis.dispatchEvent = dispatchEvent;
  globalThis.matchMedia = (query) => ({
    matches: false,
    media: String(query || ''),
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return false; },
  });

  globalThis.document = {
    body: {},
    documentElement: {},
    getElementById: () => null,
    querySelector: () => null,
    createElement: (tag) => ({ tagName: tag.toUpperCase(), style: {}, setAttribute() {}, appendChild() {} }),
  };

  if (fetchImpl) {
    globalThis.fetch = async (url, init) => {
      spies.fetchCalls.push({ url: String(url), init });
      return fetchImpl(url, init);
    };
  }

  const origSetTimeout = savedDescriptors.find((d) => d.prop === 'setTimeout')?.desc?.value || globalThis.setTimeout;
  const origClearTimeout = savedDescriptors.find((d) => d.prop === 'clearTimeout')?.desc?.value || globalThis.clearTimeout;

  if (instantTimers) {
    globalThis.setTimeout = (fn, ms, ...args) => {
      const id = origSetTimeout(() => {
        spies.activeTimeouts.delete(id);
        fn(...args);
      }, 0);
      spies.activeTimeouts.add(id);
      return id;
    };
    globalThis.clearTimeout = (id) => {
      spies.activeTimeouts.delete(id);
      return origClearTimeout(id);
    };
  } else {
    globalThis.setTimeout = (fn, ms, ...args) => {
      const id = origSetTimeout(() => {
        spies.activeTimeouts.delete(id);
        fn(...args);
      }, ms);
      spies.activeTimeouts.add(id);
      return id;
    };
    globalThis.clearTimeout = (id) => {
      spies.activeTimeouts.delete(id);
      return origClearTimeout(id);
    };
  }

  const defaultMockClient = env?.VITE_SUPABASE_URL === 'https://mock.supabase.co' && !opts.useRealSupabaseClient
    ? createMockSupabase()
    : null;
  const activeClient = supabaseMock || defaultMockClient;

  globalThis.window = globalThis;
  globalThis.__VITE_ENV__ = { ...env };
  globalThis.__E2E_FILE_READER_MODE__ = null;
  globalThis.__E2E_MOCKS__ = {
    ...(globalThis.__E2E_MOCKS__ || {}),
    isTauri,
    tauriInvoke,
    createClient: activeClient ? () => activeClient : undefined,
  };

  return {
    spies,
    localStorage,
    sessionStorage,
    history: historyObj,
    location: locationObj,
    setOnline(val) {
      Object.defineProperty(globalThis.navigator, 'onLine', {
        value: Boolean(val),
        configurable: true,
        writable: true
      });
      dispatchEvent({ type: val ? 'online' : 'offline' });
    },
    setClipboardImpl(fn) {
      Object.defineProperty(globalThis.navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            spies.clipboardWrites.push(text);
            return fn(text);
          }
        },
        configurable: true,
        writable: true
      });
    },
    triggerPopstate(state = null) {
      dispatchEvent({ type: 'popstate', state });
    },
    triggerKeydown(key) {
      dispatchEvent({ type: 'keydown', key, preventDefault() {} });
    },
    getListenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
    cleanupTimers() {
      for (const id of Array.from(spies.activeTimeouts)) {
        origClearTimeout(id);
        spies.activeTimeouts.delete(id);
      }
    }
  };
}

export function resetBrowserEnv() {
  if (savedDescriptors) {
    const origClear = savedDescriptors.find((d) => d.prop === 'clearTimeout')?.desc?.value;
    if (origClear && globalThis.window?.clearTimeout) {
      // Nothing extra needed beyond restoring descriptors
    }
    restoreGlobalDescriptors(savedDescriptors);
    savedDescriptors = null;
  }
  globalThis.__E2E_FILE_READER_MODE__ = null;
  globalThis.__E2E_MOCKS__ = {};
  globalThis.__VITE_ENV__ = {
    VITE_SUPABASE_URL: '',
    VITE_SUPABASE_ANON_KEY: '',
    MODE: 'test',
    DEV: false,
    PROD: true,
  };
}

// ============================================================================
// 3. MOCK SUPABASE BUILDER
// ============================================================================
export function makeMockJwt(expUnixSeconds, extra = {}) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ exp: expUnixSeconds, ...extra })).toString('base64url');
  return `${header}.${payload}.mock-sig`;
}

function projectSelectColumns(row, selectStr, tables) {
  if (!row || typeof row !== 'object') return row;
  const copy = { ...row };
  // Detect relation joins like pacientes(nome, telefone)
  const joinMatches = String(selectStr || '*').matchAll(/(\w+)\(([^)]+)\)/g);
  for (const m of joinMatches) {
    const relTable = m[1];
    const cols = m[2].split(',').map((c) => c.trim()).filter(Boolean);
    const fkKey = relTable.endsWith('s') ? `${relTable.slice(0, -1)}_id` : `${relTable}_id`;
    const fkVal = row[fkKey];
    const relRows = tables[relTable] || [];
    const found = relRows.find((r) => r.id === fkVal);
    if (found) {
      const projected = {};
      for (const col of cols) {
        if (col === '*') {
          Object.assign(projected, found);
        } else {
          projected[col] = found[col];
        }
      }
      copy[relTable] = projected;
    } else if (!(relTable in copy)) {
      copy[relTable] = null;
    }
  }
  return copy;
}

export function createMockSupabase(config = {}) {
  const tables = {};
  for (const [k, v] of Object.entries(config.tables || {})) {
    tables[k] = Array.isArray(v) ? v.map((r) => ({ ...r })) : [];
  }

  const storageFiles = new Map(Object.entries(config.storageFiles || {}));
  const calls = {
    from: [],
    rpc: [],
    storage: [],
  };

  let idCounter = 1;

  function applyFilters(rows, filters) {
    return rows.filter((row) => {
      for (const f of filters) {
        const val = row[f.col];
        if (f.op === 'eq' && val !== f.val) return false;
        if (f.op === 'neq' && val === f.val) return false;
        if (f.op === 'in' && (!Array.isArray(f.val) || !f.val.includes(val))) return false;
        if (f.op === 'gte' && !(val >= f.val)) return false;
        if (f.op === 'lte' && !(val <= f.val)) return false;
        if (f.op === 'gt' && !(val > f.val)) return false;
        if (f.op === 'lt' && !(val < f.val)) return false;
        if (f.op === 'ilike') {
          const pat = String(f.val).replace(/%/g, '');
          if (!String(val || '').toLowerCase().includes(pat.toLowerCase())) return false;
        }
        if (f.op === 'is' && val !== f.val) return false;
      }
      return true;
    });
  }

  const client = {
    tables,
    storageFiles,
    calls,

    from(table) {
      const ctx = {
        table,
        action: 'select',
        selectColumns: '*',
        payload: null,
        filters: [],
        orders: [],
        limitVal: null,
        singleMode: null,
      };

      const execute = async () => {
        calls.from.push({
          table: ctx.table,
          action: ctx.action,
          selectColumns: ctx.selectColumns,
          payload: ctx.payload,
          filters: [...ctx.filters],
          orders: [...ctx.orders],
          limitVal: ctx.limitVal,
          singleMode: ctx.singleMode,
        });

        if (typeof config.onFrom === 'function') {
          const override = await config.onFrom(ctx, { tables, calls });
          if (override !== undefined) return override;
        }
        if (typeof config.fromHandlers?.[table] === 'function') {
          const override = await config.fromHandlers[table](ctx, { tables, calls });
          if (override !== undefined) return override;
        }

        if (!tables[table]) tables[table] = [];

        if (ctx.action === 'insert') {
          const rows = Array.isArray(ctx.payload) ? ctx.payload : [ctx.payload];
          const inserted = rows.map((r) => {
            const row = {
              id: r.id || `mock-${table}-${idCounter++}`,
              created_at: r.created_at || new Date().toISOString(),
              ...r,
            };
            tables[table].push(row);
            return projectSelectColumns(row, ctx.selectColumns, tables);
          });
          if (ctx.singleMode === 'single') return { data: inserted[0] ?? null, error: null };
          if (ctx.singleMode === 'maybeSingle') return { data: inserted[0] ?? null, error: null };
          return { data: inserted, error: null };
        }

        if (ctx.action === 'upsert') {
          const rows = Array.isArray(ctx.payload) ? ctx.payload : [ctx.payload];
          const resultRows = [];
          for (const r of rows) {
            const idx = tables[table].findIndex((existing) => existing.id === r.id);
            if (idx >= 0) {
              tables[table][idx] = { ...tables[table][idx], ...r };
              resultRows.push(projectSelectColumns(tables[table][idx], ctx.selectColumns, tables));
            } else {
              const row = { id: r.id || `mock-${table}-${idCounter++}`, ...r };
              tables[table].push(row);
              resultRows.push(projectSelectColumns(row, ctx.selectColumns, tables));
            }
          }
          if (ctx.singleMode === 'single') {
            if (resultRows.length === 0) return { data: null, error: { message: 'No rows found', code: 'PGRST116' } };
            return { data: resultRows[0], error: null };
          }
          if (ctx.singleMode === 'maybeSingle') {
            return { data: resultRows[0] ?? null, error: null };
          }
          return { data: resultRows, error: null };
        }

        if (ctx.action === 'update') {
          const updated = [];
          tables[table] = tables[table].map((row) => {
            if (applyFilters([row], ctx.filters).length > 0) {
              const next = { ...row, ...ctx.payload };
              updated.push(projectSelectColumns(next, ctx.selectColumns, tables));
              return next;
            }
            return row;
          });
          if (ctx.singleMode === 'single') {
            if (updated.length === 0) return { data: null, error: { message: 'No rows found', code: 'PGRST116' } };
            return { data: updated[0], error: null };
          }
          if (ctx.singleMode === 'maybeSingle') {
            return { data: updated[0] ?? null, error: null };
          }
          return { data: updated, error: null };
        }

        if (ctx.action === 'delete') {
          const kept = [];
          const removed = [];
          for (const row of tables[table]) {
            if (applyFilters([row], ctx.filters).length > 0) removed.push(row);
            else kept.push(row);
          }
          tables[table] = kept;
          return { data: removed, error: null };
        }

        // SELECT
        let res = applyFilters(tables[table], ctx.filters);
        for (let i = ctx.orders.length - 1; i >= 0; i--) {
          const { col, ascending } = ctx.orders[i];
          res = [...res].sort((a, b) => {
            const av = a[col] ?? '';
            const bv = b[col] ?? '';
            if (av < bv) return ascending ? -1 : 1;
            if (av > bv) return ascending ? 1 : -1;
            return 0;
          });
        }
        if (ctx.limitVal !== null) {
          res = res.slice(0, ctx.limitVal);
        }
        res = res.map((r) => projectSelectColumns(r, ctx.selectColumns, tables));

        if (ctx.singleMode === 'single') {
          if (res.length === 0) return { data: null, error: { message: 'No rows found', code: 'PGRST116' } };
          return { data: res[0], error: null };
        }
        if (ctx.singleMode === 'maybeSingle') {
          return { data: res[0] ?? null, error: null };
        }
        return { data: res, error: null };
      };

      const builder = {
        select(cols = '*') {
          if (ctx.action === 'select') ctx.action = 'select';
          ctx.selectColumns = cols;
          return builder;
        },
        insert(payload) {
          ctx.action = 'insert';
          ctx.payload = payload;
          return builder;
        },
        update(payload) {
          ctx.action = 'update';
          ctx.payload = payload;
          return builder;
        },
        upsert(payload) {
          ctx.action = 'upsert';
          ctx.payload = payload;
          return builder;
        },
        delete() {
          ctx.action = 'delete';
          return builder;
        },
        eq(col, val) { ctx.filters.push({ op: 'eq', col, val }); return builder; },
        neq(col, val) { ctx.filters.push({ op: 'neq', col, val }); return builder; },
        in(col, val) { ctx.filters.push({ op: 'in', col, val }); return builder; },
        ilike(col, val) { ctx.filters.push({ op: 'ilike', col, val }); return builder; },
        gte(col, val) { ctx.filters.push({ op: 'gte', col, val }); return builder; },
        lte(col, val) { ctx.filters.push({ op: 'lte', col, val }); return builder; },
        gt(col, val) { ctx.filters.push({ op: 'gt', col, val }); return builder; },
        lt(col, val) { ctx.filters.push({ op: 'lt', col, val }); return builder; },
        is(col, val) { ctx.filters.push({ op: 'is', col, val }); return builder; },
        order(col, { ascending = true } = {}) { ctx.orders.push({ col, ascending }); return builder; },
        limit(n) { ctx.limitVal = n; return builder; },
        range() { return builder; },
        single() { ctx.singleMode = 'single'; return builder; },
        maybeSingle() { ctx.singleMode = 'maybeSingle'; return builder; },
        then(onFulfilled, onRejected) {
          return execute().then(onFulfilled, onRejected);
        }
      };

      return builder;
    },

    async rpc(name, params = {}) {
      calls.rpc.push({ name, params });
      if (typeof config.rpcHandlers?.[name] === 'function') {
        return config.rpcHandlers[name](params, { tables, calls });
      }
      if (typeof config.onRpc === 'function') {
        return config.onRpc(name, params, { tables, calls });
      }
      return { data: null, error: null };
    },

    storage: {
      from(bucket) {
        return {
          async upload(filePath, file, options) {
            calls.storage.push({ op: 'upload', bucket, path: filePath, file, options });
            if (typeof config.storageHandlers?.upload === 'function') {
              return config.storageHandlers.upload(bucket, filePath, file, options);
            }
            storageFiles.set(`${bucket}/${filePath}`, file);
            return { data: { path: filePath }, error: null };
          },
          async createSignedUrl(filePath, expiresIn = 3600) {
            calls.storage.push({ op: 'createSignedUrl', bucket, path: filePath, expiresIn });
            if (typeof config.storageHandlers?.createSignedUrl === 'function') {
              return config.storageHandlers.createSignedUrl(bucket, filePath, expiresIn);
            }
            const token = makeMockJwt(Math.floor(Date.now() / 1000) + expiresIn, { path: filePath });
            return {
              data: {
                signedUrl: `https://mock.supabase.co/storage/v1/object/sign/${bucket}/${filePath}?token=${token}`
              },
              error: null
            };
          },
          getPublicUrl(filePath) {
            calls.storage.push({ op: 'getPublicUrl', bucket, path: filePath });
            if (typeof config.storageHandlers?.getPublicUrl === 'function') {
              return config.storageHandlers.getPublicUrl(bucket, filePath);
            }
            return {
              data: {
                publicUrl: `https://mock.supabase.co/storage/v1/object/public/${bucket}/${filePath}`
              }
            };
          },
          async remove(paths) {
            calls.storage.push({ op: 'remove', bucket, paths });
            if (typeof config.storageHandlers?.remove === 'function') {
              return config.storageHandlers.remove(bucket, paths);
            }
            for (const p of paths || []) {
              storageFiles.delete(`${bucket}/${p}`);
            }
            return { data: paths, error: null };
          }
        };
      }
    }
  };

  return client;
}

function normalizarTelefoneBrMock(raw) {
  let digits = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2).replace(/^0+/, '');
  }
  return digits;
}

export function createPatientRpcHandlers(overrides = {}) {
  return {
    cadastrar_paciente: ({ p_nome, p_telefone, p_codigo_acesso, p_cpf = null }, { tables }) => {
      if (!tables.pacientes) tables.pacientes = [];
      const nome = String(p_nome || '').trim();
      const tel = String(p_telefone || '').trim();
      const telDigits = normalizarTelefoneBrMock(tel);
      const codigo = String(p_codigo_acesso || '').trim();
      const cpfRaw = String(p_cpf || '').trim();
      const cpfDigits = cpfRaw.replace(/\D/g, '');

      if (nome.length < 2) {
        return { data: { ok: false, sucesso: false, bloqueado: false, segundos_restantes: 0, erro: 'Informe um nome válido.' }, error: null };
      }
      if (telDigits.length < 10) {
        return { data: { ok: false, sucesso: false, bloqueado: false, segundos_restantes: 0, erro: 'Informe um telefone válido com DDD.' }, error: null };
      }
      if (codigo.length < 4 || codigo.length > 6) {
        return { data: { ok: false, sucesso: false, bloqueado: false, segundos_restantes: 0, erro: 'O código de acesso deve ter entre 4 e 6 caracteres.' }, error: null };
      }
      if (cpfDigits.length > 0 && cpfDigits.length !== 11) {
        return { data: { ok: false, sucesso: false, bloqueado: false, segundos_restantes: 0, erro: 'CPF inválido.' }, error: null };
      }

      const existente = tables.pacientes.find((p) => {
        const pTel = normalizarTelefoneBrMock(p.telefone);
        const pCpf = String(p.cpf || '').replace(/\D/g, '');
        return (pTel && pTel === telDigits) || (cpfDigits.length === 11 && pCpf === cpfDigits);
      });
      if (existente) {
        return {
          data: {
            ok: false,
            sucesso: false,
            conflito: true,
            bloqueado: false,
            segundos_restantes: 0,
            erro: 'Já existe um cadastro com estes dados. Utilize seu código de acesso ou solicite o reenvio do PIN.',
          },
          error: null,
        };
      }

      const novo = {
        id: `mock-pacientes-${tables.pacientes.length + 1}`,
        nome,
        telefone: tel,
        cpf: cpfRaw || null,
        codigo_acesso: codigo,
        observacoes: null,
        anamnese: null,
        created_at: new Date().toISOString(),
      };
      tables.pacientes.push(novo);
      return {
        data: { ok: true, sucesso: true, bloqueado: false, segundos_restantes: 0, paciente: { ...novo } },
        error: null,
      };
    },

    solicitar_consulta_paciente: ({ p_paciente_id, p_data, p_horario, p_procedimento, p_observacoes = '', p_duracao_minutos = 60 }, { tables }) => {
      if (!tables.consultas) tables.consultas = [];
      const proc = String(p_procedimento || '').trim();
      if (!p_data || !p_horario || !proc) {
        return { data: null, error: { message: 'Data, horário e procedimento são obrigatórios.', code: '22023' } };
      }
      const row = {
        id: `mock-consultas-${tables.consultas.length + 1}`,
        paciente_id: p_paciente_id,
        data: p_data,
        horario: p_horario,
        duracao_minutos: Number(p_duracao_minutos) || 60,
        procedimento: proc,
        status: 'Solicitado',
        observacoes: String(p_observacoes || '').trim() || null,
        created_at: new Date().toISOString(),
      };
      tables.consultas.push(row);
      return { data: [row], error: null };
    },

    obter_consultas_paciente: ({ p_paciente_id }, { tables }) => {
      const rows = (tables.consultas || [])
        .filter((c) => c.paciente_id === p_paciente_id)
        .sort((a, b) => String(a.data || '').localeCompare(String(b.data || '')) || String(a.horario || '').localeCompare(String(b.horario || '')));
      return { data: rows.map((r) => ({ ...r })), error: null };
    },

    obter_midias_paciente: ({ p_paciente_id }, { tables }) => {
      const rows = (tables.prontuario_midias || [])
        .filter((m) => m.paciente_id === p_paciente_id)
        .sort((a, b) => String(b.data_registro || '').localeCompare(String(a.data_registro || '')));
      return { data: rows.map((r) => ({ ...r })), error: null };
    },

    obter_anamnese_paciente: ({ p_paciente_id }, { tables }) => {
      const pac = (tables.pacientes || []).find((p) => p.id === p_paciente_id);
      if (pac?.anamnese) return { data: pac.anamnese, error: null };
      const cont = (tables.conteudos || []).find((c) => c.categoria === 'Anamnese_Paciente' && c.resumo === String(p_paciente_id));
      if (cont?.corpo) {
        try { return { data: JSON.parse(cont.corpo), error: null }; } catch {}
      }
      return { data: null, error: null };
    },

    ...overrides,
  };
}

// ============================================================================
// 4. INTERACTIVE REACT 18 HARNESS + STATIC HTML RENDERER
// ============================================================================
export function renderComponentToHtml(Component, props = {}) {
  return renderToStaticMarkup(React.createElement(Component, props));
}

const REACT_FRAGMENT = Symbol.for('react.fragment');
const REACT_FORWARD_REF = Symbol.for('react.forward_ref');
const REACT_MEMO = Symbol.for('react.memo');
const REACT_LAZY = Symbol.for('react.lazy');
const REACT_PROVIDER = Symbol.for('react.provider');
const REACT_SUSPENSE = Symbol.for('react.suspense');

function depsEqual(prevDeps, nextDeps) {
  if (!prevDeps || !nextDeps || prevDeps.length !== nextDeps.length) return false;
  for (let i = 0; i < prevDeps.length; i++) {
    if (!Object.is(prevDeps[i], nextDeps[i])) return false;
  }
  return true;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function nodeToText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join('');
  if (typeof node === 'object') {
    if (node.children) return node.children.map(nodeToText).join(' ');
    if (node.props?.children) return nodeToText(node.props.children);
  }
  return '';
}

function nodeToHtml(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return escapeHtml(node);
  if (Array.isArray(node)) return node.map(nodeToHtml).join('');
  if (node.type === REACT_FRAGMENT || node.type === 'fragment') {
    return (node.children || []).map(nodeToHtml).join('');
  }
  if (typeof node.type === 'string') {
    const attrs = [];
    for (const [k, v] of Object.entries(node.props || {})) {
      if (k === 'children' || k === 'key' || k === 'ref' || k === 'dangerouslySetInnerHTML') continue;
      if (typeof v === 'function' || v === undefined || v === null) continue;
      const attrName = k === 'className' ? 'class' : k === 'htmlFor' ? 'for' : k;
      if (typeof v === 'boolean') {
        if (v) attrs.push(attrName);
      } else if (typeof v === 'object') {
        if (k === 'style') {
          const css = Object.entries(v).map(([sk, sv]) => `${sk}:${sv}`).join(';');
          attrs.push(`style="${escapeHtml(css)}"`);
        }
      } else {
        attrs.push(`${attrName}="${escapeHtml(v)}"`);
      }
    }
    const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';
    const inner = node.props?.dangerouslySetInnerHTML?.__html
      ?? (node.children || []).map(nodeToHtml).join('');
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'source']);
    if (voidTags.has(node.type)) {
      return `<${node.type}${attrStr} />`;
    }
    return `<${node.type}${attrStr}>${inner}</${node.type}>`;
  }
  return (node.children || []).map(nodeToHtml).join('');
}

/**
 * Interactive stateful React 18 mount harness using ReactCurrentDispatcher.
 * Supports useState, useEffect, useCallback, useMemo, useRef, useReducer,
 * forwardRef, memo, lazy, class ErrorBoundary, rerender, click/change/submit, and unmount.
 */
export async function mountComponent(Component, initialProps = {}) {
  const internals = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  const dispatcherSlot = internals.ReactCurrentDispatcher;

  let currentProps = { ...initialProps };
  const instances = new Map();
  let pendingEffects = [];
  let pendingSuspenseThenables = new Set();
  const settledSuspenseThenables = new WeakSet();
  let renderedTree = null;
  let idSeq = 0;

  function trackSuspenseThenable(thenable) {
    pendingSuspenseThenables.add(thenable);
    if (thenable && typeof thenable.then === 'function') {
      Promise.resolve(thenable).then(
        () => settledSuspenseThenables.add(thenable),
        () => settledSuspenseThenables.add(thenable)
      );
    }
  }

  function getInstance(pathKey, type) {
    let inst = instances.get(pathKey);
    if (!inst || inst.type !== type) {
      if (inst) cleanupInstance(inst);
      inst = {
        pathKey,
        type,
        hooks: [],
        effectCleanups: new Map(),
        classInstance: null,
        errorState: null,
      };
      instances.set(pathKey, inst);
    }
    return inst;
  }

  function cleanupInstance(inst) {
    for (const cleanup of inst.effectCleanups.values()) {
      if (typeof cleanup === 'function') {
        try { cleanup(); } catch {}
      }
    }
    inst.effectCleanups.clear();
  }

  function runWithHookDispatcher(inst, fn) {
    let hookIdx = 0;
    const dispatcher = {
      useState(initial) {
        const i = hookIdx++;
        if (i >= inst.hooks.length) {
          const val = typeof initial === 'function' ? initial() : initial;
          inst.hooks.push({ kind: 'state', value: val });
        }
        const slot = inst.hooks[i];
        const setter = (next) => {
          slot.value = typeof next === 'function' ? next(slot.value) : next;
        };
        return [slot.value, setter];
      },
      useReducer(reducer, initialArg, init) {
        const i = hookIdx++;
        if (i >= inst.hooks.length) {
          const val = init ? init(initialArg) : initialArg;
          inst.hooks.push({ kind: 'reducer', value: val });
        }
        const slot = inst.hooks[i];
        const dispatch = (action) => {
          slot.value = reducer(slot.value, action);
        };
        return [slot.value, dispatch];
      },
      useRef(initial) {
        const i = hookIdx++;
        if (i >= inst.hooks.length) {
          inst.hooks.push({ kind: 'ref', value: { current: initial } });
        }
        return inst.hooks[i].value;
      },
      useMemo(factory, deps) {
        const i = hookIdx++;
        if (i >= inst.hooks.length) {
          inst.hooks.push({ kind: 'memo', value: factory(), deps });
        } else {
          const slot = inst.hooks[i];
          if (!deps || !depsEqual(slot.deps, deps)) {
            slot.value = factory();
            slot.deps = deps;
          }
        }
        return inst.hooks[i].value;
      },
      useCallback(fnArg, deps) {
        const i = hookIdx++;
        if (i >= inst.hooks.length) {
          inst.hooks.push({ kind: 'callback', value: fnArg, deps });
        } else {
          const slot = inst.hooks[i];
          if (!deps || !depsEqual(slot.deps, deps)) {
            slot.value = fnArg;
            slot.deps = deps;
          }
        }
        return inst.hooks[i].value;
      },
      useEffect(create, deps) {
        const i = hookIdx++;
        const prev = inst.hooks[i];
        const shouldRun = !prev || !deps || !depsEqual(prev.deps, deps);
        inst.hooks[i] = { kind: 'effect', deps };
        if (shouldRun) {
          pendingEffects.push({ inst, hookIdx: i, create });
        }
      },
      useLayoutEffect(create, deps) {
        const i = hookIdx++;
        const prev = inst.hooks[i];
        const shouldRun = !prev || !deps || !depsEqual(prev.deps, deps);
        inst.hooks[i] = { kind: 'effect', deps };
        if (shouldRun) {
          pendingEffects.push({ inst, hookIdx: i, create });
        }
      },
      useContext(ctx) {
        return ctx?._currentValue;
      },
      useId() {
        const i = hookIdx++;
        if (i >= inst.hooks.length) {
          inst.hooks.push({ kind: 'id', value: `:e2e-${++idSeq}:` });
        }
        return inst.hooks[i].value;
      },
      useImperativeHandle(ref, create) {
        if (typeof ref === 'function') ref(create());
        else if (ref) ref.current = create();
      },
      useDebugValue() {},
      useTransition() { return [false, (fnArg) => fnArg()]; },
      useDeferredValue(v) { return v; },
      useSyncExternalStore(_, getSnapshot) { return getSnapshot(); },
    };

    const prevDispatcher = dispatcherSlot.current;
    dispatcherSlot.current = dispatcher;
    try {
      return fn();
    } finally {
      dispatcherSlot.current = prevDispatcher;
    }
  }

  function renderNode(el, pathKey, activeKeys) {
    if (el === null || el === undefined || typeof el === 'boolean') return null;
    if (typeof el === 'string' || typeof el === 'number') return String(el);
    if (Array.isArray(el)) {
      return el.map((child, idx) => renderNode(child, `${pathKey}[${idx}]`, activeKeys)).flat();
    }
    if (!React.isValidElement(el)) return null;

    const keySuffix = el.key != null ? `#${String(el.key)}` : '';
    const nodeKey = `${pathKey}${keySuffix}`;
    let { type, props } = el;

    if (type === REACT_FRAGMENT || type === REACT_PROVIDER) {
      const children = props?.children;
      const renderedChildren = Array.isArray(children)
        ? children.map((c, i) => renderNode(c, `${nodeKey}.${i}`, activeKeys))
        : children !== undefined
          ? [renderNode(children, `${nodeKey}.0`, activeKeys)]
          : [];
      return { type: REACT_FRAGMENT, props: props || {}, children: renderedChildren.flat().filter((x) => x !== null) };
    }

    if (type === REACT_SUSPENSE) {
      const children = props?.children;
      try {
        const renderedChildren = Array.isArray(children)
          ? children.map((c, i) => renderNode(c, `${nodeKey}.${i}`, activeKeys))
          : children !== undefined
            ? [renderNode(children, `${nodeKey}.0`, activeKeys)]
            : [];
        return { type: REACT_FRAGMENT, props: props || {}, children: renderedChildren.flat().filter((x) => x !== null) };
      } catch (err) {
        if (err && typeof err.then === 'function') {
          trackSuspenseThenable(err);
          return renderNode(props?.fallback ?? null, `${nodeKey}.fallback`, activeKeys);
        }
        throw err;
      }
    }

    if (type && typeof type === 'object') {
      if (type.$$typeof === REACT_MEMO) {
        return renderNode(React.createElement(type.type, props), nodeKey, activeKeys);
      }
      if (type.$$typeof === REACT_FORWARD_REF) {
        activeKeys.add(nodeKey);
        const inst = getInstance(nodeKey, type);
        const out = runWithHookDispatcher(inst, () => type.render(props, el.ref ?? null));
        return renderNode(out, `${nodeKey}.fwd`, activeKeys);
      }
      if (type.$$typeof === REACT_LAZY) {
        const resolved = type._init(type._payload);
        return renderNode(React.createElement(resolved, props), `${nodeKey}.lazy`, activeKeys);
      }
    }

    if (typeof type === 'string') {
      const children = props?.children;
      const renderedChildren = Array.isArray(children)
        ? children.map((c, i) => renderNode(c, `${nodeKey}.${i}`, activeKeys))
        : children !== undefined
          ? [renderNode(children, `${nodeKey}.0`, activeKeys)]
          : [];
      return {
        type,
        props: props || {},
        children: renderedChildren.flat().filter((x) => x !== null && x !== undefined)
      };
    }

    // Class Component (e.g. ErrorBoundary)
    if (typeof type === 'function' && type.prototype?.isReactComponent) {
      activeKeys.add(nodeKey);
      const inst = getInstance(nodeKey, type);
      if (!inst.classInstance) {
        inst.classInstance = new type(props);
        inst.classInstance.setState = (updater) => {
          const partial = typeof updater === 'function'
            ? updater(inst.classInstance.state, inst.classInstance.props)
            : updater;
          inst.classInstance.state = { ...inst.classInstance.state, ...partial };
        };
      }
      inst.classInstance.props = props;
      try {
        const out = inst.classInstance.render();
        const child = renderNode(out, `${nodeKey}.cls`, activeKeys);
        return child;
      } catch (err) {
        if (err && typeof err.then === 'function') {
          throw err;
        }
        if (typeof type.getDerivedStateFromError === 'function') {
          const derived = type.getDerivedStateFromError(err);
          inst.classInstance.state = { ...inst.classInstance.state, ...derived };
          if (typeof inst.classInstance.componentDidCatch === 'function') {
            inst.classInstance.componentDidCatch(err, { componentStack: '' });
          }
          const retryOut = inst.classInstance.render();
          return renderNode(retryOut, `${nodeKey}.clsErr`, activeKeys);
        }
        throw err;
      }
    }

    // Function Component
    if (typeof type === 'function') {
      activeKeys.add(nodeKey);
      const inst = getInstance(nodeKey, type);
      const out = runWithHookDispatcher(inst, () => type(props));
      return renderNode(out, `${nodeKey}.fn`, activeKeys);
    }

    return null;
  }

  function renderOnce() {
    const activeKeys = new Set();
    pendingEffects = [];
    pendingSuspenseThenables = new Set();

    // Support React.lazy suspension by retrying after promise resolves
    const attempt = () => renderNode(React.createElement(Component, currentProps), 'root', activeKeys);
    renderedTree = attempt();

    // Clean up unmounted instances
    for (const [k, inst] of Array.from(instances.entries())) {
      if (!activeKeys.has(k)) {
        cleanupInstance(inst);
        instances.delete(k);
      }
    }

    const effectsToRun = pendingEffects;
    pendingEffects = [];
    for (const eff of effectsToRun) {
      const prevCleanup = eff.inst.effectCleanups.get(eff.hookIdx);
      if (typeof prevCleanup === 'function') {
        try { prevCleanup(); } catch {}
      }
      const nextCleanup = eff.create();
      if (typeof nextCleanup === 'function') {
        eff.inst.effectCleanups.set(eff.hookIdx, nextCleanup);
      } else {
        eff.inst.effectCleanups.delete(eff.hookIdx);
      }
    }
  }

  async function renderSettledOnce() {
    for (let attemptIdx = 0; attemptIdx < 8; attemptIdx++) {
      try {
        renderOnce();
        return;
      } catch (err) {
        if (err && typeof err.then === 'function') {
          let timedOut = false;
          await Promise.race([
            Promise.resolve(err).catch(() => {}),
            new Promise((r) => setTimeout(() => { timedOut = true; r(); }, 1500)),
          ]);
          if (timedOut) throw err;
          continue;
        }
        throw err;
      }
    }
    renderOnce();
  }

  async function flushAsync(rounds = 6) {
    for (let i = 0; i < rounds; i++) {
      if (pendingSuspenseThenables.size > 0) {
        const pending = Array.from(pendingSuspenseThenables).filter(
          (t) => !settledSuspenseThenables.has(t)
        );
        let timedOut = false;
        if (pending.length > 0) {
          await Promise.race([
            Promise.allSettled(pending.map((t) => Promise.resolve(t))),
            new Promise((r) => setTimeout(() => { timedOut = true; r(); }, 1500)),
          ]);
        }
        await new Promise((r) => setImmediate(r));
        const anySettled = pending.some((t) => settledSuspenseThenables.has(t));
        await renderSettledOnce();
        if (timedOut && !anySettled) {
          break;
        }
        continue;
      }
      // Allow lazy promises / microtasks / async effects to settle
      await new Promise((r) => setImmediate(r));
      await renderSettledOnce();
    }
  }

  // Initial mount with React.lazy / Suspense handling
  await renderSettledOnce();
  await flushAsync(4);

  function findAll(predicate, node = renderedTree, acc = []) {
    if (!node || typeof node !== 'object') return acc;
    if (Array.isArray(node)) {
      for (const item of node) findAll(predicate, item, acc);
      return acc;
    }
    if (predicate(node)) acc.push(node);
    if (Array.isArray(node.children)) {
      for (const c of node.children) findAll(predicate, c, acc);
    }
    return acc;
  }

  const api = {
    get tree() { return renderedTree; },
    html() { return nodeToHtml(renderedTree); },
    text() { return nodeToText(renderedTree).replace(/\s+/g, ' ').trim(); },
    findAll,
    findOne(predicate) { return findAll(predicate)[0] || null; },
    findByType(tag) { return findAll((n) => n.type === tag); },
    findByText(textOrRegex, tag = null) {
      return findAll((n) => {
        if (tag && n.type !== tag) return false;
        const txt = nodeToText(n).replace(/\s+/g, ' ').trim();
        return textOrRegex instanceof RegExp ? textOrRegex.test(txt) : txt.includes(textOrRegex);
      });
    },
    findButton(textOrRegex) {
      return api.findByText(textOrRegex, 'button')[0] || null;
    },
    findInputByPlaceholder(placeholder) {
      return findAll((n) => n.type === 'input' && String(n.props?.placeholder || '').includes(placeholder))[0] || null;
    },
    async click(node) {
      assert.ok(node, 'Cannot click null node');
      const res = node.props?.onClick?.({
        preventDefault() {},
        stopPropagation() {},
        target: node.props || {},
        currentTarget: node.props || {}
      });
      if (res && typeof res.then === 'function') await res;
      await renderSettledOnce();
      await flushAsync(6);
    },
    async change(node, value, extra = {}) {
      assert.ok(node, 'Cannot change null node');
      const target = {
        value,
        checked: Boolean(value),
        files: extra.files || [],
        ...(extra.target || {})
      };
      const res = node.props?.onChange?.({
        preventDefault() {},
        stopPropagation() {},
        target,
        currentTarget: target
      });
      if (res && typeof res.then === 'function') await res;
      await renderSettledOnce();
      await flushAsync(2);
    },
    async submit(formNode) {
      assert.ok(formNode, 'Cannot submit null form');
      const res = formNode.props?.onSubmit?.({
        preventDefault() {},
        stopPropagation() {},
        target: formNode.props || {},
      });
      if (res && typeof res.then === 'function') await res;
      await renderSettledOnce();
      await flushAsync(4);
    },
    async rerender(nextProps) {
      currentProps = { ...nextProps };
      await renderSettledOnce();
      await flushAsync(4);
    },
    async flush() {
      await renderSettledOnce();
      await flushAsync(4);
    },
    unmount() {
      for (const inst of instances.values()) {
        cleanupInstance(inst);
      }
      instances.clear();
    }
  };

  return api;
}

// ============================================================================
// 5. AST METRICS, DUPLICATION DETECTION, SQL PARSER & CLI RUNNER
// ============================================================================
export function collectProjectCodeFiles({ includeRootScripts = true } = {}) {
  const files = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['node_modules', 'dist', 'dev-dist', '.git', 'target'].includes(entry.name)) continue;
        walk(full);
      } else if (entry.isFile()) {
        if (/\.(js|jsx|ts|tsx|mjs)$/i.test(entry.name)) {
          files.push(full);
        }
      }
    }
  }
  walk(SRC_DIR);
  if (fs.existsSync(path.join(PROJECT_ROOT, 'scripts'))) {
    walk(path.join(PROJECT_ROOT, 'scripts'));
  }
  if (includeRootScripts) {
    for (const name of ['build-brand-icons.js', 'create-3d-logo.js', 'generate-icons.js', 'remove-bg.js', 'run-rembg.mjs']) {
      const p = path.join(PROJECT_ROOT, name);
      if (fs.existsSync(p)) files.push(p);
    }
  }
  return files;
}

function resolveFunctionName(node, parent) {
  if (node.id?.name) return node.id.name;
  if (node.key?.name) return node.key.name;
  if (parent?.type === 'VariableDeclarator' && parent.id?.name) return parent.id.name;
  if (parent?.type === 'ObjectProperty' && parent.key?.name) return parent.key.name;
  if (parent?.type === 'ExportDefaultDeclaration') return 'default';
  return '<anonymous>';
}

export function analyzeFileAst(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  const lines = code.split(/\r?\n/).length;
  const ast = babelParser.parse(code, {
    sourceType: 'module',
    plugins: ['jsx', 'typescript']
  });

  const functions = [];
  const imports = [];
  const exportsList = [];

  function visit(node, parent) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'ImportDeclaration') {
      imports.push(node.source.value);
    }
    if (node.type === 'ExportNamedDeclaration') {
      if (node.declaration?.id?.name) exportsList.push(node.declaration.id.name);
      if (node.declaration?.declarations) {
        for (const d of node.declaration.declarations) {
          if (d.id?.name) exportsList.push(d.id.name);
        }
      }
      for (const spec of node.specifiers || []) {
        if (spec.exported?.name) exportsList.push(spec.exported.name);
      }
    }
    if (node.type === 'ExportDefaultDeclaration') {
      exportsList.push('default');
    }

    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression' ||
      node.type === 'ObjectMethod' ||
      node.type === 'ClassMethod'
    ) {
      const span = (node.loc?.end?.line || 0) - (node.loc?.start?.line || 0) + 1;
      functions.push({
        name: resolveFunctionName(node, parent),
        startLine: node.loc?.start?.line || 0,
        endLine: node.loc?.end?.line || 0,
        lines: span,
      });
    }

    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'comments') continue;
      const val = node[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item.type === 'string') visit(item, node);
        }
      } else if (val && typeof val.type === 'string') {
        visit(val, node);
      }
    }
  }

  visit(ast, null);
  const maxFunctionLines = functions.reduce((m, f) => Math.max(m, f.lines), 0);

  return {
    file: filePath,
    relPath: path.relative(PROJECT_ROOT, filePath).replace(/\\/g, '/'),
    lines,
    functions,
    functionCount: functions.length,
    maxFunctionLines,
    imports,
    exports: exportsList,
  };
}

function isTrivialLine(trimmed) {
  if (!trimmed || trimmed.length < 8) return true;
  if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return true;
  if (/^(import|export)\s+/.test(trimmed)) return true;
  if (/^[{}()[\];,]+$/.test(trimmed)) return true;
  if (/^<\/[A-Za-z0-9.]+>$/.test(trimmed)) return true;
  return false;
}

export function detectDuplicateBlocks(files, minLines = 6) {
  const blocks = new Map();

  for (const filePath of files) {
    const rawLines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    const significant = [];
    for (let i = 0; i < rawLines.length; i++) {
      const normalized = rawLines[i].trim().replace(/\s+/g, ' ');
      if (!isTrivialLine(normalized)) {
        significant.push({ line: i + 1, text: normalized });
      }
    }

    const relPath = path.relative(PROJECT_ROOT, filePath).replace(/\\/g, '/');
    for (let i = 0; i <= significant.length - minLines; i++) {
      const slice = significant.slice(i, i + minLines);
      const signature = slice.map((s) => s.text).join('\n');
      const occ = {
        file: relPath,
        startLine: slice[0].line,
        endLine: slice[slice.length - 1].line,
      };
      if (!blocks.has(signature)) blocks.set(signature, []);
      blocks.get(signature).push(occ);
    }
  }

  const duplicates = [];
  for (const [signature, occurrences] of blocks.entries()) {
    if (occurrences.length < 2) continue;
    // Filter out overlapping occurrences in the exact same file
    const distinct = [];
    for (const occ of occurrences) {
      const overlaps = distinct.some(
        (d) => d.file === occ.file && Math.abs(d.startLine - occ.startLine) < minLines
      );
      if (!overlaps) distinct.push(occ);
    }
    if (distinct.length >= 2) {
      duplicates.push({ signature, occurrences: distinct });
    }
  }

  return duplicates;
}

export function measureSourceMetrics(options = {}) {
  const files = options.files || collectProjectCodeFiles(options);
  const fileReports = files.map(analyzeFileAst);
  const duplicates = detectDuplicateBlocks(files, options.minDuplicateLines || 6);

  return {
    fileCount: fileReports.length,
    totalLines: fileReports.reduce((s, r) => s + r.lines, 0),
    totalFunctions: fileReports.reduce((s, r) => s + r.functionCount, 0),
    maxFileLines: fileReports.reduce((m, r) => Math.max(m, r.lines), 0),
    maxFunctionLines: fileReports.reduce((m, r) => Math.max(m, r.maxFunctionLines), 0),
    oversizedFiles: fileReports.filter((r) => r.lines > (options.maxFileLines || 350)),
    oversizedFunctions: fileReports.flatMap((r) =>
      r.functions
        .filter((f) => f.lines > (options.maxFunctionLines || 120))
        .map((f) => ({ file: r.relPath, ...f }))
    ),
    duplicates,
    fileReports,
  };
}

export function parseSqlFunctionsAndPolicies(sqlText) {
  const functions = {};
  const fnRegex = /create\s+or\s+replace\s+function\s+(?:public\.)?(\w+)\s*\(([\s\S]*?)\)\s*returns\s+([\s\S]*?)as\s+\$\$([\s\S]*?)\$\$\s*;/gi;
  for (const m of sqlText.matchAll(fnRegex)) {
    const name = m[1].toLowerCase();
    const fullHeader = m[0].slice(0, m[0].indexOf('$$'));
    const searchPathMatch = fullHeader.match(/set\s+search_path\s*=\s*([^\n]+)/i);
    functions[name] = {
      name,
      paramsRaw: m[2].trim(),
      returns: m[3].trim(),
      securityDefiner: /security\s+definer/i.test(fullHeader),
      searchPath: searchPathMatch ? searchPathMatch[1].trim() : null,
      body: m[4],
      grants: [],
    };
  }

  const grantFnRegex = /grant\s+execute\s+on\s+function\s+(?:public\.)?(\w+)\s*\(([^)]*)\)\s+to\s+([^;]+);/gi;
  for (const m of sqlText.matchAll(grantFnRegex)) {
    const name = m[1].toLowerCase();
    if (functions[name]) {
      functions[name].grants.push(m[3].trim());
    }
  }

  const policies = [];
  const policyRegex = /create\s+policy\s+"([^"]+)"\s+on\s+([\w.]+)([\s\S]*?);/gi;
  for (const m of sqlText.matchAll(policyRegex)) {
    const body = m[3];
    const forMatch = body.match(/\bfor\s+(all|select|insert|update|delete)\b/i);
    const toMatch = body.match(/\bto\s+([\w,\s]+?)(?=\busing\b|\bwith\s+check\b|$)/i);
    const usingMatch = body.match(/\busing\s*\(([\s\S]*?)\)(?=\s*with\s+check|\s*$)/i);
    const checkMatch = body.match(/\bwith\s+check\s*\(([\s\S]*)\)$/i);
    policies.push({
      name: m[1],
      table: m[2].toLowerCase(),
      operation: forMatch ? forMatch[1].toLowerCase() : 'all',
      roles: toMatch ? toMatch[1].trim().toLowerCase() : 'public',
      usingClause: usingMatch ? usingMatch[1].trim() : null,
      withCheckClause: checkMatch ? checkMatch[1].trim() : null,
      raw: m[0],
    });
  }

  const columnGrants = [];
  const colGrantRegex = /(revoke|grant)\s+select\s*(?:\(([^)]+)\))?\s+on\s+([\w.]+)\s+(?:from|to)\s+([^;]+);/gi;
  for (const m of sqlText.matchAll(colGrantRegex)) {
    columnGrants.push({
      kind: m[1].toLowerCase(),
      columns: m[2] ? m[2].split(',').map((c) => c.trim().toLowerCase()) : ['*'],
      table: m[3].toLowerCase(),
      role: m[4].trim().toLowerCase(),
    });
  }

  const bucketMatches = Array.from(
    sqlText.matchAll(/insert\s+into\s+storage\.buckets[\s\S]*?values\s*\(([^)]+)\)/gi)
  ).map((m) => m[0] + sqlText.slice(m.index + m[0].length, m.index + m[0].length + 80));

  return { functions, policies, columnGrants, bucketMatches };
}

export function parseJsonc(raw) {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inStr) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === '/' && next === '*') {
      const end = raw.indexOf('*/', i + 2);
      i = end >= 0 ? end + 1 : raw.length;
    } else if (ch === '/' && next === '/') {
      const end = raw.indexOf('\n', i + 2);
      if (end < 0) break;
      i = end - 1;
    } else {
      out += ch;
    }
  }
  return JSON.parse(out.replace(/,\s*([}\]])/g, '$1'));
}

export function assertGuardedCliScript(relPath) {
  const abs = path.resolve(PROJECT_ROOT, relPath);
  assert.ok(fs.existsSync(abs), `Missing root script: ${relPath}`);
  const code = fs.readFileSync(abs, 'utf8');
  const ast = babelParser.parse(code, { sourceType: 'module', plugins: ['jsx', 'typescript'] });

  const hasExports = ast.program.body.some(
    (stmt) => stmt.type === 'ExportNamedDeclaration' || stmt.type === 'ExportDefaultDeclaration'
  );
  assert.ok(hasExports, `${relPath} must export decomposed functions for safe reuse`);

  const BENIGN_BARE_CALLS = new Set([
    'fileURLToPath', 'pathToFileURL', 'dirname', 'resolve', 'join', 'relative', 'createRequire', 'realpathSync'
  ]);
  const BENIGN_PATH_METHODS = new Set(['dirname', 'resolve', 'join', 'relative']);
  const BENIGN_URL_METHODS = new Set(['fileURLToPath', 'pathToFileURL']);
  const BENIGN_NEW_CONSTRUCTORS = new Set(['URL', 'Set', 'Map', 'RegExp', 'Error']);
  const guardedFlagNames = new Set();
  const negatedFlagNames = new Set();
  const safeModulePathVars = new Set();
  const safeArgvVars = new Set();

  function isBenignCallNode(node) {
    if (!node) return false;
    if (node.type === 'AwaitExpression' || node.type === 'TaggedTemplateExpression') {
      return false;
    }
    if (node.type === 'NewExpression') {
      return node.callee?.type === 'Identifier' && BENIGN_NEW_CONSTRUCTORS.has(node.callee.name);
    }
    if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') {
      return false;
    }
    const { callee } = node;
    if (!callee) return false;
    if (callee.type === 'Identifier') {
      return BENIGN_BARE_CALLS.has(callee.name);
    }
    if (
      (callee.type === 'MemberExpression' || callee.type === 'OptionalMemberExpression') &&
      !callee.computed &&
      callee.object?.type === 'Identifier' &&
      callee.property?.type === 'Identifier'
    ) {
      const obj = callee.object.name;
      const prop = callee.property.name;
      if (obj === 'Object' && prop === 'freeze') return true;
      if (obj === 'path' && BENIGN_PATH_METHODS.has(prop)) return true;
      if (obj === 'fs' && prop === 'realpathSync') return true;
      if (obj === 'url' && BENIGN_URL_METHODS.has(prop)) return true;
      if ((obj === 'module' || obj === 'Module') && prop === 'createRequire') return true;
    }
    return false;
  }

  function isUnsafeCallNode(callNode) {
    return !isBenignCallNode(callNode);
  }

  function collectCallsInNode(node, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      for (const item of node) collectCallsInNode(item, out);
      return out;
    }
    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      return out;
    }
    if (node.type === 'ObjectMethod') {
      if (node.computed && node.key) collectCallsInNode(node.key, out);
      return out;
    }
    if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
      if (node.superClass) collectCallsInNode(node.superClass, out);
      const body = node.body?.body || [];
      for (const member of body) {
        if (member.type === 'StaticBlock') {
          collectCallsInNode(member.body, out);
        } else if (
          member.type === 'ClassProperty' ||
          member.type === 'PropertyDefinition' ||
          member.type === 'ClassPrivateProperty' ||
          member.type === 'ClassAccessorProperty'
        ) {
          if (member.computed && member.key) collectCallsInNode(member.key, out);
          if (member.static && member.value) collectCallsInNode(member.value, out);
        } else if (
          member.type === 'ClassMethod' ||
          member.type === 'MethodDefinition' ||
          member.type === 'ClassPrivateMethod'
        ) {
          if (member.computed && member.key) collectCallsInNode(member.key, out);
        }
      }
      return out;
    }
    if (
      node.type === 'CallExpression' ||
      node.type === 'OptionalCallExpression' ||
      node.type === 'TaggedTemplateExpression' ||
      node.type === 'NewExpression' ||
      node.type === 'AwaitExpression'
    ) {
      out.push(node);
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'leadingComments' || key === 'trailingComments') {
        continue;
      }
      collectCallsInNode(node[key], out);
    }
    return out;
  }

  function exprHasAstMatch(node, predicate) {
    if (!node || typeof node !== 'object') return false;
    if (Array.isArray(node)) {
      return node.some((item) => exprHasAstMatch(item, predicate));
    }
    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression' ||
      node.type === 'ObjectMethod' ||
      node.type === 'ClassMethod' ||
      node.type === 'MethodDefinition' ||
      node.type === 'ClassPrivateMethod'
    ) {
      return false;
    }
    if (predicate(node)) return true;
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'leadingComments' || key === 'trailingComments') {
        continue;
      }
      if (exprHasAstMatch(node[key], predicate)) return true;
    }
    return false;
  }

  const isImportMetaUrlNode = (n) =>
    n?.type === 'MemberExpression' &&
    !n.computed &&
    n.object?.type === 'MetaProperty' &&
    n.object.meta?.name === 'import' &&
    n.object.property?.name === 'meta' &&
    n.property?.name === 'url';

  const isProcessArgvNode = (n) =>
    n?.type === 'MemberExpression' &&
    !n.computed &&
    n.object?.type === 'Identifier' &&
    n.object.name === 'process' &&
    n.property?.type === 'Identifier' &&
    n.property.name === 'argv';

  const isRequireMainNode = (n) =>
    n?.type === 'MemberExpression' &&
    !n.computed &&
    n.object?.type === 'Identifier' &&
    n.object.name === 'require' &&
    n.property?.type === 'Identifier' &&
    n.property.name === 'main';

  const isModuleIdentNode = (n) => n?.type === 'Identifier' && n.name === 'module';

  const refsModulePath = (node) =>
    exprHasAstMatch(node, (n) => isImportMetaUrlNode(n) || (n?.type === 'Identifier' && safeModulePathVars.has(n.name)));

  const refsArgvPath = (node) =>
    exprHasAstMatch(node, (n) => isProcessArgvNode(n) || (n?.type === 'Identifier' && safeArgvVars.has(n.name)));

  const refsRequireMain = (node) => exprHasAstMatch(node, isRequireMainNode);
  const refsModuleIdent = (node) => exprHasAstMatch(node, isModuleIdentNode);

  function invertGuardKind(kind) {
    if (kind === 'positive') return 'negative';
    if (kind === 'negative') return 'positive';
    return 'none';
  }

  function classifyGuardTest(rawNode) {
    let node = rawNode;
    while (node?.type === 'ParenthesizedExpression') node = node.expression;
    if (!node) return 'none';

    if (node.type === 'Identifier') {
      if (guardedFlagNames.has(node.name)) return 'positive';
      if (negatedFlagNames.has(node.name)) return 'negative';
      return 'none';
    }

    if (node.type === 'UnaryExpression' && node.operator === '!') {
      return invertGuardKind(classifyGuardTest(node.argument));
    }

    if (node.type === 'BinaryExpression') {
      const isEq = node.operator === '===' || node.operator === '==';
      const isNeq = node.operator === '!==' || node.operator === '!=';
      if (isEq || isNeq) {
        const leftKind = classifyGuardTest(node.left);
        if (leftKind !== 'none' && node.right?.type === 'BooleanLiteral') {
          const wantSame = isEq ? node.right.value : !node.right.value;
          return wantSame ? leftKind : invertGuardKind(leftKind);
        }
        const rightKind = classifyGuardTest(node.right);
        if (rightKind !== 'none' && node.left?.type === 'BooleanLiteral') {
          const wantSame = isEq ? node.left.value : !node.left.value;
          return wantSame ? rightKind : invertGuardKind(rightKind);
        }
        const isModuleVsArgv =
          (refsModulePath(node.left) && refsArgvPath(node.right)) ||
          (refsModulePath(node.right) && refsArgvPath(node.left));
        const isRequireMainVsModule =
          (refsRequireMain(node.left) && refsModuleIdent(node.right)) ||
          (refsRequireMain(node.right) && refsModuleIdent(node.left));
        if (isModuleVsArgv || isRequireMainVsModule) {
          return isEq ? 'positive' : 'negative';
        }
      }
      return 'none';
    }

    if (node.type === 'LogicalExpression') {
      const l = classifyGuardTest(node.left);
      const r = classifyGuardTest(node.right);
      if (node.operator === '&&') {
        if ((l === 'positive' && r !== 'negative') || (r === 'positive' && l !== 'negative')) {
          return 'positive';
        }
      }
      if (node.operator === '||') {
        const isNegArgv = (n) => n?.type === 'UnaryExpression' && n.operator === '!' && refsArgvPath(n.argument);
        if (
          (l === 'negative' && (r === 'negative' || isNegArgv(node.right))) ||
          (r === 'negative' && (l === 'negative' || isNegArgv(node.left)))
        ) {
          return 'negative';
        }
      }
    }

    return 'none';
  }

  const unguardedNodes = [];

  function inspectIfStatement(ifStmt) {
    const testUnsafeCalls = collectCallsInNode(ifStmt.test).filter(isUnsafeCallNode);
    if (testUnsafeCalls.length > 0) {
      unguardedNodes.push(ifStmt);
      return;
    }
    const guardKind = classifyGuardTest(ifStmt.test);
    if (guardKind === 'positive') {
      if (ifStmt.alternate) {
        if (ifStmt.alternate.type === 'IfStatement') {
          inspectIfStatement(ifStmt.alternate);
        } else {
          const altUnsafe = collectCallsInNode(ifStmt.alternate).filter(isUnsafeCallNode);
          if (altUnsafe.length > 0) unguardedNodes.push(ifStmt.alternate);
        }
      }
      return;
    }
    if (guardKind === 'negative') {
      const consUnsafe = collectCallsInNode(ifStmt.consequent).filter(isUnsafeCallNode);
      if (consUnsafe.length > 0) unguardedNodes.push(ifStmt.consequent);
      return;
    }
    const consUnsafe = collectCallsInNode(ifStmt.consequent).filter(isUnsafeCallNode);
    if (consUnsafe.length > 0) unguardedNodes.push(ifStmt.consequent);
    if (ifStmt.alternate) {
      if (ifStmt.alternate.type === 'IfStatement') {
        inspectIfStatement(ifStmt.alternate);
      } else {
        const altUnsafe = collectCallsInNode(ifStmt.alternate).filter(isUnsafeCallNode);
        if (altUnsafe.length > 0) unguardedNodes.push(ifStmt.alternate);
      }
    }
  }

  for (const stmt of ast.program.body) {
    if (
      stmt.type === 'ImportDeclaration' ||
      stmt.type === 'FunctionDeclaration' ||
      stmt.type === 'EmptyStatement'
    ) {
      continue;
    }

    if (stmt.type === 'IfStatement') {
      inspectIfStatement(stmt);
      continue;
    }

    const decl =
      stmt.type === 'VariableDeclaration'
        ? stmt
        : stmt.type === 'ExportNamedDeclaration' && stmt.declaration?.type === 'VariableDeclaration'
          ? stmt.declaration
          : null;

    if (decl) {
      for (const d of decl.declarations) {
        const idCalls = collectCallsInNode(d.id);
        const initCalls = d.init ? collectCallsInNode(d.init) : [];
        if (idCalls.some(isUnsafeCallNode) || initCalls.some(isUnsafeCallNode)) {
          unguardedNodes.push(d);
          continue;
        }
        if (d.init && d.id?.type === 'Identifier') {
          const guardKind = classifyGuardTest(d.init);
          if (guardKind === 'positive') {
            guardedFlagNames.add(d.id.name);
          } else if (guardKind === 'negative') {
            negatedFlagNames.add(d.id.name);
          } else if (refsModulePath(d.init) && !refsArgvPath(d.init)) {
            safeModulePathVars.add(d.id.name);
          } else if (refsArgvPath(d.init) && !refsModulePath(d.init)) {
            safeArgvVars.add(d.id.name);
          }
        }
      }
      continue;
    }

    if (
      stmt.type === 'ExportNamedDeclaration' &&
      (stmt.declaration?.type === 'FunctionDeclaration' || !stmt.declaration)
    ) {
      continue;
    }

    const callsInStmt = collectCallsInNode(stmt);
    const unsafeCalls = callsInStmt.filter(isUnsafeCallNode);
    if (unsafeCalls.length > 0) {
      unguardedNodes.push(stmt);
    }
  }

  assert.equal(
    unguardedNodes.length,
    0,
    `${relPath} has unguarded top-level CLI call(s) that execute on import`
  );
}

export function runNodeCli(scriptRelPath, args = [], opts = {}) {
  const absScript = path.resolve(PROJECT_ROOT, scriptRelPath);
  const res = spawnSync(process.execPath, [absScript, ...args], {
    cwd: opts.cwd || PROJECT_ROOT,
    encoding: 'utf8',
    timeout: opts.timeout || 120000,
    env: { ...process.env, ...(opts.env || {}) },
  });
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error || null,
  };
}

export function createTempDir(prefix = 'lorena-e2e-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function removeTempDir(dirPath) {
  if (dirPath && fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }
}

export function runViteBuildToTemp() {
  const outDir = createTempDir('lorena-vite-dist-');
  try {
    const res = runNodeCli('./node_modules/vite/bin/vite.js', ['build', '--outDir', outDir, '--emptyOutDir']);
    const files = [];
    if (fs.existsSync(outDir)) {
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else {
            const st = fs.statSync(p);
            files.push({
              relPath: path.relative(outDir, p).replace(/\\/g, '/'),
              sizeBytes: st.size,
              absPath: p,
            });
          }
        }
      };
      walk(outDir);
    }
    const swFile = files.find((f) => f.relPath === 'sw.js');
    const swContent = swFile ? fs.readFileSync(swFile.absPath, 'utf8') : '';
    const jsAssetsContent = files
      .filter((f) => f.relPath.endsWith('.js'))
      .map((f) => fs.readFileSync(f.absPath, 'utf8'))
      .join('\n');

    return {
      ...res,
      files,
      swContent,
      jsAssetsContent,
    };
  } finally {
    removeTempDir(outDir);
  }
}

function parseFunctionParams(fn) {
  const src = Function.prototype.toString.call(fn).trim();
  for (const candidate of [src, `(${src})`, `({ ${src} })`]) {
    try {
      const ast = babelParser.parse(candidate, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
      const stmt = ast.program.body[0];
      if (stmt?.type === 'FunctionDeclaration') return stmt.params || [];
      if (stmt?.type === 'ExpressionStatement') {
        const expr = stmt.expression;
        if (expr.type === 'FunctionExpression' || expr.type === 'ArrowFunctionExpression') {
          return expr.params || [];
        }
        if (expr.type === 'ObjectExpression' && expr.properties[0]?.type === 'ObjectMethod') {
          return expr.properties[0].params || [];
        }
      }
    } catch {}
  }
  return [];
}

function buildIconArgsForDimension(fn, dimValue, validInputPath, tempOutputPath, { isValidator = false } = {}) {
  const fnSrc = Function.prototype.toString.call(fn).trim();
  const params = parseFunctionParams(fn);
  if (params.length === 0) {
    return fn.length > 1
      ? [validInputPath, tempOutputPath, dimValue]
      : [dimValue];
  }

  const makeOptionsObj = () => ({
    size: dimValue,
    width: dimValue,
    height: dimValue,
    targetSize: dimValue,
    iconSize: dimValue,
    dimension: dimValue,
    dimensions: { width: dimValue, height: dimValue },
    input: validInputPath,
    inputPath: validInputPath,
    src: validInputPath,
    source: validInputPath,
    output: tempOutputPath,
    outputPath: tempOutputPath,
    dest: tempOutputPath,
    out: tempOutputPath,
    outPath: tempOutputPath,
    background: { r: 90, g: 62, b: 45, alpha: 1 },
  });

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isUsedAsOptionsObject = (paramName) => {
    if (!paramName) return false;
    const esc = escapeRe(paramName);
    const propAccessRe = new RegExp(
      `(?:\\b${esc}\\s*\\??\\.(?:size|width|height|dim|dimension|dimensions|px|input|inputPath|src|source|output|outputPath|dest|out|outPath|background)\\b|\\}\\s*=\\s*${esc}\\b)`
    );
    if (propAccessRe.test(fnSrc)) return true;
    return params.length === 1 && /^(?:opts?|options|cfg|config|params?|settings?|props|spec|payload|inputOptions)$/i.test(paramName);
  };

  if (params.length === 1 && params[0].type === 'RestElement') {
    const restName = params[0].argument?.type === 'Identifier' ? params[0].argument.name : 'args';
    const escRest = escapeRe(restName);
    if (new RegExp(`\\b${escRest}\\s*\\[0\\]\\s*\\??\\.(?:size|width|height|dim|dimension)|\\}\\s*=\\s*${escRest}\\s*\\[0\\]`).test(fnSrc)) {
      return [makeOptionsObj()];
    }
    if (new RegExp(`\\b${escRest}\\s*\\[2\\]|\\[\\s*[^\\],]+,\\s*[^\\],]+,\\s*[^\\]]+\\]\\s*=\\s*${escRest}\\b`).test(fnSrc)) {
      return [validInputPath, tempOutputPath, dimValue];
    }
    if (new RegExp(`\\b${escRest}\\s*\\[1\\]|\\[\\s*[^\\],]+,\\s*[^\\]]+\\]\\s*=\\s*${escRest}\\b`).test(fnSrc)) {
      return isValidator ? [dimValue, dimValue] : [validInputPath, dimValue];
    }
    if (isValidator || /\.(?:every|some|forEach|map)\b|for\s*\(/.test(fnSrc)) {
      return [dimValue];
    }
    return [validInputPath, tempOutputPath, dimValue];
  }

  let assignedDimension = false;
  let assignedInput = false;
  const args = [];
  for (let i = 0; i < params.length; i++) {
    const rawParam = params[i];
    if (rawParam.type === 'RestElement') {
      if (!assignedDimension) {
        assignedDimension = true;
        args.push(dimValue);
      }
      continue;
    }
    const p = rawParam.type === 'AssignmentPattern' ? rawParam.left : rawParam;
    if (p.type === 'ObjectPattern') {
      assignedDimension = true;
      args.push(makeOptionsObj());
      continue;
    }
    if (p.type === 'Identifier') {
      const name = p.name;
      if (isUsedAsOptionsObject(name)) {
        assignedDimension = true;
        args.push(makeOptionsObj());
        continue;
      }
      if (/size|width|height|dim|largura|altura|tamanho|px|radius|^w$|^h$/i.test(name)) {
        assignedDimension = true;
        args.push(dimValue);
        continue;
      }
      if (/out|dest|target|save|destino/i.test(name)) {
        args.push(tempOutputPath);
        continue;
      }
      if (/in|src|source|from|entrada|logo|mono|img|image|file|path/i.test(name)) {
        if (!assignedInput) {
          assignedInput = true;
          args.push(validInputPath);
        } else {
          args.push(tempOutputPath);
        }
        continue;
      }
      if (/bg|background|color|cor/i.test(name)) {
        args.push({ r: 90, g: 62, b: 45, alpha: 1 });
        continue;
      }
    }
    args.push(undefined);
  }

  if (!assignedDimension) {
    if (args.length === 1) {
      args[0] = dimValue;
    } else if (args.length === 2) {
      if (args[0] === undefined) args[0] = validInputPath;
      if (args[1] === undefined) args[1] = dimValue;
    } else {
      if (args[0] === undefined) args[0] = validInputPath;
      if (args[1] === undefined) args[1] = tempOutputPath;
      args[args.length - 1] = dimValue;
    }
  }

  for (let i = 0; i < args.length; i++) {
    if (args[i] === undefined) {
      args[i] = i === 0 ? validInputPath : tempOutputPath;
    }
  }

  return args;
}

function collectExportedIconFunctions(helperMod) {
  const seen = new Set();
  const entries = [];
  const addEntry = (keyName, fn) => {
    if (typeof fn !== 'function' || seen.has(fn)) return;
    seen.add(fn);
    entries.push({ name: fn.name || keyName || 'anonymous', fn });
  };
  for (const [key, val] of Object.entries(helperMod || {})) {
    addEntry(key, val);
  }
  if (
    helperMod?.default &&
    typeof helperMod.default === 'object' &&
    !Array.isArray(helperMod.default)
  ) {
    for (const [key, val] of Object.entries(helperMod.default)) {
      addEntry(key, val);
    }
  }
  return entries;
}

export async function assertRejectsNonPositiveIconDimensions(helperMod, opts = {}) {
  const EXCLUDED_UTILITY_PREFIX = /^(?:get|list|format|parse|stringify|serialize|describe|label|resolve|to[A-Z])/i;
  const EXCLUDED_UTILITY_SUFFIX = /(?:filename|filepath|name|label|title|url|mime|manifest|metadata|meta)$/i;
  const isValidatorName = (name) =>
    /(?:validate|assert|check.*(?:size|dim)|ensure.*(?:size|dim)|dimension)/i.test(name) &&
    !EXCLUDED_UTILITY_PREFIX.test(name);
  const isResizeOrExportName = (name) =>
    /(?:resize|export|generate|render|build|create|process|write|save|convert|icon|svg)/i.test(name) &&
    !EXCLUDED_UTILITY_PREFIX.test(name) &&
    !EXCLUDED_UTILITY_SUFFIX.test(name);

  const allEntries = collectExportedIconFunctions(helperMod);
  const validatorEntries = allEntries.filter((e) => isValidatorName(e.name));
  const generatorEntries = allEntries.filter((e) => isResizeOrExportName(e.name) && !isValidatorName(e.name));
  let targets = [
    ...validatorEntries.map((e) => ({ ...e, isValidator: true })),
    ...generatorEntries.map((e) => ({ ...e, isValidator: false })),
  ];
  if (targets.length === 0) {
    targets = allEntries
      .filter((e) => /size/i.test(e.name) && !EXCLUDED_UTILITY_PREFIX.test(e.name) && !EXCLUDED_UTILITY_SUFFIX.test(e.name))
      .map((e) => ({ ...e, isValidator: false }));
  }
  assert.ok(targets.length > 0, 'Shared helper must export named icon utility or dimension validation functions');

  const validInput = opts.validInputPath || path.join(PROJECT_ROOT, 'public', 'logo-monograma-white.png');
  const tmpDir = createTempDir('icon-dim-');
  try {
    for (let idx = 0; idx < targets.length; idx++) {
      const { name, fn, isValidator } = targets[idx];
      const tempOutput = path.join(tmpDir, `out-${idx}.png`);
      const argsValid = buildIconArgsForDimension(fn, 192, validInput, tempOutput, { isValidator });
      const argsZero = buildIconArgsForDimension(fn, 0, validInput, tempOutput, { isValidator });
      const argsNeg = buildIconArgsForDimension(fn, -1, validInput, tempOutput, { isValidator });

      await assert.doesNotReject(
        async () => fn(...argsValid),
        `${name} must succeed for valid positive dimension (192)`
      );
      await assert.rejects(
        async () => fn(...argsZero),
        `${name} must reject zero dimension (0)`
      );
      await assert.rejects(
        async () => fn(...argsNeg),
        `${name} must reject negative dimension (-1)`
      );
    }
  } finally {
    removeTempDir(tmpDir);
  }
}
