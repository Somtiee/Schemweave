"use client";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { TOUR_STEPS } from "@/lib/tour/steps";
import { useTour } from "@/lib/tour/useTour";

/** Starts, restarts or resumes the guided tour. It is always available, and the tour never opens by itself. */
export function TourInvite({ compact = false }: { compact?: boolean }) {
  const { state, start } = useTour();
  const status = state?.status ?? "new";
  const label = status === "new" ? "Start the guided tour" : status === "active" ? "Restart the tour" : "Restart the guided tour";
  const text =
    status === "active"
      ? `The tour is open at step ${(state?.step ?? 0) + 1} of ${TOUR_STEPS.length}. Restart it to begin again.`
      : status === "skipped"
        ? "You skipped the tour. Start it again whenever you like; it begins at the first step."
        : status === "finished"
          ? "You finished the tour. Start it again whenever you like."
          : `A short walk through the whole chain in ${TOUR_STEPS.length} steps, from the source documents to the exported package. You can skip it at any step.`;

  const button = (
    <Button variant={status === "new" ? "primary" : "secondary"} size="sm" onClick={start} data-testid="tour-start">
      <Compass className="h-3.5 w-3.5" aria-hidden="true" />
      {label}
    </Button>
  );
  if (compact) {
    return (
      <div className="space-y-2" data-testid="tour-invite" data-status={status}>
        <p className="text-sm text-muted">{text}</p>
        {button}
      </div>
    );
  }
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3" data-testid="tour-invite" data-status={status}>
      <div className="min-w-0 space-y-1">
        <CardTitle>Take the guided tour</CardTitle>
        <p className="text-sm text-muted">{text}</p>
      </div>
      {button}
    </Card>
  );
}
