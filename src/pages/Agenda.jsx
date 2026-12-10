import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  withExponentialBackoff,
  enqueuePendingMutation,
  enqueuePendingUpdate,
  enqueuePendingDelete,
  syncPendingQueue,
  getLocalCache,
} from '../lib/resilience';
import { registrarTransacaoComFallback } from '../lib/financeiroService';
import { getLocalDateISO, parseCurrencyInput, buildWhatsAppUrl } from '../lib/formatters';
import { secureStorage } from '../lib/secureStorage';
import { STORAGE_KEYS } from '../lib/constants';
import {
  obterSemanaDaData,
  formatarIntervaloSemana,
  detectarConflitoHorario,
  agruparConsultasPorDia,
} from '../lib/agendaUtils';
import {
  notifySuccess,
  notifyWarning,
  notifyInfo,
  notifyError,
  confirmAction,
} from '../lib/feedback';
import { 
  Calendar as CalendarIcon, 
  CalendarDays,
  List,
  Clock, 
  Plus, 
  CheckCircle2, 
  AlertCircle, 
  XCircle, 
  UserX, 
  MessageCircle, 
  DollarSign, 
  Trash2, 
  ChevronLeft, 
  ChevronRight, 
  X, 
  RefreshCw,
  User,
  Sparkles,
  AlertTriangle
} from 'lucide-react';

const AGENDA_CACHE_KEY = STORAGE_KEYS.AGENDA_CACHE;

