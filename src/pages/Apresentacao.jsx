import React, { useState, useEffect, useRef } from 'react';
import Logo3D from '../components/Logo3D';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { CLINIC_WHATSAPP_DEFAULT, STORAGE_KEYS } from '../lib/constants';
import { secureStorage } from '../lib/secureStorage';
import { notifyWarning, notifyError, confirmAction } from '../lib/feedback';
import { uploadArquivoSeguro } from '../lib/mediaUploadService';
import { obterUrlSegura, extrairCaminhoStorage } from '../lib/storageService';
import { 
  Sparkles, 
  Award, 
  Heart, 
  ShieldCheck, 
  MessageCircle, 
  Calendar, 
  MapPin, 
  CheckCircle2,
  Clock, 
  Lock, 
  GraduationCap, 
  FileCheck, 
  Stethoscope,
  Camera,
  Play,
  Video,
  X,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Edit3,
  Trash2,
  Plus,
  Upload,
  Image as ImageIcon,
  AlertCircle,
  Save,
  Check
} from 'lucide-react';

// Perfil inicial padrão da Dra. Lorena Dourado
const PERFIL_PADRAO = {
  nome: 'Dra. Lorena Dourado',
  titulo: 'Cirurgiã-Dentista',
  subtitulo: 'Odontologia Preventiva e Reabilitadora',
  foto_url: '/dra-lorena.jpg',
  bio: 'Dedicada a transformar sorrisos com precisão técnica, sensibilidade estética e um atendimento verdadeiramente acolhedor. Meu compromisso é aliar a saúde integral da sua boca ao bem-estar e à confiança de sorrir sem receios.',
  citacao: 'Acredito em uma odontologia que cuida antes de precisar remediar. Cada paciente é único, e cada sorriso merece um plano de tratamento feito sob medida com dedicação e carinho.',
  whatsapp: CLINIC_WHATSAPP_DEFAULT,
  cro: 'Habilitação legal ativa perante o Conselho Regional de Odontologia, seguindo todas as normas de biossegurança.'
};

// Trabalhos de demonstração iniciais (100% locais em public/demo/ para funcionamento offline e sem dependência externa)
const TRABALHOS_INICIAIS = [
  {
    id: 'demo-1',
    titulo: 'Estratificação em Resina Biomimética',
    categoria: 'Casos Clínicos',
    tipo: 'foto',
    resumo: 'Fechamento de diastema e reanatomização estética com preservação biológica.',
    corpo: 'Caso clínico planejado digitalmente para devolver harmonia, proporção áurea e textura natural sem desgaste dental invasivo.',
    imagem_url: '/demo/resina-biomimetica.svg',
    data: 'Novembro 2026'
  },
  {
    id: 'demo-2',
    titulo: 'Protocolo de Clareamento de Consultório',
    categoria: 'Meus Trabalhos',
    tipo: 'foto',
    resumo: 'Remoção de pigmentações profundas com controle de sensibilidade.',
    corpo: 'Tratamento com aplicação de gel clareador de alta tecnologia e barreira gengival fotoativada, garantindo conforto e brilho uniforme.',
    imagem_url: '/demo/clareamento-consultorio.svg',
    data: 'Novembro 2026'
  },
  {
    id: 'demo-3',
    titulo: 'Cuidados e Precisão em Cada Detalhe',
    categoria: 'Procedimentos',
    tipo: 'foto',
    resumo: 'Registro do atendimento acolhedor e biossegurança rigorosa.',
    corpo: 'Acompanhe os pilares da rotina clínica: conforto anestésico, biossegurança e atenção humanizada em cada atendimento.',
    imagem_url: '/demo/cuidado-clinico.svg',
    data: 'Outubro 2026'
  }
];

