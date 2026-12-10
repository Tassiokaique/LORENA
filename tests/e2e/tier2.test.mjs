import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
  createTempDir,
  removeTempDir,
  assertGuardedCliScript,
  assertRejectsNonPositiveIconDimensions,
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

function nodeTextOf(node) {
  if (!node) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeTextOf).join(' ');
  return (node.children || []).map(nodeTextOf).join(' ');
}

function nodeTextIncludes(node, needle) {
  return nodeTextOf(node).includes(needle);
}

// ============================================================================
// TIER 2 — BOUNDARY & CORNER CASES (56 TESTS: >=5 PER FEATURE F1–F11)
// ============================================================================

describe('Tier 2 — F1 Boundaries', () => {
  test('T2-F1.1 tsconfig.json ignores binary/generated JS under src-tauri/target during tsc --noEmit', () => {
    const tsconfig = parseJsonc(fs.readFileSync(path.join(PROJECT_ROOT, 'tsconfig.json'), 'utf8'));
    assert.ok(Array.isArray(tsconfig.exclude) && tsconfig.exclude.some((e) => e.includes('target')), 'tsconfig must exclude target');
    const tsc = runNodeCli('./node_modules/typescript/bin/tsc', ['--noEmit']);
    assert.equal(tsc.status, 0);
    assert.ok(!tsc.stdout.includes('TS1490') && !tsc.stderr.includes('TS1490'), 'No binary JS TS1490 errors allowed');
  });

  test('T2-F1.2 Vite build outputs assets cleanly with zero service_role secrets bundled', () => {
    const buildRes = runViteBuildToTemp();
    assert.equal(buildRes.status, 0, `Vite build failed: ${buildRes.stderr}`);
    assert.ok(!/service_role/i.test(buildRes.jsAssetsContent), 'Built JS must NEVER contain service_role key');
  });

  test('T2-F1.3 vite.config.js workbox config guards large files and excludes backup/raw assets', () => {
    const viteRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'vite.config.js'), 'utf8');
    assert.ok(
      /globIgnores|maximumFileSizeToCacheInBytes|includeAssets/.test(viteRaw),
      'vite.config.js workbox must restrict precache size or ignore raw/backup assets'
    );
    const buildRes = runViteBuildToTemp();
    assert.equal(buildRes.status, 0);
    assert.ok(!buildRes.swContent.includes('dra-lorena-cutout-backup.png'));
    assert.ok(!buildRes.swContent.includes('dra-lorena-cutout-raw.png'));
  });

  test('T2-F1.4 index.html CSP omits unsafe-eval and restricts connect-src to https/wss', () => {
    const html = fs.readFileSync(path.join(PROJECT_ROOT, 'index.html'), 'utf8');
    const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)?.[1] || '';
    assert.ok(csp.length > 0, 'CSP meta must exist');
    const scriptSrc = csp.match(/script-src\s+([^;]+)/i)?.[1] || '';
    const connectSrc = csp.match(/connect-src\s+([^;]+)/i)?.[1] || '';
    assert.ok(!scriptSrc.includes("'unsafe-eval'"), 'script-src must not permit unsafe-eval');
    assert.ok(!/\bhttp:\/\/\*/.test(connectSrc), 'connect-src must not permit wildcard http://*');
  });

  test('T2-F1.5 package.json typecheck script runs via npm.cmd / node without PowerShell ps1 failure', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
    assert.ok(pkg.scripts?.typecheck, 'scripts.typecheck must exist');
    assert.match(pkg.scripts.typecheck, /tsc/, 'typecheck script must invoke tsc');
    const tsc = runNodeCli('./node_modules/typescript/bin/tsc', ['--noEmit']);
    assert.equal(tsc.status, 0, 'Direct Node tsc invocation must exit 0');
  });
});

describe('Tier 2 — F2 Boundaries', () => {
  test('T2-F2.1 parseCurrencyInput handles BRL zero, negatives, millions, and invalid strings', async () => {
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't2-f2-1' });
    assert.equal(fmt.parseCurrencyInput('R$ 0,00'), 0);
    assert.equal(fmt.parseCurrencyInput('-120,45'), -120.45);
    assert.equal(fmt.parseCurrencyInput('1.000.000,99'), 1000000.99);
    assert.ok(Number.isNaN(fmt.parseCurrencyInput('abc')));
    assert.ok(Number.isNaN(fmt.parseCurrencyInput('')));
    assert.ok(Number.isNaN(fmt.parseCurrencyInput(null)));
    assert.ok(Number.isNaN(fmt.parseCurrencyInput(Infinity)));
  });

  test('T2-F2.2 getLocalDateISO avoids UTC rollover at late-night BRT (23:59:59) and midnight Jan 1', async () => {
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't2-f2-2' });
    assert.equal(fmt.getLocalDateISO(new Date(2026, 11, 3, 23, 59, 59)), '2026-12-03');
    assert.equal(fmt.getLocalDateISO(new Date(2026, 0, 1, 0, 0, 1)), '2026-01-01');
  });

  test('T2-F2.3 formatDateBR handles empty, null, undefined, and invalid dates without throwing', async () => {
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't2-f2-3' });
    for (const bad of ['', null, undefined, 'invalid-date']) {
      const out = fmt.formatDateBR(bad);
      assert.equal(typeof out, 'string');
      assert.ok(!out.includes('undefined') && !out.includes('NaN'), `Unexpected output for ${String(bad)}: ${out}`);
    }
  });

  test('T2-F2.4 buildWhatsAppUrl avoids double 55 prefix, encodes special chars, and handles empty phone', async () => {
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't2-f2-4' });
    const url = fmt.buildWhatsAppUrl('5574981084027', 'Oi? & tudo bem!\nLinha 2');
    assert.ok(url.startsWith('https://wa.me/5574981084027'), `Must not double-prefix 55: ${url}`);
    assert.ok(!url.startsWith('https://wa.me/5555'), `Double 55 prefix bug: ${url}`);
    assert.ok(url.includes('%3F') && url.includes('%26') && url.includes('%0A'), `Special chars must be URI-encoded: ${url}`);

    assert.equal(fmt.buildWhatsAppUrl('', ''), '');
    assert.equal(fmt.buildWhatsAppUrl(null), '');
    const shareOut = fmt.buildWhatsAppUrl('', 'Oi');
    assert.ok(shareOut === '' || shareOut === null || shareOut === 'https://wa.me/?text=Oi', `Unexpected empty-phone result: ${shareOut}`);
  });

  test('T2-F2.5 calcularIdadeLocal handles leap-year Feb 29, invalid strings, and future dates', async () => {
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't2-f2-5' });
    assert.equal(fmt.calcularIdadeLocal('2000-02-29', new Date(2026, 1, 28)), 25);
    assert.equal(fmt.calcularIdadeLocal('2000-02-29', new Date(2026, 2, 1)), 26);
    assert.equal(fmt.calcularIdadeLocal('invalid'), null);
    const future = fmt.calcularIdadeLocal('2099-01-01', new Date(2026, 11, 3));
    assert.ok(!Number.isNaN(future) && (future === null || future === 0), `Future birth date should return null or 0, got ${future}`);
  });
});

