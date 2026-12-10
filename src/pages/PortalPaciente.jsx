import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Logo3D from '../components/Logo3D';

const Apresentacao = lazy(() => import('./Apresentacao'));
import CardMenu3D from '../components/CardMenu3D';
import {
  Calendar,
  Camera,
  BookOpen,
  LogOut,
  Plus,
  Clock,
  Sparkles,
  X,
  Play,
  Columns,
  MessageCircle,
  RefreshCw,
  User,
  Eye,
  Home,
  ShieldCheck,
  ChevronRight,
  ChevronLeft,
  Heart,
  CheckCircle2,
  FileText,
  HeartHandshake,
  ClipboardList
} from 'lucide-react';
import FormularioAnamnese from '../components/FormularioAnamnese';
import ModalRevisaoAnamnese from '../components/ModalRevisaoAnamnese';
import MediaLightbox from '../components/shared/MediaLightbox.jsx';
import { getAnamnesePaciente } from '../lib/anamneseService';
import { resolverMidiasSeguras } from '../lib/storageService';
import { getLocalDateISO, buildWhatsAppUrl } from '../lib/formatters';
import { enqueuePendingMutation } from '../lib/resilience';
import { CONTEUDOS_CATEGORIAS_INTERNAS, CLINIC_WHATSAPP_DEFAULT, STORAGE_KEYS } from '../lib/constants';
import { secureStorage } from '../lib/secureStorage';
import {
  notifySuccess,
  notifyWarning,
  notifyInfo,
  notifyError,
} from '../lib/feedback';

