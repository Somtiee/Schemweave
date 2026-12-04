import { Badge } from "@/components/ui/badge";
import type { DisplayStatus } from "@/lib/status";

const TONES = {
  planned: "neutral",
  "in-progress": "warning",
  implemented: "info",
  verified: "success",
  "Status unavailable": "danger",
} as const;

/** Human label for a matrix status. The machine value stays in data-status. */
export const STATUS_LABELS: Record<DisplayStatus, string> = {
  planned: "planned",
  "in-progress": "in-progress",
  implemented: "implemented",
  verified: "verified",
  "Status unavailable": "Status unavailable",
};

/** The four matrix statuses, plus "Status unavailable" when no row matches. Always shows text, never color alone. */
export function StatusBadge({ status }: { status: DisplayStatus }) {
  return (
    <Badge tone={TONES[status]} data-testid="status-badge" data-status={status}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}