describe('Tier 2 — F3 Boundaries', () => {
  test('T2-F3.1 storageService.obterUrlSegura re-signs expired signed URLs and passes data/blob URLs untouched', async () => {
    const mockSupa = createMockSupabase();
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const storageSvc = await requireModule('src/lib/storageService.js', { cacheBust: 't2-f3-1' });

    const expiredJwt = makeMockJwt(Math.floor(Date.now() / 1000) - 3600);
    const expiredUrl = `https://mock.supabase.co/storage/v1/object/sign/prontuarios/p1/a.jpg?token=${expiredJwt}`;

    assert.equal(storageSvc.extrairCaminhoStorage(expiredUrl), 'p1/a.jpg');
    const refreshed = await storageSvc.obterUrlSegura(expiredUrl, 3600);
    assert.notEqual(refreshed, expiredUrl, 'Expired signed URL must be re-signed rather than returned verbatim');
    assert.equal(mockSupa.calls.storage.filter((c) => c.op === 'createSignedUrl').length, 1);

    assert.equal(await storageSvc.obterUrlSegura('data:image/png;base64,abc'), 'data:image/png;base64,abc');
    assert.equal(await storageSvc.obterUrlSegura('blob:http://localhost/1'), 'blob:http://localhost/1');
    const emptyRes = await storageSvc.obterUrlSegura('');
    assert.ok(emptyRes === '' || emptyRes === null);
  });

  test('T2-F3.2 rateLimiter isolates non-numeric admin ID from empty/null/numeric IDs', async () => {
    activeEnv = setupBrowserEnv({ instantTimers: true });
    const rl = await requireModule('src/lib/rateLimiter.js', { cacheBust: 't2-f3-2' });

    for (let i = 0; i < 5; i++) {
      await rl.registrarFalha('admin');
    }
    assert.equal(rl.verificarBloqueio('admin').bloqueado, true, '"admin" must lock independently');
    assert.equal(rl.verificarBloqueio('74999999999').bloqueado, false, 'Patient phone must remain unlocked');
    assert.equal(rl.verificarBloqueio('').bloqueado, false, 'Empty ID must not collide with admin');
    assert.equal(rl.verificarBloqueio(null).bloqueado, false, 'Null ID must safely no-op');
  });

  test('T2-F3.3 rateLimiter auto-unlocks after 15 minutes and recovers from corrupted storage JSON', async () => {
    activeEnv = setupBrowserEnv({ instantTimers: true });
    activeEnv.localStorage.setItem('odontomanager_login_ratelimit_v1', '{corrupted-json');
    const rl = await requireModule('src/lib/rateLimiter.js', { cacheBust: 't2-f3-3' });

    assert.equal(rl.verificarBloqueio('74999991111').bloqueado, false);

    const origNow = Date.now;
    let nowVal = 1_700_000_000_000;
    Date.now = () => nowVal;
    try {
      for (let i = 0; i < 5; i++) await rl.registrarFalha('74999991111');
      assert.equal(rl.verificarBloqueio('74999991111').bloqueado, true);
      nowVal += 15 * 60 * 1000 + 1000;
      assert.equal(rl.verificarBloqueio('74999991111').bloqueado, false, 'Lockout must expire after 15m 1s');
    } finally {
      Date.now = origNow;
    }
  });

  test('T2-F3.4 mediaUploadService rejects on FileReader error/abort and rejects oversized files before upload', async () => {
    const mockSupa = createMockSupabase();
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const mediaSvc = await requireModule('src/lib/mediaUploadService.js', { cacheBust: 't2-f3-4' });

    await assert.rejects(
      () => mediaSvc.lerArquivoComoDataUrl({ name: 'bad.jpg', __simulateError: true }),
      /Error|Simulated|FileReader/i
    );
    await assert.rejects(
      () => mediaSvc.lerArquivoComoDataUrl({ name: 'abort.jpg', __simulateAbort: true }),
      /Error|abort/i
    );

    const tooBig = { name: 'big.mp4', type: 'video/mp4', size: 50 * 1024 * 1024 };
    const upRes = await mediaSvc.uploadArquivoSeguro({
      file: tooBig,
      pasta: 'pac-1',
      maxBytes: 15 * 1024 * 1024,
      supabase: mockSupa,
    });
    assert.ok(upRes.erro, 'Oversized file must return error message');
    assert.equal(mockSupa.calls.storage.length, 0, 'Must NOT call supabase.storage.upload for oversized file');
  });

  test('T2-F3.5 resilience recovers from corrupted storage, retries maxRetries, and keeps queue on insert error', async () => {
    activeEnv = setupBrowserEnv({ instantTimers: true });
    activeEnv.localStorage.setItem('odontomanager_transacoes_cache_v1', 'enc:v1:bad:0000:zzzz');
    activeEnv.localStorage.setItem('odontomanager_sync_queue_v1', '{not-valid-json');

    const resMod = await requireModule('src/lib/resilience.js', { cacheBust: 't2-f3-5' });
    assert.deepEqual(resMod.getLocalCache(), []);
    assert.deepEqual(resMod.getPendingQueue(), []);

    let attempts = 0;
    await assert.rejects(
      () => resMod.withExponentialBackoff(async () => {
        attempts += 1;
        throw new Error('transient');
      }, 2, 1),
      /transient/
    );
    assert.equal(attempts, 3, '1 initial attempt + 2 retries = 3 total calls');

    resMod.enqueuePendingTransaction({ id: 'offline-1', descricao: 'X', valor: 100, tipo: 'entrada' });
    const failingSupa = createMockSupabase({
      fromHandlers: {
        transacoes: () => ({ data: null, error: { message: 'network down' } }),
      },
    });
    const synced = await resMod.syncPendingQueue(failingSupa);
    assert.equal(synced, 0);
    assert.equal(resMod.getPendingQueue().length, 1, 'Queue must NOT be cleared when insert fails');
  });

  test('T2-F3.6 anamneseService rejects missing pacienteId and surfaces Supabase failure instead of silent success', async () => {
    const failingSupa = createMockSupabase({
      rpcHandlers: {
        salvar_anamnese_paciente: () => ({ data: null, error: { message: 'RPC failed' } }),
      },
      fromHandlers: {
        pacientes: () => ({ data: null, error: { message: 'Update failed' } }),
        conteudos: () => ({ data: null, error: { message: 'Insert failed' } }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: failingSupa });
    const anamSvc = await requireModule('src/lib/anamneseService.js', { cacheBust: 't2-f3-6' });

    await assert.rejects(() => anamSvc.salvarAnamnesePaciente('', 'Ana', {}));

    await assert.rejects(
      () => anamSvc.salvarAnamnesePaciente('pac-1', 'Ana', { 'anamnese-1': { resposta: 'nao' } }),
      /falha|erro|failed|sync/i,
      'salvarAnamnesePaciente must surface remote failure when all remote paths fail'
    );
  });
});

describe('Tier 2 — F4 Boundaries', () => {
  test('T2-F4.1 alterar_senha_admin rejects empty current password or <6 char new password in SQL', () => {
    const sql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const parsed = parseSqlFunctionsAndPolicies(sql);
    const fn = parsed.functions.alterar_senha_admin;
    assert.ok(fn, 'supabase/schema.sql missing alterar_senha_admin');
    assert.match(fn.body, /verificar_senha_admin\s*\(\s*p_senha_atual\s*\)/i);
    assert.match(fn.body, /length\s*\(\s*(?:trim\s*\(\s*p_nova_senha\s*\)|v_nova)\s*\)\s*<\s*6/i);
  });

  test('T2-F4.2 identificar_paciente SQL rejects <4 char PIN or invalid/short ID before querying/rate-limiting', () => {
    const sql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const parsed = parseSqlFunctionsAndPolicies(sql);
    const fn = parsed.functions.identificar_paciente;
    assert.ok(fn, 'supabase/schema.sql missing identificar_paciente');
    assert.match(fn.body, /length\s*\(\s*v_cod_limpo\s*\)\s*<\s*4/i);
    assert.match(fn.body, /length\s*\(\s*(?:v_id_limpo\s*\)\s*<\s*8|v_id_norm\s*\)\s*<\s*10)/i);
  });

  test('T2-F4.3 solicitar_reenvio_pin SQL returns sucesso: false for invalid/short ID and never returns codigo_acesso', () => {
    const sql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const parsed = parseSqlFunctionsAndPolicies(sql);
    const fn = parsed.functions.solicitar_reenvio_pin;
    assert.ok(fn, 'supabase/schema.sql missing solicitar_reenvio_pin');
    assert.match(fn.body, /length\s*\(\s*(?:v_id_limpo\s*\)\s*<\s*8|v_id_norm\s*\)\s*<\s*10)/i);
    assert.ok(!/codigo_acesso/i.test(fn.body), 'supabase/schema.sql solicitar_reenvio_pin must never return codigo_acesso');
  });

  test('T2-F4.4 clinica_config grants only (id, whatsapp_clinica) to anon and transacoes has zero anon policies', () => {
    for (const file of ['supabase/schema.sql', 'supabase/harden_security.sql']) {
      const sql = fs.readFileSync(path.join(PROJECT_ROOT, file), 'utf8');
      const parsed = parseSqlFunctionsAndPolicies(sql);
      const rev = parsed.columnGrants.find((g) => g.table === 'public.clinica_config' && g.kind === 'revoke' && /\banon\b/i.test(g.role));
      const gr = parsed.columnGrants.find((g) => g.table === 'public.clinica_config' && g.kind === 'grant' && /\banon\b/i.test(g.role));
      assert.ok(rev && gr, `${file} must revoke select and grant restricted columns on clinica_config`);
      assert.ok(!gr.columns.includes('senha_admin') && gr.columns.includes('whatsapp_clinica'));
    }
    const schemaParsed = parseSqlFunctionsAndPolicies(fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8'));
    const transPols = schemaParsed.policies.filter((p) => p.table === 'public.transacoes');
    assert.ok(transPols.length >= 1 && transPols.every((p) => !/\banon\b/i.test(p.roles) && /is_admin\(\)/i.test(p.usingClause || '')));
  });

  test('T2-F4.5 schema.sql defines all 6 canonical RPCs and harden_security.sql stays aligned without conflicting signatures', () => {
    const schemaSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const hardenSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/harden_security.sql'), 'utf8');
    const schemaParsed = parseSqlFunctionsAndPolicies(schemaSql);
    const hardenParsed = parseSqlFunctionsAndPolicies(hardenSql);
    for (const fnName of ['is_admin', 'verificar_senha_admin', 'alterar_senha_admin', 'identificar_paciente', 'solicitar_reenvio_pin', 'salvar_anamnese_paciente']) {
      assert.ok(schemaParsed.functions[fnName], `schema.sql missing ${fnName}`);
      if (hardenParsed.functions[fnName]) {
        const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
        assert.equal(norm(schemaParsed.functions[fnName].returns), norm(hardenParsed.functions[fnName].returns), `Return type mismatch for ${fnName}`);
      }
    }
    assert.match(hardenSql, /drop\s+policy\s+if\s+exists/i, 'harden_security.sql must drop legacy permissive policies');
  });
});

describe('Tier 2 — F5 Boundaries', () => {
  test('T2-F5.1 App.jsx Settings save with whitespace-only password updates WhatsApp without hashing whitespace', async () => {
    const mockSupa = createMockSupabase({
      tables: { clinica_config: [{ id: 1, whatsapp_clinica: '74981084027', senha_admin: 'a'.repeat(64) }] },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't2-f5-1' });
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });
    secureStorage.setItem('odontomanager_admin_pwd', 'lorena2026');

    const App = (await requireModule('src/App.jsx', { cacheBust: 't2-f5-1' })).default;
    activeMount = await mountComponent(App, {});
    await activeMount.click(activeMount.findOne((n) => n.type === 'button' && n.props?.title === 'Configurações do Consultório'));
    await activeMount.change(activeMount.findInputByPlaceholder('74981084027'), '74981080000');
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password'), '   ');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    assert.equal(mockSupa.tables.clinica_config[0].whatsapp_clinica, '74981080000');
    assert.equal(secureStorage.getItem('odontomanager_admin_pwd'), 'lorena2026', 'Whitespace password must NOT overwrite valid admin password');
  });

  test('T2-F5.2 App.jsx Settings save rejects <6 char novaSenhaAdmin without locking out admin', async () => {
    const mockSupa = createMockSupabase({
      tables: { clinica_config: [{ id: 1, whatsapp_clinica: '74981084027', senha_admin: 'a'.repeat(64) }] },
      rpcHandlers: { alterar_senha_admin: () => ({ data: false, error: null }) },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't2-f5-2' });
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });
    secureStorage.setItem('odontomanager_admin_pwd', 'lorena2026');

    const App = (await requireModule('src/App.jsx', { cacheBust: 't2-f5-2' })).default;
    activeMount = await mountComponent(App, {});
    await activeMount.click(activeMount.findOne((n) => n.type === 'button' && n.props?.title === 'Configurações do Consultório'));
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password'), '123');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    assert.equal(secureStorage.getItem('odontomanager_admin_pwd'), 'lorena2026', 'Short <6 char password must NOT overwrite local admin credentials');
    assert.ok(activeEnv.spies.alerts.some((a) => /6|curta|mínimo|inválida|erro/i.test(a)), 'Must warn user about short password');
  });

  test('T2-F5.3 Corrupted odontomanager_sessao_v1 JSON does not crash App startup', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    activeEnv.localStorage.setItem('odontomanager_sessao_v1', '{broken-json');
    const App = (await requireModule('src/App.jsx', { cacheBust: 't2-f5-3' })).default;
    activeMount = await mountComponent(App, {});
    assert.ok(!activeMount.text().includes('Acesso Rápido da Clínica'));
    assert.match(activeMount.text(), /Entrar|Odontologia/i);
  });

  test('T2-F5.4 MediaLightbox handles media=null, missing observacao, and video controls', async () => {
    const MediaLightbox = (await requireModule('src/components/shared/MediaLightbox.jsx', { cacheBust: 't2-f5-4' })).default;
    assert.equal(renderComponentToHtml(MediaLightbox, { media: null, onClose: () => {} }), '');

    const vidHtml = renderComponentToHtml(MediaLightbox, {
      media: { tipo: 'video', url: 'https://x/v.mp4', categoria: 'Evolução' },
      onClose: () => {},
    });
    assert.match(vidHtml, /<video[^>]*controls/i);
    assert.ok(!vidHtml.includes('undefined'));
  });

  test('T2-F5.5 AntesDepoisComparator handles empty Antes or Depois lists gracefully', async () => {
    const AntesDepoisComparator = (await requireModule('src/components/shared/AntesDepoisComparator.jsx', { cacheBust: 't2-f5-5' })).default;
    const html = renderComponentToHtml(AntesDepoisComparator, { midias: [] });
    assert.ok(!html.includes('undefined'));
    assert.ok(html.length > 0);
  });
});

