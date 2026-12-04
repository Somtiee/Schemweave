import { findRoute } from "./routes";
import { STATUS_REGISTRY } from "./status-registry.generated";
import { statusRank, type FeatureMatrixRow, type ImplementationStatus, type StatusRegistry } from "./status-types";

export const STATUS_UNAVAILABLE = "Status unavailable" as const;
export type DisplayStatus = ImplementationStatus | typeof STATUS_UNAVAILABLE;

/** Status of the row whose Module (or Requirement_ID) matches, or the literal "Status unavailable". */
export function resolveDisplayStatus(registry: StatusRegistry, moduleOrCapability: string): DisplayStatus {
  const byModule = registry.byModule[moduleOrCapability];
  if (byModule && byModule.length > 0) {
    // The lowest status among matching rows, so the display never outpaces any matching row.
    return byModule.reduce((low, row) => (statusRank(row.status) < statusRank(low) ? row.status : low), (byModule[0] as FeatureMatrixRow).status);
  }
  const byId = registry.byRequirementId[moduleOrCapability];
  return byId ? byId.status : STATUS_UNAVAILABLE;
}

export function primaryRowForRoute(path: string, registry: StatusRegistry = STATUS_REGISTRY): FeatureMatrixRow | undefined {
  const route = findRoute(path);
  return route ? registry.byRequirementId[route.primaryRequirementId] : undefined;
}

/** True only when the route's primary Feature_Matrix row has status `planned`. */
export function isPlaceholderRoute(path: string, registry: StatusRegistry = STATUS_REGISTRY): boolean {
  return primaryRowForRoute(path, registry)?.status === "planned";
}

/** Requirement_IDs that the matrix maps to a route (for the placeholder page). */
export function requirementIdsForRoute(path: string, registry: StatusRegistry = STATUS_REGISTRY): string[] {
  return (registry.byRoute[path] ?? []).map((r) => r.requirementId);
}
