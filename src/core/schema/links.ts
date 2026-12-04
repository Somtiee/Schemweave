import { locate } from "../fusion/source";
import type { SourceReference, WeaveSpecDocument } from "../weavespec/schema";
import { normalizeName, singular, stableId, words } from "./ids";
import type { SchemaSource } from "./infer";

/**
 * Multi-document fusion. Everything here is generic: it compares names and structure, never file names. It proposes
 * links that a person reviews, and it summarizes which documents contribute which parts of the one WeaveSpec.
 */

export interface FormMatch {
  label: string;
  fieldId: string;
  fieldName: string;
  exact: boolean;
  location: string;
}

export interface FormProposal {
  key: string;
  revisionId: string;
  fileName: string;
  entityId: string;
  entityName: string;
  matches: FormMatch[];
  unmatchedLabels: string[];
  status: "candidate";
}

const MIN_MATCHES = 2;

function labelMatches(label: string, fieldName: string): "exact" | "partial" | null {
  const a = normalizeName(label);
  const b = normalizeName(fieldName);
  if (a === "" || b === "") return null;
  if (a === b) return "exact";
  const at = new Set(words(label).map(singular));
  const bt = words(fieldName).map(singular);
  if (bt.length > 0 && bt.every((w) => at.has(w)) && bt.join("").length >= 4) return "partial";
  return null;
}

/**
 * Form-field labels found in documents (Word form lines, PDF widgets, `Label: ____` lines) matched to entity fields.
 * An entity needs at least two matching labels, so one common word such as "name" is never enough.
 */
export function proposeForms(sources: SchemaSource[], doc: WeaveSpecDocument): FormProposal[] {
  const out: FormProposal[] = [];
  const have = new Set(doc.formDefinitions.map((f) => f.entityId));
  for (const source of [...sources].sort((a, b) => a.fileName.localeCompare(b.fileName) || a.revisionId.localeCompare(b.revisionId))) {
    const labels = source.document.blocks.flatMap((b) => (b.kind === "field" ? [{ label: b.label, location: locate(b.source) }] : []));
    if (labels.length < MIN_MATCHES) continue;
    for (const entity of doc.entities) {
      if (have.has(entity.id)) continue;
      const matches: FormMatch[] = [];
      const used = new Set<string>();
      for (const l of labels) {
        let best: { fieldId: string; fieldName: string; exact: boolean } | null = null;
        for (const f of entity.fields) {
          if (used.has(f.id)) continue;
          const m = labelMatches(l.label, f.name);
          if (m === "exact") {
            best = { fieldId: f.id, fieldName: f.name, exact: true };
            break;
          }
          if (m === "partial" && !best) best = { fieldId: f.id, fieldName: f.name, exact: false };
        }
        if (best) {
          used.add(best.fieldId);
          matches.push({ label: l.label, ...best, location: l.location });
        }
      }
      if (matches.length < MIN_MATCHES) continue;
      out.push({
        key: stableId("fm", source.revisionId, entity.id),
        revisionId: source.revisionId,
        fileName: source.fileName,
        entityId: entity.id,
        entityName: entity.name,
        matches,
        unmatchedLabels: labels.map((l) => l.label).filter((l) => !matches.some((m) => m.label === l)),
        status: "candidate",
      });
    }
  }
  return out.sort((a, b) => b.matches.filter((m) => m.exact).length - a.matches.filter((m) => m.exact).length || a.key.localeCompare(b.key));
}

export function acceptFormProposal(doc: WeaveSpecDocument, proposal: FormProposal): { ok: true; doc: WeaveSpecDocument } | { ok: false; message: string } {
  if (!doc.entities.some((e) => e.id === proposal.entityId)) return { ok: false, message: "The entity of this form is not in the draft." };
  const id = stableId("form", proposal.key);
  if (doc.formDefinitions.some((f) => f.id === id)) return { ok: false, message: "This form was already accepted." };
  const entity = doc.entities.find((e) => e.id === proposal.entityId);
  const valid = proposal.matches.filter((m) => entity?.fields.some((f) => f.id === m.fieldId));
  if (valid.length === 0) return { ok: false, message: "None of the matched fields is in the entity any more." };
  const refs: SourceReference[] = [{ documentRevisionId: proposal.revisionId, location: proposal.matches[0]?.location ?? "" }];
  return {
    ok: true,
    doc: { ...doc, formDefinitions: [...doc.formDefinitions, { id, entityId: proposal.entityId, inputs: valid.map((m, order) => ({ fieldId: m.fieldId, order })), sourceReferences: refs }] },
  };
}

export interface Contribution {
  revisionId: string;
  fileName: string;
  fileType: string;
  entities: number;
  fields: number;
  relationships: number;
  rules: number;
  forms: number;
}

/** Which documents contribute what to the one WeaveSpec, counted from the source references of its elements. */
export function contributions(doc: WeaveSpecDocument): Contribution[] {
  const byRevision = new Map<string, Contribution>();
  for (const rev of doc.documentRevisions) {
    const parent = doc.importedDocuments.find((d) => d.id === rev.importedDocumentId);
    byRevision.set(rev.id, { revisionId: rev.id, fileName: parent?.fileName ?? rev.id, fileType: parent?.fileType ?? "", entities: 0, fields: 0, relationships: 0, rules: 0, forms: 0 });
  }
  const bump = (refs: SourceReference[] | undefined, key: keyof Omit<Contribution, "revisionId" | "fileName" | "fileType">) => {
    for (const id of new Set((refs ?? []).map((r) => r.documentRevisionId))) {
      const c = byRevision.get(id);
      if (c) c[key]++;
    }
  };
  for (const e of doc.entities) {
    bump(e.sourceReferences, "entities");
    for (const f of e.fields) bump(f.sourceReferences, "fields");
  }
  for (const r of doc.relationships) bump(r.sourceReferences, "relationships");
  for (const r of doc.businessRules) bump(r.sourceReferences, "rules");
  for (const f of doc.formDefinitions) bump(f.sourceReferences, "forms");
  return [...byRevision.values()].sort((a, b) => a.fileName.localeCompare(b.fileName) || a.revisionId.localeCompare(b.revisionId));
}

/** True when more than one document contributes to the draft: the evidence that fusion happened. */
export const documentsContributing = (list: Contribution[]): number => list.filter((c) => c.entities + c.fields + c.relationships + c.rules + c.forms > 0).length;
