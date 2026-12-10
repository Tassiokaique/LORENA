import React from 'react';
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
} from 'lucide-react';
import CardMenu3D from '../CardMenu3D';
import { ADMIN_MODULES } from '../../hooks/useAdminNavigation.js';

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

      <div className="flex flex-col gap-3 sm:gap-3.5 max-w-2xl mx-auto">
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
