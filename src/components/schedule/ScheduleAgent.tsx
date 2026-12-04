"use client";
import { useEffect, useState } from "react";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { runDueSchedules } from "@/storage/repositories/schedules";

/** How often an open tab looks for due schedules. */
export const SCHEDULE_POLL_MS = 60_000;
/** Fired on `window` after a run is recorded, so an open schedule list can reload. */
export const SCHEDULES_CHANGED = "schemweave:schedules";

/**
 * Runs the active project's due schedules while SCHEMWEAVE is open: once when it opens (catching up the latest missed
 * slot), then every minute and whenever the tab becomes visible again. It renders nothing. Several tabs may run it at
 * once; the claim in storage makes sure each slot runs once.
 */
export function ScheduleAgent() {
  const { activeProject } = useWorkspace();
  const projectId = activeProject?.id ?? null;
  const [owner] = useState(() => globalThis.crypto.randomUUID());
  useEffect(() => {
    if (!projectId) return;
    let busy = false;
    let stopped = false;
    const tick = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const report = await runDueSchedules(projectId, owner);
        if (report.ran.length > 0 && !stopped) window.dispatchEvent(new CustomEvent(SCHEDULES_CHANGED, { detail: { projectId } }));
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), SCHEDULE_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [projectId, owner]);
  return null;
}
