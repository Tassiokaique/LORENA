/**
 * Ponte de Integração entre React (TypeScript) e o Backend Nativo Rust (Tauri)
 */
import type { PlatformInfo } from '../types';

export function isRunningInTauri(): boolean {
  if (typeof window !== 'object' || window === null) return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

export async function getPlatformInfo(): Promise<PlatformInfo> {
  const isNative = isRunningInTauri();
  return {
    isNativeDesktop: isNative,
    platform: isNative ? 'windows-tauri-rust' : 'web-pwa',
  };
}

export function isDesktopMode(): boolean {
  if (isRunningInTauri()) return true;
  if (typeof window !== 'object' || window === null) return false;
  try {
    return new URLSearchParams(window.location?.search || '').get('software') === 'true';
  } catch {
    return false;
  }
}
