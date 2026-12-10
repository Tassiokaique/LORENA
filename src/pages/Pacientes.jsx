import React, { useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  withExponentialBackoff,
  enqueuePendingMutation,
  enqueuePendingDelete,
  syncPendingQueue,
  getLocalCache,
} from '../lib/resilience';
import { registrarTransacaoComFallback } from '../lib/financeiroService';
import {
  parseCurrencyInput,
  getLocalDateISO,
  calcularIdadeLocal,
  formatCurrencyBRL,
  buildWhatsAppUrl,
} from '../lib/formatters';
import { secureStorage } from '../lib/secureStorage';
import { STORAGE_KEYS } from '../lib/constants';
import { buildLinkAcessoPortalWhatsApp } from '../lib/pacientesService';
import {
  notifySuccess,
  notifyWarning,
  notifyError,
  confirmAction,
} from '../lib/feedback';
import ProntuarioVisual from '../components/ProntuarioVisual';
import FormularioAnamnese from '../components/FormularioAnamnese';
import { 
  Users, 
  UserPlus, 
  Search, 
  Phone, 
  Calendar, 
  FileText, 
  Trash2, 
  ExternalLink,
  Plus,
  X,
  RefreshCw,
  CreditCard,
  Camera,
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  HeartPulse,
  Clock,
  Edit2,
  Printer,
  Copy
} from 'lucide-react';
import { getAnamnesePaciente, getPerguntasAnamnese } from '../lib/anamneseService';

const PACIENTES_CACHE_KEY = STORAGE_KEYS.PACIENTES_CACHE;

