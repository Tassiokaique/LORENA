import React, { useState, useEffect } from 'react';
import {
  FileText,
  Plus,
  Trash2,
  Edit2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Save,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  ChevronLeft,
  CloudCheck,
  Eye,
  X
} from 'lucide-react';
import {
  getPerguntasAnamnese,
  salvarPerguntasAnamnese,
  PERGUNTAS_PADRAO
} from '../lib/anamneseService';
import { notifyWarning, confirmAction } from '../lib/feedback';

export default function GerenciadorAnamnese({ onVoltar }) {
  const [perguntas, setPerguntas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [mensagemSucesso, setMensagemSucesso] = useState('');

  // Modal para Adicionar / Editar
  const [modalAberto, setModalAberto] = useState(false);
  const [perguntaEmEdicao, setPerguntaEmEdicao] = useState(null);
  const [textoForm, setTextoForm] = useState('');
  const [tipoForm, setTipoForm] = useState('sim_nao_obs');
  const [categoriaForm, setCategoriaForm] = useState('Saúde Geral');
  const [placeholderForm, setPlaceholderForm] = useState('');

  // Categorias sugeridas
  const categoriasSugeridas = [
    'Alergias & Reações',
    'Medicamentos em Uso',
    'Saúde Geral',
    'Histórico Médico',
    'Saúde Bucal & ATM',
    'Histórico Odontológico',
    'Hábitos de Vida',
    'Informação Específica',
    'Queixa Principal'
  ];

  useEffect(() => {
    carregar();
  }, []);

  async function carregar() {
    setLoading(true);
    try {
      const lista = await getPerguntasAnamnese();
      setPerguntas(lista);
    } catch (err) {
      console.error('Erro ao carregar perguntas no gerenciador:', err);
    } finally {
      setLoading(false);
    }
  }

  function dispararNotificacao(msg) {
    setMensagemSucesso(msg);
    setTimeout(() => {
      setMensagemSucesso('');
    }, 3500);
  }

  async function persistirLista(novaLista, feedbackMsg = 'Alterações salvas com sucesso!') {
    setPerguntas(novaLista);
    setSalvando(true);
    try {
      await salvarPerguntasAnamnese(novaLista);
      dispararNotificacao(feedbackMsg);
    } catch (err) {
      console.error('Erro ao salvar perguntas:', err);
      notifyWarning('Erro ao sincronizar na nuvem. As alterações foram salvas localmente.');
    } finally {
      setSalvando(false);
    }
  }

  // Abrir modal de criação
  function abrirNovaPergunta() {
    setPerguntaEmEdicao(null);
    setTextoForm('');
    setTipoForm('sim_nao_obs');
    setCategoriaForm('Saúde Geral');
    setPlaceholderForm('');
    setModalAberto(true);
  }

  // Abrir modal de edição
  function abrirEditarPergunta(item) {
    setPerguntaEmEdicao(item);
    setTextoForm(item.texto);
    setTipoForm(item.tipo || 'sim_nao_obs');
    setCategoriaForm(item.categoria || 'Saúde Geral');
    setPlaceholderForm(item.placeholderObs || '');
    setModalAberto(true);
  }

  // Salvar do modal (Criar ou Atualizar)
  async function handleSalvarModal(e) {
    e.preventDefault();
    if (!textoForm.trim()) {
      notifyWarning('Por favor, informe o texto da pergunta.');
      return;
    }

    if (perguntaEmEdicao) {
      // Atualizar existente
      const atualizadas = perguntas.map((p) => {
        if (p.id === perguntaEmEdicao.id) {
          return {
            ...p,
            texto: textoForm.trim(),
            tipo: tipoForm,
            categoria: categoriaForm.trim() || 'Saúde Geral',
            placeholderObs: placeholderForm.trim() || ''
          };
        }
        return p;
      });
      await persistirLista(atualizadas, 'Pergunta reformulada com sucesso!');
    } else {
      // Criar nova pergunta
      const nova = {
        id: `anamnese-${Date.now()}`,
        texto: textoForm.trim(),
        tipo: tipoForm,
        categoria: categoriaForm.trim() || 'Saúde Geral',
        placeholderObs: placeholderForm.trim() || ''
      };
      await persistirLista([...perguntas, nova], 'Nova pergunta adicionada ao formulário!');
    }

    setModalAberto(false);
  }

  // Excluir pergunta
  async function handleExcluirPergunta(id) {
    const ok = await confirmAction({
      title: 'Remover Pergunta',
      message: 'Deseja realmente remover esta pergunta da anamnese dos pacientes?',
      confirmLabel: 'Remover',
      variant: 'danger',
    });
    if (!ok) return;
    const filtradas = perguntas.filter((p) => p.id !== id);
    await persistirLista(filtradas, 'Pergunta excluída com sucesso.');
  }

  // Reordenar para cima
  async function handleMoverCima(index) {
    if (index === 0) return;
    const novaLista = [...perguntas];
    const temp = novaLista[index - 1];
    novaLista[index - 1] = novaLista[index];
    novaLista[index] = temp;
    await persistirLista(novaLista, 'Ordem das perguntas atualizada!');
  }

  // Reordenar para baixo
  async function handleMoverBaixo(index) {
    if (index === perguntas.length - 1) return;
    const novaLista = [...perguntas];
    const temp = novaLista[index + 1];
    novaLista[index + 1] = novaLista[index];
    novaLista[index] = temp;
    await persistirLista(novaLista, 'Ordem das perguntas atualizada!');
  }

  // Restaurar padrão de fábrica
  async function handleRestaurarPadrao() {
    const ok = await confirmAction({
      title: 'Restaurar Padrão Odontológico',
      message:
        'Tem certeza de que deseja restaurar as perguntas recomendadas de fábrica? Suas perguntas personalizadas serão substituídas pelo modelo padrão odontológico.',
      confirmLabel: 'Restaurar Padrão',
      variant: 'danger',
    });
    if (!ok) return;
    await persistirLista(PERGUNTAS_PADRAO, 'Questionário restaurado para o padrão oficial odontológico!');
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12 animate-screen-enter">
      {/* BARRA SUPERIOR / NAVEGAÇÃO */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          {onVoltar && (
            <button
              onClick={onVoltar}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#EADBCE] text-xs font-bold text-[#5A3E2D] hover:bg-[#FAF5F0] transition-all shadow-xs mb-3 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4 text-[#8C5C4A]" />
              <span>Voltar ao Menu de Gestão</span>
            </button>
          )}
          <h1 className="text-xl sm:text-2xl font-serif font-bold text-[#5A3E2D]">
            Gerenciador de Perguntas da Anamnese
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 mt-1">
            Configure, adicione, edite ou reformule livremente as perguntas que seus pacientes respondem.
          </p>
        </div>

        {/* Botão Adicionar */}
        <div className="flex items-center gap-2">
          <button
            onClick={abrirNovaPergunta}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#5A3E2D] to-[#8C5C4A] hover:brightness-110 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#E2C17C]" />
            Nova Pergunta
          </button>

          <button
            onClick={handleRestaurarPadrao}
            title="Restaurar modelo padrão de perguntas"
            className="p-2.5 rounded-xl border border-[#EADBCE] bg-white text-stone-600 hover:text-[#5A3E2D] hover:bg-[#FAF5F0] transition-all shadow-xs"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* FEEDBACK DE SUCESSO / NOTIFICAÇÃO */}
      {mensagemSucesso && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-2 shadow-xs animate-in fade-in duration-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{mensagemSucesso}</span>
        </div>
      )}

      {/* INFORMAÇÕES GERAIS */}
      <div className="bg-[#FAF8F5] border border-[#EADBCE] rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#5A3E2D]">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
          <span className="font-semibold">
            {perguntas.length} {perguntas.length === 1 ? 'pergunta ativa' : 'perguntas ativas'} no questionário
          </span>
        </div>
        <span className="text-stone-500 text-[11px]">
          Alterações são refletidas automaticamente no aplicativo de todos os pacientes.
        </span>
      </div>

      {/* LISTAGEM DAS PERGUNTAS */}
      {loading ? (
        <div className="p-12 text-center bg-white rounded-3xl border border-[#EADBCE]">
          <div className="w-8 h-8 rounded-full border-3 border-[#8C5C4A] border-t-transparent animate-spin mx-auto mb-3" />
          <p className="text-xs font-bold text-[#5A3E2D]">Carregando perguntas...</p>
        </div>
      ) : perguntas.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-3xl border border-dashed border-[#EADBCE] space-y-3">
          <p className="text-sm font-semibold text-[#5A3E2D]">Nenhuma pergunta cadastrada.</p>
          <button
            onClick={handleRestaurarPadrao}
            className="px-4 py-2 rounded-xl bg-[#5A3E2D] text-white text-xs font-bold"
          >
            Carregar Perguntas Padrão Odontológicas
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {perguntas.map((item, index) => (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-[#EADBCE] p-4 sm:p-5 shadow-xs hover:border-[#8C5C4A]/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              {/* Conteúdo da Pergunta */}
              <div className="space-y-1.5 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8C5C4A] bg-[#FAF5F0] px-2 py-0.5 rounded-md border border-[#EADBCE]/70">
                    {item.categoria || 'Saúde Geral'}
                  </span>
                  <span className="text-[10px] font-semibold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-md">
                    {item.tipo === 'texto' ? 'Texto Livre' : 'Sim / Não + Observações'}
                  </span>
                  <span className="text-[11px] font-bold text-stone-400">
                    #{index + 1}
                  </span>
                </div>

                <p className="text-sm font-semibold text-[#5A3E2D] leading-snug">
                  {item.texto}
                </p>

                {item.placeholderObs && (
                  <p className="text-[11px] text-stone-400 italic">
                    Dica/Observação: "{item.placeholderObs}"
                  </p>
                )}
              </div>

              {/* Botões de Ação */}
              <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                {/* Mover para cima */}
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => handleMoverCima(index)}
                  title="Mover para cima"
                  className="p-2 rounded-xl border border-[#EADBCE] text-stone-500 hover:text-[#5A3E2D] hover:bg-[#FAF5F0] disabled:opacity-30 disabled:hover:bg-transparent transition-all"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>

                {/* Mover para baixo */}
                <button
                  type="button"
                  disabled={index === perguntas.length - 1}
                  onClick={() => handleMoverBaixo(index)}
                  title="Mover para baixo"
                  className="p-2 rounded-xl border border-[#EADBCE] text-stone-500 hover:text-[#5A3E2D] hover:bg-[#FAF5F0] disabled:opacity-30 disabled:hover:bg-transparent transition-all"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>

                {/* Editar */}
                <button
                  type="button"
                  onClick={() => abrirEditarPergunta(item)}
                  title="Editar pergunta"
                  className="p-2 rounded-xl border border-[#EADBCE] text-stone-700 hover:text-[#8C5C4A] hover:bg-[#FAF5F0] transition-all ml-1"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>

                {/* Excluir */}
                <button
                  type="button"
                  onClick={() => handleExcluirPergunta(item.id)}
                  title="Excluir pergunta"
                  className="p-2 rounded-xl border border-red-200 text-red-500 hover:bg-red-50 transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL DE CRIAÇÃO / EDIÇÃO DE PERGUNTA */}
      {modalAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-[#EADBCE] overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#EADBCE] flex items-center justify-between bg-[#FAF8F5]">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#8C5C4A]" />
                <h3 className="font-serif font-bold text-[#5A3E2D] text-base">
                  {perguntaEmEdicao ? 'Editar Pergunta da Anamnese' : 'Nova Pergunta para Anamnese'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                className="text-stone-400 hover:text-[#5A3E2D] p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSalvarModal} className="p-6 space-y-4">
              {/* Texto da Pergunta */}
              <div>
                <label className="block text-xs font-bold text-[#5A3E2D] mb-1">
                  Texto da Pergunta *
                </label>
                <textarea
                  rows={3}
                  value={textoForm}
                  onChange={(e) => setTextoForm(e.target.value)}
                  placeholder="Ex: É alérgico(a) a anestésicos odontológicos ou medicamentos?"
                  required
                  className="w-full text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-[#EADBCE] focus:outline-none focus:ring-2 focus:ring-[#8C5C4A] text-[#5A3E2D] resize-none"
                />
              </div>

              {/* Tipo de Pergunta */}
              <div>
                <label className="block text-xs font-bold text-[#5A3E2D] mb-1">
                  Tipo de Resposta Esperada
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTipoForm('sim_nao_obs')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all text-left ${
                      tipoForm === 'sim_nao_obs'
                        ? 'border-[#8C5C4A] bg-[#FAF5F0] text-[#5A3E2D] ring-2 ring-[#8C5C4A]/30'
                        : 'border-[#EADBCE] text-stone-500 hover:bg-[#FAF8F5]'
                    }`}
                  >
                    Sim / Não + Obs
                    <span className="block text-[10px] font-normal text-stone-400 mt-0.5">
                      Botões Sim/Não e campo de detalhes
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTipoForm('texto')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all text-left ${
                      tipoForm === 'texto'
                        ? 'border-[#8C5C4A] bg-[#FAF5F0] text-[#5A3E2D] ring-2 ring-[#8C5C4A]/30'
                        : 'border-[#EADBCE] text-stone-500 hover:bg-[#FAF8F5]'
                    }`}
                  >
                    Texto Livre
                    <span className="block text-[10px] font-normal text-stone-400 mt-0.5">
                      Campo de resposta aberta / redação
                    </span>
                  </button>
                </div>
              </div>

              {/* Categoria */}
              <div>
                <label className="block text-xs font-bold text-[#5A3E2D] mb-1">
                  Categoria
                </label>
                <input
                  type="text"
                  value={categoriaForm}
                  onChange={(e) => setCategoriaForm(e.target.value)}
                  placeholder="Ex: Saúde Geral, Alergias, Hábitos..."
                  className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-[#EADBCE] focus:outline-none focus:ring-2 focus:ring-[#8C5C4A] text-[#5A3E2D] mb-1.5"
                />

                {/* Sugestões de Categorias */}
                <div className="flex flex-wrap gap-1">
                  {categoriasSugeridas.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoriaForm(cat)}
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#FAF5F0] hover:bg-[#EADBCE] text-[#8C5C4A] transition-colors"
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Placeholder / Dica de Observação */}
              <div>
                <label className="block text-xs font-bold text-[#5A3E2D] mb-1">
                  Dica de Preenchimento para o Paciente (Placeholder Opcional)
                </label>
                <input
                  type="text"
                  value={placeholderForm}
                  onChange={(e) => setPlaceholderForm(e.target.value)}
                  placeholder="Ex: Especifique a substância e o tipo de reação..."
                  className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-[#EADBCE] focus:outline-none focus:ring-2 focus:ring-[#8C5C4A] text-[#5A3E2D]"
                />
              </div>

              {/* Botões do Rodapé */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setModalAberto(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-stone-500 hover:bg-stone-100 transition-colors"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={salvando}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#5A3E2D] to-[#8C5C4A] text-white text-xs font-bold hover:brightness-110 transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[#E2C17C]" />
                  {perguntaEmEdicao ? 'Salvar Alterações' : 'Adicionar Pergunta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