export default function Agenda({ onNavigateToFinanceiro }) {
  const [dataSelecionada, setDataSelecionada] = useState(
    () => getLocalDateISO()
  );
  const [modoVisualizacao, setModoVisualizacao] = useState('dia');
  const [consultas, setConsultas] = useState([]);
  const [pacientes, setPacientes] = useState([]);
  const [loading, setLoading] = useState(true);

  // Modal Agendamento
  const [modalAberto, setModalAberto] = useState(false);
  const [dataModal, setDataModal] = useState(() => getLocalDateISO());
  const [salvando, setSalvando] = useState(false);
  const [pacienteId, setPacienteId] = useState('');
  const [nomeAvulso, setNomeAvulso] = useState('');
  const [horario, setHorario] = useState('09:00');
  const [duracao, setDuracao] = useState(60);
  const [procedimento, setProcedimento] = useState('Avaliação Odontológica');
  const [observacoes, setObservacoes] = useState('');

  // Modal Cobrança Rápida ao finalizar consulta
  const [modalCobrancaAberto, setModalCobrancaAberto] = useState(false);
  const [consultaParaCobrar, setConsultaParaCobrar] = useState(null);
  const [valorCobrado, setValorCobrado] = useState('');
  const [salvandoCobranca, setSalvandoCobranca] = useState(false);

  // Carrega pacientes cadastrados para o dropdown
  const carregarPacientes = useCallback(async () => {
    try {
      const dataPacientes = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE);
      if (dataPacientes && Array.isArray(dataPacientes)) setPacientes(dataPacientes);

      if (isSupabaseConfigured && navigator.onLine) {
        const { data } = await supabase.from('pacientes').select('id, nome, telefone').order('nome');
        if (data) setPacientes(data);
      }
    } catch (e) {
      console.warn('Erro ao carregar lista de pacientes na agenda:', e);
    }
  }, []);

  // Carrega consultas do Supabase
  const carregarConsultas = useCallback(async () => {
    setLoading(true);

    try {
      const dataAgenda = secureStorage.getItem(AGENDA_CACHE_KEY);
      if (dataAgenda && Array.isArray(dataAgenda)) setConsultas(dataAgenda);
    } catch (e) {
      console.warn('Erro ao ler cache da agenda:', e);
    }

    if (!isSupabaseConfigured || !navigator.onLine) {
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await withExponentialBackoff(async () => {
        return await supabase
          .from('consultas')
          .select('*, pacientes(nome, telefone, observacoes, anamnese)')
          .order('data', { ascending: true })
          .order('horario', { ascending: true });
      }, 2, 200);

      if (error) throw error;
      if (data) {
        setConsultas(data);
        secureStorage.setItem(AGENDA_CACHE_KEY, data);
      }
    } catch (err) {
      console.error('Erro ao carregar consultas do Supabase:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    carregarPacientes();
    carregarConsultas();

    const handleOnline = async () => {
      if (!isSupabaseConfigured || !navigator.onLine) return;
      try {
        const qtd = await syncPendingQueue(supabase);
        if (qtd > 0) {
          await carregarPacientes();
          await carregarConsultas();
        }
      } catch (e) {
        console.warn('Falha ao sincronizar fila pendente na Agenda:', e);
      }
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [carregarPacientes, carregarConsultas]);

  // Navegação de dias
  function mudarDia(offset) {
    const d = new Date(dataSelecionada + 'T12:00:00');
    d.setDate(d.getDate() + offset);
    setDataSelecionada(getLocalDateISO(d));
  }

  function irParaHoje() {
    setDataSelecionada(getLocalDateISO());
  }

  function abrirModalAgendamento(dataAlvo = dataSelecionada) {
    setDataModal(dataAlvo || getLocalDateISO());
    setModalAberto(true);
  }

  // Salvar novo agendamento
  async function handleSalvarConsulta(e) {
    e.preventDefault();

    let nomeFinal = '';
    let pId = null;

    if (pacienteId === 'avulso') {
      if (!nomeAvulso.trim()) {
        notifyWarning('Informe o nome do paciente.');
        return;
      }
      nomeFinal = nomeAvulso.trim();
    } else {
      const p = pacientes.find((item) => item.id === pacienteId);
      if (!p) {
        notifyWarning('Selecione um paciente.');
        return;
      }
      nomeFinal = p.nome;
      pId = p.id;
    }

    const dataFinal = dataModal || dataSelecionada;
    const duracaoNum = parseInt(duracao, 10) || 60;

    const conflito = detectarConflitoHorario(consultas, {
      data: dataFinal,
      horario,
      duracao_minutos: duracaoNum,
    });

    if (conflito) {
      const nomeConflito = conflito.pacientes?.nome || conflito.nome_paciente_avulso || 'Outro paciente';
      const horaConflito = String(conflito.horario || '').substring(0, 5);
      const confirmarEncaixe = await confirmAction({
        title: 'Conflito de horário detectado',
        message: `Já existe consulta de ${nomeConflito} às ${horaConflito} (${conflito.duracao_minutos || 60} min) em ${dataFinal.split('-').reverse().join('/')}. Deseja agendar mesmo assim (encaixe)?`,
        confirmLabel: 'Agendar Encaixe',
        cancelLabel: 'Ajustar Horário',
        variant: 'primary',
      });
      if (!confirmarEncaixe) return;
    }

    setSalvando(true);

    const novo = {
      paciente_id: pId,
      nome_paciente_avulso: pId ? null : nomeFinal,
      data: dataFinal,
      horario,
      duracao_minutos: duracaoNum,
      procedimento: procedimento.trim(),
      status: 'Agendado',
      observacoes: observacoes.trim(),
    };

    try {
      if (isSupabaseConfigured && navigator.onLine && (!pId || !String(pId).startsWith('offline-'))) {
        const { data, error } = await supabase
          .from('consultas')
          .insert([novo])
          .select('*, pacientes(nome, telefone, observacoes, anamnese)');

        if (error) throw error;
        if (data && data[0]) {
          const atualizadas = [...consultas, data[0]];
          setConsultas(atualizadas);
          secureStorage.setItem(AGENDA_CACHE_KEY, atualizadas);
          setDataSelecionada(dataFinal);
          fecharModal();
          notifySuccess('Consulta agendada com sucesso!');
          return;
        }
      }
    } catch (err) {
      console.warn('Falha online ao agendar, enfileirando para sincronização offline:', err);
    }

    try {
      const p = pacientes.find((item) => item.id === pacienteId);
      const local = {
        ...novo,
        id: `offline-${Date.now()}`,
        created_at: new Date().toISOString(),
        isOffline: true,
        pacientes: p ? { nome: p.nome, telefone: p.telefone } : null,
      };
      const atualizadas = [...consultas, local];
      setConsultas(atualizadas);
      secureStorage.setItem(AGENDA_CACHE_KEY, atualizadas);
      enqueuePendingMutation({
        tabela: 'consultas',
        operacao: 'insert',
        payload: novo,
        localId: local.id,
      });

      setDataSelecionada(dataFinal);
      fecharModal();
      notifyInfo('Sem conexão: consulta salva localmente e será sincronizada automaticamente.');
    } catch (err) {
      notifyError('Erro ao agendar consulta: ' + err.message);
    } finally {
      setSalvando(false);
    }
  }

  function fecharModal() {
    setModalAberto(false);
    setDataModal(dataSelecionada);
    setPacienteId(pacientes[0]?.id || 'avulso');
    setNomeAvulso('');
    setHorario('09:00');
    setDuracao(60);
    setProcedimento('Avaliação Odontológica');
    setObservacoes('');
  }

  // Atualizar status da consulta
  async function handleMudarStatus(id, novoStatus) {
    const atualizadas = consultas.map((c) =>
      c.id === id ? { ...c, status: novoStatus } : c
    );
    setConsultas(atualizadas);
    secureStorage.setItem(AGENDA_CACHE_KEY, atualizadas);

    if (!String(id).startsWith('offline-') && isSupabaseConfigured && navigator.onLine) {
      try {
        const { error } = await supabase.from('consultas').update({ status: novoStatus }).eq('id', id);
        if (error) throw error;
      } catch (err) {
        console.warn('Erro ao atualizar status da consulta, enfileirando offline:', err);
        enqueuePendingUpdate(id, { status: novoStatus }, 'consultas');
      }
    } else {
      enqueuePendingUpdate(id, { status: novoStatus }, 'consultas');
    }

    // Se marcar como "Atendido", sugere lançar no financeiro
    if (novoStatus === 'Atendido') {
      const consultaAlvo = consultas.find((c) => c.id === id);
      if (consultaAlvo) {
        setConsultaParaCobrar(consultaAlvo);
        setValorCobrado('');
        setModalCobrancaAberto(true);
      }
    }
  }

  // Excluir agendamento
  async function handleExcluirConsulta(id) {
    const confirmou = await confirmAction({
      title: 'Desmarcar consulta?',
      message: 'Deseja realmente desmarcar esta consulta?',
      confirmLabel: 'Desmarcar',
      variant: 'danger',
    });
    if (!confirmou) return;

    const atualizadas = consultas.filter((c) => c.id !== id);
    setConsultas(atualizadas);
    secureStorage.setItem(AGENDA_CACHE_KEY, atualizadas);

    if (!String(id).startsWith('offline-') && isSupabaseConfigured && navigator.onLine) {
      try {
        const { error } = await supabase.from('consultas').delete().eq('id', id);
        if (error) throw error;
      } catch (err) {
        console.warn('Erro ao excluir consulta, enfileirando offline:', err);
        enqueuePendingDelete(id, 'consultas');
      }
    } else {
      enqueuePendingDelete(id, 'consultas');
    }
  }

  // Confirmar e lançar cobrança no módulo Financeiro (via fila offline unificada)
  async function handleConfirmarCobranca(e) {
    e.preventDefault();
    if (!valorCobrado || !consultaParaCobrar) return;

    const valorNum = parseCurrencyInput(valorCobrado);
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      notifyWarning('Informe um valor válido.');
      return;
    }

    const nomePac = consultaParaCobrar.pacientes?.nome || consultaParaCobrar.nome_paciente_avulso || 'Paciente';

    const payload = {
      descricao: `${consultaParaCobrar.procedimento} - ${nomePac}`,
      valor: valorNum,
      tipo: 'entrada',
      categoria: 'Procedimento',
      data: consultaParaCobrar.data || getLocalDateISO(),
      paciente_id: consultaParaCobrar.paciente_id || null,
    };

    setSalvandoCobranca(true);
    try {
      const res = await registrarTransacaoComFallback({
        payload,
        currentList: getLocalCache(),
        supabaseClient: supabase,
        pacienteNome: nomePac,
      });

      if (!res.ok) {
        throw new Error(res.erro || 'Não foi possível registrar o lançamento.');
      }

      if (res.offline) {
        notifyInfo('Sem conexão no momento: lançamento salvo localmente e será sincronizado automaticamente!');
      } else {
        notifySuccess('Lançamento financeiro registrado com sucesso!');
      }
      setModalCobrancaAberto(false);
      setConsultaParaCobrar(null);
    } catch (err) {
      notifyError('Erro ao registrar no financeiro: ' + err.message);
    } finally {
      setSalvandoCobranca(false);
    }
  }

  // Gera link para lembrete no WhatsApp com mensagem personalizada
  function linkLembreteWhatsApp(consulta) {
    const tel = consulta.pacientes?.telefone;
    if (!tel) return null;

    const nomePac = consulta.pacientes?.nome?.split(' ')[0] || 'Paciente';
    const [ano, mes, dia] = consulta.data.split('-');
    const dataFormatada = `${dia}/${mes}`;
    const hora = consulta.horario.substring(0, 5);

    const texto = `Olá, ${nomePac}! Tudo bem? 😊\n\nPassando para confirmar sua consulta odontológica com a *Dra. Lorena*:\n📅 Data: *${dataFormatada}*\n⏰ Horário: *${hora}*\n🦷 Procedimento: *${consulta.procedimento}*\n\nPor favor, responda com *SIM* para confirmar sua presença. Obrigado!`;

    return buildWhatsAppUrl(tel, texto) || null;
  }

  // Consultas do dia selecionado, semana atual e solicitações pendentes
  const consultasDoDia = consultas.filter((c) => c.data === dataSelecionada);
  const solicitacoesPendentes = consultas.filter((c) => c.status === 'Solicitado');
  const diasSemana = useMemo(() => obterSemanaDaData(dataSelecionada), [dataSelecionada]);
  const consultasPorDia = useMemo(
    () => agruparConsultasPorDia(consultas, diasSemana.map((d) => d.iso)),
    [consultas, diasSemana]
  );

  function formatarDataCabecalho(dataStr) {
    if (!dataStr) return '';
    const [ano, mes, dia] = dataStr.split('-');
    const d = new Date(ano, mes - 1, dia);
    const diasSemanaNomes = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    const meses = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    return `${diasSemanaNomes[d.getDay()]}, ${dia} de ${meses[d.getMonth()]}`;
  }

  const badgeStatus = {
    Solicitado: 'bg-purple-100 text-purple-800 border-purple-300',
    Agendado: 'bg-amber-50 text-amber-800 border-amber-200',
    Confirmado: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    Atendido: 'bg-blue-50 text-blue-800 border-blue-200',
    Cancelado: 'bg-rose-50 text-rose-800 border-rose-200',
    Faltou: 'bg-slate-100 text-slate-700 border-slate-300',
  };

  return (
    <div className="space-y-6">
      {/* Alerta de Solicitações vindas do Portal do Paciente */}
      {solicitacoesPendentes.length > 0 && (
        <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4 shadow-xs space-y-2">
          <div className="flex items-center gap-2 text-purple-900 font-bold text-xs">
            <AlertCircle className="h-4 w-4 text-purple-600" />
            Você tem {solicitacoesPendentes.length} solicitação(ões) de horário pelo Portal do Paciente:
          </div>
          <div className="flex flex-wrap gap-2">
            {solicitacoesPendentes.map((sol) => (
              <button
                key={sol.id}
                onClick={() => {
                  setDataSelecionada(sol.data);
                  setModoVisualizacao('dia');
                }}
                className="text-xs bg-white hover:bg-purple-100 text-purple-900 border border-purple-200 px-3 py-1.5 rounded-xl font-medium transition-colors shadow-2xs"
              >
                <strong>{sol.pacientes?.nome || 'Paciente'}</strong> • {sol.data.split('-').reverse().join('/')} às {sol.horario.substring(0, 5)} (Ver dia)
              </button>
            ))}
          </div>
        </div>
      )}
      {/* Barra de Navegação de Datas e Modo Dia/Semana */}
      <div className="bg-white rounded-2xl border border-[#EADBCE] p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => mudarDia(modoVisualizacao === 'semana' ? -7 : -1)}
            className="p-2 hover:bg-[#F3E8DE] text-[#5A3E2D] rounded-lg transition-colors"
            title={modoVisualizacao === 'semana' ? 'Semana anterior' : 'Dia anterior'}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={irParaHoje}
            className="px-3 py-1.5 text-xs font-semibold bg-[#FAF5F0] hover:bg-[#F3E8DE] text-[#5A3E2D] border border-[#EADBCE] rounded-lg transition-colors"
          >
            Hoje
          </button>

          <button
            type="button"
            onClick={() => mudarDia(modoVisualizacao === 'semana' ? 7 : 1)}
            className="p-2 hover:bg-[#F3E8DE] text-[#5A3E2D] rounded-lg transition-colors"
            title={modoVisualizacao === 'semana' ? 'Próxima semana' : 'Próximo dia'}
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          <div className="ml-1 sm:ml-2">
            <h2 className="text-base font-bold text-[#3D281C]">
              {modoVisualizacao === 'semana'
                ? `Semana de ${formatarIntervaloSemana(diasSemana)}`
                : formatarDataCabecalho(dataSelecionada)}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full lg:w-auto justify-between sm:justify-end flex-wrap">
          {/* Alternador Dia / Semana */}
          <div className="inline-flex items-center p-1 rounded-xl bg-[#FAF5F0] border border-[#EADBCE]">
            <button
              type="button"
              onClick={() => setModoVisualizacao('dia')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                modoVisualizacao === 'dia'
                  ? 'bg-[#5A3E2D] text-white shadow-2xs'
                  : 'text-[#5A3E2D] hover:bg-[#F3E8DE]'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Dia
            </button>
            <button
              type="button"
              onClick={() => setModoVisualizacao('semana')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                modoVisualizacao === 'semana'
                  ? 'bg-[#5A3E2D] text-white shadow-2xs'
                  : 'text-[#5A3E2D] hover:bg-[#F3E8DE]'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Semana
            </button>
          </div>

          <input
            type="date"
            value={dataSelecionada}
            onChange={(e) => setDataSelecionada(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
          />

          <button
            type="button"
            onClick={() => abrirModalAgendamento(dataSelecionada)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#5A3E2D] hover:bg-[#473022] text-white text-xs font-semibold rounded-xl transition-colors shadow-sm whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Agendar Consulta
          </button>
        </div>
      </div>

      {/* Grade de Consultas (Dia ou Semana) */}
      {loading ? (
        <div className="p-12 text-center text-sm text-slate-500">
          <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-[#5A3E2D]" />
          Carregando agenda...
        </div>
      ) : modoVisualizacao === 'semana' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
          {diasSemana.map((dia) => {
            const consultasDia = consultasPorDia[dia.iso] || [];
            return (
              <div
                key={dia.iso}
                className={`rounded-2xl border p-3 flex flex-col gap-2 min-h-[220px] transition-all ${
                  dia.isHoje
                    ? 'border-[#C99C48] bg-[#FAF5F0]/70 shadow-xs'
                    : dia.isSelecionada
                      ? 'border-[#5A3E2D] bg-white shadow-xs'
                      : 'border-slate-200 bg-white'
                }`}
              >
                {/* Cabeçalho do Dia na Semana */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setDataSelecionada(dia.iso);
                    setModoVisualizacao('dia');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDataSelecionada(dia.iso);
                      setModoVisualizacao('dia');
                    }
                  }}
                  className="flex items-center justify-between pb-2 border-b border-[#EADBCE]/80 cursor-pointer group"
                >
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#8C5C4A] block">
                      {dia.diaSemanaCurto}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-lg font-extrabold text-[#3D281C] group-hover:text-[#5A3E2D]">
                        {dia.diaNumero}
                      </span>
                      {dia.isHoje && (
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[#C99C48]/20 text-[#5A3E2D]">
                          Hoje
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    {consultasDia.length > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#FAF5F0] border border-[#D8C4B2] text-[#5A3E2D]">
                        {consultasDia.length}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        abrirModalAgendamento(dia.iso);
                      }}
                      className="p-1 rounded-lg text-[#5A3E2D] hover:bg-[#F3E8DE] transition-colors"
                      title={`Agendar em ${dia.iso.split('-').reverse().join('/')}`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Lista compacta de atendimentos do dia */}
                {consultasDia.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-[11px] text-stone-400 italic py-6">
                    Livre
                  </div>
                ) : (
                  <div className="space-y-1.5 flex-1">
                    {consultasDia.map((item) => {
                      const nomePac = item.pacientes?.nome || item.nome_paciente_avulso || 'Paciente';
                      const horaInicio = String(item.horario || '').substring(0, 5);
                      const temAlerta = Boolean(
                        item.pacientes?.anamnese?.alertaClinico ||
                          (item.pacientes?.observacoes && item.pacientes.observacoes.includes('ALERTA'))
                      );

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setDataSelecionada(dia.iso);
                            setModoVisualizacao('dia');
                          }}
                          className="w-full text-left p-2 rounded-xl border border-[#EADBCE] bg-[#FAF8F5] hover:border-[#C99C48] hover:bg-[#FAF5F0] transition-colors space-y-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-[#3D281C]">{horaInicio}</span>
                            <div className="flex items-center gap-1">
                              {temAlerta && (
                                <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" aria-label="Alerta clínico" />
                              )}
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${badgeStatus[item.status] || 'bg-slate-100 text-slate-700 border-slate-200'}`}
                              >
                                {item.status}
                              </span>
                            </div>
                          </div>
                          <p className="text-xs font-bold text-stone-800 truncate">{nomePac}</p>
                          <p className="text-[11px] text-[#5A3E2D] truncate">{item.procedimento}</p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : consultasDoDia.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs">
          <CalendarIcon className="h-12 w-12 mx-auto text-slate-300 mb-3" />
          <h3 className="font-bold text-slate-700 text-base">Nenhum atendimento agendado para este dia</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            Sua agenda está livre nesta data. Clique em "Agendar Consulta" acima para marcar um paciente.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {consultasDoDia.map((item) => {
            const nomePaciente = item.pacientes?.nome || item.nome_paciente_avulso || 'Paciente';
            const linkWa = linkLembreteWhatsApp(item);
            const horaInicio = item.horario.substring(0, 5);

            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs hover:border-[#C99C48] transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                {/* Horário e Identificação */}
                <div className="flex items-start gap-4">
                  <div className="w-20 text-center py-2 px-1 bg-[#FAF5F0] border border-[#EADBCE] rounded-xl flex-shrink-0">
                    <span className="text-base font-bold text-[#3D281C] block">{horaInicio}</span>
                    <span className="text-[10px] text-[#5A3E2D] font-medium">{item.duracao_minutos} min</span>
                  </div>

                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-bold text-slate-900 text-base">{nomePaciente}</h4>
                      <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${badgeStatus[item.status]}`}>
                        {item.status}
                      </span>
                    </div>

                    <p className="text-xs font-semibold text-[#5A3E2D] mt-1 flex items-center gap-1.5">
                      <Sparkles className="h-3 w-3" />
                      {item.procedimento}
                    </p>

                    {item.observacoes && (
                      <p className="text-xs text-slate-500 mt-1 italic">
                        "{item.observacoes}"
                      </p>
                    )}

                    {(item.pacientes?.anamnese?.alertaClinico || (item.pacientes?.observacoes && item.pacientes.observacoes.includes('ALERTA'))) && (
                      <div className="inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-900 border border-amber-300 text-[11px] font-bold">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>{item.pacientes?.anamnese?.alertaClinico || item.pacientes.observacoes}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Ações: Status, WhatsApp e Cobrança */}
                <div className="flex items-center gap-2 flex-wrap justify-end pt-3 md:pt-0 border-t md:border-t-0 border-slate-100">
                  {/* Botão Lembrete WhatsApp */}
                  {linkWa && (
                    <a
                      href={linkWa}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold rounded-lg border border-emerald-200 transition-colors"
                      title="Enviar confirmação automática no WhatsApp"
                    >
                      <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                      Confirmar no WhatsApp
                    </a>
                  )}

                  {/* Seletor rápido de Status */}
                  <select
                    value={item.status}
                    onChange={(e) => handleMudarStatus(item.id, e.target.value)}
                    className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  >
                    <option value="Solicitado">🟣 Solicitado</option>
                    <option value="Agendado">🟡 Agendado</option>
                    <option value="Confirmado">🟢 Confirmado</option>
                    <option value="Atendido">🔵 Atendido</option>
                    <option value="Faltou">⚪ Faltou</option>
                    <option value="Cancelado">🔴 Cancelado</option>
                  </select>

                  {/* Botão Cobrar no Financeiro (quando atendido) */}
                  {item.status === 'Atendido' && (
                    <button
                      onClick={() => {
                        setConsultaParaCobrar(item);
                        setValorCobrado('');
                        setModalCobrancaAberto(true);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors shadow-xs"
                      title="Lançar recebimento no financeiro"
                    >
                      <DollarSign className="h-3.5 w-3.5" />
                      Lançar Pagamento
                    </button>
                  )}

                  {/* Excluir consulta */}
                  <button
                    onClick={() => handleExcluirConsulta(item.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md transition-colors"
                    title="Desmarcar consulta"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL: Novo Agendamento */}
      {modalAberto && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <CalendarIcon className="h-4 w-4 text-[#5A3E2D]" />
                Agendar Atendimento
              </h3>
              <button onClick={fecharModal} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarConsulta} className="space-y-3">
              {/* Paciente */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Paciente *</label>
                <select
                  value={pacienteId}
                  onChange={(e) => setPacienteId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                >
                  <option value="">Selecione um paciente cadastrado...</option>
                  {pacientes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome} {p.telefone ? `(${p.telefone})` : ''}
                    </option>
                  ))}
                  <option value="avulso">➕ Paciente Avulso / Encaixe</option>
                </select>
              </div>

              {/* Nome Avulso se selecionado */}
              {pacienteId === 'avulso' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nome do Paciente Avulso</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: João da Silva (Encaixe)"
                    value={nomeAvulso}
                    onChange={(e) => setNomeAvulso(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  />
                </div>
              )}

              {/* Data, Horário e Duração */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Data da Consulta *</label>
                <input
                  type="date"
                  required
                  value={dataModal}
                  onChange={(e) => setDataModal(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Horário</label>
                  <input
                    type="time"
                    required
                    value={horario}
                    onChange={(e) => setHorario(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Duração</label>
                  <select
                    value={duracao}
                    onChange={(e) => setDuracao(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  >
                    <option value={30}>30 minutos</option>
                    <option value={45}>45 minutos</option>
                    <option value={60}>1 hora</option>
                    <option value={90}>1 hora e 30 min</option>
                    <option value={120}>2 horas</option>
                  </select>
                </div>
              </div>

              {/* Procedimento */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Procedimento Previsto</label>
                <input
                  type="text"
                  list="procedimentos-lista"
                  value={procedimento}
                  onChange={(e) => setProcedimento(e.target.value)}
                  required
                  placeholder="Ex: Clareamento, Limpeza, Canal..."
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
                <datalist id="procedimentos-lista">
                  <option value="Avaliação Odontológica" />
                  <option value="Limpeza / Profilaxia" />
                  <option value="Restauração em Resina" />
                  <option value="Clareamento Dental" />
                  <option value="Tratamento de Canal (Endodontia)" />
                  <option value="Manutenção Ortodôntica" />
                  <option value="Extração / Cirurgia" />
                  <option value="Prótese / Faceta" />
                </datalist>
              </div>

              {/* Observações */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observações da Consulta</label>
                <textarea
                  rows="2"
                  placeholder="Ex: Primeira consulta, queixa de dor no molar..."
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={fecharModal}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvando}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#5A3E2D] hover:bg-[#473022] rounded-lg transition-colors shadow-xs disabled:opacity-50"
                >
                  {salvando ? 'Salvando...' : 'Confirmar Agendamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Lançar Cobrança Direta no Financeiro */}
      {modalCobrancaAberto && consultaParaCobrar && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-3">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                <DollarSign className="h-4 w-4 text-emerald-600" />
                Lançar Pagamento no Financeiro
              </h3>
              <button onClick={() => setModalCobrancaAberto(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 mb-3">
              A consulta de <strong className="text-slate-900">{consultaParaCobrar.pacientes?.nome || consultaParaCobrar.nome_paciente_avulso}</strong> foi marcada como realizada. Deseja registrar o valor recebido no financeiro?
            </p>

            <form onSubmit={handleConfirmarCobranca} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Valor Cobrado (R$)</label>
                <input
                  type="text"
                  placeholder="0,00"
                  value={valorCobrado}
                  onChange={(e) => setValorCobrado(e.target.value)}
                  autoFocus
                  required
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-emerald-700"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalCobrancaAberto(false)}
                  className="px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100 rounded-lg"
                >
                  Agora não
                </button>
                <button
                  type="submit"
                  disabled={salvandoCobranca}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors shadow-xs disabled:opacity-50"
                >
                  {salvandoCobranca ? 'Gravando...' : 'Lançar Recebimento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
