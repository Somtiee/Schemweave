/**
 * Small, exact text comparison used by WeaveSync. Everything is pure and deterministic: the same two inputs give the
 * same edit script. The longest common subsequence is computed with a table, which is bounded; above the bound the
 * comparison falls back to a set difference and says so (`approximate`).
 */

export type Edit<T> = { op: "same"; a: T; b: T } | { op: "remove"; a: T } | { op: "add"; b: T };

/** Largest table (rows times columns) that is computed exactly. */
export const MAX_LCS_CELLS = 4_000_000;

export interface EditScript<T> {
  edits: Array<Edit<T>>;
  /** True when the inputs were too large for the exact table and a set difference was used instead. */
  approximate: boolean;
}

export function diffSequences<T>(a: readonly T[], b: readonly T[], key: (x: T) => string): EditScript<T> {
  const ka = a.map(key);
  const kb = b.map(key);
  // Trim the common head and tail, which is most of a lightly revised document.
  let head = 0;
  while (head < a.length && head < b.length && ka[head] === kb[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && ka[a.length - 1 - tail] === kb[b.length - 1 - tail]) tail++;
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const kma = ka.slice(head, a.length - tail);
  const kmb = kb.slice(head, b.length - tail);
  const edits: Array<Edit<T>> = [];
  for (let i = 0; i < head; i++) edits.push({ op: "same", a: a[i] as T, b: b[i] as T });

  let approximate = false;
  if (midA.length === 0) for (const x of midB) edits.push({ op: "add", b: x });
  else if (midB.length === 0) for (const x of midA) edits.push({ op: "remove", a: x });
  else if (midA.length * midB.length > MAX_LCS_CELLS) {
    approximate = true;
    const inB = new Map<string, number>();
    kmb.forEach((k) => inB.set(k, (inB.get(k) ?? 0) + 1));
    const used = new Map<string, number>();
    const matchedA = new Set<number>();
    kma.forEach((k, i) => {
      const available = (inB.get(k) ?? 0) - (used.get(k) ?? 0);
      if (available > 0) {
        used.set(k, (used.get(k) ?? 0) + 1);
        matchedA.add(i);
      }
    });
    const left = new Map<string, number>(used);
    midA.forEach((x, i) => {
      if (!matchedA.has(i)) edits.push({ op: "remove", a: x });
    });
    midB.forEach((x, j) => {
      const k = kmb[j] as string;
      const remaining = left.get(k) ?? 0;
      if (remaining > 0) left.set(k, remaining - 1);
      else edits.push({ op: "add", b: x });
    });
  } else {
    const n = midA.length;
    const m = midB.length;
    const w = m + 1;
    const table = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i * w + j] = kma[i] === kmb[j] ? (table[(i + 1) * w + j + 1] as number) + 1 : Math.max(table[(i + 1) * w + j] as number, table[i * w + j + 1] as number);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (kma[i] === kmb[j]) {
        edits.push({ op: "same", a: midA[i] as T, b: midB[j] as T });
        i++;
        j++;
      } else if ((table[(i + 1) * w + j] as number) >= (table[i * w + j + 1] as number)) {
        edits.push({ op: "remove", a: midA[i] as T });
        i++;
      } else {
        edits.push({ op: "add", b: midB[j] as T });
        j++;
      }
    }
    while (i < n) edits.push({ op: "remove", a: midA[i++] as T });
    while (j < m) edits.push({ op: "add", b: midB[j++] as T });
  }

  for (let i = a.length - tail; i < a.length; i++) edits.push({ op: "same", a: a[i] as T, b: b[b.length - (a.length - i)] as T });
  return { edits, approximate };
}

/** Applies an edit script to the old sequence, which must give the new one. Used to prove a script is faithful. */
export function applyEdits<T>(edits: ReadonlyArray<Edit<T>>): { a: T[]; b: T[] } {
  const a: T[] = [];
  const b: T[] = [];
  for (const e of edits) {
    if (e.op === "same") {
      a.push(e.a);
      b.push(e.b);
    } else if (e.op === "remove") a.push(e.a);
    else b.push(e.b);
  }
  return { a, b };
}

// ---------- words ----------

/** Lowercase word tokens with digits and the punctuation inside numbers kept ("1,000,000" is one token). */
export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+(?:[.,][\p{N}]+)*/gu) ?? []).filter((t) => t.length > 0);
}

/** Jaccard similarity of the word sets of two texts, 0 to 1. Two empty texts are identical. */
export function similarity(a: string, b: string): number {
  const sa = new Set(tokens(a));
  const sb = new Set(tokens(b));
  if (sa.size === 0 && sb.size === 0) return 1;
  let both = 0;
  for (const t of sa) if (sb.has(t)) both++;
  return both / (sa.size + sb.size - both);
}

export interface Segment {
  text: string;
  kind: "same" | "removed" | "added";
}

/** Splits into words and the whitespace and punctuation between them, so the pieces join back to the original text. */
function pieces(text: string): string[] {
  return text.match(/[\p{L}\p{N}]+(?:[.,][\p{N}]+)*|[^\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Word level difference of two statements: the pieces that stay, the pieces only the old text has and the pieces only
 * the new text has. Joining the `same` and `removed` segments gives the old text; the `same` and `added`, the new one.
 */
export function wordDiff(oldText: string, newText: string): Segment[] {
  const script = diffSequences(pieces(oldText), pieces(newText), (x) => x);
  const out: Segment[] = [];
  const push = (kind: Segment["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  for (const e of script.edits) {
    if (e.op === "same") push("same", e.a);
    else if (e.op === "remove") push("removed", e.a);
    else push("added", e.b);
  }
  return out;
}