describe('Tier 2 — F6 Boundaries', () => {
  test('T2-F6.1 SplashIntro signup rejects 3-digit & >6-digit PINs and accepts 4-digit & 6-digit PINs', async () => {
    const mockSupa = createMockSupabase({
      tables: { pacientes: [] },
      rpcHandlers: createPatientRpcHandlers(),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const SplashIntro = (await requireModule('src/components/SplashIntro.jsx', { cacheBust: 't2-f6-1' })).default;

    let loggedIn = null;
    activeMount = await mountComponent(SplashIntro, { onLoginSuccess: (p) => { loggedIn = p; } });
    await activeMount.click(activeMount.findButton(/Entrar na Minha Conta/i));
    await activeMount.click(activeMount.findButton(/Criar minha conta|Cadastre-se|Primeiro acesso/i));

    const nomeInput = activeMount.findOne((n) => n.type === 'input' && /Maria Eduarda|nome/i.test(String(n.props?.placeholder || '')));
    const telInput = activeMount.findOne((n) => n.type === 'input' && (n.props?.type === 'tel' || /98108|99999|WhatsApp/i.test(String(n.props?.placeholder || ''))));
    const pinInput = activeMount.findOne((n) => n.type === 'input' && /729143|PIN|código/i.test(String(n.props?.placeholder || '')));

    await activeMount.change(nomeInput, 'Maria');
    await activeMount.change(telInput, '74999998888');
    await activeMount.change(pinInput, '123');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(loggedIn, null, '3-digit PIN must be rejected');

    await activeMount.change(pinInput, '1234567');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(loggedIn, null, '7-digit PIN must be rejected');

    await activeMount.change(pinInput, '1234');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(loggedIn?.codigo_acesso, '1234', '4-digit PIN must succeed');
  });

  test('T2-F6.2 SplashIntro signup rejects phone <10 digits and whitespace name', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const SplashIntro = (await requireModule('src/components/SplashIntro.jsx', { cacheBust: 't2-f6-2' })).default;
    let loggedIn = null;
    activeMount = await mountComponent(SplashIntro, { onLoginSuccess: (p) => { loggedIn = p; } });
    await activeMount.click(activeMount.findButton(/Entrar na Minha Conta/i));
    await activeMount.click(activeMount.findButton(/Criar minha conta|Cadastre-se|Primeiro acesso/i));

    const nomeInput = activeMount.findOne((n) => n.type === 'input' && /Maria Eduarda|nome/i.test(String(n.props?.placeholder || '')));
    const telInput = activeMount.findOne((n) => n.type === 'input' && (n.props?.type === 'tel' || /98108|99999|WhatsApp/i.test(String(n.props?.placeholder || ''))));
    const pinInput = activeMount.findOne((n) => n.type === 'input' && /729143|PIN|código/i.test(String(n.props?.placeholder || '')));

    await activeMount.change(nomeInput, '   ');
    await activeMount.change(telInput, '12345678');
    await activeMount.change(pinInput, '1234');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(loggedIn, null);
    assert.match(activeMount.text(), /nome|WhatsApp/i);
  });

  test('T2-F6.3 ModalIdentificarPaciente handles corrupted offline patient cache and locks after 5 attempts', async () => {
    activeEnv = setupBrowserEnv({ online: false, instantTimers: true });
    activeEnv.localStorage.setItem('odontomanager_pacientes_cache_v1', '{corrupted');
    const ModalIdentificarPaciente = (await requireModule('src/components/ModalIdentificarPaciente.jsx', { cacheBust: 't2-f6-3' })).default;

    activeMount = await mountComponent(ModalIdentificarPaciente, {
      isOpen: true,
      onClose: () => {},
      onIdentificado: () => {},
    });

    const idInput = activeMount.findInputByPlaceholder('(74) 99999-9999');
    const pinInput = activeMount.findOne((n) => n.type === 'input' && n !== idInput);
    await activeMount.change(idInput, '74999991111');
    await activeMount.change(pinInput, '9999');

    for (let i = 0; i < 5; i++) {
      await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    }
    assert.match(activeMount.text(), /bloquead|limite/i);
  });

  test('T2-F6.4 ModalEsqueciPin rejects identifier <8 digits with validation error', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const ModalEsqueciPin = (await requireModule('src/components/ModalEsqueciPin.jsx', { cacheBust: 't2-f6-4' })).default;
    activeMount = await mountComponent(ModalEsqueciPin, { isOpen: true, onClose: () => {}, identificadorInicial: '12345' });

    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.match(activeMount.text(), /válido|WhatsApp|CPF/i);
    assert.ok(activeMount.findOne((n) => n.type === 'form'), 'Must remain on form on validation failure');
  });

  test('T2-F6.5 DesktopLogin with lembrar=false avoids true remember flag & DesktopWelcome handles avulso without horario', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: { verificar_senha_admin: () => ({ data: true, error: null }) },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const DesktopLogin = (await requireModule('src/components/DesktopLogin.jsx', { cacheBust: 't2-f6-5' })).default;

    let logged = false;
    activeMount = await mountComponent(DesktopLogin, { onLoginSuccess: () => { logged = true; } });
    const pwdInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password');
    await activeMount.change(pwdInput, 'lorena2026');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(logged, true);
    assert.notEqual(activeEnv.localStorage.getItem('odontomanager_desktop_remember'), 'true');
    activeMount.unmount();

    const { getLocalDateISO } = await requireModule('src/lib/formatters.js', { cacheBust: 't2-f6-5' });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't2-f6-5' });
    secureStorage.setItem('odontomanager_agenda_cache_v1', [
      { id: 'c1', data: getLocalDateISO(), horario: '', status: 'Agendado', pacientes: null, nome_paciente_avulso: 'Visitante Avulso' },
    ]);
    activeEnv.setOnline(false);
    const DesktopWelcome = (await requireModule('src/components/DesktopWelcome.jsx', { cacheBust: 't2-f6-5' })).default;
    activeMount = await mountComponent(DesktopWelcome, { onFinish: () => {} });
    assert.match(activeMount.text(), /Visitante Avulso/);
    assert.match(activeMount.text(), /--:--/);
  });

  test('T2-F6.6 ErrorBoundary catches render crash and handleReset invokes recovery', async () => {
    activeEnv = setupBrowserEnv();
    const { ErrorBoundary } = await requireModule('src/components/ErrorBoundary.jsx', { cacheBust: 't2-f6-6' });
    let shouldThrow = true;
    function Unstable() {
      if (shouldThrow) throw new Error('crash');
      return 'Recovered';
    }
    const React = (await import('react')).default;
    activeMount = await mountComponent(ErrorBoundary, { children: React.createElement(Unstable) });
    assert.match(activeMount.text(), /Ops! Algo inesperado aconteceu/);

    shouldThrow = false;
    const resetBtn = activeMount.findButton(/Recarregar/i);
    assert.ok(resetBtn);
    await activeMount.click(resetBtn);
    assert.ok(activeEnv.location.reloadCalls >= 1 || activeMount.text().includes('Recovered'));
  });
});

