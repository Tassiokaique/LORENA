import React, { useState, useEffect } from 'react';
import { Download, X, Share } from 'lucide-react';

export default function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showIOSPrompt, setShowIOSPrompt] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    if (isStandalone) return;

    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isSafari =
      /Safari/.test(navigator.userAgent) && !/Chrome|CriOS/.test(navigator.userAgent);

    if (isIOS && isSafari && !isStandalone) {
      setShowIOSPrompt(true);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  if (dismissed) return null;

  async function handleInstallClick() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  }

  // Banner para Android / Chrome no tema Dra. Lorena Dourado
  if (deferredPrompt) {
    return (
      <div className="fixed bottom-4 left-4 right-4 max-w-md mx-auto bg-[#5A3E2D]/95 backdrop-blur-md text-white p-3.5 rounded-2xl shadow-2xl border border-[#D8C4B2]/40 flex items-center justify-between gap-3 z-50 animate-in fade-in slide-in-from-bottom-5">
        <div className="flex items-center gap-2.5">
          <img
            src="/pwa-192x192.png"
            alt="Dra. Lorena Dourado"
            className="w-10 h-10 rounded-xl shadow-md border border-[#EADBCE]/30 flex-shrink-0"
          />
          <div>
            <p className="text-xs font-bold leading-tight text-[#FAF5F0]">Instalar App Dra. Lorena Dourado</p>
            <p className="text-[11px] text-[#D8C4B2]">Ícone 3D oficial na tela do seu celular</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleInstallClick}
            className="px-3.5 py-1.5 bg-gradient-to-r from-[#F6D38B] to-[#D4AF37] text-[#3D281C] text-xs font-extrabold rounded-xl shadow-md hover:brightness-105 transition-all"
          >
            Instalar
          </button>
          <button
            onClick={() => setDismissed(true)}
            className="p-1 text-[#D8C4B2] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // Dica para iPhone / Safari
  if (showIOSPrompt) {
    return (
      <div className="fixed bottom-4 left-4 right-4 max-w-md mx-auto bg-[#5A3E2D]/95 backdrop-blur-md text-white p-3.5 rounded-2xl shadow-2xl border border-[#D8C4B2]/40 flex items-start justify-between gap-3 z-50 animate-in fade-in slide-in-from-bottom-5">
        <div className="flex items-start gap-2.5">
          <img
            src="/pwa-192x192.png"
            alt="Dra. Lorena Dourado"
            className="w-10 h-10 rounded-xl shadow-md border border-[#EADBCE]/30 flex-shrink-0 mt-0.5"
          />
          <div>
            <p className="text-xs font-bold text-[#FAF5F0]">Instalar App no iPhone</p>
            <p className="text-[11px] text-[#D8C4B2] mt-0.5">
              Toque em <strong className="text-white">Compartilhar</strong> (<Share className="inline h-3 w-3" />) no Safari e escolha <strong className="text-white">"Adicionar à Tela de Início"</strong>.
            </p>
          </div>
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="p-1 text-[#D8C4B2] hover:text-white flex-shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return null;
}
