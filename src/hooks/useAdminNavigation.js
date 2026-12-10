import { useState, useCallback, useRef, useEffect } from 'react';
import { useHistoryNavigation } from './useHistoryNavigation.js';

export const ADMIN_SUBPAGE_IDS = Object.freeze([
  'agenda',
  'pacientes',
  'financeiro',
  'apresentacao',
  'conteudos',
  'anamnese_config',
]);

export const ADMIN_MODULES = Object.freeze([
  {
    id: 'agenda',
    kind: 'subpage',
    navLabel: 'Agenda',
    badgeText: 'Agenda',
    title: 'Agenda & Consultas Clínicas',
    subtitle: 'Agendamentos de hoje, horários marcados e novas solicitações',
    iconKey: 'calendar',
    highlight: true,
  },
  {
    id: 'pacientes',
    kind: 'subpage',
    navLabel: 'Pacientes',
    badgeText: 'Prontuários',
    title: 'Pacientes & Prontuários Digitais',
    subtitle: 'Cadastro de pacientes, histórico clínico e fotos de evolução',
    iconKey: 'users',
    iconBg: 'bg-[#FAF5F0]',
    iconColor: 'text-[#5A3E2D]',
  },
  {
    id: 'financeiro',
    kind: 'subpage',
    navLabel: 'Financeiro',
    badgeText: 'Financeiro',
    title: 'Fluxo de Caixa & Financeiro',
    subtitle: 'Controle de receitas, despesas, pagamentos e relatórios',
    iconKey: 'dollar',
    iconBg: 'bg-emerald-50',
    iconColor: 'text-emerald-700',
  },
  {
    id: 'apresentacao',
    kind: 'subpage',
    navLabel: 'Quem Sou Eu',
    badgeText: 'Portfólio',
    title: 'Quem Sou Eu & Portfólio de Trabalhos',
    subtitle: 'Editar biografia, foto oficial e adicionar/apagar fotos e vídeos',
    iconKey: 'camera',
    navIconKey: 'sparkles',
    iconBg: 'bg-[#FAF5F0]',
    iconColor: 'text-[#8C5C4A]',
  },
  {
    id: 'conteudos',
    kind: 'subpage',
    navLabel: 'Conteúdos',
    badgeText: 'Orientações',
    title: 'Mural de Conteúdos & Cuidados',
    subtitle: 'Publicar orientações pós-operatórias e dicas de saúde aos pacientes',
    iconKey: 'bookOpen',
    iconBg: 'bg-[#FAF5F0]',
    iconColor: 'text-[#5A3E2D]',
  },
  {
    id: 'anamnese_config',
    kind: 'subpage',
    navLabel: 'Anamnese',
    badgeText: 'Saúde',
    title: 'Gerenciador de Perguntas da Anamnese',
    subtitle: 'Adicionar, editar e reformular as perguntas de saúde feitas aos pacientes',
    iconKey: 'fileText',
    iconBg: 'bg-[#FAF5F0]',
    iconColor: 'text-[#8C5C4A]',
  },
  {
    id: 'modo_paciente',
    kind: 'action',
    badgeText: 'Modo Paciente',
    title: 'Visualizar Experiência do Paciente',
    subtitle: 'Navegue e teste o aplicativo exatamente como seus pacientes vêem',
    iconKey: 'eye',
    iconBg: 'bg-amber-50',
    iconColor: 'text-amber-700',
  },
  {
    id: 'config',
    kind: 'action',
    badgeText: 'Segurança',
    title: 'Configurações & Senha do Consultório',
    subtitle: 'Alterar senha de acesso, WhatsApp oficial e segurança de dados',
    iconKey: 'settings',
    iconBg: 'bg-stone-100',
    iconColor: 'text-stone-700',
  },
]);

export const ADMIN_NAV_TABS = Object.freeze([
  { id: 'menu', label: 'Início', iconKey: 'layoutGrid' },
  { id: 'agenda', label: 'Agenda', iconKey: 'calendar' },
  { id: 'pacientes', label: 'Pacientes', iconKey: 'users' },
  { id: 'financeiro', label: 'Financeiro', iconKey: 'dollar' },
  { id: 'conteudos', label: 'Conteúdos', iconKey: 'bookOpen' },
  { id: 'apresentacao', label: 'Quem Sou Eu', iconKey: 'sparkles' },
  { id: 'anamnese_config', label: 'Anamnese', iconKey: 'fileText' },
]);

