import type { FieldKind, FusionBlock, SourceRef } from "./types";

/**
 * Classifies ordered lines of prose into headings, numbered procedures, form-field candidates,
 * business-rule-bearing statements and paragraphs. Shared by TXT, Markdown, DOCX and PDF.
 * Classification is heuristic and every block keeps its source. Nothing here decides a rule is approved.
 */

export interface SourceLine {
  text: string;
  source: SourceRef;
  /** Heading level when the format marks it (Markdown #, DOCX Heading styles, large PDF text). */
  heading?: number;
}

const NUMBERED = /^\s*(\d{1,3})[.)]\s+(.+?)\s*$/;
const FIELD = /^\s*([^:]{2,60}?)\s*:\s*(_{3,}|\.{4,}|\[\s?\]|\[x\]|\[X\]|☐|☑|☒)\s*$/;

const OBLIGATION = /\b(must|shall|is required to|are required to|required to|may not|must not|cannot|can not|is not permitted|are not permitted|prohibited)\b/i;
const CONDITION = /\b(if|when|unless|only if)\b[^.]{0,120}\b(then|must|shall|approved?|rejected?|exceeds?|above|below|at least|no more than|greater than|less than|requires?)\b/i;
const THRESHOLD = /\b(at least|no more than|at most|more than|less than|above|below|exceeds?|over|under)\s+[\d$€£¥]/i;

export function statementReasons(text: string): string[] {
  const t = text.trim();
  if (t.length < 15 || t.length > 500) return [];
  const reasons: string[] = [];
  if (OBLIGATION.test(t)) reasons.push("obligation");
  if (CONDITION.test(t)) reasons.push("condition");
  if (THRESHOLD.test(t)) reasons.push("threshold");
  return reasons;
}

export function fieldFromLine(text: string): { label: string; kind: FieldKind; value: string | null } | null {
  const m = FIELD.exec(text);
  if (!m) return null;
  const mark = m[2] ?? "";
  if (/^(\[x\]|\[X\]|☑|☒)$/.test(mark)) return { label: m[1] ?? "", kind: "checkbox", value: "checked" };
  if (/^(\[\s?\]|☐)$/.test(mark)) return { label: m[1] ?? "", kind: "checkbox", value: null };
  return { label: m[1] ?? "", kind: "blank", value: null };
}

/**
 * Turns lines into blocks. `makeId` numbers blocks in document order. Consecutive numbered lines form one
 * procedure; a single numbered line stays a paragraph because one step is not a procedure.
 */
export function classifyLines(lines: SourceLine[], makeId: () => string): FusionBlock[] {
  const out: FusionBlock[] = [];
  let steps: Array<{ number: number; text: string; source: SourceRef }> = [];

  const flushSteps = () => {
    if (steps.length === 0) return;
    if (steps.length >= 2) {
      // A procedure covers all of its steps, so its line range runs from the first step to the last.
      const first = steps[0]!.source;
      const last = steps[steps.length - 1]!.source;
      const source: SourceRef = first.kind === "lines" && last.kind === "lines" ? { kind: "lines", start: first.start, end: last.end } : first;
      out.push({
        kind: "procedure",
        id: makeId(),
        steps: steps.map((s) => ({ number: s.number, text: s.text })),
        source,
      });
    } else {
      const only = steps[0]!;
      out.push({ kind: "paragraph", id: makeId(), text: `${only.number}. ${only.text}`, source: only.source });
    }
    steps = [];
  };

  for (const line of lines) {
    const text = line.text.replace(/\s+/g, " ").trim();
    if (text === "") {
      flushSteps();
      continue;
    }
    if (line.heading !== undefined) {
      flushSteps();
      out.push({ kind: "heading", id: makeId(), level: line.heading, text, source: line.source });
      continue;
    }
    const numbered = NUMBERED.exec(text);
    if (numbered) {
      steps.push({ number: Number(numbered[1]), text: numbered[2] ?? "", source: line.source });
      continue;
    }
    flushSteps();
    const field = fieldFromLine(text);
    if (field) {
      out.push({ kind: "field", id: makeId(), label: field.label, value: field.value, fieldKind: field.kind, source: line.source });
      continue;
    }
    const reasons = statementReasons(text);
    if (reasons.length > 0) {
      out.push({ kind: "statement", id: makeId(), text, reasons, source: line.source });
    } else {
      out.push({ kind: "paragraph", id: makeId(), text, source: line.source });
    }
  }
  flushSteps();
  return out;
}

/** A text line that reads as a heading: short, all capitals, with letters. Used for plain text only. */
export function looksLikeCapsHeading(text: string): boolean {
  const t = text.trim();
  return t.length >= 3 && t.length <= 80 && /[A-Z]/.test(t) && t === t.toUpperCase() && !/[a-z]/.test(t) && !/^\d/.test(t);
}
