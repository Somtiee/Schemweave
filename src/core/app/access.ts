import type { Role, RoleAccess, WeaveSpecDocument } from "../weavespec/schema";

/**
 * Role-based access for generated applications. This is a LOCAL SIMULATION of who is acting: the browser user picks
 * the role, nothing proves who they are, and the data sits in their own browser. It prevents honest mistakes and shows
 * how an application would behave for each role. It is not authentication, not authorization and not tenant isolation.
 */

export type Action = "read" | "create" | "update" | "delete";
export const ACTIONS: readonly Action[] = ["read", "create", "update", "delete"];
export type Preset = RoleAccess["preset"];
export const PRESETS: readonly Preset[] = ["administrator", "manager", "staff", "reviewer", "viewer", "custom"];

export const PRESET_ACTIONS: Readonly<Record<Exclude<Preset, "custom">, readonly Action[]>> = {
  administrator: ["read", "create", "update", "delete"],
  manager: ["read", "create", "update"],
  staff: ["read", "create", "update"],
  reviewer: ["read"],
  viewer: ["read"],
};

/** Which presets may open the reports and analytics pages. */
export const PRESET_REPORTS: Readonly<Record<Exclude<Preset, "custom">, boolean>> = { administrator: true, manager: true, staff: false, reviewer: true, viewer: false };

export const PRESET_LABEL: Readonly<Record<Preset, string>> = {
  administrator: "Administrator: everything, including delete",
  manager: "Manager: read, create and update, with reports",
  staff: "Staff: read, create and update",
  reviewer: "Reviewer: read, with reports",
  viewer: "Viewer: read only",
  custom: "Custom: choose per entity",
};

export interface EffectiveRole {
  name: string;
  access: RoleAccess;
  /** True for the role every generated application falls back on when the model defines none. */
  builtIn: boolean;
  /** The role as stored, when it comes from the model. */
  role: Role | null;
}

/** The roles an application offers. A model with no roles still gets one, so any valid model yields a usable app. */
export function effectiveRoles(doc: WeaveSpecDocument): EffectiveRole[] {
  if (doc.roles.length === 0) return [{ name: "Administrator", access: { preset: "administrator" }, builtIn: true, role: null }];
  // A role without access settings acts like staff: it reads, creates and updates, and never deletes.
  return doc.roles.map((r) => ({ name: r.name, access: r.access ?? { preset: "staff" }, builtIn: false, role: r }));
}

export function findRole(doc: WeaveSpecDocument, name: string): EffectiveRole | undefined {
  const key = name.trim().toLowerCase();
  return effectiveRoles(doc).find((r) => r.name.trim().toLowerCase() === key);
}

export function allowedActions(access: RoleAccess, entityId: string): readonly Action[] {
  if (access.preset === "custom") return access.entities?.[entityId] ?? [];
  return PRESET_ACTIONS[access.preset];
}

export function can(doc: WeaveSpecDocument, roleName: string, entityId: string, action: Action): boolean {
  const role = findRole(doc, roleName);
  if (!role) return false;
  const list = allowedActions(role.access, entityId);
  // Writing needs reading: a role that may not see an entity may not change it either.
  return list.includes(action) && (action === "read" || list.includes("read"));
}

export function canViewReports(doc: WeaveSpecDocument, roleName: string): boolean {
  const role = findRole(doc, roleName);
  if (!role) return false;
  return role.access.preset === "custom" ? role.access.reports === true : PRESET_REPORTS[role.access.preset];
}

export type Authorization = { ok: true } | { ok: false; message: string };

export function authorize(doc: WeaveSpecDocument, roleName: string, entityId: string, action: Action): Authorization {
  const role = findRole(doc, roleName);
  const entity = doc.entities.find((e) => e.id === entityId);
  if (!role) return { ok: false, message: `The role "${roleName.slice(0, 64)}" is not defined in this application.` };
  if (!entity) return { ok: false, message: "The entity does not exist." };
  if (!can(doc, roleName, entityId, action)) return { ok: false, message: `${role.name} may not ${action} ${entity.name} records.` };
  return { ok: true };
}

/** The standard roles a person can add in one step. Custom roles are added by name. */
export const STANDARD_ROLES: ReadonlyArray<{ name: string; preset: Exclude<Preset, "custom"> }> = [
  { name: "Administrator", preset: "administrator" },
  { name: "Manager", preset: "manager" },
  { name: "Staff", preset: "staff" },
  { name: "Reviewer", preset: "reviewer" },
  { name: "Viewer", preset: "viewer" },
];