/**
 * Valida se o identificador de subpágina administrativa é permitido, retornando `'menu'` caso contrário.
 *
 * @param {string} aba
 * @returns {string}
 */
export function sanitizeAdminSubpage(aba) {
  if (aba === 'menu') return 'menu';
  return ADMIN_SUBPAGE_IDS.includes(aba) ? aba : 'menu';
}

/**
 * Resolve a aba de destino ao receber um evento `popstate` enquanto o painel administrativo está ativo.
 * Retorna `null` se o estado pertencer ao portal do paciente (`historyState.aba`).
 *
 * @param {Record<string, any> | null | undefined} historyState
 * @returns {string | null}
 */
export function resolveAdminPopstateTarget(historyState) {
  if (historyState?.adminAba) {
    return sanitizeAdminSubpage(historyState.adminAba);
  }
  if (!historyState?.aba) {
    return 'menu';
  }
  return null;
}

function scrollPageToTop() {
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/**
 * Hook de navegação do painel administrativo integrado com o histórico do navegador via `useHistoryNavigation`.
 *
 * @param {object} [options]
 * @param {boolean} [options.enabled=true]
 */
export function useAdminNavigation({ enabled = true } = {}) {
  const [abaAtiva, setAbaAtiva] = useState('menu');
  const abaAtivaRef = useRef('menu');
  const prevEnabledRef = useRef(Boolean(enabled));

  const setAbaAtivaSync = useCallback((nextOrUpdater) => {
    const next =
      typeof nextOrUpdater === 'function'
        ? nextOrUpdater(abaAtivaRef.current)
        : nextOrUpdater;
    const sanitized = sanitizeAdminSubpage(next);
    abaAtivaRef.current = sanitized;
    setAbaAtiva(sanitized);
  }, []);

  const handleBackPopstate = useCallback(
    (event) => {
      const target = resolveAdminPopstateTarget(event?.state);
      if (target) {
        setAbaAtivaSync(target);
      }
    },
    [setAbaAtivaSync]
  );

  const { pushHistoryLayer, replaceHistoryLayer } = useHistoryNavigation({
    enabled,
    onBackPopstate: handleBackPopstate,
  });

  useEffect(() => {
    const wasDisabled = prevEnabledRef.current === false;
    const isEnabledNow = Boolean(enabled);
    prevEnabledRef.current = isEnabledNow;

    if (wasDisabled && isEnabledNow && typeof window !== 'undefined') {
      const currentState = window.history?.state;
      const currentAdminAba = currentState?.adminAba
        ? sanitizeAdminSubpage(currentState.adminAba)
        : null;
      if (abaAtivaRef.current !== 'menu' && currentAdminAba !== abaAtivaRef.current) {
        setAbaAtivaSync(currentAdminAba || 'menu');
      }
    }
  }, [enabled, setAbaAtivaSync]);

  const navegarParaAbaGestor = useCallback(
    (novaAba) => {
      const target = sanitizeAdminSubpage(novaAba);
      const currentAba = abaAtivaRef.current;
      if (target === currentAba) return;

      if (target !== 'menu') {
        const currentState = typeof window !== 'undefined' ? window.history?.state : null;
        const leavingPatientState = Boolean(currentState?.aba);

        if (currentAba === 'menu' || leavingPatientState) {
          if (
            leavingPatientState ||
            (currentState?.adminAba && currentState.adminAba !== 'menu')
          ) {
            replaceHistoryLayer({ adminAba: 'menu' }, '#gestao-menu');
          }
          pushHistoryLayer({ adminAba: target }, `#gestao-${target}`);
        } else {
          replaceHistoryLayer({ adminAba: target }, `#gestao-${target}`);
        }
      } else if (
        typeof window !== 'undefined' &&
        window.history?.state?.adminAba &&
        window.history.state.adminAba !== 'menu' &&
        typeof window.history.back === 'function'
      ) {
        window.history.back();
      }

      setAbaAtivaSync(target);
      scrollPageToTop();
    },
    [pushHistoryLayer, replaceHistoryLayer, setAbaAtivaSync]
  );

  const resetToMenu = useCallback(() => {
    setAbaAtivaSync('menu');
  }, [setAbaAtivaSync]);

  return {
    abaAtiva,
    setAbaAtiva: setAbaAtivaSync,
    navegarParaAbaGestor,
    resetToMenu,
  };
}

export default useAdminNavigation;
