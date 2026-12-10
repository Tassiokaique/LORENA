import React, { useState, useEffect } from 'react';
import { Save, Lock, KeyRound, AlertCircle, RefreshCw } from 'lucide-react';
import ModalShell from '../shared/ModalShell.jsx';
import PasswordInput from '../shared/PasswordInput.jsx';
import { STORAGE_KEYS } from '../../lib/constants.js';
import { secureStorage } from '../../lib/secureStorage.js';
import {
  salvarConfigClinica,
  shouldTriggerAdminPasswordUpdate,
} from '../../lib/clinicaConfigService.js';
import {
  isAutoUpdaterSupported,
  verificarAtualizacaoDesktop,
} from '../../lib/updaterService.js';

/**
 * Modal de configurações da clínica (WhatsApp oficial e alteração segura da senha administrativa).
 * Nunca exibe ou re-hasheia o hash armazenado no banco.
 */
export default function ModalConfigClinica({
  isOpen,
  onClose,
  whatsappClinica = '',
  onWhatsappSaved,
}) {
  const [whatsappInput, setWhatsappInput] = useState(whatsappClinica || '');
  const [novaSenhaAdmin, setNovaSenhaAdmin] = useState('');
  const [senhaAtual, setSenhaAtual] = useState('');
  const [exigirSenhaAtual, setExigirSenhaAtual] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [verificandoUpdate, setVerificandoUpdate] = useState(false);
  const [erro, setErro] = useState('');
  const updaterDisponivel = isAutoUpdaterSupported();

  useEffect(() => {
    if (!isOpen) return;
    setWhatsappInput(whatsappClinica || '');
    setNovaSenhaAdmin('');
    setSenhaAtual('');
    setErro('');
    const storedPwd = String(secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD, '') || '').trim();
    setExigirSenhaAtual(!storedPwd);
  }, [isOpen, whatsappClinica]);

  const mostrarCampoSenhaAtual =
    exigirSenhaAtual && shouldTriggerAdminPasswordUpdate(novaSenhaAdmin);

  async function handleSubmit(e) {
    e.preventDefault();
    setErro('');
    setSalvando(true);

    try {
      const res = await salvarConfigClinica({
        whatsappClinica: whatsappInput,
        novaSenhaAdmin,
        senhaAtual,
      });

      if (!res.ok) {
        if (res.passwordUpdated) {
          setNovaSenhaAdmin('');
          setSenhaAtual('');
          const storedPwd = String(secureStorage.getItem(STORAGE_KEYS.ADMIN_PWD, '') || '').trim();
          setExigirSenhaAtual(!storedPwd);
          setErro(
            `Senha alterada com sucesso, mas não foi possível salvar o WhatsApp: ${
              res.erro || 'tente salvar novamente.'
            }`
          );
          return;
        }
        if (/senha atual|recusada/i.test(res.erro || '')) {
          setExigirSenhaAtual(true);
        }
        setErro(res.erro || 'Não foi possível salvar as configurações.');
        return;
      }

      onWhatsappSaved?.(res.whatsappClinica ?? whatsappInput.trim());
      setNovaSenhaAdmin('');
      setSenhaAtual('');
      onClose?.();
    } catch (err) {
      setErro(err?.message || 'Erro inesperado ao salvar configurações.');
    } finally {
      setSalvando(false);
    }
  }

  const handleClose = () => {
    if (!salvando && !verificandoUpdate) {
      onClose?.();
    }
  };

  async function handleVerificarAtualizacao() {
    setVerificandoUpdate(true);
    try {
      await verificarAtualizacaoDesktop({ silent: false });
    } finally {
      setVerificandoUpdate(false);
    }
  }

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={handleClose}
      title="Configurações da Clínica"
      subtitle="Dra. Lorena Dourado - Odontologia"
      maxWidthClass="max-w-md"
      closeLabel="Fechar configurações"
      closeOnBackdrop={!salvando}
      closeOnEscape={!salvando}
      showCloseButton={!salvando}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {erro && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{erro}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="config-whatsapp-clinica"
            className="block text-xs font-semibold text-stone-700 mb-1"
          >
            WhatsApp Oficial da Clínica (com DDD)
          </label>
          <input
            id="config-whatsapp-clinica"
            type="text"
            placeholder="Ex: 74981084027"
            value={whatsappInput}
            onChange={(e) => setWhatsappInput(e.target.value)}
            disabled={salvando}
            className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl bg-stone-50 text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#A38F7A]"
          />
        </div>

        <div>
          <label
            htmlFor="config-nova-senha-admin"
            className="block text-xs font-semibold text-stone-700 mb-1"
          >
            Nova Senha de Acesso da Dentista (opcional)
          </label>
          <PasswordInput
            id="config-nova-senha-admin"
            placeholder="Deixe em branco para manter a senha atual"
            value={novaSenhaAdmin}
            onChange={(e) => setNovaSenhaAdmin(e.target.value)}
            autoComplete="new-password"
            disabled={salvando}
            leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
          />
          <p className="text-[11px] text-stone-400 mt-1">
            Preencha apenas se desejar alterar a senha administrativa (mínimo 6 caracteres).
          </p>
        </div>

        {mostrarCampoSenhaAtual && (
          <div>
            <label
              htmlFor="config-senha-atual-admin"
              className="block text-xs font-semibold text-stone-700 mb-1"
            >
              Senha Atual da Dentista
            </label>
            <PasswordInput
              id="config-senha-atual-admin"
              placeholder="Informe a senha atual para confirmar"
              value={senhaAtual}
              onChange={(e) => setSenhaAtual(e.target.value)}
              autoComplete="current-password"
              required
              disabled={salvando}
              leftIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
            />
          </div>
        )}

        {updaterDisponivel && (
          <div className="p-3 rounded-xl bg-[#FAF5F0] border border-[#EADBCE] flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-[#5A3E2D]">Atualizações do Aplicativo</p>
              <p className="text-[11px] text-stone-500">
                Verifica e instala novas versões diretamente pelo programa.
              </p>
            </div>
            <button
              type="button"
              onClick={handleVerificarAtualizacao}
              disabled={verificandoUpdate || salvando}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-white border border-[#D8C4B2] text-[#5A3E2D] hover:bg-[#F3E8DE] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${verificandoUpdate ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{verificandoUpdate ? 'Buscando...' : 'Verificar'}</span>
            </button>
          </div>
        )}

        <div className="pt-2 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            disabled={salvando}
            className="px-4 py-2 text-xs font-bold text-stone-600 hover:bg-stone-100 rounded-xl transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={salvando}
            className="px-5 py-2 bg-[#5A3E2D] text-white text-xs font-bold rounded-xl shadow-md hover:bg-[#473022] transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{salvando ? 'Salvando...' : 'Salvar'}</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
