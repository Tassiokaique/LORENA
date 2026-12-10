import React, { useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { validarSenhaAdmin } from '../lib/authCrypto';
import { secureStorage } from '../lib/secureStorage';
import { Lock, Eye, EyeOff, ShieldCheck, ArrowRight, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';

export default function DesktopLogin({ onLoginSuccess }) {
  const [lembrar, setLembrar] = useState(() => {
    return localStorage.getItem('odontomanager_desktop_remember') === 'true';
  });

  const [senha, setSenha] = useState(() => {
    const isRemembered = localStorage.getItem('odontomanager_desktop_remember') === 'true';
    if (isRemembered) {
      return secureStorage.getItem('odontomanager_admin_pwd') || localStorage.getItem('odontomanager_admin_pwd') || '';
    }
    return '';
  });
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setErro('');
    if (!senha.trim()) {
      setErro('Por favor, informe a senha de acesso.');
      return;
    }

    setLoading(true);
    try {
      const isValid = await validarSenhaAdmin(isSupabaseConfigured ? supabase : null, senha, {
        usarTokenSessao: true,
      });

      if (!isValid) {
        setErro('Senha incorreta. Verifique suas credenciais de acesso.');
        setLoading(false);
        return;
      }

      if (lembrar) {
        localStorage.setItem('odontomanager_desktop_remember', 'true');
      } else {
        localStorage.setItem('odontomanager_desktop_remember', 'false');
      }

      onLoginSuccess();
    } catch (err) {
      console.error('Erro na validação de login desktop:', err);
      setErro('Falha na autenticação. Verifique os dados e tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-[#1C100A] via-[#2B1910] to-[#120905] text-[#FAF5F0] flex items-center justify-center p-4 sm:p-8 select-none relative overflow-hidden font-sans">
      {/* Luzes difusas de ambiente douradas */}
      <div className="absolute top-1/4 left-1/4 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-[#E2C17C]/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-[#8C5C4A]/20 rounded-full blur-3xl pointer-events-none" />

      {/* Container Principal Widescreen */}
      <div className="relative z-10 w-full max-w-5xl bg-[#23150D]/80 backdrop-blur-2xl border border-[#E2C17C]/30 rounded-3xl shadow-[0_25px_60px_rgba(0,0,0,0.8)] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        
        {/* Coluna Esquerda: Apresentação da Dra. Lorena (5 colunas) */}
        <div className="lg:col-span-6 relative flex flex-col justify-between p-8 sm:p-10 border-b lg:border-b-0 lg:border-r border-[#E2C17C]/15 bg-gradient-to-b from-[#2A180F] to-[#1A0E08] overflow-hidden">
          {/* Brilho radial atrás da foto */}
          <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 bg-[#E2C17C]/20 rounded-full blur-2xl pointer-events-none" />

          {/* Topo: Monograma Oficial */}
          <div className="relative z-10 flex items-center gap-3">
            <img
              src="/logo-monograma-white.png"
              alt="Monograma Oficial"
              className="h-10 w-auto object-contain drop-shadow-[0_2px_10px_rgba(226,193,124,0.4)]"
            />
            <div>
              <p className="text-[10px] uppercase font-bold tracking-[0.25em] text-[#E2C17C]">
                Software Clínico
              </p>
              <h2 className="text-sm font-extrabold text-[#FAF5F0] tracking-tight">
                Dra. Lorena Dourado
              </h2>
            </div>
          </div>

          {/* Centro: Foto de Apresentação com Fusão Gradiente */}
          <div className="relative z-10 my-6 flex flex-col items-center justify-center">
            <div className="relative w-full max-w-sm flex justify-center">
              <img
                src="/dra-lorena-cutout.png"
                alt="Dra. Lorena Dourado"
                className="w-auto h-64 sm:h-72 object-contain drop-shadow-[0_20px_35px_rgba(0,0,0,0.85)] transition-transform duration-700 hover:scale-105"
                style={{
                  WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 75%, rgba(0,0,0,0) 98%)',
                  maskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 75%, rgba(0,0,0,0) 98%)'
                }}
              />
            </div>

            <div className="text-center mt-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E2C17C]/15 border border-[#E2C17C]/30 text-[#E2C17C] text-xs font-semibold">
                <Sparkles className="h-3 w-3" />
                Odontologia Preventiva e Reabilitadora
              </span>
            </div>
          </div>

          {/* Base: Citação inspiradora */}
          <div className="relative z-10 pt-4 border-t border-[#E2C17C]/15 text-center lg:text-left">
            <p className="text-xs text-[#D8C4B2] italic leading-relaxed">
              "Excelência clínica, tecnologia e acolhimento personalizado em cada atendimento."
            </p>
          </div>
        </div>

        {/* Coluna Direita: Formulário de Login de Acesso (6 colunas) */}
        <div className="lg:col-span-6 p-8 sm:p-12 flex flex-col justify-center bg-[#1D1109]/90">
          <div className="max-w-md mx-auto w-full">
            
            {/* Header do Card */}
            <div className="mb-8 text-center lg:text-left">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#E2C17C]/10 border border-[#E2C17C]/25 text-[#E2C17C] text-xs font-bold tracking-wide uppercase mb-3">
                <ShieldCheck className="h-4 w-4" />
                Acesso Restrito da Clínica
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#FAF5F0] tracking-tight">
                Entrar no Consultório
              </h1>
              <p className="text-xs sm:text-sm text-[#C4B2A2] mt-1.5">
                Digite sua senha de dentista para gerenciar prontuários, consultas e financeiro.
              </p>
            </div>

            {/* Alerta de Erro */}
            {erro && (
              <div className="mb-6 p-3.5 bg-rose-500/15 border border-rose-500/30 rounded-2xl flex items-start gap-3 text-xs text-rose-300 animate-in fade-in duration-200">
                <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5 text-rose-400" />
                <span>{erro}</span>
              </div>
            )}

            {/* Formulário de Acesso */}
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="block text-xs font-bold text-[#E2C17C] uppercase tracking-wider mb-2">
                  Senha de Acesso Clínico
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#A38F7A]">
                    <Lock className="h-4 w-4" />
                  </div>
                  <input
                    type={mostrarSenha ? 'text' : 'password'}
                    required
                    autoFocus
                    placeholder="Digite sua senha..."
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    className="w-full pl-10 pr-11 py-3.5 bg-[#2B1A11] border border-[#E2C17C]/30 focus:border-[#E2C17C] focus:ring-2 focus:ring-[#E2C17C]/25 rounded-2xl text-sm text-[#FAF5F0] placeholder-[#8A7564] outline-none transition-all shadow-inner"
                  />
                  <button
                    type="button"
                    onClick={() => setMostrarSenha(!mostrarSenha)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#A38F7A] hover:text-[#E2C17C] transition-colors"
                    title={mostrarSenha ? 'Ocultar senha' : 'Ver senha'}
                  >
                    {mostrarSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Opção Lembrar */}
              <div className="flex items-center justify-between text-xs text-[#C4B2A2]">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={lembrar}
                    onChange={(e) => setLembrar(e.target.checked)}
                    className="rounded border-[#E2C17C]/40 bg-[#2B1A11] text-[#C99C48] focus:ring-0 cursor-pointer"
                  />
                  <span>Lembrar neste computador</span>
                </label>

                <span className="text-[11px] text-[#A38F7A] flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#E2C17C]" />
                  <span>Acesso Seguro</span>
                </span>
              </div>

              {/* Botão de Ação Ouro */}
              <button
                type="submit"
                disabled={loading}
                className="w-full mt-2 py-3.5 px-6 rounded-2xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] font-extrabold text-sm tracking-wide shadow-[0_8px_25px_rgba(226,193,124,0.35)] hover:shadow-[0_10px_30px_rgba(226,193,124,0.5)] hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-[#24150D] border-t-transparent rounded-full animate-spin" />
                    <span>Autenticando...</span>
                  </div>
                ) : (
                  <>
                    <span>Entrar no Consultório</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>

            {/* Rodapé de Segurança */}
            <div className="mt-8 pt-6 border-t border-[#E2C17C]/15 flex items-center justify-center gap-2 text-[11px] text-[#8A7564]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#E2C17C]" />
              <span>Sessão Nativa Segura · Tauri v2 & Rust · Dados Criptografados</span>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
}
