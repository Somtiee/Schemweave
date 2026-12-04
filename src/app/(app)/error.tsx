"use client";

import { ErrorView } from "@/components/shell/ErrorView";

/** Route-level boundary. It lives below the root layout, so the primary navigation stays visible. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView error={error} reset={reset} />;
}
