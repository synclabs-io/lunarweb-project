"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { motion, useIsPresent, useReducedMotion } from "motion/react";

type Props = {
  children: ReactNode;
  titleId: string;
  onDismiss: () => void;
  fallbackFocus: RefObject<HTMLElement | null>;
  className?: string;
  busy?: boolean;
};

const shown = { opacity: 1, y: 0, scale: 1, "--dialog-shade": 0.5 };
const hidden = { opacity: 0, y: 8, scale: 0.985, "--dialog-shade": 0 };

export function AnimatedDialog({ children, titleId, onDismiss, fallbackFocus, className = "", busy = false }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const isPresent = useIsPresent();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = dialog.ownerDocument.activeElement;
    const fallback = fallbackFocus.current;
    dialog.showModal();
    return () => {
      dialog.close();
      const target = opener instanceof HTMLElement && opener.isConnected && opener !== dialog.ownerDocument.body
        ? opener : fallback;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [fallbackFocus]);

  return <motion.dialog ref={ref} className={`app-dialog ${className}`} aria-labelledby={titleId} aria-busy={busy}
    initial={reduceMotion ? false : hidden}
    animate={shown}
    exit={reduceMotion ? { opacity: 0, "--dialog-shade": 0, transition: { duration: 0 } } : {
      ...hidden, transition: { duration: 0.14, ease: [0.4, 0, 0.8, 1] },
    }}
    transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.2, 0.65, 0.3, 1] }}
    onCancel={(event) => { event.preventDefault(); if (isPresent && !busy) onDismiss(); }}>
    <div inert={!isPresent}>{children}</div>
  </motion.dialog>;
}
