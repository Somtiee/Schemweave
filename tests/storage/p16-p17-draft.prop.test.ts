import { describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { arbitraryAnyDocument, arbitraryValidDocument } from "../support/arbitraries/weaveSpec";
import { validate } from "../../src/core/weavespec/validate";
import { serializeWeaveSpec } from "../../src/core/weavespec/serialize";
import { loadDraft, loadDraftText, saveDraft } from "../../src/storage/repositories/drafts";
import { createProject, emptyDocument } from "../../src/storage/repositories/projects";
import { ensureDefaultWorkspace } from "../../src/storage/repositories/workspaces";
import { resetDb } from "./support/resetDb";

async function newProject(): Promise<string> {
  const ws = await ensureDefaultWorkspace();
  if (!ws.ok) throw new Error("workspace");
  const p = await createProject(ws.value.id, "P");
  if (!p.ok) throw new Error("project");
  return p.value.id;
}

// Feature: schemweave-platform, Property 16: The draft-save validator gate is exact
describe("Property 16: the draft-save validator gate is exact", () => {
  it("saves iff the validator reports no error, and a rejection leaves the stored draft identical", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryAnyDocument(), async (doc) => {
        await resetDb();
        const projectId = await newProject();
        const before = await loadDraftText(projectId);
        const expectOk = !validate(doc).issues.some((i) => i.severity === "error");
        const result = await saveDraft(projectId, doc);
        expect(result.ok).toBe(expectOk);
        const after = await loadDraftText(projectId);
        if (expectOk) expect(after).toEqual({ ok: true, value: serializeWeaveSpec(doc) });
        else {
          expect(result.ok === false && result.issues?.some((i) => i.severity === "error")).toBe(true);
          expect(after).toEqual(before);
        }
      }),
    );
  });
});

// Feature: schemweave-platform, Property 17: Local_Store round-trip
describe("Property 17: Local_Store round-trip", () => {
  it("loads a saved document with identical serializer output", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryValidDocument(), async (doc) => {
        await resetDb();
        const projectId = await newProject();
        expect(await saveDraft(projectId, doc)).toEqual({ ok: true });
        const loaded = await loadDraft(projectId);
        expect(loaded.ok).toBe(true);
        if (loaded.ok) {
          expect(loaded.value?.document).not.toBeNull();
          expect(serializeWeaveSpec(loaded.value!.document!)).toBe(serializeWeaveSpec(doc));
        }
      }),
    );
  });

  it("starts from a valid empty draft", async () => {
    await resetDb();
    const projectId = await newProject();
    const loaded = await loadDraft(projectId);
    expect(loaded.ok && loaded.value?.document?.specVersion).toBe(emptyDocument("x").specVersion);
  });
});
