/**
 * The closed Approved_Action catalog. Action implementations live in actions.ts.
 * Phase 05 added `notify` (an in-app message), `assignRole` and `subtractField` (an exact decimal subtraction that
 * never goes below zero). Every action only changes the in-memory record store it is given; none reaches the network.
 */
export const APPROVED_ACTION_NAMES = ["setField", "createRecord", "appendAuditEvent", "notify", "assignRole", "subtractField"] as const;
export type ApprovedActionName = (typeof APPROVED_ACTION_NAMES)[number];
export function isApprovedActionName(name: string): name is ApprovedActionName {
  return (APPROVED_ACTION_NAMES as readonly string[]).includes(name);
}
