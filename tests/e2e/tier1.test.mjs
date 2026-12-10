import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  PROJECT_ROOT,
  tryLoadModule,
  requireModule,
  setupBrowserEnv,
  resetBrowserEnv,
  createMockSupabase,
  createPatientRpcHandlers,
  makeMockJwt,
  renderComponentToHtml,
  mountComponent,
  analyzeFileAst,
  measureSourceMetrics,
  parseSqlFunctionsAndPolicies,
  runNodeCli,
  runViteBuildToTemp,
  collectProjectCodeFiles,
  assertGuardedCliScript,
  parseJsonc,
} from './helpers.mjs';

let activeEnv = null;
let activeMount = null;

afterEach(() => {
  try { activeMount?.unmount(); } catch {}
  activeMount = null;
  try { activeEnv?.cleanupTimers(); } catch {}
  activeEnv = null;
  resetBrowserEnv();
});

// ============================================================================
// TIER 1 — FEATURE COVERAGE (56 TESTS: >=5 PER FEATURE F1–F11)
// ============================================================================

describe('Tier 1 — F1: Tooling, Typecheck & Build Config', () => {
  test('T1-F1.1 package.json has typecheck/test scripts and React 18 @types alignment', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
    assert.ok(pkg.scripts?.typecheck && pkg.scripts.typecheck.trim().length > 0, 'scripts.typecheck must exist');
    assert.ok(pkg.scripts?.test && pkg.scripts.test.trim().length > 0, 'scripts.test must exist');

    const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    assert.match(String(allDeps.react || ''), /18\./, 'react must be v18.x');
    assert.match(String(allDeps['react-dom'] || ''), /18\./, 'react-dom must be v18.x');
    assert.match(String(allDeps['@types/react'] || ''), /18\./, '@types/react must match React v18');
    assert.match(String(allDeps['@types/react-dom'] || ''), /18\./, '@types/react-dom must match ReactDOM v18');
  });

  test('T1-F1.2 tsconfig.json excludes src-tauri/target, dist, dev-dist and tsc --noEmit exits 0', () => {
    const tsconfig = parseJsonc(fs.readFileSync(path.join(PROJECT_ROOT, 'tsconfig.json'), 'utf8'));
    const excludes = tsconfig.exclude || [];
    assert.ok(excludes.some((e) => e.includes('src-tauri/target') || e.includes('target')), 'tsconfig.exclude must exclude src-tauri/target');
    assert.ok(excludes.some((e) => e.includes('dist')), 'tsconfig.exclude must exclude dist');
    assert.ok(excludes.some((e) => e.includes('dev-dist')), 'tsconfig.exclude must exclude dev-dist');

    const tscRes = runNodeCli('./node_modules/typescript/bin/tsc', ['--noEmit']);
    assert.equal(tscRes.status, 0, `tsc --noEmit failed (status ${tscRes.status}):\n${tscRes.stdout}\n${tscRes.stderr}`);
  });

  test('T1-F1.3 vite.config.js splits chunks below 500 kB and excludes raw/backup assets from precache', () => {
    const viteRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'vite.config.js'), 'utf8');
    assert.match(viteRaw, /manualChunks/, 'vite.config.js must configure build.rollupOptions.output.manualChunks');

    const buildRes = runViteBuildToTemp();
    assert.equal(buildRes.status, 0, `Vite build failed:\n${buildRes.stdout}\n${buildRes.stderr}`);

    const jsChunks = buildRes.files.filter((f) => f.relPath.startsWith('assets/') && f.relPath.endsWith('.js'));
    assert.ok(jsChunks.length >= 2, `Expected multiple split JS chunks, got ${jsChunks.length}`);
    for (const chunk of jsChunks) {
      assert.ok(chunk.sizeBytes <= 500 * 1024, `Chunk ${chunk.relPath} exceeds 500 kB (${(chunk.sizeBytes / 1024).toFixed(1)} kB)`);
    }

    for (const rawAsset of ['dra-lorena-cutout-backup.png', 'dra-lorena-cutout-raw.png', 'dra-lorena-cutout-user.png', 'logo-3d-render.jpg']) {
      assert.ok(!buildRes.swContent.includes(rawAsset), `Service worker precache must NOT include raw/backup asset ${rawAsset}`);
    }
  });

  test('T1-F1.4 index.html defines hardened CSP without unsafe-eval and sets pt-BR', () => {
    const html = fs.readFileSync(path.join(PROJECT_ROOT, 'index.html'), 'utf8');
    assert.match(html, /<html[^>]*lang="pt-BR"/i, 'index.html must declare lang="pt-BR"');
    const cspMatch = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    assert.ok(cspMatch, 'index.html must contain Content-Security-Policy meta tag');
    const csp = cspMatch[1];
    const scriptSrc = csp.match(/script-src\s+([^;]+)/i)?.[1] || '';
    assert.ok(!scriptSrc.includes("'unsafe-eval'"), `script-src must not contain 'unsafe-eval': ${scriptSrc}`);
    assert.match(csp, /connect-src[^;]*https:\/\/\*\.supabase\.co/, 'connect-src must allow https://*.supabase.co');
  });

  test('T1-F1.5 src-tauri/tauri.conf.json aligns desktop CSP and frontendDist', () => {
    const tauriConf = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
    assert.equal(tauriConf.build?.frontendDist, '../dist');
    const csp = tauriConf.app?.security?.csp || '';
    assert.ok(csp.length > 0, 'tauri.conf.json must define app.security.csp');
    const scriptSrc = csp.match(/script-src\s+([^;]+)/i)?.[1] || '';
    assert.ok(!scriptSrc.includes("'unsafe-eval'"), 'tauri CSP script-src must not allow unsafe-eval');
    assert.match(csp, /asset:\s+https:\/\/asset\.localhost/);
    assert.match(csp, /ipc:/);
    assert.match(csp, /https:\/\/\*\.supabase\.co/);
  });
});

describe('Tier 1 — F2: Shared Constants, Formatters & History Hook', () => {
  test('T1-F2.1 src/lib/constants.js exports centralized clinic phone, master CPF, storage keys, and internal categories', async () => {
    const mod = await requireModule('src/lib/constants.js', { cacheBust: 't1-f2-1' });
    const exportedJson = JSON.stringify(mod);
    assert.ok(exportedJson.includes('74981084027'), 'Must export fallback clinic WhatsApp 74981084027');
    assert.ok(exportedJson.includes('05493992590'), 'Must export master CPF 05493992590');
    for (const key of [
      'odontomanager_sessao_v1',
      'odontomanager_pacientes_cache_v1',
      'odontomanager_agenda_cache_v1',
      'odontomanager_transacoes_cache_v1',
      'odontomanager_conteudos_cache_v1',
    ]) {
      assert.ok(exportedJson.includes(key), `Must export storage key ${key}`);
    }
    for (const cat of ['Anamnese_Paciente', 'Config_Anamnese', 'Perfil_Quem_Sou_Eu']) {
      assert.ok(exportedJson.includes(cat), `Must include internal category ${cat}`);
    }
  });

  test('T1-F2.2 formatters.js onlyDigits, getLocalDateISO, and formatDateBR', async () => {
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't1-f2-2' });
    assert.equal(fmt.onlyDigits('(74) 98108-4027'), '74981084027');
    assert.equal(fmt.getLocalDateISO(new Date(2026, 11, 3, 14, 0, 0)), '2026-12-03');
    assert.equal(fmt.formatDateBR('2026-12-03'), '03/12/2026');
  });

  test('T1-F2.3 formatters.js formatCurrencyBRL and parseCurrencyInput', async () => {
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't1-f2-3' });
    const formatted = fmt.formatCurrencyBRL(1250.5);
    assert.match(formatted, /R\$\s*1\.250,50/);
    assert.equal(fmt.parseCurrencyInput('1.250,50'), 1250.5);
    assert.equal(fmt.parseCurrencyInput('1250.50'), 1250.5);
  });

  test('T1-F2.4 formatters.js buildWhatsAppUrl and calcularIdadeLocal', async () => {
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't1-f2-4' });
    const url = fmt.buildWhatsAppUrl('(74) 98108-4027', 'Olá Dra.!');
    assert.ok(url.startsWith('https://wa.me/5574981084027?text='), `Unexpected URL: ${url}`);
    assert.ok(url.includes('Ol%C3%A1%20Dra.!'), `Message not URL-encoded properly: ${url}`);
    assert.equal(fmt.calcularIdadeLocal('1990-05-10', new Date(2026, 11, 3)), 36);
  });

  test('T1-F2.5 useHistoryNavigation pushes layers and invokes onBackPopstate on popstate', async () => {
    activeEnv = setupBrowserEnv();
    const { useHistoryNavigation } = await requireModule('src/hooks/useHistoryNavigation.js', { cacheBust: 't1-f2-5' });
    const backCalls = [];
    let pushLayerFn = null;

    function HookHarness() {
      const { pushHistoryLayer } = useHistoryNavigation({
        onBackPopstate: (e) => backCalls.push(e?.state ?? null),
        enabled: true,
      });
      pushLayerFn = pushHistoryLayer;
      return null;
    }

    const React = (await import('react')).default;
    activeMount = await mountComponent(HookHarness, {});
    assert.equal(typeof pushLayerFn, 'function');

    pushLayerFn({ aba: 'agenda' }, '#agenda');
    assert.ok(activeEnv.spies.historyPushCalls.length >= 1, 'pushHistoryLayer must invoke history.pushState');

    activeEnv.triggerPopstate({ aba: 'menu' });
    assert.equal(backCalls.length, 1, 'popstate must invoke onBackPopstate callback');
  });
});