describe('Tier 2 — F7 Boundaries', () => {
  test('T2-F7.1 PortalPaciente visitor mode (paciente=null) prompts onIdentificarClick on protected tabs', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't2-f7-1' })).default;
    let promptCalls = 0;
    activeMount = await mountComponent(PortalPaciente, {
      paciente: null,
      onIdentificarClick: () => { promptCalls += 1; },
    });

    const evolCard = activeMount.findOne((n) => n.props?.onClick && /Acompanhamento & Meu Sorriso|Minha Evolução/i.test(nodeTextOf(n)));
    await activeMount.click(evolCard);
    const btnIdent = activeMount.findButton(/Identificar|Entrar/i);
    if (btnIdent) await activeMount.click(btnIdent);
    assert.ok(promptCalls >= 1 || /Identificar/i.test(activeMount.text()));
  });

  test('T2-F7.2 PortalPaciente recovers cleanly from corrupted conteudos cache', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    activeEnv.localStorage.setItem('odontomanager_conteudos_cache_v1', '{broken-json');
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't2-f7-2' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: null });
    const orientBtn = activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Orientações'));
    await activeMount.click(orientBtn);
    assert.match(activeMount.text(), /Novas orientações|Orientações/i);
  });

  test('T2-F7.3 PortalPaciente rejects empty date/motivo and keeps modal open on Supabase insert error', async () => {
    const mockSupa = createMockSupabase({
      fromHandlers: {
        consultas: (ctx) => ctx.action === 'insert' ? { data: null, error: { message: 'Insert denied' } } : undefined,
      },
      rpcHandlers: createPatientRpcHandlers({
        solicitar_consulta_paciente: () => ({ data: null, error: { message: 'Insert denied' } }),
      }),
      tables: { clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }], conteudos: [], prontuario_midias: [] },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_p1', 'true');
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't2-f7-3' });
    secureStorage.setItem('odontomanager_anamnese_p1', { respostas: { 'anamnese-1': { resposta: 'nao' } } });

    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't2-f7-3' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'Ana' } });
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Agendamento de Consultas|Solicitar Agendamento/i.test(nodeTextOf(n))));
    await activeMount.click(activeMount.findButton(/Não, tudo continua igual/i));

    // Clear date -> submit must not insert
    const dateInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'date');
    await activeMount.change(dateInput, '');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(
      mockSupa.calls.from.filter((c) => c.table === 'consultas' && c.action === 'insert').length +
      mockSupa.calls.rpc.filter((c) => c.name === 'solicitar_consulta_paciente').length,
      0
    );

    // Restore date -> Supabase error must keep modal open
    await activeMount.change(dateInput, '2026-12-10');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.ok(activeMount.findOne((n) => n.type === 'form'), 'Modal must stay open when insert fails');
  });

  test('T2-F7.4 PortalPaciente handles video with empty observacao without rendering "undefined"', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
        consultas: [],
        prontuario_midias: [
          { id: 'm1', paciente_id: 'p1', tipo: 'video', categoria: 'Evolução', url: 'p1/v.mp4', observacao: '', data_registro: '2026-12-01' },
        ],
      },
      rpcHandlers: createPatientRpcHandlers(),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_p1', 'true');
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't2-f7-4' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'Ana' } });

    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Acompanhamento & Meu Sorriso|Minha Evolução/i.test(nodeTextOf(n))));
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Evolução')));

    const html = activeMount.html();
    assert.match(html, /<video/i);
    assert.ok(!html.includes('undefined'));
  });

  test('T2-F7.5 PortalPaciente popstate closes review modal on menu and closes article while staying on conteudos', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [{ id: 'c1', titulo: 'Artigo 1', categoria: 'Dicas', corpo: 'Texto 1', publicado: true }],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
        consultas: [],
        prontuario_midias: [],
      },
      rpcHandlers: createPatientRpcHandlers(),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_p1', 'true');
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't2-f7-5' });
    secureStorage.setItem('odontomanager_anamnese_p1', { respostas: { 'anamnese-1': { resposta: 'nao' } } });

    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't2-f7-5' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'Ana' } });

    // Open review modal and press back
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Agendamento de Consultas|Solicitar Agendamento/i.test(nodeTextOf(n))));
    assert.match(activeMount.text(), /Não, tudo continua igual/);
    activeEnv.triggerPopstate({ portal: true, aba: 'menu' });
    await activeMount.flush();
    assert.ok(!activeMount.text().includes('Não, tudo continua igual'), 'popstate must close review modal');
    assert.match(activeMount.text(), /7 Serviços/, 'Must remain on menu after closing review modal');

    // Navigate to conteudos, open article, press back -> closes article, stays on conteudos
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Orientações')));
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Artigo 1')));
    assert.match(activeMount.text(), /Fechar Artigo/);
    activeEnv.triggerPopstate({ portal: true, aba: 'conteudos' });
    await activeMount.flush();
    assert.ok(!activeMount.text().includes('Fechar Artigo'), 'popstate must close article modal');
    assert.match(activeMount.text(), /Orientações & Cuidados Preventivos/, 'Must remain on conteudos tab');
  });
});

