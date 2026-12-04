export type RouteModule =
  | "Public"
  | "Workspace"
  | "WeaveFusion"
  | "WeaveSchema"
  | "WeaveFlow"
  | "WeaveStudio"
  | "WeaveLab"
  | "WeaveSync"
  | "WeaveInsights"
  | "WeaveDeploy"
  | "WeaveTrace"
  | "WeaveGuard"
  | "WeavePort";

export interface RouteDef {
  path: string;
  title: string;
  module: RouteModule;
  /** The Feature_Matrix row whose Status decides between the feature page and the placeholder. */
  primaryRequirementId: string;
}

/** The single source of truth for the 22 routes (Requirement 11.2). */
export const ROUTES: readonly RouteDef[] = [
  { path: "/", title: "Landing", module: "Public", primaryRequirementId: "SW-SHELL-011" },
  { path: "/demo", title: "Product demonstration", module: "Public", primaryRequirementId: "SW-PUB-013" },
  { path: "/features", title: "Features and use cases", module: "Public", primaryRequirementId: "SW-PUB-013" },
  { path: "/docs", title: "Documentation", module: "Public", primaryRequirementId: "SW-PUB-013" },
  { path: "/workspace", title: "Workspace dashboard", module: "Workspace", primaryRequirementId: "SW-SHELL-011" },
  { path: "/projects/new", title: "Create project", module: "Workspace", primaryRequirementId: "SW-SHELL-011" },
  { path: "/import", title: "Document import", module: "WeaveFusion", primaryRequirementId: "SW-FUSE-014" },
  { path: "/explorer", title: "Document explorer", module: "WeaveFusion", primaryRequirementId: "SW-FUSE-014" },
  { path: "/schema", title: "Schema designer", module: "WeaveSchema", primaryRequirementId: "SW-SCHEMA-015" },
  { path: "/rules", title: "Rule review", module: "WeaveSchema", primaryRequirementId: "SW-RULE-016" },
  { path: "/workflow", title: "Workflow builder", module: "WeaveFlow", primaryRequirementId: "SW-FLOW-017" },
  { path: "/studio", title: "Application studio", module: "WeaveStudio", primaryRequirementId: "SW-STUDIO-018" },
  { path: "/lab", title: "Simulation laboratory", module: "WeaveLab", primaryRequirementId: "SW-LAB-019" },
  { path: "/history", title: "Version history", module: "WeaveSync", primaryRequirementId: "SW-SYNC-020" },
  { path: "/analytics", title: "Analytics", module: "WeaveInsights", primaryRequirementId: "SW-INSIGHTS-021" },
  { path: "/publish", title: "Application publishing", module: "WeaveDeploy", primaryRequirementId: "SW-DEPLOY-022" },
  { path: "/runtime", title: "Generated application runtime", module: "WeaveStudio", primaryRequirementId: "SW-STUDIO-018" },
  { path: "/settings", title: "Workspace settings", module: "Workspace", primaryRequirementId: "SW-SHELL-009" },
  { path: "/data", title: "Data export and deletion", module: "WeavePort", primaryRequirementId: "SW-PORT-025" },
  { path: "/trace", title: "WeaveTrace", module: "WeaveTrace", primaryRequirementId: "SW-TRACE-023" },
  { path: "/guard", title: "WeaveGuard", module: "WeaveGuard", primaryRequirementId: "SW-GUARD-024" },
  { path: "/port", title: "WeavePort", module: "WeavePort", primaryRequirementId: "SW-PORT-025" },
];

export interface NavEntry {
  label: string;
  path: string;
}

/** The 11 primary navigation entries (Requirement 11.6), each linking to a route above. */
export const PRIMARY_NAV: readonly NavEntry[] = [
  { label: "WeaveFusion", path: "/import" },
  { label: "WeaveSchema", path: "/schema" },
  { label: "WeaveFlow", path: "/workflow" },
  { label: "WeaveStudio", path: "/studio" },
  { label: "WeaveLab", path: "/lab" },
  { label: "WeaveSync", path: "/history" },
  { label: "WeaveInsights", path: "/analytics" },
  { label: "WeaveDeploy", path: "/publish" },
  { label: "WeaveTrace", path: "/trace" },
  { label: "WeaveGuard", path: "/guard" },
  { label: "WeavePort", path: "/port" },
];

export const MODULE_NAMES = [
  "WeaveFusion",
  "WeaveSchema",
  "WeaveFlow",
  "WeaveStudio",
  "WeaveLab",
  "WeaveSync",
  "WeaveInsights",
  "WeaveDeploy",
] as const;

export function findRoute(path: string): RouteDef | undefined {
  return ROUTES.find((r) => r.path === path);
}
