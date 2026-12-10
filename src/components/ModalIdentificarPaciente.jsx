import React, { useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { MASTER_ADMIN_CPF, CLINIC_WHATSAPP_DEFAULT, STORAGE_KEYS } from '../lib/constants';
import { validarSenhaAdmin } from '../lib/authCrypto';
import { verificarBloqueio, registrarFalha, limparTentativas } from '../lib/rateLimiter';
import { secureStorage } from '../lib/secureStorage';
import { User, Phone, KeyRound, X, ArrowRight, AlertCircle } from 'lucide-react';
import Logo3D from './Logo3D';
import ModalEsqueciPin from './ModalEsqueciPin';

export default function ModalIdentificarPaciente({ isOpen, onClose, onIdentificado }) {
  const [identificador, setIdentificador] = useState('');
  const [codigoAcesso, setCodigoAcesso] = useState('');
  const [modalEsqueciPinAberto, setModalEsqueciPinAberto] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState('');

  if (!isOpen) return null;

  async function handleLogin(e) {
    e.preventDefault();
    setErro('');

    const limpoId = identificador.replace(/\D/g, '');
    const codLimpo = codigoAcesso.trim();

    if (!limpoId || !codLimpo) {
      setErro('Preencha seu WhatsApp (ou CPF) e o código de acesso.');
      return;
    }

    setLoading(true);

    // Autenticação Segura da Dentista (Sem backdoors nem códigos triviais)
    // Exige validação via PostgreSQL RPC ou senha oficial configurada
    const isTentativaAdmin = limpoId === MASTER_ADMIN_CPF;
    if (isTentativaAdmin) {
      const senhaValida = await validarSenhaAdmin(isSupabaseConfigured ? supabase : null, codLimpo);

      if (senhaValida) {
        onIdentificado({
          tipo: 'admin',
          isMaster: true,
          nome: 'Dra. Lorena Dourado',
          cpf: MASTER_ADMIN_CPF,
          telefone: CLINIC_WHATSAPP_DEFAULT
        });
        onClose();
        setLoading(false);
        return;
      } else {
        setErro('Credenciais inválidas. Verifique os dados informados.');
        setLoading(false);
        return;
      }
    }

    // 1. Verificação de Bloqueio por Rate Limiting
    const statusBloqueio = verificarBloqueio(limpoId);
    if (statusBloqueio.bloqueado) {
      setErro(`Muitas tentativas incorretas. Conta bloqueada por segurança. Tente novamente em ${statusBloqueio.minutosRestantes} minuto(s).`);
      setLoading(false);
      return;
    }

    try {
      let pacienteEncontrado = null;

      if (isSupabaseConfigured && navigator.onLine) {
        // Tenta identificar via RPC protegida contra Força Bruta no PostgreSQL
        const { data: rpcData, error: rpcError } = await supabase.rpc('identificar_paciente', {
          p_identificador: limpoId,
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
          return (tel && (tel === limpoId || tel.endsWith(limpoId) || limpoId.endsWith(tel))) || (cpf && cpf === limpoId);
        });
      }

      if (!pacienteEncontrado) {
        const resFalha = await registrarFalha(limpoId);
        if (resFalha.bloqueado) {
          setErro(`Limite de tentativas excedido (5 tentativas). Sua conta foi bloqueada por 15 minutos por segurança.`);
        } else {
          setErro(`Dados não encontrados. Verifique seu número e o código de acesso. (${resFalha.tentativasRestantes} tentativa(s) restante(s))`);
        }
        setLoading(false);
        return;
      }

      limparTentativas(limpoId);
      onIdentificado(pacienteEncontrado);
      onClose();
    } catch (err) {
      console.error('Erro na identificação do paciente:', err);
      setErro('Não foi possível verificar seu acesso agora. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl max-w-sm w-full shadow-2xl border border-[#EADBCE] overflow-hidden">
        {/* Header com Logo 3D */}
        <div className="bg-[#5A3E2D] p-5 text-white text-center relative">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="flex justify-center mb-2">
            <Logo3D size="sm" withBadge={true} interactive={false} />
          </div>
          <h3 className="text-base font-extrabold text-[#FAF5F0]">Identificação do Paciente</h3>
          <p className="text-[11px] text-[#D8C4B2]">Acesse suas fotos de evolução e consultas</p>
        </div>

        {/* Formulário */}
        <form onSubmit={handleLogin} className="p-6 space-y-4">
          {erro && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>{erro}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Seu WhatsApp ou CPF
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
              <input
                type="text"
                required
                placeholder="Ex: (74) 99999-9999"
                value={identificador}
                onChange={(e) => setIdentificador(e.target.value)}
                className="w-full pl-10 pr-3 py-2.5 text-sm border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#A38F7A] bg-stone-50"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-stone-700">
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
                type="text"
                required
                maxLength={64}
                placeholder="Ex: 729143"
                value={codigoAcesso}
                onChange={(e) => setCodigoAcesso(e.target.value)}
                className="w-full pl-10 pr-3 py-2.5 text-sm border border-stone-300 rounded-xl focus:ring-2 focus:ring-[#A38F7A] bg-stone-50 tracking-widest font-mono"
              />
            </div>
            <p className="text-[10px] text-stone-400 mt-1">
              Código fornecido pela Dra. Lorena após sua consulta.
            </p>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-[#5A3E2D] hover:bg-[#473022] text-white text-xs font-extrabold rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
          >
            {loading ? 'Verificando...' : 'Carregar Meu Prontuário'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Modal de Recuperação de PIN */}
      <ModalEsqueciPin
        isOpen={modalEsqueciPinAberto}
        onClose={() => setModalEsqueciPinAberto(false)}
        identificadorInicial={identificador}
      />
    </div>
  );
}
