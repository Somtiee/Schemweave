import { fc } from "../../support/fc-config";
import { venueSample } from "../../../src/lib/samples/venues";
import type { Entity, Field, WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { gateDocument } from "../../../src/storage/repositories/drafts";
import { emptyDocument } from "../../../src/storage/repositories/projects";
import type { RecordRow } from "../../../src/core/app/records";

export const NOW = "2026-03-10T09:00:00.000Z";

export function venueDoc(): WeaveSpecDocument {
  const gate = gateDocument(venueSample());
  if (!gate.ok) throw new Error(`the venue sample is invalid: ${gate.issues.map((i) => `${i.code} ${i.path} ${i.message}`).join("; ")}`);
  return gate.document;
}

export const row = (entityId: string, id: string, fields: RecordRow["fields"], createdAt = NOW): RecordRow => ({ id, entityId, fields, createdAt, updatedAt: createdAt });

/** A random model: names, fields, types and links are all generated, so nothing about a use case is built in. */
export interface GeneratedModel {
  doc: WeaveSpecDocument;
  /** A valid value (as form text) for every non-key field of every entity, by entity id then field name. */
  values: Record<string, Array<Record<string, string>>>;
}

const WORDS = ["Kite", "Orchard", "Lantern", "Ferry", "Quilt", "Anvil", "Meadow", "Sprocket", "Harpoon", "Tundra", "Bobbin", "Cairn"];
const TYPES: Field["fieldType"][] = ["string", "integer", "decimal", "boolean", "date", "enum"];

const arbIsoDay = fc.integer({ min: 0, max: 36500 }).map((n) => new Date(Date.UTC(2000, 0, 1) + n * 86400000).toISOString().slice(0, 10));
const arbWord = fc.stringMatching(/^[A-Za-z][A-Za-z0-9 ]{0,14}$/).map((s) => s.trim() || "x");

function valueFor(f: Field): fc.Arbitrary<string> {
  switch (f.fieldType) {
    case "integer":
      return fc.integer({ min: 0, max: 100000 }).map(String);
    case "decimal":
      return fc.tuple(fc.integer({ min: 0, max: 99999 }), fc.integer({ min: 0, max: 99 })).map(([a, b]) => `${a}.${String(b).padStart(2, "0")}`);
    case "boolean":
      return fc.constantFrom("true", "false");
    case "date":
      return arbIsoDay;
    case "enum":
      return fc.constantFrom(...(f.enumValues ?? ["a"]));
    default:
      return arbWord;
  }
}

export const arbModel: fc.Arbitrary<GeneratedModel> = fc
  .record({
    entityCount: fc.integer({ min: 1, max: 3 }),
    fieldTypes: fc.array(fc.array(fc.constantFrom(...TYPES), { minLength: 1, maxLength: 5 }), { minLength: 3, maxLength: 3 }),
    linked: fc.boolean(),
    wordOffset: fc.integer({ min: 0, max: WORDS.length - 1 }),
  })
  .chain(({ entityCount, fieldTypes, linked, wordOffset }) => {
    const doc = emptyDocument(`Generated ${wordOffset}`);
    const entities: Entity[] = [];
    for (let i = 0; i < entityCount; i++) {
      const name = `${WORDS[(wordOffset + i) % WORDS.length]} ${i + 1}`;
      const fields: Field[] = [{ id: `f-${i}-key`, name: "Key", fieldType: "string", isPrimaryKey: true, sourceReferences: [] }];
      (fieldTypes[i] ?? []).forEach((t, j) => {
        fields.push({ id: `f-${i}-${j}`, name: `${WORDS[(wordOffset + i + j + 3) % WORDS.length]} ${j}`, fieldType: t, isPrimaryKey: false, ...(t === "enum" ? { enumValues: ["alpha", "beta", "gamma"] } : {}), sourceReferences: [] });
      });
      if (linked && i > 0) fields.push({ id: `f-${i}-link`, name: "Parent", fieldType: "reference", isPrimaryKey: false, foreignKey: { entityId: "e-0" }, sourceReferences: [] });
      entities.push({ id: `e-${i}`, name, fields, sourceReferences: [] });
    }
    doc.entities.push(...entities);
    const perEntity = entities.map((e) =>
      fc.array(
        fc.tuple(...e.fields.filter((f) => !f.isPrimaryKey && !f.foreignKey).map((f) => valueFor(f).map((v) => [f.name, v] as const))).map((pairs) => Object.fromEntries(pairs) as Record<string, string>),
        { minLength: 1, maxLength: 4 },
      ),
    );
    return fc.tuple(...perEntity).map((lists): GeneratedModel => ({ doc, values: Object.fromEntries(entities.map((e, i) => [e.id, lists[i] ?? []])) }));
  });
