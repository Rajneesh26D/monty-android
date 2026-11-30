import { useEffect, useId, useRef } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export interface OverlayEntry {
  id: string;
  close: () => void;
}

export function createBackRouter() {
  const overlays: OverlayEntry[] = [];
  const poppers: Array<{ id: string; pop: () => boolean }> = [];
  let homeHandler: (() => boolean) | null = null;

  return {
    registerOverlay(id: string, close: () => void) {
      const idx = overlays.findIndex((o) => o.id === id);
      if (idx >= 0) overlays.splice(idx, 1);
      overlays.push({ id, close });
      return () => {
        const i = overlays.findIndex((o) => o.id === id);
        if (i >= 0) overlays.splice(i, 1);
      };
    },
    registerPopper(id: string, pop: () => boolean) {
      const idx = poppers.findIndex((p) => p.id === id);
      if (idx >= 0) poppers.splice(idx, 1);
      poppers.push({ id, pop });
      return () => {
        const i = poppers.findIndex((p) => p.id === id);
        if (i >= 0) poppers.splice(i, 1);
      };
    },
    setHomeHandler(fn: (() => boolean) | null) {
      homeHandler = fn;
    },
    closeTop(): boolean {
      const top = overlays[overlays.length - 1];
      if (!top) return false;
      top.close();
      return true;
    },
    handleBack(exitApp: () => void): 'overlay' | 'pop' | 'home' | 'exit' {
      if (this.closeTop()) return 'overlay';
      for (let i = poppers.length - 1; i >= 0; i--) {
        if (poppers[i].pop()) return 'pop';
      }
      if (homeHandler?.()) return 'home';
      exitApp();
      return 'exit';
    },
  };
}

export const backRouter = createBackRouter();

export function useOverlayBack(open: boolean, onClose: () => void) {
  const id = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    return backRouter.registerOverlay(id, () => closeRef.current());
  }, [id, open]);
}

export function useBackPopper(active: boolean, pop: () => boolean) {
  const id = useId();
  const popRef = useRef(pop);
  popRef.current = pop;

  useEffect(() => {
    if (!active) return;
    return backRouter.registerPopper(id, () => popRef.current());
  }, [id, active]);
}

export function initNativeBackButton() {
  if (!Capacitor.isNativePlatform()) return () => {};
  let disposed = false;
  let remove: (() => void) | undefined;
  void NativeApp.addListener('backButton', () => {
    backRouter.handleBack(() => {
      void NativeApp.exitApp();
    });
  }).then((handle) => {
    if (disposed) void handle.remove();
    else
      remove = () => {
        void handle.remove();
      };
  });
  return () => {
    disposed = true;
    remove?.();
  };
}
