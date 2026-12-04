import { cn } from "@/lib/utils";

/** Loading placeholder. The pulse is a loading indicator, so it is exempt from reduced-motion zeroing. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("motion-exempt animate-pulse rounded-md bg-surface-2", className)} />;
}
