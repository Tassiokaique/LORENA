import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Save,
  ArrowLeft,
  Sparkles,
  HeartHandshake,
  Clock,
  ChevronDown
} from 'lucide-react';
import {
  getPerguntasAnamnese,
  getAnamnesePaciente,
  salvarAnamnesePaciente
} from '../lib/anamneseService';
import { notifyWarning, notifyError } from '../lib/feedback';

export default function FormularioAnamnese({ paciente, onVoltar, onConcluido, onAgendar }) {
  const [perguntas, setPerguntas] = useState([]);
  const [respostas, setRespostas] = useState({});
  const [observacoesGerais, setObservacoesGerais] = useState('');
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [sucesso, setSucesso] = useState(false);
  const [ultimaAtualizacao, setUltimaAtualizacao] = useState(null);

  // Carregar perguntas e dados prévios do paciente
  useEffect(() => {
    async function carregarDados() {
      setLoading(true);
      try {
        const [listaPerguntas, anamnesePrevia] = await Promise.all([
          getPerguntasAnamnese(),
          paciente?.id ? getAnamnesePaciente(paciente.id) : null
        ]);

        setPerguntas(listaPerguntas || []);

        if (anamnesePrevia?.respostas) {
          setRespostas(anamnesePrevia.respostas);
          setObservacoesGerais(anamnesePrevia.observacoesGerais || '');
          setUltimaAtualizacao(anamnesePrevia.dataAtualizacao || anamnesePrevia.dataCriacao);
        } else {
          // Inicializa objeto de respostas vazio
          const inicial = {};
          (listaPerguntas || []).forEach((p) => {
            inicial[p.id] = {
              resposta: null,
              observacao: ''
            };
          });
          setRespostas(inicial);
        }
      } catch (err) {
        console.error('Erro ao carregar formulário de anamnese:', err);
      } finally {
        setLoading(false);
      }
    }

    carregarDados();
  }, [paciente?.id]);

  function handleSetResposta(perguntaId, valor) {
    setRespostas((prev) => ({
      ...prev,
      [perguntaId]: {
        ...(prev[perguntaId] || {}),
        resposta: valor
      }
    }));
  }

  function handleSetObservacao(perguntaId, texto) {
    setRespostas((prev) => ({
      ...prev,
      [perguntaId]: {
        ...(prev[perguntaId] || {}),
        observacao: texto
      }
    }));
  }

  // Progresso do preenchimento
  const totalPerguntas = perguntas.length;
  const respondidasCount = perguntas.filter((p) => {
    const item = respostas[p.id];
    if (p.tipo === 'texto') {
      return item?.observacao?.trim()?.length > 0;
    }
    return item?.resposta === 'sim' || item?.resposta === 'nao';
  }).length;

  const progressoPercent = totalPerguntas > 0 ? Math.round((respondidasCount / totalPerguntas) * 100) : 0;

  async function handleSalvar(e) {
    if (e) e.preventDefault();
    if (!paciente?.id) {
      notifyWarning('Paciente não identificado.');
      return;
    }

    setSalvando(true);
    try {
      await salvarAnamnesePaciente(
        paciente.id,
        paciente.nome || 'Paciente',
        respostas,
        observacoesGerais
      );
      setSucesso(true);
      setUltimaAtualizacao(new Date().toISOString());
      if (onConcluido) {
        onConcluido();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Erro ao salvar anamnese:', err);
      notifyError('Ocorreu um erro ao salvar sua anamnese. Suas respostas foram salvas localmente.');
    } finally {
      setSalvando(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-[350px] flex flex-col items-center justify-center p-8 text-center bg-white rounded-3xl border border-[#EADBCE] shadow-sm">
        <div className="w-12 h-12 rounded-full border-4 border-[#E2C17C] border-t-transparent animate-spin mb-4" />
        <p className="text-sm font-semibold text-[#5A3E2D]">Preparando seu questionário de anamnese...</p>
        <p className="text-xs text-stone-400 mt-1">Carregando dados com segurança e sigilo.</p>
      </div>
    );
  }

  if (sucesso) {
    return (
      <div className="bg-white rounded-3xl p-6 sm:p-10 border border-[#EADBCE] shadow-xl text-center max-w-xl mx-auto space-y-6 animate-screen-enter">
        <div className="w-20 h-20 mx-auto rounded-full bg-emerald-50 border-2 border-emerald-200 flex items-center justify-center text-emerald-600 shadow-inner">
          <CheckCircle2 className="w-10 h-10" />
        </div>

        <div>
          <span className="inline-block px-3 py-1 rounded-full bg-[#FAF5F0] border border-[#EADBCE] text-[11px] font-bold text-[#8C5C4A] tracking-wider uppercase mb-2">
            Anamnese Concluída
          </span>
          <h2 className="text-2xl font-serif font-bold text-[#5A3E2D]">
            Muito obrigado, {paciente?.nome?.split(' ')[0] || 'Paciente'}!
          </h2>
          <p className="text-xs sm:text-sm text-stone-600 mt-2 leading-relaxed">
            Suas respostas e histórico de saúde foram salvos com sucesso e já estão integrados ao seu prontuário digital.
            A Dra. Lorena Dourado revisará cada detalhe para personalizar seu plano de tratamento.
          </p>
        </div>

        <div className="p-4 bg-[#FAF8F5] rounded-2xl border border-[#EADBCE] text-left text-xs text-[#5A3E2D] space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-[#8C5C4A]">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Sigilo Médico & Odontológico Assegurado
          </div>
          <p className="text-stone-500 leading-normal">
            Você pode revisar ou atualizar estas informações a qualquer momento através do seu aplicativo.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          {onAgendar && (
            <button
              onClick={onAgendar}
              className="px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white text-xs sm:text-sm font-bold shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-emerald-200" />
              Prosseguir com Agendamento de Consulta
            </button>
          )}
          <button
            onClick={() => setSucesso(false)}
            className="px-5 py-3 rounded-2xl border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-colors"
          >
            Revisar Minhas Respostas
          </button>
          <button
            onClick={onVoltar}
            className="px-6 py-3 rounded-2xl bg-gradient-to-r from-[#5A3E2D] to-[#8C5C4A] hover:brightness-110 text-white text-xs font-bold shadow-md hover:shadow-lg transition-all"
          >
            Voltar ao Menu
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl mx-auto pb-12 animate-screen-enter">
      {/* Botão Voltar */}
      {onVoltar && (
        <button
          onClick={onVoltar}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-all shadow-xs"
        >
          <ArrowLeft className="h-4 w-4 text-[#8C5C4A]" />
          Voltar ao Menu
        </button>
      )}

      {/* CABEÇALHO DO FORMULÁRIO */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#FAF8F5] via-white to-[#FAF5F0] border border-[#EADBCE] p-6 sm:p-8 shadow-sm">
        <div className="absolute top-0 right-0 w-48 h-48 bg-[radial-gradient(circle,rgba(226,193,124,0.25)_0%,transparent_70%)] pointer-events-none" />

        <div className="relative z-10 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FAF5F0] border border-[#EADBCE] text-[11px] font-bold text-[#8C5C4A]">
            <HeartHandshake className="w-3.5 h-3.5 text-[#E2C17C]" />
            Cuidado & Segurança Clínica
          </div>

          <h1 className="text-xl sm:text-2xl font-serif font-bold text-[#5A3E2D]">
            Formulário de Anamnese Odontológica
          </h1>

          <p className="text-xs sm:text-sm text-stone-600 leading-relaxed max-w-2xl">
            Olá, <strong className="text-[#5A3E2D]">{paciente?.nome || 'Paciente'}</strong>! Conhecer seu histórico de saúde é fundamental para realizarmos procedimentos odontológicos seguros, confortáveis e sob medida para você.
          </p>

          {ultimaAtualizacao && (
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
              <Clock className="w-3.5 h-3.5" />
              Preenchida anteriormente em {new Date(ultimaAtualizacao).toLocaleDateString('pt-BR')} às {new Date(ultimaAtualizacao).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </div>
          )}

          {/* Barra de Progresso */}
          <div className="pt-2">
            <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
              <span className="text-[#5A3E2D]">Progresso do Preenchimento</span>
              <span className="text-[#8C5C4A]">{respondidasCount} de {totalPerguntas} ({progressoPercent}%)</span>
            </div>
            <div className="w-full h-2.5 bg-[#FAF5F0] rounded-full overflow-hidden border border-[#EADBCE]/80">
              <div
                className="h-full bg-gradient-to-r from-[#8C5C4A] via-[#E2C17C] to-emerald-500 rounded-full transition-all duration-300"
                style={{ width: `${progressoPercent}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* LISTA DE PERGUNTAS */}
      <form onSubmit={handleSalvar} className="space-y-4">
        {perguntas.map((pergunta, index) => {
          const resp = respostas[pergunta.id] || { resposta: null, observacao: '' };
          const isSimNao = pergunta.tipo !== 'texto';
          const precisaExplicar = isSimNao && resp.resposta === 'sim';
          const estaRespondida = isSimNao
            ? resp.resposta === 'sim' || resp.resposta === 'nao'
            : (resp.observacao || '').trim().length > 0;

          return (
            <div
              key={pergunta.id}
              className={`rounded-2xl border transition-all duration-200 p-4 sm:p-5 bg-white ${
                estaRespondida
                  ? 'border-[#EADBCE] shadow-xs'
                  : 'border-dashed border-stone-300 shadow-none'
              }`}
            >
              {/* Categoria & Número */}
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#8C5C4A] bg-[#FAF5F0] px-2 py-0.5 rounded-md border border-[#EADBCE]/70">
                  {pergunta.categoria || 'Saúde Geral'}
                </span>
                <span className="text-[11px] font-bold text-stone-400">
                  #{index + 1}
                </span>
              </div>

              {/* Texto da Pergunta */}
              <p className="text-sm sm:text-base font-semibold text-[#5A3E2D] leading-snug">
                {pergunta.texto}
              </p>

              {/* Controles de Resposta */}
              {isSimNao ? (
                <div className="mt-3.5 space-y-3">
                  <div className="flex items-center gap-2.5">
                    {/* Botão NÃO */}
                    <button
                      type="button"
                      onClick={() => handleSetResposta(pergunta.id, 'nao')}
                      className={`flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold border transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        resp.resposta === 'nao'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800 ring-2 ring-emerald-200 shadow-sm'
                          : 'bg-[#FAF8F5] border-[#EADBCE] text-stone-600 hover:bg-[#FAF5F0] hover:text-[#5A3E2D]'
                      }`}
                    >
                      {resp.resposta === 'nao' && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                      Não
                    </button>

                    {/* Botão SIM */}
                    <button
                      type="button"
                      onClick={() => handleSetResposta(pergunta.id, 'sim')}
                      className={`flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold border transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        resp.resposta === 'sim'
                          ? 'bg-amber-50 border-amber-400 text-amber-900 ring-2 ring-amber-200 shadow-sm'
                          : 'bg-[#FAF8F5] border-[#EADBCE] text-stone-600 hover:bg-[#FAF5F0] hover:text-[#5A3E2D]'
                      }`}
                    >
                      {resp.resposta === 'sim' && <AlertCircle className="w-4 h-4 text-amber-600" />}
                      Sim
                    </button>
                  </div>

                  {/* Campo de Observação (exibido quando responde SIM ou quando já tem observação digitada) */}
                  {(precisaExplicar || resp.observacao?.length > 0) && (
                    <div className="pt-2 animate-in fade-in duration-200">
                      <label className="block text-[11px] font-bold text-[#8C5C4A] mb-1">
                        Observações / Detalhes para a Dra. Lorena:
                      </label>
                      <textarea
                        rows={2}
                        value={resp.observacao || ''}
                        onChange={(e) => handleSetObservacao(pergunta.id, e.target.value)}
                        placeholder={pergunta.placeholderObs || 'Descreva detalhes relevantes desta condição...'}
                        className="w-full text-xs sm:text-sm px-3 py-2 rounded-xl border border-amber-300 bg-amber-50/30 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8C5C4A] text-[#5A3E2D] placeholder:text-stone-400 resize-none transition-all"
                      />
                    </div>
                  )}
                </div>
              ) : (
                /* Tipo Texto Livre */
                <div className="mt-3">
                  <textarea
                    rows={3}
                    value={resp.observacao || ''}
                    onChange={(e) => handleSetObservacao(pergunta.id, e.target.value)}
                    placeholder={pergunta.placeholderObs || 'Digite sua resposta detalhada aqui...'}
                    className="w-full text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-[#EADBCE] bg-[#FAF8F5] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8C5C4A] text-[#5A3E2D] placeholder:text-stone-400 resize-none transition-all"
                  />
                </div>
              )}
            </div>
          );
        })}

        {/* OBSERVAÇÕES GERAIS / RECADOS */}
        <div className="rounded-2xl border border-[#EADBCE] bg-white p-4 sm:p-5 shadow-xs space-y-2">
          <label className="block text-xs font-bold text-[#5A3E2D]">
            Observações Adicionais ou Informações Importantes (Opcional):
          </label>
          <p className="text-[11px] text-stone-500">
            Deseja compartilhar mais alguma informação sobre sua saúde, histórico médico ou cuidados especiais?
          </p>
          <textarea
            rows={3}
            value={observacoesGerais}
            onChange={(e) => setObservacoesGerais(e.target.value)}
            placeholder="Ex: Tenho receio de anestesia, tomo calmante antes de consultas, preferência de horário, etc..."
            className="w-full text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-[#EADBCE] bg-[#FAF8F5] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8C5C4A] text-[#5A3E2D] placeholder:text-stone-400 resize-none transition-all"
          />
        </div>

        {/* NOTA DE PRIVACIDADE E BOTÃO DE ENVIO */}
        <div className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#EADBCE] flex items-center gap-3 text-xs text-stone-600">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
          <p>
            Suas informações são <strong>confidenciais</strong>, resguardadas pelo sigilo profissional odontológico e de acesso exclusivo da <strong>Dra. Lorena Dourado</strong>.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          {onVoltar && (
            <button
              type="button"
              onClick={onVoltar}
              className="px-5 py-3.5 rounded-2xl border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-colors"
            >
              Cancelar / Voltar
            </button>
          )}

          <button
            type="submit"
            disabled={salvando}
            className="flex-1 py-3.5 px-6 rounded-2xl bg-gradient-to-r from-[#5A3E2D] via-[#704838] to-[#8C5C4A] text-white font-bold text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {salvando ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Salvando sua Anamnese...
              </>
            ) : (
              <>
                <Save className="w-4 h-4 text-[#E2C17C]" />
                Salvar e Enviar Minha Anamnese
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