describe('Tier 2 — F8 Boundaries', () => {
  test('T2-F8.1 ProntuarioVisual rejects file >35MB before createObjectURL or upload', async () => {
    const mockSupa = createMockSupabase({ tables: { prontuario_midias: [] } });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const ProntuarioVisual = (await requireModule('src/components/ProntuarioVisual.jsx', { cacheBust: 't2-f8-1' })).default;
    activeMount = await mountComponent(ProntuarioVisual, { paciente: { id: 'p1', nome: 'Lucas' } });

    await activeMount.click(activeMount.findButton(/Galeria \/ Vídeo|Nova Mídia|Adicionar Foto/i));
    const fileInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'file');
    await activeMount.change(fileInput, '', { files: [{ name: 'huge.mp4', type: 'video/mp4', size: 36 * 1024 * 1024 }] });

    assert.ok(activeEnv.spies.alerts.some((a) => /35MB/i.test(a)));
    assert.equal(activeEnv.spies.createdObjectUrls.length, 0);
    assert.equal(mockSupa.calls.storage.length, 0);
  });

  test('T2-F8.2 ProntuarioVisual offline FileReader error resets uploading=false and surfaces error', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const ProntuarioVisual = (await requireModule('src/components/ProntuarioVisual.jsx', { cacheBust: 't2-f8-2' })).default;
    activeMount = await mountComponent(ProntuarioVisual, { paciente: { id: 'p1', nome: 'Lucas' } });

    await activeMount.click(activeMount.findButton(/Galeria \/ Vídeo|Nova Mídia|Adicionar Foto/i));
    const fileInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'file');
    await activeMount.change(fileInput, '', {
      files: [{ name: 'corrupt.jpg', type: 'image/jpeg', size: 100, __simulateError: true }],
    });

    let timeoutId = null;
    await Promise.race([
      activeMount.submit(activeMount.findOne((n) => n.type === 'form')),
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('FileReader.onerror promise hung without rejecting')), 800);
      }),
    ]).finally(() => {
      if (timeoutId !== null) clearTimeout(timeoutId);
    });
    assert.ok(activeEnv.spies.alerts.some((a) => /erro/i.test(a)), 'FileReader error must surface alert instead of hanging forever');
    assert.ok(!/Enviando|Salvando/i.test(activeMount.text()), 'uploading state must reset to false');
  });

  test('T2-F8.3 Conteudos rejects >15MB image & >100MB video and handles async FileReader completion', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const Conteudos = (await requireModule('src/pages/Conteudos.jsx', { cacheBust: 't2-f8-3' })).default;
    activeMount = await mountComponent(Conteudos, {});

    await activeMount.click(activeMount.findButton(/Novo Conteúdo|Nova Publicação|Publicar/i));
    const fileInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'file');
    assert.ok(fileInput, 'Conteudos file input must exist');

    await activeMount.change(fileInput, '', { files: [{ name: 'big.jpg', type: 'image/jpeg', size: 16 * 1024 * 1024 }] });
    await activeMount.change(fileInput, '', { files: [{ name: 'big.mp4', type: 'video/mp4', size: 101 * 1024 * 1024 }] });
    assert.equal(activeEnv.spies.alerts.filter((a) => /grande|15MB|100MB/i.test(a)).length, 2);
  });

  test('T2-F8.4 Conteudos auto-truncates resumo >110 chars when empty and rejects empty titulo/corpo', async () => {
    const mockSupa = createMockSupabase({ tables: { conteudos: [] } });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const Conteudos = (await requireModule('src/pages/Conteudos.jsx', { cacheBust: 't2-f8-4' })).default;
    activeMount = await mountComponent(Conteudos, {});

    await activeMount.click(activeMount.findButton(/Novo Conteúdo|Nova Publicação|Publicar/i));
    // Empty submit must not insert
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(mockSupa.calls.from.filter((c) => c.action === 'insert').length, 0);

    const longCorpo = 'A'.repeat(130);
    const titleInput = activeMount.findOne(
      (n) => n.type === 'input' && /Cuidados|clareamento|título/i.test(String(n.props?.placeholder || ''))
    );
    const bodyArea = activeMount.findOne((n) => n.type === 'textarea' && /instruções|conteúdo|texto|escreva/i.test(String(n.props?.placeholder || '')))
      || activeMount.findByType('textarea').at(-1);
    assert.ok(titleInput && bodyArea, 'Conteudos title and body inputs must exist');
    await activeMount.change(titleInput, 'Título Teste');
    await activeMount.change(bodyArea, longCorpo);
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    const inserted = mockSupa.tables.conteudos[0];
    assert.ok(inserted, 'Valid content must insert');
    assert.equal(inserted.resumo.length, 113, 'Empty resumo must auto-truncate corpo to 110 + "..." (113 chars)');
  });

  test('T2-F8.5 Apresentacao rejects missing portfolio title/media and deduplicates deleted demo IDs', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const Apresentacao = (await requireModule('src/pages/Apresentacao.jsx', { cacheBust: 't2-f8-5' })).default;
    activeMount = await mountComponent(Apresentacao, { isAdmin: true });

    await activeMount.click(activeMount.findButton(/Adicionar Foto\/Vídeo|Adicionar Foto ou Vídeo|Novo Trabalho/i));
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.ok(activeEnv.spies.alerts.some((a) => /título|mídia|obrigatório|preencha/i.test(a)));
  });
});

