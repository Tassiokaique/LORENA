import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { secureStorage } from '../lib/secureStorage';
import { 
  obterUrlSegura, 
  resolverMidiasSeguras, 
  extrairCaminhoStorage 
} from '../lib/storageService';
import {
  uploadArquivoSeguro,
  detectarTipoMidia,
  MEDIA_LIMITS,
} from '../lib/mediaUploadService';
import { getLocalDateISO } from '../lib/formatters';
import { notifyWarning, notifyError, confirmAction } from '../lib/feedback';
import { 
  Camera, 
  Video, 
  Upload, 
  Trash2, 
  Eye, 
  Sparkles, 
  X, 
  RefreshCw, 
  Plus, 
  Calendar, 
  FileText,
  Columns,
  Play,
  Image as ImageIcon
} from 'lucide-react';

export default function ProntuarioVisual({ paciente }) {
  const [midias, setMidias] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalUploadAberto, setModalUploadAberto] = useState(false);
  const [midiaSelecionada, setMidiaSelecionada] = useState(null);
  const [modoComparador, setModoComparador] = useState(false);
  const [filtro, setFiltro] = useState('todas');

  // Form states
  const [arquivo, setArquivo] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [titulo, setTitulo] = useState('');
  const [categoria, setCategoria] = useState('Antes');
  const [dataRegistro, setDataRegistro] = useState(() => getLocalDateISO());
  const [observacao, setObservacao] = useState('');
  const [uploading, setUploading] = useState(false);

  // Refs para acionar os inputs de arquivo
  const inputCameraFotoRef = useRef(null);
  const inputCameraVideoRef = useRef(null);
  const inputGaleriaRef = useRef(null);

  // Estados do comparador Antes vs Depois
  const [fotoAntesId, setFotoAntesId] = useState('');
  const [fotoDepoisId, setFotoDepoisId] = useState('');

  const carregarMidias = useCallback(async () => {
    if (!paciente?.id) return;
    setLoading(true);

    const cacheKey = `odontomanager_midias_${paciente.id}`;
    try {
      const dataMidias = secureStorage.getItem(cacheKey);
      if (dataMidias && Array.isArray(dataMidias)) setMidias(dataMidias);
    } catch (e) {
      console.warn('Erro ao ler cache de mídias:', e);
    }

    if (!isSupabaseConfigured || !navigator.onLine || String(paciente.id).startsWith('offline-')) {
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('prontuario_midias')
        .select('*')
        .eq('paciente_id', paciente.id)
        .order('data_registro', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (data) {
        // Resolve URLs assinadas temporárias para proteção do sigilo médico
        const midiasProtegidas = await resolverMidiasSeguras(data);
        setMidias(midiasProtegidas);
        secureStorage.setItem(cacheKey, midiasProtegidas);
      }
    } catch (err) {
      console.error('Erro ao buscar mídias do prontuário:', err);
    } finally {
      setLoading(false);
    }
  }, [paciente]);

  useEffect(() => {
    carregarMidias();
  }, [carregarMidias]);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  function processarArquivoSelecionado(file) {
    if (!file) return;

    if (file.size > MEDIA_LIMITS.PRONTUARIO_MAX_BYTES) {
      notifyWarning('O arquivo selecionado é maior que 35MB. Escolha fotos ou vídeos mais curtos.');
      return;
    }

    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }

    setArquivo(file);
    setPreviewUrl(URL.createObjectURL(file));

    if (!titulo) {
      const agora = new Date();
      const horaStr = `${String(agora.getHours()).padStart(2, '0')}h${String(agora.getMinutes()).padStart(2, '0')}`;
      const prefixo = detectarTipoMidia(file) === 'video' ? 'Vídeo' : 'Foto';
      setTitulo(`${prefixo} - ${horaStr}`);
    }
  }

  function handleFileChange(e) {
    const file = e.target.files[0];
    processarArquivoSelecionado(file);
    // Limpa o valor para permitir selecionar o mesmo arquivo novamente se quiser
    e.target.value = '';
  }

  async function handleSalvarMidia(e) {
    e.preventDefault();
    if (!arquivo || !paciente?.id) return;

    setUploading(true);
    const tipo = detectarTipoMidia(arquivo);

    try {
      let urlFinal = '';

      if (isSupabaseConfigured && navigator.onLine && !String(paciente.id).startsWith('offline-')) {
        const uploadRes = await uploadArquivoSeguro({
          file: arquivo,
          pasta: String(paciente.id),
          maxBytes: MEDIA_LIMITS.PRONTUARIO_MAX_BYTES,
          allowOfflineFallback: false,
        });

        if (uploadRes.erro || !uploadRes.caminho) {
          throw new Error(uploadRes.erro || 'Falha ao enviar arquivo para o armazenamento.');
        }

        // Persiste apenas o caminho canônico no bucket privado (nunca URL assinada temporária)
        const caminhoPersistido = uploadRes.caminho;
        const urlExibicao = uploadRes.urlTemporaria || (await obterUrlSegura(caminhoPersistido)) || caminhoPersistido;

        const { data: insertedData, error: dbError } = await supabase
          .from('prontuario_midias')
          .insert([
            {
              paciente_id: paciente.id,
              tipo,
              categoria,
              titulo: titulo.trim(),
              url: caminhoPersistido,
              data_registro: dataRegistro,
              observacao: observacao.trim(),
            },
          ])
          .select();

        if (dbError) throw dbError;

        if (insertedData && insertedData[0]) {
          const itemExibicao = { ...insertedData[0], url: urlExibicao };
          const novas = [itemExibicao, ...midias];
          setMidias(novas);
          secureStorage.setItem(`odontomanager_midias_${paciente.id}`, novas);
        }
      } else {
        const reader = new FileReader();
        reader.readAsDataURL(arquivo);
        await new Promise((resolve) => {
          reader.onload = () => {
            urlFinal = reader.result;
            resolve();
          };
        });

        const localMidia = {
          id: `offline-${Date.now()}`,
          paciente_id: paciente.id,
          tipo,
          categoria,
          titulo: titulo.trim(),
          url: urlFinal,
          data_registro: dataRegistro,
          observacao: observacao.trim(),
          created_at: new Date().toISOString(),
        };

        const novas = [localMidia, ...midias];
        setMidias(novas);
        secureStorage.setItem(`odontomanager_midias_${paciente.id}`, novas);
      }

      fecharModalUpload();
    } catch (err) {
      console.error('Erro ao salvar mídia:', err);
      notifyError('Erro no envio: ' + (err.message || 'Verifique as permissões de upload.'));
    } finally {
      setUploading(false);
    }
  }

  function fecharModalUpload() {
    setModalUploadAberto(false);
    setArquivo(null);
    setPreviewUrl('');
    setTitulo('');
    setCategoria('Antes');
    setObservacao('');
  }

  async function handleExcluirMidia(midia) {
    const ok = await confirmAction({
      title: 'Excluir Mídia do Prontuário',
      message: 'Deseja excluir esta mídia do prontuário?',
      confirmLabel: 'Excluir',
      variant: 'danger',
    });
    if (!ok) return;

    const novas = midias.filter((m) => m.id !== midia.id);
    setMidias(novas);
    secureStorage.setItem(`odontomanager_midias_${paciente.id}`, novas);

    if (midiaSelecionada?.id === midia.id) setMidiaSelecionada(null);

    if (!String(midia.id).startsWith('offline-') && isSupabaseConfigured && navigator.onLine) {
      try {
        await supabase.from('prontuario_midias').delete().eq('id', midia.id);
        const caminhoStorage = extrairCaminhoStorage(midia.url);
        if (caminhoStorage) {
          await supabase.storage.from('prontuarios').remove([caminhoStorage]);
        }
      } catch (err) {
        console.warn('Erro ao excluir no banco/storage:', err);
      }
    }
  }

  const midiasFiltradas = midias.filter((m) => {
    if (filtro === 'todas') return true;
    if (filtro === 'video') return m.tipo === 'video';
    return m.categoria === filtro;
  });

  const listaAntes = midias.filter((m) => m.categoria === 'Antes' && m.tipo === 'foto');
  const listaDepois = midias.filter((m) => m.categoria === 'Depois' && m.tipo === 'foto');

  const fotoAntes = listaAntes.find((f) => f.id === fotoAntesId) || listaAntes[0];
  const fotoDepois = listaDepois.find((f) => f.id === fotoDepoisId) || listaDepois[0];

  return (
    <div className="space-y-4">
      {/* Inputs invisíveis nativos para acionar câmera ou galeria */}
      <input
        ref={inputCameraFotoRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={inputCameraVideoRef}
        type="file"
        accept="video/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={inputGaleriaRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Barra de Ações: Filtros, Comparador e Botão Novo Upload */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        {/* Filtros em Pílulas */}
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'todas', label: 'Todas' },
            { id: 'Antes', label: 'Antes' },
            { id: 'Evolução', label: 'Evolução' },
            { id: 'Depois', label: 'Depois' },
            { id: 'Raio-X', label: 'Raio-X' },
            { id: 'video', label: 'Vídeos' },
          ].map((cat) => (
            <button
              key={cat.id}
              onClick={() => { setFiltro(cat.id); setModoComparador(false); }}
              className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-colors ${
                filtro === cat.id && !modoComparador
                  ? 'bg-[#5A3E2D] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {cat.label}
            </button>
          ))}

          <button
            onClick={() => setModoComparador(!modoComparador)}
            className={`px-2.5 py-1 text-xs rounded-lg font-semibold flex items-center gap-1.5 transition-colors ${
              modoComparador
                ? 'bg-[#473022] text-white shadow-xs'
                : 'bg-[#FAF5F0] text-[#5A3E2D] hover:bg-[#F3E8DE] border border-[#D8C4B2]'
            }`}
          >
            <Columns className="h-3.5 w-3.5" />
            Comparar Antes x Depois
          </button>
        </div>

        {/* Botões de Ação Rápida */}
        <div className="flex items-center gap-1.5">
          {/* Botão Câmera Direta */}
          <button
            onClick={() => {
              setModalUploadAberto(true);
              inputCameraFotoRef.current?.click();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors shadow-sm"
          >
            <Camera className="h-3.5 w-3.5" />
            Tirar Foto Agora
          </button>

          {/* Botão Upload Geral */}
          <button
            onClick={() => setModalUploadAberto(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#5A3E2D] hover:bg-[#473022] text-white text-xs font-semibold rounded-lg transition-colors shadow-sm"
          >
            <Upload className="h-3.5 w-3.5" />
            Galeria / Vídeo
          </button>
        </div>
      </div>

      {/* MODO COMPARADOR ANTES X DEPOIS */}
      {modoComparador && (
        <div className="bg-slate-900 rounded-2xl p-4 text-white space-y-4 animate-in fade-in">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <h4 className="text-sm font-bold flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400" />
              Comparador Clínico: Antes vs Depois
            </h4>
            <button
              onClick={() => setModoComparador(false)}
              className="text-slate-400 hover:text-white text-xs"
            >
              Fechar comparador
            </button>
          </div>

          {listaAntes.length === 0 || listaDepois.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Para comparar, cadastre pelo menos 1 foto classificada como <strong>"Antes"</strong> e 1 foto como <strong>"Depois"</strong>.
            </div>
          ) : (
            <div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-blue-400 uppercase tracking-wider">Foto do Início (Antes)</span>
                    <select
                      value={fotoAntes?.id || ''}
                      onChange={(e) => setFotoAntesId(e.target.value)}
                      className="bg-slate-800 border border-slate-700 text-xs text-white rounded-lg px-2 py-1 focus:outline-none"
                    >
                      {listaAntes.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.titulo || f.data_registro}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="aspect-square bg-black rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
                    {fotoAntes && (
                      <img src={fotoAntes.url} alt="Antes" className="w-full h-full object-contain" />
                    )}
                  </div>
                  {fotoAntes && (
                    <p className="text-[11px] text-slate-400 text-center">
                      {fotoAntes.titulo} • {fotoAntes.data_registro?.split('-').reverse().join('/')}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Resultado (Depois)</span>
                    <select
                      value={fotoDepois?.id || ''}
                      onChange={(e) => setFotoDepoisId(e.target.value)}
                      className="bg-slate-800 border border-slate-700 text-xs text-white rounded-lg px-2 py-1 focus:outline-none"
                    >
                      {listaDepois.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.titulo || f.data_registro}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="aspect-square bg-black rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
                    {fotoDepois && (
                      <img src={fotoDepois.url} alt="Depois" className="w-full h-full object-contain" />
                    )}
                  </div>
                  {fotoDepois && (
                    <p className="text-[11px] text-slate-400 text-center">
                      {fotoDepois.titulo} • {fotoDepois.data_registro?.split('-').reverse().join('/')}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* GALERIA DE MÍDIAS */}
      {loading ? (
        <div className="py-12 text-center text-xs text-slate-400">
          <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-[#5A3E2D]" />
          Carregando fotos e vídeos...
        </div>
      ) : midiasFiltradas.length === 0 ? (
        <div className="py-10 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
          <Camera className="h-8 w-8 mx-auto text-slate-300 mb-2" />
          <p className="text-xs font-semibold text-slate-600">Nenhuma foto ou vídeo cadastrado</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Clique em "Tirar Foto Agora" no celular para documentar o caso deste paciente.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {midiasFiltradas.map((midia) => (
            <div
              key={midia.id}
              className="group relative bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col"
            >
              <div 
                className="aspect-square bg-slate-100 relative cursor-pointer overflow-hidden flex items-center justify-center"
                onClick={() => setMidiaSelecionada(midia)}
              >
                {midia.tipo === 'video' ? (
                  <div className="relative w-full h-full bg-slate-900 flex items-center justify-center">
                    <video src={midia.url} className="w-full h-full object-cover opacity-70" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-10 h-10 rounded-full bg-white/90 text-[#5A3E2D] flex items-center justify-center shadow-md">
                        <Play className="h-5 w-5 fill-[#5A3E2D] ml-0.5" />
                      </div>
                    </div>
                  </div>
                ) : (
                  <img
                    src={midia.url}
                    alt={midia.titulo || 'Foto'}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    loading="lazy"
                  />
                )}

                <span className={`absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs ${
                  midia.categoria === 'Antes'
                    ? 'bg-blue-600 text-white'
                    : midia.categoria === 'Depois'
                    ? 'bg-emerald-600 text-white'
                    : midia.categoria === 'Raio-X'
                    ? 'bg-purple-600 text-white'
                    : 'bg-slate-800 text-white'
                }`}>
                  {midia.categoria}
                </span>

                {midia.tipo === 'video' && (
                  <span className="absolute top-2 right-2 bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 shadow-xs">
                    <Video className="h-3 w-3" />
                  </span>
                )}
              </div>

              <div className="p-2.5 flex-1 flex flex-col justify-between text-xs">
                <div>
                  <h5 className="font-semibold text-slate-800 truncate" title={midia.titulo}>
                    {midia.titulo || 'Sem título'}
                  </h5>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {midia.data_registro?.split('-').reverse().join('/')}
                  </p>
                  {midia.observacao && (
                    <p className="text-[11px] text-slate-500 mt-1 line-clamp-1 italic" title={midia.observacao}>
                      "{midia.observacao}"
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 mt-2 border-t border-slate-100">
                  <button
                    onClick={() => setMidiaSelecionada(midia)}
                    className="text-[#5A3E2D] hover:text-[#3D281C] text-[11px] font-medium flex items-center gap-1"
                  >
                    <Eye className="h-3 w-3" />
                    Ampliar
                  </button>
                  <button
                    onClick={() => handleExcluirMidia(midia)}
                    className="text-slate-400 hover:text-rose-600 p-1 rounded"
                    title="Excluir mídia"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL DE UPLOAD DE FOTO OU VÍDEO */}
      {modalUploadAberto && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <Camera className="h-4 w-4 text-emerald-600" />
                Registrar no Prontuário
              </h3>
              <button onClick={fecharModalUpload} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarMidia} className="space-y-3">
              {/* Botões para Captura Rápida (Câmera x Galeria) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Origem da Mídia *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => inputCameraFotoRef.current?.click()}
                    className="p-2.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-xl flex flex-col items-center justify-center text-center transition-colors"
                  >
                    <Camera className="h-5 w-5 mb-1 text-emerald-600" />
                    <span className="text-[11px] font-bold">Tirar Foto</span>
                    <span className="text-[9px] text-emerald-600">Câmera na hora</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => inputCameraVideoRef.current?.click()}
                    className="p-2.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 rounded-xl flex flex-col items-center justify-center text-center transition-colors"
                  >
                    <Video className="h-5 w-5 mb-1 text-amber-600" />
                    <span className="text-[11px] font-bold">Gravar Vídeo</span>
                    <span className="text-[9px] text-amber-600">Vídeo curto</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => inputGaleriaRef.current?.click()}
                    className="p-2.5 bg-[#FAF5F0] hover:bg-[#F3E8DE] border border-[#D8C4B2] text-[#473022] rounded-xl flex flex-col items-center justify-center text-center transition-colors"
                  >
                    <ImageIcon className="h-5 w-5 mb-1 text-[#5A3E2D]" />
                    <span className="text-[11px] font-bold">Galeria</span>
                    <span className="text-[9px] text-[#5A3E2D]">Do aparelho</span>
                  </button>
                </div>
              </div>

              {/* Preview da foto/vídeo capturado */}
              {previewUrl && (
                <div className="relative h-40 bg-slate-100 rounded-xl overflow-hidden border border-slate-200 flex items-center justify-center">
                  {arquivo?.type.startsWith('video') ? (
                    <video src={previewUrl} controls className="h-full w-full object-contain" />
                  ) : (
                    <img src={previewUrl} alt="Preview" className="h-full w-full object-contain" />
                  )}
                  <span className="absolute top-2 right-2 bg-emerald-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs">
                    Arquivo pronto
                  </span>
                </div>
              )}

              {/* Título e Categoria */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Título</label>
                  <input
                    type="text"
                    placeholder="Ex: Arcada Superior, Dente 11"
                    value={titulo}
                    onChange={(e) => setTitulo(e.target.value)}
                    required
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Classificação</label>
                  <select
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                  >
                    <option value="Antes">Antes (Início)</option>
                    <option value="Evolução">Evolução (Durante)</option>
                    <option value="Depois">Depois (Final)</option>
                    <option value="Raio-X">Raio-X / Exame</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
              </div>

              {/* Data do Registro */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Data</label>
                <input
                  type="date"
                  value={dataRegistro}
                  onChange={(e) => setDataRegistro(e.target.value)}
                  required
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              {/* Observação Clínica */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observação Clínica (Opcional)</label>
                <textarea
                  rows="2"
                  placeholder="Ex: Moldagem inicial com alginato, cor A2..."
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={fecharModalUpload}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={uploading || !arquivo}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#5A3E2D] hover:bg-[#473022] rounded-lg transition-colors shadow-xs disabled:opacity-50"
                >
                  {uploading ? 'Salvando na Nuvem...' : 'Salvar no Prontuário'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LIGHTBOX / VISUALIZADOR EM TELA CHEIA */}
      {midiaSelecionada && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="max-w-4xl w-full max-h-[90vh] flex flex-col justify-between">
            <div className="flex items-center justify-between text-white pb-3">
              <div>
                <span className="text-xs uppercase font-bold tracking-wider text-[#DFB96E]">
                  {midiaSelecionada.categoria}
                </span>
                <h4 className="text-base font-bold">{midiaSelecionada.titulo}</h4>
                <p className="text-xs text-slate-400">
                  {midiaSelecionada.data_registro?.split('-').reverse().join('/')}
                </p>
              </div>
              <button
                onClick={() => setMidiaSelecionada(null)}
                className="p-2 text-white hover:text-slate-300 rounded-full"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="flex-1 my-2 flex items-center justify-center max-h-[70vh] overflow-hidden">
              {midiaSelecionada.tipo === 'video' ? (
                <video
                  src={midiaSelecionada.url}
                  controls
                  autoPlay
                  className="max-h-[70vh] max-w-full rounded-lg"
                />
              ) : (
                <img
                  src={midiaSelecionada.url}
                  alt={midiaSelecionada.titulo}
                  className="max-h-[70vh] max-w-full object-contain rounded-lg"
                />
              )}
            </div>

            {midiaSelecionada.observacao && (
              <div className="p-3 bg-white/10 rounded-xl text-white text-xs mt-2 backdrop-blur-xs">
                <span className="font-semibold text-[#DFB96E]">Anotação Clínica: </span>
                {midiaSelecionada.observacao}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
