import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { STORAGE_KEYS } from '../../src/lib/constants.js';
import { secureStorage } from '../../src/lib/secureStorage.js';
import { getAdminToken } from '../../src/lib/supabase.js';
import { validarSenhaAdmin, limparCredenciaisAdminLocal } from '../../src/lib/authCrypto.js';
import { encerrarSessao, salvarSessao } from '../../src/lib/authService.js';
import { resolverMidiasSeguras, limparCacheUrlsAssinadas } from '../../src/lib/storageService.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

describe('Opções Escolhidas (1-A, 3-B, 4-B)', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
    limparCredenciaisAdminLocal();
    limparCacheUrlsAssinadas();
  });

  it('3-B: autenticar_admin_sessao emite token temporário sem persistir senha em claro no ADMIN_PWD', async () => {
    const tokenEsperado = 'tok_sessao_temporaria_64hex_abc123';
    let rpcChamada = '';

    const mockSupabase = {
      rpc: async (fnName, params) => {
        rpcChamada = fnName;
        if (fnName === 'autenticar_admin_sessao') {
          assert.equal(params.p_senha, 'senhaForte2026');
          return { data: { ok: true, token: tokenEsperado, expira_em: '2099-01-01T00:00:00Z' }, error: null };
        }
        return { data: null, error: { message: 'unexpected rpc' } };
      },
    };

    const ok = await validarSenhaAdmin(mockSupabase, 'senhaForte2026', { usarTokenSessao: true });
    assert.equal(ok, true);
    assert.equal(rpcChamada, 'autenticar_admin_sessao');
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN, null), tokenEsperado);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD, null), null);

    salvarSessao({ tipo: 'admin' });
    assert.equal(getAdminToken(), tokenEsperado);

    let revogou = false;
    encerrarSessao({
      rpc: async (fnName) => {
        if (fnName === 'encerrar_sessao_admin') revogou = true;
        return { data: null, error: null };
      },
    });
    assert.equal(revogou, true);
    assert.equal(secureStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN, null), null);
  });

  it('1-A: resolverMidiasSeguras resolve campo imagem_url de conteúdos mantendo demais campos intactos', async () => {
    const mockClient = {
      storage: {
        from: (bucket) => {
          assert.equal(bucket, 'prontuarios');
          return {
            createSignedUrl: async (path, ttl) => {
              assert.equal(path, 'conteudos/foto-teste.jpg');
              assert.equal(ttl, 3600);
              return { data: { signedUrl: 'https://supa.local/storage/v1/object/sign/prontuarios/conteudos/foto-teste.jpg?token=abc' }, error: null };
            },
          };
        },
      },
    };

    const itens = [
      { id: '1', titulo: 'Artigo 1', imagem_url: 'conteudos/foto-teste.jpg' },
      { id: '2', titulo: 'Artigo Local', imagem_url: '/demo/resina-biomimetica.svg' },
    ];

    const resolvidos = await resolverMidiasSeguras(itens, 3600, mockClient, 'imagem_url');
    assert.match(resolvidos[0].imagem_url, /\/sign\/prontuarios\/conteudos\/foto-teste\.jpg\?token=abc/);
    assert.equal(resolvidos[1].imagem_url, '/demo/resina-biomimetica.svg');
  });
});
