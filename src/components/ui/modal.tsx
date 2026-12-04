"use client";

import { useEffect, type ReactNode } from "react";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  className?: string;
}

function useScrollLock(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add("overflow-hidden");
    return () => document.documentElement.classList.remove("overflow-hidden");
  }, [open]);
}

/** Centered modal dialog over a backdrop. Focus is trapped, Escape and a backdrop click close it. */
export function Modal({ open, onClose, label, children, className }: OverlayProps) {
  useScrollLock(open);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4" data-testid="modal-root">
      <div className="absolute inset-0 bg-fg/50" aria-hidden="true" onClick={onClose} />
      <Dialog open onClose={onClose} label={label} className={cn("relative max-h-[90dvh] w-full overflow-y-auto rounded-b-none p-5 sm:max-w-lg sm:rounded-lg", className)}>
        {children}
      </Dialog>
    </div>
  );
}

/** Side panel for navigation on small screens. Same focus and dismissal behavior as Modal. */
export function Drawer({ open, onClose, label, children, side = "left", className }: OverlayProps & { side?: "left" | "right" }) {
  useScrollLock(open);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" data-testid="drawer-root">
      <div className="absolute inset-0 bg-fg/50" aria-hidden="true" onClick={onClose} />
      <Dialog
        open
        onClose={onClose}
        label={label}
        className={cn("absolute inset-y-0 w-[min(20rem,88vw)] overflow-y-auto rounded-none border-y-0 p-4", side === "left" ? "left-0 border-l-0" : "right-0 border-r-0", className)}
      >
        {children}
      </Dialog>
    </div>
  );
}