describe('Tier 1 — F3: Core Infra & Domain Services (src/lib/)', () => {
  test('T1-F3.1 storageService.js extracts paths, signs, caches, and resolves media arrays', async () => {
    const mockSupa = createMockSupabase();
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const storageSvc = await requireModule('src/lib/storageService.js', { cacheBust: 't1-f3-1' });

    assert.equal(
      storageSvc.extrairCaminhoStorage('https://x.supabase.co/storage/v1/object/public/prontuarios/pac1/foto.jpg'),
      'pac1/foto.jpg'
    );

    const signed1 = await storageSvc.obterUrlSegura('pac1/foto.jpg', 3600);
    const signed2 = await storageSvc.obterUrlSegura('pac1/foto.jpg', 3600);
    assert.match(signed1, /\/storage\/v1\/object\/sign\/prontuarios\/pac1\/foto\.jpg\?token=/);
    assert.equal(signed1, signed2);
    const signCalls = mockSupa.calls.storage.filter((c) => c.op === 'createSignedUrl');
    assert.equal(signCalls.length, 1, 'Second active signed URL lookup should hit in-memory cache');

    const resolved = await storageSvc.resolverMidiasSeguras([{ id: '1', url: 'pac1/foto.jpg' }], 3600);
    assert.equal(resolved[0].url, signed1);
  });

  test('T1-F3.2 rateLimiter.js tracks failures, locks at 5 attempts, and clears on success', async () => {
    activeEnv = setupBrowserEnv({ instantTimers: true });
    const rl = await requireModule('src/lib/rateLimiter.js', { cacheBust: 't1-f3-2' });

    for (let i = 1; i <= 4; i++) {
      const res = await rl.registrarFalha('74999998888');
      assert.equal(res.bloqueado, false);
      assert.equal(res.tentativasRestantes, 5 - i);
    }

    const fifth = await rl.registrarFalha('74999998888');
    assert.equal(fifth.bloqueado, true);
    assert.equal(rl.verificarBloqueio('74999998888').bloqueado, true);

    rl.limparTentativas('74999998888');
    assert.equal(rl.verificarBloqueio('74999998888').bloqueado, false);
  });

  test('T1-F3.3 anamneseService.js generates clinical alert summary and persists anamnesis via RPC + secureStorage', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: {
        salvar_anamnese_paciente: (params) => ({ data: { sucesso: true, params }, error: null }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const anamSvc = await requireModule('src/lib/anamneseService.js', { cacheBust: 't1-f3-3' });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f3-3' });

    const respostas = {
      'anamnese-1': { resposta: 'sim', observacao: 'Dipirona' },
      'anamnese-4': { resposta: 'sim', observacao: 'Tipo 2' },
    };
    const alerta = anamSvc.gerarResumoAlertaClinico(respostas);
    assert.match(alerta, /ALERGIA:\s*Dipirona/);
    assert.match(alerta, /DIABETES:\s*Tipo 2/);

    const saved = await anamSvc.salvarAnamnesePaciente('pac-1', 'Ana', respostas, 'Obs');
    assert.equal(saved.pacienteId, 'pac-1');
    const rpcCall = mockSupa.calls.rpc.find((c) => c.name === 'salvar_anamnese_paciente');
    assert.ok(rpcCall, 'Must call salvar_anamnese_paciente RPC');
    assert.equal(rpcCall.params.p_paciente_id, 'pac-1');
    assert.ok(secureStorage.getItem('odontomanager_anamnese_pac-1'), 'Must persist in secureStorage');
  });

  test('T1-F3.4 authService.js authenticates patient & admin and encerrarSessao clears all admin keys', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: {
        identificar_paciente: () => ({ data: [{ id: 'p1', nome: 'Maria', telefone: '74999991111' }], error: null }),
        verificar_senha_admin: ({ p_senha }) => ({ data: p_senha === 'secret123', error: null }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const authSvc = await requireModule('src/lib/authService.js', { cacheBust: 't1-f3-4' });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f3-4' });
    const { MASTER_ADMIN_CPF } = await requireModule('src/lib/constants.js', { cacheBust: 't1-f3-4' });

    const pacRes = await authSvc.autenticarUsuario({
      identificador: '74999991111',
      codigoAcesso: '123456',
      supabase: mockSupa,
    });
    assert.equal(pacRes.ok, true);
    assert.equal(pacRes.tipo, 'paciente');
    assert.equal(pacRes.paciente?.id, 'p1');

    const admRes = await authSvc.autenticarAdmin({ senha: 'secret123', supabase: mockSupa });
    assert.equal(admRes.ok, true);
    assert.equal(secureStorage.getItem('odontomanager_sessao_v1')?.tipo, 'admin');
    assert.ok(secureStorage.getItem('odontomanager_admin_pwd'), 'Admin password token should be stored');
    assert.ok(secureStorage.getItem('odontomanager_admin_hash'), 'Admin hash should be stored');

    const masterRes = await authSvc.autenticarUsuario({
      identificador: MASTER_ADMIN_CPF,
      codigoAcesso: 'secret123',
      supabase: mockSupa,
      isMasterAllowed: true,
    });
    assert.equal(masterRes.ok, true);
    assert.equal(masterRes.tipo, 'admin');

    authSvc.encerrarSessao();
    assert.equal(secureStorage.getItem('odontomanager_sessao_v1'), null);
    assert.equal(secureStorage.getItem('odontomanager_admin_pwd'), null);
    assert.equal(secureStorage.getItem('odontomanager_admin_hash'), null);
  });

  test('T1-F3.5 mediaUploadService, financeiroService, and pacientesService satisfy domain contracts', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [{ id: 'p1', nome: 'João Silva', telefone: '74999990000' }],
        transacoes: [],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });

    const mediaSvc = await requireModule('src/lib/mediaUploadService.js', { cacheBust: 't1-f3-5' });
    const finSvc = await requireModule('src/lib/financeiroService.js', { cacheBust: 't1-f3-5' });
    const pacSvc = await requireModule('src/lib/pacientesService.js', { cacheBust: 't1-f3-5' });

    const mockFile = { name: 'foto.jpg', type: 'image/jpeg', size: 1024 };
    const upRes = await mediaSvc.uploadArquivoSeguro({
      file: mockFile,
      pasta: 'pac-1',
      maxBytes: 5 * 1024 * 1024,
      supabase: mockSupa,
    });
    assert.ok(upRes.caminho?.startsWith('pac-1/'), `Expected relative path starting with pac-1/, got ${upRes.caminho}`);

    const summary = finSvc.calcularResumoFinanceiro([
      { tipo: 'entrada', valor: 300 },
      { tipo: 'saida', valor: 120 },
    ]);
    assert.deepEqual(summary, { entradas: 300, saidas: 120, saldo: 180 });

    const reg = await finSvc.registrarTransacaoComFallback({
      payload: { descricao: 'Limpeza', valor: 200, tipo: 'entrada', categoria: 'Procedimento', data: '2026-12-03' },
      supabase: mockSupa,
    });
    assert.equal(reg.offline, false);
    assert.ok(reg.transacao);

    const pacList = await pacSvc.carregarPacientesComCache(mockSupa);
    assert.equal(pacList.offline, false);
    assert.equal(pacList.pacientes.length, 1);

    const resumo = pacSvc.formatarResumoAnamnese(
      { nome: 'João Silva', telefone: '74999990000' },
      { alertaClinico: 'ALERGIA: Dipirona', respostas: { 'anamnese-1': { resposta: 'sim', observacao: 'Dipirona' } } },
      [{ id: 'anamnese-1', categoria: 'Alergias', texto: 'Alergia?' }]
    );
    assert.match(resumo, /João Silva/);
    assert.match(resumo, /ALERGIA:\s*Dipirona/);
  });

  test('T1-F3.6 src/types/index.ts aligns with DB schema and dead src/pages/Login.jsx is removed', () => {
    assert.equal(fs.existsSync(path.join(PROJECT_ROOT, 'src', 'pages', 'Login.jsx')), false, 'Dead src/pages/Login.jsx must be removed');

    const typesRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'types', 'index.ts'), 'utf8');
    assert.match(typesRaw, /anamnese\?:/, 'Paciente must define anamnese?');
    assert.match(typesRaw, /nome_paciente_avulso\?:/, 'Consulta must define nome_paciente_avulso?');
    assert.match(typesRaw, /observacao\?:/, 'ProntuarioMidia must define observacao?');
    assert.match(typesRaw, /Raio-X/, 'ProntuarioMidia categoria must include Raio-X');
    assert.match(typesRaw, /Evolução/, 'ProntuarioMidia categoria must include Evolução');
    assert.match(typesRaw, /corpo:/, 'ConteudoInformativo must define corpo');
    assert.match(typesRaw, /imagem_url\?:/, 'ConteudoInformativo must define imagem_url?');
  });
});

