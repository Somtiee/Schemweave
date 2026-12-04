import { stableId } from "../schema/ids";
import type { WeaveSpecDocument } from "../weavespec/schema";

/**
 * Gives the documents and revisions of an imported model identifiers of their own, so that restoring them next to the
 * project they were exported from never overwrites that project's rows. Every source reference follows. Pure.
 */
export function remapSourceIds(doc: WeaveSpecDocument, scope: string): { doc: WeaveSpecDocument; documents: Map<string, string>; revisions: Map<string, string> } {
  const documents = new Map(doc.importedDocuments.map((d) => [d.id, stableId("doc", scope, d.id)]));
  const revisions = new Map(doc.documentRevisions.map((r) => [r.id, stableId("rev", scope, r.id)]));
  const refs = <T extends { documentRevisionId: string }>(list: T[]): T[] => list.map((s) => ({ ...s, documentRevisionId: revisions.get(s.documentRevisionId) ?? s.documentRevisionId }));
  return {
    documents,
    revisions,
    doc: {
      ...doc,
      importedDocuments: doc.importedDocuments.map((d) => ({ ...d, id: documents.get(d.id) as string })),
      documentRevisions: doc.documentRevisions.map((r) => ({ ...r, id: revisions.get(r.id) as string, importedDocumentId: documents.get(r.importedDocumentId) ?? r.importedDocumentId })),
      entities: doc.entities.map((e) => ({ ...e, sourceReferences: refs(e.sourceReferences), fields: e.fields.map((f) => ({ ...f, sourceReferences: refs(f.sourceReferences) })) })),
      relationships: doc.relationships.map((r) => ({ ...r, sourceReferences: refs(r.sourceReferences) })),
      businessRules: doc.businessRules.map((r) => ({ ...r, sourceReferences: refs(r.sourceReferences) })),
    },
  };
}
