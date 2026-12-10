/**
 * Utilitário de Armazenamento Seguro com Criptografia em Repouso (CVSS 6.5)
 * Criptografa dados sensíveis de pacientes, consultas, prontuários e finanças no LocalStorage.
 * Compatível com navegador, Tauri e ambiente Node ESM (`node --test`).
 */
import { STORAGE_KEYS } from './constants.js';

const STORAGE_PREFIX = 'enc:v1:';
const memoryFallbackStore = new Map();

function getStorageBackend() {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.localStorage &&
      typeof globalThis.localStorage.getItem === 'function' &&
      typeof globalThis.localStorage.setItem === 'function' &&
      typeof globalThis.localStorage.removeItem === 'function' &&
      typeof globalThis.localStorage.clear === 'function'
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Fallback para memória quando localStorage está bloqueado ou indisponível
  }

  return {
    getItem: (key) => (memoryFallbackStore.has(key) ? memoryFallbackStore.get(key) : null),
    setItem: (key, value) => {
      memoryFallbackStore.set(key, String(value));
    },
    removeItem: (key) => {
      memoryFallbackStore.delete(key);
    },
    clear: () => {
      memoryFallbackStore.clear();
    },
  };
}

function getRandomBytes(length) {
  const bytes = new Uint8Array(length);
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) {
    return null;
  }
  const len = hex.length / 2;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

// Inicializa ou recupera a semente única do dispositivo
function getDeviceKey() {
  const storage = getStorageBackend();
  let salt = storage.getItem(STORAGE_KEYS.DEVICE_ENTROPY);
  if (!salt) {
    salt = bytesToHex(getRandomBytes(32));
    storage.setItem(STORAGE_KEYS.DEVICE_ENTROPY, salt);
  }
  return salt + '_dra_lorena_clinica_2026';
}

// Função de hash rápida para geração de fluxo de chave criptográfica
function gerarFluxoChave(chave, iv, tamanho) {
  const stream = new Uint8Array(tamanho);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x6a09e667;
  let h4 = 0xbb67ae85;

  const entrada = chave + ':' + iv;
  for (let i = 0; i < entrada.length; i++) {
    const code = entrada.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b);
    h3 = Math.imul(h3 ^ (code * 31), 0xc2b2ae35);
    h4 = Math.imul(h4 ^ (code * 57), 0x27d4eb2f);
  }

  for (let i = 0; i < tamanho; i++) {
    h1 = Math.imul(h1 ^ (i & 0xff), 0x01000193);
    h2 = Math.imul(h2 ^ ((h1 >>> 16) + i), 0x85ebca6b);
    h3 = Math.imul(h3 ^ ((h2 >>> 16) + (i * 13)), 0xc2b2ae35);
    h4 = Math.imul(h4 ^ ((h3 >>> 16) + (i * 29)), 0x27d4eb2f);
    stream[i] = (h1 ^ h2 ^ h3 ^ h4) & 0xff;
  }
  return stream;
}

/**
 * Criptografa uma string ou objeto para gravação em repouso preservando o tipo original via JSON.
 */
export function criptografar(dado) {
  if (dado === null || dado === undefined) return '';
  const texto = JSON.stringify(dado);

  const ivHex = bytesToHex(getRandomBytes(16));
  const encoder = new TextEncoder();
  const bytesTexto = encoder.encode(texto);
  const keystream = gerarFluxoChave(getDeviceKey(), ivHex, bytesTexto.length);

  const cifrado = new Uint8Array(bytesTexto.length);
  let checksum = 0;
  for (let i = 0; i < bytesTexto.length; i++) {
    cifrado[i] = bytesTexto[i] ^ keystream[i];
    checksum = (checksum + cifrado[i]) & 0xffff;
  }

  const cipherHex = bytesToHex(cifrado);
  const sumHex = checksum.toString(16).padStart(4, '0');

  return `${STORAGE_PREFIX}${ivHex}:${sumHex}:${cipherHex}`;
}

/**
 * Descriptografa uma string gravada em repouso.
 */
export function descriptografar(bruto, padrao = null) {
  if (!bruto || typeof bruto !== 'string') return padrao;

  // Migração transparente de dados legados não criptografados
  if (!bruto.startsWith(STORAGE_PREFIX)) {
    try {
      return JSON.parse(bruto);
    } catch {
      return bruto;
    }
  }

  try {
    const semPrefixo = bruto.slice(STORAGE_PREFIX.length);
    const partes = semPrefixo.split(':');
    if (partes.length !== 3) return padrao;

    const [ivHex, sumHex, cipherHex] = partes;
    if (
      ivHex.length !== 32 ||
      !/^[0-9a-f]+$/i.test(ivHex) ||
      sumHex.length !== 4 ||
      !/^[0-9a-f]+$/i.test(sumHex)
    ) {
      return padrao;
    }

    const cifrado = hexToBytes(cipherHex);
    if (!cifrado) return padrao;

    let calcSum = 0;
    for (let i = 0; i < cifrado.length; i++) {
      calcSum = (calcSum + cifrado[i]) & 0xffff;
    }

    if (calcSum.toString(16).padStart(4, '0') !== sumHex.toLowerCase()) {
      console.warn('Falha de integridade no dado criptografado.');
      return padrao;
    }

    const keystream = gerarFluxoChave(getDeviceKey(), ivHex, cifrado.length);
    const decifrado = new Uint8Array(cifrado.length);
    for (let i = 0; i < cifrado.length; i++) {
      decifrado[i] = cifrado[i] ^ keystream[i];
    }

    const decoder = new TextDecoder();
    const texto = decoder.decode(decifrado);
    try {
      return JSON.parse(texto);
    } catch {
      return texto;
    }
  } catch (e) {
    console.error('Erro na descriptografia:', e);
    return padrao;
  }
}

/**
 * Interface transparente drop-in para substituir chamadas diretas a localStorage.
 */
export const secureStorage = {
  getItem: (chave, padrao = null) => {
    try {
      const storage = getStorageBackend();
      const bruto = storage.getItem(chave);
      if (bruto === null || bruto === undefined || bruto === '') return padrao;
      return descriptografar(bruto, padrao);
    } catch (e) {
      console.error(`Erro ao ler chave segura ${chave}:`, e);
      return padrao;
    }
  },

  setItem: (chave, valor) => {
    try {
      const storage = getStorageBackend();
      if (valor === undefined || valor === null) {
        storage.removeItem(chave);
        return;
      }
      const cifrado = criptografar(valor);
      storage.setItem(chave, cifrado);
    } catch (e) {
      console.error(`Erro ao salvar chave segura ${chave}:`, e);
    }
  },

  removeItem: (chave) => {
    try {
      const storage = getStorageBackend();
      storage.removeItem(chave);
    } catch (e) {
      console.error(`Erro ao remover chave segura ${chave}:`, e);
    }
  },

  clear: () => {
    try {
      const storage = getStorageBackend();
      storage.clear();
    } catch (e) {
      console.error('Erro ao limpar armazenamento seguro:', e);
    }
  },
};