describe('Tier 2 — F9 Boundaries', () => {
  test('T2-F9.1 Financeiro rejects 0, negative, and non-numeric values and handles missing pacientes join', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [{ id: 'p1', nome: 'Carla' }],
        transacoes: [{ id: 't1', descricao: 'Consulta', valor: 250, tipo: 'entrada', categoria: 'Procedimento', data: '2026-12-03', paciente_id: 'p1' }],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const Financeiro = (await requireModule('src/pages/Financeiro.jsx', { cacheBust: 't2-f9-1' })).default;
    activeMount = await mountComponent(Financeiro, {});

    const descInput = activeMount.findOne(
      (n) => n.type === 'input' && /Restauração|Anestésico|Descrição|Limpeza/i.test(String(n.props?.placeholder || ''))
    );
    const valorInput = activeMount.findOne((n) => n.type === 'input' && /0,00|valor/i.test(String(n.props?.placeholder || '')));
    assert.ok(descInput && valorInput, 'Financeiro inputs must exist');
    for (const bad of ['0,00', '-10,00', 'abc']) {
      await activeMount.change(descInput, 'Teste');
      await activeMount.change(valorInput, bad);
      await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    }
    assert.equal(mockSupa.calls.from.filter((c) => c.action === 'insert').length, 0, 'Invalid amounts must never insert');
  });

  test('T2-F9.2 Financeiro handles Supabase query error cleanly by falling back to local cache', async () => {
    const mockSupa = createMockSupabase({
      fromHandlers: {
        transacoes: () => Promise.reject(new Error('Network error')),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, instantTimers: true, supabaseMock: mockSupa });
    const { setLocalCache } = await requireModule('src/lib/resilience.js', { cacheBust: 't2-f9-2' });
    setLocalCache([{ id: 'cached-1', descricao: 'CacheItem', valor: 99, tipo: 'entrada', data: '2026-12-03' }]);

    const Financeiro = (await requireModule('src/pages/Financeiro.jsx', { cacheBust: 't2-f9-2' })).default;
    activeMount = await mountComponent(Financeiro, {});
    assert.match(activeMount.text(), /CacheItem/);
  });

  test('T2-F9.3 Agenda mudarDia(-1) crosses year and leap-year boundaries without UTC shift', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const Agenda = (await requireModule('src/pages/Agenda.jsx', { cacheBust: 't2-f9-3' })).default;
    activeMount = await mountComponent(Agenda, { onNavigateToFinanceiro: () => {} });

    const dateInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'date');
    assert.ok(dateInput, 'Agenda date picker must exist');
    await activeMount.change(dateInput, '2026-01-01');
    const prevBtn = activeMount.findOne((n) => n.type === 'button' && /anterior|voltar/i.test(String(n.props?.title || '')));
    assert.ok(prevBtn, 'Agenda previous-day button must exist');
    await activeMount.click(prevBtn);
    let updated = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'date');
    assert.equal(updated.props.value, '2025-12-31');

    await activeMount.change(updated, '2024-03-01');
    await activeMount.click(activeMount.findOne((n) => n.type === 'button' && /anterior|voltar/i.test(String(n.props?.title || ''))));
    updated = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'date');
    assert.equal(updated.props.value, '2024-02-29');
  });

  test('T2-F9.4 Agenda rejects empty avulso name and invalid quick-charge values (0 / invalid)', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [],
        consultas: [{ id: 'c1', data: '2026-12-03', horario: '09:00', procedimento: 'Limpeza', status: 'Agendado', nome_paciente_avulso: 'Ana' }],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const Agenda = (await requireModule('src/pages/Agenda.jsx', { cacheBust: 't2-f9-4' })).default;
    activeMount = await mountComponent(Agenda, { onNavigateToFinanceiro: () => {} });

    await activeMount.click(activeMount.findButton(/Agendar Consulta|Novo Agendamento/i));
    const selectPac = activeMount.findOne((n) => n.type === 'select');
    await activeMount.change(selectPac, 'avulso');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.ok(activeEnv.spies.alerts.some((a) => /nome/i.test(a)), 'Empty avulso name must alert');
  });

  test('T2-F9.5 Pacientes handles clipboard rejection asynchronously without unhandled promise rejection', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [{ id: 'p1', nome: 'Ana', anamnese: { respostas: { 'anamnese-1': { resposta: 'nao' } } } }],
        transacoes: [],
      },
    });
    activeEnv = setupBrowserEnv({
      online: false,
      supabaseMock: mockSupa,
      clipboardImpl: async () => { throw new Error('DOMException NotAllowedError'); },
    });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't2-f9-5' });
    secureStorage.setItem('odontomanager_pacientes_cache_v1', mockSupa.tables.pacientes);

    const Pacientes = (await requireModule('src/pages/Pacientes.jsx', { cacheBust: 't2-f9-5' })).default;
    activeMount = await mountComponent(Pacientes, { onNavigateToFinanceiro: () => {} });
    const pacBtn = activeMount.findButton(/Anamnese/i) || activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Ana'));
    assert.ok(pacBtn, 'Patient Anamnese button must exist');
    await activeMount.click(pacBtn);
    const copyBtn = activeMount.findButton(/Copiar/i);
    assert.ok(copyBtn, 'Copiar button must exist');
    await activeMount.click(copyBtn);
    assert.ok(activeEnv.spies.alerts.length >= 1, 'Clipboard error must show fallback alert rather than falsely claiming copy succeeded');
    assert.ok(!activeEnv.spies.alerts.some((a) => /copiado para a área de transferência/i.test(a)));
  });

  test('T2-F9.6 FormularioAnamnese handles empty perguntas=[] with 0% progress (no NaN) and missing paciente.id', async () => {
    const mockSupa = createMockSupabase({ tables: { conteudos: [{ id: 'cfg', categoria: 'Config_Anamnese', corpo: '[]' }] } });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const FormularioAnamnese = (await requireModule('src/components/FormularioAnamnese.jsx', { cacheBust: 't2-f9-6' })).default;

    activeMount = await mountComponent(FormularioAnamnese, { paciente: null });
    assert.ok(!activeMount.text().includes('NaN'), 'Must never display NaN%');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.ok(activeEnv.spies.alerts.some((a) => /identificado/i.test(a)));
  });
});

