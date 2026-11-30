import { Dialog } from '@base-ui/react/dialog';
import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { useEffect, useState, type ReactNode } from 'react';
import { useOverlayBack } from '../services/backNavigation';

export function BottomSheet({
  open,
  onClose,
  title,
  labelledBy,
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  labelledBy?: string;
  className?: string;
  children: ReactNode;
}) {
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useOverlayBack(open, onClose);

  useEffect(() => {
    if (!open || !Capacitor.isNativePlatform()) return;
    let disposed = false;
    const cleanups: Array<() => void> = [];
    void Keyboard.addListener('keyboardWillShow', (info) => {
      if (!disposed) setKeyboardHeight(info.keyboardHeight ?? 0);
    })
      .then((h) => {
        if (disposed) void h.remove();
        else cleanups.push(() => void h.remove());
      })
      .catch(() => {});
    void Keyboard.addListener('keyboardWillHide', () => {
      if (!disposed) setKeyboardHeight(0);
    })
      .then((h) => {
        if (disposed) void h.remove();
        else cleanups.push(() => void h.remove());
      })
      .catch(() => {});
    return () => {
      disposed = true;
      setKeyboardHeight(0);
      cleanups.forEach((fn) => fn());
    };
  }, [open]);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="sheet-backdrop" />
        <Dialog.Popup
          className={'bottom-sheet ' + className}
          aria-labelledby={labelledBy}
          aria-label={!labelledBy ? title : undefined}
          style={
            keyboardHeight > 0 ? { paddingBottom: `${keyboardHeight + 20}px` } : undefined
          }
        >
          <span className="sheet-handle" aria-hidden="true" />
          {title && !labelledBy && <Dialog.Title className="sr-only">{title}</Dialog.Title>}
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
