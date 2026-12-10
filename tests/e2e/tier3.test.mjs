import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PROJECT_ROOT,
  requireModule,
  setupBrowserEnv,
  resetBrowserEnv,
  createMockSupabase,
  createPatientRpcHandlers,
  makeMockJwt,
  mountComponent,
  analyzeFileAst,
  parseSqlFunctionsAndPolicies,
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
// TIER 3 — CROSS-FEATURE PAIRWISE COMBINATIONS (13 TESTS)
// ============================================================================

describe('Tier 3 — Cross-Feature Pairwise Integration', () => {
  test('T3-P1 authService + rateLimiter + supabase.js getAdminToken + encerrarSessao', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: {
        verificar_senha_admin: ({ p_senha }) => ({ data: p_senha === 'Lorena2026!', error: null }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, instantTimers: true, supabaseMock: mockSupa });

    const authSvc = await requireModule('src/lib/authService.js', { cacheBust: 't3-p1' });
    const rl = await requireModule('src/lib/rateLimiter.js', { cacheBust: 't3-p1' });
    const supaMod = await requireModule('src/lib/supabase.js', { cacheBust: 't3-p1' });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't3-p1' });

    // Failed admin attempt increments admin bucket without affecting numeric patient IDs
    const bad = await authSvc.autenticarAdmin({ senha: 'wrong', supabase: mockSupa });
    assert.equal(bad.ok, false);
    assert.equal(rl.verificarBloqueio('74999990000').bloqueado, false);

    // Valid admin login enables getAdminToken()
    const ok = await authSvc.autenticarAdmin({ senha: 'Lorena2026!', supabase: mockSupa });
    assert.equal(ok.ok, true);
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });
    assert.equal(supaMod.getAdminToken(), 'Lorena2026!');

    // Logout clears session + admin credentials so getAdminToken() returns null
    authSvc.encerrarSessao();
    assert.equal(supaMod.getAdminToken(), null);
    assert.equal(secureStorage.getItem('odontomanager_admin_hash'), null);
  });

  test('T3-P2 App.jsx Settings + authCrypto + RPC password change + re-login', async () => {
    let currentPwd = 'lorena2026';
    const mockSupa = createMockSupabase({
      tables: { clinica_config: [{ id: 1, whatsapp_clinica: '74981084027', senha_admin: 'b'.repeat(64) }] },
      rpcHandlers: {
        verificar_senha_admin: ({ p_senha }) => ({ data: p_senha === currentPwd, error: null }),
        alterar_senha_admin: ({ p_senha_atual, p_nova_senha }) => {
          if (p_senha_atual !== currentPwd || !p_nova_senha || p_nova_senha.length < 6) {
            return { data: false, error: null };
          }
          currentPwd = p_nova_senha;
          return { data: true, error: null };
        },
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });

    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't3-p2' });
    const authSvc = await requireModule('src/lib/authService.js', { cacheBust: 't3-p2' });
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });
    secureStorage.setItem('odontomanager_admin_pwd', 'lorena2026');

    const App = (await requireModule('src/App.jsx', { cacheBust: 't3-p2' })).default;
    activeMount = await mountComponent(App, {});

    await activeMount.click(activeMount.findOne((n) => n.type === 'button' && n.props?.title === 'Configurações do Consultório'));
    const whatsInput = activeMount.findInputByPlaceholder('74981084027');
    const pwdInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password');
    assert.equal(pwdInput.props.value || '', '', 'Must NOT prefill hash');

    await activeMount.change(whatsInput, '74988887777');
    await activeMount.change(pwdInput, 'NovaSenha2027');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    assert.equal(mockSupa.tables.clinica_config[0].whatsapp_clinica, '74988887777');

    // Logout and re-login with NEW password
    await activeMount.click(activeMount.findOne((n) => n.type === 'button' && String(n.props?.title || '').includes('Sair')));
    const oldLogin = await authSvc.autenticarAdmin({ senha: 'lorena2026', supabase: mockSupa });
    assert.equal(oldLogin.ok, false);
    const newLogin = await authSvc.autenticarAdmin({ senha: 'NovaSenha2027', supabase: mockSupa });
    assert.equal(newLogin.ok, true);
  });

  test('T3-P3 Agenda offline quick-charge + resilience queue + Financeiro online sync & totals', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [{ id: 'p1', nome: 'Maria', telefone: '74999991111' }],
        consultas: [{ id: 'c1', paciente_id: 'p1', data: '2026-12-03', horario: '09:00', procedimento: 'Coroa', status: 'Agendado', pacientes: { nome: 'Maria' } }],
        transacoes: [],
      },
    });
    activeEnv = setupBrowserEnv({ online: false, supabaseMock: mockSupa });
    const { getLocalDateISO } = await requireModule('src/lib/formatters.js', { cacheBust: 't3-p3' });
    mockSupa.tables.consultas[0].data = getLocalDateISO();
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't3-p3' });
    secureStorage.setItem('odontomanager_pacientes_cache_v1', mockSupa.tables.pacientes);
    secureStorage.setItem('odontomanager_agenda_cache_v1', mockSupa.tables.consultas);

    const Agenda = (await requireModule('src/pages/Agenda.jsx', { cacheBust: 't3-p3' })).default;
    activeMount = await mountComponent(Agenda, { onNavigateToFinanceiro: () => {} });

    const statusSelect = activeMount.findOne(
      (n) => n.type === 'select' && activeMount.findAll((o) => o.type === 'option' && o.props?.value === 'Atendido', n).length > 0
    );
    assert.ok(statusSelect, 'Appointment status select must exist');
    await activeMount.change(statusSelect, 'Atendido');
    await activeMount.click(activeMount.findButton(/Lançar Pagamento/i));
    const cobrancaInput = activeMount.findOne((n) => n.type === 'input' && /valor|0,00/i.test(String(n.props?.placeholder || '')));
    await activeMount.change(cobrancaInput, '1.250,50');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    activeMount.unmount();

    // Go online and mount Financeiro -> syncs queue & updates totals
    activeEnv.setOnline(true);
    const Financeiro = (await requireModule('src/pages/Financeiro.jsx', { cacheBust: 't3-p3' })).default;
    const { syncPendingQueue } = await requireModule('src/lib/resilience.js', { cacheBust: 't3-p3' });
    await syncPendingQueue(mockSupa);

    activeMount = await mountComponent(Financeiro, {});
    assert.ok(mockSupa.tables.transacoes.some((t) => t.valor === 1250.5 && t.paciente_id === 'p1'));
    assert.match(activeMount.text(), /1\.250,50/);
  });

  test('T3-P4 ProntuarioVisual relative bucket path + storageService expired JWT refresh + PortalPaciente MediaLightbox', async () => {
    const expiredJwt = makeMockJwt(Math.floor(Date.now() / 1000) - 7200);
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
        consultas: [],
        prontuario_midias: [
          { id: 'm-exp', paciente_id: 'pac-1', tipo: 'video', categoria: 'Evolução', url: `https://mock.supabase.co/storage/v1/object/sign/prontuarios/pac-1/vid.mp4?token=${expiredJwt}`, observacao: 'Vídeo re-assinado', data_registro: '2026-12-01' },
        ],
      },
      rpcHandlers: createPatientRpcHandlers(),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_pac-1', 'true');

    // Upload new photo in ProntuarioVisual
    const ProntuarioVisual = (await requireModule('src/components/ProntuarioVisual.jsx', { cacheBust: 't3-p4' })).default;
    activeMount = await mountComponent(ProntuarioVisual, { paciente: { id: 'pac-1', nome: 'Ana' } });
    await activeMount.click(activeMount.findButton(/Galeria \/ Vídeo|Nova Mídia|Adicionar Foto/i));
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'file'), '', {
      files: [{ name: 'img.jpg', type: 'image/jpeg', size: 512 }],
    });
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    activeMount.unmount();

    const insertedPhoto = mockSupa.tables.prontuario_midias.find((m) => m.tipo === 'foto');
    assert.ok(insertedPhoto && insertedPhoto.url.startsWith('pac-1/') && !insertedPhoto.url.includes('token='));

    // Patient views in PortalPaciente
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't3-p4' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'pac-1', nome: 'Ana' } });
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Acompanhamento & Meu Sorriso|Minha Evolução/i.test(nodeTextOf(n))));
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Evolução')));

    const html = activeMount.html();
    assert.match(html, /<video/i);
    assert.match(html, /Vídeo re-assinado/);
    assert.ok(!html.includes(expiredJwt), 'Expired JWT must be refreshed before rendering');
  });

  test('T3-P5 Conteudos + Apresentacao + PortalPaciente category isolation', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        conteudos: [
          { id: '1', titulo: 'Perfil', categoria: 'Perfil_Quem_Sou_Eu', corpo: JSON.stringify({ nome: 'Dra. Lorena', bio: 'Bio Isolada', titulo: 'Dentista', subtitulo: 'Sub', foto_url: '/a.jpg', citacao: 'C', whatsapp: '74981084027' }), publicado: true },
          { id: '2', titulo: 'PIN', categoria: 'Solicitacao_PIN', corpo: '{}', publicado: false },
          { id: '3', titulo: 'Trabalho X', categoria: 'Meus Trabalhos', corpo: 'Caso completo', imagem_url: 'https://x/t.jpg', publicado: true },
          { id: '4', titulo: 'Escovação Correta', categoria: 'Higiene Bucal', corpo: 'Texto completo de higiene', publicado: true },
        ],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });

    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't3-p5' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: null });
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Orientações')));
    assert.match(activeMount.text(), /Texto completo de higiene/);
    assert.ok(!activeMount.text().includes('Bio Isolada'));
    activeMount.unmount();

    const Apresentacao = (await requireModule('src/pages/Apresentacao.jsx', { cacheBust: 't3-p5' })).default;
    activeMount = await mountComponent(Apresentacao, { isAdmin: false });
    assert.match(activeMount.text(), /Bio Isolada/);
    assert.match(activeMount.text(), /Trabalho X/);
  });

  test('T3-P6 useHistoryNavigation across App.jsx admin tabs & PortalPaciente gallery lightbox', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
        conteudos: [],
        consultas: [],
        prontuario_midias: [{ id: 'm1', paciente_id: 'p1', tipo: 'foto', categoria: 'Antes', url: 'p1/a.jpg', observacao: 'Foto A', data_registro: '2026-12-01' }],
      },
      rpcHandlers: createPatientRpcHandlers(),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't3-p6' });
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });

    const App = (await requireModule('src/App.jsx', { cacheBust: 't3-p6' })).default;
    activeMount = await mountComponent(App, {});
    await activeMount.click(activeMount.findButton(/Agenda/i));
    assert.ok(!activeMount.text().includes('Acesso Rápido da Clínica'), 'Should navigate into Agenda subpage');
    activeEnv.triggerPopstate({ adminAba: 'menu' });
    await activeMount.flush();
    assert.match(activeMount.text(), /Acesso Rápido da Clínica/, 'popstate must return admin back to menu');
    activeMount.unmount();

    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_p1', 'true');
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't3-p6' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'Ana' } });
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Acompanhamento & Meu Sorriso|Minha Evolução/i.test(nodeTextOf(n))));
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Antes')));
    assert.match(activeMount.text(), /Foto A/);
    activeEnv.triggerPopstate({ portal: true, aba: 'evolucao' });
    await activeMount.flush();
    assert.ok(!activeMount.text().includes('Foto A'), 'popstate must close lightbox');
    assert.match(activeMount.text(), /Minha Evolução/, 'Must remain on Minha Evolução tab after closing lightbox');
    activeEnv.triggerPopstate({ portal: true, aba: 'menu' });
    await activeMount.flush();
    assert.match(activeMount.text(), /7 Serviços/);
  });

  test('T3-P7 anamneseService + FormularioAnamnese + Pacientes + Agenda allergy alert propagation', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [{ id: 'p1', nome: 'Carlos', telefone: '74999992222', observacoes: '' }],
        consultas: [],
        conteudos: [],
      },
      rpcHandlers: {
        salvar_anamnese_paciente: ({ p_paciente_id, p_respostas, p_observacoes_gerais, p_resumo_alerta }) => {
          const pac = mockSupa.tables.pacientes.find((p) => p.id === p_paciente_id);
          if (pac) {
            pac.anamnese = { pacienteId: p_paciente_id, respostas: p_respostas, observacoesGerais: p_observacoes_gerais, alertaClinico: p_resumo_alerta };
            pac.observacoes = p_resumo_alerta;
          }
          return { data: { sucesso: true }, error: null };
        },
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });

    const anamSvc = await requireModule('src/lib/anamneseService.js', { cacheBust: 't3-p7' });
    await anamSvc.salvarAnamnesePaciente('p1', 'Carlos', {
      'anamnese-1': { resposta: 'sim', observacao: 'Penicilina' },
    }, '');

    const { getLocalDateISO } = await requireModule('src/lib/formatters.js', { cacheBust: 't3-p7' });
    const Agenda = (await requireModule('src/pages/Agenda.jsx', { cacheBust: 't3-p7' })).default;
    activeMount = await mountComponent(Agenda, { onNavigateToFinanceiro: () => {} });
    await activeMount.click(activeMount.findButton(/Agendar Consulta|Novo Agendamento/i));
    await activeMount.change(activeMount.findOne((n) => n.type === 'select'), 'p1');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));

    assert.match(activeMount.text(), /Penicilina/i, `Newly created appointment in Agenda must immediately display allergy alert (date ${getLocalDateISO()})`);
  });

  test('T3-P8 SplashIntro 6-digit PIN signup + ModalIdentificarPaciente login + ModalEsqueciPin WhatsApp URL', async () => {
    const mockSupa = createMockSupabase({
      tables: { pacientes: [] },
      rpcHandlers: createPatientRpcHandlers({
        identificar_paciente: ({ p_identificador, p_codigo }) => {
          const found = mockSupa.tables.pacientes.filter(
            (p) => p.codigo_acesso === p_codigo && String(p.telefone || '').replace(/\D/g, '').includes('991234567')
          );
          return { data: found, error: null };
        },
        solicitar_reenvio_pin: () => ({ data: { sucesso: true, encontrado: true, nome: 'Carla', whatsapp_clinica: '74981084027' }, error: null }),
      }),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });

    const SplashIntro = (await requireModule('src/components/SplashIntro.jsx', { cacheBust: 't3-p8' })).default;
    let signedUp = null;
    activeMount = await mountComponent(SplashIntro, { onLoginSuccess: (p) => { signedUp = p; } });
    await activeMount.click(activeMount.findButton(/Entrar na Minha Conta/i));
    await activeMount.click(activeMount.findButton(/Criar minha conta|Cadastre-se|Primeiro acesso/i));
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && /Maria Eduarda|nome/i.test(String(n.props?.placeholder || ''))), 'Carla');
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && (n.props?.type === 'tel' || /98108|99999|WhatsApp/i.test(String(n.props?.placeholder || '')))), '(74) 99123-4567');
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && /729143|PIN|código/i.test(String(n.props?.placeholder || ''))), '729143');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(signedUp?.codigo_acesso, '729143');
    activeMount.unmount();

    const ModalIdentificarPaciente = (await requireModule('src/components/ModalIdentificarPaciente.jsx', { cacheBust: 't3-p8' })).default;
    let identified = null;
    activeMount = await mountComponent(ModalIdentificarPaciente, {
      isOpen: true,
      onClose: () => {},
      onIdentificado: (p) => { identified = p; },
    });
    const idInput = activeMount.findInputByPlaceholder('(74) 99999-9999');
    const pinInput = activeMount.findOne((n) => n.type === 'input' && n !== idInput);
    await activeMount.change(idInput, '74991234567');
    await activeMount.change(pinInput, '729143');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(identified?.codigo_acesso, '729143');
    activeMount.unmount();

    const ModalEsqueciPin = (await requireModule('src/components/ModalEsqueciPin.jsx', { cacheBust: 't3-p8' })).default;
    activeMount = await mountComponent(ModalEsqueciPin, { isOpen: true, onClose: () => {}, identificadorInicial: '74991234567' });
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    await activeMount.click(activeMount.findButton(/Reenviar pelo WhatsApp/i));
    assert.ok(activeEnv.spies.opens.some((o) => o.url.startsWith('https://wa.me/5574981084027?text=')));
  });

  test('T3-P9 schema.sql / harden_security.sql RPC & column contracts match src/ calls and types/index.ts', () => {
    const schemaSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/schema.sql'), 'utf8');
    const hardenSql = fs.readFileSync(path.join(PROJECT_ROOT, 'supabase/harden_security.sql'), 'utf8');
    const typesRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'src/types/index.ts'), 'utf8');

    const schemaParsed = parseSqlFunctionsAndPolicies(schemaSql);
    const hardenParsed = parseSqlFunctionsAndPolicies(hardenSql);

    // Collect every .rpc('name', ...) across src/
    const srcFiles = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(js|jsx|ts|tsx)$/.test(e.name)) srcFiles.push(p);
      }
    };
    walk(path.join(PROJECT_ROOT, 'src'));

    const rpcNames = new Set();
    for (const f of srcFiles) {
      const code = fs.readFileSync(f, 'utf8');
      for (const m of code.matchAll(/\.rpc\(\s*['"]([a-zA-Z0-9_]+)['"]/g)) {
        rpcNames.add(m[1].toLowerCase());
      }
    }
    assert.ok(rpcNames.size >= 4);
    for (const fn of rpcNames) {
      assert.ok(schemaParsed.functions[fn], `schema.sql missing frontend RPC ${fn}`);
      if (hardenParsed.functions[fn]) {
        assert.match(hardenParsed.functions[fn].searchPath || '', /extensions/i, `harden_security.sql ${fn} must keep extensions in search_path`);
      }
    }
    assert.match(hardenSql, /revoke\s+select\s+on\s+public\.clinica_config/i, 'harden_security.sql must revoke direct clinica_config select');

    for (const col of ['anamnese', 'observacao', 'corpo', 'nome_paciente_avulso', 'whatsapp_clinica']) {
      assert.ok(schemaSql.includes(col), `schema.sql missing column ${col}`);
      assert.ok(typesRaw.includes(col), `src/types/index.ts missing column ${col}`);
    }
  });

  test('T3-P10 Pacientes + formatters + anamneseService + pacientesService end-to-end formatting', async () => {
    activeEnv = setupBrowserEnv({ online: false });
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't3-p10' });
    const pacSvc = await requireModule('src/lib/pacientesService.js', { cacheBust: 't3-p10' });

    const parsed = fmt.parseCurrencyInput('2.300,75');
    assert.equal(parsed, 2300.75);
    assert.match(fmt.formatCurrencyBRL(parsed), /R\$\s*2\.300,75/);
    assert.equal(fmt.calcularIdadeLocal('1990-12-03', new Date(2026, 11, 3)), 36);

    const summary = pacSvc.formatarResumoAnamnese(
      { nome: 'Beatriz', telefone: '74999990000' },
      { dataAtualizacao: '2026-12-03T12:00:00Z', alertaClinico: 'ALERGIA: Látex', respostas: { 'anamnese-1': { resposta: 'sim', observacao: 'Látex' } } },
      [{ id: 'anamnese-1', categoria: 'Alergias', texto: 'Alergia?' }]
    );
    assert.match(summary, /03\/12\/2026/);
    assert.match(summary, /ALERGIA:\s*Látex/);
  });

  test('T3-P11 DesktopLogin + authService + DesktopWelcome + formatters today BRT appointments', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: { verificar_senha_admin: ({ p_senha }) => ({ data: p_senha === 'lorena2026', error: null }) },
      tables: {
        consultas: [
          { id: 'c1', data: '', horario: '14:00', procedimento: 'Canal', status: 'Agendado', pacientes: { nome: 'Pedro' } },
          { id: 'c2', data: '2099-01-01', horario: '10:00', procedimento: 'Retorno', status: 'Solicitado', pacientes: { nome: 'Sofia' } },
        ],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't3-p11' });
    mockSupa.tables.consultas[0].data = fmt.getLocalDateISO();

    const DesktopLogin = (await requireModule('src/components/DesktopLogin.jsx', { cacheBust: 't3-p11' })).default;
    let loggedIn = false;
    activeMount = await mountComponent(DesktopLogin, { onLoginSuccess: () => { loggedIn = true; } });
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password'), 'lorena2026');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(loggedIn, true);
    activeMount.unmount();

    const DesktopWelcome = (await requireModule('src/components/DesktopWelcome.jsx', { cacheBust: 't3-p11' })).default;
    activeMount = await mountComponent(DesktopWelcome, { onFinish: () => {} });
    assert.match(activeMount.text(), /Pedro/);
    assert.match(activeMount.text(), /Sofia/);
  });

  test('T3-P12 F10 root scripts output filenames match vite.config.js PWA manifest icons', () => {
    const viteRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'vite.config.js'), 'utf8');
    const scriptsRaw = ['build-brand-icons.js', 'create-3d-logo.js', 'generate-icons.js']
      .map((f) => fs.readFileSync(path.join(PROJECT_ROOT, f), 'utf8'))
      .join('\n');

    for (const icon of ['pwa-192x192.png', 'pwa-512x512.png', 'apple-touch-icon.png', 'favicon.ico', 'icon.svg']) {
      assert.ok(viteRaw.includes(icon), `vite.config.js must reference ${icon}`);
      assert.ok(scriptsRaw.includes(icon), `Root icon scripts must generate ${icon}`);
    }
  });

  test('T3-P13 shared/ModalShell & shared/PasswordInput are reused across auth & config modals', () => {
    const authModals = [
      'src/components/ModalSenhaDentista.jsx',
      'src/components/ModalEsqueciPin.jsx',
      'src/components/ModalIdentificarPaciente.jsx',
      'src/components/DesktopLogin.jsx',
    ];
    let sharedUsers = 0;
    for (const rel of authModals) {
      const ast = analyzeFileAst(path.join(PROJECT_ROOT, rel));
      if (ast.imports.some((i) => /shared\/(ModalShell|PasswordInput)/.test(i))) {
        sharedUsers += 1;
      }
    }
    assert.ok(sharedUsers >= 3, `Expected >=3 auth components importing shared/ModalShell or shared/PasswordInput, found ${sharedUsers}`);
  });
});
