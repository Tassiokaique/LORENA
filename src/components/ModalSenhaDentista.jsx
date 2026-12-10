import React, { useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { validarSenhaAdmin } from '../lib/authCrypto';
import { Lock, X, ArrowRight, AlertCircle, ShieldCheck } from 'lucide-react';
import Logo3D from './Logo3D';

export default function ModalSenhaDentista({ isOpen, onClose, onSuccess }) {
  const [senha, setSenha] = useState('');
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState('');

  if (!isOpen) return null;

  async function handleValidarSenha(e) {
    e.preventDefault();
    setErro('');
    if (!senha.trim()) return;

    setLoading(true);
    try {
      const isValid = await validarSenhaAdmin(isSupabaseConfigured ? supabase : null, senha, {
        usarTokenSessao: true,
      });

      if (!isValid) {
        setErro('Senha incorreta. Verifique e tente novamente.');
        setLoading(false);
        return;
      }

      onSuccess();
      onClose();
    } catch (err) {
      console.error('Erro ao validar senha da dentista:', err);
      setErro('Erro ao verificar senha.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl max-w-sm w-full shadow-2xl border border-[#EADBCE] overflow-hidden">
        {/* Header Nobre */}
        <div className="bg-gradient-to-b from-[#5A3E2D] to-[#3D281C] p-6 text-white text-center relative">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="flex justify-center mb-2">
            <Logo3D size="sm" withBadge={true} interactive={false} />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/10 border border-white/20 text-[#FFE7AF] text-[10px] font-bold tracking-widest uppercase mb-1">
            <ShieldCheck className="h-3 w-3" />
            Exclusivo Dra. Lorena
          </div>
          <h3 className="text-base font-extrabold text-[#FAF5F0]">Acesso ao Painel Clínico</h3>
          <p className="text-[11px] text-[#D8C4B2]">Digite sua senha de dentista para gerenciar a clínica</p>
        </div>

        {/* Formulário */}
        <form onSubmit={handleValidarSenha} className="p-6 space-y-4">
          {erro && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>{erro}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Senha de Acesso Clínico
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
              <input
                type="password"
                required
                autoFocus
                placeholder="Digite sua senha..."
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                className="w-full pl-10 pr-3 py-2.5 text-sm border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#A38F7A] bg-stone-50"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-gradient-to-r from-[#5A3E2D] to-[#3D281C] hover:brightness-110 text-white text-xs font-extrabold rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
          >
            {loading ? 'Validando...' : 'Entrar no Painel Clínico'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
