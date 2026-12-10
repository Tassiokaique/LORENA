import { useState, useEffect, useCallback } from 'react';
import { CLINIC_WHATSAPP_DEFAULT, MASTER_ADMIN_CPF } from '../lib/constants.js';
import {
  obterSessaoSalva,
  salvarSessao,
  encerrarSessao,
} from '../lib/authService.js';

function isTauriEnvironment() {
  if (typeof window !== 'object' || window === null) return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

/**
 * Detecta se a aplicação está rodando em modo Software Desktop (Tauri ou `?software=true`).
 *
 * @param {boolean} [isTauri]
 * @param {string} [search='']
 * @returns {boolean}
 */
export function detectIsDesktop(isTauri = isTauriEnvironment(), search = '') {
  if (isTauri) return true;
  if (!search || typeof search !== 'string') return false;
  try {
    return new URLSearchParams(search).get('software') === 'true';
  } catch {
    return false;
  }
}

/**
 * Remove o parâmetro legado/inseguro `?admin` da query string preservando os demais parâmetros.
 *
 * @param {string} [search='']
 * @returns {{ changed: boolean, nextSearch: string }}
 */
export function sanitizeAdminSearchParams(search = '') {
  if (!search || typeof search !== 'string') {
    return { changed: false, nextSearch: '' };
  }
  const params = new URLSearchParams(search);
  if (!params.has('admin')) {
    return { changed: false, nextSearch: search };
  }
  params.delete('admin');
  const serialized = params.toString();
  return {
    changed: true,
    nextSearch: serialized ? `?${serialized}` : '',
  };
}

/**
 * Resolve a sessão inicial considerando que o modo Desktop exige autenticação explícita.
 *
 * @param {object} [options]
 * @param {boolean} [options.isDesktop=false]
 * @param {() => object | null} [options.readSession=obterSessaoSalva]
 * @returns {object | null}
 */
export function getInitialSession({ isDesktop = false, readSession = obterSessaoSalva } = {}) {
  if (isDesktop) return null;
  try {
    const saved = readSession();
    return saved && typeof saved === 'object' ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Deriva os sinalizadores de exibição (painel da dentista, banner de preview ou portal do paciente).
 *
 * @param {object | null | undefined} sessao
 * @param {string} modoVisualizacao
 */
export function getSessionModeResolution(sessao, modoVisualizacao) {
  const isAdminSession = sessao?.tipo === 'admin';
  const isPacienteSession = sessao?.tipo === 'paciente';

  return {
    isAdminSession,
    isPacienteSession,
    exibirPainelDentista: isAdminSession && modoVisualizacao !== 'paciente',
    exibirBannerPreviewPaciente: isAdminSession && modoVisualizacao === 'paciente',
    pacienteAtual: isPacienteSession ? sessao.paciente || null : null,
  };
}

/**
 * Constrói o objeto de sessão administrativa da Conta Mestre usando constantes centralizadas.
 *
 * @param {object} [resultado={}]
 */
export function buildMasterAdminSessionData(resultado = {}) {
  return {
    tipo: 'admin',
    isMaster: true,
    nome: resultado?.nome || 'Dra. Lorena Dourado',
    cpf: resultado?.cpf || MASTER_ADMIN_CPF,
    telefone: resultado?.telefone || CLINIC_WHATSAPP_DEFAULT,
  };
}

/**
 * Hook de gerenciamento de sessão autenticada, modo Desktop/Mobile e alternância Dentista/Paciente.
 */
export function useAppSession() {
  const isDesktop = detectIsDesktop(
    isTauriEnvironment(),
    typeof window !== 'undefined' ? window.location.search : ''
  );

  const [sessao, setSessao] = useState(() => getInitialSession({ isDesktop }));
  const [boasVindasAtiva, setBoasVindasAtiva] = useState(false);
  const [modoVisualizacao, setModoVisualizacao] = useState(() =>
    isDesktop ? 'dentista' : 'auto'
  );

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !window.location?.search ||
      typeof window.history?.replaceState !== 'function'
    ) {
      return;
    }

    const { changed, nextSearch } = sanitizeAdminSearchParams(window.location.search);
    if (changed) {
      const novaUrl =
        window.location.pathname + nextSearch + (window.location.hash || '');
      window.history.replaceState({}, '', novaUrl);
    }
  }, []);

  const handleDesktopLoginSuccess = useCallback(() => {
    const dados = { tipo: 'admin' };
    salvarSessao(dados);
    setSessao(dados);
    setModoVisualizacao('dentista');
    setBoasVindasAtiva(true);
  }, []);

  const handleLoginAdminSuccess = useCallback((dadosCustom = null) => {
    const dados = {
      tipo: 'admin',
      ...(dadosCustom && typeof dadosCustom === 'object' ? dadosCustom : {}),
    };
    salvarSessao(dados);
    setSessao(dados);
    setModoVisualizacao('dentista');
    setBoasVindasAtiva(false);
  }, []);

  const handlePacienteIdentificado = useCallback((resultado) => {
    if (resultado?.tipo === 'admin') {
      const dados = buildMasterAdminSessionData(resultado);
      salvarSessao(dados);
      setSessao(dados);
      setModoVisualizacao('dentista');
      setBoasVindasAtiva(false);
      return;
    }

    const dados = { tipo: 'paciente', paciente: resultado };
    salvarSessao(dados);
    setSessao(dados);
  }, []);

  const handleLogout = useCallback(() => {
    encerrarSessao();
    setSessao(null);
    setModoVisualizacao(isDesktop ? 'dentista' : 'auto');
    setBoasVindasAtiva(false);
  }, [isDesktop]);

  const resolution = getSessionModeResolution(sessao, modoVisualizacao);

  return {
    isDesktop,
    sessao,
    boasVindasAtiva,
    setBoasVindasAtiva,
    modoVisualizacao,
    setModoVisualizacao,
    ...resolution,
    handleDesktopLoginSuccess,
    handleLoginAdminSuccess,
    handlePacienteIdentificado,
    handleLogout,
  };
}

export default useAppSession;
