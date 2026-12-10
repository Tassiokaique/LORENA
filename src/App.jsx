import React, { useState, useEffect, lazy, Suspense } from 'react';
import { ShieldCheck } from 'lucide-react';
import SplashIntro from './components/SplashIntro';
import DesktopLogin from './components/DesktopLogin';
import DesktopWelcome from './components/DesktopWelcome';
import ModalIdentificarPaciente from './components/ModalIdentificarPaciente';
import ModalSenhaDentista from './components/ModalSenhaDentista';
import InstallPrompt from './components/InstallPrompt';
import { ErrorBoundary } from './components/ErrorBoundary';
import AdminHeader from './components/app/AdminHeader.jsx';
import AdminMenuView from './components/app/AdminMenuView.jsx';
import AdminSubpageLayout, {
  AdminSubpageLoadingFallback,
} from './components/app/AdminSubpageLayout.jsx';
import ModalConfigClinica from './components/app/ModalConfigClinica.jsx';
import { useAppSession } from './hooks/useAppSession.js';
import { useAdminNavigation } from './hooks/useAdminNavigation.js';
import { carregarWhatsappClinica } from './lib/clinicaConfigService.js';
import { isAutoUpdaterSupported, verificarAtualizacaoDesktop } from './lib/updaterService.js';

const Financeiro = lazy(() => import('./pages/Financeiro'));
const Pacientes = lazy(() => import('./pages/Pacientes'));
const Agenda = lazy(() => import('./pages/Agenda'));
const Conteudos = lazy(() => import('./pages/Conteudos'));
const Apresentacao = lazy(() => import('./pages/Apresentacao'));
const GerenciadorAnamnese = lazy(() => import('./components/GerenciadorAnamnese'));
const PortalPaciente = lazy(() => import('./pages/PortalPaciente'));

/**
 * Orquestrador principal da aplicação (Desktop Tauri e PWA Mobile).
 */
