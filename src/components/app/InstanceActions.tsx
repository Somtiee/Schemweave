"use client";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { formValues, type RecordRow } from "@/core/app/records";
import type { CompiledFlow } from "@/core/flow/compile";
import { availableEvents, recordOf, type Instance } from "@/core/flow/engine";
import { newId } from "@/core/weavespec/ids";
import { reportStorageError } from "@/lib/storage-errors";
import { submitWorkflowEvent } from "@/storage/repositories/flow";
import { EntityForm } from "./EntityForm";
import type { Rt } from "./runtime";

const TONE = { active: "info", completed: "success", rejected: "danger", ended: "neutral" } as const;
const LABEL: Record<string, string> = { approve: "Approve", reject: "Reject", return: "Return for correction", resubmit: "Resubmit", withdraw: "Withdraw", submit: "Submit", continue: "Continue" };
const eventLabel = (e: string) => LABEL[e] ?? e.charAt(0).toUpperCase() + e.slice(1);

/** The workflow state of a record and the actions the acting role may take on it. */
export function InstanceActions({ rt, instance, flow, compact = false }: { rt: Rt; instance: Instance; flow: CompiledFlow | undefined; compact?: boolean }) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [resubmitting, setResubmitting] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const node = flow?.states.get(instance.state);
  const stateLabel = node?.label ?? instance.state;
  const events = flow ? availableEvents(flow, instance, rt.role) : [];

  const send = async (name: string, data?: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    const out = await submitWorkflowEvent(rt.projectId, instance.id, { eventId: newId(), name, actorRole: rt.role, ...(data ? { data } : {}) });
    setBusy(false);
    if (out.ok) {
      setConfirm(null);
      setResubmitting(false);
      rt.flash(`${eventLabel(name)} done. The request is now at ${flow?.states.get(out.instance.state)?.label ?? out.instance.state} (${out.instance.status}).`);
      rt.reload();
      return { ok: true as const };
    }
    if (out.reason === "STORAGE") reportStorageError(out.error);
    const message = out.reason === "REJECTED" ? `${out.code}: ${out.message}` : out.message;
    setError(message);
    return { ok: false as const, message, problems: out.reason === "REJECTED" ? out.details.map((d) => ({ field: null, message: d })) : [] };
  };

  return (
    <div className="space-y-2" data-testid="instance-actions" data-state={stateLabel}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONE[instance.status]} data-testid="workflow-status">
          {instance.status}
        </Badge>
        <span className="text-sm font-medium" data-testid="workflow-state">
          {stateLabel}
        </span>
        {instance.status === "active" && node?.role ? <span className="text-xs text-muted">waits for {node.role}</span> : null}
      </div>
      {instance.status === "active" && events.length === 0 && !compact ? <p className="text-xs text-muted">Acting as {rt.role}, you cannot act on this step. Choose {node?.role ?? "the role it waits for"} in the role selector to continue.</p> : null}
      {events.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {events.map((ev) => (
            <Button
              key={ev}
              size="sm"
              variant={ev === "reject" || ev === "withdraw" ? "danger" : ev === "approve" ? "primary" : "secondary"}
              disabled={busy}
              data-testid={`event-${ev}`}
              onClick={() => (ev === "resubmit" ? setResubmitting(true) : ev === "reject" || ev === "withdraw" ? setConfirm(ev) : void send(ev))}
            >
              {eventLabel(ev)}
            </Button>
          ))}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-danger" data-testid="action-error">
          {error}
        </p>
      ) : null}
      {confirm ? (
        <Modal open onClose={() => setConfirm(null)} label={`Confirm ${confirm}`}>
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">{eventLabel(confirm)} this request?</h2>
            <p className="text-sm">{confirm === "reject" ? "A rejected request is final. It cannot become approved later." : "A withdrawn request is final."}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirm(null)}>
                Keep it
              </Button>
              <Button variant="danger" onClick={() => void send(confirm)} data-testid="confirm-event">
                {eventLabel(confirm)}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
      {resubmitting && flow?.entity ? (
        <Modal open onClose={() => setResubmitting(false)} label="Correct and resubmit" className="sm:max-w-2xl">
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Correct and resubmit</h2>
            <EntityForm
              rt={rt}
              entity={flow.entity}
              form={rt.app.pages.find((p) => p.entity?.id === flow.entity?.id)?.form ?? { id: "derived", entityId: flow.entity.id, inputs: flow.entity.fields.map((f, i) => ({ fieldId: f.id, order: i })) }}
              initial={formValues(flow.entity, (() => { const r = recordOf(instance); return r ? ({ id: instance.recordId, entityId: flow.entity.id, fields: r, createdAt: instance.createdAt } as RecordRow) : undefined; })())}
              mode="edit"
              onSubmit={(values) => send("resubmit", values).then((r) => (r.ok ? { ok: true as const, value: null } : { ok: false as const, code: "REJECTED", message: r.message, problems: r.problems }))}
              onCancel={() => setResubmitting(false)}
            />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
