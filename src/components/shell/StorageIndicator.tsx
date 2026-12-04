import { Badge } from "@/components/ui/badge";

/**
 * Compile-time constant: Cloud_Sync does not exist in the Foundation bundle (Requirements 9.1, 9.2).
 * This is deliberately not a runtime toggle.
 */
export const CLOUD_SYNC_ENABLED = false as boolean;

export function StorageIndicator() {
  return <Badge data-testid="storage-indicator">{CLOUD_SYNC_ENABLED ? "Cloud sync enabled" : "Local browser storage"}</Badge>;
}