export default function Pacientes({ onNavigateToFinanceiro }) {
  const [pacientes, setPacientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  
  // Modal de cadastro
  const [modalAberto, setModalAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [cpf, setCpf] = useState('');
  const [dataNascimento, setDataNascimento] = useState('');
  const [observacoes, setObservacoes] = useState('');

  // Ficha / Modal do Paciente Selecionado
  const [pacienteSelecionado, setPacienteSelecionado] = useState(null);
  const [abaFicha, setAbaFicha] = useState('prontuario'); // 'prontuario', 'anamnese' ou 'financeiro'
  const [historicoFinanceiro, setHistoricoFinanceiro] = useState([]);
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);

  // Anamnese do paciente selecionado
  const [anamnesePaciente, setAnamnesePaciente] = useState(null);
  const [perguntasAnamnese, setPerguntasAnamnese] = useState([]);
  const [carregandoAnamnese, setCarregandoAnamnese] = useState(false);
  const [modoPreencherAnamnese, setModoPreencherAnamnese] = useState(false);

  // Novo pagamento dentro da ficha
  const [modalPagamentoAberto, setModalPagamentoAberto] = useState(false);
  const [descPagamento, setDescPagamento] = useState('');
  const [valorPagamento, setValorPagamento] = useState('');
  const [categoriaPagamento, setCategoriaPagamento] = useState('Procedimento');

  const carregarPacientes = useCallback(async () => {
    setLoading(true);
    
    try {
      const dataLocal = secureStorage.getItem(PACIENTES_CACHE_KEY);
      if (dataLocal && Array.isArray(dataLocal)) setPacientes(dataLocal);
    } catch (e) {
      console.warn('Erro ao ler cache seguro de pacientes:', e);
    }

    if (!isSupabaseConfigured || !navigator.onLine) {
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await withExponentialBackoff(async () => {
        return await supabase
          .from('pacientes')
          .select('*')
          .order('nome', { ascending: true });
      }, 2, 250);

      if (error) throw error;
      if (data) {
        setPacientes(data);
        secureStorage.setItem(PACIENTES_CACHE_KEY, data);
      }
    } catch (err) {
      console.error('Erro ao carregar pacientes do Supabase:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    carregarPacientes();

    const handleOnline = async () => {
      if (!isSupabaseConfigured || !navigator.onLine) return;
      try {
        const qtd = await syncPendingQueue(supabase);
        if (qtd > 0) {
          await carregarPacientes();
        }
      } catch (e) {
        console.warn('Falha ao sincronizar fila pendente em Pacientes:', e);
      }
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [carregarPacientes]);

  async function handleSalvarPaciente(e) {
    e.preventDefault();
    if (!nome.trim()) return;

    setSalvando(true);
    // Gera PIN de 6 dígitos (1.000.000 de combinações contra ataques de força bruta)
    const codigoGerado = String(Math.floor(100000 + Math.random() * 900000));
    const novo = {
      nome: nome.trim(),
      telefone: telefone.trim(),
      cpf: cpf.trim(),
      data_nascimento: dataNascimento || null,
      observacoes: observacoes.trim(),
      codigo_acesso: codigoGerado,
    };

    try {
      if (isSupabaseConfigured && navigator.onLine) {
        try {
          const { data, error } = await supabase.from('pacientes').insert([novo]).select();
          if (error) throw error;
          if (data && data[0]) {
            const atualizados = [...pacientes, data[0]].sort((a, b) => a.nome.localeCompare(b.nome));
            setPacientes(atualizados);
            secureStorage.setItem(PACIENTES_CACHE_KEY, atualizados);
            fecharModalCadastro();
            return;
          }
        } catch (remoteErr) {
          console.warn('Falha online ao cadastrar paciente, salvando na fila offline:', remoteErr);
        }
      }

      const local = {
        ...novo,
        id: `offline-${Date.now()}`,
        created_at: new Date().toISOString(),
        isOffline: true,
      };
      const atualizados = [...pacientes, local].sort((a, b) => a.nome.localeCompare(b.nome));
      setPacientes(atualizados);
      secureStorage.setItem(PACIENTES_CACHE_KEY, atualizados);
      enqueuePendingMutation({
        tabela: 'pacientes',
        operacao: 'insert',
        payload: novo,
        localId: local.id,
      });

      fecharModalCadastro();
    } catch (err) {
      notifyError('Erro ao salvar paciente: ' + err.message);
    } finally {
      setSalvando(false);
    }
  }

  function fecharModalCadastro() {
    setModalAberto(false);
    setNome('');
    setTelefone('');
    setCpf('');
    setDataNascimento('');
    setObservacoes('');
  }

  async function handleExcluirPaciente(id) {
    const confirmou = await confirmAction({
      title: 'Excluir paciente?',
      message: 'Deseja realmente excluir este paciente? Todas as mídias e lançamentos dele serão desvinculados.',
      confirmLabel: 'Excluir',
      variant: 'danger',
    });
    if (!confirmou) return;

    const atualizados = pacientes.filter(p => p.id !== id);
    setPacientes(atualizados);
    secureStorage.setItem(PACIENTES_CACHE_KEY, atualizados);

    if (pacienteSelecionado?.id === id) {
      setPacienteSelecionado(null);
    }

    if (!String(id).startsWith('offline-') && isSupabaseConfigured && navigator.onLine) {
      try {
        const { error } = await supabase.from('pacientes').delete().eq('id', id);
        if (error) throw error;
      } catch (err) {
        console.error('Erro ao excluir no Supabase, enfileirando offline:', err);
        enqueuePendingDelete(id, 'pacientes');
      }
    } else {
      enqueuePendingDelete(id, 'pacientes');
    }
  }

  async function carregarAnamneseDoPaciente(pacienteId, anamnesePrevia = null) {
    if (!pacienteId) return;
    if (anamnesePrevia) {
      setAnamnesePaciente(anamnesePrevia);
    }
    setCarregandoAnamnese(true);
    try {
      const [anamneseData, perguntasData] = await Promise.all([
        getAnamnesePaciente(pacienteId),
        getPerguntasAnamnese()
      ]);
      setAnamnesePaciente(anamneseData || anamnesePrevia);
      setPerguntasAnamnese(perguntasData || []);
    } catch (e) {
      console.warn('Erro ao carregar anamnese do paciente:', e);
    } finally {
      setCarregandoAnamnese(false);
    }
  }

  async function abrirFicha(paciente, abaInicial = 'anamnese') {
    setPacienteSelecionado(paciente);
    setAbaFicha(abaInicial);
    setModoPreencherAnamnese(false);
    setCarregandoHistorico(true);

    // Carregar histórico de anamnese em paralelo utilizando dados em cache se existirem
    carregarAnamneseDoPaciente(paciente.id, paciente.anamnese);

    if (!isSupabaseConfigured || !navigator.onLine || String(paciente.id).startsWith('offline-')) {
      try {
        const todas = secureStorage.getItem(STORAGE_KEYS.TRANSACOES_CACHE, []);
        setHistoricoFinanceiro(Array.isArray(todas) ? todas.filter(t => t.paciente_id === paciente.id) : []);
      } catch {
        setHistoricoFinanceiro([]);
      }
      setCarregandoHistorico(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('transacoes')
        .select('*')
        .eq('paciente_id', paciente.id)
        .order('data', { ascending: false });

      if (error) throw error;
      setHistoricoFinanceiro(data || []);
    } catch (err) {
      console.warn('Erro ao carregar histórico financeiro:', err);
    } finally {
      setCarregandoHistorico(false);
    }
  }

  async function copiarResumoAnamnese(paciente, anamnese, perguntas) {
    if (!anamnese) return;
    const dataRef = anamnese.dataAtualizacao || anamnese.dataCriacao;
    const dataStr = dataRef ? new Date(dataRef).toLocaleDateString('pt-BR') : 'Não informada';
    const linhas = [
      `FICHA CLÍNICA & ANAMNESE - ODONTOLOGIA`,
      `Paciente: ${paciente.nome}`,
      `Telefone: ${paciente.telefone || 'Não informado'} | CPF: ${paciente.cpf || 'Não informado'}`,
      `Última Atualização: ${dataStr}`,
      `----------------------------------------------------`
    ];

    if (anamnese.alertaClinico) {
      linhas.push(`ALERTA MÉDICO/ODONTOLÓGICO: ${anamnese.alertaClinico}`);
      linhas.push(`----------------------------------------------------`);
    }

    (perguntas || []).forEach((p, idx) => {
      const resp = anamnese.respostas?.[p.id];
      if (resp) {
        linhas.push(`${idx + 1}. [${p.categoria}] ${p.texto}`);
        linhas.push(`   Resposta: ${resp.resposta ? resp.resposta.toUpperCase() : 'Livre'}${resp.observacao ? ` - Detalhes: "${resp.observacao}"` : ''}`);
      }
    });

    if (anamnese.observacoesGerais) {
      linhas.push(`----------------------------------------------------`);
      linhas.push(`Observações Clínicas Gerais: ${anamnese.observacoesGerais}`);
    }

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API indisponível');
      }
      await navigator.clipboard.writeText(linhas.join('\n'));
      notifySuccess('Resumo completo da anamnese copiado para a área de transferência!');
    } catch {
      notifyWarning('Não foi possível copiar automaticamente. Selecione e copie o texto diretamente da tela.');
    }
  }

  async function handleLancarPagamento(e) {
    e.preventDefault();
    if (!descPagamento.trim() || !valorPagamento || !pacienteSelecionado) return;

    const valorNum = parseCurrencyInput(valorPagamento);
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      notifyWarning('Informe um valor válido.');
      return;
    }

    const payload = {
      descricao: `${descPagamento.trim()} - Paciente: ${pacienteSelecionado.nome}`,
      valor: valorNum,
      tipo: 'entrada',
      categoria: categoriaPagamento,
      data: getLocalDateISO(),
      paciente_id: pacienteSelecionado.id
    };

    try {
      const res = await registrarTransacaoComFallback({
        payload,
        currentList: getLocalCache(),
        supabaseClient: String(pacienteSelecionado.id).startsWith('offline-') ? null : supabase,
        pacienteNome: pacienteSelecionado.nome,
      });

      if (!res.ok) {
        throw new Error(res.erro || 'Não foi possível registrar pagamento.');
      }

      if (res.item) {
        setHistoricoFinanceiro([res.item, ...historicoFinanceiro]);
      }

      setModalPagamentoAberto(false);
      setDescPagamento('');
      setValorPagamento('');
    } catch (err) {
      notifyError('Erro ao registrar pagamento: ' + err.message);
    }
  }

  const pacientesFiltrados = pacientes.filter(p => {
    const termo = busca.toLowerCase();
    return (
      p.nome?.toLowerCase().includes(termo) ||
      p.cpf?.replace(/\D/g, '').includes(termo.replace(/\D/g, '')) ||
      p.telefone?.includes(termo)
    );
  });

  const totalPagoPeloPaciente = historicoFinanceiro
    .filter(t => t.tipo === 'entrada')
    .reduce((acc, cur) => acc + Number(cur.valor || 0), 0);

  return (
    <div className="space-y-6">
      <div className={pacienteSelecionado ? 'space-y-6 no-print' : 'space-y-6'}>
      {/* Topo: Busca e Botão Novo Paciente */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por nome, telefone ou CPF..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#A38F7A] shadow-xs"
          />
        </div>

        <button
          onClick={() => setModalAberto(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#5A3E2D] hover:bg-[#473022] text-white text-sm font-semibold rounded-xl transition-colors shadow-sm"
        >
          <UserPlus className="h-4 w-4" />
          Cadastrar Paciente
        </button>
      </div>

      {/* Lista de Pacientes em Cards */}
      {loading ? (
        <div className="p-12 text-center text-sm text-slate-500">
          <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-[#5A3E2D]" />
          Carregando pacientes...
        </div>
      ) : pacientesFiltrados.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 shadow-sm">
          <Users className="h-12 w-12 mx-auto text-slate-300 mb-3" />
          <p className="font-semibold text-slate-700">Nenhum paciente cadastrado</p>
          <p className="text-sm mt-1 text-slate-400">
            {busca ? 'Nenhum resultado corresponde à sua busca.' : 'Clique no botão acima para cadastrar seu primeiro paciente.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pacientesFiltrados.map((paciente) => {
            const idade = calcularIdadeLocal(paciente.data_nascimento);
            const waLink = buildWhatsAppUrl(paciente.telefone) || null;

            return (
              <div 
                key={paciente.id} 
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:border-[#C99C48] transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <h3 className="font-bold text-slate-900 text-base">{paciente.nome}</h3>
                      {idade !== null && (
                        <span className="text-xs text-slate-500 font-medium">
                          {idade} anos {paciente.data_nascimento && `(${paciente.data_nascimento.split('-').reverse().join('/')})`}
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => handleExcluirPaciente(paciente.id)}
                      title="Excluir paciente"
                      className="text-slate-400 hover:text-rose-600 p-1 rounded-md transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-600 mt-3">
                    {paciente.telefone && (
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 text-slate-400" />
                          {paciente.telefone}
                        </span>
                        {waLink && (
                          <a
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 transition-colors"
                          >
                            WhatsApp
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}

                    {paciente.cpf && (
                      <div className="flex items-center gap-1.5 text-slate-500">
                        <span className="font-medium text-slate-400">CPF:</span>
                        {paciente.cpf}
                      </div>
                    )}

                    {/* Código de Acesso do Portal do Paciente */}
                    <div className="flex items-center justify-between pt-1">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200">
                        <KeyRound className="h-3 w-3 text-[#5A3E2D]" />
                        Cód. Portal: <strong className="tracking-wider text-[#5A3E2D]">{paciente.codigo_acesso || '----'}</strong>
                      </span>

                      {buildLinkAcessoPortalWhatsApp(paciente, window.location.origin) && (
                        <a
                          href={buildLinkAcessoPortalWhatsApp(paciente, window.location.origin)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-semibold text-[#5A3E2D] hover:text-[#3D281C] hover:underline"
                          title="Enviar link e código de acesso do portal pelo WhatsApp"
                        >
                          Enviar Acesso
                        </a>
                      )}
                    </div>

                    {/* Status Clínico e Alerta da Anamnese */}
                    {paciente.anamnese?.respostas && Object.keys(paciente.anamnese.respostas).length > 0 ? (
                      paciente.anamnese?.alertaClinico || (paciente.observacoes && paciente.observacoes.includes('ALERTA')) ? (
                        <div className="mt-2.5 p-2 bg-amber-50 rounded-xl text-amber-900 text-xs border border-amber-300 font-semibold flex items-start gap-1.5 shadow-xs">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span className="line-clamp-2 leading-tight">
                            {paciente.anamnese?.alertaClinico || paciente.observacoes}
                          </span>
                        </div>
                      ) : (
                        <div className="mt-2 text-[11px] text-emerald-700 font-bold flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Anamnese Preenchida</span>
                        </div>
                      )
                    ) : (
                      <div className="mt-2 text-[11px] text-slate-400 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>Anamnese Pendente</span>
                      </div>
                    )}

                    {paciente.observacoes && !paciente.observacoes.includes('ALERTA') && (
                      <div className="mt-2 p-2 bg-slate-50 rounded-lg text-slate-600 text-xs border border-slate-100 line-clamp-2">
                        <span className="font-semibold text-slate-700">Obs:</span> {paciente.observacoes}
                      </div>
                    )}
                  </div>
                </div>

                {/* Grade de 3 Ações Principais: Ficha & Anamnese, Acompanhamento, Financeiro */}
                <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2">
                  <button
                    onClick={() => abrirFicha(paciente, 'anamnese')}
                    className="py-2 px-1 bg-[#FAF5F0] hover:bg-[#F3E8DE] text-[#5A3E2D] border border-[#EADBCE] text-[11px] sm:text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    title="Visualizar Respostas da Anamnese e Saúde do Paciente"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#8C5C4A]" />
                    <span className="truncate">Anamnese</span>
                  </button>
                  <button
                    onClick={() => abrirFicha(paciente, 'prontuario')}
                    className="py-2 px-1 bg-[#FAF5F0] hover:bg-[#F3E8DE] text-[#5A3E2D] text-[11px] sm:text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    title="Acompanhamento Clínico (Fotos & Vídeos)"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span className="truncate">Acompanhamento</span>
                  </button>
                  <button
                    onClick={() => abrirFicha(paciente, 'financeiro')}
                    className="py-2 px-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] sm:text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span className="truncate">Financeiro</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>

      {/* MODAL: Cadastrar Novo Paciente */}
      {modalAberto && (
        <div className="no-print fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-[#5A3E2D]" />
                Cadastrar Novo Paciente
              </h3>
              <button onClick={fecharModalCadastro} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarPaciente} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nome Completo *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Maria dos Santos"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone / WhatsApp</label>
                  <input
                    type="text"
                    placeholder="(11) 99999-9999"
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">CPF</label>
                  <input
                    type="text"
                    placeholder="000.000.000-00"
                    value={cpf}
                    onChange={(e) => setCpf(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Data de Nascimento</label>
                <input
                  type="date"
                  value={dataNascimento}
                  onChange={(e) => setDataNascimento(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observações Clínicas / Alergias</label>
                <textarea
                  rows="3"
                  placeholder="Ex: Alérgico a penicilina, hipertenso, queixa de sensibilidade..."
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={fecharModalCadastro}
                  className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvando}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#5A3E2D] hover:bg-[#473022] rounded-lg transition-colors shadow-sm disabled:opacity-50"
                >
                  {salvando ? 'Salvando...' : 'Salvar Paciente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Ficha Completa do Paciente (Prontuário Visual + Financeiro) */}
      {pacienteSelecionado && (
        <div className="print-sheet-backdrop fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
          <div className="print-sheet bg-white rounded-2xl sm:rounded-3xl max-w-4xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 h-[88vh] max-h-[820px] min-h-[560px] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Topo Fixo e Estabilizado (Cabeçalho + Alertas + Abas) */}
            <div className="shrink-0">
              {/* Cabeçalho Institucional visível apenas na impressão */}
              <div className="hidden print-only mb-4 pb-3 border-b-2 border-[#5A3E2D]">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-extrabold text-[#5A3E2D]">
                      Clínica Odontológica Dra. Lorena Dourado
                    </p>
                    <p className="text-[11px] text-stone-500">
                      Ficha Clínica do Paciente
                    </p>
                  </div>
                  <span className="text-[11px] text-stone-500">
                    Emitido em {new Date().toLocaleDateString('pt-BR')}
                  </span>
                </div>
              </div>

              {/* Topo da Ficha */}
              <div className="flex items-start justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-xl font-bold text-slate-900">{pacienteSelecionado.nome}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {pacienteSelecionado.data_nascimento && `${calcularIdadeLocal(pacienteSelecionado.data_nascimento)} anos • `}
                    {pacienteSelecionado.telefone && `${pacienteSelecionado.telefone} • `}
                    {pacienteSelecionado.cpf && `CPF: ${pacienteSelecionado.cpf}`}
                  </p>
                </div>
                <button
                  onClick={() => setPacienteSelecionado(null)}
                  className="no-print text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100 transition-colors"
                  title="Fechar"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>

              {/* Observações Clínicas Resumidas se houver */}
              {pacienteSelecionado.observacoes && (
                <div className="my-2.5 p-2.5 bg-amber-50/80 border border-amber-200 rounded-xl text-xs text-amber-900">
                  <span className="font-bold">Alergias / Histórico Clínico: </span>
                  {pacienteSelecionado.observacoes}
                </div>
              )}

              {/* Abas Internas da Ficha: Estabilizadas no topo */}
              <div className="no-print flex items-center gap-2 border-b border-slate-200 mt-3 mb-3 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setAbaFicha('anamnese')}
                  className={`flex items-center gap-2 pb-2.5 px-3 text-xs font-bold transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                    abaFicha === 'anamnese'
                      ? 'border-[#5A3E2D] text-[#5A3E2D]'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <FileText className="h-4 w-4" />
                  <span>Ficha de Anamnese & Saúde</span>
                  {anamnesePaciente ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" title="Anamnese preenchida" />
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" title="Anamnese pendente" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setAbaFicha('prontuario')}
                  className={`flex items-center gap-2 pb-2.5 px-3 text-xs font-bold transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                    abaFicha === 'prontuario'
                      ? 'border-[#5A3E2D] text-[#5A3E2D]'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Camera className="h-4 w-4" />
                  <span>Acompanhamento</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAbaFicha('financeiro')}
                  className={`flex items-center gap-2 pb-2.5 px-3 text-xs font-bold transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                    abaFicha === 'financeiro'
                      ? 'border-[#5A3E2D] text-[#5A3E2D]'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <CreditCard className="h-4 w-4" />
                  <span>Financeiro & Procedimentos</span>
                </button>
              </div>
            </div>

            {/* Conteúdo da Aba Ativa com Scroll Independente e Estabilizado */}
            <div className="print-sheet-body flex-1 overflow-y-auto pr-1">

              {/* ABA 1: ANAMNESE CLÍNICA */}
              {abaFicha === 'anamnese' && (
                <div className="space-y-4">
                  {modoPreencherAnamnese ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700">Preenchimento no Consultório</span>
                        <button
                          onClick={() => setModoPreencherAnamnese(false)}
                          className="text-xs text-[#5A3E2D] hover:underline font-semibold cursor-pointer"
                        >
                          Cancelar Edição
                        </button>
                      </div>
                      <FormularioAnamnese
                        paciente={pacienteSelecionado}
                        onVoltar={() => setModoPreencherAnamnese(false)}
                        onConcluido={() => {
                          setModoPreencherAnamnese(false);
                          carregarAnamneseDoPaciente(pacienteSelecionado.id);
                        }}
                      />
                    </div>
                  ) : carregandoAnamnese ? (
                    <div className="p-8 text-center text-slate-500 text-xs">
                      <div className="w-6 h-6 border-2 border-[#5A3E2D] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                      Carregando histórico de anamnese...
                    </div>
                  ) : !anamnesePaciente || !anamnesePaciente.respostas || Object.keys(anamnesePaciente.respostas).length === 0 ? (
                    <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300 space-y-3">
                      <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                        <FileText className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-800">Anamnese ainda não preenchida</h4>
                        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                          O paciente ainda não respondeu ao questionário de saúde pelo aplicativo. Você pode registrar as respostas diretamente durante a consulta.
                        </p>
                      </div>
                      <button
                        onClick={() => setModoPreencherAnamnese(true)}
                        className="no-print inline-flex items-center gap-1.5 px-4 py-2 bg-[#5A3E2D] hover:bg-[#473022] text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Preencher Anamnese no Consultório
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Resumo & Status */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                          <div>
                            <span className="text-xs font-bold text-slate-800 block">
                              Questionário de Anamnese Respondido
                            </span>
                            <span className="text-[11px] text-slate-500">
                              Última atualização: {new Date(anamnesePaciente.dataAtualizacao || anamnesePaciente.dataCriacao).toLocaleDateString('pt-BR')} às {new Date(anamnesePaciente.dataAtualizacao || anamnesePaciente.dataCriacao).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        </div>

                        <div className="no-print flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copiarResumoAnamnese(pacienteSelecionado, anamnesePaciente, perguntasAnamnese)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                            title="Copiar respostas organizadas"
                          >
                            <Copy className="w-3.5 h-3.5 text-slate-500" />
                            Copiar Resumo
                          </button>
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                            title="Imprimir ficha clínica"
                          >
                            <Printer className="w-3.5 h-3.5 text-slate-500" />
                            Imprimir
                          </button>
                          <button
                            type="button"
                            onClick={() => setModoPreencherAnamnese(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF5F0] border border-[#D8C4B2] hover:bg-[#F3E8DE] text-[#5A3E2D] rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5 text-[#5A3E2D]" />
                            Editar
                          </button>
                        </div>
                      </div>

                      {/* Alerta Clínico se houver alguma resposta SIM */}
                      {(() => {
                        const questoesSim = (perguntasAnamnese || []).filter(
                          (p) => anamnesePaciente.respostas?.[p.id]?.resposta === 'sim'
                        );
                        if (questoesSim.length === 0) return null;
                        return (
                          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-1.5">
                            <div className="flex items-center gap-2 font-bold text-amber-900">
                              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                              <span>Atenção Clínica: {questoesSim.length} condição(ões) relatada(s) pelo paciente:</span>
                            </div>
                            <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-800 pl-1">
                              {questoesSim.map((q) => (
                                <li key={q.id}>
                                  <strong>{q.categoria}:</strong> {q.texto}
                                  {anamnesePaciente.respostas?.[q.id]?.observacao && (
                                    <span className="italic block pl-5 text-amber-900 font-semibold">
                                      Obs: "{anamnesePaciente.respostas[q.id].observacao}"
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })()}

                      {/* Detalhes de Cada Pergunta */}
                      <div className="space-y-2.5">
                        <span className="text-xs font-bold text-slate-700 block">Respostas Completas:</span>
                        {(perguntasAnamnese || []).map((p, idx) => {
                          const resp = anamnesePaciente.respostas?.[p.id];
                          const isSimNao = p.tipo !== 'texto';
                          const respondeuSim = isSimNao && resp?.resposta === 'sim';
                          const respondeuNao = isSimNao && resp?.resposta === 'nao';

                          return (
                            <div
                              key={p.id}
                              className={`p-3.5 rounded-xl border text-xs transition-all ${
                                respondeuSim
                                  ? 'bg-amber-50/50 border-amber-300 shadow-xs'
                                  : 'bg-white border-slate-200'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="space-y-1 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                      {p.categoria || 'Saúde'}
                                    </span>
                                    <span className="text-[10px] text-slate-400">#{idx + 1}</span>
                                  </div>
                                  <p className="font-semibold text-slate-800 leading-snug">
                                    {p.texto}
                                  </p>
                                </div>

                                {/* Badge da Resposta */}
                                <div className="shrink-0">
                                  {isSimNao ? (
                                    respondeuSim ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs">
                                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                                        SIM
                                      </span>
                                    ) : respondeuNao ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-xs">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                        NÃO
                                      </span>
                                    ) : (
                                      <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-500 font-medium text-xs">
                                        Não informado
                                      </span>
                                    )
                                  ) : (
                                    <span className="px-2 py-1 rounded-lg bg-[#FAF5F0] text-[#5A3E2D] font-bold text-[11px]">
                                      Texto Livre
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Observação / Detalhes */}
                              {resp?.observacao && (
                                <div className="mt-2 pt-2 border-t border-slate-100 text-slate-700 bg-slate-50/80 p-2.5 rounded-lg">
                                  <span className="font-bold text-[11px] text-slate-600 block mb-0.5">
                                    {isSimNao ? 'Observação do Paciente:' : 'Resposta:'}
                                  </span>
                                  <p className="text-xs text-slate-800 whitespace-pre-line">
                                    {resp.observacao}
                                  </p>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Observações Gerais */}
                      {anamnesePaciente.observacoesGerais && (
                        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                          <span className="font-bold text-slate-700 block">
                            Observações Gerais / Recado Adicional do Paciente:
                          </span>
                          <p className="text-slate-800 whitespace-pre-line">
                            {anamnesePaciente.observacoesGerais}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ABA 2: PRONTUÁRIO VISUAL */}
              {abaFicha === 'prontuario' && (
                <ProntuarioVisual paciente={pacienteSelecionado} />
              )}

              {/* ABA 3: FINANCEIRO */}
              {abaFicha === 'financeiro' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs text-slate-500 font-medium">Total Investido pelo Paciente</span>
                      <p className="text-xl font-bold text-emerald-600">{formatCurrencyBRL(totalPagoPeloPaciente)}</p>
                    </div>
                    <button
                      onClick={() => setModalPagamentoAberto(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 bg-[#5A3E2D] hover:bg-[#473022] text-white rounded-lg transition-colors shadow-sm"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Lançar Pagamento
                    </button>
                  </div>

                  {modalPagamentoAberto && (
                    <form onSubmit={handleLancarPagamento} className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                      <span className="text-xs font-bold text-slate-700 block">Novo Pagamento para {pacienteSelecionado.nome}</span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          placeholder="Procedimento (Ex: Restauração, Clareamento)"
                          value={descPagamento}
                          onChange={(e) => setDescPagamento(e.target.value)}
                          required
                          className="text-xs px-3 py-2 border border-slate-300 rounded-lg sm:col-span-2"
                        />
                        <input
                          type="text"
                          placeholder="Valor (R$)"
                          value={valorPagamento}
                          onChange={(e) => setValorPagamento(e.target.value)}
                          required
                          className="text-xs px-3 py-2 border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setModalPagamentoAberto(false)}
                          className="px-3 py-1 text-xs text-slate-500 hover:bg-slate-200 rounded-md"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-1 text-xs font-semibold text-white bg-[#5A3E2D] hover:bg-[#473022] rounded-md"
                        >
                          Salvar Pagamento
                        </button>
                      </div>
                    </form>
                  )}

                  {carregandoHistorico ? (
                    <div className="py-6 text-center text-xs text-slate-400">Carregando histórico...</div>
                  ) : historicoFinanceiro.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                      Nenhum pagamento registrado para este paciente ainda.
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-2">Data</th>
                            <th className="px-3 py-2">Descrição</th>
                            <th className="px-3 py-2 text-right">Valor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {historicoFinanceiro.map(item => (
                            <tr key={item.id} className="hover:bg-slate-50">
                              <td className="px-3 py-2 text-slate-500">{item.data?.split('-').reverse().join('/')}</td>
                              <td className="px-3 py-2 font-medium text-slate-800">{item.descricao}</td>
                              <td className="px-3 py-2 text-right font-semibold text-emerald-600">
                                {formatCurrencyBRL(item.valor)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
