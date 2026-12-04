"use client";
import Link from "next/link";
import { useCallback, useMemo, useState, type ChangeEvent } from "react";
import { FileDown, FileUp, Printer } from "lucide-react";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { importBundle, type BundleImport } from "@/core/port/bundle";
import { checkPassword, decryptBundle, encryptBundle, envelopeInfo, isEncryptedBundle } from "@/core/port/encrypt";
import { exportProject } from "@/core/port/export";
import { importPackage } from "@/core/port/import";
import { recordsToCsv, recordsToJson } from "@/core/port/records";
import { buildReport } from "@/core/port/report";
import { assessReadiness } from "@/core/sync/readiness";
import type { ValidationIssue } from "@/core/weavespec/validate";
import { downloadBytes, downloadText } from "@/lib/download";
import { importInWorker } from "@/lib/fusion/importClient";
import { reportIfError, reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { listVersions } from "@/storage/repositories/deploy";
import { gateDocument, loadDraft } from "@/storage/repositories/drafts";
import { exportProjectBundle, importBundleAsProject, type ParsedSource } from "@/storage/repositories/port";
import { createFromImport } from "@/storage/repositories/projects";
import { loadImpactData } from "@/storage/repositories/sync";
import { ReportView } from "./ReportView";

function IssueList({ issues }: { issues: ValidationIssue[] }) {
  return (
    <ul className="space-y-1" data-testid="issue-list">
      {issues.map((issue, i) => (
        <li key={`${issue.code}-${issue.path}-${i}`} className="rounded-md border border-danger px-3 py-2 text-sm">
          <strong>{issue.code}</strong> ({issue.severity}) at <code className="font-mono text-xs">{issue.path}</code>: <UntrustedText value={issue.message} />
        </li>
      ))}
    </ul>
  );
}

const slug = (s: string) => s.replace(/[^\w.-]+/g, "_").slice(0, 60) || "project";

interface Pending {
  fileName: string;
  result: Extract<BundleImport, { ok: true }>;
  parsed: ParsedSource[];
}

/** WeavePort: portable bundles, record exports, a printable report and the earlier JSON package. Everything is checked before anything is written. */
export function PortWorkbench() {
  const { recent, activeProject, selectProject, reload, version } = useWorkspace();
  const [chosenId, setChosenId] = useState("");
  const projectId = recent.some((p) => p.id === chosenId) ? chosenId : (activeProject?.id ?? "");
  const [source, setSource] = useState("draft");
  const [entityIds, setEntityIds] = useState<string[]>([]);
  const [withSources, setWithSources] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [exportIssues, setExportIssues] = useState<ValidationIssue[]>([]);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [bundleMessage, setBundleMessage] = useState<string | null>(null);
  const [csvEntity, setCsvEntity] = useState("");
  const [showReport, setShowReport] = useState(false);
  const [importIssues, setImportIssues] = useState<ValidationIssue[]>([]);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [importProgress, setImportProgress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordAgain, setPasswordAgain] = useState("");
  const passwordCheck = checkPassword(password, passwordAgain);
  const [locked, setLocked] = useState<{ fileName: string; bytes: Uint8Array } | null>(null);
  const [unlockPassword, setUnlockPassword] = useState("");

  const loader = useCallback(async () => {
    if (!projectId) return null;
    const [draft, versions, data] = await Promise.all([loadDraft(projectId), listVersions(projectId), loadImpactData(projectId)]);
    return { doc: draft.ok ? (draft.value?.document ?? null) : null, versions: versions.ok ? versions.value : [], data: data.ok ? data.value : { records: [], instances: [] } };
  }, [projectId]);
  const loaded = useAsyncValue(loader, version);
  const info = loaded.value;
  const doc = info?.doc ?? null;
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of info?.data.records ?? []) m.set(r.entityId, (m.get(r.entityId) ?? 0) + 1);
    return m;
  }, [info]);
  const sensitive = entityIds.length > 0 || withSources;
  const csvTarget = doc?.entities.find((e) => e.id === csvEntity) ?? doc?.entities[0];
  const report = useMemo(() => {
    if (!doc || !showReport) return null;
    const versions = (info?.versions ?? []).map((v) => ({ versionNumber: v.row.versionNumber, createdAt: v.row.createdAt, changeSummary: v.row.changeSummary, contentHash: v.row.contentHash }));
    return buildReport(doc, { generatedAt: new Date().toISOString(), versions, readiness: assessReadiness(doc, {}) });
  }, [doc, info, showReport]);

  const runBundle = async () => {
    setExportIssues([]);
    setBundleMessage(null);
    const project = recent.find((p) => p.id === projectId);
    if (!project) return;
    setBusy(true);
    const out = await exportProjectBundle(projectId, { source: source === "draft" ? "draft" : { versionId: source }, recordEntityIds: entityIds, includeSourceDocuments: withSources, confirmSensitive: confirm });
    setBusy(false);
    if (!out.ok) {
      if ("error" in out && out.error) reportStorageError(out.error);
      return setExportIssues(out.issues);
    }
    const m = out.manifest;
    const summary = `${m.counts.entities} entities, ${m.counts.rules} rules, ${m.counts.workflows} workflows. Records: ${m.includes.records.included ? m.includes.records.entities.map((e) => `${e.count} ${e.name}`).join(", ") : "none"}. Original documents: ${m.includes.sourceDocuments.included ? m.includes.sourceDocuments.count : "none"}.`;
    if (protect) {
      setBusy(true);
      try {
        // The password lives only in this component's state while the file is made; it is cleared right after.
        const sealed = await encryptBundle(out.bytes, password);
        const name = out.fileName.replace(/\.zip$/, ".swenc");
        downloadBytes(name, sealed, "application/octet-stream");
        setBundleMessage(`Downloaded ${name} (${(sealed.byteLength / 1024).toFixed(1)} KB), protected with your password (AES-256-GCM, key from PBKDF2-SHA-256): ${summary}`);
      } catch (e) {
        setExportIssues([{ code: "BUNDLE_PASSWORD_REJECTED", severity: "error", path: "$", message: e instanceof Error ? e.message : "the bundle could not be protected" }]);
      } finally {
        setPassword("");
        setPasswordAgain("");
        setBusy(false);
      }
      return;
    }
    downloadBytes(out.fileName, out.bytes);
    setBundleMessage(`Downloaded ${out.fileName} (${(out.bytes.byteLength / 1024).toFixed(1)} KB): ${summary}`);
  };

  const unlock = async () => {
    if (!locked) return;
    setBusy(true);
    setImportIssues([]);
    const out = await decryptBundle(locked.bytes, unlockPassword);
    setUnlockPassword("");
    setBusy(false);
    if (!out.ok) return setImportIssues(out.issues);
    const name = locked.fileName;
    setLocked(null);
    await readBundle(out.bytes, name);
  };

  const runExport = async () => {
    setExportIssues([]);
    setExportMessage(null);
    const project = recent.find((p) => p.id === projectId);
    if (!project) return;
    const draft = await loadDraft(projectId);
    if (!reportIfError(draft)) return;
    if (!draft.value) return setExportMessage("This project has no draft to export.");
    if (draft.value.document === null) return setExportIssues(draft.value.issues);
    const result = await exportProject(draft.value.document);
    if (!result.ok) return setExportIssues(result.issues);
    downloadText(`${project.name.replace(/[^\w.-]+/g, "_")}.schemweave.json`, result.text);
    setExportMessage("Package downloaded.");
  };

  const rows = (entityId: string) => (info?.data.records ?? []).filter((r) => r.entityId === entityId).map((r) => ({ id: r.id, fields: r.fields }));

  const readBundle = async (bytes: Uint8Array, fileName: string) => {
    setImportProgress("Checking the bundle…");
    const result = await importBundle(bytes);
    if (!result.ok) {
      setImportProgress(null);
      return setImportIssues(result.issues);
    }
    const parsed: ParsedSource[] = [];
    if (result.sources.length > 0) setImportProgress(`Checking the bundle: reading its ${result.sources.length} original document${result.sources.length === 1 ? "" : "s"} again to confirm their hashes…`);
    for (const s of result.sources) {
      const out = await importInWorker(s.fileName, s.bytes, {});
      const rev = result.document.documentRevisions.find((r) => r.id === s.revisionId);
      if (!out.ok || out.document.contentHash !== rev?.contentHash) {
        setImportProgress(null);
        return setImportIssues([{ code: "BUNDLE_PART_MISMATCH", severity: "error", path: s.fileName, message: `the original document ${s.fileName} could not be read again, so the bundle is not imported` }]);
      }
      parsed.push({ revisionId: s.revisionId, document: out.document });
    }
    setImportProgress(null);
    setPending({ fileName, result, parsed });
  };

  const runImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setImportIssues([]);
    setImportMessage(null);
    setPending(null);
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    setLocked(null);
    if (isEncryptedBundle(bytes)) {
      if (!envelopeInfo(bytes)) return setImportIssues([{ code: "BUNDLE_MALFORMED", severity: "error", path: file.name, message: "the file looks like a protected bundle, but its header cannot be read" }]);
      return setLocked({ fileName: file.name, bytes });
    }
    if (bytes.byteLength >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) return readBundle(bytes, file.name);
    const result = await importPackage(bytes);
    if (!result.ok) return setImportIssues(result.issues);
    const gate = gateDocument(result.document);
    if (!gate.ok) return setImportIssues(gate.issues);
    const created = await createFromImport(result.document);
    if (!created.ok) {
      if (created.issues) setImportIssues(created.issues);
      else if (created.error) reportIfError({ ok: false, error: created.error });
      return;
    }
    selectProject(created.project.id);
    reload();
    setImportMessage(`Imported as project ${created.project.name}`);
  };

  const confirmImport = async () => {
    if (!pending) return;
    setBusy(true);
    const out = await importBundleAsProject(pending.result, pending.parsed);
    setBusy(false);
    if (!out.ok) {
      if (out.error) reportStorageError(out.error);
      return setImportIssues(out.issues);
    }
    setPending(null);
    selectProject(out.project.id);
    reload();
    setImportMessage(`Imported as project ${out.project.name}: ${out.records} record${out.records === 1 ? "" : "s"} and ${out.sources} original document${out.sources === 1 ? "" : "s"} restored.`);
  };

  if (!loaded.loaded && projectId) return <LoadingState />;
  const manifest = pending?.result.manifest;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 lg:col-span-2" role="group" aria-labelledby="export-heading">
          <h2 id="export-heading" className="text-lg font-semibold tracking-tight">Export</h2>
          {recent.length === 0 ? (
            <p className="text-sm text-muted">There is no project to export. <Link href="/projects/new" className="text-primary underline">Create one first.</Link></p>
          ) : (
            <>
              <Field label="Project">
                <Select value={projectId} onChange={(e) => { setChosenId(e.target.value); setEntityIds([]); setSource("draft"); setShowReport(false); }} data-testid="project-select">
                  {recent.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>

              <section aria-labelledby="bundle-heading" className="space-y-3 rounded-lg border border-border p-4" data-testid="bundle-export">
                <h3 id="bundle-heading" className="text-base font-semibold">Portable application bundle</h3>
                <p className="text-sm text-muted">One ZIP file with the whole configuration: the WeaveSpec, entities, relationships, rules, forms, workflows, dashboards, theme, simulation scenarios and where everything came from. A bundle is data, not a program: opening it never runs anything.</p>
                <Field label="Configuration to export">
                  <Select value={source} onChange={(e) => setSource(e.target.value)} data-testid="bundle-source">
                    <option value="draft">The draft</option>
                    {(info?.versions ?? []).map((v) => <option key={v.row.id} value={v.row.id}>Published version {v.row.versionNumber}{v.active ? " (active)" : ""}</option>)}
                  </Select>
                </Field>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Left out unless you choose it</legend>
                  <p className="text-xs text-muted">Records and original documents can hold personal or business data. They are not exported by default.</p>
                  {(doc?.entities ?? []).map((e) => (
                    <label key={e.id} className="flex min-h-9 items-center gap-2 text-sm">
                      <input type="checkbox" checked={entityIds.includes(e.id)} onChange={(ev) => { const on = ev.target.checked; setEntityIds((cur) => (on ? [...cur, e.id] : cur.filter((x) => x !== e.id))); }} data-testid={`bundle-entity-${e.name}`} />
                      Include the {counts.get(e.id) ?? 0} record{(counts.get(e.id) ?? 0) === 1 ? "" : "s"} of <UntrustedText value={e.name} />
                    </label>
                  ))}
                  <label className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" checked={withSources} onChange={(e) => setWithSources(e.target.checked)} data-testid="bundle-sources" />
                    Include the original documents
                  </label>
                </fieldset>
                {sensitive ? (
                  <label className="flex items-start gap-2 rounded-md border border-border bg-surface-2 p-3 text-sm">
                    <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="bundle-confirm-sensitive" />
                    <span>I confirm that the selected records and documents may hold sensitive data and that I may share the file. Without this, nothing is exported.</span>
                  </label>
                ) : null}
                <fieldset className="space-y-2 rounded-md border border-border p-3" data-testid="bundle-protect">
                  <legend className="px-1 text-sm font-medium">Password protection (optional)</legend>
                  <label className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" checked={protect} onChange={(e) => { setProtect(e.target.checked); setPassword(""); setPasswordAgain(""); }} data-testid="bundle-protect-toggle" />
                    Encrypt the bundle with a password
                  </label>
                  {protect ? (
                    <>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Field label="Password (at least 12 characters)">
                          <Input type="password" autoComplete="new-password" value={password} maxLength={1024} onChange={(e) => setPassword(e.target.value)} data-testid="bundle-password" />
                        </Field>
                        <Field label="Repeat the password">
                          <Input type="password" autoComplete="new-password" value={passwordAgain} maxLength={1024} onChange={(e) => setPasswordAgain(e.target.value)} data-testid="bundle-password-again" />
                        </Field>
                      </div>
                      <ul className="text-xs text-muted" data-testid="bundle-password-advice" aria-live="polite">
                        {passwordCheck.advice.map((a) => <li key={a}>{a}</li>)}
                        {password.length > 0 && passwordCheck.ok ? <li>Accepted. A passphrase of four or more unrelated words is hard to guess and easy to remember.</li> : null}
                      </ul>
                      <p className="rounded-md bg-surface-2 p-2 text-xs" role="note" data-testid="bundle-password-warning">
                        The whole bundle is encrypted with AES-256-GCM, using a key derived from your password with PBKDF2-SHA-256 (600,000 rounds). SCHEMWEAVE does not keep the password. <strong>If you lose it, the bundle cannot be opened by anyone, including SCHEMWEAVE.</strong>
                      </p>
                    </>
                  ) : null}
                </fieldset>
                <Button onClick={() => void runBundle()} disabled={busy || !doc || (sensitive && !confirm) || (protect && !passwordCheck.ok)} data-testid="export-bundle">
                  <FileDown className="h-4 w-4" aria-hidden="true" /> Export the bundle
                </Button>
                {bundleMessage ? <p role="status" className="text-sm" data-testid="bundle-message">{bundleMessage}</p> : null}
                <p className="text-xs text-muted">Limits: a bundle is at most 50 MB; an archive may expand to at most 200 MB, and no entry may expand more than 100 times. Hosted sharing does not exist: the bundle moves data only when you move the file.</p>
              </section>

              <section aria-labelledby="other-heading" className="space-y-3 rounded-lg border border-border p-4">
                <h3 id="other-heading" className="text-base font-semibold">Other exports</h3>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" onClick={runExport} data-testid="export-project">Export current project</Button>
                  <span className="text-xs text-muted">The earlier single JSON package: configuration only, with a SHA-256 hash.</span>
                </div>
                {doc && doc.entities.length > 0 ? (
                  <div className="flex flex-wrap items-end gap-3">
                    <Field label="Records of" className="min-w-48">
                      <Select value={csvTarget?.id ?? ""} onChange={(e) => setCsvEntity(e.target.value)} data-testid="records-entity">
                        {doc.entities.map((e) => <option key={e.id} value={e.id}>{e.name} ({counts.get(e.id) ?? 0})</option>)}
                      </Select>
                    </Field>
                    <Button variant="secondary" disabled={!csvTarget} onClick={() => csvTarget && downloadText(`${slug(csvTarget.name)}.csv`, recordsToCsv(csvTarget, rows(csvTarget.id)), "text/csv")} data-testid="export-csv">Download CSV</Button>
                    <Button variant="secondary" disabled={!csvTarget} onClick={() => csvTarget && downloadText(`${slug(csvTarget.name)}.records.json`, recordsToJson(csvTarget, rows(csvTarget.id)))} data-testid="export-records-json">Download JSON</Button>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" disabled={!doc} onClick={() => setShowReport((v) => !v)} aria-expanded={showReport} data-testid="show-report">{showReport ? "Hide the report" : "Show the printable report"}</Button>
                  {report ? <Button onClick={() => window.print()} data-testid="print-report"><Printer className="h-4 w-4" aria-hidden="true" /> Print or save as PDF</Button> : null}
                  <span className="text-xs text-muted">Your browser&apos;s print dialog can save the report as a PDF. SCHEMWEAVE does not create PDF files itself.</span>
                </div>
              </section>
              {exportMessage ? <p role="status">{exportMessage}</p> : null}
              {exportIssues.length > 0 ? <IssueList issues={exportIssues} /> : null}
            </>
          )}
        </Card>

        <Card className="space-y-4 lg:col-span-2" role="group" aria-labelledby="import-heading">
          <h2 id="import-heading" className="text-lg font-semibold tracking-tight">Import</h2>
          <Field label="Bundle (.zip or protected .swenc) or package (.json), up to 50 MB" hint="A bundle or a package is checked first: size, limits, hashes, versions and the full model. A valid one becomes a new project; existing projects are not touched.">
            <input type="file" accept="application/json,application/zip,application/octet-stream,.json,.zip,.swenc" onChange={(e) => void runImport(e)} data-testid="import-file" className="block w-full max-w-full text-sm" />
          </Field>
          {locked ? (
            <form className="space-y-2 rounded-lg border border-border-strong bg-surface-2 p-4" data-testid="bundle-unlock" onSubmit={(e) => { e.preventDefault(); void unlock(); }}>
              <p className="text-sm"><UntrustedText value={locked.fileName} /> is protected with a password. Nothing in it can be read until it is opened, and it is checked like any bundle afterwards.</p>
              <Field label="Password">
                <Input type="password" autoComplete="current-password" value={unlockPassword} maxLength={1024} onChange={(e) => setUnlockPassword(e.target.value)} data-testid="bundle-unlock-password" />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" disabled={busy || unlockPassword.length === 0} data-testid="bundle-unlock-submit">{busy ? "Opening…" : "Open the bundle"}</Button>
                <Button type="button" variant="secondary" onClick={() => { setLocked(null); setUnlockPassword(""); }}>Cancel</Button>
              </div>
            </form>
          ) : null}
          {pending && manifest ? (
            <div className="space-y-3 rounded-lg border border-border-strong bg-surface-2 p-4" data-testid="bundle-preview">
              <h3 className="flex items-center gap-2 text-base font-semibold"><FileUp className="h-4 w-4" aria-hidden="true" /><UntrustedText value={manifest.projectName} /></h3>
              <p className="text-sm">Bundle version {manifest.bundleVersion}, WeaveSpec {manifest.specVersion}, created {manifest.createdAt.slice(0, 16).replace("T", " ")} UTC. All {manifest.contents.length} files match their hashes.</p>
              <ul className="grid gap-1 text-sm sm:grid-cols-2" aria-label="Contents">
                {Object.entries(manifest.counts).map(([k, v]) => <li key={k}>{v} {k}</li>)}
              </ul>
              <p className="text-sm" data-testid="bundle-includes">
                Records: {pending.result.records.length > 0 ? <strong>{pending.result.records.length}</strong> : "none"}. Original documents: {pending.result.sources.length > 0 ? <strong>{pending.result.sources.length}</strong> : "none"}.
              </p>
              {pending.result.warnings.map((w) => <p key={w} className="text-sm text-muted" role="note"><Badge tone="warning">note</Badge> {w}</p>)}
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void confirmImport()} disabled={busy} data-testid="confirm-bundle-import">Import as a new project</Button>
                <Button variant="secondary" onClick={() => setPending(null)} disabled={busy}>Cancel</Button>
              </div>
            </div>
          ) : null}
          {importProgress ? <p role="status" aria-live="polite" className="text-sm text-muted" data-testid="import-progress">{importProgress}</p> : null}
          {importMessage ? <p role="status" data-testid="import-success" className="text-success"><UntrustedText value={importMessage} /></p> : null}
          {importIssues.length > 0 ? <IssueList issues={importIssues} /> : null}
        </Card>
      </div>
      {report ? <ReportView report={report} /> : null}
    </div>
  );
}