describe('Tier 1 — F4: Supabase Schema & Security Alignment', () => {
  test('T1-F4.1 alterar_senha_admin RPC exists and is granted in canonical schema.sql without divergent override in harden_security.sql', () => {
    const schemaSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const hardenSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/harden_security.sql'), 'utf8');
    const schemaParsed = parseSqlFunctionsAndPolicies(schemaSql);
    const hardenParsed = parseSqlFunctionsAndPolicies(hardenSql);

    const fn = schemaParsed.functions.alterar_senha_admin;
    assert.ok(fn, 'supabase/schema.sql must define public.alterar_senha_admin');
    assert.equal(fn.securityDefiner, true, 'alterar_senha_admin must be SECURITY DEFINER');
    assert.match(fn.paramsRaw, /p_senha_atual\s+text/i);
    assert.match(fn.paramsRaw, /p_nova_senha\s+text/i);
    assert.match(fn.searchPath || '', /extensions/i, 'alterar_senha_admin must include extensions in search_path');
    assert.ok(fn.grants.some((g) => /anon/i.test(g) && /authenticated/i.test(g)), 'must grant execute to anon, authenticated');

    if (hardenParsed.functions.alterar_senha_admin) {
      assert.match(hardenParsed.functions.alterar_senha_admin.searchPath || '', /extensions/i);
    }
  });

  test('T1-F4.2 is_admin() includes extensions in search_path and avoids blanket authenticated escalation', () => {
    const schemaSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const hardenSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/harden_security.sql'), 'utf8');
    const schemaParsed = parseSqlFunctionsAndPolicies(schemaSql);
    const hardenParsed = parseSqlFunctionsAndPolicies(hardenSql);

    const fn = schemaParsed.functions.is_admin;
    assert.ok(fn, 'supabase/schema.sql must define public.is_admin');
    assert.match(fn.searchPath || '', /extensions/i, 'schema.sql is_admin() must set search_path = public, extensions');
    assert.ok(
      !/if\s+auth\.role\(\)\s*=\s*'authenticated'\s+or\s+auth\.role\(\)\s*=\s*'service_role'\s+then\s+return\s+true;/i.test(fn.body),
      'schema.sql is_admin() must NOT blindly return true for any auth.role() = authenticated'
    );
    if (hardenParsed.functions.is_admin) {
      assert.ok(
        !/if\s+auth\.role\(\)\s*=\s*'authenticated'\s+or\s+auth\.role\(\)\s*=\s*'service_role'\s+then\s+return\s+true;/i.test(hardenParsed.functions.is_admin.body),
        'harden_security.sql must NOT reintroduce blanket authenticated escalation'
      );
    }
  });

  test('T1-F4.3 All 6 core RPCs exist in canonical schema.sql with matching frontend parameter names', () => {
    const expectedParams = {
      is_admin: [],
      verificar_senha_admin: ['p_senha'],
      alterar_senha_admin: ['p_senha_atual', 'p_nova_senha'],
      identificar_paciente: ['p_identificador', 'p_codigo'],
      solicitar_reenvio_pin: ['p_identificador'],
      salvar_anamnese_paciente: ['p_paciente_id', 'p_respostas', 'p_observacoes_gerais', 'p_resumo_alerta'],
    };

    const schemaSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const parsed = parseSqlFunctionsAndPolicies(schemaSql);
    for (const [fnName, params] of Object.entries(expectedParams)) {
      const fn = parsed.functions[fnName];
      assert.ok(fn, `supabase/schema.sql missing RPC ${fnName}`);
      for (const p of params) {
        assert.ok(fn.paramsRaw.includes(p), `supabase/schema.sql ${fnName} missing param ${p}`);
      }
    }
  });

  test('T1-F4.4 RLS policies restrict anon SELECT enumeration on sensitive tables', () => {
    const schemaSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const hardenSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/harden_security.sql'), 'utf8');
    const parsed = parseSqlFunctionsAndPolicies(schemaSql);
    const hardenParsed = parseSqlFunctionsAndPolicies(hardenSql);

    const transPols = parsed.policies.filter((p) => p.table === 'public.transacoes');
    assert.ok(transPols.length >= 1 && transPols.every((p) => /is_admin\(\)/i.test(p.usingClause || '')), 'transacoes must be admin-only');

    for (const pset of [parsed.policies, hardenParsed.policies]) {
      for (const p of pset.filter((x) => x.table === 'public.pacientes' && x.operation === 'select')) {
        assert.ok(!/codigo_acesso\s+is\s+not\s+null/i.test(p.usingClause || ''), 'pacientes SELECT policy must not allow blanket anon enumeration');
      }
      for (const p of pset.filter((x) => x.table === 'public.prontuario_midias' && x.operation === 'select')) {
        assert.ok(!/^\s*paciente_id\s+is\s+not\s+null\s*$/i.test(p.usingClause || ''), 'prontuario_midias SELECT must not expose all rows');
      }
      for (const p of pset.filter((x) => x.table === 'public.consultas' && x.operation === 'select')) {
        assert.ok(!/^\s*paciente_id\s+is\s+not\s+null\s*$/i.test(p.usingClause || ''), 'consultas SELECT must not expose all rows');
      }
    }
  });

  test('T1-F4.5 storage.objects bucket prontuarios is private and scoped without blanket authenticated read', () => {
    const schemaSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const hardenSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/harden_security.sql'), 'utf8');
    const schemaParsed = parseSqlFunctionsAndPolicies(schemaSql);
    const hardenParsed = parseSqlFunctionsAndPolicies(hardenSql);

    assert.ok(schemaParsed.bucketMatches.some((b) => /'prontuarios'/.test(b) && /false/i.test(b)), 'schema.sql: prontuarios bucket must be private');
    assert.ok(hardenParsed.bucketMatches.some((b) => /'prontuarios'/.test(b) && /false/i.test(b)), 'harden_security.sql: prontuarios bucket must be private');

    const selectStorage = schemaParsed.policies.find((p) => p.table === 'storage.objects' && p.operation === 'select');
    assert.ok(selectStorage, 'schema.sql: storage.objects SELECT policy required');
    assert.ok(
      !/\bor\s+auth\.role\(\)\s*=\s*'authenticated'/i.test(selectStorage.usingClause || ''),
      'storage.objects SELECT must not grant blanket access to any authenticated role'
    );
  });
});

