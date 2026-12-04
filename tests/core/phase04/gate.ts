import { WeaveSpecDocumentSchema, type WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { validate } from "../../../src/core/weavespec/validate";

/** The check the store applies before it writes a draft: the schema parse, then referential validation. */
export function gateDocumentForTest(doc: WeaveSpecDocument): boolean {
  const parsed = WeaveSpecDocumentSchema.safeParse(doc);
  return parsed.success && validate(parsed.data).valid;
}