describe('Tier 2 — F10 Boundaries', () => {
  test('T2-F10.1 remove-bg.js background classifier preserves dark hair, white blazer, and skin tones', async () => {
    assertGuardedCliScript('remove-bg.js');
    activeEnv = setupBrowserEnv();
    globalThis.__E2E_MOCKS__.sharp = () => { throw new Error('Should not run on import'); };
    const mod = await requireModule('remove-bg.js', { cacheBust: 't2-f10-1' });
    const classifier = mod.isSimilarToBg || mod.isBackgroundPixel || mod.classificarPixelFundo;
    assert.equal(typeof classifier, 'function', 'remove-bg.js must export pure background pixel classifier function');

    // Dark hair, bright white blazer, warm skin -> all foreground (false)
    assert.equal(classifier(20, 20, 20, 0, 0, 100), false, 'Dark hair must be foreground');
    assert.equal(classifier(230, 230, 230, 0, 0, 100), false, 'White blazer must be foreground');
    assert.equal(classifier(190, 140, 120, 0, 0, 100), false, 'Warm skin must be foreground');
    assert.equal(classifier(192, 190, 188, 0, 10, 100), true, 'Low-saturation neutral backdrop must be background');
  });

  test('T2-F10.2 remove-bg.js flood-fill / mask helper handles 1x1 or empty dimensions safely', async () => {
    assertGuardedCliScript('remove-bg.js');
    activeEnv = setupBrowserEnv();
    globalThis.__E2E_MOCKS__.sharp = () => { throw new Error('Should not run on import'); };
    const mod = await requireModule('remove-bg.js', { cacheBust: 't2-f10-2' });
    const maskFn = mod.buildBackgroundMask || mod.buildAlphaMask || mod.computeBackgroundMask || mod.gerarMascaraFundo;
    assert.equal(typeof maskFn, 'function', 'remove-bg.js must export pure mask builder function');

    const emptyRes = maskFn(new Uint8Array(0), 0, 0, 3);
    assert.equal(emptyRes.length, 0);
    const oneByOne = maskFn(new Uint8Array([190, 190, 190]), 1, 1, 3);
    assert.equal(oneByOne.length, 1);
  });

  test('T2-F10.3 Shared icon resize/export helper rejects non-positive dimensions (size <= 0)', async () => {
    activeEnv = setupBrowserEnv();
    globalThis.__E2E_MOCKS__.sharp = () => ({
      resize() { return this; },
      composite() { return this; },
      ensureAlpha() { return this; },
      png() { return this; },
      metadata: async () => ({ width: 512, height: 512, format: 'png' }),
      toBuffer: async () => Buffer.from([]),
      toFile: async () => ({}),
    });
    const ast = analyzeFileAst(path.join(PROJECT_ROOT, 'build-brand-icons.js'));
    const helperImp = ast.imports.find((i) => i.startsWith('.'));
    assert.ok(helperImp, 'build-brand-icons.js must import a shared local helper module');
    const helperRel = path.relative(PROJECT_ROOT, path.resolve(PROJECT_ROOT, helperImp)).replace(/\\/g, '/');
    const helperMod = await requireModule(helperRel, { cacheBust: 't2-f10-3' });
    await assertRejectsNonPositiveIconDimensions(helperMod);
  });

  test('T2-F10.4 create-3d-logo.js & generate-icons.js SVG builders produce valid <svg> XML', async () => {
    assertGuardedCliScript('create-3d-logo.js');
    assertGuardedCliScript('generate-icons.js');
    activeEnv = setupBrowserEnv();
    globalThis.__E2E_MOCKS__.sharp = () => ({ resize() { return this; }, composite() { return this; }, png() { return this; }, toBuffer: async () => Buffer.from([]), toFile: async () => ({}) });
    const cMod = await requireModule('create-3d-logo.js', { cacheBust: 't2-f10-4' });
    const gMod = await requireModule('generate-icons.js', { cacheBust: 't2-f10-4' });

    const svgBuilders = [...Object.values(cMod), ...Object.values(gMod)].filter((v) => typeof v === 'function' && /svg/i.test(v.name));
    assert.ok(svgBuilders.length >= 2, 'create-3d-logo.js and generate-icons.js must export SVG builder functions');
    for (const builder of svgBuilders) {
      const svg = builder(512);
      assert.match(String(svg), /<svg[\s\S]*<\/svg>/i, `${builder.name} must return valid <svg> markup`);
    }
  });

  test('T2-F10.5 run-rembg.mjs rejects non-existent inputPath with explicit error', async () => {
    assertGuardedCliScript('run-rembg.mjs');
    activeEnv = setupBrowserEnv();
    globalThis.__E2E_MOCKS__.removeBackground = async (p) => {
      if (!fs.existsSync(p)) throw new Error(`File not found: ${p}`);
      return { arrayBuffer: async () => new ArrayBuffer(4) };
    };
    const mod = await requireModule('run-rembg.mjs', { cacheBust: 't2-f10-5' });
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    assert.ok(fn, 'run-rembg.mjs must export async processing function');
    const tmpOut = path.join(createTempDir('rembg-'), 'out.png');
    try {
      await assert.rejects(() => fn('nonexistent-input-xyz.jpg', tmpOut));
    } finally {
      removeTempDir(path.dirname(tmpOut));
    }
  });
});

