"use client";
import { useMemo, useState, type ChangeEvent } from "react";
import { GitMerge } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { importBundle } from "@/core/port/bundle";
import { decryptBundle, isEncryptedBundle } from "@/core/port/encrypt";
import { CODES } from "@/core/registry/codes";
import { applyMerge, planMerge, type MergeConflict, type Resolution } from "@/core/sync/merge";
import { parseWeaveSpec } from "@/core/weavespec/parse";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import type { SyncState } from "./useSync";

/** The largest file read as the incoming side. Bundles have their own limits inside `importBundle`. */
const MAX_FILE_BYTES = 50 * 1024 * 1024;

type Incoming = { label: string; doc: WeaveSpecDocument };
type Choice = "current" | "incoming" | "manual";
interface Decision {
  choice: Choice;
  /** The JSON text of a manual value. `null` removes the element. */
  text: string;
}

const pretty = (v: unknown): string => (v === undefined ? "null" : JSON.stringify(v, null, 2));
const SIDE: Record<MergeConflict["current"], string> = { changed: "changed it", deleted: "deleted it", added: "added it" };

async function readIncoming(file: File, password: string): Promise<{ ok: true; doc: WeaveSpecDocument } | { ok: false; message: string; needsPassword?: boolean }> {
  if (file.size > MAX_FILE_BYTES) return { ok: false, message: "The file is larger than 50 MB." };
  let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
  if (isEncryptedBundle(bytes)) {
    if (!password) return { ok: false, needsPassword: true, message: "This bundle is protected with a password. Enter the password, then choose the file again." };
    const opened = await decryptBundle(bytes, password);
    if (!opened.ok) return { ok: false, message: `${opened.issues[0]?.code ?? CODES.BUNDLE_DECRYPTION_FAILED}: ${opened.issues[0]?.message ?? "the bundle could not be opened"}` };
    bytes = opened.bytes;
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const out = await importBundle(bytes);
    if (!out.ok) return { ok: false, message: `${out.issues[0]?.code}: ${out.issues[0]?.message}` };
    return { ok: true, doc: out.document };
  }
  const parsed = parseWeaveSpec(new TextDecoder().decode(bytes));
  if (!parsed.document) return { ok: false, message: `${parsed.issues[0]?.code ?? CODES.INVALID_JSON}: ${parsed.issues[0]?.message ?? "the file is not a WeaveSpec configuration"}` };
  return { ok: true, doc: parsed.document };
}

/**
 * Local three-way merge (Phase 08A). The draft is the current side; the incoming side is another published version or a
 * configuration file or bundle; the base is the published version both grew from. Changes made on one side only are
 * taken; every element changed on both sides waits for the person's decision. Nothing is saved until the merged result
 * passes validation, and the merge is recorded in the audit history.
 */
