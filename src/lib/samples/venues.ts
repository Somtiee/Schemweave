import type { BusinessRule, Entity, Field, Transition, WeaveSpecDocument, WorkflowState } from "@/core/weavespec/schema";
import { emptyDocument } from "@/storage/repositories/projects";

/**
 * A second synthetic sample: booking community venues. It is not one of the five planned example applications
 * (inventory, leave, transcripts, procurement, IT assets), and the generated application has no code of its own: it is
 * produced by the same renderer from this model. It contains no real data.
 */
export const VENUE_SAMPLE_NAME = "Venue bookings (synthetic)";

const field = (id: string, name: string, fieldType: Field["fieldType"], extra: Partial<Field> = {}): Field => ({ id, name, fieldType, isPrimaryKey: false, sourceReferences: [], ...extra });

const state = (id: string, label: string, kind: NonNullable<WorkflowState["kind"]>, extra: Partial<WorkflowState> = {}): WorkflowState => ({
  id,
  label,
  isInitial: kind === "start",
  isFinal: kind === "completion" || kind === "rejection" || kind === "end",
  kind,
  provenance: { origin: "manual", note: "Written by hand for the synthetic sample." },
  ...extra,
});

const edge = (id: string, from: string, to: string, event: string, extra: Partial<Transition> = {}): Transition => ({ id, from, to, event, priority: 0, actions: [], provenance: { origin: "manual" }, ...extra });

const setStatus = (value: string) => ({ name: "setField", params: { entityId: "ent-booking", recordId: "$record", field: "Status", value } });

export function venueSample(): WeaveSpecDocument {
  const doc = emptyDocument(VENUE_SAMPLE_NAME);
  const venue: Entity = {
    id: "ent-venue",
    name: "Venue",
    sourceReferences: [],
    fields: [
      field("fld-venue-code", "Code", "string", { isPrimaryKey: true }),
      field("fld-venue-name", "Name", "string", { required: true, validation: { maxLength: 80 } }),
      field("fld-venue-area", "Area", "enum", { enumValues: ["Downtown", "Harbour", "Campus"], required: true }),
      field("fld-venue-capacity", "Capacity", "integer", { required: true, validation: { min: "1", max: "5000" } }),
      field("fld-venue-rate", "Hourly rate", "decimal", { required: true, validation: { min: "0" } }),
      field("fld-venue-inspection", "Next inspection", "date"),
    ],
  };
  const booking: Entity = {
    id: "ent-booking",
    name: "Booking",
    sourceReferences: [],
    fields: [
      field("fld-booking-ref", "Reference", "string", { isPrimaryKey: true }),
      field("fld-booking-venue", "Venue", "reference", { required: true, foreignKey: { entityId: "ent-venue", fieldId: "fld-venue-code" } }),
      field("fld-booking-organizer", "Organizer", "string", { required: true }),
      field("fld-booking-date", "Event date", "date", { required: true }),
      field("fld-booking-hours", "Hours", "integer", { required: true, validation: { min: "1", max: "12" } }),
      field("fld-booking-quote", "Quote", "decimal", { required: true, validation: { min: "0" } }),
      field("fld-booking-status", "Status", "enum", { enumValues: ["Requested", "Confirmed", "Declined"], defaultValue: "Requested", required: true }),
    ],
  };
  doc.entities.push(venue, booking);
  doc.relationships.push({ id: "rel-venue-booking", fromEntityId: "ent-venue", toEntityId: "ent-booking", cardinality: "one-to-many", sourceReferences: [] });

  doc.roles.push(
    { id: "role-admin", name: "Administrator", access: { preset: "administrator" } },
    { id: "role-manager", name: "Manager", access: { preset: "manager" } },
    { id: "role-director", name: "Director", access: { preset: "reviewer" } },
    { id: "role-organizer", name: "Organizer", access: { preset: "custom", entities: { "ent-venue": ["read"], "ent-booking": ["read", "create"] } } },
    { id: "role-viewer", name: "Viewer", access: { preset: "viewer" } },
  );

  const rule = (id: string, expression: string, details: BusinessRule["details"]): BusinessRule => ({ id, status: "approved", expression, sourceReferences: [], manualAuthorship: true, ...(details ? { details } : {}) });
  doc.businessRules.push(
    rule("rule-long-booking", "hours > 8", {
      kind: "threshold-approval",
      mode: "trigger",
      sourceText: "Bookings longer than 8 hours need the director's approval.",
      targetField: "Hours",
      entityId: "ent-booking",
      fieldId: "fld-booking-hours",
      fieldResolution: "explicit",
      operator: ">",
      value: "8",
      action: "require-approval",
      requiredRole: "Director",
      critical: true,
      extractionMethod: "written by hand",
      approval: { actor: "sample", at: "2026-01-01T00:00:00.000Z", criticalAcknowledged: true },
    }),
    rule("rule-max-hours", "hours <= 12", {
      kind: "limit",
      mode: "constraint",
      sourceText: "A booking is at most 12 hours.",
      targetField: "Hours",
      entityId: "ent-booking",
      fieldId: "fld-booking-hours",
      fieldResolution: "explicit",
      operator: "<=",
      value: "12",
      action: "validate",
      critical: false,
      extractionMethod: "written by hand",
    }),
  );

  doc.workflows.push({
    id: "wf-booking",
    name: "Booking approval",
    entityId: "ent-booking",
    states: [
      state("st-start", "Start", "start"),
      state("st-submit", "Request a booking", "trigger", { role: "Organizer" }),
      state("st-manager", "Manager review", "approval", { role: "Manager" }),
      state("st-long", "Longer than 8 hours?", "branch"),
      state("st-director", "Director review", "approval", { role: "Director" }),
      state("st-fix", "Return for correction", "return", { role: "Organizer", maxVisits: 3 }),
      state("st-confirmed", "Confirmed", "completion", { entryActions: [setStatus("Confirmed"), { name: "notify", params: { role: "Organizer", message: "Your booking is confirmed." } }] }),
      state("st-declined", "Declined", "rejection", { entryActions: [setStatus("Declined"), { name: "notify", params: { role: "Organizer", message: "Your booking was declined." } }] }),
      state("st-withdrawn", "Withdrawn", "end"),
    ],
    transitions: [
      edge("tr-start", "st-start", "st-submit", "auto"),
      edge("tr-submit", "st-submit", "st-manager", "submit", { label: "Request" }),
      edge("tr-manager-ok", "st-manager", "st-long", "approve", { label: "Approve" }),
      edge("tr-manager-no", "st-manager", "st-declined", "reject", { priority: 1, label: "Decline" }),
      edge("tr-manager-back", "st-manager", "st-fix", "return", { priority: 2, label: "Return" }),
      edge("tr-long-yes", "st-long", "st-director", "auto", { ruleIds: ["rule-long-booking"], ruleMode: "holds", label: "Longer than 8 hours" }),
      edge("tr-long-no", "st-long", "st-confirmed", "auto", { priority: 1, ruleIds: ["rule-long-booking"], ruleMode: "fails", label: "Up to 8 hours" }),
      edge("tr-director-ok", "st-director", "st-confirmed", "approve", { label: "Approve" }),
      edge("tr-director-no", "st-director", "st-declined", "reject", { priority: 1, label: "Decline" }),
      edge("tr-director-back", "st-director", "st-fix", "return", { priority: 2, label: "Return" }),
      edge("tr-resubmit", "st-fix", "st-manager", "resubmit", { label: "Resubmit" }),
      edge("tr-withdraw", "st-fix", "st-withdrawn", "withdraw", { label: "Withdraw" }),
    ],
  });
  return doc;
}
