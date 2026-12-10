import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  PROJECT_ROOT,
  requireModule,
  setupBrowserEnv,
  resetBrowserEnv,
  createMockSupabase,
  createPatientRpcHandlers,
  makeMockJwt,
  mountComponent,
  measureSourceMetrics,
  collectProjectCodeFiles,
  runNodeCli,
  runViteBuildToTemp,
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
// TIER 4 — REAL-WORLD CLINIC SCENARIOS & R1/R2/R3 ACCEPTANCE AUDIT (11 TESTS)
// ============================================================================

describe('Tier 4 — Real-World Dental Clinic Workflows (6 Scenarios)', () => {
  test('T4-S1 New patient onboarding -> anamnesis allergy -> appointment request -> desktop/agenda/pacientes review', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [],
        consultas: [],
        conteudos: [],
        prontuario_midias: [],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
      },
      rpcHandlers: createPatientRpcHandlers({
        verificar_senha_admin: ({ p_senha }) => ({ data: p_senha === 'lorena2026', error: null }),
        identificar_paciente: ({ p_identificador, p_codigo }) => {
          const found = mockSupa.tables.pacientes.filter(
            (p) => p.codigo_acesso === p_codigo && String(p.telefone || '').replace(/\D/g, '').includes('991234567')
          );
          return { data: found, error: null };
        },
        salvar_anamnese_paciente: ({ p_paciente_id, p_respostas, p_observacoes_gerais, p_resumo_alerta }) => {
          const pac = mockSupa.tables.pacientes.find((p) => p.id === p_paciente_id);
          if (pac) {
            pac.anamnese = {
              pacienteId: p_paciente_id,
              respostas: p_respostas,
              observacoesGerais: p_observacoes_gerais,
              alertaClinico: p_resumo_alerta,
              dataAtualizacao: new Date().toISOString(),
            };
            pac.observacoes = p_resumo_alerta;
          }
          return { data: { sucesso: true }, error: null };
        },
      }),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });

    // 1. Self-registration in SplashIntro with 6-digit PIN
    const SplashIntro = (await requireModule('src/components/SplashIntro.jsx', { cacheBust: 't4-s1' })).default;
    let signedUpPatient = null;
    activeMount = await mountComponent(SplashIntro, { onLoginSuccess: (p) => { signedUpPatient = p; } });
    await activeMount.click(activeMount.findButton(/Entrar na Minha Conta/i));
    await activeMount.click(activeMount.findButton(/Criar minha conta|Cadastre-se|Primeiro acesso/i));
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && /Maria Eduarda|nome/i.test(String(n.props?.placeholder || ''))), 'Carla Mendes');
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && (n.props?.type === 'tel' || /98108|99999|WhatsApp/i.test(String(n.props?.placeholder || '')))), '(74) 99123-4567');
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && /729143|PIN|código/i.test(String(n.props?.placeholder || ''))), '654321');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.ok(signedUpPatient && signedUpPatient.id, 'New patient must be registered');
    assert.equal(signedUpPatient.codigo_acesso, '654321');
    activeMount.unmount();

    // 2. Patient fills FormularioAnamnese reporting Penicillin allergy
    const anamSvc = await requireModule('src/lib/anamneseService.js', { cacheBust: 't4-s1' });
    const savedAnam = await anamSvc.salvarAnamnesePaciente(
      signedUpPatient.id,
      signedUpPatient.nome,
      { 'anamnese-1': { resposta: 'sim', observacao: 'Edema de glote (Penicilina)' } },
      'Evitar beta-lactâmicos'
    );
    assert.match(savedAnam.alertaClinico, /Edema de glote/i);

    // 3. Patient uses PortalPaciente -> ModalRevisaoAnamnese -> requests appointment
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't4-s1' });
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowISO = fmt.getLocalDateISO(tomorrow);

    activeEnv.sessionStorage.setItem(`anamnese_convite_dispensado_${signedUpPatient.id}`, 'true');
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't4-s1' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: signedUpPatient });
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Agendamento de Consultas|Solicitar Agendamento/i.test(nodeTextOf(n))));
    assert.match(activeMount.text(), /Edema de glote/i, 'ModalRevisaoAnamnese must show prior allergy alert');
    await activeMount.click(activeMount.findButton(/Não, tudo continua igual/i));

    const dateInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'date');
    if (dateInput) await activeMount.change(dateInput, tomorrowISO);
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.ok(mockSupa.tables.consultas.some((c) => c.paciente_id === signedUpPatient.id && c.status === 'Solicitado'));
    activeMount.unmount();

    // 4. Admin logs into DesktopLogin -> DesktopWelcome sees Solicitado -> Agenda & Pacientes review
    const DesktopLogin = (await requireModule('src/components/DesktopLogin.jsx', { cacheBust: 't4-s1' })).default;
    let adminLogged = false;
    activeMount = await mountComponent(DesktopLogin, { onLoginSuccess: () => { adminLogged = true; } });
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password'), 'lorena2026');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(adminLogged, true);
    activeMount.unmount();

    const DesktopWelcome = (await requireModule('src/components/DesktopWelcome.jsx', { cacheBust: 't4-s1' })).default;
    activeMount = await mountComponent(DesktopWelcome, { onFinish: () => {} });
    assert.match(activeMount.text(), /Carla Mendes/, 'DesktopWelcome must display pending Solicitado request');
    activeMount.unmount();

    const pacSvc = await requireModule('src/lib/pacientesService.js', { cacheBust: 't4-s1' });
    const resumo = pacSvc.formatarResumoAnamnese(signedUpPatient, savedAnam, [
      { id: 'anamnese-1', categoria: 'Alergias', texto: 'Possui alguma alergia?' },
    ]);
    assert.match(resumo, /Carla Mendes/);
    assert.match(resumo, /Edema de glote/i);
  });

  test('T4-S2 Admin settings lifecycle: login -> update WhatsApp & password -> logout purge -> re-login', async () => {
    let currentPwd = 'lorena2026';
    const mockSupa = createMockSupabase({
      tables: { clinica_config: [{ id: 1, whatsapp_clinica: '74981084027', senha_admin: 'f'.repeat(64) }] },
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

    const authSvc = await requireModule('src/lib/authService.js', { cacheBust: 't4-s2' });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't4-s2' });
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't4-s2' });

    // 1. Login with initial password
    const login1 = await authSvc.autenticarAdmin({ senha: 'lorena2026', supabase: mockSupa });
    assert.equal(login1.ok, true);
    secureStorage.setItem('odontomanager_sessao_v1', { tipo: 'admin' });

    // 2. Open Settings in App.jsx, verify empty password field, update WhatsApp + password
    const App = (await requireModule('src/App.jsx', { cacheBust: 't4-s2' })).default;
    activeMount = await mountComponent(App, {});
    await activeMount.click(activeMount.findOne((n) => n.type === 'button' && n.props?.title === 'Configurações do Consultório'));

    const whatsInput = activeMount.findInputByPlaceholder('74981084027');
    const pwdInput = activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'password');
    assert.equal(pwdInput.props.value || '', '', 'Settings must never prefill password hash');

    await activeMount.change(whatsInput, '74988887777');
    await activeMount.change(pwdInput, 'LorenaNova2027');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(mockSupa.tables.clinica_config[0].whatsapp_clinica, '74988887777');

    // 3. Logout -> verify credential purge -> old password fails -> new password succeeds
    await activeMount.click(activeMount.findOne((n) => n.type === 'button' && String(n.props?.title || '').includes('Sair')));
    assert.equal(secureStorage.getItem('odontomanager_sessao_v1'), null);
    assert.equal(secureStorage.getItem('odontomanager_admin_pwd'), null);
    assert.equal(secureStorage.getItem('odontomanager_admin_hash'), null);

    const oldAttempt = await authSvc.autenticarAdmin({ senha: 'lorena2026', supabase: mockSupa });
    assert.equal(oldAttempt.ok, false);
    const newAttempt = await authSvc.autenticarAdmin({ senha: 'LorenaNova2027', supabase: mockSupa });
    assert.equal(newAttempt.ok, true);

    const waUrl = fmt.buildWhatsAppUrl(mockSupa.tables.clinica_config[0].whatsapp_clinica, 'Teste');
    assert.ok(waUrl.startsWith('https://wa.me/5574988887777?text='));
  });

  test('T4-S3 Clinical media lifecycle: upload photo & video -> bucket path -> expired JWT refresh -> patient lightbox', async () => {
    const expiredJwt = makeMockJwt(Math.floor(Date.now() / 1000) - 25 * 3600);
    const mockSupa = createMockSupabase({
      tables: {
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
        conteudos: [],
        consultas: [],
        prontuario_midias: [
          {
            id: 'legacy-exp',
            paciente_id: 'pac-1',
            tipo: 'foto',
            categoria: 'Depois',
            url: `https://mock.supabase.co/storage/v1/object/sign/prontuarios/pac-1/depois.jpg?token=${expiredJwt}`,
            observacao: 'Resultado final',
            data_registro: '2026-12-02',
          },
        ],
      },
      rpcHandlers: createPatientRpcHandlers(),
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_pac-1', 'true');

    // 1. Admin uploads Antes photo & Evolução video in ProntuarioVisual
    const ProntuarioVisual = (await requireModule('src/components/ProntuarioVisual.jsx', { cacheBust: 't4-s3' })).default;
    activeMount = await mountComponent(ProntuarioVisual, { paciente: { id: 'pac-1', nome: 'Lucas' } });

    await activeMount.click(activeMount.findButton(/Galeria \/ Vídeo|Nova Mídia|Adicionar Foto/i));
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'file'), '', {
      files: [{ name: 'antes.jpg', type: 'image/jpeg', size: 1024 }],
    });
    const obsInput1 = activeMount.findOne((n) => n.type === 'input' && /observa|descri/i.test(String(n.props?.placeholder || '')))
      || activeMount.findOne((n) => n.type === 'textarea');
    if (obsInput1) await activeMount.change(obsInput1, 'Antes inicial');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.ok(activeEnv.spies.revokedObjectUrls.length >= 1, 'Preview blob URL must be revoked');

    await activeMount.click(activeMount.findButton(/Galeria \/ Vídeo|Nova Mídia|Adicionar Foto/i));
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && n.props?.type === 'file'), '', {
      files: [{ name: 'evol.mp4', type: 'video/mp4', size: 2048 }],
    });
    const obsInput2 = activeMount.findOne((n) => n.type === 'input' && /observa|descri/i.test(String(n.props?.placeholder || '')))
      || activeMount.findOne((n) => n.type === 'textarea');
    if (obsInput2) await activeMount.change(obsInput2, 'Vídeo evolução');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    activeMount.unmount();

    const uploadedRows = mockSupa.tables.prontuario_midias.filter((m) => m.id !== 'legacy-exp');
    assert.equal(uploadedRows.length, 2);
    for (const row of uploadedRows) {
      assert.ok(row.url.startsWith('pac-1/') && !row.url.includes('token='), `Must store relative bucket path, got ${row.url}`);
    }

    // 2 & 3. Fresh storageService cache -> Patient opens PortalPaciente -> re-signs expired URL & renders video lightbox
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't4-s3-patient' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'pac-1', nome: 'Lucas' } });
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Acompanhamento & Meu Sorriso|Minha Evolução/i.test(nodeTextOf(n))));

    const galleryHtml = activeMount.html();
    assert.ok(!galleryHtml.includes(expiredJwt), 'Expired JWT must be refreshed before rendering');
    assert.match(galleryHtml, /Resultado final/);

    const videoTile = activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Vídeo evolução'));
    assert.ok(videoTile, 'Video tile must exist in patient gallery');
    await activeMount.click(videoTile);
    const lbHtml = activeMount.html();
    assert.match(lbHtml, /<video[^>]*controls/i, 'MediaLightbox must render <video controls>');
    assert.match(lbHtml, /Vídeo evolução/);
  });

  test('T4-S4 Offline clinic day (Pacientes + Agenda + Financeiro + PortalPaciente) -> reconnect sync & totals', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        pacientes: [{ id: 'p1', nome: 'João', telefone: '74999990000' }],
        consultas: [{ id: 'c1', paciente_id: 'p1', data: '', horario: '09:00', procedimento: 'Canal', status: 'Agendado', pacientes: { nome: 'João' } }],
        transacoes: [],
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
        conteudos: [],
        prontuario_midias: [],
      },
    });
    activeEnv = setupBrowserEnv({ online: false, supabaseMock: mockSupa });
    const fmt = await requireModule('src/lib/formatters.js', { cacheBust: 't4-s4' });
    const finSvc = await requireModule('src/lib/financeiroService.js', { cacheBust: 't4-s4' });
    const { syncPendingQueue, getPendingQueue } = await requireModule('src/lib/resilience.js', { cacheBust: 't4-s4' });
    const { secureStorage } = await requireModule('src/lib/secureStorage.js', { cacheBust: 't4-s4' });
    mockSupa.tables.consultas[0].data = fmt.getLocalDateISO();
    secureStorage.setItem('odontomanager_pacientes_cache_v1', mockSupa.tables.pacientes);
    secureStorage.setItem('odontomanager_agenda_cache_v1', mockSupa.tables.consultas);

    // 1. Offline patient payment in Pacientes/financeiroService (1.250,50)
    await finSvc.registrarTransacaoComFallback({
      payload: { paciente_id: 'p1', descricao: 'Pagamento Canal', valor: fmt.parseCurrencyInput('1.250,50'), tipo: 'entrada', categoria: 'Procedimento', data: fmt.getLocalDateISO() },
      supabase: mockSupa,
    });

    // 2. Offline Agenda quick-charge (450,00)
    const Agenda = (await requireModule('src/pages/Agenda.jsx', { cacheBust: 't4-s4' })).default;
    activeMount = await mountComponent(Agenda, { onNavigateToFinanceiro: () => {} });
    const statusSelect = activeMount.findOne(
      (n) => n.type === 'select' && activeMount.findAll((o) => o.type === 'option' && o.props?.value === 'Atendido', n).length > 0
    );
    assert.ok(statusSelect, 'Appointment status select must exist');
    await activeMount.change(statusSelect, 'Atendido');
    await activeMount.click(activeMount.findButton(/Lançar Pagamento/i));
    await activeMount.change(activeMount.findOne((n) => n.type === 'input' && /valor|0,00/i.test(String(n.props?.placeholder || ''))), '450,00');
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    activeMount.unmount();

    // 3. Offline expense in Financeiro (200,00)
    await finSvc.registrarTransacaoComFallback({
      payload: { descricao: 'Material Luvas', valor: fmt.parseCurrencyInput('200,00'), tipo: 'saida', categoria: 'Material', data: fmt.getLocalDateISO() },
      supabase: mockSupa,
    });
    assert.equal(getPendingQueue().length, 3, 'All 3 offline transactions must sit in sync queue');

    // 4. Offline patient appointment request -> must NOT falsely alert success
    activeEnv.sessionStorage.setItem('anamnese_convite_dispensado_p1', 'true');
    secureStorage.setItem('odontomanager_anamnese_p1', { respostas: { 'anamnese-1': { resposta: 'nao' } } });
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't4-s4' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: { id: 'p1', nome: 'João' } });
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && /Agendamento de Consultas|Solicitar Agendamento/i.test(nodeTextOf(n))));
    await activeMount.click(activeMount.findButton(/Não, tudo continua igual/i));
    await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
    assert.equal(activeEnv.spies.alerts.some((a) => /enviada com sucesso/i.test(a)), false);
    activeMount.unmount();

    // 5. Network reconnects -> sync queue flushes -> exact financial summary
    activeEnv.setOnline(true);
    const syncedCount = await syncPendingQueue(mockSupa);
    assert.equal(syncedCount, 3);
    assert.equal(getPendingQueue().length, 0);

    const summary = finSvc.calcularResumoFinanceiro(mockSupa.tables.transacoes);
    assert.deepEqual(summary, { entradas: 1700.5, saidas: 200, saldo: 1500.5 });
  });

  test('T4-S5 Content & portfolio publishing isolation across Apresentacao, Conteudos, and PortalPaciente', async () => {
    const mockSupa = createMockSupabase({
      tables: {
        clinica_config: [{ id: 1, whatsapp_clinica: '74981084027' }],
        conteudos: [
          {
            id: 'perf-1',
            titulo: 'Perfil',
            categoria: 'Perfil_Quem_Sou_Eu',
            publicado: true,
            corpo: JSON.stringify({
              nome: 'Dra. Lorena Dourado',
              titulo: 'Cirurgiã-Dentista',
              subtitulo: 'Harmonização & Estética',
              foto_url: '/dra-lorena.jpg',
              bio: 'Bio Atualizada de Produção',
              citacao: 'Sorrisos reais',
              whatsapp: '74981084027',
            }),
          },
          { id: 'pin-1', titulo: 'Solicitação PIN', categoria: 'Solicitacao_PIN', corpo: '{"pin":"1234"}', publicado: false },
          { id: 'anam-1', titulo: 'Anamnese João', categoria: 'Anamnese_Paciente', corpo: '{}', publicado: false },
          { id: 'vid-1', titulo: 'Caso Lentes em Vídeo', categoria: 'Procedimentos (Vídeos)', corpo: 'Demonstração clínica', imagem_url: 'https://x/caso.mp4', publicado: true },
          { id: 'art-1', titulo: 'Guia de Escovação', categoria: 'Higiene Bucal', corpo: 'Guia completo pós-limpeza.', publicado: true },
        ],
      },
    });
    activeEnv = setupBrowserEnv({ online: true, supabaseMock: mockSupa });

    // 1. Apresentacao card Editar syncs updated bio & renders video cleanly
    const Apresentacao = (await requireModule('src/pages/Apresentacao.jsx', { cacheBust: 't4-s5' })).default;
    activeMount = await mountComponent(Apresentacao, { isAdmin: true });
    assert.match(activeMount.text(), /Bio Atualizada de Produção/);
    const cardEditBtn = activeMount.findOne((n) => n.type === 'button' && /^Editar$/i.test(nodeTextOf(n).trim()));
    await activeMount.click(cardEditBtn);
    assert.ok(activeMount.findAll((n) => n.type === 'textarea').some((t) => String(t.props?.value || '').includes('Bio Atualizada de Produção')));
    assert.ok(!/<img[^>]*src="[^"]*\.mp4"/i.test(activeMount.html()), 'Video item must not render <img src="...mp4">');
    activeMount.unmount();

    // 2. Conteudos admin view excludes internal categories
    const Conteudos = (await requireModule('src/pages/Conteudos.jsx', { cacheBust: 't4-s5' })).default;
    activeMount = await mountComponent(Conteudos, {});
    const contText = activeMount.text();
    assert.match(contText, /Guia de Escovação/);
    assert.ok(!contText.includes('Bio Atualizada de Produção'), 'Conteudos must hide Perfil_Quem_Sou_Eu');
    assert.ok(!contText.includes('Solicitação PIN'), 'Conteudos must hide Solicitacao_PIN');
    assert.ok(!contText.includes('Anamnese João'), 'Conteudos must hide Anamnese_Paciente');
    activeMount.unmount();

    // 3. Patient PortalPaciente sees ONLY educational article (with corpo), zero internal leaks
    const PortalPaciente = (await requireModule('src/pages/PortalPaciente.jsx', { cacheBust: 't4-s5' })).default;
    activeMount = await mountComponent(PortalPaciente, { paciente: null });
    await activeMount.click(activeMount.findOne((n) => n.props?.onClick && nodeTextIncludes(n, 'Orientações')));
    const portalText = activeMount.text();
    assert.match(portalText, /Guia completo pós-limpeza\./);
    assert.ok(!portalText.includes('Bio Atualizada de Produção'));
    assert.ok(!portalText.includes('Solicitação PIN'));
    assert.ok(!portalText.includes('Anamnese João'));
  });

  test('T4-S6 Brute-force lockout isolation (admin vs patient), PIN recovery WhatsApp URL, and expiry unlock', async () => {
    const mockSupa = createMockSupabase({
      rpcHandlers: {
        identificar_paciente: ({ p_identificador, p_codigo }) => {
          if (p_identificador.includes('999991111') && p_codigo === '4321') {
            return { data: [{ id: 'p1', nome: 'Maria', telefone: '74999991111' }], error: null };
          }
          return { data: [], error: null };
        },
        verificar_senha_admin: ({ p_senha }) => ({ data: p_senha === 'lorena2026', error: null }),
        solicitar_reenvio_pin: () => ({ data: { sucesso: true, encontrado: true, nome: 'Maria', whatsapp_clinica: '74981084027' }, error: null }),
      },
    });
    activeEnv = setupBrowserEnv({ online: true, instantTimers: true, supabaseMock: mockSupa });

    const authSvc = await requireModule('src/lib/authService.js', { cacheBust: 't4-s6' });
    const rl = await requireModule('src/lib/rateLimiter.js', { cacheBust: 't4-s6' });

    const origNow = Date.now;
    let nowVal = 1_700_000_000_000;
    Date.now = () => nowVal;
    try {
      // 1. 5 wrong patient attempts lock '74999991111' only
      for (let i = 0; i < 5; i++) {
        await authSvc.autenticarUsuario({ identificador: '74999991111', codigoAcesso: '0000', supabase: mockSupa });
      }
      assert.equal(rl.verificarBloqueio('74999991111').bloqueado, true);
      const admNotLocked = await authSvc.autenticarAdmin({ senha: 'lorena2026', supabase: mockSupa });
      assert.equal(admNotLocked.ok, true, 'Patient lockout must NOT lock admin');
      assert.notEqual(admNotLocked.bloqueado, true, 'Patient lockout must NOT set admin bloqueado');
      authSvc.encerrarSessao();

      // 2. 5 wrong admin attempts lock admin independently (verified opaque-box on 6th call)
      for (let i = 0; i < 5; i++) {
        await authSvc.autenticarAdmin({ senha: 'wrong', supabase: mockSupa });
      }
      const sixthAdm = await authSvc.autenticarAdmin({ senha: 'lorena2026', supabase: mockSupa });
      assert.equal(sixthAdm.ok, false, 'Locked admin must reject even valid password before expiry');
      assert.equal(sixthAdm.bloqueado, true, '6th admin attempt must report bloqueado: true');
      assert.equal(rl.verificarBloqueio('74888882222').bloqueado, false, 'Admin lockout must NOT lock other patients');
      assert.equal(rl.verificarBloqueio('74999991234').bloqueado, false, 'Admin lockout must NOT lock unrelated patients');

      // 3. Patient uses ModalEsqueciPin -> WhatsApp recovery URL targets configured clinic number
      const ModalEsqueciPin = (await requireModule('src/components/ModalEsqueciPin.jsx', { cacheBust: 't4-s6' })).default;
      activeMount = await mountComponent(ModalEsqueciPin, { isOpen: true, onClose: () => {}, identificadorInicial: '74999991111' });
      await activeMount.submit(activeMount.findOne((n) => n.type === 'form'));
      await activeMount.click(activeMount.findButton(/Reenviar pelo WhatsApp/i));
      assert.ok(activeEnv.spies.opens.some((o) => o.url.startsWith('https://wa.me/5574981084027?text=')));
      activeMount.unmount();

      // 4. Advance clock 15m 1s -> lockout expires -> legitimate logins succeed and clear counters
      nowVal += 15 * 60 * 1000 + 1000;
      const pacOk = await authSvc.autenticarUsuario({ identificador: '74999991111', codigoAcesso: '4321', supabase: mockSupa });
      assert.equal(pacOk.ok, true);
      assert.equal(rl.verificarBloqueio('74999991111').bloqueado, false);

      const admOk = await authSvc.autenticarAdmin({ senha: 'lorena2026', supabase: mockSupa });
      assert.equal(admOk.ok, true);
      assert.notEqual(admOk.bloqueado, true);
      assert.equal(rl.verificarBloqueio('admin:auth').bloqueado || rl.verificarBloqueio('admin').bloqueado, false);
    } finally {
      Date.now = origNow;
    }
  });
});