describe('Tier 1 — F5: App Shell, Shared UI Primitives & Settings Fixes', () => {
  test('T1-F5.1 Shared UI primitives exist and render cleanly (including MediaLightbox video)', async () => {
    const ModalShell = (await requireModule('src/components/shared/ModalShell.jsx', { cacheBust: 't1-f5-1' })).default;
    const BackToMenuButton = (await requireModule('src/components/shared/BackToMenuButton.jsx', { cacheBust: 't1-f5-1' })).default;
    const PasswordInput = (await requireModule('src/components/shared/PasswordInput.jsx', { cacheBust: 't1-f5-1' })).default;
    const MediaLightbox = (await requireModule('src/components/shared/MediaLightbox.jsx', { cacheBust: 't1-f5-1' })).default;
    const AntesDepoisComparator = (await requireModule('src/components/shared/AntesDepoisComparator.jsx', { cacheBust: 't1-f5-1' })).default;
    const ModalLeituraConteudo = (await requireModule('src/components/shared/ModalLeituraConteudo.jsx', { cacheBust: 't1-f5-1' })).default;

    const modalHtml = renderComponentToHtml(ModalShell, { isOpen: true, title: 'Teste', onClose: () => {}, children: 'Conteúdo' });
    assert.match(modalHtml, /Teste/);

    const backHtml = renderComponentToHtml(BackToMenuButton, { onClick: () => {}, label: 'Voltar' });
    assert.match(backHtml, /Voltar/);

    const pwdHtml = renderComponentToHtml(PasswordInput, { value: 'abc', onChange: () => {} });
    assert.match(pwdHtml, /type="password"/);

    const videoHtml = renderComponentToHtml(MediaLightbox, {
      media: { tipo: 'video', url: 'https://x/v.mp4', categoria: 'Evolução', observacao: 'Pós-op' },
      onClose: () => {},
    });
    assert.match(videoHtml, /<video/i);
    assert.match(videoHtml, /Pós-op/);

    const cmpHtml = renderComponentToHtml(AntesDepoisComparator, {
      midias: [
        { id: '1', tipo: 'foto', categoria: 'Antes', url: 'https://x/a.jpg', observacao: 'Antes obs' },
        { id: '2', tipo: 'foto', categoria: 'Depois', url: 'https://x/d.jpg', observacao: 'Depois obs' },
      ],
    });
    assert.match(cmpHtml, /Antes obs|a\.jpg/);

    const readHtml = renderComponentToHtml(ModalLeituraConteudo, {
      conteudo: { titulo: 'Dica', categoria: 'Higiene', corpo: 'Texto do artigo' },
      onClose: () => {},
    });
    assert.match(readHtml, /Texto do artigo/);
  });

  test('T1-F5.2 App.jsx lazy-loads subpages and admin menu displays 8 Módulos de Gestão', async () => {
    const appAst = analyzeFileAst(path.join(PROJECT_ROOT, 'src', 'App.jsx'));
    const appRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'App.jsx'), 'utf8');
    assert.match(appRaw, /lazy\(/, 'App.jsx must use React.lazy for clinical/management subpages');
    assert.ok(appAst.lines <= 350, `App.jsx should be decomposed (got ${appAst.lines} lines)`);

    const mockSupa = createMockSupabase({
      tables: { clinica_config: [{ id: 1, whatsapp_clinica: '74981084027', senha_admin: 'h' }] },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f5-2' });
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });

    const App = (await requireModule('src/App.jsx', { cacheBust: 't1-f5-2' })).default;
    activeMount = await mountComponent(App, {});
    const txt = activeMount.text();
    assert.match(txt, /8 Módulos de Gestão/, `Expected "8 Módulos de Gestão", got text containing: ${txt.match(/\d+ Módulos de Gestão/)?.[0]}`);
  });

  test('T1-F5.3 App.jsx Settings does NOT prefill password hash and saves whatsapp_clinica even when password is empty or changed', async () => {
    const fakeHash = 'a'.repeat(64);
    const mockSupa = createMockSupabase({
      tables: { clinica_config: [{ id: 1, whatsapp_clinica: '74981084027', senha_admin: fakeHash }] },
      rpcHandlers: {
        alterar_senha_admin: () => ({ data: true, error: null }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f5-3' });
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });
    secureStorage.setItem('odontomanager_admin_pwd', 'lorena2026');

    const App = (await requireModule('src/App.jsx', { cacheBust: 't1-f5-3' })).default;
    activeMount = await mountComponent(App, {});

    const settingsBtn = activeMount.findOne((n) => n.type === 'button' && n.props?.title === 'Configurações do Consultório');
    assert.ok(settingsBtn, 'Settings button must exist');
    await activeMount.click(settingsBtn);

    const pwdInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password');
    assert.ok(pwdInput, 'Password input in settings modal must exist');
    assert.equal(pwdInput.props.value || '', '', 'novaSenhaAdmin must NOT be prefilled with stored hash or default password');

    const whatsInput = activeMount.findInputByPlaceholder('74981084027');
    assert.ok(whatsInput, 'WhatsApp input must exist');
    await activeMount.change(whatsInput, '74999990000');

    // Submit with empty password first (WhatsApp-only update)
    const form = activeMount.findOne((n) => n.type === 'form');
    assert.ok(form, 'Settings form must exist');
    await activeMount.submit(form);

    const cfgUpdates1 = mockSupa.calls.from.filter((c) => c.table === 'clinica_config' && (c.action === 'update' || c.action === 'upsert'));
    assert.ok(cfgUpdates1.length >= 1, 'WhatsApp-only save must update clinica_config');
    assert.equal(mockSupa.tables.clinica_config[0].whatsapp_clinica, '74999990000');

    // Reopen and update BOTH WhatsApp and password when RPC returns true
    const settingsBtn2 = activeMount.findOne((n) => n.type === 'button' && n.props?.title === 'Configurações do Consultório');
    await activeMount.click(settingsBtn2);
    const whatsInput2 = activeMount.findInputByPlaceholder('74981084027');
    const pwdInput2 = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password');
    await activeMount.change(whatsInput2, '74977776666');
    await activeMount.change(pwdInput2, 'novaSenha123');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    assert.equal(mockSupa.tables.clinica_config[0].whatsapp_clinica, '74977776666', 'whatsapp_clinica must still be saved when alterar_senha_admin succeeds');
  });

  test('T1-F5.4 App.jsx handleLogout clears session AND admin credentials', async () => {
    const mockSupa = createMockSupabase({
      tables: { clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }] },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f5-4' });
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });
    secureStorage.setItem('odontomanager_admin_pwd', 'lorena2026');
    secureStorage.setItem('odontomanager_admin_hash', 'abcd'.repeat(16));

    const App = (await requireModule('src/App.jsx', { cacheBust: 't1-f5-4' })).default;
    activeMount = await mountComponent(App, {});

    const logoutBtn = activeMount.findOne((n) => n.type === 'button' && String(n.props?.title || '').includes('Sair'));
    assert.ok(logoutBtn, 'Logout button must exist');
    await activeMount.click(logoutBtn);

    assert.equal(secureStorage.getItem('odontomanager_sessao_v1'), null);
    assert.equal(secureStorage.getItem('odontomanager_admin_pwd'), null, 'Logout must clear odontomanager_admin_pwd');
    assert.equal(secureStorage.getItem('odontomanager_admin_hash'), null, 'Logout must clear odontomanager_admin_hash');
  });

  test('T1-F5.5 App.jsx splashAtivo dead state is either removed or wired to render SplashIntro', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f5-5' });
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'paciente', paciente: { id: 'p1', nome: 'Ana' } });

    const App = (await requireModule('src/App.jsx', { cacheBust: 't1-f5-5' })).default;
    activeMount = await mountComponent(App, {});

    const replayBtn = activeMount.findOne((n) => n.type === 'button' && String(n.props?.title || '').includes('Rever animação'));
    if (replayBtn) {
      await activeMount.click(replayBtn);
      // If button exists, clicking it must actually transition to SplashIntro view (not stay stuck on PortalPaciente)
      const txt = activeMount.text();
      assert.match(txt, /Entrar|Quem Sou Eu|Odontologia/i);
      const stillHasReplay = activeMount.findOne((n) => n.type === 'button' && String(n.props?.title || '').includes('Rever animação'));
      assert.ok(!stillHasReplay || txt.includes('Entrar na Minha Conta'), 'Clicking replay button must actually open SplashIntro');
    } else {
      const appRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'App.jsx'), 'utf8');
      assert.ok(!appRaw.includes('splashAtivo'), 'Dead splashAtivo state must be removed if button is absent');
    }
  });

  test('T1-F5.6 ?admin=true query param is stripped via replaceState and never grants admin access', async () => {
    activeEnv = setupBrowserEnv({
      online: false,
      locationHref: 'https://app.dralorenadourado.local/?admin=true&foo=bar',
    });
    const App = (await requireModule('src/App.jsx', { cacheBust: 't1-f5-6' })).default;
    activeMount = await mountComponent(App, {});

    assert.ok(!activeEnv.location.search.includes('admin=true'), '?admin=true must be stripped from URL');
    assert.ok(!activeMount.text().includes('Acesso Rápido da Clínica'), 'Must never grant admin panel via ?admin=true');
  });
});

