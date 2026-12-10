import { useEffect, useRef, useCallback } from 'react';

/**
 * Hook reutilizável para navegação baseada em `window.history` (`pushState` / `popstate`),
 * seguro para SSR/Node (`typeof window === 'undefined'`), livre de stale closures via `useRef`
 * e com limpeza exata de listeners no unmount ou quando `enabled` é desativado.
 *
 * @param {object} [options]
 * @param {(event: PopStateEvent) => void} [options.onBackPopstate]
 * @param {boolean} [options.enabled=true]
 * @returns {{
 *   pushHistoryLayer: (hashOrState: string | Record<string, unknown>, urlOrHash?: string) => void,
 *   replaceHistoryLayer: (stateOrHash: string | Record<string, unknown>, urlOrHash?: string) => void,
 * }}
 */
export function useHistoryNavigation({ onBackPopstate, enabled = true } = {}) {
  const onBackPopstateRef = useRef(onBackPopstate);
  onBackPopstateRef.current = onBackPopstate;

  const enabledRef = useRef(enabled);
  enabledRef.current = Boolean(enabled);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return undefined;
    }

    const handlePopState = (event) => {
      if (typeof onBackPopstateRef.current === 'function') {
        onBackPopstateRef.current(event);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      if (typeof window.removeEventListener === 'function') {
        window.removeEventListener('popstate', handlePopState);
      }
    };
  }, [enabled]);

  const pushHistoryLayer = useCallback((hashOrState, urlOrHash) => {
    if (
      !enabledRef.current ||
      typeof window === 'undefined' ||
      !window.history ||
      typeof window.history.pushState !== 'function'
    ) {
      return;
    }

    if (typeof hashOrState === 'string') {
      const trimmed = hashOrState.trim();
      const normalizedUrl = trimmed
        ? (trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('?')
            ? trimmed
            : `#${trimmed}`)
        : '';
      const stateObj = { layer: trimmed || 'layer' };
      if (urlOrHash !== undefined) {
        window.history.pushState(stateObj, '', urlOrHash);
      } else if (normalizedUrl) {
        window.history.pushState(stateObj, '', normalizedUrl);
      } else {
        window.history.pushState(stateObj, '');
      }
      return;
    }

    if (hashOrState && typeof hashOrState === 'object') {
      if (urlOrHash !== undefined) {
        window.history.pushState(hashOrState, '', urlOrHash);
      } else {
        window.history.pushState(hashOrState, '');
      }
    }
  }, []);

  const replaceHistoryLayer = useCallback((stateOrHash, urlOrHash) => {
    if (
      !enabledRef.current ||
      typeof window === 'undefined' ||
      !window.history ||
      typeof window.history.replaceState !== 'function'
    ) {
      return;
    }

    if (typeof stateOrHash === 'string') {
      const trimmed = stateOrHash.trim();
      const normalizedUrl = trimmed
        ? (trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('?')
            ? trimmed
            : `#${trimmed}`)
        : '';
      const stateObj = { layer: trimmed || 'layer' };
      if (urlOrHash !== undefined) {
        window.history.replaceState(stateObj, '', urlOrHash);
      } else if (normalizedUrl) {
        window.history.replaceState(stateObj, '', normalizedUrl);
      } else {
        window.history.replaceState(stateObj, '');
      }
      return;
    }

    if (stateOrHash !== undefined) {
      if (urlOrHash !== undefined) {
        window.history.replaceState(stateOrHash, '', urlOrHash);
      } else {
        window.history.replaceState(stateOrHash, '');
      }
    }
  }, []);

  return { pushHistoryLayer, replaceHistoryLayer };
}

export default useHistoryNavigation;