describe('Tier 4 — R1 / R2 / R3 Project-Wide Acceptance Audit (5 Gates)', () => {
  test('T4-R1.1 Modularity & function-splitting gate across all src/ and root scripts (R1)', () => {
    assert.equal(fs.existsSync(path.join(PROJECT_ROOT, 'src', 'pages', 'Login.jsx')), false, 'Dead src/pages/Login.jsx must be removed');
    for (const requiredModule of [
      'src/lib/constants.js',
      'src/lib/formatters.js',
      'src/lib/authService.js',
      'src/lib/mediaUploadService.js',
      'src/lib/financeiroService.js',
      'src/lib/pacientesService.js',
      'src/hooks/useHistoryNavigation.js',
      'src/components/shared/ModalShell.jsx',
      'src/components/shared/PasswordInput.jsx',
      'src/components/shared/MediaLightbox.jsx',
    ]) {
      assert.ok(fs.existsSync(path.join(PROJECT_ROOT, requiredModule)), `Missing modular file: ${requiredModule}`);
    }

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

  test('T4-R1.2 ANALISE_FUNCOES.md completeness, defect fixes, and explicit improvement options audit (R1)', () => {
    const docPath = path.join(PROJECT_ROOT, 'ANALISE_FUNCOES.md');
    assert.ok(fs.existsSync(docPath), 'ANALISE_FUNCOES.md deliverable must exist');
    const content = fs.readFileSync(docPath, 'utf8');
    assert.ok(!/\b(TBD|TODO|FIXME|\[placeholder\])\b/i.test(content), 'ANALISE_FUNCOES.md must contain zero placeholder markers');
    assert.match(content, /Op[çc][ãa]o|Op[çc][õo]es|Melhoria/i, 'ANALISE_FUNCOES.md must include explicit improvement options');
    assert.match(content, /Corrigido|Erro|Falha|Bug/i, 'ANALISE_FUNCOES.md must document bugs found and fixed');

    const files = collectProjectCodeFiles({ includeRootScripts: true });
    for (const f of files) {
      const base = path.basename(f);
      assert.ok(content.includes(base), `ANALISE_FUNCOES.md missing entry for ${base}`);
    }
  });

  test('T4-R2.1 Project-wide code duplication elimination gate (R2)', () => {
    const metrics = measureSourceMetrics({ minDuplicateLines: 6 });
    assert.equal(
      metrics.duplicates.length,
      0,
      `Found ${metrics.duplicates.length} duplicate >=6-line blocks: ${metrics.duplicates
        .slice(0, 3)
        .map((d) => d.occurrences.map((o) => `${o.file}:${o.startLine}`).join(' <-> '))
        .join(' | ')}`
    );
  });

  test('T4-R3.1 Full TypeScript typecheck & Vite production build gate (R3)', () => {
    const tscRes = runNodeCli('./node_modules/typescript/bin/tsc', ['--noEmit']);
    assert.equal(tscRes.status, 0, `tsc --noEmit failed:\n${tscRes.stdout}\n${tscRes.stderr}`);

    const buildRes = runViteBuildToTemp();
    assert.equal(buildRes.status, 0, `Vite production build failed:\n${buildRes.stdout}\n${buildRes.stderr}`);
    assert.ok(!/service_role/i.test(buildRes.jsAssetsContent), 'Built JS bundle must not contain service_role');

    const jsChunks = buildRes.files.filter((f) => f.relPath.startsWith('assets/') && f.relPath.endsWith('.js'));
    assert.ok(jsChunks.length >= 2, `Expected split chunks, got ${jsChunks.length}`);
    for (const chunk of jsChunks) {
      assert.ok(chunk.sizeBytes <= 500 * 1024, `Chunk ${chunk.relPath} exceeds 500 kB (${(chunk.sizeBytes / 1024).toFixed(1)} kB)`);
    }
  });

  test('T4-R3.2 Project unit tests (tests/unit/) execution gate (R3)', () => {
    const unitDir = path.join(PROJECT_ROOT, 'tests', 'unit');
    assert.ok(fs.existsSync(unitDir), 'tests/unit/ must exist');
    const unitFiles = fs.readdirSync(unitDir).filter((f) => f.endsWith('.test.mjs') || f.endsWith('.test.js'));
    assert.ok(unitFiles.length >= 1, 'tests/unit/ must contain unit test files');

    const res = spawnSync(process.execPath, ['--test', ...unitFiles.map((f) => path.join('tests', 'unit', f))], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, `tests/unit failed:\n${res.stdout}\n${res.stderr}`);
  });
});