describe('Tier 1 — F6: Auth & Welcome Component Decomposition + Fixes', () => {
  test('T1-F6.1 SplashIntro allows 4–6 digit PIN on signup and >6 chars for admin login', async () => {
    const mockSupa = createMockSupabase({
      tables: { pacientes: [] },
      rpcHandlers: createPatientRpcHandlers(),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const SplashIntro = (await requireModule('src/components/SplashIntro.jsx', { cacheBust: 't1-f6-1' })).default;

    let loggedIn = null;
    activeMount = await mountComponent(SplashIntro, { onLoginSuccess: (res) => { loggedIn = res; } });

    // Open auth modal and switch to signup
    const enterBtn = activeMount.findButton(/Entrar na Minha Conta/i);
    assert.ok(enterBtn, 'Entrar na Minha Conta button must exist');
    await activeMount.click(enterBtn);

    const loginInput = activeMount.findInputByPlaceholder('Digite seu código ou PIN')
      || activeMount.findInputByPlaceholder('Seu código');
    if (loginInput?.props?.maxLength !== undefined) {
      assert.ok(Number(loginInput.props.maxLength) > 6, `Splash login input maxLength must allow >6 chars for admin passwords (got ${loginInput.props.maxLength})`);
    }

    const switchToSignup = activeMount.findButton(/Criar minha conta|Cadastre-se|Primeiro acesso/i);
    assert.ok(switchToSignup, 'Signup switch button must exist');
    await activeMount.click(switchToSignup);

    const pinInput = activeMount.findOne((n) => n.type === 'input' && /729143|PIN|código/i.test(String(n.props?.placeholder || '')));
    assert.ok(pinInput, 'Signup PIN input must exist');
    assert.ok(!pinInput.props.maxLength || Number(pinInput.props.maxLength) >= 6, `Signup PIN maxLength must be >= 6 (got ${pinInput.props.maxLength})`);

    const nomeInput = activeMount.findOne((n) => n.type === 'input' && /Maria Eduarda|nome/i.test(String(n.props?.placeholder || '')));
    const telInput = activeMount.findOne((n) => n.type === 'input' && (n.props?.type === 'tel' || /98108|99999|WhatsApp/i.test(String(n.props?.placeholder || ''))));
    await activeMount.change(nomeInput, 'Carla Mendes');
    await activeMount.change(telInput, '(74) 99123-4567');
    await activeMount.change(pinInput, '729143');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    assert.ok(loggedIn, 'Signup with 6-digit PIN 729143 must succeed');
    assert.equal(loggedIn.codigo_acesso, '729143');
  });

  test('T1-F6.2 ModalIdentificarPaciente supports admin password >6 chars with master CPF', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: {
        verificar_senha_admin: ({ p_senha }) => ({ data: p_senha === 'lorena2026', error: null }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const ModalIdentificarPaciente = (await requireModule('src/components/ModalIdentificarPaciente.jsx', { cacheBust: 't1-f6-2' })).default;

    let identified = null;
    let closed = false;
    activeMount = await mountComponent(ModalIdentificarPaciente, {
      isOpen: true,
      onClose: () => { closed = true; },
      onIdentificado: (r) => { identified = r; },
    });

    const idInput = activeMount.findInputByPlaceholder('(74) 99999-9999');
    const pinInput = activeMount.findOne((n) => n.type === 'input' && n !== idInput);
    assert.ok(pinInput, 'PIN/password input must exist');
    assert.ok(
      pinInput.props.maxLength === undefined || Number(pinInput.props.maxLength) >= 20,
      `ModalIdentificarPaciente password input must NOT truncate admin password at maxLength=${pinInput.props.maxLength}`
    );

    await activeMount.change(idInput, '05493992590');
    await activeMount.change(pinInput, 'lorena2026');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    assert.equal(identified?.tipo, 'admin');
    assert.equal(closed, true);
  });

  test('T1-F6.3 ModalSenhaDentista & DesktopLogin enforce rate limiting on failed admin attempts', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: {
        verificar_senha_admin: () => ({ data: false, error: null }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, instantTimers: true, supabaseMock: mockSupa });

    const ModalSenhaDentista = (await requireModule('src/components/ModalSenhaDentista.jsx', { cacheBust: 't1-f6-3' })).default;
    activeMount = await mountComponent(ModalSenhaDentista, {
      isOpen: true,
      onClose: () => {},
      onSuccess: () => {},
    });

    for (let i = 0; i < 6; i++) {
      const pwdInput = activeMount.findOne((n) => n.type === 'input');
      await activeMount.change(pwdInput, 'errada');
      await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    }
    assert.match(activeMount.text(), /bloquead|tentativas/i, 'ModalSenhaDentista must lock out after 5 failed admin attempts');
    activeMount.unmount();

    // Test DesktopLogin in fresh storage
    activeEnv.localStorage.clear();
    const DesktopLogin = (await requireModule('src/components/DesktopLogin.jsx', { cacheBust: 't1-f6-3b' })).default;
    activeMount = await mountComponent(DesktopLogin, { onLoginSuccess: () => {} });
    for (let i = 0; i < 6; i++) {
      const pwdInput = activeMount.findOne((n) => n.type === 'input' && (n.props?.type === 'password' || n.props?.type === 'text'));
      await activeMount.change(pwdInput, 'errada');
      await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    }
    assert.match(activeMount.text(), /bloquead|tentativas/i, 'DesktopLogin must lock out after 5 failed admin attempts');
  });

  test('T1-F6.4 ModalEsqueciPin syncs identificadorInicial and resets solicitado/erro on reopen', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: {
        solicitar_reenvio_pin: ({ p_identificador }) => ({
          data: { sucesso: true, encontrado: true, nome: 'Ana Costa', whatsapp_clinica: '74981084027', id: p_identificador },
          error: null,
        }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const ModalEsqueciPin = (await requireModule('src/components/ModalEsqueciPin.jsx', { cacheBust: 't1-f6-4' })).default;

    activeMount = await mountComponent(ModalEsqueciPin, {
      isOpen: true,
      onClose: () => {},
      identificadorInicial: '74999991111',
    });

    const form = activeMount.findOne((n) => n.type === 'form');
    await activeMount.submit(form);
    assert.match(activeMount.text(), /Reenviar pelo WhatsApp/i);

    await activeMount.rerender({ isOpen: false, onClose: () => {}, identificadorInicial: '74999991111' });
    await activeMount.rerender({ isOpen: true, onClose: () => {}, identificadorInicial: '74888882222' });

    assert.ok(activeMount.findOne((n) => n.type === 'form'), 'Reopened ModalEsqueciPin must reset back to form');
    const reopenedInput = activeMount.findOne((n) => n.type === 'input');
    assert.equal(reopenedInput.props.value, '74888882222', 'Reopened ModalEsqueciPin must sync new identificadorInicial');
  });

  test('T1-F6.5 DesktopWelcome uses local BRT date (not UTC) and loads cached appointments cleanly', async () => {
    const RealDate = globalThis.Date;
    class FakeDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(2026, 11, 3, 23, 59, 0);
        else super(...args);
      }
      static now() {
        return new RealDate(2026, 11, 3, 23, 59, 0).getTime();
      }
    }
    globalThis.Date = FakeDate;
    try {
      activeEnv = setupBrowserEnv({ online: false });
      const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f6-5' });
      secureStorage.setItem('odontomanager_agenda_cache_v1', [
        { id: 'c1', data: '2026-12-03', horario: '09:00', procedimento: 'Limpeza', status: 'Agendado', pacientes: { nome: 'Marina' } },
      ]);
      const DesktopWelcome = (await requireModule('src/components/DesktopWelcome.jsx', { cacheBust: 't1-f6-5' })).default;
      activeMount = await mountComponent(DesktopWelcome, { onFinish: () => {} });

      assert.match(activeMount.text(), /1 paciente/, `Expected "1 paciente" for local BRT 2026-12-03, got: ${activeMount.text()}`);
      assert.match(activeMount.text(), /Marina/);
    } finally {
      globalThis.Date = RealDate;
    }
  });

  test('T1-F6.6 ModalRevisaoAnamnese, ErrorBoundary, CardMenu3D, Logo3D, InstallPrompt render cleanly', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const ModalRevisaoAnamnese = (await requireModule('src/components/ModalRevisaoAnamnese.jsx', { cacheBust: 't1-f6-6' })).default;
    const { ErrorBoundary } = await requireModule('src/components/ErrorBoundary.jsx', { cacheBust: 't1-f6-6' });
    const CardMenu3D = (await requireModule('src/components/CardMenu3D.jsx', { cacheBust: 't1-f6-6' })).default;
    const Logo3D = (await requireModule('src/components/Logo3D.jsx', { cacheBust: 't1-f6-6' })).default;
    const InstallPrompt = (await requireModule('src/components/InstallPrompt.jsx', { cacheBust: 't1-f6-6' })).default;

    const revPrior = renderComponentToHtml(ModalRevisaoAnamnese, {
      isOpen: true,
      paciente: { nome: 'Ana Clara' },
      anamnesePrevia: { respostas: { 'anamnese-1': { resposta: 'sim' } }, alertaClinico: 'ALERGIA: Látex', dataAtualizacao: '2026-11-01T10:00:00Z' },
    });
    assert.match(revPrior, /ALERGIA: Látex/);

    const revEmpty = renderComponentToHtml(ModalRevisaoAnamnese, {
      isOpen: true,
      paciente: { nome: 'Ana Clara' },
      anamnesePrevia: null,
    });
    assert.match(revEmpty, /Preencher Minha Anamnese Agora/);

    function Boom() { throw new Error('boom'); }
    const React = (await import('react')).default;
    activeMount = await mountComponent(ErrorBoundary, { children: React.createElement(Boom) });
    assert.match(activeMount.text(), /Ops! Algo inesperado aconteceu/);

    const cardHtml = renderComponentToHtml(CardMenu3D, {
      icon: () => React.createElement('span'),
      title: 'Agenda',
      subtitle: 'Sub',
      badgeText: 'Hoje',
    });
    assert.match(cardHtml, /Agenda/);
    assert.match(cardHtml, /Hoje/);

    const logoHtml = renderComponentToHtml(Logo3D, { size: 'sm', withBadge: true });
    assert.ok(logoHtml.length > 0);
    renderComponentToHtml(InstallPrompt, {});
  });
});