export function MergePanel({ s }: { s: SyncState }) {
  const current = s.m.doc;
  const withDocs = s.versions.filter((v) => v.doc);
  const [baseId, setBaseId] = useState(withDocs[0]?.row.id ?? "");
  const [incomingId, setIncomingId] = useState("");
  const [fromFile, setFromFile] = useState<Incoming | null>(null);
  const [password, setPassword] = useState("");
  const [fileError, setFileError] = useState("");
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const base = useMemo(() => s.versions.find((v) => v.row.id === baseId)?.doc ?? null, [s.versions, baseId]);
  const incoming = useMemo<Incoming | null>(() => {
    if (incomingId === "file") return fromFile;
    const v = s.versions.find((x) => x.row.id === incomingId);
    return v?.doc ? { label: `version ${v.row.versionNumber}`, doc: v.doc } : null;
  }, [incomingId, fromFile, s.versions]);
  const planned = useMemo(() => (base && current && incoming ? planMerge(base, current, incoming.doc).plan : null), [base, current, incoming]);

  const reset = () => {
    setDecisions({});
    setErrors([]);
  };
  const cancel = () => {
    reset();
    setIncomingId("");
    setFromFile(null);
    setPassword("");
    setFileError("");
    setMessage("The merge was cancelled. Nothing was changed.");
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFileError("");
    setMessage("");
    reset();
    const out = await readIncoming(file, password);
    if (!out.ok) {
      setFromFile(null);
      setFileError(out.message);
      return;
    }
    setFromFile({ label: file.name, doc: out.doc });
  };

  const decide = (c: MergeConflict, choice: Choice) =>
    setDecisions((d) => ({ ...d, [c.id]: { choice, text: d[c.id]?.text ?? pretty(choice === "incoming" ? c.incomingValue : c.currentValue) } }));
  const edit = (id: string, text: string) => setDecisions((d) => ({ ...d, [id]: { choice: "manual", text } }));

  const apply = async () => {
    if (!base || !current || !incoming || !planned) return;
    const resolutions: Record<string, Resolution> = {};
    const bad: string[] = [];
    for (const c of planned.conflicts) {
      const d = decisions[c.id];
      if (!d) continue;
      if (d.choice !== "manual") resolutions[c.id] = { take: d.choice };
      else {
        try {
          resolutions[c.id] = { take: "manual", value: JSON.parse(d.text) as unknown };
        } catch {
          bad.push(`${c.label}: the manual value is not valid JSON.`);
        }
      }
    }
    if (bad.length > 0) return setErrors(bad);
    const out = applyMerge(base, current, incoming.doc, resolutions);
    if (!out.ok) {
      setErrors(out.reason === "UNRESOLVED" ? [`${out.unresolved.length} conflict${out.unresolved.length === 1 ? "" : "s"} still need${out.unresolved.length === 1 ? "s" : ""} a decision.`] : out.issues.map((i) => `${i.code} at ${i.path}: ${i.message}`));
      return;
    }
    setBusy(true);
    const saved = await s.m.apply(() => ({ ok: true, doc: out.doc, audit: { actionCode: CODES.REVISION_MERGED, subjectId: incoming.label.slice(0, 120) } }), { done: "Merged." });
    setBusy(false);
    if (!saved.ok) return setErrors([saved.message]);
    const warn = out.warnings.length > 0 ? ` Look at ${out.warnings.length} policy finding${out.warnings.length === 1 ? "" : "s"} in the validation center.` : "";
    setMessage(`The merge of ${incoming.label} is saved to the draft: ${out.plan.automatic.length} automatic change${out.plan.automatic.length === 1 ? "" : "s"} and ${out.plan.conflicts.length} decided conflict${out.plan.conflicts.length === 1 ? "" : "s"}. Publish the draft to make it the running application.${warn}`);
    setIncomingId("");
    setFromFile(null);
    reset();
    s.reload();
  };

  if (!current) return null;
  const undecided = planned ? planned.conflicts.filter((c) => !decisions[c.id]).length : 0;

  return (
    <div className="space-y-5" data-testid="merge-panel">
      <section aria-labelledby="mg-heading" className="space-y-2">
        <h3 id="mg-heading" className="flex items-center gap-2 text-base font-semibold"><GitMerge className="h-4 w-4" aria-hidden="true" /> Merge two edited configurations</h3>
        <p className="text-sm text-muted" data-testid="merge-scope">
          This is a local merge on this device: it combines the draft with another version or a configuration file that grew from the same published version. It is not real-time editing by several people at once, and nothing is sent anywhere.
        </p>
      </section>

      {message ? <p role="status" className="rounded-md border border-border bg-surface p-3 text-sm" data-testid="merge-result">{message}</p> : null}

      {withDocs.length === 0 ? (
        <p className="text-sm text-muted" data-testid="merge-no-base">Publish a version first. A merge needs the published version both sides started from.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Common starting point (base)" hint="The published version both sides started from.">
            <Select value={baseId} onChange={(e) => { setBaseId(e.target.value); reset(); }} data-testid="merge-base">
              {withDocs.map((v) => <option key={v.row.id} value={v.row.id}>Version {v.row.versionNumber}{v.active ? " (active)" : ""}</option>)}
            </Select>
          </Field>
          <Field label="Current side" hint="Your draft, with its unpublished changes.">
            <Input value="The draft" readOnly aria-readonly="true" />
          </Field>
          <Field label="Incoming side" hint="Another version, or a WeaveSpec file or bundle exported elsewhere.">
            <Select value={incomingId} onChange={(e) => { setIncomingId(e.target.value); setMessage(""); reset(); }} data-testid="merge-incoming">
              <option value="">Choose…</option>
              {withDocs.map((v) => <option key={v.row.id} value={v.row.id}>Version {v.row.versionNumber}</option>)}
              <option value="file">A file (.json, .zip or .swenc)</option>
            </Select>
          </Field>
        </div>
      )}

      {incomingId === "file" ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Password (only for a protected .swenc bundle)">
            <Input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="merge-password" />
          </Field>
          <Field label="Configuration file" error={fileError || null}>
            <Input type="file" accept=".json,.zip,.swenc,application/json,application/zip" onChange={(e) => void onFile(e)} data-testid="merge-file" />
          </Field>
          {fromFile ? <p className="text-sm" data-testid="merge-file-name">Incoming: <UntrustedText value={fromFile.label} /></p> : null}
        </div>
      ) : null}

      {planned && incoming ? (
        <>
          <section aria-labelledby="mg-auto" className="space-y-2">
            <h4 id="mg-auto" className="text-sm font-semibold">Taken automatically ({planned.automatic.length})</h4>
            {planned.automatic.length === 0 ? <p className="text-sm text-muted">No change on only one side.</p> : (
              <Table caption="Changes made on one side only, or the same way on both">
                <thead><tr><Th>Element</Th><Th>Kind</Th><Th>Change</Th><Th>From</Th></tr></thead>
                <tbody data-testid="merge-automatic">
                  {planned.automatic.map((a, i) => (
                    <tr key={`${a.kind}:${a.label}:${i}`} data-testid="merge-auto-row">
                      <Td><UntrustedText value={a.label} /></Td><Td>{a.kind}</Td><Td>{a.change}</Td>
                      <Td>{a.from === "both" ? "both sides" : a.from === "current" ? "the draft" : <UntrustedText value={incoming.label} />}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </section>

          <section aria-labelledby="mg-conf" className="space-y-3">
            <h4 id="mg-conf" className="text-sm font-semibold">Conflicts ({planned.conflicts.length}) {planned.conflicts.length > 0 ? <Badge tone={undecided > 0 ? "warning" : "success"} data-testid="merge-undecided">{undecided} undecided</Badge> : null}</h4>
            {planned.conflicts.length === 0 ? <p className="text-sm text-muted" data-testid="merge-no-conflicts">No element was changed on both sides.</p> : null}
            <ul className="space-y-4" data-testid="merge-conflicts">
              {planned.conflicts.map((c) => {
                const d = decisions[c.id];
                const name = `merge-${c.id}`;
                return (
                  <li key={c.id} className="space-y-2 rounded-md border border-border p-3" data-testid="merge-conflict" data-id={c.id}>
                    <p className="text-sm"><span className="font-medium"><UntrustedText value={c.label} /></span> <span className="text-muted">({c.kind})</span>: the draft {SIDE[c.current]}; <UntrustedText value={incoming.label} /> {SIDE[c.incoming]}.</p>
                    <div className="grid gap-2 md:grid-cols-3">
                      {([["Base", c.base], ["Current (the draft)", c.currentValue], ["Incoming", c.incomingValue]] as const).map(([label, value]) => (
                        <div key={label}>
                          <p className="text-xs font-medium text-muted">{label}</p>
                          <pre className="max-h-48 overflow-auto rounded bg-surface-2 p-2 text-xs"><UntrustedText value={value === undefined || value === null ? "(not present)" : pretty(value)} /></pre>
                        </div>
                      ))}
                    </div>
                    <fieldset className="flex flex-wrap gap-4 text-sm">
                      <legend className="sr-only">Decision for {c.label}</legend>
                      <label className="flex items-center gap-1.5"><input type="radio" className="h-6 w-6" name={name} checked={d?.choice === "current"} onChange={() => decide(c, "current")} data-testid="keep-current" /> Keep current</label>
                      <label className="flex items-center gap-1.5"><input type="radio" className="h-6 w-6" name={name} checked={d?.choice === "incoming"} onChange={() => decide(c, "incoming")} data-testid="accept-incoming" /> Accept incoming</label>
                      <label className="flex items-center gap-1.5"><input type="radio" className="h-6 w-6" name={name} checked={d?.choice === "manual"} onChange={() => decide(c, "manual")} data-testid="edit-manually" /> Edit manually</label>
                    </fieldset>
                    {d?.choice === "manual" ? (
                      <Field label="Merged value as JSON (null removes the element)">
                        <textarea className="block min-h-32 w-full rounded-md border border-border-strong bg-surface p-2 font-mono text-xs" value={d.text} onChange={(e) => edit(c.id, e.target.value)} spellCheck={false} data-testid="manual-value" />
                      </Field>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>

          {errors.length > 0 ? (
            <ul role="alert" className="space-y-1 rounded-md border border-danger p-3 text-sm text-danger" data-testid="merge-errors">
              {errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void apply()} disabled={busy || undecided > 0} data-testid="apply-merge">Save the merge to the draft</Button>
            <Button variant="secondary" onClick={cancel} disabled={busy} data-testid="cancel-merge">Cancel the merge</Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