export default function App() {
  const {
    isDesktop,
    sessao,
    boasVindasAtiva,
    setBoasVindasAtiva,
    setModoVisualizacao,
    exibirPainelDentista,
    exibirBannerPreviewPaciente,
    pacienteAtual,
    handleDesktopLoginSuccess,
    handleLoginAdminSuccess,
    handlePacienteIdentificado,
    handleLogout,
  } = useAppSession();

  const {
    abaAtiva,
    navegarParaAbaGestor,
    resetToMenu,
  } = useAdminNavigation({ enabled: exibirPainelDentista });

  const [modalIdentificarAberto, setModalIdentificarAberto] = useState(false);
  const [modalSenhaDentistaAberto, setModalSenhaDentistaAberto] = useState(false);
  const [modalConfigAberto, setModalConfigAberto] = useState(false);
  const [whatsappClinica, setWhatsappClinica] = useState('');

  useEffect(() => {
    if (!isDesktop || !isAutoUpdaterSupported()) return;
    const timer = setTimeout(() => {
      verificarAtualizacaoDesktop({ silent: true });
    }, 2500);
    return () => clearTimeout(timer);
  }, [isDesktop]);

  useEffect(() => {
    let cancelled = false;
    if (sessao?.tipo !== 'admin') return undefined;

    carregarWhatsappClinica().then((res) => {
      if (!cancelled && res?.whatsappClinica) {
        setWhatsappClinica(res.whatsappClinica);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [sessao?.tipo]);

  const onDesktopLogin = () => {
    resetToMenu();
    handleDesktopLoginSuccess();
  };

  const onAdminLogin = (dadosCustom = null) => {
    resetToMenu();
    handleLoginAdminSuccess(dadosCustom);
  };

  const onLogoutClick = () => {
    resetToMenu();
    handleLogout();
  };

  const onVerPacienteClick = () => {
    resetToMenu();
    setModoVisualizacao('paciente');
  };

  // 1. Software Desktop não autenticado como admin -> Tela de Login
  if (isDesktop && (!sessao || sessao.tipo !== 'admin')) {
    return (
      <ErrorBoundary>
        <DesktopLogin onLoginSuccess={onDesktopLogin} />
      </ErrorBoundary>
    );
  }

  // 2. Boas-vindas após login no Desktop
  if (isDesktop && boasVindasAtiva) {
    return (
      <ErrorBoundary>
        <DesktopWelcome onFinish={() => setBoasVindasAtiva(false)} />
      </ErrorBoundary>
    );
  }

  // 3. App Mobile não autenticado -> Tela de Entrada / SplashIntro
  if (!isDesktop && (!sessao || (sessao.tipo !== 'paciente' && sessao.tipo !== 'admin'))) {
    return (
      <ErrorBoundary>
        <SplashIntro onLoginSuccess={handlePacienteIdentificado} />
        <InstallPrompt />
      </ErrorBoundary>
    );
  }

  const renderAdminSubpage = () => {
    switch (abaAtiva) {
      case 'agenda':
        return (
          <AdminSubpageLayout onBackToMenu={() => navegarParaAbaGestor('menu')}>
            <Agenda onNavigateToFinanceiro={() => navegarParaAbaGestor('financeiro')} />
          </AdminSubpageLayout>
        );
      case 'pacientes':
        return (
          <AdminSubpageLayout onBackToMenu={() => navegarParaAbaGestor('menu')}>
            <Pacientes onNavigateToFinanceiro={() => navegarParaAbaGestor('financeiro')} />
          </AdminSubpageLayout>
        );
      case 'financeiro':
        return (
          <AdminSubpageLayout onBackToMenu={() => navegarParaAbaGestor('menu')}>
            <Financeiro />
          </AdminSubpageLayout>
        );
      case 'conteudos':
        return (
          <AdminSubpageLayout onBackToMenu={() => navegarParaAbaGestor('menu')}>
            <Conteudos />
          </AdminSubpageLayout>
        );
      case 'apresentacao':
        return (
          <AdminSubpageLayout onBackToMenu={() => navegarParaAbaGestor('menu')}>
            <Apresentacao
              onAgendarClick={() => navegarParaAbaGestor('agenda')}
              whatsappClinica={whatsappClinica}
              isAdmin={true}
            />
          </AdminSubpageLayout>
        );
      case 'anamnese_config':
        return (
          <AdminSubpageLayout
            onBackToMenu={() => navegarParaAbaGestor('menu')}
            showBackButton={false}
          >
            <GerenciadorAnamnese onVoltar={() => navegarParaAbaGestor('menu')} />
          </AdminSubpageLayout>
        );
      default:
        return (
          <AdminMenuView
            onSelectSubpage={navegarParaAbaGestor}
            onVerPaciente={onVerPacienteClick}
            onOpenConfig={() => setModalConfigAberto(true)}
          />
        );
    }
  };

  return (
    <ErrorBoundary>
      {exibirPainelDentista ? (
        <div className="min-h-screen bg-[#FAF8F5] flex flex-col font-sans antialiased text-stone-800">
          <AdminHeader
            abaAtiva={abaAtiva}
            isMaster={Boolean(sessao?.isMaster)}
            onNavigate={navegarParaAbaGestor}
            onVerPaciente={onVerPacienteClick}
            onOpenConfig={() => setModalConfigAberto(true)}
            onLogout={onLogoutClick}
          />

          <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 flex-1">
            {renderAdminSubpage()}
          </main>
        </div>
      ) : (
        <div className="relative">
          {exibirBannerPreviewPaciente && (
            <div className="bg-[#5A3E2D] text-[#FFE7AF] text-xs py-2 px-4 text-center flex items-center justify-center gap-2 font-bold z-50 sticky top-0 border-b border-[#D8C4B2]/30 shadow-md">
              <ShieldCheck className="h-4 w-4 text-[#E2C17C]" aria-hidden="true" />
              <span>Você está visualizando o app no Modo Paciente (Conta Mestre).</span>
              <button
                type="button"
                onClick={() => setModoVisualizacao('dentista')}
                className="underline hover:text-white ml-2 text-xs font-extrabold cursor-pointer"
              >
                Voltar à Gestão &rarr;
              </button>
            </div>
          )}

          <Suspense
            fallback={
              <AdminSubpageLoadingFallback message="Carregando Portal do Paciente..." />
            }
          >
            <PortalPaciente
              paciente={pacienteAtual}
              onLogout={onLogoutClick}
              onIdentificarClick={() => setModalIdentificarAberto(true)}
              onAcessarPainelClinico={() => setModalSenhaDentistaAberto(true)}
            />
          </Suspense>
        </div>
      )}

      <ModalIdentificarPaciente
        isOpen={modalIdentificarAberto}
        onClose={() => setModalIdentificarAberto(false)}
        onIdentificado={handlePacienteIdentificado}
      />

      <ModalSenhaDentista
        isOpen={modalSenhaDentistaAberto}
        onClose={() => setModalSenhaDentistaAberto(false)}
        onSuccess={onAdminLogin}
      />

      <ModalConfigClinica
        isOpen={modalConfigAberto}
        onClose={() => setModalConfigAberto(false)}
        whatsappClinica={whatsappClinica}
        onWhatsappSaved={setWhatsappClinica}
      />

      {!isDesktop && <InstallPrompt />}
    </ErrorBoundary>
  );
}
