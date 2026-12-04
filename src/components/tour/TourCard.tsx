"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Compass, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { TOUR_STEPS } from "@/lib/tour/steps";
import { useTour } from "@/lib/tour/useTour";
import { cn } from "@/lib/utils";

/**
 * The guided tour, shown only while it is active. It is a region and not a dialog: it takes no focus and blocks
 * nothing, so the page behind it keeps working while someone follows a step. Skip leaves it at any step.
 */
export function TourCard() {
  const { state, next, back, skip } = useTour();
  const pathname = usePathname();
  if (!state || state.status !== "active") return null;
  const step = TOUR_STEPS[state.step];
  if (!step) return null;
  const last = state.step === TOUR_STEPS.length - 1;
  const here = pathname === step.path;
  return (
    <section
      aria-label="Guided tour"
      data-testid="tour-card"
      data-step={step.id}
      className="fixed inset-x-3 bottom-[4.5rem] z-40 max-h-[60dvh] overflow-y-auto rounded-lg border border-border-strong bg-surface p-4 shadow-lg sm:left-auto sm:right-4 sm:w-96 lg:bottom-4"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
          <Compass className="h-4 w-4 text-primary" aria-hidden="true" />
          <span data-testid="tour-progress">
            Step {state.step + 1} of {TOUR_STEPS.length}
          </span>
        </p>
        <button type="button" onClick={skip} aria-label="Skip the tour" data-testid="tour-close" className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-md hover:bg-surface-2">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <h2 className="mt-1 text-base font-semibold tracking-tight" data-testid="tour-title">
        {step.title}
      </h2>
      <p className="mt-1 text-sm">{step.body}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {here ? (
          <span className="text-xs text-muted" data-testid="tour-here">
            You are on this page.
          </span>
        ) : (
          <Link href={step.path} className={cn(buttonVariants({ variant: "secondary", size: "sm" }))} data-testid="tour-open">
            {step.linkLabel}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <Button variant="ghost" size="sm" onClick={skip} data-testid="tour-skip">
          Skip the tour
        </Button>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={back} disabled={state.step === 0} data-testid="tour-back">
            Back
          </Button>
          <Button size="sm" onClick={next} data-testid="tour-next">
            {last ? "Finish" : "Next"}
          </Button>
        </div>
      </div>
    </section>
  );
}