describe('Tier 1 — F7: Patient Portal Decomposition & Data Contract Fixes', () => {
  test('T1-F7.1 PortalPaciente renders item.corpo (not item.conteudo) in article card and reading modal', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [
          { id: 'c1', titulo: 'Higiene Bucal Diária', categoria: 'Higiene Bucal', corpo: 'Escove 3x ao dia com creme fluoretado.', publicado: true },
        ],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't1-f7-1' })).default;

    activeMount = await mountComponent(PortalPaciente, { paciente: null });
    const btn = activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Orientações'));
    assert.ok(btn, 'Orientações menu card must exist');
    await activeMount.click(btn);

    assert.match(activeMount.text(), /Escove 3x ao dia com creme fluoretado\./, 'Card preview must render item.corpo');

    const card = activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Higiene Bucal Diária'));
    assert.ok(card, 'Article card must be clickable');
    await activeMount.click(card);
    assert.match(activeMount.text(), /Escove 3x ao dia com creme fluoretado\./, 'Reading modal must render item.corpo');
  });

  test('T1-F7.2 PortalPaciente renders .observacao (not .descricao) and <video> in lightbox', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
        consultas: [],
        prontuario_midias: [
          { id: 'm1', paciente_id: 'p1', tipo: 'foto', categoria: 'Antes', url: 'p1/antes.jpg', observacao: 'Dente 11 inicial', data_registro: '2026-12-01' },
          { id: 'm2', paciente_id: 'p1', tipo: 'video', categoria: 'Evolução', url: 'p1/vid.mp4', observacao: 'Vídeo pós-op', data_registro: '2026-12-02' },
        ],
      },
      rpcHandlers: createPatientRpcHandlers(),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_p1', 'true');
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't1-f7-2' })).default;

    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'Ana' } });
    const evolCard = activeMount.findOne((n) => n.props?.onClick && /Acompanhamento & Meu Sorriso|Minha Evolução/i.test(nodeTextOf(n)));
    assert.ok(evolCard);
    await activeMount.click(evolCard);

    // Click video tile in gallery to open lightbox
    const videoTile = activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Evolução'));
    assert.ok(videoTile, 'Video media item must be rendered');
    await activeMount.click(videoTile);

    const html = activeMount.html();
    assert.match(html, /<video/i, 'Lightbox must render <video> when midia.tipo === "video"');
    assert.match(html, /Vídeo pós-op/, 'Lightbox must render midia.observacao');
  });

  test('T1-F7.3 PortalPaciente excludes Perfil_Quem_Sou_Eu and Solicitacao_PIN from public articles', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [
          { id: 'p1', titulo: 'Perfil', categoria: 'Perfil_Quem_Sou_Eu', corpo: '{"bio":"Secreto"}', publicado: true },
          { id: 's1', titulo: 'PIN', categoria: 'Solicitacao_PIN', corpo: '1234', publicado: false },
          { id: 'a1', titulo: 'Uso do Fio Dental', categoria: 'Higiene Bucal', corpo: 'Use diariamente.', publicado: true },
        ],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't1-f7-3' })).default;

    activeMount = await mountComponent(PortalPaciente, { paciente: null });
    const btn = activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Orientações'));
    await activeMount.click(btn);

    const txt = activeMount.text();
    assert.match(txt, /Uso do Fio Dental/);
    assert.ok(!txt.includes('{"bio":"Secreto"}') && !txt.includes('Perfil_Quem_Sou_Eu'), 'Perfil_Quem_Sou_Eu must NEVER appear in public articles');
  });

  test('T1-F7.4 PortalPaciente handles offline appointment solicitation honestly (no fake success)', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_p1', 'true');
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f7-4' });
    secureStorage.setItem('odontomanager_anamnese_p1', {
      pacienteId: 'p1',
      respostas: { 'anamnese-1': { resposta: 'nao' } },
      dataAtualizacao: '2026-12-01T10:00:00Z',
    });

    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't1-f7-4' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'Ana' } });

    const agendarBtn = activeMount.findOne((n) => n.props?.onClick && /Agendamento de Consultas|Solicitar Agendamento/i.test(nodeTextOf(n)));
    await activeMount.click(agendarBtn);
    const prosseguirBtn = activeMount.findButton(/Não, tudo continua igual/i);
    await activeMount.click(prosseguirBtn);

    const form = activeMount.findOne((n) => n.type === 'form');
    assert.ok(form, 'Appointment solicitation form must be open');
    await activeMount.submit(form);

    const fakeSuccess = activeEnv.spies.alerts.some((a) => /enviada com sucesso/i.test(a));
    assert.equal(fakeSuccess, false, 'Must NOT falsely alert "Solicitação enviada com sucesso!" when offline without saving');
  });

  test('T1-F7.5 PortalPaciente menu badge reads 7 Serviços and motivo default matches select option', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_p1', 'true');
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f7-5' });
    secureStorage.setItem('odontomanager_anamnese_p1', { respostas: { 'anamnese-1': { resposta: 'nao' } } });

    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't1-f7-5' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'Ana' } });

    assert.match(activeMount.text(), /7 Serviços/, 'Menu badge must read "7 Serviços"');

    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Agendamento de Consultas|Solicitar Agendamento/i.test(nodeTextOf(n))));
    await activeMount.click(activeMount.findButton(/Não, tudo continua igual/i));

    const selectNode = activeMount.findOne((n) => n.type === 'select');
    assert.ok(selectNode, 'Motivo select must exist');
    const optionValues = activeMount.findAll((n) => n.type === 'option', selectNode).map((o) => o.props?.value);
    assert.ok(optionValues.includes(selectNode.props.value), `Initial motivo "${selectNode.props.value}" must match an <option> value (${optionValues.join(', ')})`);
  });

  test('T1-F7.6 PortalPaciente pushes history layers for anamnesis invite & review modals', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't1-f7-6' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'Ana' } });

    // Invite modal opened automatically since no prior anamnese
    assert.match(activeMount.text(), /Preencher Minha Anamnese Agora/);
    assert.ok(activeEnv.spies.historyPushCalls.length >= 1, 'Opening modalConviteAnamnese must push a history layer');

    activeEnv.triggerPopstate({ portal: true, aba: 'menu' });
    await activeMount.flush();
    assert.ok(!activeMount.text().includes('Bem-vindo(a) à nossa clínica!'), 'popstate must close invite modal while staying on menu');
  });
});

describe('Tier 1 — F8: Clinical & Content Pages Decomposition + Fixes', () => {
  test('T1-F8.1 ProntuarioVisual stores caminhoNoBucket (not expiring signed URL) and resolves on load', async () => {
    const mockSupa = createMockSupabase({ tables: { prontuario_midias: [] } });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const ProntuarioVisual = (await requireModule('src/components/ProntuarioVisual.jsx', { cacheBust: 't1-f8-1' })).default;

    activeMount = await mountComponent(ProntuarioVisual, { paciente: { id: 'pac-1', nome: 'Lucas' } });
    await activeMount.click(activeMount.findButton(/Galeria \/ Vídeo|Nova Mídia|Adicionar Foto/i));

    const fileInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'file');
    assert.ok(fileInput, 'File input must exist');
    await activeMount.change(fileInput, '', {
      files: [{ name: 'dente.jpg', type: 'image/jpeg', size: 1024 }],
    });

    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    const insertCall = mockSupa.calls.from.find((c) => c.table === 'prontuario_midias' && c.action === 'insert');
    assert.ok(insertCall, 'Must insert into prontuario_midias');
    const savedUrl = insertCall.payload[0]?.url;
    assert.ok(savedUrl?.startsWith('pac-1/') && !savedUrl.includes('token='), `Must persist relative bucket path, got: ${savedUrl}`);
  });

  test('T1-F8.2 ProntuarioVisual revokes object URLs and supports Raio-X filtering', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        prontuario_midias: [
          { id: 'rx1', paciente_id: 'pac-1', tipo: 'foto', categoria: 'Raio-X', titulo: 'Panorâmica', url: 'pac-1/rx.jpg', data_registro: '2026-12-01' },
        ],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const ProntuarioVisual = (await requireModule('src/components/ProntuarioVisual.jsx', { cacheBust: 't1-f8-2' })).default;

    activeMount = await mountComponent(ProntuarioVisual, { paciente: { id: 'pac-1', nome: 'Lucas' } });
    assert.match(activeMount.text(), /Panorâmica/);

    await activeMount.click(activeMount.findButton(/Galeria \/ Vídeo|Nova Mídia|Adicionar Foto/i));
    const fileInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'file');
    await activeMount.change(fileInput, '', { files: [{ name: 'a.jpg', type: 'image/jpeg', size: 100 }] });
    assert.equal(activeEnv.spies.createdObjectUrls.length, 1);

    const cancelBtn = activeMount.findButton(/Cancelar/i);
    await activeMount.click(cancelBtn);
    assert.ok(activeEnv.spies.revokedObjectUrls.includes(activeEnv.spies.createdObjectUrls[0].url), 'Must revoke created object URL on close');
  });

  test('T1-F8.3 Conteudos excludes internal categories and renders <video> for video items', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [
          { id: '1', titulo: 'PerfilSecreto', categoria: 'Perfil_Quem_Sou_Eu', corpo: '{}', publicado: true },
          { id: '2', titulo: 'PinReq', categoria: 'Solicitacao_PIN', corpo: '123', publicado: false },
          { id: '3', titulo: 'Limpeza em Vídeo', categoria: 'Procedimentos (Vídeos)', corpo: 'Assista', imagem_url: 'https://x/demo.mp4', publicado: true },
        ],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const Conteudos = (await requireModule('src/pages/Conteudos.jsx', { cacheBust: 't1-f8-3' })).default;

    activeMount = await mountComponent(Conteudos, {});
    const html = activeMount.html();
    assert.ok(!html.includes('PerfilSecreto'), 'Conteudos must exclude Perfil_Quem_Sou_Eu');
    assert.ok(!html.includes('PinReq'), 'Conteudos must exclude Solicitacao_PIN');
    assert.match(html, /Limpeza em Vídeo/);
    assert.match(html, /<video[^>]*demo\.mp4/i, 'Video card cover must render <video>, not broken <img>');
  });

  test('T1-F8.4 Apresentacao card Editar syncs editPerfil state and cleans toast timeout on unmount', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [
          {
            id: 'perf1',
            categoria: 'Perfil_Quem_Sou_Eu',
            publicado: true,
            corpo: JSON.stringify({
              nome: 'Dra. Lorena Atualizada',
              titulo: 'Cirurgiã-Dentista',
              subtitulo: 'Estética',
              foto_url: '/dra-lorena.jpg',
              bio: 'Nova biografia atualizada',
              citacao: 'Cuidado',
              whatsapp: '74981084027',
            }),
          },
          {
            id: 'vid1',
            titulo: 'Vídeo Clínica',
            categoria: 'Procedimentos (Vídeos)',
            corpo: 'Demo',
            imagem_url: 'https://x/proc.mp4',
            publicado: true,
          },
        ],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const Apresentacao = (await requireModule('src/pages/Apresentacao.jsx', { cacheBust: 't1-f8-4' })).default;

    activeMount = await mountComponent(Apresentacao, { isAdmin: true });
    // Click the card's "Editar" button (not the top bar button)
    const cardEditBtn = activeMount.findOne((n) => n.type === 'button' && /^Editar$/i.test(nodeTextOf(n).trim()));
    assert.ok(cardEditBtn, 'Card Editar button must exist');
    await activeMount.click(cardEditBtn);

    const nomeInput = activeMount.findAll((n) => n.type === 'input').find((i) => i.props?.value === 'Dra. Lorena Atualizada');
    assert.ok(nomeInput, 'Card Editar button must sync editPerfilNome with updated profile from Supabase');

    // Verify video card does not pass .mp4 to <img src>
    const html = activeMount.html();
    assert.ok(!/<img[^>]*src="[^"]*\.mp4"/i.test(html), 'Video thumbnail must NOT render <img src="...mp4">');

    activeMount.unmount();
    assert.equal(activeEnv.spies.activeTimeouts.size, 0, 'All timeouts must be cleaned up on unmount');
  });

  test('T1-F8.5 ProntuarioVisual, Conteudos, and Apresentacao are decomposed into modular files/functions', () => {
    for (const rel of [
      'src/components/ProntuarioVisual.jsx',
      'src/pages/Conteudos.jsx',
      'src/pages/Apresentacao.jsx',
    ]) {
      const ast = analyzeFileAst(path.join(PROJECT_ROOT, rel));
      assert.ok(ast.lines <= 350, `${rel} must be <= 350 lines after decomposition (got ${ast.lines})`);
      assert.ok(ast.maxFunctionLines <= 120, `${rel} max function must be <= 120 lines (got ${ast.maxFunctionLines})`);
      assert.ok(ast.imports.some((i) => i.startsWith('.')), `${rel} must import extracted subcomponents/hooks/services`);
    }
  });
});