export default function Apresentacao({
  onAgendarClick,
  whatsappClinica,
  onAcessarPainelClinico,
  isAdmin = false
}) {
  // Estado do Perfil Oficial
  const [perfil, setPerfil] = useState(() => {
    try {
      const saved = secureStorage.getItem(STORAGE_KEYS.PERFIL_DRA_LORENA);
      if (saved) return saved;
    } catch (e) {}
    return { ...PERFIL_PADRAO, whatsapp: whatsappClinica || PERFIL_PADRAO.whatsapp };
  });

  // Estado dos Trabalhos do Portfólio
  const [trabalhos, setTrabalhos] = useState(TRABALHOS_INICIAIS);
  const [filtroMidia, setFiltroMidia] = useState('todos');
  const [itemVisualizando, setItemVisualizando] = useState(null);
  
  // Se for admin, o portfólio já inicia expandido para facilitar gestão imediata
  const [portfolioAberto, setPortfolioAberto] = useState(isAdmin);

  // Estados dos Modais Administrativos
  const [modalEditarPerfilAberto, setModalEditarPerfilAberto] = useState(false);
  const [editPerfilNome, setEditPerfilNome] = useState(perfil.nome);
  const [editPerfilTitulo, setEditPerfilTitulo] = useState(perfil.titulo);
  const [editPerfilSubtitulo, setEditPerfilSubtitulo] = useState(perfil.subtitulo);
  const [editPerfilBio, setEditPerfilBio] = useState(perfil.bio);
  const [editPerfilCitacao, setEditPerfilCitacao] = useState(perfil.citacao);
  const [editPerfilFotoUrl, setEditPerfilFotoUrl] = useState(perfil.foto_url);
  const [editPerfilWhatsapp, setEditPerfilWhatsapp] = useState(perfil.whatsapp);
  const [salvandoPerfil, setSalvandoPerfil] = useState(false);

  // Modal para Adicionar / Editar Item do Portfólio
  const [modalPortfolioAberto, setModalPortfolioAberto] = useState(false);
  const [editandoItemId, setEditandoItemId] = useState(null); // null = criar novo
  const [novoTitulo, setNovoTitulo] = useState('');
  const [novaCategoria, setNovaCategoria] = useState('Meus Trabalhos');
  const [novoTipo, setNovoTipo] = useState('foto'); // 'foto' | 'video'
  const [novaMidiaUrl, setNovaMidiaUrl] = useState('');
  const [novoResumo, setNovoResumo] = useState('');
  const [novoCorpo, setNovoCorpo] = useState('');
  const [novaData, setNovaData] = useState('Novembro 2026');
  const [salvandoTrabalho, setSalvandoTrabalho] = useState(false);
  const [uploadingArquivo, setUploadingArquivo] = useState(false);

  // Notificação Toast
  const [toastMsg, setToastMsg] = useState('');

  const fileInputRef = useRef(null);
  const perfilFileInputRef = useRef(null);

  function mostrarToast(msg) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 4000);
  }

  // Carrega trabalhos do portfólio e perfil sincronizado do Supabase
  useEffect(() => {
    async function carregarDados() {
      // 1. Itens demo que NÃO foram deletados pelo usuário
      let demoDisponiveis = TRABALHOS_INICIAIS;
      try {
        const deletados = secureStorage.getItem(STORAGE_KEYS.PORTFOLIO_DELETADOS, []);
        if (Array.isArray(deletados) && deletados.length > 0) {
          demoDisponiveis = TRABALHOS_INICIAIS.filter((t) => !deletados.includes(t.id));
        }
      } catch (e) {}

      // 2. Busca no Supabase
      try {
        if (isSupabaseConfigured && navigator.onLine) {
          // Trabalhos do Portfólio
          const { data, error } = await supabase
            .from('conteudos')
            .select('*')
            .eq('publicado', true)
            .in('categoria', [
              'Meus Trabalhos',
              'Casos Clínicos',
              'Procedimentos',
              'Antes & Depois',
              'Portfólio',
              'Trabalhos',
              'Meus Trabalhos (Portfólio)',
              'Meus Trabalhos (Fotos & Casos)',
              'Procedimentos (Vídeos)',
              'Casos Clínicos (Antes & Depois)'
            ])
            .order('created_at', { ascending: false });

          if (!error && data && data.length > 0) {
            const formatados = await Promise.all(
              data.map(async (item) => {
                const urlLower = (item.imagem_url || '').toLowerCase();
                const isVideo =
                  urlLower.includes('.mp4') ||
                  urlLower.includes('.mov') ||
                  urlLower.includes('.webm') ||
                  item.categoria.includes('Vídeo');
                const urlSegura = item.imagem_url
                  ? (await obterUrlSegura(item.imagem_url)) || item.imagem_url
                  : '';
                return {
                  id: item.id,
                  titulo: item.titulo,
                  categoria: item.categoria,
                  tipo: isVideo ? 'video' : 'foto',
                  resumo: item.resumo || '',
                  corpo: item.corpo || '',
                  imagem_url: urlSegura,
                  thumbnail: urlSegura,
                  data: item.created_at
                    ? new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(item.created_at))
                    : 'Novembro 2026'
                };
              })
            );
            setTrabalhos(formatados);
          } else {
            setTrabalhos(demoDisponiveis);
          }

          // Perfil da Dentista
          const { data: perfilData } = await supabase
            .from('conteudos')
            .select('*')
            .eq('categoria', 'Perfil_Quem_Sou_Eu')
            .limit(1);

          if (perfilData && perfilData[0]?.corpo) {
            try {
              const parsed = JSON.parse(perfilData[0].corpo);
              if (parsed?.foto_url) {
                parsed.foto_url = (await obterUrlSegura(parsed.foto_url)) || parsed.foto_url;
              }
              setPerfil(parsed);
              secureStorage.setItem(STORAGE_KEYS.PERFIL_DRA_LORENA, parsed);
            } catch (e) {}
          }
        } else {
          setTrabalhos(demoDisponiveis);
        }
      } catch (err) {
        console.warn('Erro ao carregar dados em Apresentacao:', err);
        setTrabalhos(demoDisponiveis);
      }
    }

    carregarDados();
  }, []);

  // Upload genérico de arquivo (bucket privado 'prontuarios' via uploadArquivoSeguro ou Base64 fallback)
  async function handleUploadMidia(e, setUrlCallback) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingArquivo(true);
    try {
      const res = await uploadArquivoSeguro({
        file,
        pasta: 'public',
        allowOfflineFallback: true,
      });

      if (res.erro) {
        notifyError(res.erro);
        return;
      }

      // Persiste caminho canônico (ou base64 offline) e exibe normalmente
      const valorFinal = res.caminho || res.base64Fallback || '';
      if (valorFinal) {
        setUrlCallback(valorFinal);
      }
    } catch (err) {
      console.warn('Erro no upload de mídia em Apresentacao:', err);
    } finally {
      setUploadingArquivo(false);
    }
  }

  // ==========================================
  // SALVAR EDIÇÃO DO PERFIL "QUEM SOU EU"
  // ==========================================
  async function handleSalvarPerfil(e) {
    e.preventDefault();
    setSalvandoPerfil(true);

    const novo = {
      ...perfil,
      nome: editPerfilNome.trim() || perfil.nome,
      titulo: editPerfilTitulo.trim() || perfil.titulo,
      subtitulo: editPerfilSubtitulo.trim() || perfil.subtitulo,
      bio: editPerfilBio.trim() || perfil.bio,
      citacao: editPerfilCitacao.trim() || perfil.citacao,
      foto_url: editPerfilFotoUrl.trim() || perfil.foto_url,
      whatsapp: editPerfilWhatsapp.replace(/\D/g, '') || perfil.whatsapp
    };

    setPerfil(novo);
    secureStorage.setItem(STORAGE_KEYS.PERFIL_DRA_LORENA, novo);

    if (isSupabaseConfigured && navigator.onLine) {
      try {
        // Atualiza WhatsApp em clinica_config
        await supabase
          .from('clinica_config')
          .update({ whatsapp_clinica: novo.whatsapp })
          .eq('id', 1);

        // Salva cópia do perfil em conteudos
        const { data: existente } = await supabase
          .from('conteudos')
          .select('id')
          .eq('categoria', 'Perfil_Quem_Sou_Eu')
          .limit(1);

        if (existente && existente.length > 0) {
          await supabase
            .from('conteudos')
            .update({
              titulo: novo.nome,
              resumo: novo.subtitulo,
              corpo: JSON.stringify(novo),
              imagem_url: novo.foto_url
            })
            .eq('id', existente[0].id);
        } else {
          await supabase
            .from('conteudos')
            .insert([{
              titulo: novo.nome,
              categoria: 'Perfil_Quem_Sou_Eu',
              resumo: novo.subtitulo,
              corpo: JSON.stringify(novo),
              imagem_url: novo.foto_url,
              publicado: true
            }]);
        }
      } catch (err) {
        console.warn('Erro ao sincronizar perfil no Supabase:', err);
      }
    }

    setSalvandoPerfil(false);
    setModalEditarPerfilAberto(false);
    mostrarToast('Perfil da Dra. Lorena atualizado com sucesso!');
  }

  // ==========================================
  // SALVAR / ADICIONAR ITEM AO PORTFÓLIO
  // ==========================================
  function abrirModalNovoPortfolio() {
    setEditandoItemId(null);
    setNovoTitulo('');
    setNovaCategoria('Meus Trabalhos');
    setNovoTipo('foto');
    setNovaMidiaUrl('');
    setNovoResumo('');
    setNovoCorpo('');
    setNovaData('Novembro 2026');
    setModalPortfolioAberto(true);
  }

  function handleEditarItemPortfolio(item) {
    setEditandoItemId(item.id);
    setNovoTitulo(item.titulo || '');
    setNovaCategoria(item.categoria || 'Meus Trabalhos');
    setNovoTipo(item.tipo || 'foto');
    setNovaMidiaUrl(item.imagem_url || '');
    setNovoResumo(item.resumo || '');
    setNovoCorpo(item.corpo || '');
    setNovaData(item.data || 'Novembro 2026');
    setModalPortfolioAberto(true);
  }

  async function handleSalvarTrabalho(e) {
    e.preventDefault();
    if (!novoTitulo.trim()) {
      notifyWarning('Por favor, informe o título do trabalho.');
      return;
    }
    if (!novaMidiaUrl.trim()) {
      notifyWarning('Por favor, anexe uma foto ou vídeo para o trabalho.');
      return;
    }

    setSalvandoTrabalho(true);

    const payload = {
      titulo: novoTitulo.trim(),
      categoria: novaCategoria,
      resumo: novoResumo.trim(),
      corpo: novoCorpo.trim(),
      imagem_url: novaMidiaUrl.trim(),
      publicado: true
    };

    try {
      if (editandoItemId) {
        // Editando item existente
        if (!String(editandoItemId).startsWith('demo-') && isSupabaseConfigured && navigator.onLine) {
          await supabase.from('conteudos').update(payload).eq('id', editandoItemId);
        }

        setTrabalhos((prev) =>
          prev.map((item) =>
            item.id === editandoItemId
              ? {
                  ...item,
                  ...payload,
                  tipo: novoTipo,
                  data: novaData
                }
              : item
          )
        );
        mostrarToast('Trabalho do portfólio atualizado!');
      } else {
        // Criando novo trabalho
        let novoId = 'local-' + Date.now();
        if (isSupabaseConfigured && navigator.onLine) {
          const { data, error } = await supabase.from('conteudos').insert([payload]).select();
          if (!error && data && data[0]) {
            novoId = data[0].id;
          }
        }

        const novoFormatado = {
          id: novoId,
          ...payload,
          tipo: novoTipo,
          data: novaData || 'Novembro 2026'
        };

        setTrabalhos((prev) => [novoFormatado, ...prev]);
        setPortfolioAberto(true);
        mostrarToast('Nova foto/vídeo adicionada ao seu portfólio com sucesso!');
      }

      setModalPortfolioAberto(false);
    } catch (err) {
      console.error('Erro ao salvar trabalho no portfólio:', err);
      notifyError('Erro ao salvar trabalho: ' + err.message);
    } finally {
      setSalvandoTrabalho(false);
    }
  }

  // ==========================================
  // APAGAR ITEM DO PORTFÓLIO
  // ==========================================
  async function handleApagarItemPortfolio(item) {
    const confirmou = await confirmAction({
      title: 'Apagar trabalho do portfólio?',
      message: `Deseja realmente apagar o trabalho "${item.titulo}" do seu portfólio? Esta ação não pode ser desfeita.`,
      confirmLabel: 'Apagar',
      variant: 'danger',
    });
    if (!confirmou) return;

    try {
      if (!String(item.id).startsWith('demo-') && !String(item.id).startsWith('local-')) {
        if (isSupabaseConfigured && navigator.onLine) {
          await supabase.from('conteudos').delete().eq('id', item.id);
        }
      }

      // Se for item de demonstração inicial, registra nos excluídos para nunca mais reaparecer
      if (String(item.id).startsWith('demo-')) {
        try {
          const atual = secureStorage.getItem(STORAGE_KEYS.PORTFOLIO_DELETADOS, []);
          const deletados = Array.isArray(atual) ? [...atual] : [];
          if (!deletados.includes(item.id)) {
            deletados.push(item.id);
            secureStorage.setItem(STORAGE_KEYS.PORTFOLIO_DELETADOS, deletados);
          }
        } catch (e) {}
      }

      setTrabalhos((prev) => prev.filter((t) => t.id !== item.id));
      mostrarToast(`"${item.titulo}" foi removido do portfólio.`);
    } catch (err) {
      console.error('Erro ao excluir trabalho:', err);
      notifyError('Erro ao excluir item: ' + err.message);
    }
  }

  function abrirModalEditarPerfil() {
    setEditPerfilNome(perfil.nome);
    setEditPerfilTitulo(perfil.titulo);
    setEditPerfilSubtitulo(perfil.subtitulo);
    setEditPerfilBio(perfil.bio);
    setEditPerfilCitacao(perfil.citacao);
    setEditPerfilFotoUrl(perfil.foto_url);
    setEditPerfilWhatsapp(perfil.whatsapp);
    setModalEditarPerfilAberto(true);
  }

  function getWhatsAppLink() {
    const tel = perfil.whatsapp || whatsappClinica || CLINIC_WHATSAPP_DEFAULT;
    const limpo = tel.replace(/\D/g, '');
    const num = limpo.length <= 11 ? `55${limpo}` : limpo;
    const texto = encodeURIComponent('Olá Dra. Lorena! Vi sua apresentação no aplicativo e gostaria de agendar uma consulta.');
    return `https://wa.me/${num}?text=${texto}`;
  }

  const trabalhosFiltrados = trabalhos.filter((t) => {
    if (filtroMidia === 'fotos') return t.tipo === 'foto';
    if (filtroMidia === 'videos') return t.tipo === 'video';
    return true;
  });

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-300 font-sans relative">
      
      {/* Toast Flutuante de Sucesso */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#24150D] text-[#FAF5F0] border border-[#E2C17C] px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="p-1.5 rounded-full bg-emerald-500/20 text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <span className="text-xs sm:text-sm font-bold">{toastMsg}</span>
        </div>
      )}

      {/* ========================================================
          BARRA DE GESTÃO ADMINISTRATIVA (QUANDO isAdmin === true)
         ======================================================== */}
      {isAdmin && (
        <div className="bg-gradient-to-r from-[#2B1910] via-[#382015] to-[#1A0F09] text-[#FAF5F0] p-4 sm:p-5 rounded-3xl border border-[#E2C17C]/40 shadow-xl flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F6D38B] to-[#C99C48] text-[#24150D] flex items-center justify-center flex-shrink-0 shadow-md">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#E2C17C]">
                <Sparkles className="h-3 w-3" />
                Painel da Dentista · Gestão Completa
              </div>
              <h3 className="text-sm sm:text-base font-extrabold text-[#FAF5F0]">
                Editar "Quem Sou Eu" & Portfólio de Trabalhos
              </h3>
              <p className="text-xs text-[#D8C4B2] mt-0.5">
                Altere sua apresentação, edite textos, adicione ou apague fotos e vídeos do portfólio.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
            <button
              onClick={abrirModalEditarPerfil}
              className="flex-1 md:flex-none px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-[#E2C17C]/30 text-[#FAF5F0] text-xs font-bold transition-all flex items-center justify-center gap-2"
            >
              <Edit3 className="h-4 w-4 text-[#E2C17C]" />
              <span>Editar Perfil & Bio</span>
            </button>

            <button
              onClick={abrirModalNovoPortfolio}
              className="flex-1 md:flex-none px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] text-xs font-extrabold shadow-md hover:brightness-105 active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>+ Adicionar Foto/Vídeo</span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================
          1. CARD PRINCIPAL / HERO COM FOTO PROFISSIONAL
         ======================================================== */}
      <div className="bg-white rounded-3xl border border-[#EADBCE] shadow-sm overflow-hidden p-6 sm:p-10 relative">
        {isAdmin && (
          <button
            onClick={abrirModalEditarPerfil}
            title="Editar informações do perfil"
            className="absolute top-4 right-4 z-20 px-3 py-1.5 rounded-xl bg-[#FAF5F0] hover:bg-[#F3ECE2] border border-[#EADBCE] text-[#5A3E2D] text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all"
          >
            <Edit3 className="h-3.5 w-3.5 text-[#8C5C4A]" />
            <span>Editar</span>
          </button>
        )}

        <div className="flex flex-col md:flex-row items-center gap-8">
          {/* Foto Profissional da Dra. Lorena */}
          <div className="relative flex-shrink-0 group">
            <div className="w-56 h-72 sm:w-64 sm:h-80 rounded-3xl overflow-hidden shadow-xl border-4 border-[#F5EFE6] ring-1 ring-[#D8C4B2]/40 relative bg-[#F5EFE6]">
              <img
                src={perfil.foto_url || '/dra-lorena.jpg'}
                alt={perfil.nome}
                className="w-full h-full object-cover object-top hover:scale-105 transition-transform duration-500"
              />
            </div>
            {/* Selo Monograma 3D Oficial no Canto */}
            <div className="absolute -bottom-4 -right-4 drop-shadow-xl z-20">
              <Logo3D size="md" withBadge={true} interactive={true} />
            </div>
          </div>

          {/* Textos de Apresentação */}
          <div className="space-y-4 text-center md:text-left flex-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FAF5F0] border border-[#EADBCE] text-[#5A3E2D] text-xs font-bold tracking-wider uppercase">
              <Sparkles className="h-3.5 w-3.5 text-[#A38F7A]" />
              {perfil.titulo || 'Cirurgiã-Dentista'}
            </div>

            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#5A3E2D] tracking-tight">
                {perfil.nome || 'Dra. Lorena Dourado'}
              </h1>
              <p className="text-xs sm:text-sm font-semibold text-[#8C5C4A] tracking-wider uppercase mt-1">
                {perfil.subtitulo || 'Odontologia Preventiva e Reabilitadora'}
              </p>
            </div>

            <p className="text-sm text-stone-600 leading-relaxed whitespace-pre-line">
              {perfil.bio}
            </p>

            <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3">
              {onAgendarClick && (
                <button
                  onClick={onAgendarClick}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#5A3E2D] hover:bg-[#473022] text-white text-xs font-bold rounded-xl transition-all shadow-md hover:shadow-lg active:scale-95 cursor-pointer"
                >
                  <Calendar className="h-4 w-4" />
                  Solicitar Consulta
                </button>
              )}

              <a
                href={getWhatsAppLink()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold rounded-xl transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <MessageCircle className="h-4 w-4" />
                Falar pelo WhatsApp
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================
          2. QUALIFICAÇÕES & FORMAÇÃO ACADÊMICA
         ======================================================== */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-[#5A3E2D] flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-[#A38F7A]" />
            Qualificações & Formação Profissional
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Constante atualização científica para oferecer o melhor padrão de cuidado.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#FAF5F0] text-[#5A3E2D] flex items-center justify-center flex-shrink-0">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-[#5A3E2D] text-sm">Graduação em Odontologia</h3>
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                Formação completa em Cirurgia-Dentista com ênfase em saúde bucal integral e ética médica.
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#FAF5F0] text-[#5A3E2D] flex items-center justify-center flex-shrink-0">
              <Sparkles className="h-5 w-5 text-[#A38F7A]" />
            </div>
            <div>
              <h3 className="font-extrabold text-[#5A3E2D] text-sm">Aperfeiçoamento em Reabilitação Oral & Estética</h3>
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                Técnicas avançadas de restaurações biomiméticas em resina, facetas e harmonização funcional do sorriso.
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#FAF5F0] text-[#5A3E2D] flex items-center justify-center flex-shrink-0">
              <FileCheck className="h-5 w-5 text-[#5A3E2D]" />
            </div>
            <div>
              <h3 className="font-extrabold text-[#5A3E2D] text-sm">Registro Profissional no CRO</h3>
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                {perfil.cro || 'Habilitação legal ativa perante o Conselho Regional de Odontologia, seguindo todas as normas de biossegurança.'}
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#FAF5F0] text-[#5A3E2D] flex items-center justify-center flex-shrink-0">
              <Award className="h-5 w-5 text-[#5A3E2D]" />
            </div>
            <div>
              <h3 className="font-extrabold text-[#5A3E2D] text-sm">Documentação Fotográfica & Digital</h3>
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                Prontuário visual com acompanhamento de Antes/Depois para que o paciente veja cada detalhe da sua evolução.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================
          3. ÁREAS DE ATUAÇÃO & ESPECIALIDADES
         ======================================================== */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-[#5A3E2D]">Áreas de Atuação & Tratamentos</h2>
          <p className="text-xs text-stone-500 mt-0.5">Tratamentos modernos e individualizados para cada necessidade.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs hover:border-[#5A3E2D] transition-all">
            <div className="w-10 h-10 rounded-xl bg-[#FAF5F0] text-[#5A3E2D] flex items-center justify-center mb-3">
              <ShieldCheck className="h-5 w-5 text-[#5A3E2D]" />
            </div>
            <h3 className="font-bold text-[#5A3E2D] text-sm">Odontologia Preventiva</h3>
            <p className="text-xs text-stone-500 mt-1.5 leading-relaxed">
              Check-up digital, profilaxia e controle periódico para manter seus dentes e gengivas saudáveis a vida toda.
            </p>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs hover:border-[#5A3E2D] transition-all">
            <div className="w-10 h-10 rounded-xl bg-[#FAF5F0] text-[#5A3E2D] flex items-center justify-center mb-3">
              <Sparkles className="h-5 w-5 text-[#5A3E2D]" />
            </div>
            <h3 className="font-bold text-[#5A3E2D] text-sm">Reabilitação Oral & Estética</h3>
            <p className="text-xs text-stone-500 mt-1.5 leading-relaxed">
              Restaurações estéticas em resina, facetas e reconstruções que devolvem função mastigatória e harmonia.
            </p>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-[#EADBCE] shadow-xs hover:border-[#5A3E2D] transition-all">
            <div className="w-10 h-10 rounded-xl bg-[#FAF5F0] text-[#5A3E2D] flex items-center justify-center mb-3">
              <Award className="h-5 w-5 text-[#5A3E2D]" />
            </div>
            <h3 className="font-bold text-[#5A3E2D] text-sm">Clareamento Dental</h3>
            <p className="text-xs text-stone-500 mt-1.5 leading-relaxed">
              Protocolos clínicos seguros e confortáveis, com documentação fotográfica de evolução antes e depois.
            </p>
          </div>
        </div>
      </div>

      {/* ========================================================
          4. PORTFÓLIO EXPANSÍVEL & GERENCIÁVEL
         ======================================================== */}
      <div className="space-y-4">
        {/* Banner Card Clicável com Botão de Expansão */}
        <div 
          onClick={() => setPortfolioAberto(!portfolioAberto)}
          className="bg-gradient-to-r from-[#5A3E2D] via-[#482F21] to-[#2E1B11] rounded-3xl p-6 sm:p-7 text-white shadow-xl border border-[#D8C4B2]/30 cursor-pointer hover:brightness-105 transition-all flex flex-col sm:flex-row items-center justify-between gap-4"
        >
          <div className="flex items-center gap-4 text-center sm:text-left">
            <div className="w-12 h-12 rounded-2xl bg-[#FFE7AF] text-[#24150D] flex items-center justify-center flex-shrink-0 shadow-md">
              <Camera className="h-6 w-6 text-[#5A3E2D]" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold tracking-widest text-[#FFE7AF] mb-0.5">
                <Sparkles className="h-3 w-3" />
                Galeria Exclusiva {isAdmin && '· Modo Gestão'}
              </div>
              <h3 className="text-base sm:text-lg font-extrabold text-[#FAF5F0]">
                Meus Trabalhos & Resultados Clínicos
              </h3>
              <p className="text-xs text-[#D8C4B2] mt-0.5">
                Veja {trabalhos.length} fotos e vídeos de procedimentos e transformações de sorrisos.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  abrirModalNovoPortfolio();
                }}
                className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-[#FFE7AF] font-bold text-xs border border-[#FFE7AF]/30 transition-all flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Adicionar</span>
              </button>
            )}

            <button
              type="button"
              className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] font-extrabold text-xs shadow-md hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2 flex-shrink-0"
            >
              <span>{portfolioAberto ? 'Ocultar Portfólio' : 'Abrir Portfólio'}</span>
              <ChevronDown className={`h-4 w-4 transform transition-transform duration-300 ${portfolioAberto ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {/* Galeria de Fotos e Vídeos */}
        {portfolioAberto && (
          <div className="space-y-4 pt-2 animate-accordion-smooth">
            {/* Header da Galeria com Filtros */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-[#EADBCE]">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#5A3E2D]">
                  Filtrar por formato:
                </span>
                {isAdmin && (
                  <span className="text-[11px] text-[#8C5C4A] bg-[#FAF5F0] px-2 py-0.5 rounded-md font-semibold">
                    (Passe o mouse ou toque para editar/apagar)
                  </span>
                )}
              </div>

              {/* Filtros: Todos / Fotos / Vídeos */}
              <div className="flex items-center gap-1.5 self-start sm:self-auto">
                <button
                  onClick={() => setFiltroMidia('todos')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    filtroMidia === 'todos'
                      ? 'bg-[#5A3E2D] text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-900 bg-[#FAF5F0]'
                  }`}
                >
                  Todos ({trabalhos.length})
                </button>
                <button
                  onClick={() => setFiltroMidia('fotos')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    filtroMidia === 'fotos'
                      ? 'bg-[#5A3E2D] text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-900 bg-[#FAF5F0]'
                  }`}
                >
                  Fotos
                </button>
                <button
                  onClick={() => setFiltroMidia('videos')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    filtroMidia === 'videos'
                      ? 'bg-[#5A3E2D] text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-900 bg-[#FAF5F0]'
                  }`}
                >
                  Vídeos
                </button>
              </div>
            </div>

            {/* Grade de Trabalhos (Fotos & Vídeos) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              
              {/* Card Especial de Adicionar (quando isAdmin) */}
              {isAdmin && (
                <div
                  onClick={abrirModalNovoPortfolio}
                  className="rounded-3xl border-2 border-dashed border-[#E2C17C] bg-[#FAF5F0]/60 hover:bg-[#FAF5F0] transition-all p-6 flex flex-col items-center justify-center text-center cursor-pointer min-h-[260px] group shadow-inner"
                >
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#F6D38B] to-[#C99C48] text-[#24150D] flex items-center justify-center mb-3 shadow-md group-hover:scale-110 transition-transform">
                    <Plus className="h-7 w-7" />
                  </div>
                  <h4 className="text-sm font-extrabold text-[#5A3E2D]">
                    Adicionar Novo Trabalho
                  </h4>
                  <p className="text-[11px] text-stone-500 mt-1 max-w-[200px]">
                    Anexe uma foto ou vídeo com título, categoria e detalhes do procedimento.
                  </p>
                </div>
              )}

              {trabalhosFiltrados.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setItemVisualizando(item)}
                  className="bg-white rounded-3xl border border-[#EADBCE] overflow-hidden shadow-xs hover:shadow-md transition-all group cursor-pointer flex flex-col relative"
                >
                  {/* Botões de Ação Administrativa (Editar e Apagar) */}
                  {isAdmin && (
                    <div className="absolute top-3 right-3 z-30 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditarItemPortfolio(item);
                        }}
                        title="Editar detalhes deste trabalho"
                        className="p-2 rounded-xl bg-black/65 hover:bg-black/85 backdrop-blur-md text-[#E2C17C] shadow-md transition-all hover:scale-105 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleApagarItemPortfolio(item);
                        }}
                        title="Apagar este trabalho do portfólio"
                        className="p-2 rounded-xl bg-rose-600/85 hover:bg-rose-600 backdrop-blur-md text-white shadow-md transition-all hover:scale-105 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Mídia Cover / Thumbnail */}
                  <div className="relative aspect-4/3 w-full bg-[#FAF5F0] overflow-hidden">
                    {item.tipo === 'video' ? (
                      <>
                        <img
                          src={item.thumbnail || item.imagem_url}
                          alt={item.titulo}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 brightness-90"
                        />
                        {/* Botão Play de Vídeo em Destaque */}
                        <div className="absolute inset-0 flex items-center justify-center">
                          <div className="w-12 h-12 rounded-full bg-[#5A3E2D]/85 backdrop-blur-md text-[#FFE7AF] flex items-center justify-center shadow-lg group-hover:scale-110 group-hover:bg-[#5A3E2D] transition-all">
                            <Play className="h-5 w-5 fill-current ml-0.5" />
                          </div>
                        </div>
                        {/* Badge Vídeo */}
                        <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-[10px] font-bold text-white flex items-center gap-1">
                          <Video className="h-3 w-3 text-[#FFDE59]" />
                          <span>Vídeo</span>
                        </div>
                      </>
                    ) : (
                      <>
                        <img
                          src={item.imagem_url}
                          alt={item.titulo}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                        {/* Badge Foto */}
                        <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/85 backdrop-blur-md text-[10px] font-bold text-[#5A3E2D] flex items-center gap-1 shadow-xs border border-white/40">
                          <Camera className="h-3 w-3 text-[#8C5C4A]" />
                          <span>Caso Clínico</span>
                        </div>
                      </>
                    )}

                    {item.data && (
                      <div className="absolute bottom-3 right-3 px-2 py-0.5 rounded-full bg-black/45 backdrop-blur-xs text-[9px] font-semibold text-white/95">
                        {item.data}
                      </div>
                    )}
                  </div>

                  {/* Informações do Trabalho */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-2">
                    <div>
                      <h3 className="font-extrabold text-[#5A3E2D] text-sm group-hover:text-[#8C5C4A] transition-colors line-clamp-1">
                        {item.titulo}
                      </h3>
                      {item.resumo && (
                        <p className="text-xs text-stone-600 mt-1 line-clamp-2 leading-relaxed">
                          {item.resumo}
                        </p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-[#FAF5F0] flex items-center justify-between text-[11px] font-bold text-[#8C5C4A]">
                      <span>Toque para ver detalhes</span>
                      <ChevronRight className="h-3.5 w-3.5 transform group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ========================================================
          5. FILOSOFIA & COMPROMISSO
         ======================================================== */}
      <div className="bg-[#FAF5F0] rounded-3xl p-6 sm:p-8 border border-[#EADBCE] text-center space-y-3 relative overflow-hidden">
        <div className="flex justify-center mb-2">
          <Logo3D size="md" withBadge={true} interactive={true} />
        </div>
        <img src="/logo-oficial-terracota.png" alt="Lorena Dourado" className="h-10 mx-auto object-contain opacity-90" />
        <p className="text-xs sm:text-sm text-stone-700 italic max-w-xl mx-auto leading-relaxed whitespace-pre-line">
          "{perfil.citacao}"
        </p>
        <span className="text-xs font-bold text-[#5A3E2D] block">
          — {perfil.nome}
        </span>
      </div>

      {/* ========================================================
          LIGHTBOX: VISUALIZAR FOTO OU DAR PLAY NO VÍDEO
         ======================================================== */}
      {itemVisualizando && (
        <div
          onClick={() => setItemVisualizando(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-backdrop-smooth"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-[#EADBCE] flex flex-col max-h-[90vh] animate-modal-smooth"
          >
            {/* Header do Lightbox */}
            <div className="p-4 sm:p-5 bg-[#FAF8F5] border-b border-[#EADBCE] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-[#FAF5F0] border border-[#EADBCE] text-[10px] font-bold text-[#8C5C4A] uppercase">
                  {itemVisualizando.categoria}
                </span>
                <h3 className="font-extrabold text-[#5A3E2D] text-sm sm:text-base truncate">
                  {itemVisualizando.titulo}
                </h3>
              </div>

              <button
                onClick={() => setItemVisualizando(null)}
                className="p-1.5 rounded-full hover:bg-stone-200 text-stone-500 hover:text-stone-800 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Mídia Principal: Imagem ou Vídeo Player */}
            <div className="relative bg-black flex items-center justify-center max-h-[60vh] overflow-hidden">
              {itemVisualizando.tipo === 'video' ? (
                <video
                  src={itemVisualizando.imagem_url}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[58vh] w-full object-contain"
                />
              ) : (
                <img
                  src={itemVisualizando.imagem_url}
                  alt={itemVisualizando.titulo}
                  className="max-h-[58vh] w-full object-contain"
                />
              )}
            </div>

            {/* Descrição e Ação */}
            <div className="p-5 bg-white space-y-3">
              {itemVisualizando.corpo && (
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  {itemVisualizando.corpo}
                </p>
              )}

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-[#FAF5F0]">
                <span className="text-[11px] text-stone-400">
                  {perfil.nome} · Odontologia Preventiva
                </span>

                <a
                  href={getWhatsAppLink()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold transition-all shadow-xs"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Desejo um resultado como este</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 1: EDITAR QUEM SOU EU (PERFIL DA DENTISTA)
         ======================================================== */}
      {modalEditarPerfilAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] shadow-2xl border border-[#EADBCE] overflow-hidden flex flex-col">
            <div className="bg-[#5A3E2D] p-5 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/10 text-[#FFE7AF]">
                  <Edit3 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#FAF5F0]">
                    Editar "Quem Sou Eu"
                  </h3>
                  <p className="text-[11px] text-[#D8C4B2]">
                    Altere seus dados profissionais exibidos aos pacientes
                  </p>
                </div>
              </div>
              <button
                onClick={() => setModalEditarPerfilAberto(false)}
                className="p-1 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarPerfil} className="p-6 space-y-4 overflow-y-auto flex-1">
              {/* Foto de Perfil */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">
                  Foto de Apresentação (URL ou Arquivo)
                </label>
                <div className="flex items-center gap-3">
                  <div className="w-14 h-16 rounded-xl bg-[#FAF5F0] border border-[#EADBCE] overflow-hidden flex-shrink-0">
                    <img
                      src={editPerfilFotoUrl || '/dra-lorena.jpg'}
                      alt="Prévia"
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                  <div className="flex-1 space-y-2">
                    <input
                      type="text"
                      placeholder="https://... ou /dra-lorena.jpg"
                      value={editPerfilFotoUrl}
                      onChange={(e) => setEditPerfilFotoUrl(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                    />
                    <div>
                      <input
                        type="file"
                        accept="image/*"
                        ref={perfilFileInputRef}
                        className="hidden"
                        onChange={(e) => handleUploadMidia(e, setEditPerfilFotoUrl)}
                      />
                      <button
                        type="button"
                        onClick={() => perfilFileInputRef.current?.click()}
                        disabled={uploadingArquivo}
                        className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-[11px] font-bold flex items-center gap-1.5 border border-stone-300"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{uploadingArquivo ? 'Carregando foto...' : 'Escolher foto do celular / PC'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Nome */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Nome Profissional
                </label>
                <input
                  type="text"
                  required
                  value={editPerfilNome}
                  onChange={(e) => setEditPerfilNome(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs sm:text-sm border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                />
              </div>

              {/* Título & Subtítulo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    Título Principal
                  </label>
                  <input
                    type="text"
                    required
                    value={editPerfilTitulo}
                    onChange={(e) => setEditPerfilTitulo(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    Especialidade / Subtítulo
                  </label>
                  <input
                    type="text"
                    required
                    value={editPerfilSubtitulo}
                    onChange={(e) => setEditPerfilSubtitulo(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                  />
                </div>
              </div>

              {/* Biografia */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Texto de Apresentação / Biografia
                </label>
                <textarea
                  rows={4}
                  required
                  value={editPerfilBio}
                  onChange={(e) => setEditPerfilBio(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50 leading-relaxed"
                />
              </div>

              {/* Citação Inspiradora */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Frase de Filosofia / Citação
                </label>
                <textarea
                  rows={2}
                  value={editPerfilCitacao}
                  onChange={(e) => setEditPerfilCitacao(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50 leading-relaxed italic"
                />
              </div>

              {/* WhatsApp Oficial da Clínica */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  WhatsApp Oficial para Agendamentos
                </label>
                <input
                  type="text"
                  placeholder="Ex: 74981084027"
                  value={editPerfilWhatsapp}
                  onChange={(e) => setEditPerfilWhatsapp(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs sm:text-sm border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => setModalEditarPerfilAberto(false)}
                  className="px-4 py-2.5 text-xs font-bold text-stone-600 hover:text-stone-900"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoPerfil}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] text-xs font-extrabold shadow-md hover:brightness-105 active:scale-95 transition-all flex items-center gap-2"
                >
                  <Save className="h-4 w-4" />
                  <span>{salvandoPerfil ? 'Salvando...' : 'Salvar Perfil'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 2: ADICIONAR / EDITAR TRABALHO NO PORTFÓLIO
         ======================================================== */}
      {modalPortfolioAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] shadow-2xl border border-[#EADBCE] overflow-hidden flex flex-col">
            <div className="bg-[#5A3E2D] p-5 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/10 text-[#FFE7AF]">
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#FAF5F0]">
                    {editandoItemId ? 'Editar Trabalho do Portfólio' : 'Adicionar ao Portfólio'}
                  </h3>
                  <p className="text-[11px] text-[#D8C4B2]">
                    Anexe fotos ou vídeos de procedimentos para encantar os pacientes
                  </p>
                </div>
              </div>
              <button
                onClick={() => setModalPortfolioAberto(false)}
                className="p-1 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarTrabalho} className="p-6 space-y-4 overflow-y-auto flex-1">
              {/* Título do Trabalho */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Título do Caso / Procedimento
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Clareamento Dental a Laser ou Facetas em Resina"
                  value={novoTitulo}
                  onChange={(e) => setNovoTitulo(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs sm:text-sm border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                />
              </div>

              {/* Formato e Categoria */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    Formato da Mídia
                  </label>
                  <select
                    value={novoTipo}
                    onChange={(e) => setNovoTipo(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                  >
                    <option value="foto">📷 Foto / Caso Clínico</option>
                    <option value="video">🎥 Vídeo do Procedimento</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    Categoria
                  </label>
                  <select
                    value={novaCategoria}
                    onChange={(e) => setNovaCategoria(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                  >
                    <option value="Meus Trabalhos">Meus Trabalhos</option>
                    <option value="Casos Clínicos">Casos Clínicos (Antes & Depois)</option>
                    <option value="Procedimentos">Procedimentos em Consultório</option>
                    <option value="Antes & Depois">Antes & Depois</option>
                  </select>
                </div>
              </div>

              {/* Upload da Foto ou Vídeo */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">
                  Foto ou Vídeo do Trabalho
                </label>
                
                {novaMidiaUrl ? (
                  <div className="relative rounded-2xl overflow-hidden bg-black/5 border border-stone-300 aspect-video flex items-center justify-center mb-2">
                    {novoTipo === 'video' ? (
                      <video src={novaMidiaUrl} controls className="w-full h-full object-contain" />
                    ) : (
                      <img src={novaMidiaUrl} alt="Prévia" className="w-full h-full object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => setNovaMidiaUrl('')}
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-rose-600 text-white shadow-md hover:bg-rose-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input
                      type="file"
                      accept={novoTipo === 'video' ? 'video/*' : 'image/*'}
                      ref={fileInputRef}
                      className="hidden"
                      onChange={(e) => handleUploadMidia(e, setNovaMidiaUrl)}
                    />
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="border-2 border-dashed border-[#D8C4B2] hover:border-[#8C5C4A] bg-[#FAF8F5] rounded-2xl p-6 text-center cursor-pointer transition-all"
                    >
                      <Upload className="h-8 w-8 text-[#8C5C4A] mx-auto mb-2" />
                      <p className="text-xs font-bold text-stone-700">
                        {uploadingArquivo ? 'Enviando arquivo...' : `Clique para escolher ${novoTipo === 'video' ? 'o vídeo' : 'a foto'} do seu celular ou PC`}
                      </p>
                      <p className="text-[10px] text-stone-400 mt-0.5">
                        {novoTipo === 'video' ? 'Formatos: MP4, MOV, WEBM' : 'Formatos: JPG, PNG, WEBP'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-stone-400">ou insira a URL direta:</span>
                      <input
                        type="text"
                        placeholder="https://..."
                        value={novaMidiaUrl}
                        onChange={(e) => setNovaMidiaUrl(e.target.value)}
                        className="flex-1 px-3 py-1.5 text-xs border border-stone-300 rounded-xl bg-stone-50"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Resumo Breve */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Resumo Breve (aparece no cartão)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Fechamento de diastema com resina biomimética"
                  value={novoResumo}
                  onChange={(e) => setNovoResumo(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                />
              </div>

              {/* Descrição Completa */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Descrição Completa do Procedimento
                </label>
                <textarea
                  rows={3}
                  placeholder="Explique a técnica empregada, materiais utilizados e o resultado atingido..."
                  value={novoCorpo}
                  onChange={(e) => setNovoCorpo(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50 leading-relaxed"
                />
              </div>

              {/* Data / Mês */}
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Mês / Ano do Procedimento
                </label>
                <input
                  type="text"
                  placeholder="Ex: Novembro 2026"
                  value={novaData}
                  onChange={(e) => setNovaData(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#8C5C4A] bg-stone-50"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => setModalPortfolioAberto(false)}
                  className="px-4 py-2.5 text-xs font-bold text-stone-600 hover:text-stone-900"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvandoTrabalho}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] text-xs font-extrabold shadow-md hover:brightness-105 active:scale-95 transition-all flex items-center gap-2"
                >
                  <Save className="h-4 w-4" />
                  <span>{salvandoTrabalho ? 'Salvando...' : 'Salvar no Portfólio'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
