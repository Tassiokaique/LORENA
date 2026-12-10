import React, { useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { secureStorage } from '../lib/secureStorage';
import { 
  withExponentialBackoff, 
  getLocalCache, 
  setLocalCache, 
  enqueuePendingTransaction, 
  syncPendingQueue 
} from '../lib/resilience';
import { excluirTransacaoComFallback } from '../lib/financeiroService';
import { getLocalDateISO, parseCurrencyInput } from '../lib/formatters';
import { 
  ArrowUpCircle, 
  ArrowDownCircle, 
  Wallet, 
  Trash2, 
  PlusCircle, 
  RefreshCw,
  CloudOff,
  User
} from 'lucide-react';

export default function Financeiro() {
  const [transacoes, setTransacoes] = useState([]);
  const [pacientes, setPacientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modoOffline, setModoOffline] = useState(!navigator.onLine);
  const [sincronizando, setSincronizando] = useState(false);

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
      const dataPacientes = secureStorage.getItem('odontomanager_pacientes_cache_v1');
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
      alert('Por favor, informe um valor válido maior que zero.');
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

      limparFormulario();
      setSalvando(false);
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
      limparFormulario();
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
      limparFormulario();
    } finally {
      setSalvando(false);
    }
  }

  function limparFormulario() {
    setDescricao('');
    setValor('');
    setCategoria('Procedimento');
    setPacienteId('');
    setData(getLocalDateISO());
  }

  async function handleExcluir(id) {
    if (!confirm('Deseja realmente excluir este lançamento?')) return;

    const res = await excluirTransacaoComFallback({
      id,
      currentList: transacoes,
      supabaseClient: modoOffline ? null : supabase,
    });
    setTransacoes(res.transacoes);
  }

  const totalEntradas = transacoes
    .filter((t) => t.tipo === 'entrada')
    .reduce((acc, cur) => acc + Number(cur.valor || 0), 0);

  const totalSaidas = transacoes
    .filter((t) => t.tipo === 'saida')
    .reduce((acc, cur) => acc + Number(cur.valor || 0), 0);

  const saldo = totalEntradas - totalSaidas;

  function formatarMoeda(val) {
    return Number(val || 0).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    });
  }

  function formatarData(dataStr) {
    if (!dataStr) return '';
    const [ano, mes, dia] = dataStr.split('-');
    return `${dia}/${mes}/${ano}`;
  }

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

      {/* Cards de Resumo */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total de Entradas</span>
            <p className="text-2xl font-bold text-emerald-600 mt-1">{formatarMoeda(totalEntradas)}</p>
          </div>
          <div className="p-3 bg-emerald-50 rounded-lg text-emerald-600">
            <ArrowUpCircle className="h-7 w-7" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total de Saídas</span>
            <p className="text-2xl font-bold text-rose-600 mt-1">{formatarMoeda(totalSaidas)}</p>
          </div>
          <div className="p-3 bg-rose-50 rounded-lg text-rose-600">
            <ArrowDownCircle className="h-7 w-7" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Saldo Atual</span>
            <p className={`text-2xl font-bold mt-1 ${saldo >= 0 ? 'text-blue-600' : 'text-rose-600'}`}>
              {formatarMoeda(saldo)}
            </p>
          </div>
          <div className={`p-3 rounded-lg ${saldo >= 0 ? 'bg-blue-50 text-blue-600' : 'bg-rose-50 text-rose-600'}`}>
            <Wallet className="h-7 w-7" />
          </div>
        </div>
      </div>

      {/* Formulário de Novo Lançamento com Vínculo ao Paciente */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <h2 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
          <PlusCircle className="h-5 w-5 text-indigo-600" />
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-6 flex justify-end mt-2">
            <button
              type="submit"
              disabled={salvando}
              className="w-full sm:w-auto px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors shadow-sm disabled:opacity-50"
            >
              {salvando ? 'Processando...' : 'Adicionar Lançamento'}
            </button>
          </div>
        </form>
      </div>

      {/* Histórico com suporte a nome do paciente */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-800">Histórico de Movimentações</h2>
          <button
            onClick={carregarTransacoes}
            disabled={loading}
            title="Atualizar lista"
            className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-md hover:bg-slate-100 transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando movimentações...</div>
        ) : transacoes.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhuma transação registrada ainda.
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
                {transacoes.map((item) => {
                  const nomePaciente = item.pacientes?.nome || (item.paciente_id && pacientes.find(p => p.id === item.paciente_id)?.nome);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatarData(item.data)}</td>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>{item.descricao}</span>
                          {nomePaciente && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-200">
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
                        {item.tipo === 'entrada' ? '+' : '-'} {formatarMoeda(item.valor)}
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
