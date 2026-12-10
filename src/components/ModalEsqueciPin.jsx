import React, { useState, useEffect } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { CLINIC_WHATSAPP_DEFAULT } from '../lib/constants';
import { KeyRound, Phone, X, MessageCircle, ArrowRight, ShieldCheck, CheckCircle2, AlertCircle } from 'lucide-react';
import Logo3D from './Logo3D';

export default function ModalEsqueciPin({ isOpen, onClose, identificadorInicial = '' }) {
  const [identificador, setIdentificador] = useState(identificadorInicial || '');
  const [loading, setLoading] = useState(false);
  const [solicitado, setSolicitado] = useState(false);
  const [nomePaciente, setNomePaciente] = useState('');
  const [whatsappClinica, setWhatsappClinica] = useState(CLINIC_WHATSAPP_DEFAULT);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (isOpen) {
      setIdentificador(identificadorInicial || '');
      setErro('');
      setSolicitado(false);
      setNomePaciente('');
    }
  }, [isOpen, identificadorInicial]);

  if (!isOpen) return null;

  function handleClose() {
    setErro('');
    setSolicitado(false);
    if (typeof onClose === 'function') {
      onClose();
    }
  }

  async function handleSolicitar(e) {
    if (e) e.preventDefault();
    setErro('');
    const idLimpo = identificador.replace(/\D/g, '');

    if (idLimpo.length < 8) {
      setErro('Por favor, informe seu WhatsApp completo com DDD ou seu CPF.');
      return;
    }

    setLoading(true);
    try {
      let clinicaWhats = CLINIC_WHATSAPP_DEFAULT;
      let nomeEncontrado = '';

      if (isSupabaseConfigured && navigator.onLine) {
        // Tenta registrar solicitação no banco via RPC
        const { data, error } = await supabase.rpc('solicitar_reenvio_pin', {
          p_identificador: idLimpo
        });

        if (!error && data) {
          if (data.whatsapp_clinica) clinicaWhats = data.whatsapp_clinica;
          if (data.nome) nomeEncontrado = data.nome;
        }
      }

      setWhatsappClinica(clinicaWhats);
      setNomePaciente(nomeEncontrado);
      setSolicitado(true);
    } catch (err) {
      console.warn('Erro ao processar solicitação de PIN:', err);
      setSolicitado(true);
    } finally {
      setLoading(false);
    }
  }

  function abrirWhatsAppClinica() {
    const idLimpo = identificador.replace(/\D/g, '');
    const numWhats = whatsappClinica.replace(/\D/g, '') || CLINIC_WHATSAPP_DEFAULT;
    const numCompleto = numWhats.length <= 11 ? `55${numWhats}` : numWhats;
    const saudacao = nomePaciente ? `Olá Dra. Lorena! Sou ${nomePaciente.split(' ')[0]}.` : 'Olá Dra. Lorena!';
    
    const texto = encodeURIComponent(
      `${saudacao} 😊\n\nEsqueci meu código de acesso (PIN) ao Portal do Paciente.\n📱 Meu WhatsApp / CPF cadastrado é: *${identificador.trim() || idLimpo}*\n\nPor favor, poderia me reenviar o meu código de acesso?`
    );

    window.open(`https://wa.me/${numCompleto}?text=${texto}`, '_blank');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl max-w-sm w-full shadow-2xl border border-[#EADBCE] overflow-hidden text-stone-800">
        
        {/* Topo Nobre com Logo 3D */}
        <div className="bg-gradient-to-b from-[#5A3E2D] to-[#3D281C] p-6 text-white text-center relative overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(216,196,178,0.2),transparent_70%)] pointer-events-none" />
          
          <button
            onClick={handleClose}
            className="absolute top-4 right-4 p-1 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10 transition-colors"
            title="Fechar"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex justify-center mb-2">
            <Logo3D size="sm" withBadge={true} interactive={false} />
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/10 border border-white/20 text-[#FFE7AF] text-[10px] font-bold tracking-widest uppercase mb-1">
            <KeyRound className="h-3 w-3" />
            Recuperação de Acesso
          </div>

          <h3 className="text-base font-extrabold text-[#FAF5F0] tracking-tight">
            Esqueceu seu PIN?
          </h3>
          <p className="text-[11px] text-[#D8C4B2] mt-0.5">
            Reenviaremos seu código diretamente para seu WhatsApp
          </p>
        </div>

        {/* Corpo do Modal */}
        <div className="p-6">
          {!solicitado ? (
            <form onSubmit={handleSolicitar} className="space-y-4">
              <div className="bg-[#FAF8F5] p-3 rounded-2xl border border-[#EADBCE] text-[11px] text-stone-600 leading-relaxed flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-[#C99C48] flex-shrink-0 mt-0.5" />
                <span>
                  Por sigilo médico e proteção aos seus dados de saúde, seu PIN é enviado exclusivamente para o seu número de WhatsApp cadastrado.
                </span>
              </div>

              {erro && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-700 animate-in fade-in duration-200">
                  <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                  <span>{erro}</span>
                </div>
              )}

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
                    placeholder="Ex: (74) 99999-9999 ou CPF"
                    value={identificador}
                    onChange={(e) => setIdentificador(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-[#FAF8F5] border border-[#EADBCE] focus:border-[#C99C48] focus:ring-2 focus:ring-[#C99C48]/20 rounded-2xl text-xs sm:text-sm text-stone-900 outline-none transition-all"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] font-extrabold text-xs sm:text-sm shadow-md hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <span>Localizando cadastro...</span>
                ) : (
                  <>
                    <span>Prosseguir para Reenvio</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleClose}
                className="w-full text-center text-xs font-semibold text-stone-500 hover:text-stone-800 transition-colors pt-1"
              >
                Lembrei meu PIN / Voltar ao Login
              </button>
            </form>
          ) : (
            <div className="space-y-4 text-center animate-in fade-in zoom-in-95 duration-200">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>

              <div>
                <h4 className="text-sm font-bold text-stone-800">
                  {nomePaciente ? `Olá, ${nomePaciente.split(' ')[0]}!` : 'Pronto para Reenviar!'}
                </h4>
                <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                  Clique no botão abaixo para abrir o WhatsApp oficial da Dra. Lorena com a solicitação pronta. Você receberá seu código de acesso em instantes.
                </p>
              </div>

              <button
                type="button"
                onClick={abrirWhatsAppClinica}
                className="w-full py-3.5 rounded-2xl bg-[#25D366] hover:bg-[#20bd5a] text-white font-extrabold text-xs sm:text-sm shadow-md hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Reenviar pelo WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleClose}
                className="w-full text-center text-xs font-semibold text-stone-500 hover:text-stone-800 transition-colors pt-1"
              >
                Concluir e Voltar ao Login
              </button>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
