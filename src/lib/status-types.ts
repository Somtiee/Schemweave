export const IMPLEMENTATION_STATUSES = ["planned", "in-progress", "implemented", "verified"] as const;
export type ImplementationStatus = (typeof IMPLEMENTATION_STATUSES)[number];
export const PRIORITIES = ["must", "should", "could"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PHASES = ["Foundation", "Later", "Mixed"] as const;
export type Phase = (typeof PHASES)[number];

export interface FeatureMatrixRow {
  requirementId: string;
  module: string;
  priority: Priority;
  status: ImplementationStatus;
  /** Comma-separated route paths in the matrix; split into `routes` here. */
  routes: string[];
  testReference: string;
  phase: Phase;
}

export interface StatusRegistry {
  rows: FeatureMatrixRow[];
  byRequirementId: Record<string, FeatureMatrixRow>;
  byModule: Record<string, FeatureMatrixRow[]>;
  byRoute: Record<string, FeatureMatrixRow[]>;
}

/** Ordering used by "never outpaces" checks: planned < in-progress < implemented < verified. */
export function statusRank(status: ImplementationStatus): number {
  return IMPLEMENTATION_STATUSES.indexOf(status);
}
