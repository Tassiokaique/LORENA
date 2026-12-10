import { isRunningInTauri } from './tauriBridge';
import { confirmAction, notifyError, notifyInfo, notifySuccess } from './feedback.js';

/**
 * Indica se o auto-atualizador nativo está disponível (somente no app Desktop Tauri).
 *
 * @returns {boolean}
 */
export function isAutoUpdaterSupported() {
  return isRunningInTauri();
}

/**
 * Verifica se há nova versão publicada no GitHub Releases para o aplicativo Desktop Tauri.
 * Quando encontrada, pergunta ao usuário se deseja baixar, instalar e reiniciar o programa.
 *
 * @param {{ silent?: boolean }} [options]
 * @returns {Promise<{ supported: boolean, available: boolean, installed?: boolean, version?: string, erro?: string }>}
 */
export async function verificarAtualizacaoDesktop({ silent = false } = {}) {
  if (!isAutoUpdaterSupported()) {
    if (!silent) {
      notifyInfo('A atualização automática pelo app está disponível na versão instalada (.exe).');
    }
    return { supported: false, available: false };
  }

  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();

    if (!update) {
      if (!silent) {
        notifyInfo('Você já está usando a versão mais recente do programa.');
      }
      return { supported: true, available: false };
    }

    const versao = update.version || 'nova';
    const confirmar = await confirmAction({
      title: `Atualização v${versao} disponível`,
      message: `Uma nova versão do sistema (v${versao}) está pronta para instalação. Deseja baixar e reiniciar o programa agora?`,
      confirmLabel: 'Atualizar Agora',
      cancelLabel: 'Mais Tarde',
      variant: 'primary',
    });

    if (!confirmar) {
      return { supported: true, available: true, installed: false, version: versao };
    }

    notifyInfo(`Baixando atualização v${versao}...`);
    await update.downloadAndInstall();
    notifySuccess('Atualização instalada! Reiniciando o programa...');

    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();

    return { supported: true, available: true, installed: true, version: versao };
  } catch (err) {
    const msg = err?.message || 'Não foi possível verificar atualizações agora.';
    if (!silent) {
      notifyError(`Falha ao verificar atualizações: ${msg}`);
    } else {
      console.warn('Falha silenciosa ao verificar atualização desktop:', err);
    }
    return { supported: true, available: false, erro: msg };
  }
}