export default function PortalPaciente({
  paciente,
  onLogout,
  onIdentificarClick,
  onAcessarPainelClinico
}) {
  const [aba, setAba] = useState('menu'); // Inicia nos Menus 3D conforme solicitado pelo usuário!
  const [consultas, setConsultas] = useState([]);
  const [midias, setMidias] = useState([]);
  const [conteudos, setConteudos] = useState([]);
  const [whatsappClinica, setWhatsappClinica] = useState('');
  const [loading, setLoading] = useState(false);

  // Solicitação de agendamento
  const [modalSolicitarAberto, setModalSolicitarAberto] = useState(false);
  const [dataSugerida, setDataSugerida] = useState(
    () => getLocalDateISO(new Date(Date.now() + 86400000))
  );
  const [horarioSugerido, setHorarioSugerido] = useState('09:00');
  const [motivo, setMotivo] = useState('Avaliação / Primeira Consulta');
  const [obsSolicitacao, setObsSolicitacao] = useState('');
  const [enviandoSolicitacao, setEnviandoSolicitacao] = useState(false);

  // Lightbox e comparador
  const [midiaSelecionada, setMidiaSelecionada] = useState(null);
  const [modoComparador, setModoComparador] = useState(false);
  const [fotoAntesId, setFotoAntesId] = useState('');
  const [fotoDepoisId, setFotoDepoisId] = useState('');

  // Leitura de conteúdo
  const [conteudoLendo, setConteudoLendo] = useState(null);

  // Anamnese do paciente
  const [anamneseConcluida, setAnamneseConcluida] = useState(false);
  const [anamneseDados, setAnamneseDados] = useState(null);
  const [modalConviteAnamnese, setModalConviteAnamnese] = useState(false);
  const [modalRevisaoAnamneseAberto, setModalRevisaoAnamneseAberto] = useState(false);
  const [retornarParaAgendamentoAposAnamnese, setRetornarParaAgendamentoAposAnamnese] = useState(false);

  // =========================================================================
  // INTEGRAÇÃO COM BOTÃO NATIVO DE VOLTAR DO CELULAR (HISTÓRICO PWA / MOBILE)
  // =========================================================================
  const abaRef = useRef(aba);
  abaRef.current = aba;

  const modalSolicitarRef = useRef(modalSolicitarAberto);
  modalSolicitarRef.current = modalSolicitarAberto;

  const modalConviteAnamneseRef = useRef(modalConviteAnamnese);
  modalConviteAnamneseRef.current = modalConviteAnamnese;

  const modalRevisaoAnamneseRef = useRef(modalRevisaoAnamneseAberto);
  modalRevisaoAnamneseRef.current = modalRevisaoAnamneseAberto;

  const conteudoLendoRef = useRef(conteudoLendo);
  conteudoLendoRef.current = conteudoLendo;

  const midiaSelecionadaRef = useRef(midiaSelecionada);
  midiaSelecionadaRef.current = midiaSelecionada;

  const modoComparadorRef = useRef(modoComparador);
  modoComparadorRef.current = modoComparador;

  // Navegar para outra aba gravando no histórico nativo
  const navegarParaAba = useCallback((novaAba) => {
    if (novaAba === abaRef.current) return;
    if (novaAba !== 'menu') {
      window.history.pushState({ portal: true, aba: novaAba }, '', `#${novaAba}`);
    } else {
      if (window.history.state?.aba && window.history.state.aba !== 'menu') {
        window.history.back();
        return;
      }
    }
    setAba(novaAba);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Voltar ao menu principal respeitando a pilha de navegação do celular
  const voltarAoMenu = useCallback(() => {
    if (window.history.state?.aba && window.history.state.aba !== 'menu') {
      window.history.back();
    } else {
      setAba('menu');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Abertura e fechamento de modais com suporte a voltar nativo
  const abrirModalSolicitar = useCallback(() => {
    window.history.pushState({ portal: true, aba: abaRef.current, modal: 'solicitar' }, '', '#solicitar');
    setModalSolicitarAberto(true);
  }, []);

  const fecharModalSolicitar = useCallback(() => {
    if (window.history.state?.modal === 'solicitar') {
      window.history.back();
    } else {
      setModalSolicitarAberto(false);
    }
  }, []);

  // Fluxo de verificação de anamnese pré-agendamento
  const iniciarFluxoAgendamento = useCallback(() => {
    if (!paciente && onIdentificarClick) {
      onIdentificarClick();
      return;
    }
    // Sempre abre a revisão de anamnese ao solicitar agendamento
    setModalRevisaoAnamneseAberto(true);
  }, [paciente, onIdentificarClick]);

  const fecharModalRevisaoAnamnese = useCallback(() => {
    setModalRevisaoAnamneseAberto(false);
  }, []);

  const handleProsseguirSemAlteracao = useCallback(() => {
    setModalRevisaoAnamneseAberto(false);
    const dataHoje = new Date().toLocaleDateString('pt-BR');
    setObsSolicitacao((prev) => {
      const nota = `[Saúde revisada sem alterações em ${dataHoje}]`;
      if (!prev) return nota;
      if (prev.includes('Saúde revisada')) return prev;
      return `${prev} | ${nota}`;
    });
    navegarParaAba('consultas');
    abrirModalSolicitar();
  }, [abrirModalSolicitar, navegarParaAba]);

  const handleRefazerOuAlterar = useCallback(() => {
    setModalRevisaoAnamneseAberto(false);
    setRetornarParaAgendamentoAposAnamnese(true);
    navegarParaAba('anamnese');
  }, [navegarParaAba]);

  const abrirConteudo = useCallback((item) => {
    window.history.pushState({ portal: true, aba: abaRef.current, modal: 'conteudo' }, '', '#artigo');
    setConteudoLendo(item);
  }, []);

  const fecharConteudo = useCallback(() => {
    if (window.history.state?.modal === 'conteudo') {
      window.history.back();
    } else {
      setConteudoLendo(null);
    }
  }, []);

  const abrirMidia = useCallback((m) => {
    window.history.pushState({ portal: true, aba: abaRef.current, modal: 'midia' }, '', '#midia');
    setMidiaSelecionada(m);
  }, []);

  const fecharMidia = useCallback(() => {
    if (window.history.state?.modal === 'midia') {
      window.history.back();
    } else {
      setMidiaSelecionada(null);
    }
  }, []);

  // Intercepta o evento 'popstate' acionado quando o usuário clica no botão nativo de voltar
  useEffect(() => {
    // Garante que o estado base do menu está registrado no histórico
    if (!window.history.state?.portal) {
      window.history.replaceState({ portal: true, aba: 'menu' }, '', '#menu');
    }

    const handlePopState = (e) => {
      // 0. Se modal de revisão de saúde estiver aberto, fecha o modal
      if (modalRevisaoAnamneseRef.current) {
        setModalRevisaoAnamneseAberto(false);
        return;
      }

      // 0.1 Se modal de convite de anamnese estiver aberto, fecha o modal
      if (modalConviteAnamneseRef.current) {
        setModalConviteAnamnese(false);
        return;
      }

      // 1. Se modal de solicitação estiver aberto, fecha o modal
      if (modalSolicitarRef.current) {
        setModalSolicitarAberto(false);
        return;
      }

      // 2. Se leitura de artigo/orientação estiver aberta, fecha o modal
      if (conteudoLendoRef.current) {
        setConteudoLendo(null);
        return;
      }

      // 3. Se foto/vídeo estiver ampliado em tela cheia, fecha o lightbox
      if (midiaSelecionadaRef.current) {
        setMidiaSelecionada(null);
        return;
      }

      // 4. Se modo comparador estiver ativo, volta para a galeria
      if (modoComparadorRef.current) {
        setModoComparador(false);
        return;
      }

      // 5. Retorna para a aba anterior gravada no histórico (ou menu principal)
      const targetAba = e.state?.aba || 'menu';
      setAba(targetAba);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const carregarDadosDoPaciente = useCallback(async () => {
    setLoading(true);
    try {
      if (isSupabaseConfigured && navigator.onLine) {
        // Consultas e mídias se houver paciente
        const promises = [
          supabase
            .from('conteudos')
            .select('*')
            .eq('publicado', true)
            .neq('categoria', 'Anamnese_Paciente')
            .neq('categoria', 'Config_Anamnese')
            .neq('categoria', 'Perfil_Quem_Sou_Eu')
            .neq('categoria', 'Solicitacao_PIN')
            .order('created_at', { ascending: false }),
          supabase.from('clinica_config').select('whatsapp_clinica').eq('id', 1).single()
        ];

        if (paciente?.id) {
          promises.push(
            supabase.from('consultas').select('*').eq('paciente_id', paciente.id).order('data', { ascending: false }).order('horario', { ascending: true })
          );
          promises.push(
            supabase.from('prontuario_midias').select('*').eq('paciente_id', paciente.id).order('data_registro', { ascending: false })
          );
        }

        const resultados = await Promise.all(promises);
        if (resultados[0]?.data) {
          // Garante exclusão total de registros internos no mural público e resolve mídias assinadas
          const artigosEducativos = resultados[0].data.filter(
            (c) =>
              c.publicado === true &&
              !CONTEUDOS_CATEGORIAS_INTERNAS.includes(c.categoria) &&
              c.categoria !== 'Solicitacao_PIN'
          );
          const artigosComUrls = await resolverMidiasSeguras(artigosEducativos, 86400, supabase, 'imagem_url');
          setConteudos(artigosComUrls);
        }
        if (resultados[1]?.data?.whatsapp_clinica) setWhatsappClinica(resultados[1].data.whatsapp_clinica);

        if (paciente?.id) {
          if (resultados[2]?.data) setConsultas(resultados[2].data);
          if (resultados[3]?.data) {
            const midiasSeguras = await resolverMidiasSeguras(resultados[3].data);
            setMidias(midiasSeguras);
          }

          // Verifica se o paciente já respondeu a Anamnese
          const anamneseData = await getAnamnesePaciente(paciente.id);
          setAnamneseDados(anamneseData);
          const jaPreencheu = Boolean(
            anamneseData?.respostas && Object.keys(anamneseData.respostas).length > 0
          );
          setAnamneseConcluida(jaPreencheu);

          if (!jaPreencheu) {
            const dispensado = sessionStorage.getItem(`anamnese_convite_dispensado_${paciente.id}`);
            if (!dispensado) {
              setModalConviteAnamnese(true);
            }
          }
        }
      } else {
        // Fallback offline de conteúdos educativos
        try {
          const parsed = secureStorage.getItem(STORAGE_KEYS.CONTEUDOS_CACHE, []);
          const filtrados = (Array.isArray(parsed) ? parsed : []).filter(
            (c) =>
              !CONTEUDOS_CATEGORIAS_INTERNAS.includes(c.categoria) &&
              c.categoria !== 'Solicitacao_PIN' &&
              c.publicado === true
          );
          setConteudos(filtrados);
        } catch (e) {}

        if (paciente?.id) {
          const anamneseData = await getAnamnesePaciente(paciente.id);
          setAnamneseDados(anamneseData);
          const jaPreencheu = Boolean(
            anamneseData?.respostas && Object.keys(anamneseData.respostas).length > 0
          );
          setAnamneseConcluida(jaPreencheu);

          if (!jaPreencheu) {
            const dispensado = sessionStorage.getItem(`anamnese_convite_dispensado_${paciente.id}`);
            if (!dispensado) {
              setModalConviteAnamnese(true);
            }
          }
        }
      }
    } catch (err) {
      console.error('Erro ao carregar dados do portal do paciente:', err);
    } finally {
      setLoading(false);
    }
  }, [paciente]);

  useEffect(() => {
    carregarDadosDoPaciente();
  }, [carregarDadosDoPaciente]);

  async function handleSolicitarAgendamento(e) {
    e.preventDefault();
    if (!dataSugerida || !horarioSugerido || !motivo.trim()) return;

    if (!paciente?.id) {
      notifyWarning('Para agendar diretamente, por favor identifique-se ou fale pelo WhatsApp.');
      if (onIdentificarClick) onIdentificarClick();
      return;
    }

    setEnviandoSolicitacao(true);
    const nova = {
      paciente_id: paciente.id,
      data: dataSugerida,
      horario: horarioSugerido,
      duracao_minutos: 60,
      procedimento: motivo.trim(),
      status: 'Solicitado',
      observacoes: obsSolicitacao.trim()
        ? `Solicitado pelo Portal: ${obsSolicitacao.trim()}`
        : 'Solicitado pelo Portal do Paciente',
    };

    try {
      let salvoRemoto = false;
      if (isSupabaseConfigured && navigator.onLine && !String(paciente.id).startsWith('offline-')) {
        try {
          const { data, error } = await supabase.from('consultas').insert([nova]).select();
          if (error) throw error;
          if (data && data[0]) {
            setConsultas([data[0], ...consultas]);
            salvoRemoto = true;
          }
        } catch (remoteErr) {
          console.warn('Falha ao enviar solicitação online, salvando na fila offline:', remoteErr);
        }
      }

      if (salvoRemoto) {
        notifySuccess('Solicitação enviada com sucesso! A Dra. Lorena receberá na agenda e confirmará seu horário.');
      } else {
        const localId = `offline-${Date.now()}`;
        const consultaLocal = {
          ...nova,
          id: localId,
          created_at: new Date().toISOString(),
          isOffline: true,
        };
        setConsultas([consultaLocal, ...consultas]);
        enqueuePendingMutation({
          tabela: 'consultas',
          operacao: 'insert',
          payload: nova,
          localId,
        });
        notifyInfo('Sem conexão no momento: solicitação salva localmente e será sincronizada assim que a internet voltar.');
      }

      fecharModalSolicitar();
      setObsSolicitacao('');
      navegarParaAba('consultas');
    } catch (err) {
      notifyError('Não foi possível enviar a solicitação: ' + err.message);
    } finally {
      setEnviandoSolicitacao(false);
    }
  }

  function linkWhatsAppClinica() {
    const tel = whatsappClinica || CLINIC_WHATSAPP_DEFAULT;
    const nome = paciente?.nome || 'Paciente';
    const texto = `Olá Dra. Lorena! Sou ${nome} e estou entrando em contato pelo aplicativo.`;
    return buildWhatsAppUrl(tel, texto);
  }

  const primeiroNome = paciente?.nome?.split(' ')[0] || 'Paciente';

  const statusInfo = {
    Solicitado: { label: 'Aguardando Confirmação', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    Agendado: { label: 'Agendado', cls: 'bg-stone-100 text-stone-800 border-stone-200' },
    Confirmado: { label: 'Confirmado', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    Atendido: { label: 'Realizada', cls: 'bg-[#FAF5F0] text-[#5A3E2D] border-[#EADBCE]' },
    Cancelado: { label: 'Cancelada', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    Faltou: { label: 'Não compareceu', cls: 'bg-stone-100 text-stone-600 border-stone-200' },
  };

  const listaAntes = midias.filter((m) => m.categoria === 'Antes' && m.tipo === 'foto');
  const listaDepois = midias.filter((m) => m.categoria === 'Depois' && m.tipo === 'foto');
  const fotoAntes = listaAntes.find((f) => f.id === fotoAntesId) || listaAntes[0];
  const fotoDepois = listaDepois.find((f) => f.id === fotoDepoisId) || listaDepois[0];

  return (
    <div className="min-h-screen bg-[#FAF8F5] flex flex-col font-sans antialiased pb-10">
      
      {/* HEADER SUPERIOR DO APP MOBILE DO PACIENTE */}
      <header className="bg-white/95 backdrop-blur-md border-b border-[#EADBCE] sticky top-0 z-40 shadow-xs">
        <div className="max-w-md sm:max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          
          {/* Logo Oficial e Título */}
          <div
            onClick={voltarAoMenu}
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <Logo3D size="sm" withBadge={true} interactive={true} />
            <div>
              <h1 className="text-sm font-extrabold text-[#5A3E2D] leading-tight group-hover:text-[#442E20] transition-colors">
                {paciente ? `Olá, ${primeiroNome}!` : 'Dra. Lorena Dourado'}
              </h1>
              <p className="text-[10px] font-bold text-[#A38F7A] uppercase tracking-wider">
                {paciente ? 'Portal do Paciente' : 'Odontologia Preventiva'}
              </p>
            </div>
          </div>

          {/* Botões do Topo: Voltar ao Menu (se em subpágina) + WhatsApp + Sair */}
          <div className="flex items-center gap-2">
            {aba !== 'menu' && (
              <button
                onClick={voltarAoMenu}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#FAF5F0] hover:bg-[#F3ECE2] text-[#5A3E2D] border border-[#EADBCE] text-xs font-bold rounded-xl transition-all shadow-xs"
                title="Voltar ao Menu Principal"
              >
                <ChevronLeft className="h-4 w-4 text-[#8C5C4A]" />
                <span>Menu</span>
              </button>
            )}

            <a
              href={linkWhatsAppClinica()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold rounded-xl transition-all shadow-xs"
              title="Falar no WhatsApp"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">WhatsApp</span>
            </a>

            {/* Botão Sair da Conta do Paciente */}
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF5F0] hover:bg-[#F3ECE2] text-[#5A3E2D] border border-[#EADBCE] text-xs font-bold rounded-xl transition-all shadow-xs"
              title="Sair da conta"
            >
              <LogOut className="h-3.5 w-3.5 text-stone-500" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      {/* CONTEÚDO PRINCIPAL */}
      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 flex-1">
        {loading ? (
          <div className="py-16 text-center text-sm text-stone-500">
            <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-[#5A3E2D]" />
            Carregando informações...
          </div>
        ) : (
          <>
            {/* =========================================================================
                ABA 1: MENU PRINCIPAL EM 3D (TELA INICIAL DO PACIENTE)
               ========================================================================= */}
            {aba === 'menu' && (
              <div className="space-y-6 animate-screen-enter">
                {/* Título da Seção */}
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold text-[#5A3E2D]">Acesso Rápido</h3>
                    <p className="text-[11px] sm:text-xs text-stone-500">Selecione uma opção para acessar:</p>
                  </div>
                  <span className="text-[10px] font-bold text-[#A38F7A] uppercase tracking-wider bg-[#FAF5F0] px-2.5 py-1 rounded-full border border-[#EADBCE]">
                    7 Serviços
                  </span>
                </div>

                {/* LISTA DE MENUS ARREDONDADOS EM 3D (OCUPA A TELA COM CONFORTO E CLAREZA) */}
                <div className="flex flex-col gap-3 sm:gap-3.5 max-w-2xl mx-auto">
                  {/* Item 1: Agendamento */}
                  <CardMenu3D
                    icon={Calendar}
                    badgeText="Horários"
                    title="Agendamento de Consultas"
                    subtitle="Solicite novos horários e confirme suas datas"
                    highlight={true}
                    onClick={() => {
                      if (!paciente && onIdentificarClick) {
                        onIdentificarClick();
                      } else {
                        iniciarFluxoAgendamento();
                      }
                    }}
                  />

                  {/* Item 2: Acompanhamento & Evolução Visual */}
                  <CardMenu3D
                    icon={Camera}
                    badgeText={midias.length > 0 ? `${midias.length} fotos` : 'Acompanhamento'}
                    title="Acompanhamento & Meu Sorriso"
                    subtitle="Fotos comparativas e evolução clínica do tratamento"
                    iconBg="bg-[#FAF5F0]"
                    iconColor="text-[#5A3E2D]"
                    onClick={() => {
                      if (!paciente && onIdentificarClick) {
                        onIdentificarClick();
                      } else {
                        navegarParaAba('evolucao');
                      }
                    }}
                  />

                  {/* Item 2.5: Ficha de Anamnese */}
                  <CardMenu3D
                    icon={FileText}
                    badgeText={anamneseConcluida ? 'Preenchida' : 'Pendente'}
                    title="Minha Ficha de Anamnese"
                    subtitle={
                      anamneseConcluida
                        ? 'Histórico de saúde e dados médicos enviados (Clique para revisar)'
                        : 'Preencha suas informações de saúde para um atendimento seguro'
                    }
                    iconBg={anamneseConcluida ? 'bg-emerald-50' : 'bg-amber-50'}
                    iconColor={anamneseConcluida ? 'text-emerald-700' : 'text-amber-700'}
                    highlight={!anamneseConcluida && Boolean(paciente)}
                    onClick={() => {
                      if (!paciente && onIdentificarClick) {
                        onIdentificarClick();
                      } else {
                        navegarParaAba('anamnese');
                      }
                    }}
                  />

                  {/* Item 3: Orientações & Dicas */}
                  <CardMenu3D
                    icon={BookOpen}
                    badgeText="Saúde Bucal"
                    title="Orientações & Cuidados"
                    subtitle="Recomendações e orientações preventivas em casa"
                    iconBg="bg-[#FAF5F0]"
                    iconColor="text-[#5A3E2D]"
                    onClick={() => navegarParaAba('conteudos')}
                  />

                  {/* Item 4: Sobre a Dra. Lorena */}
                  <CardMenu3D
                    icon={Sparkles}
                    badgeText="CRO Ativo"
                    title="Sobre a Dra. Lorena Dourado"
                    subtitle="Currículo, certificações, especialidades e clínica"
                    iconBg="bg-[#FAF5F0]"
                    iconColor="text-[#5A3E2D]"
                    onClick={() => navegarParaAba('apresentacao')}
                  />

                  {/* Item 5: WhatsApp VIP */}
                  <CardMenu3D
                    icon={MessageCircle}
                    badgeText="Atendimento"
                    title="WhatsApp da Clínica"
                    subtitle="Fale diretamente com nossa recepção para dúvidas"
                    iconBg="bg-emerald-50"
                    iconColor="text-[#25D366]"
                    onClick={() => window.open(linkWhatsAppClinica(), '_blank')}
                  />

                  {/* Item 6: Identificação ou Status */}
                  {!paciente ? (
                    <CardMenu3D
                      icon={User}
                      badgeText="Acesso Pessoal"
                      title="Já é Paciente? Faça Login"
                      subtitle="Acesse com WhatsApp e código para ver seu prontuário"
                      iconBg="bg-stone-100"
                      iconColor="text-stone-700"
                      onClick={onIdentificarClick}
                    />
                  ) : (
                    <CardMenu3D
                      icon={CheckCircle2}
                      badgeText="Conectado"
                      title={`Meu Perfil: ${primeiroNome}`}
                      subtitle="Seu prontuário e consultas sincronizados em tempo real"
                      iconBg="bg-emerald-50"
                      iconColor="text-emerald-700"
                      onClick={() => navegarParaAba('consultas')}
                    />
                  )}
                </div>
              </div>
            )}

            {/* =========================================================================
                ABA 2: SOBRE A DRA. LORENA (APRESENTAÇÃO & QUALIFICAÇÕES)
               ========================================================================= */}
            {aba === 'apresentacao' && (
              <div className="space-y-4 animate-screen-enter">
                <button
                  onClick={voltarAoMenu}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-all shadow-xs mb-2"
                >
                  <ChevronLeft className="h-4 w-4 text-[#8C5C4A]" />
                  Voltar ao Menu Principal
                </button>
                <Suspense fallback={<div className="py-16 text-center text-xs font-semibold text-[#8C5C4A]">Carregando apresentação...</div>}>
                  <Apresentacao
                    onAgendarClick={() => {
                      iniciarFluxoAgendamento();
                    }}
                    whatsappClinica={whatsappClinica}
                    onAcessarPainelClinico={onAcessarPainelClinico}
                  />
                </Suspense>
              </div>
            )}

            {/* =========================================================================
                ABA 3: MINHAS CONSULTAS & SOLICITAÇÃO DE AGENDAMENTO
               ========================================================================= */}
            {aba === 'consultas' && (
              <div className="space-y-6 animate-screen-enter">
                <button
                  onClick={voltarAoMenu}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-all shadow-xs"
                >
                  <ChevronLeft className="h-4 w-4 text-[#8C5C4A]" />
                  Voltar ao Menu Principal
                </button>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-[#5A3E2D]">Minhas Consultas</h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Histórico e próximos horários na clínica da Dra. Lorena Dourado.
                    </p>
                  </div>

                  <button
                    onClick={() => {
                      iniciarFluxoAgendamento();
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#5A3E2D] hover:bg-[#473022] text-white text-xs font-bold rounded-xl transition-all shadow-sm cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Solicitar Horário
                  </button>
                </div>

                {!paciente && (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-between gap-3 text-xs text-amber-800">
                    <div>
                      <strong>Deseja visualizar seu histórico completo?</strong>
                      <p className="text-[11px] text-amber-700 mt-0.5">Identifique-se com seu código de 4 dígitos para carregar suas consultas.</p>
                    </div>
                    <button
                      onClick={onIdentificarClick}
                      className="px-3 py-1.5 bg-[#5A3E2D] text-white font-bold rounded-xl text-xs flex-shrink-0"
                    >
                      Identificar
                    </button>
                  </div>
                )}

                {consultas.length === 0 ? (
                  <div className="bg-white rounded-3xl p-8 text-center border border-[#EADBCE] shadow-xs">
                    <Calendar className="h-10 w-10 text-[#A38F7A] mx-auto mb-3 opacity-60" />
                    <h3 className="font-bold text-[#5A3E2D] text-sm">Nenhuma consulta registrada no momento</h3>
                    <p className="text-xs text-stone-500 mt-1 max-w-sm mx-auto">
                      Você pode solicitar um horário para avaliação ou profilaxia diretamente pelo botão acima.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {consultas.map((c) => {
                      const st = statusInfo[c.status] || { label: c.status, cls: 'bg-stone-100 text-stone-800 border-stone-200' };
                      return (
                        <div
                          key={c.id}
                          className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs hover:border-[#D8C4B2] transition-all space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="font-extrabold text-[#5A3E2D] text-sm">
                                {c.procedimento || 'Consulta Odontológica'}
                              </h4>
                              <p className="text-xs text-stone-500 mt-0.5 flex items-center gap-1.5">
                                <Clock className="h-3.5 w-3.5 text-[#A38F7A]" />
                                {new Date(c.data + 'T00:00:00').toLocaleDateString('pt-BR')} às {c.horario} ({c.duracao_minutos || 60} min)
                              </p>
                            </div>
                            <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${st.cls}`}>
                              {st.label}
                            </span>
                          </div>

                          {c.observacoes && (
                            <p className="text-xs text-stone-600 bg-[#FAF5F0] p-2.5 rounded-xl border border-[#EADBCE]/50">
                              {c.observacoes}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* =========================================================================
                ABA 4: MINHA EVOLUÇÃO VISUAL (PRONTUÁRIO COM ANTES / DEPOIS)
               ========================================================================= */}
            {aba === 'evolucao' && (
              <div className="space-y-6 animate-screen-enter">
                <button
                  onClick={voltarAoMenu}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-all shadow-xs"
                >
                  <ChevronLeft className="h-4 w-4 text-[#8C5C4A]" />
                  Voltar ao Menu Principal
                </button>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-[#5A3E2D]">Prontuário & Evolução Visual</h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Registro fotográfico e em vídeo da transformação do seu sorriso.
                    </p>
                  </div>

                  {listaAntes.length > 0 && listaDepois.length > 0 && (
                    <button
                      onClick={() => setModoComparador(!modoComparador)}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                        modoComparador
                          ? 'bg-[#5A3E2D] text-white shadow-xs'
                          : 'bg-[#FAF5F0] text-[#5A3E2D] border border-[#EADBCE]'
                      }`}
                    >
                      <Columns className="h-4 w-4" />
                      {modoComparador ? 'Ver Galeria Individual' : 'Comparar Antes & Depois'}
                    </button>
                  )}
                </div>

                {!paciente && (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-between gap-3 text-xs text-amber-800">
                    <div>
                      <strong>Seu prontuário visual é privado e protegido.</strong>
                      <p className="text-[11px] text-amber-700 mt-0.5">Identifique-se para carregar suas fotos clínicas de Antes e Depois.</p>
                    </div>
                    <button
                      onClick={onIdentificarClick}
                      className="px-3 py-1.5 bg-[#5A3E2D] text-white font-bold rounded-xl text-xs flex-shrink-0"
                    >
                      Identificar
                    </button>
                  </div>
                )}

                {/* MODO COMPARADOR ANTES / DEPOIS */}
                {modoComparador && fotoAntes && fotoDepois && (
                  <div className="bg-white p-5 rounded-3xl border border-[#EADBCE] shadow-sm space-y-4">
                    <h3 className="text-sm font-extrabold text-[#5A3E2D] flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-[#A38F7A]" />
                      Comparativo de Transformação
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Antes */}
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-md border border-amber-200 inline-block">
                          Antes do Tratamento
                        </span>
                        <div className="aspect-4/3 rounded-2xl overflow-hidden bg-stone-100 border border-stone-200">
                          <img src={fotoAntes.url} alt="Antes" className="w-full h-full object-cover" />
                        </div>
                        {(fotoAntes.observacao || fotoAntes.titulo || fotoAntes.descricao) && (
                          <p className="text-xs text-stone-500 italic">
                            {fotoAntes.observacao || fotoAntes.titulo || fotoAntes.descricao}
                          </p>
                        )}
                      </div>

                      {/* Depois */}
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200 inline-block">
                          Resultado / Depois
                        </span>
                        <div className="aspect-4/3 rounded-2xl overflow-hidden bg-stone-100 border border-stone-200">
                          <img src={fotoDepois.url} alt="Depois" className="w-full h-full object-cover" />
                        </div>
                        {(fotoDepois.observacao || fotoDepois.titulo || fotoDepois.descricao) && (
                          <p className="text-xs text-stone-500 italic">
                            {fotoDepois.observacao || fotoDepois.titulo || fotoDepois.descricao}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* GRADE GERAL DE FOTOS E VÍDEOS */}
                {midias.length === 0 ? (
                  <div className="bg-white rounded-3xl p-8 text-center border border-[#EADBCE] shadow-xs">
                    <Camera className="h-10 w-10 text-[#A38F7A] mx-auto mb-3 opacity-60" />
                    <h3 className="font-bold text-[#5A3E2D] text-sm">Nenhuma foto registrada ainda</h3>
                    <p className="text-xs text-stone-500 mt-1 max-w-sm mx-auto">
                      As fotos do seu tratamento registradas pela Dra. Lorena aparecerão automaticamente aqui.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
                    {midias.map((m) => (
                      <div
                        key={m.id}
                        onClick={() => abrirMidia(m)}
                        className="group relative aspect-square rounded-2xl overflow-hidden bg-stone-100 border border-[#EADBCE] shadow-xs cursor-pointer hover:shadow-md transition-all"
                      >
                        {m.tipo === 'video' ? (
                          <div className="w-full h-full flex items-center justify-center bg-stone-900 text-white">
                            <Play className="h-8 w-8 text-[#FAF5F0]" />
                          </div>
                        ) : (
                          <img src={m.url} alt={m.categoria} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                        )}
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-bold bg-black/60 text-white backdrop-blur-xs">
                          {m.categoria}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* =========================================================================
                ABA 5: ORIENTAÇÕES & DICAS DA DRA. LORENA (CONTEÚDOS)
               ========================================================================= */}
            {aba === 'conteudos' && (
              <div className="space-y-6 animate-screen-enter">
                <button
                  onClick={voltarAoMenu}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-all shadow-xs"
                >
                  <ChevronLeft className="h-4 w-4 text-[#8C5C4A]" />
                  Voltar ao Menu Principal
                </button>
                <div>
                  <h2 className="text-xl font-bold text-[#5A3E2D]">Orientações & Cuidados Preventivos</h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Informações exclusivas selecionadas pela Dra. Lorena para manter sua saúde bucal em dia.
                  </p>
                </div>

                {conteudos.length === 0 ? (
                  <div className="bg-white rounded-3xl p-8 text-center border border-[#EADBCE] shadow-xs">
                    <BookOpen className="h-10 w-10 text-[#A38F7A] mx-auto mb-3 opacity-60" />
                    <h3 className="font-bold text-[#5A3E2D] text-sm">Novas orientações serão publicadas em breve</h3>
                    <p className="text-xs text-stone-500 mt-1 max-w-sm mx-auto">
                      Dicas pós-operatórias, de clareamento e higiene bucal aparecerão aqui.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {conteudos.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => abrirConteudo(item)}
                        className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs hover:border-[#5A3E2D] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
                      >
                        <div className="space-y-2">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#FAF5F0] text-[#5A3E2D] border border-[#EADBCE] inline-block uppercase tracking-wider">
                            {item.categoria || 'Orientações'}
                          </span>
                          <h4 className="font-extrabold text-[#5A3E2D] text-sm leading-snug">
                            {item.titulo}
                          </h4>
                          <p className="text-xs text-stone-600 line-clamp-3 leading-relaxed">
                            {item.resumo || item.corpo || item.conteudo}
                          </p>
                        </div>

                        <div className="pt-4 flex items-center justify-between text-xs font-bold text-[#A38F7A]">
                          <span>Ler artigo completo</span>
                          <ChevronRight className="h-4 w-4" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* =========================================================================
                ABA 5: FORMULÁRIO DE ANAMNESE ODONTOLÓGICA
               ========================================================================= */}
            {aba === 'anamnese' && (
              <div className="space-y-4">
                <FormularioAnamnese
                  paciente={paciente}
                  onVoltar={voltarAoMenu}
                  onConcluido={async () => {
                    setAnamneseConcluida(true);
                    if (paciente?.id) {
                      const recarregada = await getAnamnesePaciente(paciente.id);
                      setAnamneseDados(recarregada);
                    }
                  }}
                  onAgendar={retornarParaAgendamentoAposAnamnese ? () => {
                    setRetornarParaAgendamentoAposAnamnese(false);
                    navegarParaAba('consultas');
                    abrirModalSolicitar();
                  } : null}
                />
              </div>
            )}
          </>
        )}
      </main>

      {/* MODAL DE SOLICITAÇÃO DE AGENDAMENTO */}
      {modalSolicitarAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-backdrop-smooth">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-[#EADBCE] overflow-hidden animate-modal-smooth">
            <div className="bg-[#5A3E2D] p-5 text-white flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-[#FAF5F0]">Solicitar Horário de Consulta</h3>
                <p className="text-[11px] text-[#D8C4B2]">Dra. Lorena confirmará sua solicitação</p>
              </div>
              <button onClick={fecharModalSolicitar} className="p-1 rounded-full text-[#D8C4B2] hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSolicitarAgendamento} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Motivo / Procedimento Desejado</label>
                <select
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-xl bg-stone-50 focus:ring-2 focus:ring-[#A38F7A]"
                >
                  <option value="Avaliação / Primeira Consulta">Avaliação Geral / Primeira Consulta</option>
                  <option value="Profilaxia e Limpeza">Profilaxia e Limpeza Periódica</option>
                  <option value="Clareamento Dental">Clareamento Dental</option>
                  <option value="Restauração Estética">Restauração Estética em Resina</option>
                  <option value="Revisão / Retorno">Revisão e Acompanhamento</option>
                  <option value="Outro Procedimento">Outro Procedimento</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Data Sugerida</label>
                  <input
                    type="date"
                    required
                    value={dataSugerida}
                    onChange={(e) => setDataSugerida(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-xl bg-stone-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Horário Preferido</label>
                  <input
                    type="time"
                    required
                    value={horarioSugerido}
                    onChange={(e) => setHorarioSugerido(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-xl bg-stone-50"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Observações (Opcional)</label>
                <textarea
                  rows={2}
                  placeholder="Alguma queixa específica, sensibilidade ou preferência..."
                  value={obsSolicitacao}
                  onChange={(e) => setObsSolicitacao(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-xl bg-stone-50"
                />
              </div>

              <button
                type="submit"
                disabled={enviandoSolicitacao}
                className="w-full py-3 bg-[#5A3E2D] hover:bg-[#473022] text-white text-xs font-extrabold rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
              >
                {enviandoSolicitacao ? 'Enviando...' : 'Enviar Solicitação'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL LEITURA DE CONTEÚDO */}
      {conteudoLendo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-backdrop-smooth">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[85vh] overflow-y-auto shadow-2xl border border-[#EADBCE] animate-modal-smooth">
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <span className="text-[10px] font-bold px-2.5 py-1 rounded-md bg-[#FAF5F0] text-[#5A3E2D] border border-[#EADBCE] uppercase tracking-wider">
                  {conteudoLendo.categoria}
                </span>
                <button onClick={fecharConteudo} className="p-1 rounded-full text-stone-400 hover:text-stone-700">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <h3 className="text-lg font-extrabold text-[#5A3E2D] leading-tight">
                {conteudoLendo.titulo}
              </h3>

              <div className="text-sm text-stone-700 leading-relaxed whitespace-pre-line border-t border-stone-100 pt-4">
                {conteudoLendo.corpo || conteudoLendo.resumo || conteudoLendo.conteudo}
              </div>

              <button
                onClick={fecharConteudo}
                className="w-full py-2.5 bg-[#FAF5F0] hover:bg-[#F3ECE2] text-[#5A3E2D] text-xs font-bold rounded-xl border border-[#EADBCE] transition-all"
              >
                Fechar Artigo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONVITE ANAMNESE (PRIMEIRO ACESSO OU PENDENTE) */}
      {modalConviteAnamnese && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-backdrop-smooth">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-[#EADBCE] overflow-hidden animate-modal-smooth">
            <div className="relative bg-gradient-to-br from-[#5A3E2D] to-[#8C5C4A] p-6 text-white text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-white/10 border border-[#E2C17C]/50 flex items-center justify-center text-[#E2C17C] mb-3 shadow-inner">
                <FileText className="w-8 h-8" />
              </div>
              <h3 className="font-serif font-bold text-lg sm:text-xl text-[#FAF5F0]">
                Bem-vindo(a) à nossa clínica!
              </h3>
              <p className="text-xs text-[#EADBCE] mt-1">
                Dra. Lorena Dourado • Cuidado Personalizado & Seguro
              </p>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed text-center">
                Olá, <strong className="text-[#5A3E2D]">{primeiroNome}</strong>! Para planejarmos o seu atendimento com máxima segurança, conforto e precisão clínica, gostaríamos de convidá-lo(a) a preencher sua <strong>Ficha de Anamnese</strong>.
              </p>

              <div className="p-3.5 bg-[#FAF8F5] rounded-2xl border border-[#EADBCE] text-xs text-stone-600 space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-[#8C5C4A]">
                  <Sparkles className="w-4 h-4 text-[#E2C17C]" />
                  Rápido e objetivo:
                </div>
                <p className="text-[11px] text-stone-500">
                  Perguntas de resposta objetiva (Sim / Não) com campo para observações. Leva menos de 2 minutos!
                </p>
              </div>

              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalConviteAnamnese(false);
                    navegarParaAba('anamnese');
                  }}
                  className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#5A3E2D] via-[#704838] to-[#8C5C4A] text-white font-bold text-xs sm:text-sm shadow-md hover:brightness-110 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-[#E2C17C]" />
                  Preencher Minha Anamnese Agora
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setModalConviteAnamnese(false);
                    if (paciente?.id) {
                      sessionStorage.setItem(`anamnese_convite_dispensado_${paciente.id}`, 'true');
                    }
                  }}
                  className="w-full py-2.5 px-4 rounded-xl text-stone-400 hover:text-stone-600 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Lembrar mais tarde
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE REVISÃO DE ANAMNESE OBRIGATÓRIA ANTES DE AGENDAR CONSULTA */}
      <ModalRevisaoAnamnese
        isOpen={modalRevisaoAnamneseAberto}
        onClose={fecharModalRevisaoAnamnese}
        paciente={paciente}
        anamnesePrevia={anamneseDados}
        onProsseguirSemAlteracao={handleProsseguirSemAlteracao}
        onRefazerOuAlterar={handleRefazerOuAlterar}
      />

      {/* LIGHTBOX DE FOTO / VÍDEO */}
      <MediaLightbox media={midiaSelecionada} onClose={fecharMidia} />
    </div>
  );
}
