"use client";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Database, Plus, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Tabs, panelId, useTabGroup } from "@/components/ui/tabs";
import { allFindings } from "@/core/guard/findings";
import { acceptEntityProposal, acceptRelationshipProposal, entityIdFor, relationshipIdFor } from "@/core/schema/accept";
import { addEntity, addField, addRelationship, mergeEntities, removeEntity, removeField, removeRelationship, renameEntity, setCardinality, splitEntity, type Cardinality, type EditIssue, type EditResult } from "@/core/schema/edit";
import { inferSchema, type EntityProposal, type FieldProposal, type RelationshipProposal } from "@/core/schema/infer";
import { acceptFormProposal, proposeForms, type FormProposal } from "@/core/schema/links";
import type { Field, WeaveSpecDocument } from "@/core/weavespec/schema";
import { validate } from "@/core/weavespec/validate";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { loadLayout, saveLayout, type Layout } from "@/storage/repositories/modeling";
import { FieldInspector } from "./FieldInspector";
import { UniqueCombinations } from "./UniqueCombinations";
import { FindingList, ValidationList } from "./IssueList";
import { SchemaDiagram } from "./SchemaDiagram";
import { describeFailure, useModeling, type Modeling } from "./useModeling";

const TYPES: Field["fieldType"][] = ["string", "integer", "decimal", "currency", "boolean", "date", "datetime", "enum"];
const CARDINALITIES: Cardinality[] = ["one-to-many", "one-to-one", "many-to-many"];

type Outcome = Awaited<ReturnType<Modeling["apply"]>>;
const toEditIssues = (out: Exclude<Outcome, { ok: true }>): EditIssue[] => (out.reason === "REFUSED" ? out.issues.map((i) => ({ code: i.code, message: i.message })) : [{ code: out.reason, message: describeFailure(out) }]);

/** Runs a pure edit through the one validated, transactional path. Returns the reasons when it was refused. */
async function run(m: Modeling, change: (doc: WeaveSpecDocument) => EditResult, done: string): Promise<EditIssue[] | null> {
  const out = await m.apply((doc) => {
    const r = change(doc);
    return r.ok ? { ok: true, doc: r.doc } : { ok: false, issues: r.issues };
  }, { done });
  return out.ok ? null : toEditIssues(out);
}

// ---------- proposals ----------

function FieldRow({ f, state, onChange }: { f: FieldProposal; state: { type: Field["fieldType"]; excluded: boolean; key: boolean }; onChange: (patch: Partial<{ type: Field["fieldType"]; excluded: boolean; key: boolean }>) => void }) {
  return (
    <tr>
      <td className="px-2 py-1.5">
        <input type="checkbox" aria-label={`Include field ${f.name}`} checked={!state.excluded} onChange={(e) => onChange({ excluded: !e.target.checked })} />
      </td>
      <td className="px-2 py-1.5 font-mono text-xs">
        <UntrustedText value={f.name} />
      </td>
      <td className="px-2 py-1.5">
        <Select aria-label={`Type of ${f.name}`} value={state.type} onChange={(e) => onChange({ type: e.target.value as Field["fieldType"] })} className="min-h-9 py-1 text-xs">
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
      </td>
      <td className="px-2 py-1.5">
        <input type="checkbox" aria-label={`Use ${f.name} as primary key`} checked={state.key} onChange={(e) => onChange({ key: e.target.checked })} />
      </td>
      <td className="px-2 py-1.5 text-xs text-muted">
        {f.required ? "required" : "optional"}
        {f.unique ? ", unique" : ""}
        {f.format ? `, ${f.format}` : ""}
      </td>
      <td className="max-w-[16rem] px-2 py-1.5 text-xs text-muted">
        <UntrustedText value={f.evidence[0] ?? ""} />
      </td>
    </tr>
  );
}

