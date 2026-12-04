import type { Expr } from "../expression/ast";
import * as D from "../numeric/decimal";

/**
 * Small, exact interval reasoning over conditions of the form `<field> <op> <number>` joined by `and`.
 * It is deliberately limited: anything else is "not analyzable", and callers report that instead of guessing.
 */

export interface Atom {
  key: string;
  label: string;
  op: "<" | "<=" | ">" | ">=" | "==";
  value: D.Decimal;
}

export interface Bound {
  value: D.Decimal;
  inclusive: boolean;
}

/** An interval; a missing bound is infinite. */
export interface Interval {
  lo?: Bound;
  hi?: Bound;
}

const FLIP: Record<string, Atom["op"]> = { "<": ">", "<=": ">=", ">": "<", ">=": "<=", "==": "==" };

function numberOf(e: Expr): D.Decimal | null {
  if (e.kind === "number") return D.fromNumber(e.value);
  if (e.kind === "unary" && e.op === "-" && e.operand.kind === "number") {
    const d = D.fromNumber(e.operand.value);
    return d ? D.neg(d) : null;
  }
  return null;
}

export function atomOf(e: Expr): Atom | null {
  if (e.kind !== "binary" || !["<", "<=", ">", ">=", "=="].includes(e.op)) return null;
  const op = e.op as Atom["op"];
  if (e.left.kind === "field") {
    const n = numberOf(e.right);
    if (n) return { key: `${e.left.qualifier ?? ""}.${e.left.name}`.toLowerCase(), label: e.left.qualifier ? `${e.left.qualifier}.${e.left.name}` : e.left.name, op, value: n };
  }
  if (e.right.kind === "field") {
    const n = numberOf(e.left);
    if (n) return { key: `${e.right.qualifier ?? ""}.${e.right.name}`.toLowerCase(), label: e.right.qualifier ? `${e.right.qualifier}.${e.right.name}` : e.right.name, op: FLIP[op] as Atom["op"], value: n };
  }
  return null;
}

/** The conjuncts of an `and` tree, left to right. */
export function conjuncts(e: Expr): Expr[] {
  if (e.kind === "binary" && e.op === "and") return [...conjuncts(e.left), ...conjuncts(e.right)];
  return [e];
}

/** Every conjunct as an atom, or null when at least one conjunct is not an atom. */
export function atomsOnly(e: Expr): Atom[] | null {
  const out: Atom[] = [];
  for (const c of conjuncts(e)) {
    const a = atomOf(c);
    if (!a) return null;
    out.push(a);
  }
  return out;
}

/** The atoms among the conjuncts, ignoring other conjuncts. Sound for proving a contradiction. */
export function atomsWithin(e: Expr): Atom[] {
  return conjuncts(e)
    .map(atomOf)
    .filter((a): a is Atom => a !== null);
}

export function intervalOf(a: Atom): Interval {
  switch (a.op) {
    case "<":
      return { hi: { value: a.value, inclusive: false } };
    case "<=":
      return { hi: { value: a.value, inclusive: true } };
    case ">":
      return { lo: { value: a.value, inclusive: false } };
    case ">=":
      return { lo: { value: a.value, inclusive: true } };
    default:
      return { lo: { value: a.value, inclusive: true }, hi: { value: a.value, inclusive: true } };
  }
}

function tighterLo(a: Bound | undefined, b: Bound | undefined): Bound | undefined {
  if (!a) return b;
  if (!b) return a;
  const c = D.cmp(a.value, b.value);
  if (c !== 0) return c > 0 ? a : b;
  return { value: a.value, inclusive: a.inclusive && b.inclusive };
}

function tighterHi(a: Bound | undefined, b: Bound | undefined): Bound | undefined {
  if (!a) return b;
  if (!b) return a;
  const c = D.cmp(a.value, b.value);
  if (c !== 0) return c < 0 ? a : b;
  return { value: a.value, inclusive: a.inclusive && b.inclusive };
}

export function intersect(a: Interval, b: Interval): Interval {
  const lo = tighterLo(a.lo, b.lo);
  const hi = tighterHi(a.hi, b.hi);
  return { ...(lo ? { lo } : {}), ...(hi ? { hi } : {}) };
}

export function isEmpty(i: Interval): boolean {
  if (!i.lo || !i.hi) return false;
  const c = D.cmp(i.lo.value, i.hi.value);
  return c > 0 || (c === 0 && !(i.lo.inclusive && i.hi.inclusive));
}

/** Groups atoms by field and intersects them. Returns the first field whose interval is empty, or null. */
export function contradiction(atoms: Atom[]): { label: string } | null {
  const by = new Map<string, { label: string; interval: Interval }>();
  for (const a of atoms) {
    const cur = by.get(a.key);
    by.set(a.key, { label: a.label, interval: cur ? intersect(cur.interval, intervalOf(a)) : intervalOf(a) });
  }
  for (const v of by.values()) if (isEmpty(v.interval)) return { label: v.label };
  return null;
}

/** The complement of an interval as zero, one or two intervals. */
export function complement(i: Interval): Interval[] {
  if (!i.lo && !i.hi) return [];
  const out: Interval[] = [];
  if (i.lo) out.push({ hi: { value: i.lo.value, inclusive: !i.lo.inclusive } });
  if (i.hi) out.push({ lo: { value: i.hi.value, inclusive: !i.hi.inclusive } });
  return out;
}

/**
 * Whether a union of intervals covers every number. Returns null when it does, or the first uncovered point or
 * range as text when it does not.
 */
export function uncovered(intervals: Interval[]): string | null {
  const live = intervals.filter((i) => !isEmpty(i));
  // Sort by lower bound, an infinite lower bound first; an inclusive bound before an exclusive one at the same value.
  const sorted = [...live].sort((a, b) => {
    if (!a.lo && !b.lo) return 0;
    if (!a.lo) return -1;
    if (!b.lo) return 1;
    const c = D.cmp(a.lo.value, b.lo.value);
    if (c !== 0) return c;
    return a.lo.inclusive === b.lo.inclusive ? 0 : a.lo.inclusive ? -1 : 1;
  });
  const first = sorted[0];
  if (!first) return "every value";
  if (first.lo) return `values ${first.lo.inclusive ? "below" : "up to and including"} ${D.toString(first.lo.value)}`;
  // `reach` is how far the covered prefix extends; undefined means it is already infinite.
  let reach: Bound | undefined = first.hi;
  if (!reach) return null;
  for (const i of sorted.slice(1)) {
    if (!reach) return null;
    if (!i.lo) {
      reach = tighterHiMax(reach, i.hi);
      continue;
    }
    const c = D.cmp(i.lo.value, reach.value);
    const touches = c < 0 || (c === 0 && (i.lo.inclusive || reach.inclusive));
    if (!touches) {
      return c === 0 ? `the value ${D.toString(reach.value)}` : `values between ${D.toString(reach.value)} and ${D.toString(i.lo.value)}`;
    }
    reach = tighterHiMax(reach, i.hi);
  }
  return reach ? `values ${reach.inclusive ? "above" : "from"} ${D.toString(reach.value)}` : null;
}

function tighterHiMax(a: Bound | undefined, b: Bound | undefined): Bound | undefined {
  if (!a || !b) return undefined;
  const c = D.cmp(a.value, b.value);
  if (c !== 0) return c > 0 ? a : b;
  return { value: a.value, inclusive: a.inclusive || b.inclusive };
}
