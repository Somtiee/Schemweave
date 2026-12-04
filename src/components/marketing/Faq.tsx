import { ChevronDown } from "lucide-react";
import { FAQS } from "./content";

/** Native disclosure elements: keyboard accessible with no script. */
export function Faq() {
  return (
    <div className="divide-y divide-border rounded-lg border border-border bg-surface" data-testid="faq">
      {FAQS.map((f) => (
        <details key={f.q} className="group">
          <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-4 px-5 py-3 text-left font-medium hover:bg-surface-2">
            {f.q}
            <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="px-5 pb-5 text-sm text-muted">{f.a}</p>
        </details>
      ))}
    </div>
  );
}
