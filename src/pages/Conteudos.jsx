import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { withExponentialBackoff } from '../lib/resilience';
import { CONTEUDOS_CATEGORIAS_INTERNAS, STORAGE_KEYS } from '../lib/constants';
import { secureStorage } from '../lib/secureStorage';
import { uploadArquivoSeguro } from '../lib/mediaUploadService';
import { resolverMidiasSeguras, extrairCaminhoStorage } from '../lib/storageService';
import { notifyError, confirmAction } from '../lib/feedback';
import {
  BookOpen,
  Plus,
  Search,
  Edit3,
  Trash2,
  Eye,
  EyeOff,
  Share2,
  X,
  Upload,
  RefreshCw,
  Sparkles,
  FileText,
  CheckCircle2
} from 'lucide-react';

const CONTEUDOS_CACHE_KEY = STORAGE_KEYS.CONTEUDOS_CACHE;

const CATEGORIAS = [
  'Meus Trabalhos (Portfólio)',
  'Casos Clínicos (Antes & Depois)',
  'Procedimentos (Vídeos)',
  'Pós-Operatório',
  'Higiene Bucal',
  'Clareamento',
  'Ortodontia',
  'Dicas Gerais',
];

export default function Conteudos() {
  const [conteudos, setConteudos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtroCategoria, setFiltroCategoria] = useState('Todas');

  // Modal Criar / Editar
  const [modalAberto, setModalAberto] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [titulo, setTitulo] = useState('');
  const [categoria, setCategoria] = useState('Pós-Operatório');
  const [resumo, setResumo] = useState('');
  const [corpo, setCorpo] = useState('');
  const [imagemUrl, setImagemUrl] = useState('');
  const [publicado, setPublicado] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);

  // Modal Leitura Completa
  const [conteudoLendo, setConteudoLendo] = useState(null);

  const fileInputRef = useRef(null);

  const carregarConteudos = useCallback(async () => {
    setLoading(true);

    try {
      const parsed = secureStorage.getItem(CONTEUDOS_CACHE_KEY, []);
      if (Array.isArray(parsed) && parsed.length > 0) {
        setConteudos(
          parsed.filter(
            (c) => !CONTEUDOS_CATEGORIAS_INTERNAS.includes(c.categoria) && c.categoria !== 'Solicitacao_PIN'
          )
        );
      }
    } catch (e) {
      console.warn('Erro ao ler cache de conteúdos:', e);
    }

    if (!isSupabaseConfigured || !navigator.onLine) {
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await withExponentialBackoff(async () => {
        return await supabase
          .from('conteudos')
          .select('*')
          .neq('categoria', 'Anamnese_Paciente')
          .neq('categoria', 'Config_Anamnese')
          .neq('categoria', 'Perfil_Quem_Sou_Eu')
          .neq('categoria', 'Solicitacao_PIN')
          .order('created_at', { ascending: false });
      }, 2, 250);

      if (error) throw error;
      if (data) {
        const apenasArtigos = data.filter(
          (c) => !CONTEUDOS_CATEGORIAS_INTERNAS.includes(c.categoria) && c.categoria !== 'Solicitacao_PIN'
        );
        secureStorage.setItem(CONTEUDOS_CACHE_KEY, apenasArtigos);
        const comUrlsSeguras = await resolverMidiasSeguras(apenasArtigos, 86400, supabase, 'imagem_url');
        setConteudos(comUrlsSeguras);
      }
    } catch (err) {
      console.error('Erro ao carregar conteúdos:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    carregarConteudos();
  }, [carregarConteudos]);

  function abrirModalNovo() {
    setEditandoId(null);
    setTitulo('');
    setCategoria('Pós-Operatório');
    setResumo('');
    setCorpo('');
    setImagemUrl('');
    setPublicado(true);
    setModalAberto(true);
  }

  function abrirModalEditar(item) {
    setEditandoId(item.id);
    setTitulo(item.titulo || '');
    setCategoria(item.categoria || 'Dicas Gerais');
    setResumo(item.resumo || '');
    setCorpo(item.corpo || '');
    setImagemUrl(item.imagem_url || '');
    setPublicado(item.publicado !== false);
    setModalAberto(true);
  }

  function fecharModal() {
    setModalAberto(false);
    setEditandoId(null);
  }

  async function handleUploadImagem(e) {
    const file = e.target.files[0];
    if (!file) return;

    setUploadingImg(true);
    try {
      const res = await uploadArquivoSeguro({
        file,
        pasta: 'conteudos',
        allowOfflineFallback: true,
      });

      if (res.erro) {
        notifyError(res.erro);
        return;
      }

      // Persiste caminho canônico no banco (ou base64 offline) para assinar sob demanda
      setImagemUrl(res.caminho || res.base64Fallback || '');
    } catch (err) {
      notifyError('Erro ao enviar mídia: ' + err.message);
    } finally {
      setUploadingImg(false);
      e.target.value = '';
    }
  }

  async function handleSalvar(e) {
    e.preventDefault();
    if (!titulo.trim() || !corpo.trim()) return;

    setSalvando(true);
    const resumoFinal =
      resumo.trim() ||
      (corpo.trim().length > 110 ? corpo.trim().substring(0, 110) + '...' : corpo.trim());

    const caminhoOuUrl = extrairCaminhoStorage(imagemUrl) || imagemUrl.trim() || null;

    const payload = {
      titulo: titulo.trim(),
      categoria,
      resumo: resumoFinal,
      corpo: corpo.trim(),
      imagem_url: caminhoOuUrl,
      publicado,
    };

    try {
      if (editandoId) {
        // Atualizar existente
        if (isSupabaseConfigured && navigator.onLine && !String(editandoId).startsWith('offline-')) {
          const { data, error } = await supabase
            .from('conteudos')
            .update(payload)
            .eq('id', editandoId)
            .select();

          if (error) throw error;
          if (data && data[0]) {
            const lista = conteudos.map((c) => (c.id === editandoId ? data[0] : c));
            setConteudos(lista);
            secureStorage.setItem(CONTEUDOS_CACHE_KEY, lista);
          }
        } else {
          const lista = conteudos.map((c) =>
            c.id === editandoId ? { ...c, ...payload } : c
          );
          setConteudos(lista);
          secureStorage.setItem(CONTEUDOS_CACHE_KEY, lista);
        }
      } else {
        // Criar novo
        if (isSupabaseConfigured && navigator.onLine) {
          const { data, error } = await supabase.from('conteudos').insert([payload]).select();
          if (error) throw error;
          if (data && data[0]) {
            const lista = [data[0], ...conteudos];
            setConteudos(lista);
            secureStorage.setItem(CONTEUDOS_CACHE_KEY, lista);
          }
        } else {
          const local = {
            ...payload,
            id: `offline-${Date.now()}`,
            created_at: new Date().toISOString(),
          };
          const lista = [local, ...conteudos];
          setConteudos(lista);
          secureStorage.setItem(CONTEUDOS_CACHE_KEY, lista);
        }
      }

      fecharModal();
    } catch (err) {
      notifyError('Erro ao salvar conteúdo: ' + err.message);
    } finally {
      setSalvando(false);
    }
  }

  async function handleAlternarPublicado(item) {
    const novoStatus = !item.publicado;
    const lista = conteudos.map((c) =>
      c.id === item.id ? { ...c, publicado: novoStatus } : c
    );
    setConteudos(lista);
    secureStorage.setItem(CONTEUDOS_CACHE_KEY, lista);

    if (!String(item.id).startsWith('offline-') && isSupabaseConfigured && navigator.onLine) {
      try {
        await supabase.from('conteudos').update({ publicado: novoStatus }).eq('id', item.id);
      } catch (err) {
        console.warn('Erro ao alterar visibilidade:', err);
      }
    }
  }

  async function handleExcluir(id) {
    const ok = await confirmAction({
      title: 'Excluir Conteúdo',
      message: 'Deseja realmente excluir este conteúdo informativo?',
      confirmLabel: 'Excluir',
      variant: 'danger',
    });
    if (!ok) return;

    const lista = conteudos.filter((c) => c.id !== id);
    setConteudos(lista);
    secureStorage.setItem(CONTEUDOS_CACHE_KEY, lista);
    if (conteudoLendo?.id === id) setConteudoLendo(null);

    if (!String(id).startsWith('offline-') && isSupabaseConfigured && navigator.onLine) {
      try {
        await supabase.from('conteudos').delete().eq('id', id);
      } catch (err) {
        console.warn('Erro ao excluir conteúdo:', err);
      }
    }
  }

  async function handleCriarModeloExemplo() {
    setTitulo('Cuidados Essenciais Após Extração Dentária');
    setCategoria('Pós-Operatório');
    setResumo('Orientações importantes nas primeiras 48 horas para uma cicatrização rápida e sem dor.');
    setCorpo(
      '1. Mantenha a gaze mordida suavemente por cerca de 30 a 40 minutos após o procedimento.\n' +
      '2. Nas primeiras 24 horas, dê preferência a alimentos frios ou mornos e pastosos (sorvete, iogurte, sopa morna).\n' +
      '3. Aplique bolsa de gelo na bochecha (15 min com gelo, 15 min de pausa) nas primeiras 24h para evitar inchaço.\n' +
      '4. NÃO faça bochechos fortes, não use canudinho e evite cuspir nas primeiras 24 horas para não deslocar o coágulo.\n' +
      '5. Tome a medicação prescrita rigorosamente nos horários recomendados.\n\n' +
      'Em caso de sangramento persistente ou dúvida, entre em contato pelo WhatsApp do consultório!'
    );
    setPublicado(true);
    setEditandoId(null);
    setModalAberto(true);
  }

  function linkCompartilharWhatsApp(item) {
    const texto = encodeURIComponent(
      `🦷 *Orientação Odontológica - Dra. Lorena*\n\n` +
      `📌 *${item.titulo}*\n\n` +
      `${item.corpo}`
    );
    return `https://wa.me/?text=${texto}`;
  }

  const conteudosFiltrados = conteudos.filter((item) => {
    const bateCategoria = filtroCategoria === 'Todas' || item.categoria === filtroCategoria;
    const termo = busca.toLowerCase();
    const bateBusca =
      item.titulo?.toLowerCase().includes(termo) ||
      item.resumo?.toLowerCase().includes(termo) ||
      item.corpo?.toLowerCase().includes(termo);
    return bateCategoria && bateBusca;
  });

  const corCategoria = {
    'Meus Trabalhos (Portfólio)': 'bg-[#FAF5F0] text-[#5A3E2D] border-[#EADBCE] font-extrabold',
    'Casos Clínicos (Antes & Depois)': 'bg-emerald-50 text-emerald-800 border-emerald-300 font-extrabold',
    'Procedimentos (Vídeos)': 'bg-purple-50 text-purple-800 border-purple-300 font-extrabold',
    'Pós-Operatório': 'bg-rose-50 text-rose-700 border-rose-200',
    'Higiene Bucal': 'bg-emerald-50 text-emerald-700 border-emerald-200',
    'Clareamento': 'bg-sky-50 text-sky-700 border-sky-200',
    'Ortodontia': 'bg-purple-50 text-purple-700 border-purple-200',
    'Dicas Gerais': 'bg-amber-50 text-amber-800 border-amber-200',
  };

  return (
    <div className="space-y-6">
      {/* Topo: Busca e Botão Novo Conteúdo */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar orientações, dicas, pós-operatório..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#A38F7A] shadow-xs"
          />
        </div>

        <button
          onClick={abrirModalNovo}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#5A3E2D] hover:bg-[#473022] text-white text-sm font-semibold rounded-xl transition-colors shadow-sm"
        >
          <Plus className="h-4 w-4" />
          Publicar Conteúdo
        </button>
      </div>

      {/* Filtros por Categoria */}
      <div className="flex flex-wrap items-center gap-1.5">
        {['Todas', ...CATEGORIAS].map((cat) => (
          <button
            key={cat}
            onClick={() => setFiltroCategoria(cat)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors ${
              filtroCategoria === cat
                ? 'bg-[#5A3E2D] text-white shadow-xs'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Lista de Conteúdos */}
      {loading ? (
        <div className="p-12 text-center text-sm text-slate-500">
          <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-[#5A3E2D]" />
          Carregando conteúdos...
        </div>
      ) : conteudosFiltrados.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center shadow-xs">
          <BookOpen className="h-12 w-12 mx-auto text-slate-300 mb-3" />
          <h3 className="font-bold text-slate-700 text-base">
            {busca || filtroCategoria !== 'Todas'
              ? 'Nenhum conteúdo encontrado para este filtro'
              : 'Seu mural informativo ainda está vazio'}
          </h3>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            Crie guias e orientações de saúde bucal para enviar direto no WhatsApp dos pacientes e exibir na área restrita deles.
          </p>
          {!busca && filtroCategoria === 'Todas' && (
            <button
              onClick={handleCriarModeloExemplo}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-[#FAF5F0] hover:bg-[#F3E8DE] text-[#5A3E2D] text-xs font-semibold rounded-xl border border-[#D8C4B2] transition-colors"
            >
              <Sparkles className="h-4 w-4" />
              Criar Guia de Exemplo (Pós-Extração)
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {conteudosFiltrados.map((item) => (
            <div
              key={item.id}
              className={`bg-white rounded-2xl border shadow-xs overflow-hidden flex flex-col justify-between transition-all ${
                item.publicado !== false
                  ? 'border-slate-200 hover:border-[#C99C48]'
                  : 'border-dashed border-slate-300 opacity-80'
              }`}
            >
              <div>
                {/* Imagem de capa ou faixa decorativa */}
                {item.imagem_url ? (
                  <div
                    className="h-40 bg-slate-100 overflow-hidden cursor-pointer"
                    onClick={() => setConteudoLendo(item)}
                  >
                    <img
                      src={item.imagem_url}
                      alt={item.titulo}
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                ) : (
                  <div
                    className="h-3 bg-gradient-to-r from-[#5A3E2D] to-[#C99C48] cursor-pointer"
                    onClick={() => setConteudoLendo(item)}
                  />
                )}

                <div className="p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                        corCategoria[item.categoria] || 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {item.categoria}
                    </span>

                    <button
                      onClick={() => handleAlternarPublicado(item)}
                      title={item.publicado !== false ? 'Visível para pacientes (clique para ocultar)' : 'Rascunho privado (clique para publicar)'}
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${
                        item.publicado !== false
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {item.publicado !== false ? (
                        <>
                          <Eye className="h-3 w-3" /> Publicado
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3 w-3" /> Rascunho
                        </>
                      )}
                    </button>
                  </div>

                  <h3
                    onClick={() => setConteudoLendo(item)}
                    className="font-bold text-slate-900 text-base leading-snug cursor-pointer hover:text-[#5A3E2D] transition-colors"
                  >
                    {item.titulo}
                  </h3>

                  <p className="text-xs text-slate-500 mt-1.5 line-clamp-3">
                    {item.resumo}
                  </p>
                </div>
              </div>

              {/* Ações do Card */}
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  onClick={() => setConteudoLendo(item)}
                  className="text-xs font-semibold text-[#5A3E2D] hover:text-[#3D281C] flex items-center gap-1"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Ler completo
                </button>

                <div className="flex items-center gap-1">
                  <a
                    href={linkCompartilharWhatsApp(item)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold rounded-lg border border-emerald-200 transition-colors"
                    title="Enviar orientação no WhatsApp"
                  >
                    <Share2 className="h-3 w-3" />
                    WhatsApp
                  </a>

                  <button
                    onClick={() => abrirModalEditar(item)}
                    className="p-1.5 text-slate-400 hover:text-[#5A3E2D] rounded-md transition-colors"
                    title="Editar conteúdo"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>

                  <button
                    onClick={() => handleExcluir(item.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md transition-colors"
                    title="Excluir conteúdo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL: Criar / Editar Conteúdo */}
      {modalAberto && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-5 sm:p-6 shadow-xl border border-slate-200 max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#5A3E2D]" />
                {editandoId ? 'Editar Conteúdo Informativo' : 'Novo Conteúdo Informativo'}
              </h3>
              <button onClick={fecharModal} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSalvar} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Título *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Cuidados após clareamento dental"
                    value={titulo}
                    onChange={(e) => setTitulo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Categoria</label>
                  <select
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  >
                    {CATEGORIAS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Resumo curto (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="Frase curta que aparece no cartão antes de abrir..."
                  value={resumo}
                  onChange={(e) => setResumo(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Texto Completo / Orientações *
                </label>
                <textarea
                  rows="7"
                  required
                  placeholder="Escreva aqui as instruções passo a passo para o paciente..."
                  value={corpo}
                  onChange={(e) => setCorpo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              {/* Mídia: Foto ou Vídeo do Trabalho */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Foto ou Vídeo do Trabalho (Opcional)
                </label>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,video/*"
                      onChange={handleUploadImagem}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingImg}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg border border-slate-300 transition-colors"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingImg ? 'Enviando arquivo...' : 'Selecionar Foto ou Vídeo'}
                    </button>

                    {imagemUrl && (
                      <div className="flex items-center gap-2 text-xs text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Mídia anexada</span>
                        <button
                          type="button"
                          onClick={() => setImagemUrl('')}
                          className="text-rose-600 hover:underline ml-1"
                        >
                          Remover
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Preview da Mídia Anexada */}
                  {imagemUrl && (
                    <div className="p-2 bg-slate-50 rounded-2xl border border-slate-200 inline-block max-w-full">
                      {(imagemUrl.includes('.mp4') || imagemUrl.includes('.mov') || imagemUrl.includes('.webm') || categoria.includes('Vídeo')) ? (
                        <video
                          src={imagemUrl}
                          controls
                          className="max-h-40 rounded-xl"
                        />
                      ) : (
                        <img
                          src={imagemUrl}
                          alt="Prévia"
                          className="max-h-40 rounded-xl object-contain"
                        />
                      )}
                    </div>
                  )}

                  {categoria.includes('Trabalhos') || categoria.includes('Casos') || categoria.includes('Vídeos') ? (
                    <p className="text-[11px] text-[#8C5C4A] font-semibold bg-[#FAF5F0] p-2 rounded-xl border border-[#EADBCE]">
                      ⭐ Este item será exibido na Galeria de Trabalhos da página "Quem Sou Eu" no app dos pacientes.
                    </p>
                  ) : null}
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={publicado}
                  onChange={(e) => setPublicado(e.target.checked)}
                  className="rounded text-[#5A3E2D] focus:ring-[#A38F7A]"
                />
                <span className="text-xs font-medium text-slate-700">
                  Publicar imediatamente (visível para os pacientes)
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={fecharModal}
                  className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvando || uploadingImg}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#5A3E2D] hover:bg-[#473022] rounded-lg transition-colors shadow-xs disabled:opacity-50"
                >
                  {salvando ? 'Salvando...' : editandoId ? 'Salvar Alterações' : 'Publicar Conteúdo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Leitura Completa do Conteúdo */}
      {conteudoLendo && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in-95">
            {conteudoLendo.imagem_url && (
              <div className="h-52 bg-slate-100 overflow-hidden">
                <img
                  src={conteudoLendo.imagem_url}
                  alt={conteudoLendo.titulo}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                      corCategoria[conteudoLendo.categoria] || 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {conteudoLendo.categoria}
                  </span>
                  <h2 className="text-xl font-bold text-slate-900 mt-2">{conteudoLendo.titulo}</h2>
                </div>
                <button
                  onClick={() => setConteudoLendo(null)}
                  className="text-slate-400 hover:text-slate-600 p-1"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>

              <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line border-t border-slate-100 pt-4">
                {conteudoLendo.corpo}
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <a
                  href={linkCompartilharWhatsApp(conteudoLendo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition-colors shadow-xs"
                >
                  <Share2 className="h-4 w-4" />
                  Enviar Orientação no WhatsApp
                </a>

                <button
                  onClick={() => setConteudoLendo(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