function EntityProposalCard({ p, m, onReject }: { p: EntityProposal; m: Modeling; onReject: () => void }) {
  const [name, setName] = useState(p.name);
  const [fieldState, setFieldState] = useState<Record<string, { type: Field["fieldType"]; excluded: boolean; key: boolean }>>(() => Object.fromEntries(p.fields.map((f) => [f.key, { type: f.fieldType, excluded: false, key: f.key === p.primaryKeyFieldKey }])));
  const [errors, setErrors] = useState<EditIssue[]>([]);
  const keys = p.fields.filter((f) => fieldState[f.key]?.key && !fieldState[f.key]?.excluded).map((f) => f.key);

  const accept = async () => {
    const issues = await run(m, (doc) => {
      const r = acceptEntityProposal(doc, p, {
        name,
        excludedFieldKeys: p.fields.filter((f) => fieldState[f.key]?.excluded).map((f) => f.key),
        primaryKeyFieldKeys: keys,
        typeOverrides: Object.fromEntries(p.fields.filter((f) => fieldState[f.key]?.type !== f.fieldType).map((f) => [f.key, fieldState[f.key]?.type as Field["fieldType"]])),
      });
      return r.ok ? { ok: true, doc: r.doc, notes: [] } : { ok: false, issues: r.issues };
    }, `Accepted ${name}.`);
    setErrors(issues ?? []);
  };

  return (
    <li className="space-y-3 rounded-lg border border-border bg-surface p-4" data-testid="entity-proposal">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="warning">candidate</Badge>
        <Badge>{p.origin === "data" ? "data table" : "table in a document"}</Badge>
        <span className="text-sm text-muted">
          <UntrustedText value={p.fileName} />, {p.rowCount} rows
        </span>
        <code className="ml-auto font-mono text-xs text-muted">
          <UntrustedText value={p.sourceLocation} />
        </code>
      </div>
      <FormField label="Entity name">
        <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-testid="proposal-name" />
      </FormField>
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <caption className="sr-only">Proposed fields of {p.name}</caption>
          <thead>
            <tr className="border-b border-border text-xs uppercase text-muted">
              <th scope="col" className="px-2 py-1.5">Keep</th>
              <th scope="col" className="px-2 py-1.5">Field</th>
              <th scope="col" className="px-2 py-1.5">Type</th>
              <th scope="col" className="px-2 py-1.5">Key</th>
              <th scope="col" className="px-2 py-1.5">Constraints</th>
              <th scope="col" className="px-2 py-1.5">Why</th>
            </tr>
          </thead>
          <tbody>
            {p.fields.map((f) => (
              <FieldRow key={f.key} f={f} state={fieldState[f.key] as { type: Field["fieldType"]; excluded: boolean; key: boolean }} onChange={(patch) => setFieldState((s) => ({ ...s, [f.key]: { ...(s[f.key] as { type: Field["fieldType"]; excluded: boolean; key: boolean }), ...patch } }))} />
            ))}
          </tbody>
        </table>
      </div>
      {p.issues.map((i, k) => (
        <p key={k} role={i.severity === "error" ? "alert" : undefined} className={`text-sm ${i.severity === "error" ? "text-danger" : "text-muted"}`}>
          <code className="mr-2 font-mono text-xs">{i.code}</code>
          {i.message}
        </p>
      ))}
      {errors.length > 0 ? (
        <ul role="alert" className="space-y-1 text-sm text-danger">
          {errors.map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={accept} disabled={keys.length === 0} data-testid="accept-entity">
          Accept entity
        </Button>
        <Button variant="secondary" onClick={onReject}>
          Reject
        </Button>
        {keys.length === 0 ? <span className="self-center text-xs text-muted">Choose a primary key to accept this entity.</span> : null}
      </div>
    </li>
  );
}

function RelationshipProposalCard({ r, entities, doc, m, onReject }: { r: RelationshipProposal; entities: EntityProposal[]; doc: WeaveSpecDocument; m: Modeling; onReject: () => void }) {
  const from = entities.find((e) => e.key === r.fromEntityKey) as EntityProposal;
  const to = entities.find((e) => e.key === r.toEntityKey) as EntityProposal;
  const ready = doc.entities.some((e) => e.id === entityIdFor(from.key)) && doc.entities.some((e) => e.id === entityIdFor(to.key));
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<EditIssue[]>([]);
  const ev = r.evidence;
  const accept = async () => {
    const issues = await run(m, (d) => {
      const out = acceptRelationshipProposal(d, r, { from, to }, { confirmAmbiguous: confirmed });
      return out.ok ? { ok: true, doc: out.doc, notes: [] } : { ok: false, issues: out.issues };
    }, `Accepted ${ev.keyEntity} to ${ev.referencingEntity}.`);
    setErrors(issues ?? []);
  };
  return (
    <li className="space-y-2 rounded-lg border border-border bg-surface p-4" data-testid="relationship-proposal" data-ambiguous={r.ambiguous}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="warning">candidate</Badge>
        {r.ambiguous ? <Badge tone="danger">ambiguous: needs your decision</Badge> : <Badge tone="success">clear</Badge>}
        <strong className="text-sm">
          <UntrustedText value={`${ev.keyEntity} one-to-many ${ev.referencingEntity}`} />
        </strong>
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="inline text-muted">Referencing field: </dt>
          <dd className="inline font-mono text-xs">
            <UntrustedText value={`${ev.referencingEntity}.${ev.referencingField}`} />
          </dd>
        </div>
        <div>
          <dt className="inline text-muted">Key field: </dt>
          <dd className="inline font-mono text-xs">
            <UntrustedText value={`${ev.keyEntity}.${ev.keyField}`} />
          </dd>
        </div>
        <div>
          <dt className="inline text-muted">Overlap: </dt>
          <dd className="inline">{ev.overlapPercent}%</dd>
        </div>
        <div>
          <dt className="inline text-muted">Matching distinct values: </dt>
          <dd className="inline">
            {ev.matchingDistinct} of {ev.distinctReferencing}
            {ev.orphanCount > 0 ? ` (${ev.orphanCount} have no match)` : ""}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="inline text-muted">Sample matching values: </dt>
          <dd className="inline font-mono text-xs">
            <UntrustedText value={ev.samples.join(", ")} />
          </dd>
        </div>
      </dl>
      {r.ambiguityReasons.map((reason, i) => (
        <p key={i} className="text-sm text-danger">
          <code className="mr-2 font-mono text-xs">AMBIGUOUS_RELATIONSHIP</code>
          <UntrustedText value={reason} />
        </p>
      ))}
      {r.ambiguous ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="confirm-ambiguous" />I have checked the evidence and want this relationship.
        </label>
      ) : null}
      {errors.length > 0 ? (
        <ul role="alert" className="text-sm text-danger">
          {errors.map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={accept} disabled={!ready || (r.ambiguous && !confirmed)} data-testid="accept-relationship">
          Accept relationship
        </Button>
        <Button variant="secondary" onClick={onReject}>
          Reject
        </Button>
        {!ready ? <span className="text-xs text-muted">Accept both entities first.</span> : null}
      </div>
    </li>
  );
}

function FormProposalCard({ p, m, onReject }: { p: FormProposal; m: Modeling; onReject: () => void }) {
  return (
    <li className="space-y-2 rounded-lg border border-border bg-surface p-4" data-testid="form-proposal">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="warning">candidate</Badge>
        <strong className="text-sm">
          Form in <UntrustedText value={p.fileName} /> for {p.entityName}
        </strong>
      </div>
      <ul className="text-sm">
        {p.matches.map((x, i) => (
          <li key={i}>
            <UntrustedText value={x.label} /> to <span className="font-mono text-xs">{x.fieldName}</span> {x.exact ? "" : "(partial name match)"}
          </li>
        ))}
      </ul>
      {p.unmatchedLabels.length > 0 ? (
        <p className="text-xs text-muted">
          Labels with no field: <UntrustedText value={p.unmatchedLabels.join(", ")} />
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          onClick={() =>
            void run(m, (d) => {
              const r = acceptFormProposal(d, p);
              return r.ok ? { ok: true, doc: r.doc, notes: [] } : { ok: false, issues: [{ code: "DUPLICATE_ID", message: r.message }] };
            }, `Accepted the form for ${p.entityName}.`)
          }
        >
          Accept form
        </Button>
        <Button variant="secondary" onClick={onReject}>
          Reject
        </Button>
      </div>
    </li>
  );
}

function Suggestions({ m, doc }: { m: Modeling; doc: WeaveSpecDocument }) {
  const proposals = useMemo(() => inferSchema(m.latest, doc), [m.latest, doc]);
  const forms = useMemo(() => proposeForms(m.latest, doc), [m.latest, doc]);
  const pendingEntities = proposals.entities.filter((e) => !doc.entities.some((x) => x.id === entityIdFor(e.key)) && !m.rejected.has(e.key));
  const pendingRels = proposals.relationships.filter((r) => !doc.relationships.some((x) => x.id === relationshipIdFor(r.fromEntityKey, r.toEntityKey, r.referencingFieldKey)) && !m.rejected.has(r.key));
  const pendingForms = forms.filter((f) => !m.rejected.has(f.key));
  const rejected = [...proposals.entities.map((e) => ({ key: e.key, label: `Entity ${e.name}` })), ...proposals.relationships.map((r) => ({ key: r.key, label: `Relationship ${r.evidence.keyEntity} to ${r.evidence.referencingEntity}` })), ...forms.map((f) => ({ key: f.key, label: `Form for ${f.entityName}` }))].filter((x) => m.rejected.has(x.key));
  const data = pendingEntities.filter((e) => e.origin === "data");
  const inDocs = pendingEntities.filter((e) => e.origin === "document");

  const acceptClear = async () => {
    let entities = 0;
    let relationships = 0;
    const out = await m.apply(
      (d) => {
        let next = d;
        for (const e of data.filter((x) => x.primaryKeyFieldKey)) {
          const r = acceptEntityProposal(next, e);
          if (r.ok) {
            next = r.doc;
            entities++;
          }
        }
        for (const rel of pendingRels.filter((x) => !x.ambiguous)) {
          const from = proposals.entities.find((e) => e.key === rel.fromEntityKey) as EntityProposal;
          const to = proposals.entities.find((e) => e.key === rel.toEntityKey) as EntityProposal;
          const r = acceptRelationshipProposal(next, rel, { from, to });
          if (r.ok) {
            next = r.doc;
            relationships++;
          }
        }
        return { ok: true, doc: next };
      },
      { done: "Accepted the clear proposals." },
    );
    if (out.ok) m.setMessage(`Accepted ${entities} entities and ${relationships} relationships. Ambiguous proposals and entities without a key were left for you.`);
  };

  if (m.latest.length === 0) {
    return (
      <EmptyState title="No documents to infer from" icon={<Database className="h-8 w-8 text-muted" aria-hidden="true" />}>
        <p>Import a spreadsheet, CSV or JSON file on the Document library page. Tables found in it are proposed here as entities.</p>
        <Link href="/import" className="text-primary underline underline-offset-2">
          Go to the document library
        </Link>
      </EmptyState>
    );
  }
  return (
    <div className="space-y-6" data-testid="suggestions">
      <p className="text-sm text-muted">
        Everything here is a candidate. Nothing changes your draft until you press Accept. The type, key and relationship rules are recommendations: you can change any of them, and you can define a relationship by hand that these checks would not propose.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={acceptClear} disabled={data.filter((e) => e.primaryKeyFieldKey).length + pendingRels.filter((r) => !r.ambiguous).length === 0} data-testid="accept-clear">
          Accept all clear proposals
        </Button>
        <span className="text-xs text-muted">Skips ambiguous relationships and entities without a key.</span>
      </div>

      <section aria-labelledby="sg-entities" className="space-y-3">
        <h3 id="sg-entities" className="text-base font-semibold">Entities ({data.length})</h3>
        {data.length === 0 ? <p className="text-sm text-muted">No data tables are waiting for a decision.</p> : <ul className="space-y-4">{data.map((p) => <EntityProposalCard key={p.key} p={p} m={m} onReject={() => void m.decide("rejectedProposals", p.key, true)} />)}</ul>}
      </section>

      <section aria-labelledby="sg-rels" className="space-y-3">
        <h3 id="sg-rels" className="text-base font-semibold">Relationships ({pendingRels.length})</h3>
        {pendingRels.length === 0 ? <p className="text-sm text-muted">No relationship was found by comparing the values of the columns, or all have been decided.</p> : <ul className="space-y-3">{pendingRels.map((r) => <RelationshipProposalCard key={r.key} r={r} entities={proposals.entities} doc={doc} m={m} onReject={() => void m.decide("rejectedProposals", r.key, true)} />)}</ul>}
      </section>

      <section aria-labelledby="sg-forms" className="space-y-3">
        <h3 id="sg-forms" className="text-base font-semibold">Forms found in documents ({pendingForms.length})</h3>
        {pendingForms.length === 0 ? <p className="text-sm text-muted">No form lines in the documents match the fields of an entity (two matching labels are needed).</p> : <ul className="space-y-3">{pendingForms.map((f) => <FormProposalCard key={f.key} p={f} m={m} onReject={() => void m.decide("rejectedProposals", f.key, true)} />)}</ul>}
      </section>

      {inDocs.length > 0 ? (
        <details className="rounded-lg border border-border bg-surface p-4">
          <summary className="cursor-pointer text-sm font-semibold">Tables inside prose documents ({inDocs.length})</summary>
          <p className="mt-2 text-sm text-muted">These are policy tables such as approval limits. They usually become rules, not entities, so they are listed apart.</p>
          <ul className="mt-3 space-y-4">{inDocs.map((p) => <EntityProposalCard key={p.key} p={p} m={m} onReject={() => void m.decide("rejectedProposals", p.key, true)} />)}</ul>
        </details>
      ) : null}

      {rejected.length > 0 ? (
        <details className="rounded-lg border border-border bg-surface p-4">
          <summary className="cursor-pointer text-sm font-semibold">Rejected proposals ({rejected.length})</summary>
          <ul className="mt-3 space-y-2">
            {rejected.map((x) => (
              <li key={x.key} className="flex flex-wrap items-center gap-2 text-sm">
                <UntrustedText value={x.label} />
                <Button size="sm" variant="ghost" onClick={() => void m.decide("rejectedProposals", x.key, false)}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

// ---------- editing ----------

function SplitDialog({ doc, entityId, m, onClose }: { doc: WeaveSpecDocument; entityId: string; m: Modeling; onClose: () => void }) {
  const entity = doc.entities.find((e) => e.id === entityId);
  const [side, setSide] = useState<Record<string, "a" | "b">>(() => Object.fromEntries((entity?.fields ?? []).map((f, i) => [f.id, f.isPrimaryKey || i % 2 === 0 ? "a" : "b"])));
  const [nameA, setNameA] = useState(entity?.name ?? "");
  const [nameB, setNameB] = useState(`${entity?.name ?? "Entity"} details`);
  const [errors, setErrors] = useState<EditIssue[]>([]);
  if (!entity) return null;
  const go = async () => {
    const issues = await run(m, (d) => splitEntity(d, entityId, side, nameA, nameB), `Split ${entity.name} into ${nameA.trim()} and ${nameB.trim()}.`);
    if (issues) setErrors(issues);
    else onClose();
  };
  return (
    <Modal open onClose={onClose} label={`Split ${entity.name}`} className="sm:max-w-xl">
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Split {entity.name}</h2>
        <p className="text-sm text-muted">Put each field on exactly one side. The first entity keeps the original identity and must keep a primary key.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="First entity">
            <Input value={nameA} onChange={(e) => setNameA(e.target.value)} />
          </FormField>
          <FormField label="Second entity">
            <Input value={nameB} onChange={(e) => setNameB(e.target.value)} />
          </FormField>
        </div>
        <ul className="space-y-1">
          {entity.fields.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="font-mono text-xs">
                <UntrustedText value={f.name} />
              </span>
              <Select aria-label={`Side for ${f.name}`} value={side[f.id]} onChange={(e) => setSide((s) => ({ ...s, [f.id]: e.target.value as "a" | "b" }))} className="max-w-40">
                <option value="a">First entity</option>
                <option value="b">Second entity</option>
              </Select>
            </li>
          ))}
        </ul>
        {errors.length > 0 ? (
          <ul role="alert" className="text-sm text-danger">
            {errors.map((e, i) => (
              <li key={i}>{e.message}</li>
            ))}
          </ul>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={go}>Split</Button>
        </div>
      </div>
    </Modal>
  );
}

function EntityCard({ doc, m, entityId, selected, onSelectField, picked, onPick, onSplit }: { doc: WeaveSpecDocument; m: Modeling; entityId: string; selected: string | null; onSelectField: (entityId: string, fieldId: string) => void; picked: boolean; onPick: (on: boolean) => void; onSplit: () => void }) {
  const entity = doc.entities.find((e) => e.id === entityId);
  const [name, setName] = useState(entity?.name ?? "");
  const [newField, setNewField] = useState("");
  const [errors, setErrors] = useState<EditIssue[]>([]);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  if (!entity) return null;
  const preview = () => {
    const r = removeEntity(doc, entity.id);
    setConfirm(r.ok ? r.notes : []);
  };
  return (
    <li className="space-y-3 rounded-lg border border-border bg-surface p-4" data-testid="entity-card" data-entity={entity.name}>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <input type="checkbox" checked={picked} onChange={(e) => onPick(e.target.checked)} aria-label={`Select ${entity.name} for merging`} />
          <span className="sr-only">Entity name</span>
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label={`Name of entity ${entity.name}`} data-testid="entity-name" />
        </label>
        <Button size="sm" variant="secondary" disabled={name.trim() === entity.name} onClick={async () => setErrors((await run(m, (d) => renameEntity(d, entity.id, name), `Renamed to ${name.trim()}.`)) ?? [])}>
          Rename
        </Button>
        <Button size="sm" variant="ghost" onClick={onSplit}>
          Split
        </Button>
        <Button size="sm" variant="ghost" onClick={preview} aria-label={`Remove entity ${entity.name}`}>
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
        </Button>
      </div>
      {confirm ? (
        <div role="alertdialog" aria-label="Confirm removal" className="rounded-md border border-danger p-3 text-sm">
          <p>
            Remove <strong>{entity.name}</strong>
            {confirm.length > 0 ? `. This also removes or changes: ${confirm.join("; ")}.` : "."}
          </p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="danger" onClick={async () => { setErrors((await run(m, (d) => removeEntity(d, entity.id), `Removed ${entity.name}.`)) ?? []); setConfirm(null); }}>
              Confirm removal
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
          </div>
        </div>
      ) : null}
      <ul className="divide-y divide-border rounded-md border border-border" aria-label={`Fields of ${entity.name}`}>
        {entity.fields.map((f) => (
          <li key={f.id} className={f.id === selected ? "bg-primary-soft" : ""}>
            <button type="button" onClick={() => onSelectField(entity.id, f.id)} className="flex min-h-11 w-full flex-wrap items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-surface-2" aria-label={`Inspect field ${f.name} of ${entity.name}`}>
              <span className="font-mono text-xs font-medium">
                <UntrustedText value={f.name} />
              </span>
              <span className="text-xs text-muted">{f.fieldType}</span>
              {f.isPrimaryKey ? <Badge tone="info">primary</Badge> : null}
              {f.foreignKey ? <Badge tone="accent">foreign key</Badge> : null}
              {f.required ? <Badge>required</Badge> : null}
              {f.unique ? <Badge>unique</Badge> : null}
              {f.format ? <Badge>{f.format}</Badge> : null}
            </button>
          </li>
        ))}
      </ul>
      <UniqueCombinations m={m} entity={entity} run={run} />
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const issues = await run(m, (d) => addField(d, entity.id, newField), `Added ${newField.trim()}.`);
          setErrors(issues ?? []);
          if (!issues) setNewField("");
        }}
      >
        <FormField label="New field" className="min-w-0 flex-1">
          <Input value={newField} maxLength={80} onChange={(e) => setNewField(e.target.value)} data-testid="new-field-name" />
        </FormField>
        <Button type="submit" size="sm" variant="secondary" disabled={newField.trim() === ""}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Add field
        </Button>
      </form>
      {errors.length > 0 ? (
        <ul role="alert" className="text-sm text-danger">
          {errors.map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function RelationshipEditor({ doc, m, selectedId, onSelect }: { doc: WeaveSpecDocument; m: Modeling; selectedId: string | null; onSelect: (id: string | null) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [card, setCard] = useState<Cardinality>("one-to-many");
  const [errors, setErrors] = useState<EditIssue[]>([]);
  const nameOf = (id: string) => doc.entities.find((e) => e.id === id)?.name ?? id;
  return (
    <section aria-labelledby="rel-editor" className="space-y-3">
      <h3 id="rel-editor" className="text-base font-semibold">Relationships ({doc.relationships.length})</h3>
      {doc.relationships.length === 0 ? <p className="text-sm text-muted">No relationships yet.</p> : null}
      <ul className="space-y-2" data-testid="relationships">
        {doc.relationships.map((r) => (
          <li key={r.id} className={`flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm ${selectedId === r.id ? "border-primary bg-primary-soft" : "border-border bg-surface"}`}>
            <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => onSelect(r.id)}>
              <UntrustedText value={`${nameOf(r.fromEntityId)} to ${nameOf(r.toEntityId)}`} />
            </button>
            <Select aria-label={`Cardinality of ${nameOf(r.fromEntityId)} to ${nameOf(r.toEntityId)}`} value={r.cardinality} onChange={(e) => void run(m, (d) => setCardinality(d, r.id, e.target.value as Cardinality), "Changed the cardinality.")} className="max-w-44">
              {CARDINALITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Link href={`/trace?id=${encodeURIComponent(r.id)}`} className="text-primary underline underline-offset-2">
              Sources ({r.sourceReferences.length})
            </Link>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void run(m, (d) => removeRelationship(d, r.id), "Removed the relationship.")} aria-label={`Remove relationship ${nameOf(r.fromEntityId)} to ${nameOf(r.toEntityId)}`}>
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setErrors((await run(m, (d) => addRelationship(d, from, to, card), "Added the relationship.")) ?? []);
        }}
      >
        <FormField label="From (owns the key)">
          <Select value={from} onChange={(e) => setFrom(e.target.value)} data-testid="rel-from">
            <option value="">choose an entity</option>
            {doc.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="To (holds the reference)">
          <Select value={to} onChange={(e) => setTo(e.target.value)} data-testid="rel-to">
            <option value="">choose an entity</option>
            {doc.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Cardinality">
          <Select value={card} onChange={(e) => setCard(e.target.value as Cardinality)}>
            {CARDINALITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </FormField>
        <Button type="submit" variant="secondary" disabled={!from || !to || from === to} data-testid="add-relationship">
          Add relationship
        </Button>
      </form>
      <p className="text-xs text-muted">You can relate any two entities by hand. The overlap check only decides what is suggested.</p>
      {errors.length > 0 ? (
        <ul role="alert" className="text-sm text-danger">
          {errors.map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

// ---------- the designer ----------

export function SchemaDesigner() {
  const m = useModeling();
  const desktop = useMediaQuery("(min-width: 1024px)");
  const group = useTabGroup();
  const params = useSearchParams();
  const focus = params.get("focus");
  const [tab, setTab] = useState(() => (focus ? "entities" : "suggestions"));
  const [picked, setPicked] = useState<string[]>([]);
  const [selection, setSelection] = useState<{ entityId: string; fieldId: string } | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [selectedRel, setSelectedRel] = useState<string | null>(null);
  const [splitting, setSplitting] = useState<string | null>(null);
  const [connect, setConnect] = useState<{ from: string; to: string } | null>(null);
  const [connectCard, setConnectCard] = useState<Cardinality>("one-to-many");
  const [mergeName, setMergeName] = useState("");
  const [newEntity, setNewEntity] = useState("");
  const [entityErrors, setEntityErrors] = useState<EditIssue[]>([]);

  const layoutLoader = useCallback(async (): Promise<Layout> => {
    if (!m.projectId) return {};
    const r = await loadLayout(m.projectId);
    if (!r.ok) reportStorageError(r.error);
    return r.ok ? r.value : {};
  }, [m.projectId]);
  const storedLayout = useAsyncValue(layoutLoader, 0);
  const [layoutEdits, setLayoutEdits] = useState<Layout>({});
  const layout = useMemo(() => ({ ...(storedLayout.value ?? {}), ...layoutEdits }), [storedLayout.value, layoutEdits]);
  const moved = useCallback(
    (next: Layout) => {
      setLayoutEdits(next);
      if (m.projectId) void saveLayout(m.projectId, next);
    },
    [m.projectId],
  );

  const doc = m.doc;
  // A link from another page selects its target once, until the person selects something themselves.
  const focused = ((): { entityId: string; fieldId: string | null } | null => {
    if (!doc || !focus) return null;
    for (const e of doc.entities) {
      if (e.id === focus) return { entityId: e.id, fieldId: null };
      if (e.fields.some((f) => f.id === focus)) return { entityId: e.id, fieldId: focus };
    }
    return null;
  })();

  const activeField = selection ?? (focused?.fieldId ? { entityId: focused.entityId, fieldId: focused.fieldId } : null);

  const findings = useMemo(() => (doc ? allFindings(doc) : []), [doc]);
  const validation = useMemo(() => (doc ? validate(doc).issues : []), [doc]);
  const schemaFindings = findings.filter((f) => ["DUPLICATE_NAME", "BROKEN_RELATIONSHIP", "INCOMPATIBLE_FIELD_TYPE"].includes(f.issue.code));

  if (m.loading || !doc) return <LoadingState />;

  const inspectedEntity = activeField ? doc.entities.find((e) => e.id === activeField.entityId) : undefined;
  const inspectedField = inspectedEntity?.fields.find((f) => f.id === activeField?.fieldId);
  const pendingCount = inferSchema(m.latest, doc).entities.filter((e) => e.origin === "data" && !doc.entities.some((x) => x.id === entityIdFor(e.key)) && !m.rejected.has(e.key)).length;
  const selectField = (entityId: string, fieldId: string) => {
    setSelection({ entityId, fieldId });
    setSelectedEntity(entityId);
  };
  const rel = selectedRel ? doc.relationships.find((r) => r.id === selectedRel) : undefined;
  const nameOf = (id: string) => doc.entities.find((e) => e.id === id)?.name ?? id;

  return (
    <div className="space-y-5" data-testid="schema-designer">
      <div className="flex flex-wrap items-center gap-3" data-testid="schema-summary">
        <Badge tone="info">{doc.entities.length} entities</Badge>
        <Badge>{doc.entities.reduce((n, e) => n + e.fields.length, 0)} fields</Badge>
        <Badge>{doc.relationships.length} relationships</Badge>
        <Badge tone={schemaFindings.length === 0 ? "success" : "warning"}>{schemaFindings.length} schema warning{schemaFindings.length === 1 ? "" : "s"}</Badge>
        <Link href="/guard" className="text-sm text-primary underline underline-offset-2">
          Open the validation center
        </Link>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted" data-testid="schema-message">
        {m.message}
      </p>

      <Tabs
        group={group}
        label="Schema designer views"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "suggestions", label: "Suggestions", badge: pendingCount },
          { id: "diagram", label: "Diagram", badge: doc.entities.length },
          { id: "entities", label: "Entities and fields", badge: doc.entities.length },
        ]}
      />

      <div role="tabpanel" id={panelId(group, tab)} aria-labelledby={`${group}-tab-${tab}`} className="space-y-6">
        {tab === "suggestions" ? <Suggestions m={m} doc={doc} /> : null}

        {tab === "diagram" ? (
          doc.entities.length === 0 ? (
            <EmptyState title="No entities to draw" icon={<Database className="h-8 w-8 text-muted" aria-hidden="true" />}>
              <p>Accept entities from the Suggestions view, or add one by hand in Entities and fields.</p>
            </EmptyState>
          ) : (
            <div className="space-y-4">
              {!desktop ? <p className="rounded-md border border-border bg-surface-2 p-3 text-sm">On a narrow screen the diagram is for viewing. Use Entities and fields to add, change and connect entities.</p> : <p className="text-sm text-muted">Drag an entity to move it. Drag from the right handle of one entity to the left handle of another to create a relationship.</p>}
              <SchemaDiagram
                doc={doc}
                layout={layout}
                editable={desktop}
                selectedEntityId={selectedEntity}
                selectedFieldId={selection?.fieldId ?? null}
                selectedRelationshipId={selectedRel}
                onSelectEntity={(id) => {
                  setSelectedEntity(id);
                  setSelectedRel(null);
                }}
                onSelectField={selectField}
                onSelectRelationship={(id) => setSelectedRel(id)}
                onMoved={moved}
                onConnect={(a, b) => setConnect({ from: a, to: b })}
              />
              {connect ? (
                <div role="group" aria-label="Create relationship" className="flex flex-wrap items-end gap-3 rounded-lg border border-primary bg-surface p-3" data-testid="connect-bar">
                  <p className="text-sm">
                    Create a relationship from <strong>{nameOf(connect.from)}</strong> to <strong>{nameOf(connect.to)}</strong>?
                  </p>
                  <Select aria-label="Cardinality" value={connectCard} onChange={(e) => setConnectCard(e.target.value as Cardinality)} className="max-w-44">
                    {CARDINALITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                  <Button
                    onClick={async () => {
                      const issues = await run(m, (d) => addRelationship(d, connect.from, connect.to, connectCard), "Added the relationship.");
                      if (issues) m.setMessage(issues[0]?.message ?? "The relationship was not added.");
                      setConnect(null);
                    }}
                  >
                    Create
                  </Button>
                  <Button variant="secondary" onClick={() => setConnect(null)}>
                    Cancel
                  </Button>
                </div>
              ) : null}
              {rel ? (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm" data-testid="relationship-detail">
                  <strong>
                    {nameOf(rel.fromEntityId)} {rel.cardinality} {nameOf(rel.toEntityId)}
                  </strong>
                  <Link href={`/trace?id=${encodeURIComponent(rel.id)}`} className="text-primary underline underline-offset-2">
                    Sources ({rel.sourceReferences.length})
                  </Link>
                  <Button size="sm" variant="ghost" onClick={() => void run(m, (d) => removeRelationship(d, rel.id), "Removed the relationship.").then(() => setSelectedRel(null))}>
                    Remove relationship
                  </Button>
                </div>
              ) : null}
            </div>
          )
        ) : null}

        {tab === "entities" ? (
          <div className="space-y-6">
            <section aria-labelledby="add-entity-h" className="space-y-2">
              <h3 id="add-entity-h" className="text-base font-semibold">Add an entity</h3>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const issues = await run(m, (d) => addEntity(d, newEntity), `Added ${newEntity.trim()}.`);
                  setEntityErrors(issues ?? []);
                  if (!issues) setNewEntity("");
                }}
              >
                <FormField label="Name" className="min-w-0 flex-1">
                  <Input value={newEntity} maxLength={80} onChange={(e) => setNewEntity(e.target.value)} data-testid="add-entity-name" />
                </FormField>
                <Button type="submit" variant="secondary" disabled={newEntity.trim() === ""} data-testid="add-entity">
                  <Plus className="h-4 w-4" aria-hidden="true" /> Add entity
                </Button>
              </form>
              {entityErrors.length > 0 ? (
                <ul role="alert" className="text-sm text-danger" data-testid="entity-errors">
                  {entityErrors.map((e, i) => (
                    <li key={i}>{e.message}</li>
                  ))}
                </ul>
              ) : null}
            </section>

            {picked.length >= 2 ? (
              <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3" data-testid="merge-bar">
                <FormField label="Name of the merged entity" className="min-w-0 flex-1">
                  <Input value={mergeName} onChange={(e) => setMergeName(e.target.value)} placeholder={nameOf(picked[0] as string)} />
                </FormField>
                <Button
                  onClick={async () => {
                    const issues = await run(m, (d) => mergeEntities(d, picked, mergeName.trim() || undefined), `Merged ${picked.length} entities.`);
                    if (issues) m.setMessage(issues[0]?.message ?? "The merge was refused.");
                    else setPicked([]);
                  }}
                >
                  Merge {picked.length} selected
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted">Tick two or more entities to merge them into the first one ticked.</p>
            )}

            {doc.entities.length === 0 ? (
              <EmptyState title="No entities yet" icon={<Database className="h-8 w-8 text-muted" aria-hidden="true" />}>
                <p>Accept proposals from the Suggestions view, or add an entity above.</p>
              </EmptyState>
            ) : (
              <ul className="space-y-4">
                {doc.entities.map((e) => (
                  <EntityCard key={e.id} doc={doc} m={m} entityId={e.id} selected={activeField?.fieldId ?? null} onSelectField={selectField} picked={picked.includes(e.id)} onPick={(on) => setPicked((p) => (on ? [...p, e.id] : p.filter((x) => x !== e.id)))} onSplit={() => setSplitting(e.id)} />
                ))}
              </ul>
            )}
            <RelationshipEditor doc={doc} m={m} selectedId={selectedRel} onSelect={setSelectedRel} />
          </div>
        ) : null}
      </div>

      {inspectedEntity && inspectedField ? (
        <FieldInspector
          key={inspectedField.id}
          doc={doc}
          entity={inspectedEntity}
          field={inspectedField}
          trace={m.trace}
          findings={findings}
          onSave={(change, done) => run(m, change, done)}
          onRemove={async () => {
            const issues = await run(m, (d) => removeField(d, inspectedEntity.id, inspectedField.id), `Removed ${inspectedField.name}.`);
            if (issues) m.setMessage(issues[0]?.message ?? "The field was not removed.");
            else setSelection(null);
          }}
          onClose={() => setSelection(null)}
        />
      ) : null}

      <section aria-labelledby="schema-issues" className="space-y-3 rounded-lg border border-border bg-surface p-4" data-testid="schema-issues">
        <h3 id="schema-issues" className="text-base font-semibold">Validation of the draft</h3>
        <p className="text-sm text-muted">The whole draft is checked every time you change it. Each issue shows its severity, code, path and message.</p>
        <ValidationList issues={validation} label="Validator issues" />
        <FindingList findings={schemaFindings} label="Schema warnings with suggested fixes" />
      </section>

      {splitting ? <SplitDialog doc={doc} entityId={splitting} m={m} onClose={() => setSplitting(null)} /> : null}
    </div>
  );
}
