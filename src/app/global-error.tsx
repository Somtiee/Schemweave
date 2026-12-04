"use client";

import Link from "next/link";
import { ErrorView } from "@/components/shell/ErrorView";

/** Last-resort boundary: replaces the root layout, so it renders its own minimal shell. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <main className="mx-auto max-w-3xl p-6">
          <ErrorView error={error} reset={reset} />
          <p className="mt-4">
            <Link href="/">Go to the landing page</Link>
          </p>
        </main>
      </body>
    </html>
  );
}
