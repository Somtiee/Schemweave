"use client";

import { UntrustedText } from "@/components/shared/UntrustedText";
import { Button } from "@/components/ui/button";

export const ERROR_SUMMARY_LIMIT = 200;

/** Error summary: plain text, first 200 characters of the message, never a stack trace. */
export function summarizeError(error: { message?: string } | null | undefined): string {
  return String(error?.message ?? "").slice(0, ERROR_SUMMARY_LIMIT);
}

export function ErrorView({ error, reset }: { error: { message?: string }; reset: () => void }) {
  return (
    <section role="alert" data-testid="error-boundary" className="space-y-3">
      <h1 className="text-xl font-semibold">An error occurred</h1>
      <p data-testid="error-summary">
        <UntrustedText value={summarizeError(error)} />
      </p>
      <Button onClick={reset}>Retry</Button>
    </section>
  );
}
