import { useCallback, useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { X } from 'lucide-react';

export interface DeskDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  anchorRect?: DOMRect | null;
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: number;
  ariaLabel?: string;
}

let supportsDisplayTransitionCache: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransitionCache !== undefined) return supportsDisplayTransitionCache;
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransitionCache = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransitionCache;
}

function supportsTopLayerExit(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

function isOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

export function DeskDialog({
  open,
  onClose,
  title,
  anchorRect = null,
  children,
  footer,
  maxWidth = 560,
  ariaLabel,
}: DeskDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const openPropRef = useRef(open);
  const isClosingRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    openPropRef.current = open;
  }, [open]);

  const closeTopLayer = useCallback(async (dialog: HTMLDialogElement) => {
    if (!dialog.open || isClosingRef.current) return;
    isClosingRef.current = true;

    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((anim) => anim.finished)),
          new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) {
        isClosingRef.current = false;
        return;
      }
      dialog.removeAttribute('data-closing');
    }

    if (dialog.open) {
      dialog.close();
    }
    isClosingRef.current = false;
  }, []);

  // Open or close native top-layer <dialog> in response to `open` prop
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      dialog.removeAttribute('data-closing');
      isClosingRef.current = false;

      if (!dialog.open) {
        // Compute gentle unfold origin once at open time
        if (anchorRect && typeof window !== 'undefined') {
          const halfW = window.innerWidth / 2;
          const halfH = window.innerHeight / 2;
          const rawDx = anchorRect.left + anchorRect.width / 2 - halfW;
          const rawDy = anchorRect.top + anchorRect.height / 2 - halfH;
          const maxDx = halfW * 0.92;
          const maxDy = halfH * 0.92;
          const dx = Math.round(Math.max(-maxDx, Math.min(maxDx, rawDx)));
          const dy = Math.round(Math.max(-maxDy, Math.min(maxDy, rawDy)));
          dialog.style.setProperty('--desk-origin-x', `calc(50% + ${dx}px)`);
          dialog.style.setProperty('--desk-origin-y', `calc(50% + ${dy}px)`);
        } else {
          dialog.style.setProperty('--desk-origin-x', '50%');
          dialog.style.setProperty('--desk-origin-y', '50%');
        }
        dialog.showModal();
      }
    } else if (dialog.open) {
      void closeTopLayer(dialog);
    }
  }, [open, anchorRect, closeTopLayer]);

  // Intercept native cancel (Esc / back gesture) so exit animates where supported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (event: Event) => {
      event.preventDefault();
      void closeTopLayer(dialog);
    };

    const handleClose = () => {
      dialog.returnValue = '';
      dialog.removeAttribute('data-closing');
      isClosingRef.current = false;
      if (openPropRef.current) {
        onCloseRef.current();
      }
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
    };
  }, [closeTopLayer]);

  // Fallback light-dismiss for browsers without HTMLDialogElement.prototype.closedBy
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof HTMLDialogElement === 'undefined') return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;

    const handlePointerDown = (event: PointerEvent) => {
      if (!dialog.open) return;
      pressedOutside = isOutsideDialog(event, dialog);
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (!dialog.open) return;
      if (pressedOutside && isOutsideDialog(event, dialog)) {
        void closeTopLayer(dialog);
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, [closeTopLayer]);

  const dialogStyle = {
    '--desk-dialog-max': `${maxWidth}px`,
  } as CSSProperties;

  const closedByProps: Record<string, string> = { closedby: 'any' };

  return (
    <dialog
      ref={dialogRef}
      className="desk-dialog"
      style={dialogStyle}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : titleId}
      {...closedByProps}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--desk-rule)] px-5 py-3.5">
        <h1
          id={titleId}
          className="min-w-0 truncate text-lg font-semibold leading-snug text-[var(--ink-text)]"
        >
          {title}
        </h1>
        <button
          type="button"
          onClick={() => {
            const dialog = dialogRef.current;
            if (dialog) void closeTopLayer(dialog);
          }}
          className="desk-btn desk-btn-ghost -mr-2 h-11 w-11 shrink-0 px-0"
          aria-label="Close dialog"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

      {footer && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--desk-rule)] bg-[var(--paper-tint)] px-5 py-3">
          {footer}
        </div>
      )}
    </dialog>
  );
}
