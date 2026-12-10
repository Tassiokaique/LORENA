import React from 'react';
import {
  LayoutGrid,
  Calendar,
  Users,
  DollarSign,
  BookOpen,
  Sparkles,
  FileText,
  Eye,
  Settings,
  LogOut,
} from 'lucide-react';
import Logo3D from '../Logo3D';
import BackToMenuButton from '../shared/BackToMenuButton.jsx';
import { ADMIN_NAV_TABS } from '../../hooks/useAdminNavigation.js';

const NAV_ICONS = {
  layoutGrid: LayoutGrid,
  calendar: Calendar,
  users: Users,
  dollar: DollarSign,
  bookOpen: BookOpen,
  sparkles: Sparkles,
  fileText: FileText,
};

/**
 * Cabeçalho oficial do painel clínico da dentista com identidade visual, navegação por abas e ações rápidas.
 */
export default function AdminHeader({
  abaAtiva,
  isMaster = false,
  onNavigate,
  onVerPaciente,
  onOpenConfig,
  onLogout,
}) {
  return (
    <header className="no-print bg-white/95 backdrop-blur-md border-b border-[#EADBCE] sticky top-0 z-40 shadow-xs">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 h-16 sm:h-18 flex items-center justify-between gap-2 sm:gap-4">
        <div
          onClick={() => onNavigate('menu')}
          className="flex items-center gap-2 sm:gap-2.5 cursor-pointer group flex-shrink-0"
          title="Voltar ao Menu Principal de Gestão"
        >
          <Logo3D size="sm" withBadge={true} interactive={true} />
          <div className="flex flex-col justify-center">
            <div className="flex items-center gap-1.5 flex-nowrap">
              <h1 className="text-xs sm:text-base font-extrabold text-[#5A3E2D] leading-tight tracking-tight whitespace-nowrap group-hover:text-[#422B1E] transition-colors">
                Dra. Lorena Dourado
              </h1>
              {isMaster && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-gradient-to-r from-[#F6D38B]/30 to-[#E2C17C]/30 border border-[#E2C17C]/50 text-[#8C5C4A] text-[9px] font-extrabold uppercase tracking-wider whitespace-nowrap">
                  👑 Mestre
                </span>
              )}
            </div>
            <p className="text-[9px] sm:text-[10px] font-bold text-[#A38F7A] tracking-wider uppercase">
              Gestão Clínica
            </p>
          </div>
        </div>

        <nav className="hidden md:flex items-center gap-1 bg-[#FAF5F0] p-1 rounded-2xl border border-[#EADBCE]">
          {ADMIN_NAV_TABS.map((tab) => {
            const Icon = NAV_ICONS[tab.iconKey] || LayoutGrid;
            const active = abaAtiva === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onNavigate(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white text-[#5A3E2D] shadow-xs'
                    : 'text-stone-600 hover:text-stone-900 hover:bg-[#F3ECE2]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-[#A38F7A]" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
          {abaAtiva !== 'menu' && (
            <BackToMenuButton
              variant="header"
              label="Menu"
              title="Voltar ao Menu Principal de Gestão"
              onClick={() => onNavigate('menu')}
            />
          )}

          <button
            type="button"
            onClick={onVerPaciente}
            title="Visualizar o aplicativo como se fosse paciente"
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 bg-[#FAF5F0] hover:bg-[#F3ECE2] text-[#5A3E2D] text-xs font-bold rounded-xl transition-colors border border-[#EADBCE] cursor-pointer shadow-2xs"
          >
            <Eye className="h-3.5 w-3.5 text-[#8C5C4A]" aria-hidden="true" />
            <span className="hidden sm:inline">Ver Paciente</span>
          </button>

          <button
            type="button"
            onClick={onOpenConfig}
            title="Configurações do Consultório"
            aria-label="Configurações do Consultório"
            className="p-2 text-stone-500 hover:text-[#5A3E2D] hover:bg-[#FAF5F0] rounded-xl transition-colors cursor-pointer border border-transparent hover:border-[#EADBCE]"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onLogout}
            title="Bloquear / Sair do Consultório"
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-xl transition-colors cursor-pointer border border-rose-200/60"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Sair</span>
          </button>
        </div>
      </div>
    </header>
  );
}
