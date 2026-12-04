import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Section({
  id,
  eyebrow,
  title,
  intro,
  children,
  tone = "plain",
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  tone?: "plain" | "raised";
}) {
  const headingId = id ? `${id}-heading` : undefined;
  return (
    <section id={id} aria-labelledby={headingId} className={cn("py-16 sm:py-24", tone === "raised" && "border-y border-border bg-surface")}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="max-w-3xl">
          {eyebrow ? <p className="sw-eyebrow">{eyebrow}</p> : null}
          <h2 id={headingId} className="sw-title mt-3">
            {title}
          </h2>
          {intro ? <div className="sw-lead mt-4 max-w-2xl text-muted">{intro}</div> : null}
        </div>
        <div className="mt-10 sm:mt-14">{children}</div>
      </div>
    </section>
  );
}