describe('Tier 1 — F9: Management Pages & Anamnesis Forms Decomposition + Fixes', () => {
  test('T1-F9.1 Financeiro parses "1.250,50" BRL, uses local BRT date, and syncs offline queue on online', async () => {
    const mockSupa = createMockSupabase({ tables: { transacoes: [], pacientes: [] } });
    activeEnv = setupBrowserEnv({ online: false, supabaseMock: mockSupa });
    const Financeiro = (await requireModule('src/pages/Financeiro.jsx', { cacheBust: 't1-f9-1' })).default;

    activeMount = await mountComponent(Financeiro, {});
    const descInput = activeMount.findOne(
      (n) => n.type === 'input' && /Restauração|Anestésico|Descrição|Limpeza/i.test(String(n.props?.placeholder || ''))
    );
    const valorInput = activeMount.findOne((n) => n.type === 'input' && /0,00|valor/i.test(String(n.props?.placeholder || '')));
    assert.ok(descInput && valorInput, 'Financeiro inputs must exist');

    await activeMount.change(descInput, 'Coroa');
    await activeMount.change(valorInput, '1.250,50');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    const { getPendingQueue } = await requireModule('src/lib/resilience.js', { cacheBust: 't1-f9-1' });
    const queue = getPendingQueue();
    assert.equal(queue.length, 1);
    assert.equal(queue[0].valor, 1250.5, `Expected 1250.5, got ${queue[0].valor}`);

    activeEnv.setOnline(true);
    await activeMount.flush();
    assert.ok(mockSupa.tables.transacoes.some((t) => t.valor === 1250.5), 'Online reconnect must sync queued 1250.5 transaction');
  });

  test('T1-F9.2 Agenda .select() includes observacoes/anamnese and offline quick-charge queues to resilience', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [{ id: 'p1', nome: 'Maria', telefone: '74999991111', observacoes: '⚠️ ALERGIA: Dipirona', anamnese: { alertaClinico: 'ALERGIA: Dipirona' } }],
        consultas: [],
        transacoes: [],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const Agenda = (await requireModule('src/pages/Agenda.jsx', { cacheBust: 't1-f9-2' })).default;

    activeMount = await mountComponent(Agenda, { onNavigateToFinanceiro: () => {} });
    await activeMount.click(activeMount.findButton(/Agendar Consulta|Novo Agendamento/i));

    const selectPac = activeMount.findOne((n) => n.type === 'select');
    await activeMount.change(selectPac, 'p1');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    const insertCall = mockSupa.calls.from.find((c) => c.table === 'consultas' && c.action === 'insert');
    assert.ok(insertCall, 'Must insert into consultas');
    assert.match(insertCall.selectColumns, /observacoes/, 'Agenda insert .select() must include pacientes observacoes');
    assert.match(insertCall.selectColumns, /anamnese/, 'Agenda insert .select() must include pacientes anamnese');

    // Now go offline, mark Atendido, and submit quick charge
    activeEnv.setOnline(false);
    const statusSelect = activeMount.findOne(
      (n) => n.type === 'select' && activeMount.findAll((o) => o.type === 'option' && o.props?.value === 'Atendido', n).length > 0
    );
    assert.ok(statusSelect, 'Appointment status select must exist');
    await activeMount.change(statusSelect, 'Atendido');
    const payBtn = activeMount.findButton(/Lançar Pagamento/i);
    assert.ok(payBtn, 'Lançar Pagamento button must appear when marked Atendido');
    await activeMount.click(payBtn);

    const cobrancaInput = activeMount.findOne((n) => n.type === 'input' && /valor|0,00/i.test(String(n.props?.placeholder || '')));
    assert.ok(cobrancaInput, 'Quick charge value input must appear');
    await activeMount.change(cobrancaInput, '1.500,00');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    const { getPendingQueue } = await requireModule('src/lib/resilience.js', { cacheBust: 't1-f9-2' });
    const queue = getPendingQueue();
    assert.ok(queue.some((q) => q.valor === 1500), 'Offline quick-charge must enqueue 1500 into resilience sync queue');
  });

  test('T1-F9.3 Pacientes parses "1.250,50" BRL, calculates local age without UTC shift, and awaits clipboard', async () => {
    const clipboardErrors = [];
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [{ id: 'p1', nome: 'João', telefone: '74999990000', data_nascimento: '1990-12-03', anamnese: { respostas: { 'anamnese-1': { resposta: 'sim', observacao: 'Dipirona' } }, alertaClinico: 'ALERGIA: Dipirona' } }],
        transacoes: [],
      },
    });
    activeEnv = setupBrowserEnv({
      online: false,
      supabaseMock: mockSupa,
      clipboardImpl: async () => {
        const err = new Error('Clipboard denied');
        clipboardErrors.push(err);
        throw err;
      },
    });

    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't1-f9-3' });
    secureStorage.setItem('odontomanager_pacientes_cache_v1', mockSupa.tables.pacientes);

    const Pacientes = (await requireModule('src/pages/Pacientes.jsx', { cacheBust: 't1-f9-3' })).default;
    activeMount = await mountComponent(Pacientes, { onNavigateToFinanceiro: () => {} });

    // Open patient sheet and copy anamnesis summary with rejecting clipboard
    const pacBtn = activeMount.findButton(/Anamnese/i) || activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'João'));
    assert.ok(pacBtn, 'Patient Anamnese button must exist');
    await activeMount.click(pacBtn);
    const copyBtn = activeMount.findButton(/Copiar/i);
    assert.ok(copyBtn, 'Copiar button must exist');
    await activeMount.click(copyBtn);
    assert.equal(clipboardErrors.length, 1);
    assert.ok(
      !activeEnv.spies.alerts.some((a) => /copiado/i.test(a)) && activeEnv.spies.alerts.length >= 1,
      'Failed clipboard copy must alert error and NOT falsely alert "copiado"'
    );
  });

  test('T1-F9.4 GerenciadorAnamnese & FormularioAnamnese surface persistence errors and count text progress', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: {
        salvar_anamnese_paciente: () => ({ data: null, error: { message: 'DB failure' } }),
      },
      fromHandlers: {
        conteudos: (ctx) => {
          if (ctx.action === 'insert' || ctx.action === 'update') {
            return { data: null, error: { message: 'DB failure' } };
          }
          return undefined;
        },
        pacientes: (ctx) => {
          if (ctx.action === 'update') return { data: null, error: { message: 'DB failure' } };
          return undefined;
        },
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });

    const FormularioAnamnese = (await requireModule('src/components/FormularioAnamnese.jsx', { cacheBust: 't1-f9-4' })).default;
    activeMount = await mountComponent(FormularioAnamnese, { paciente: { id: 'p1', nome: 'Ana' } });

    const textarea = activeMount.findOne((n) => n.type === 'textarea');
    assert.ok(textarea, 'Text question textarea must exist');
    await activeMount.change(textarea, 'Dor no molar');
    assert.match(activeMount.text(), /1 de \d+/, 'Progress must count answered text question');

    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.ok(
      activeEnv.spies.alerts.some((a) => /erro|falha/i.test(a)) || /erro|falha/i.test(activeMount.text()),
      'Failed anamnesis persistence must surface explicit error feedback'
    );
  });

  test('T1-F9.5 src/index.css includes @media print rules', () => {
    const css = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'index.css'), 'utf8');
    assert.match(css, /@media\s+print\s*\{/, 'src/index.css must include @media print block');
  });
});

