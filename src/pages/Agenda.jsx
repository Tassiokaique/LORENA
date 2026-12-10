import React, { useState, useEffect, useCallback } from 'react';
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
import { getLocalDateISO, parseCurrencyInput } from '../lib/formatters';
import { secureStorage } from '../lib/secureStorage';
import { 
  Calendar as CalendarIcon, 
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

const AGENDA_CACHE_KEY = 'odontomanager_agenda_cache_v1';

export default function Agenda({ onNavigateToFinanceiro }) {
  const [dataSelecionada, setDataSelecionada] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [consultas, setConsultas] = useState([]);
  const [pacientes, setPacientes] = useState([]);
  const [loading, setLoading] = useState(true);

  // Modal Agendamento
  const [modalAberto, setModalAberto] = useState(false);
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
      const dataPacientes = secureStorage.getItem('odontomanager_pacientes_cache_v1');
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
    setDataSelecionada(d.toISOString().split('T')[0]);
  }

  function irParaHoje() {
    setDataSelecionada(new Date().toISOString().split('T')[0]);
  }

  // Salvar novo agendamento
  async function handleSalvarConsulta(e) {
    e.preventDefault();

    let nomeFinal = '';
    let pId = null;

    if (pacienteId === 'avulso') {
      if (!nomeAvulso.trim()) {
        alert('Informe o nome do paciente.');
        return;
      }
      nomeFinal = nomeAvulso.trim();
    } else {
      const p = pacientes.find((item) => item.id === pacienteId);
      if (!p) {
        alert('Selecione um paciente.');
        return;
      }
      nomeFinal = p.nome;
      pId = p.id;
    }

    setSalvando(true);

    const novo = {
      paciente_id: pId,
      nome_paciente_avulso: pId ? null : nomeFinal,
      data: dataSelecionada,
      horario,
      duracao_minutos: parseInt(duracao),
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
          fecharModal();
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

      fecharModal();
    } catch (err) {
      alert('Erro ao agendar consulta: ' + err.message);
    } finally {
      setSalvando(false);
    }
  }

  function fecharModal() {
    setModalAberto(false);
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
    if (!confirm('Deseja realmente desmarcar esta consulta?')) return;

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
      alert('Informe um valor válido.');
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

      alert(
        res.offline
          ? 'Sem conexão no momento: lançamento salvo localmente e será sincronizado automaticamente!'
          : 'Lançamento financeiro registrado com sucesso!'
      );
      setModalCobrancaAberto(false);
      setConsultaParaCobrar(null);
    } catch (err) {
      alert('Erro ao registrar no financeiro: ' + err.message);
    } finally {
      setSalvandoCobranca(false);
    }
  }

  // Gera link para lembrete no WhatsApp com mensagem personalizada
  function linkLembreteWhatsApp(consulta) {
    const tel = consulta.pacientes?.telefone;
    if (!tel) return null;

    const limpo = tel.replace(/\D/g, '');
    const num = limpo.length <= 11 ? `55${limpo}` : limpo;

    const nomePac = consulta.pacientes?.nome?.split(' ')[0] || 'Paciente';
    const [ano, mes, dia] = consulta.data.split('-');
    const dataFormatada = `${dia}/${mes}`;
    const hora = consulta.horario.substring(0, 5);

    const texto = encodeURIComponent(
      `Olá, ${nomePac}! Tudo bem? 😊\n\nPassando para confirmar sua consulta odontológica com a *Dra. Lorena*:\n📅 Data: *${dataFormatada}*\n⏰ Horário: *${hora}*\n🦷 Procedimento: *${consulta.procedimento}*\n\nPor favor, responda com *SIM* para confirmar sua presença. Obrigado!`
    );

    return `https://wa.me/${num}?text=${texto}`;
  }

  // Consultas do dia selecionado e solicitações pendentes
  const consultasDoDia = consultas.filter((c) => c.data === dataSelecionada);
  const solicitacoesPendentes = consultas.filter((c) => c.status === 'Solicitado');

  function formatarDataCabecalho(dataStr) {
    if (!dataStr) return '';
    const [ano, mes, dia] = dataStr.split('-');
    const d = new Date(ano, mes - 1, dia);
    const diasSemana = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    const meses = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    return `${diasSemana[d.getDay()]}, ${dia} de ${meses[d.getMonth()]}`;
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
                onClick={() => setDataSelecionada(sol.data)}
                className="text-xs bg-white hover:bg-purple-100 text-purple-900 border border-purple-200 px-3 py-1.5 rounded-xl font-medium transition-colors shadow-2xs"
              >
                <strong>{sol.pacientes?.nome || 'Paciente'}</strong> • {sol.data.split('-').reverse().join('/')} às {sol.horario.substring(0, 5)} (Ver dia)
              </button>
            ))}
          </div>
        </div>
      )}
      {/* Barra de Navegação de Datas */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => mudarDia(-1)}
            className="p-2 hover:bg-slate-100 text-slate-600 rounded-lg transition-colors"
            title="Dia anterior"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <button
            onClick={irParaHoje}
            className="px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors"
          >
            Hoje
          </button>

          <button
            onClick={() => mudarDia(1)}
            className="p-2 hover:bg-slate-100 text-slate-600 rounded-lg transition-colors"
            title="Próximo dia"
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          <div className="ml-2">
            <h2 className="text-base font-bold text-slate-800">
              {formatarDataCabecalho(dataSelecionada)}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <input
            type="date"
            value={dataSelecionada}
            onChange={(e) => setDataSelecionada(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <button
            onClick={() => setModalAberto(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Agendar Consulta
          </button>
        </div>
      </div>

      {/* Grade de Consultas do Dia */}
      {loading ? (
        <div className="p-12 text-center text-sm text-slate-500">
          <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-indigo-600" />
          Carregando agenda...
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
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs hover:border-indigo-300 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                {/* Horário e Identificação */}
                <div className="flex items-start gap-4">
                  <div className="w-20 text-center py-2 px-1 bg-indigo-50 border border-indigo-100 rounded-xl flex-shrink-0">
                    <span className="text-base font-bold text-indigo-900 block">{horaInicio}</span>
                    <span className="text-[10px] text-indigo-600 font-medium">{item.duracao_minutos} min</span>
                  </div>

                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-bold text-slate-900 text-base">{nomePaciente}</h4>
                      <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${badgeStatus[item.status]}`}>
                        {item.status}
                      </span>
                    </div>

                    <p className="text-xs font-semibold text-indigo-700 mt-1 flex items-center gap-1.5">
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
                    className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                <CalendarIcon className="h-4 w-4 text-indigo-600" />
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
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              )}

              {/* Data e Horário */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Horário</label>
                  <input
                    type="time"
                    required
                    value={horario}
                    onChange={(e) => setHorario(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Duração</label>
                  <select
                    value={duracao}
                    onChange={(e) => setDuracao(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors shadow-xs disabled:opacity-50"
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
