import React, { useMemo } from 'react';
import {
  ShieldCheck,
  Calendar,
  Users,
  DollarSign,
  Camera,
  BookOpen,
  FileText,
  Eye,
  Settings,
  Clock,
} from 'lucide-react';
import CardMenu3D from '../CardMenu3D';
import { ADMIN_MODULES } from '../../hooks/useAdminNavigation.js';
import { secureStorage } from '../../lib/secureStorage';
import { STORAGE_KEYS } from '../../lib/constants';
import { getLocalDateISO, formatCurrencyBRL } from '../../lib/formatters';

const MODULE_ICONS = {
  calendar: Calendar,
  users: Users,
  dollar: DollarSign,
  camera: Camera,
  bookOpen: BookOpen,
  fileText: FileText,
  eye: Eye,
  settings: Settings,
};

/**
 * Tela inicial do painel administrativo exibindo todos os módulos de gestão em cartões 3D.
 */
export default function AdminMenuView({
  onSelectSubpage,
  onVerPaciente,
  onOpenConfig,
}) {
  const kpis = useMemo(() => {
    const hojeISO = getLocalDateISO();
    const mesAtual = hojeISO.slice(0, 7);

    let consultas = [];
    let pacientes = [];
    let transacoes = [];

    try {
      const agendaCache = secureStorage.getItem(STORAGE_KEYS.AGENDA_CACHE, []);
      if (Array.isArray(agendaCache)) consultas = agendaCache;
    } catch {
      consultas = [];
    }

    try {
      const pacientesCache = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, []);
      if (Array.isArray(pacientesCache)) pacientes = pacientesCache;
    } catch {
      pacientes = [];
    }

    try {
      const transacoesCache = secureStorage.getItem(STORAGE_KEYS.TRANSACOES_CACHE, []);
      if (Array.isArray(transacoesCache)) transacoes = transacoesCache;
    } catch {
      transacoes = [];
    }

    const consultasHoje = consultas.filter(
      (c) => c?.data === hojeISO && c?.status !== 'Cancelado'
    ).length;

    const solicitacoes = consultas.filter(
      (c) => c?.status === 'Solicitado'
    ).length;

    const receitaMes = transacoes
      .filter((t) => t?.tipo === 'entrada' && String(t?.data || '').startsWith(mesAtual))
      .reduce((acc, t) => acc + Number(t?.valor || 0), 0);

    return [
      {
        id: 'consultas-hoje',
        label: 'Consultas Hoje',
        value: String(consultasHoje),
        icon: Calendar,
        target: 'agenda',
      },
      {
        id: 'solicitacoes',
        label: 'Solicitações',
        value: String(solicitacoes),
        icon: Clock,
        target: 'agenda',
        highlight: solicitacoes > 0,
      },
      {
        id: 'pacientes',
        label: 'Pacientes',
        value: String(pacientes.length),
        icon: Users,
        target: 'pacientes',
      },
      {
        id: 'receita-mes',
        label: 'Receita do Mês',
        value: formatCurrencyBRL(receitaMes),
        icon: DollarSign,
        target: 'financeiro',
      },
    ];
  }, []);

  const handleModuleClick = (mod) => {
    if (mod.kind === 'subpage') {
      onSelectSubpage(mod.id);
      return;
    }
    if (mod.id === 'modo_paciente') {
      onVerPaciente();
      return;
    }
    if (mod.id === 'config') {
      onOpenConfig();
    }
  };

  return (
    <div className="space-y-6 animate-screen-enter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FAF5F0] border border-[#EADBCE] text-[#8C5C4A] text-[11px] font-bold uppercase tracking-wider mb-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#C99C48]" aria-hidden="true" />
            Painel de Gestão da Dentista
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#5A3E2D] tracking-tight">
            Acesso Rápido da Clínica
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Selecione um módulo administrativo abaixo para gerenciar o consultório:
          </p>
        </div>
        <span className="text-[11px] font-bold text-[#A38F7A] uppercase tracking-wider bg-[#FAF5F0] px-3 py-1 rounded-full border border-[#EADBCE] self-start sm:self-auto shadow-2xs">
          {ADMIN_MODULES.length} Módulos de Gestão
        </span>
      </div>

      {/* Resumo rápido da clínica */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map((kpi) => {
          const KpiIcon = kpi.icon;
          return (
            <button
              key={kpi.id}
              type="button"
              onClick={() => onSelectSubpage(kpi.target)}
              className="bg-white border border-[#EADBCE] hover:border-[#C99C48] rounded-2xl p-3.5 sm:p-4 text-left shadow-2xs transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#8C5C4A]">
                  {kpi.label}
                </span>
                <span
                  className={`w-7 h-7 rounded-xl flex items-center justify-center border transition-colors ${
                    kpi.highlight
                      ? 'bg-[#FFF8E7] border-[#C99C48]/50 text-[#9E6B1E]'
                      : 'bg-[#FAF5F0] border-[#EADBCE] text-[#5A3E2D]'
                  }`}
                >
                  <KpiIcon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>
              <p className="text-lg sm:text-xl font-extrabold text-[#5A3E2D] tracking-tight truncate">
                {kpi.value}
              </p>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-3.5">
        {ADMIN_MODULES.map((mod) => {
          const Icon = MODULE_ICONS[mod.iconKey] || Settings;
          return (
            <CardMenu3D
              key={mod.id}
              icon={Icon}
              badgeText={mod.badgeText}
              title={mod.title}
              subtitle={mod.subtitle}
              highlight={Boolean(mod.highlight)}
              iconBg={mod.iconBg}
              iconColor={mod.iconColor}
              onClick={() => handleModuleClick(mod)}
            />
          );
        })}
      </div>
    </div>
  );
}
