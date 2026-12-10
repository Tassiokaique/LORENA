import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { MASTER_ADMIN_CPF, CLINIC_WHATSAPP_DEFAULT, STORAGE_KEYS } from '../lib/constants';
import { validarSenhaAdmin } from '../lib/authCrypto';
import { verificarBloqueio, registrarFalha, limparTentativas } from '../lib/rateLimiter';
import { secureStorage } from '../lib/secureStorage';
import ModalEsqueciPin from './ModalEsqueciPin';
import { ArrowRight, Heart, Phone, KeyRound, User, FileText, X, AlertCircle, CheckCircle2, Sparkles, ChevronLeft } from 'lucide-react';

const Apresentacao = lazy(() => import('../pages/Apresentacao'));

/**
 * Tela de Apresentação & Autenticação do Paciente da Dra. Lorena Dourado
 * - Exibe a foto de apresentação com fusão suave no fundo claro
 * - Exibe a logomarca tipográfica oficial
 * - Botão "Entrar na Minha Conta" (com link interno para criar conta)
 * - Botão "Quem Sou Eu" direcionando para a apresentação profissional
 */
export default function SplashIntro({ onLoginSuccess }) {
  // Visualização da página institucional Sobre Mim / Quem Sou Eu
  const [mostrarSobreMim, setMostrarSobreMim] = useState(false);

  // Modal de Login ou Cadastro: null | 'login' | 'cadastro'
  const [modalModo, setModalModo] = useState(null);

  // Estados do Formulário de Login
  const [identificadorLogin, setIdentificadorLogin] = useState('');
  const [codigoLogin, setCodigoLogin] = useState('');
  const [modalEsqueciPinAberto, setModalEsqueciPinAberto] = useState(false);

  // Estados do Formulário de Cadastro
  const [nomeCadastro, setNomeCadastro] = useState('');
  const [telefoneCadastro, setTelefoneCadastro] = useState('');
  const [codigoCadastro, setCodigoCadastro] = useState('');
  const [cpfCadastro, setCpfCadastro] = useState('');

  // Status e feedback
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState('');

  // Suporte a botão nativo de voltar no celular
  const mostrarSobreMimRef = useRef(mostrarSobreMim);
  mostrarSobreMimRef.current = mostrarSobreMim;

  const modalModoRef = useRef(modalModo);
  modalModoRef.current = modalModo;

  const abrirSobreMim = () => {
    window.history.pushState({ splash: true, view: 'sobre' }, '', '#sobre');
    setMostrarSobreMim(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const fecharSobreMim = () => {
    if (window.history.state?.view === 'sobre') {
      window.history.back();
    } else {
      setMostrarSobreMim(false);
    }
  };

  const abrirModalAuth = (modo = 'login') => {
    window.history.pushState({ splash: true, view: 'auth', modo }, '', `#${modo}`);
    setModalModo(modo);
    setErro('');
  };

  const fecharModalAuth = () => {
    if (window.history.state?.view === 'auth') {
      window.history.back();
    } else {
      setModalModo(null);
    }
  };

  useEffect(() => {
    if (!window.history.state?.splash) {
      window.history.replaceState({ splash: true, view: 'inicio' }, '', '#inicio');
    }

    const handlePopState = (e) => {
      if (modalModoRef.current) {
        setModalModo(null);
        return;
      }
      if (mostrarSobreMimRef.current) {
        setMostrarSobreMim(false);
        return;
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // ==========================================
  // 1. SUBMIT: LOGIN DO PACIENTE OU CONTA MESTRE
  // ==========================================
  async function handleLogin(e) {
    e.preventDefault();
    setErro('');

    const idLimpo = identificadorLogin.replace(/\D/g, '');
    const codLimpo = codigoLogin.trim();

    if (!idLimpo || !codLimpo) {
      setErro('Informe seu WhatsApp (ou CPF) e o código de acesso.');
      return;
    }

    setLoading(true);

    // ========================================================
    // AUTENTICAÇÃO SEGURA DA DENTISTA (DRA. LORENA DOURADO)
    // Validação estrita via PostgreSQL RPC ou senha cadastrada
    // SEM QUALQUER BYPASS OU CÓDIGO PADRÃO TRIVIAL (0000, 1234, 2026)
    // ========================================================
    const isTentativaAdmin = idLimpo === MASTER_ADMIN_CPF;
    if (isTentativaAdmin) {
      const senhaValida = await validarSenhaAdmin(isSupabaseConfigured ? supabase : null, codLimpo);

      if (senhaValida) {
        setModalModo(null);
        onLoginSuccess({
          tipo: 'admin',
          isMaster: true,
          nome: 'Dra. Lorena Dourado',
          cpf: MASTER_ADMIN_CPF,
          telefone: CLINIC_WHATSAPP_DEFAULT
        });
        setLoading(false);
        return;
      } else {
        setErro('Credenciais inválidas. Verifique os dados informados.');
        setLoading(false);
        return;
      }
    }

    // 1. Verificação de Bloqueio por Rate Limiting (Defesa em Profundidade contra Força Bruta)
    const statusBloqueio = verificarBloqueio(idLimpo);
    if (statusBloqueio.bloqueado) {
      setErro(`Muitas tentativas incorretas. Conta temporariamente bloqueada por segurança. Tente novamente em ${statusBloqueio.minutosRestantes} minuto(s).`);
      setLoading(false);
      return;
    }

    try {
      let pacienteEncontrado = null;

      if (isSupabaseConfigured && navigator.onLine) {
        // Tenta identificar via RPC segura protegida por Rate Limiting no PostgreSQL
        const { data: rpcData, error: rpcError } = await supabase.rpc('identificar_paciente', {
          p_identificador: idLimpo,
          p_codigo: codLimpo
        });

        if (rpcError) {
          if (rpcError.message?.includes('bloqueada') || rpcError.message?.includes('tentativas')) {
            setErro(rpcError.message);
            setLoading(false);
            return;
          }
          throw rpcError;
        }

        if (Array.isArray(rpcData) && rpcData.length > 0) {
          pacienteEncontrado = rpcData[0];
        }
      } else {
        const cache = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
        const listaPacientes = Array.isArray(cache) ? cache : [];
        pacienteEncontrado = listaPacientes.find((p) => {
          if (p.codigo_acesso !== codLimpo) return false;
          const tel = (p.telefone || '').replace(/\D/g, '');
          const cpf = (p.cpf || '').replace(/\D/g, '');
          return (tel && (tel === idLimpo || tel.endsWith(idLimpo) || idLimpo.endsWith(tel))) || (cpf && cpf === idLimpo);
        });
      }

      if (!pacienteEncontrado) {
        // Registra falha e contabiliza tentativas restantes
        const resFalha = await registrarFalha(idLimpo);
        if (resFalha.bloqueado) {
          setErro(`Limite de tentativas excedido (5 tentativas). Sua conta foi bloqueada por 15 minutos por segurança.`);
        } else {
          setErro(`Cadastro não encontrado com esses dados e código. (${resFalha.tentativasRestantes} tentativa(s) restante(s))`);
        }
        setLoading(false);
        return;
      }

      // Sucesso: limpa tentativas falhas
      limparTentativas(idLimpo);
      setModalModo(null);
      onLoginSuccess(pacienteEncontrado);
    } catch (err) {
      console.error('Erro ao autenticar paciente:', err);
      setErro('Erro de conexão ao verificar acesso. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  // ==========================================
  // 2. SUBMIT: CADASTRO DO PACIENTE
  // ==========================================
  async function handleCadastro(e) {
    e.preventDefault();
    setErro('');

    if (!nomeCadastro.trim()) {
      setErro('Por favor, informe seu nome completo.');
      return;
    }

    const telLimpo = telefoneCadastro.replace(/\D/g, '');
    if (telLimpo.length < 10) {
      setErro('Informe um número de WhatsApp válido com DDD.');
      return;
    }

    const codLimpo = codigoCadastro.replace(/\D/g, '');
    if (codLimpo.length < 4 || codLimpo.length > 6) {
      setErro('Crie um código de acesso de 4 a 6 dígitos numéricos (ex: 729143).');
      return;
    }

    setLoading(true);
    try {
      const novoPaciente = {
        nome: nomeCadastro.trim(),
        telefone: telefoneCadastro.trim(),
        codigo_acesso: codLimpo,
        cpf: cpfCadastro.trim() || null,
        observacoes: 'Cadastrado pelo próprio paciente via App Mobile'
      };

      let pacienteCriado = null;

      if (isSupabaseConfigured && navigator.onLine) {
        const { data, error } = await supabase
          .from('pacientes')
          .insert([novoPaciente])
          .select();

        if (error) throw error;
        if (data && data[0]) {
          pacienteCriado = data[0];
        }
      }

      // Se offline ou fallback
      if (!pacienteCriado) {
        pacienteCriado = {
          ...novoPaciente,
          id: `paciente-${Date.now()}`,
          created_at: new Date().toISOString()
        };
      }

      // Atualiza cache local seguro de pacientes
      try {
        const lista = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
        const atualizados = Array.isArray(lista) ? [...lista, pacienteCriado] : [pacienteCriado];
        secureStorage.setItem(STORAGE_KEYS.PACIENTES_CACHE, atualizados);
      } catch (e) {
        console.warn('Erro ao atualizar cache local seguro:', e);
      }

      setModalModo(null);
      onLoginSuccess(pacienteCriado);
    } catch (err) {
      console.error('Erro ao cadastrar paciente:', err);
      setErro('Não foi possível concluir o cadastro: ' + err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-gradient-to-b from-[#FAF8F5] via-[#FAF5F0] to-[#F5EFE6] text-[#5A3E2D] font-sans select-none">
      
      {/* 1. LUZES DIFUSAS DE AMBIENTE DOURADO & CHAMPAGNE */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 sm:w-96 sm:h-96 rounded-full bg-[radial-gradient(circle,rgba(226,193,124,0.32)_0%,rgba(245,239,230,0)_70%)] blur-2xl pointer-events-none" />
      <div className="absolute bottom-1/3 left-1/2 -translate-x-1/2 w-72 h-72 rounded-full bg-[radial-gradient(circle,rgba(140,92,74,0.1)_0%,rgba(245,239,230,0)_70%)] blur-3xl pointer-events-none" />

      {/* 2. BARRA SUPERIOR DISCRETA (FIXA NO TOPO) */}
      <div className="relative z-20 w-full max-w-md mx-auto px-5 pt-3 sm:pt-4 flex justify-between items-center flex-shrink-0">
        <span className="text-[10px] uppercase font-bold tracking-widest text-[#8C5C4A]">
          Espaço do Paciente
        </span>
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/70 border border-[#EADBCE] text-[10px] font-bold text-[#5A3E2D]">
          <span>Área Exclusiva</span>
        </div>
      </div>

      {/* 3. BLOCO INTEGRAL CENTRALIZADO VERTICAL E HORIZONTALMENTE: DA FOTO ATÉ O TEXTO FINAL */}
      <div className="relative z-10 w-full max-w-sm sm:max-w-md mx-auto flex-1 flex flex-col items-center justify-center px-4 my-auto">
        
        {/* Container da Foto com Fusão Suave */}
        <div
          className="relative w-full h-[36vh] sm:h-[40vh] max-h-[380px] flex items-end justify-center flex-shrink-0 animate-harmonic-photo"
          style={{
            WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 68%, rgba(0,0,0,0.5) 86%, rgba(0,0,0,0) 100%)',
            maskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 68%, rgba(0,0,0,0.5) 86%, rgba(0,0,0,0) 100%)'
          }}
        >
          {/* Brilho halo atrás da profissional */}
          <div className="absolute top-8 w-60 h-60 rounded-full bg-white/65 blur-2xl pointer-events-none" />
          
          <img
            src="/dra-lorena-cutout.png?v=30"
            alt="Dra. Lorena Dourado"
            className="h-full w-auto max-w-none object-contain object-bottom drop-shadow-[0_15px_30px_rgba(90,62,45,0.18)]"
          />
        </div>

        {/* Informações Centradas: Logo, Pílula e Botões Harmônicos */}
        <div className="w-full flex flex-col items-center text-center -mt-8 sm:-mt-10 space-y-2.5 flex-shrink-0">
          
          {/* Logomarca Tipográfica Oficial da Dra. Lorena Dourado */}
          <div className="w-full flex justify-center px-2 animate-harmonic-logo">
            <img
              src="/logo-oficial-terracota.png"
              alt="Dra. Lorena Dourado - Odontologia Preventiva e Reabilitadora"
              className="h-24 sm:h-28 w-auto max-w-[88vw] sm:max-w-md object-contain drop-shadow-[0_4px_14px_rgba(90,62,45,0.14)]"
            />
          </div>

          {/* Pílula de Boas-Vindas Glassmorphism */}
          <div className="w-full flex justify-center animate-harmonic-pill">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl bg-white/90 backdrop-blur-md border border-[#EADBCE] text-[11px] sm:text-xs text-[#5A3E2D] shadow-[0_2px_12px_rgba(90,62,45,0.06)] max-w-full">
              <Heart className="h-3.5 w-3.5 fill-[#C99C48] text-[#C99C48] flex-shrink-0 animate-pulse" />
              <span className="font-bold tracking-wide">
                Seja muito bem-vindo(a) ao seu espaço de cuidado!
              </span>
            </div>
          </div>

          {/* 5. AÇÕES DE ENTRADA: LOGIN OU QUEM SOU EU COM ENTRADA HARMÔNICA */}
          <div className="w-full pt-1.5 space-y-2 max-w-xs sm:max-w-sm">
            {/* Botão Primário: Entrar na Conta */}
            <div className="animate-harmonic-btn1">
              <button
                onClick={() => abrirModalAuth('login')}
                className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] font-extrabold text-xs sm:text-sm shadow-[0_6px_20px_rgba(226,193,124,0.4)] hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
              >
                <span>Entrar na Minha Conta</span>
                <ArrowRight className="h-4 w-4 text-[#24150D]" />
              </button>
            </div>

            {/* Botão Secundário: Quem Sou Eu */}
            <div className="animate-harmonic-btn2">
              <button
                onClick={abrirSobreMim}
                className="w-full py-2.5 px-6 rounded-2xl bg-white/90 hover:bg-white text-[#5A3E2D] font-bold text-xs sm:text-sm border border-[#EADBCE] shadow-xs hover:border-[#C99C48] active:scale-[0.99] transition-all flex items-center justify-center gap-2"
              >
                <Sparkles className="h-4 w-4 text-[#C99C48]" />
                <span>Quem Sou Eu · Dra. Lorena</span>
              </button>
            </div>

            <p className="text-[10px] text-[#A38F7A] pt-0.5 tracking-wider uppercase font-bold text-center animate-harmonic-footer">
              Faça login para acessar seu prontuário e consultas
            </p>
          </div>

        </div>
      </div>

      {/* =========================================================================
          MODAL DE AUTENTICAÇÃO DO PACIENTE (LOGIN OU CADASTRO)
         ========================================================================= */}
      {modalModo && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-md animate-backdrop-smooth">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl border border-[#EADBCE] overflow-hidden max-h-[90vh] flex flex-col animate-sheet-mobile">
            
            {/* Header do Modal */}
            <div className="bg-gradient-to-r from-[#5A3E2D] to-[#3D281C] p-5 text-white flex items-center justify-between relative">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/10 border border-white/15">
                  <User className="h-5 w-5 text-[#FFE7AF]" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#FAF5F0]">
                    {modalModo === 'login' ? 'Entrar na Minha Conta' : 'Criar Minha Conta'}
                  </h3>
                  <p className="text-[11px] text-[#D8C4B2]">
                    {modalModo === 'login'
                      ? 'Acesse suas consultas e histórico odontológico'
                      : 'Primeiro acesso ao consultório digital'}
                  </p>
                </div>
              </div>

              <button
                onClick={fecharModalAuth}
                className="p-1.5 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Conteúdo do Formulário */}
            <div className="p-6 overflow-y-auto space-y-4">
              
              {/* Alerta de Erro */}
              {erro && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2 text-xs text-rose-700 animate-in fade-in">
                  <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5 text-rose-500" />
                  <span>{erro}</span>
                </div>
              )}

              {/* FORMULÁRIO 1: LOGIN */}
              {modalModo === 'login' && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1.5">
                      Seu WhatsApp ou CPF
                    </label>
                    <div className="relative">
                      <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                      <input
                        type="text"
                        required
                        autoFocus
                        placeholder="Digite seu WhatsApp ou CPF"
                        value={identificadorLogin}
                        onChange={(e) => setIdentificadorLogin(e.target.value)}
                        className="w-full pl-10 pr-4 py-3 bg-[#FAF8F5] border border-[#EADBCE] focus:border-[#C99C48] focus:ring-2 focus:ring-[#C99C48]/20 rounded-2xl text-xs sm:text-sm text-stone-900 outline-none transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-stone-700">
                        Código de Acesso (PIN)
                      </label>
                      <button
                        type="button"
                        onClick={() => setModalEsqueciPinAberto(true)}
                        className="text-[11px] font-bold text-[#8C5C4A] hover:text-[#5A3E2D] hover:underline transition-colors"
                      >
                        Esqueci meu PIN
                      </button>
                    </div>
                    <div className="relative">
                      <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                      <input
                        type="password"
                        maxLength={20}
                        required
                        placeholder="Digite seu código ou PIN"
                        value={codigoLogin}
                        onChange={(e) => setCodigoLogin(e.target.value)}
                        className="w-full pl-10 pr-4 py-3 bg-[#FAF8F5] border border-[#EADBCE] focus:border-[#C99C48] focus:ring-2 focus:ring-[#C99C48]/20 rounded-2xl text-sm font-mono tracking-widest text-stone-900 outline-none transition-all"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] font-extrabold text-xs sm:text-sm shadow-md hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
                  >
                    {loading ? (
                      <span>Verificando acesso...</span>
                    ) : (
                      <>
                        <span>Entrar no Meu Espaço</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>

                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setErro('');
                        setModalModo('cadastro');
                      }}
                      className="text-xs text-[#8C5C4A] hover:text-[#5A3E2D] font-bold underline"
                    >
                      Primeiro acesso? Toque aqui para criar sua conta
                    </button>
                  </div>
                </form>
              )}

              {/* FORMULÁRIO 2: CADASTRO */}
              {modalModo === 'cadastro' && (
                <form onSubmit={handleCadastro} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">
                      Seu Nome Completo *
                    </label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                      <input
                        type="text"
                        required
                        autoFocus
                        placeholder="Ex: Maria Eduarda Silva"
                        value={nomeCadastro}
                        onChange={(e) => setNomeCadastro(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-[#FAF8F5] border border-[#EADBCE] focus:border-[#C99C48] focus:ring-2 focus:ring-[#C99C48]/20 rounded-2xl text-xs sm:text-sm text-stone-900 outline-none transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">
                      WhatsApp com DDD *
                    </label>
                    <div className="relative">
                      <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                      <input
                        type="tel"
                        required
                        placeholder="Ex: 74 98108-4027"
                        value={telefoneCadastro}
                        onChange={(e) => setTelefoneCadastro(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-[#FAF8F5] border border-[#EADBCE] focus:border-[#C99C48] focus:ring-2 focus:ring-[#C99C48]/20 rounded-2xl text-xs sm:text-sm text-stone-900 outline-none transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">
                      Crie um Código de Acesso (4 a 6 dígitos) *
                    </label>
                    <div className="relative">
                      <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        placeholder="Ex: 729143"
                        value={codigoCadastro}
                        onChange={(e) => setCodigoCadastro(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-[#FAF8F5] border border-[#EADBCE] focus:border-[#C99C48] focus:ring-2 focus:ring-[#C99C48]/20 rounded-2xl text-sm font-mono tracking-widest text-stone-900 outline-none transition-all"
                      />
                    </div>
                    <span className="text-[10px] text-stone-500 mt-1 block">
                      Guarde esse código: ele será sua senha rápida de entrada.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-stone-700 mb-1">
                      CPF (Opcional)
                    </label>
                    <div className="relative">
                      <FileText className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                      <input
                        type="text"
                        placeholder="000.000.000-00"
                        value={cpfCadastro}
                        onChange={(e) => setCpfCadastro(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-[#FAF8F5] border border-[#EADBCE] focus:border-[#C99C48] focus:ring-2 focus:ring-[#C99C48]/20 rounded-2xl text-xs sm:text-sm text-stone-900 outline-none transition-all"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] font-extrabold text-xs sm:text-sm shadow-md hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
                  >
                    {loading ? (
                      <span>Cadastrando...</span>
                    ) : (
                      <>
                        <span>Concluir Cadastro e Acessar</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>

                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setErro('');
                        setModalModo('login');
                      }}
                      className="text-xs text-[#8C5C4A] hover:text-[#5A3E2D] font-bold underline"
                    >
                      Já possui cadastro? Toque aqui para entrar
                    </button>
                  </div>
                </form>
              )}

            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PÁGINA INSTITUCIONAL: QUEM SOU EU / SOBRE MIM
         ========================================================================= */}
      {mostrarSobreMim && (
        <div className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#5A3E2D] overflow-y-auto animate-page-slide flex flex-col">
          {/* Header Superior Fixo com Espaçamento Amplo e Logo 3D em Destaque */}
          <div className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#EADBCE] px-4 sm:px-6 py-3 min-h-[76px] sm:min-h-[84px] flex items-center justify-between gap-3 shadow-xs">
            <button
              onClick={fecharSobreMim}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FAF5F0] hover:bg-[#F3ECE2] border border-[#EADBCE] text-xs sm:text-sm font-bold text-[#5A3E2D] transition-all shadow-2xs flex-shrink-0"
            >
              <ChevronLeft className="h-4 w-4 text-[#8C5C4A]" />
              <span>Voltar</span>
            </button>

            {/* Logo Central com Espaçamento Amplo */}
            <div className="flex-1 flex items-center justify-center px-2">
              <img
                src="/logo-oficial-terracota.png"
                alt="Dra. Lorena Dourado"
                className="h-10 sm:h-13 w-auto max-w-[50vw] sm:max-w-[260px] object-contain drop-shadow-[0_2px_8px_rgba(90,62,45,0.12)]"
              />
            </div>

            <button
              onClick={() => {
                setMostrarSobreMim(false);
                abrirModalAuth('login');
              }}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] text-xs sm:text-sm font-extrabold shadow-xs hover:brightness-105 transition-all flex-shrink-0"
            >
              Entrar
            </button>
          </div>

          {/* Conteúdo Institucional de Apresentação da Dra. Lorena */}
          <div className="p-4 sm:p-8 max-w-4xl mx-auto pb-20 w-full">
            <Suspense fallback={<div className="py-16 text-center text-xs font-semibold text-[#8C5C4A]">Carregando apresentação...</div>}>
              <Apresentacao
                whatsappClinica={CLINIC_WHATSAPP_DEFAULT}
                onAgendarClick={() => {
                  setMostrarSobreMim(false);
                  abrirModalAuth('login');
                }}
              />
            </Suspense>
          </div>
        </div>
      )}

      {/* Modal de Recuperação e Reenvio de PIN */}
      <ModalEsqueciPin
        isOpen={modalEsqueciPinAberto}
        onClose={() => setModalEsqueciPinAberto(false)}
        identificadorInicial={identificadorLogin}
      />

    </div>
  );
}