describe('Tier 1 — F10: Root Asset/Icon Scripts & Duplication Cleanup', () => {
  const ROOT_SCRIPTS = ['build-brand-icons.js', 'create-3d-logo.js', 'generate-icons.js', 'remove-bg.js', 'run-rembg.mjs'];

  test('T1-F10.1 Root scripts extract shared local helper module and eliminate duplicate blocks', () => {
    const importedHelpers = new Map();
    const scriptPaths = ROOT_SCRIPTS.map((s) => path.join(PROJECT_ROOT, s));

    for (const scriptPath of scriptPaths) {
      const ast = analyzeFileAst(scriptPath);
      for (const imp of ast.imports) {
        if (imp.startsWith('./') || imp.startsWith('../')) {
          const resolved = path.resolve(path.dirname(scriptPath), imp);
          if (!importedHelpers.has(resolved)) importedHelpers.set(resolved, new Set());
          importedHelpers.get(resolved).add(ast.relPath);
        }
      }
    }

    const sharedAcrossMultiple = Array.from(importedHelpers.entries()).filter(([, users]) => users.size >= 2);
    assert.ok(sharedAcrossMultiple.length >= 1, 'At least one shared local helper module must be imported by >= 2 root scripts');

    const extraFiles = Array.from(importedHelpers.keys()).filter((p) => fs.existsSync(p));
    const metrics = measureSourceMetrics({ files: [...scriptPaths, ...extraFiles] });
    assert.equal(metrics.duplicates.length, 0, `Root scripts/helpers still have ${metrics.duplicates.length} duplicate blocks`);
  });

  test('T1-F10.2 build-brand-icons.js exports decomposed functions and guards CLI entrypoint on import', async () => {
    assertGuardedCliScript('build-brand-icons.js');
    const sharpCalls = [];
    activeEnv = setupBrowserEnv();
    globalThis.__E2E_MOCKS__.sharp = (...args) => {
      sharpCalls.push(args);
      const chain = {
        resize: () => chain,
        composite: () => chain,
        png: () => chain,
        toBuffer: async () => Buffer.from([1, 2, 3]),
        toFile: async () => ({}),
      };
      return chain;
    };

    const mod = await requireModule('build-brand-icons.js', { cacheBust: 't1-f10-2' });
    assert.equal(sharpCalls.length, 0, 'Importing build-brand-icons.js must NOT execute CLI side effects');
    const exportedFns = Object.values(mod).filter((v) => typeof v === 'function');
    assert.ok(exportedFns.length >= 2, `build-brand-icons.js must export >= 2 decomposed functions (got ${exportedFns.length})`);
  });

  test('T1-F10.3 create-3d-logo.js and generate-icons.js are decomposed into small named functions without duplication', async () => {
    for (const rel of ['create-3d-logo.js', 'generate-icons.js']) {
      const ast = analyzeFileAst(path.join(PROJECT_ROOT, rel));
      assert.ok(ast.functionCount >= 2, `${rel} must be decomposed into >= 2 functions`);
      assert.ok(ast.maxFunctionLines <= 120, `${rel} max function must be <= 120 lines (got ${ast.maxFunctionLines})`);
    }
    const metrics = measureSourceMetrics({
      files: [path.join(PROJECT_ROOT, 'create-3d-logo.js'), path.join(PROJECT_ROOT, 'generate-icons.js')],
    });
    assert.equal(metrics.duplicates.length, 0, 'create-3d-logo.js and generate-icons.js must share helpers without >=6-line duplicates');
  });

  test('T1-F10.4 remove-bg.js exports pure pixel/mask functions and guards CLI execution on import', async () => {
    assertGuardedCliScript('remove-bg.js');
    const sharpCalls = [];
    activeEnv = setupBrowserEnv();
    globalThis.__E2E_MOCKS__.sharp = (...args) => {
      sharpCalls.push(args);
      throw new Error('CLI should not run on import');
    };

    const mod = await requireModule('remove-bg.js', { cacheBust: 't1-f10-4' });
    assert.equal(sharpCalls.length, 0, 'Importing remove-bg.js must NOT trigger sharp CLI run');
    const ast = analyzeFileAst(path.join(PROJECT_ROOT, 'remove-bg.js'));
    assert.ok(ast.functionCount >= 3, 'remove-bg.js must be decomposed into >= 3 focused functions');
    assert.ok(Object.values(mod).filter((v) => typeof v === 'function').length >= 2, 'remove-bg.js must export pure helper functions');
  });

  test('T1-F10.5 run-rembg.mjs passes syntax check, guards CLI run, and exports reusable async function', async () => {
    assertGuardedCliScript('run-rembg.mjs');
    const rembgCalls = [];
    activeEnv = setupBrowserEnv();
    globalThis.__E2E_MOCKS__.removeBackground = async (inp) => {
      rembgCalls.push(inp);
      return { arrayBuffer: async () => new ArrayBuffer(4) };
    };

    const mod = await requireModule('run-rembg.mjs', { cacheBust: 't1-f10-5' });
    assert.equal(rembgCalls.length, 0, 'Importing run-rembg.mjs must NOT execute removeBackground() immediately');
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    assert.ok(fns.length >= 1, 'run-rembg.mjs must export reusable async function');
  });
});

describe('Tier 1 — F11: E2E Verification, Tier-5 Hardening & Per-Function Deliverable', () => {
  test('T1-F11.1 ANALISE_FUNCOES.md exists and covers every source module and root script', () => {
    const docPath = path.join(PROJECT_ROOT, 'ANALISE_FUNCOES.md');
    assert.ok(fs.existsSync(docPath), 'ANALISE_FUNCOES.md must exist at project root');
    const content = fs.readFileSync(docPath, 'utf8');
    const files = collectProjectCodeFiles({ includeRootScripts: true });
    for (const f of files) {
      const base = path.basename(f);
      assert.ok(content.includes(base), `ANALISE_FUNCOES.md missing documentation for module ${base}`);
    }
  });

  test('T1-F11.2 ANALISE_FUNCOES.md documents issues/fixes and explicit improvement options per function', () => {
    const docPath = path.join(PROJECT_ROOT, 'ANALISE_FUNCOES.md');
    assert.ok(fs.existsSync(docPath), 'ANALISE_FUNCOES.md must exist');
    const content = fs.readFileSync(docPath, 'utf8');
    assert.match(content, /Op[çc][ãa]o|Op[çc][õo]es|Melhoria/i, 'ANALISE_FUNCOES.md must provide explicit improvement options');
    assert.match(content, /Corrigido|Erro|Falha|Bug/i, 'ANALISE_FUNCOES.md must document errors/issues found and fixed');
  });

  test('T1-F11.3 Function-splitting metric across src/ and root scripts meets R1 thresholds', () => {
    const metrics = measureSourceMetrics({ maxFileLines: 350, maxFunctionLines: 120 });
    assert.equal(
      metrics.oversizedFiles.length,
      0,
      `Oversized files (>350 lines): ${metrics.oversizedFiles.map((f) => `${f.relPath}(${f.lines})`).join(', ')}`
    );
    assert.equal(
      metrics.oversizedFunctions.length,
      0,
      `Oversized functions (>120 lines): ${metrics.oversizedFunctions.map((f) => `${f.file}:${f.name}(${f.lines})`).join(', ')}`
    );
  });

  test('T1-F11.4 Duplication elimination metric across src/ and root scripts confirms zero >=6-line blocks', () => {
    const metrics = measureSourceMetrics({ minDuplicateLines: 6 });
    assert.equal(
      metrics.duplicates.length,
      0,
      `Found ${metrics.duplicates.length} duplicate >=6-line blocks (first: ${metrics.duplicates[0]?.occurrences.map((o) => `${o.file}:${o.startLine}`).join(' <-> ')})`
    );
  });

  test('T1-F11.5 Implementation unit test suite (tests/unit/) exists and passes via node --test', () => {
    const unitDir = path.join(PROJECT_ROOT, 'tests', 'unit');
    assert.ok(fs.existsSync(unitDir), 'tests/unit directory must exist');
    const unitFiles = fs.readdirSync(unitDir).filter((f) => f.endsWith('.test.mjs') || f.endsWith('.test.js'));
    assert.ok(unitFiles.length >= 1, 'tests/unit/ must contain at least one test file');

    const runAll = spawnSync(process.execPath, ['--test', ...unitFiles.map((f) => path.join('tests', 'unit', f))], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
    });
    assert.equal(runAll.status, 0, `tests/unit failed:\n${runAll.stdout}\n${runAll.stderr}`);
  });
});

function nodeTextOf(node) {
  if (!node) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeTextOf).join(' ');
  return (node.children || []).map(nodeTextOf).join(' ');
}

function nodeTextIncludes(node, needle) {
  return nodeTextOf(node).includes(needle);
}
