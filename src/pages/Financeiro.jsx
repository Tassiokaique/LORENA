import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { secureStorage } from '../lib/secureStorage';
import { STORAGE_KEYS } from '../lib/constants';
import { 
  withExponentialBackoff, 
  getLocalCache, 
  setLocalCache, 
  enqueuePendingTransaction, 
  syncPendingQueue 
} from '../lib/resilience';
import {
  excluirTransacaoComFallback,
  calcularResumoFinanceiro,
  filtrarTransacoes,
  resolverNomePacienteTransacao,
  deslocarMesISO,
  formatarMesAnoLabel,
  gerarCsvFinanceiro,
} from '../lib/financeiroService';
import { getLocalDateISO, parseCurrencyInput, formatCurrencyBRL, formatDateBR } from '../lib/formatters';
import { notifyWarning, notifySuccess, notifyInfo, confirmAction } from '../lib/feedback';
import { 
  ArrowUpCircle, 
  ArrowDownCircle, 
  Wallet, 
  Trash2, 
  PlusCircle, 
  RefreshCw,
  CloudOff,
  User,
  ChevronLeft,
  ChevronRight,
  Search,
  Download,
  Calendar,
  Filter
} from 'lucide-react';

export default function Financeiro() {
  const [transacoes, setTransacoes] = useState([]);
  const [pacientes, setPacientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modoOffline, setModoOffline] = useState(!navigator.onLine);
  const [sincronizando, setSincronizando] = useState(false);

  // Filtros de visualização e relatório
  const mesAtualISO = getLocalDateISO().slice(0, 7);
  const [mesFiltro, setMesFiltro] = useState(() => getLocalDateISO().slice(0, 7));
  const [tipoFiltro, setTipoFiltro] = useState('todos');
  const [categoriaFiltro, setCategoriaFiltro] = useState('Todas');
  const [buscaFiltro, setBuscaFiltro] = useState('');

  // Form state
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState('');
  const [tipo, setTipo] = useState('entrada');
  const [categoria, setCategoria] = useState('Procedimento');
  const [pacienteId, setPacienteId] = useState('');
  const [data, setData] = useState(getLocalDateISO());
  const [salvando, setSalvando] = useState(false);

  const carregarPacientes = useCallback(async () => {
    try {
      const dataPacientes = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE);
      if (dataPacientes && Array.isArray(dataPacientes)) setPacientes(dataPacientes);

      if (isSupabaseConfigured && navigator.onLine) {
        const { data } = await supabase.from('pacientes').select('id, nome').order('nome');
        if (data) setPacientes(data);
      }
    } catch (e) {
      console.warn('Erro ao carregar lista de pacientes no financeiro:', e);
    }
  }, []);

  const carregarTransacoes = useCallback(async () => {
    setLoading(true);

    const dadosLocais = getLocalCache();
    if (dadosLocais.length > 0) {
      setTransacoes(dadosLocais);
    }

    if (!isSupabaseConfigured || !navigator.onLine) {
      setModoOffline(true);
      setLoading(false);
      return;
    }

    try {
      const buscarComTimeout = () => Promise.race([
        supabase
          .from('transacoes')
          .select('*, pacientes(nome)')
          .order('data', { ascending: false })
          .order('created_at', { ascending: false }),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Tempo limite de resposta excedido (4000ms)')), 4000)
        )
      ]);

      const { data: remotos, error } = await withExponentialBackoff(buscarComTimeout, 2, 200);

      if (error) {
        // Se a coluna paciente_id ainda não tiver a foreign key pronta, tenta busca simples
        const fallbackBusca = await supabase
          .from('transacoes')
          .select('*')
          .order('data', { ascending: false });
        if (fallbackBusca.data) {
          setTransacoes(fallbackBusca.data);
          setLocalCache(fallbackBusca.data);
          setModoOffline(false);
        }
      } else if (remotos) {
        setTransacoes(remotos);
        setLocalCache(remotos);
        setModoOffline(false);
      }
    } catch (err) {
      console.warn('Falha na conexão com Supabase. Ativando Camada 2:', err);
      setModoOffline(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const tentarSincronizacao = useCallback(async () => {
    if (!isSupabaseConfigured || !navigator.onLine) return;
    try {
      setSincronizando(true);
      const qtd = await syncPendingQueue(supabase);
      if (qtd > 0) {
        await carregarTransacoes();
      }
    } finally {
      setSincronizando(false);
    }
  }, [carregarTransacoes]);

  useEffect(() => {
    carregarTransacoes();
    carregarPacientes();

    const handleOnline = () => {
      setModoOffline(false);
      tentarSincronizacao();
    };
    const handleOffline = () => setModoOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [carregarTransacoes, carregarPacientes, tentarSincronizacao]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!descricao.trim() || !valor) return;

    const valorNumerico = parseCurrencyInput(valor);
    if (!Number.isFinite(valorNumerico) || valorNumerico <= 0) {
      notifyWarning('Por favor, informe um valor válido maior que zero.');
      return;
    }

    const payload = {
      descricao: descricao.trim(),
      valor: valorNumerico,
      tipo,
      categoria,
      data,
      paciente_id: pacienteId || null,
    };

    setSalvando(true);

    // Encontra nome do paciente selecionado para renderização imediata
    const pacienteEncontrado = pacientes.find(p => p.id === pacienteId);
    const transacaoComPaciente = {
      ...payload,
      pacientes: pacienteEncontrado ? { nome: pacienteEncontrado.nome } : null
    };

    if (!navigator.onLine || !isSupabaseConfigured || modoOffline) {
      const transacaoLocal = {
        ...transacaoComPaciente,
        id: `offline-${Date.now()}`,
        created_at: new Date().toISOString(),
        isOffline: true,
      };

      const novaLista = [transacaoLocal, ...transacoes];
      setTransacoes(novaLista);
      setLocalCache(novaLista);
      enqueuePendingTransaction(transacaoLocal);

      if (mesFiltro !== 'todos' && data && !data.startsWith(mesFiltro)) {
        setMesFiltro(data.slice(0, 7));
      }
      limparFormulario();
      setSalvando(false);
      notifyInfo('Sem conexão: lançamento salvo localmente para sincronização.');
      return;
    }

    try {
      const { data: novaTransacao, error } = await supabase
        .from('transacoes')
        .insert([payload])
        .select('*, pacientes(nome)');

      if (error) throw error;

      if (novaTransacao && novaTransacao[0]) {
        const novaLista = [novaTransacao[0], ...transacoes];
        setTransacoes(novaLista);
        setLocalCache(novaLista);
      }
      if (mesFiltro !== 'todos' && data && !data.startsWith(mesFiltro)) {
        setMesFiltro(data.slice(0, 7));
      }
      limparFormulario();
      notifySuccess('Lançamento adicionado com sucesso!');
    } catch (err) {
      console.warn('Erro ao salvar online, salvando na fila local:', err);
      const transacaoLocal = {
        ...transacaoComPaciente,
        id: `offline-${Date.now()}`,
        created_at: new Date().toISOString(),
        isOffline: true,
      };
      const novaLista = [transacaoLocal, ...transacoes];
      setTransacoes(novaLista);
      setLocalCache(novaLista);
      enqueuePendingTransaction(transacaoLocal);
      setModoOffline(true);
      if (mesFiltro !== 'todos' && data && !data.startsWith(mesFiltro)) {
        setMesFiltro(data.slice(0, 7));
      }
      limparFormulario();
      notifyInfo('Sem conexão: lançamento salvo localmente para sincronização.');
    } finally {
      setSalvando(false);
    }
  }

  function limparFormulario() {
    setDescricao('');
    setValor('');
    setCategoria(tipo === 'entrada' ? 'Procedimento' : 'Material');
    setPacienteId('');
    setData(getLocalDateISO());
  }

  async function handleExcluir(id) {
    const ok = await confirmAction({
      title: 'Excluir Lançamento',
      message: 'Deseja realmente excluir este lançamento?',
      confirmLabel: 'Excluir',
      variant: 'danger',
    });
    if (!ok) return;

    const res = await excluirTransacaoComFallback({
      id,
      currentList: transacoes,
      supabaseClient: modoOffline ? null : supabase,
    });
    setTransacoes(res.transacoes);
    notifySuccess('Lançamento excluído.');
  }

  const categoriasDisponiveis = useMemo(() => {
    const base = [
      'Procedimento',
      'Consulta',
      'Manutenção',
      'Material',
      'Laboratório',
      'Aluguel/Contas',
      'Equipamentos',
      'Outros',
    ];
    const extras = transacoes.map((t) => t?.categoria).filter(Boolean);
    return Array.from(new Set([...base, ...extras]));
  }, [transacoes]);

  const transacoesFiltradas = useMemo(
    () =>
      filtrarTransacoes(transacoes, {
        mes: mesFiltro,
        tipo: tipoFiltro,
        categoria: categoriaFiltro,
        busca: buscaFiltro,
        pacientes,
      }),
    [transacoes, mesFiltro, tipoFiltro, categoriaFiltro, buscaFiltro, pacientes]
  );

  const resumo = useMemo(
    () => calcularResumoFinanceiro(transacoesFiltradas),
    [transacoesFiltradas]
  );

  const temFiltrosListaAtivos =
    tipoFiltro !== 'todos' || categoriaFiltro !== 'Todas' || buscaFiltro.trim() !== '';

  function handleExportarCsv() {
    if (transacoesFiltradas.length === 0) {
      notifyWarning('Não há lançamentos no filtro atual para exportar.');
      return;
    }

    const csv = gerarCsvFinanceiro(transacoesFiltradas, pacientes);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `financeiro-${mesFiltro || 'todos'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    notifySuccess('Relatório CSV exportado com sucesso!');
  }

  const periodoSubtitulo = `${formatarMesAnoLabel(mesFiltro)} • ${transacoesFiltradas.length} lançamento(s)`;

  return (
    <div className="space-y-6">
      {/* Banner Offline */}
      {modoOffline ? (
        <div className="bg-amber-50 border border-amber-300 p-4 rounded-xl shadow-sm flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-100 rounded-lg text-amber-700">
              <CloudOff className="h-5 w-5" />
            </div>
            <div>
              <p className="font-semibold text-amber-900 text-sm">Modo Offline Ativo</p>
              <p className="text-xs text-amber-700">
                Seus lançamentos estão seguros localmente e serão sincronizados assim que a conexão retornar.
              </p>
            </div>
          </div>
          <button
            onClick={() => { carregarTransacoes(); tentarSincronizacao(); }}
            disabled={sincronizando}
            className="text-xs bg-amber-200 hover:bg-amber-300 text-amber-900 px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${sincronizando ? 'animate-spin' : ''}`} />
            Reconectar
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-end text-xs text-emerald-700 gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          Conectado e sincronizado com a nuvem
        </div>
      )}

      {/* Barra de Controle de Período e Exportação */}
      <div className="bg-white rounded-xl border border-[#EADBCE] p-3.5 sm:p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Calendar className="h-4 w-4 text-[#5A3E2D]" aria-hidden="true" />
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setMesFiltro((prev) => deslocarMesISO(prev === 'todos' ? mesAtualISO : prev, -1))
              }
              className="p-1.5 rounded-lg text-[#5A3E2D] hover:bg-[#F3E8DE] transition-colors"
              title="Mês anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[140px] text-center text-sm font-bold text-[#3D281C]">
              {formatarMesAnoLabel(mesFiltro)}
            </span>
            <button
              type="button"
              onClick={() =>
                setMesFiltro((prev) => deslocarMesISO(prev === 'todos' ? mesAtualISO : prev, 1))
              }
              className="p-1.5 rounded-lg text-[#5A3E2D] hover:bg-[#F3E8DE] transition-colors"
              title="Próximo mês"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {mesFiltro !== mesAtualISO && (
            <button
              type="button"
              onClick={() => setMesFiltro(mesAtualISO)}
              className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#FAF5F0] border border-[#D8C4B2] text-[#5A3E2D] hover:bg-[#F3E8DE] transition-colors"
            >
              Mês atual
            </button>
          )}

          <button
            type="button"
            onClick={() => setMesFiltro((prev) => (prev === 'todos' ? mesAtualISO : 'todos'))}
            className={`px-3 py-1 text-xs font-semibold rounded-lg border transition-colors ${
              mesFiltro === 'todos'
                ? 'bg-[#5A3E2D] text-white border-[#5A3E2D]'
                : 'bg-white text-[#5A3E2D] border-[#EADBCE] hover:bg-[#FAF5F0]'
            }`}
          >
            Todos os períodos
          </button>
        </div>

        <button
          type="button"
          onClick={handleExportarCsv}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#FAF5F0] hover:bg-[#F3E8DE] text-[#5A3E2D] border border-[#D8C4B2] transition-colors shadow-2xs"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar CSV
        </button>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total de Entradas</span>
            <p className="text-2xl font-bold text-emerald-600 mt-1">{formatCurrencyBRL(resumo.entradas)}</p>
            <span className="text-[11px] text-slate-400 mt-0.5 block">{periodoSubtitulo}</span>
          </div>
          <div className="p-3 bg-emerald-50 rounded-lg text-emerald-600">
            <ArrowUpCircle className="h-7 w-7" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total de Saídas</span>
            <p className="text-2xl font-bold text-rose-600 mt-1">{formatCurrencyBRL(resumo.saidas)}</p>
            <span className="text-[11px] text-slate-400 mt-0.5 block">{periodoSubtitulo}</span>
          </div>
          <div className="p-3 bg-rose-50 rounded-lg text-rose-600">
            <ArrowDownCircle className="h-7 w-7" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Saldo Atual</span>
            <p className={`text-2xl font-bold mt-1 ${resumo.saldo >= 0 ? 'text-blue-600' : 'text-rose-600'}`}>
              {formatCurrencyBRL(resumo.saldo)}
            </p>
            <span className="text-[11px] text-slate-400 mt-0.5 block">{periodoSubtitulo}</span>
          </div>
          <div className={`p-3 rounded-lg ${resumo.saldo >= 0 ? 'bg-blue-50 text-blue-600' : 'bg-rose-50 text-rose-600'}`}>
            <Wallet className="h-7 w-7" />
          </div>
        </div>
      </div>

      {/* Formulário de Novo Lançamento com Vínculo ao Paciente */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <h2 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
          <PlusCircle className="h-5 w-5 text-[#5A3E2D]" />
          Novo Lançamento Financeiro
        </h2>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">Descrição</label>
            <input
              type="text"
              placeholder="Ex: Restauração Resina / Anestésico"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              required
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Valor (R$)</label>
            <input
              type="text"
              placeholder="0,00"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              required
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Tipo</label>
            <select
              value={tipo}
              onChange={(e) => {
                setTipo(e.target.value);
                setCategoria(e.target.value === 'entrada' ? 'Procedimento' : 'Material');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
            >
              <option value="entrada">Entrada (+)</option>
              <option value="saida">Saída (-)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Categoria</label>
            <select
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
            >
              {tipo === 'entrada' ? (
                <>
                  <option value="Procedimento">Procedimento</option>
                  <option value="Consulta">Consulta</option>
                  <option value="Manutenção">Manutenção</option>
                  <option value="Outros">Outros</option>
                </>
              ) : (
                <>
                  <option value="Material">Material Dental</option>
                  <option value="Laboratório">Laboratório Protético</option>
                  <option value="Aluguel/Contas">Aluguel / Contas</option>
                  <option value="Equipamentos">Equipamentos</option>
                  <option value="Outros">Outros</option>
                </>
              )}
            </select>
          </div>

          {/* Paciente Vinculado (Aparece em Entradas) */}
          {tipo === 'entrada' ? (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Vincular a Paciente</label>
              <select
                value={pacienteId}
                onChange={(e) => setPacienteId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
              >
                <option value="">Nenhum (Geral)</option>
                {pacientes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Data</label>
              <input
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
              />
            </div>
          )}

          {tipo === 'entrada' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Data</label>
              <input
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
              />
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-6 flex justify-end mt-2">
            <button
              type="submit"
              disabled={salvando}
              className="w-full sm:w-auto px-6 py-2 bg-[#5A3E2D] hover:bg-[#473022] text-white text-sm font-semibold rounded-lg transition-colors shadow-sm disabled:opacity-50"
            >
              {salvando ? 'Processando...' : 'Adicionar Lançamento'}
            </button>
          </div>
        </form>
      </div>

      {/* Histórico com suporte a nome do paciente e filtros */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-800">Histórico de Movimentações</h2>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#FAF5F0] text-[#5A3E2D] border border-[#EADBCE]">
                {transacoesFiltradas.length}
              </span>
            </div>
            <button
              onClick={carregarTransacoes}
              disabled={loading}
              title="Atualizar lista"
              className="p-1.5 text-slate-500 hover:text-[#5A3E2D] rounded-md hover:bg-slate-100 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-center">
            <div className="relative sm:col-span-2 lg:col-span-2">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={buscaFiltro}
                onChange={(e) => setBuscaFiltro(e.target.value)}
                placeholder="Buscar descrição, paciente ou categoria..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-[#8C5C4A] shrink-0" />
              <select
                value={tipoFiltro}
                onChange={(e) => setTipoFiltro(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
              >
                <option value="todos">Todos os tipos</option>
                <option value="entrada">Entradas (+)</option>
                <option value="saida">Saídas (-)</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <select
                value={categoriaFiltro}
                onChange={(e) => setCategoriaFiltro(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
              >
                <option value="Todas">Todas as categorias</option>
                {categoriasDisponiveis.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {temFiltrosListaAtivos && (
                <button
                  type="button"
                  onClick={() => {
                    setTipoFiltro('todos');
                    setCategoriaFiltro('Todas');
                    setBuscaFiltro('');
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold text-[#5A3E2D] bg-[#FAF5F0] hover:bg-[#F3E8DE] border border-[#D8C4B2] rounded-lg whitespace-nowrap transition-colors"
                >
                  Limpar
                </button>
              )}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando movimentações...</div>
        ) : transacoesFiltradas.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 space-y-2">
            <p>
              {transacoes.length === 0
                ? 'Nenhuma transação registrada ainda.'
                : 'Nenhuma transação encontrada para o período ou filtros selecionados.'}
            </p>
            {(temFiltrosListaAtivos || mesFiltro !== 'todos') && transacoes.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMesFiltro('todos');
                  setTipoFiltro('todos');
                  setCategoriaFiltro('Todas');
                  setBuscaFiltro('');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#FAF5F0] text-[#5A3E2D] border border-[#D8C4B2] hover:bg-[#F3E8DE]"
              >
                Ver todos os lançamentos
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3">Descrição / Paciente</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3 text-right">Valor</th>
                  <th className="px-4 py-3 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transacoesFiltradas.map((item) => {
                  const nomePaciente = resolverNomePacienteTransacao(item, pacientes);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatDateBR(item.data)}</td>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>{item.descricao}</span>
                          {nomePaciente && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-[#FAF5F0] text-[#5A3E2D] px-2 py-0.5 rounded-full border border-[#D8C4B2]">
                              <User className="h-3 w-3" />
                              {nomePaciente}
                            </span>
                          )}
                          {item.isOffline && (
                            <span className="text-[10px] font-semibold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded border border-amber-200">
                              Pendente de sync
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-500 text-xs">
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200">
                          {item.categoria}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {item.tipo === 'entrada' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                            Entrada
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                            Saída
                          </span>
                        )}
                      </td>
                      <td className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${
                        item.tipo === 'entrada' ? 'text-emerald-600' : 'text-rose-600'
                      }`}>
                        {item.tipo === 'entrada' ? '+' : '-'} {formatCurrencyBRL(item.valor)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          onClick={() => handleExcluir(item.id)}
                          className="text-slate-400 hover:text-rose-600 p-1 rounded transition-colors"
                          title="Excluir lançamento"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