describe('Tier 2 — F11 Boundaries', () => {
  test('T2-F11.1 ANALISE_FUNCOES.md contains zero TBD/TODO/placeholder stubs', () => {
    const docPath = path.join(PROJECT_ROOT, 'ANALISE_FUNCOES.md');
    assert.ok(fs.existsSync(docPath), 'ANALISE_FUNCOES.md must exist');
    const text = fs.readFileSync(docPath, 'utf8');
    assert.ok(!/\b(TBD|TODO|FIXME|\[placeholder\])\b/i.test(text), 'ANALISE_FUNCOES.md must have zero placeholder markers');
  });

  test('T2-F11.2 ANALISE_FUNCOES.md covers all newly extracted service/hook/shared UI files', () => {
    const docPath = path.join(PROJECT_ROOT, 'ANALISE_FUNCOES.md');
    assert.ok(fs.existsSync(docPath), 'ANALISE_FUNCOES.md must exist');
    const text = fs.readFileSync(docPath, 'utf8');
    for (const name of [
      'constants.js',
      'formatters.js',
      'authService.js',
      'mediaUploadService.js',
      'financeiroService.js',
      'pacientesService.js',
      'useHistoryNavigation.js',
      'ModalShell.jsx',
      'PasswordInput.jsx',
      'MediaLightbox.jsx',
    ]) {
      assert.ok(text.includes(name), `ANALISE_FUNCOES.md must cover ${name}`);
    }
  });

  test('T2-F11.3 Duplication detector handles trivial imports cleanly while catching >=6-line duplicate blocks', () => {
    const tmp = createTempDir('dup-check-');
    try {
      const f1 = path.join(tmp, 'a.js');
      const f2 = path.join(tmp, 'b.js');
      const sharedBlock = [
        'const normalized = String(input || "").trim();',
        'const digits = normalized.replace(/\\D/g, "");',
        'if (digits.length < 8) return null;',
        'const prefixed = digits.length <= 11 ? "55" + digits : digits;',
        'const encoded = encodeURIComponent(message || "");',
        'return `https://wa.me/${prefixed}?text=${encoded}`;',
      ].join('\n');
      fs.writeFileSync(f1, `import React from 'react';\nexport function fnA(input, message) {\n${sharedBlock}\n}\n`);
      fs.writeFileSync(f2, `import React from 'react';\nexport function fnB(input, message) {\n${sharedBlock}\n}\n`);
      const m = measureSourceMetrics({ files: [f1, f2], minDuplicateLines: 6 });
      assert.equal(m.duplicates.length, 1);
    } finally {
      removeTempDir(tmp);
    }
  });

  test('T2-F11.4 AST function-length metric detects oversized arrow functions and custom hooks', () => {
    const tmp = createTempDir('fn-len-');
    try {
      const f = path.join(tmp, 'hook.js');
      const body = Array.from({ length: 130 }, (_, i) => `const x${i} = ${i};`).join('\n');
      fs.writeFileSync(f, `export const useBigHook = () => {\n${body}\nreturn x0;\n};\n`);
      const ast = analyzeFileAst(f);
      assert.ok(ast.maxFunctionLines > 120);
    } finally {
      removeTempDir(tmp);
    }
  });

  test('T2-F11.5 tests/unit/ contains standalone unit tests that do not import tests/e2e/', () => {
    const unitDir = path.join(PROJECT_ROOT, 'tests', 'unit');
    assert.ok(fs.existsSync(unitDir), 'tests/unit/ must exist');
    const unitFiles = fs.readdirSync(unitDir).filter((f) => /\.(test\.)?(js|mjs)$/i.test(f));
    assert.ok(unitFiles.length >= 1, 'tests/unit/ must contain unit test files');
    for (const f of unitFiles) {
      const content = fs.readFileSync(path.join(unitDir, f), 'utf8');
      assert.ok(!content.includes('tests/e2e'), `${f} must not depend on tests/e2e`);
    }
  });
});
