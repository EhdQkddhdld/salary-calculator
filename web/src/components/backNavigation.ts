import { useCallback, useLayoutEffect, useRef } from 'react';

const overlays = new Map<HTMLElement, () => void>();

/** Register the overlay backdrop, not its inner panel, so its z-index is comparable. */
export function useBackOverlay(onClose: () => void) {
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });
  const previous = useRef<HTMLElement | null>(null);
  return useCallback((node: HTMLDivElement | null) => {
    if (previous.current) overlays.delete(previous.current);
    if (node) overlays.set(node, () => close.current());
    previous.current = node;
  }, []);
}

export function closeTopOverlay(): boolean {
  let top: HTMLElement | null = null;
  let topZ = -Infinity;
  for (const node of overlays.keys()) {
    if (!node.isConnected) continue;
    const z = Number(getComputedStyle(node).zIndex) || 0;
    if (!top || z > topZ || (z === topZ && (top.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING))) {
      top = node;
      topZ = z;
    }
  }
  if (!top) return false;
  overlays.get(top)?.();
  return true;
}

export type BackDecision = 'handled' | 'exit';
const GUARD = 'salaryBackGuard';
const BASE = 'salaryBackBase';

/** Put one same-URL entry above the app so hardware/browser back reaches our UI first. */
export function installBrowserBackGuard(decide: () => BackDecision, onBlockedExit: () => void) {
  const readState = (): Record<string, unknown> => window.history.state ?? {};
  let hasPrevious = false;
  if (readState()[GUARD] === true) {
    hasPrevious = readState()[BASE] === true;
  } else {
    hasPrevious = window.history.length > 1;
    try {
      window.history.replaceState({ ...readState(), [BASE]: hasPrevious }, '');
    } catch {
      // ignore restricted history environments
    }
  }
  const arm = () => {
    if (readState()[GUARD] !== true) {
      try {
        window.history.pushState({ ...readState(), [BASE]: hasPrevious, [GUARD]: true }, '');
      } catch {
        // ignore restricted history environments
      }
    }
  };
  arm();

  let leaving = false;
  const leave = () => {
    if (hasPrevious) {
      leaving = true;
      window.history.go(readState()[GUARD] === true ? -2 : -1);
    } else if (window.opener) {
      window.close(); // only script-opened tabs are closable
    } else {
      onBlockedExit();
      arm();
    }
  };
  const handlePop = () => {
    if (leaving) {
      leaving = false;
      arm();
    } else if (readState()[GUARD] !== true) {
      if (decide() === 'exit') leave();
      else arm();
    }
  };
  const handleKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.key !== 'Escape') return;
    event.preventDefault();
    if (decide() === 'exit') leave();
  };
  window.addEventListener('popstate', handlePop);
  window.addEventListener('keydown', handleKey);
  return () => {
    window.removeEventListener('popstate', handlePop);
    window.removeEventListener('keydown', handleKey);
  };
}
