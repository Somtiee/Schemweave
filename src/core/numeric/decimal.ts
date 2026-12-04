/**
 * Exact decimal arithmetic for monetary values. A value is `units / 10^scale` held as a BigInt, so 0.1 + 0.2 is
 * exactly 0.3. Results are normalized (no trailing fractional zeros), so equal values have equal representations.
 *
 * Resource limits: at most MAX_DIGITS digits in the units and a scale of at most MAX_SCALE. An operation that
 * would exceed them throws DecimalRangeError, which the exact evaluator reports as PRECISION_LIMIT_EXCEEDED.
 * Division is the only operation that can need infinitely many digits. It rounds half away from zero at
 * DIVISION_SCALE fractional digits, and that scale is part of the documented behavior.
 */

export const MAX_DIGITS = 60;
export const MAX_SCALE = 30;
export const DIVISION_SCALE = 18;

export class DecimalRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecimalRangeError";
  }
}

export interface Decimal {
  readonly units: bigint;
  readonly scale: number;
}

const TEN = 10n;
const POW10_CACHE: bigint[] = [1n];
function pow10(n: number): bigint {
  while (POW10_CACHE.length <= n) POW10_CACHE.push((POW10_CACHE[POW10_CACHE.length - 1] as bigint) * TEN);
  return POW10_CACHE[n] as bigint;
}

function digitCount(units: bigint): number {
  return (units < 0n ? -units : units).toString().length;
}

function make(units: bigint, scale: number): Decimal {
  let u = units;
  let s = scale;
  while (s > 0 && u % TEN === 0n) {
    u /= TEN;
    s--;
  }
  if (u === 0n) s = 0;
  if (s > MAX_SCALE || digitCount(u) > MAX_DIGITS) throw new DecimalRangeError("decimal precision limit exceeded");
  return { units: u, scale: s };
}

/** Parses `[-+]digits[.digits]`. No exponent, no separators, no whitespace. Returns null for anything else. */
export function parseDecimal(text: string): Decimal | null {
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return null;
  const frac = m[3] ?? "";
  const digits = (m[2] as string) + frac;
  if (digits.replace(/^0+/, "").length > MAX_DIGITS || frac.length > MAX_SCALE) return null;
  const units = BigInt(digits) * (m[1] === "-" ? -1n : 1n);
  return make(units, frac.length);
}

/** Plain (non-exponent) text of a finite JS number using its shortest round-trip form. */
function plainNumberText(n: number): string {
  const s = String(n);
  const m = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const digits = (m[2] as string) + (m[3] ?? "");
  const point = (m[2] as string).length + Number(m[4]);
  const body = point <= 0 ? `0.${"0".repeat(-point)}${digits}` : point >= digits.length ? digits + "0".repeat(point - digits.length) : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return (m[1] as string) + body;
}

/**
 * Converts a JS number through its shortest round-trip text, so a value that was typed as 0.1 becomes exactly
 * 1/10. Numbers with more than 15 significant digits cannot be trusted to be what a person typed, and give null.
 */
export function fromNumber(n: number): Decimal | null {
  if (!Number.isFinite(n)) return null;
  const text = plainNumberText(n === 0 ? 0 : n);
  const significant = text.replace(/^-/, "").replace(".", "").replace(/^0+/, "");
  if (significant.replace(/0+$/, "").length > 15) return null;
  try {
    return parseDecimal(text);
  } catch {
    return null;
  }
}

export function toString(d: Decimal): string {
  const negative = d.units < 0n;
  const digits = (negative ? -d.units : d.units).toString().padStart(d.scale + 1, "0");
  const body = d.scale === 0 ? digits : `${digits.slice(0, digits.length - d.scale)}.${digits.slice(digits.length - d.scale)}`;
  return negative ? `-${body}` : body;
}

function align(a: Decimal, b: Decimal): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  return [a.units * pow10(scale - a.scale), b.units * pow10(scale - b.scale), scale];
}

export const add = (a: Decimal, b: Decimal): Decimal => {
  const [x, y, s] = align(a, b);
  return make(x + y, s);
};
export const sub = (a: Decimal, b: Decimal): Decimal => {
  const [x, y, s] = align(a, b);
  return make(x - y, s);
};
export const mul = (a: Decimal, b: Decimal): Decimal => make(a.units * b.units, a.scale + b.scale);
export const neg = (a: Decimal): Decimal => make(-a.units, a.scale);
export const abs = (a: Decimal): Decimal => (a.units < 0n ? neg(a) : a);
export const isZero = (a: Decimal): boolean => a.units === 0n;

export function cmp(a: Decimal, b: Decimal): -1 | 0 | 1 {
  const [x, y] = align(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Divides, rounding half away from zero at DIVISION_SCALE fractional digits. The divisor must not be zero. */
export function div(a: Decimal, b: Decimal): Decimal {
  if (b.units === 0n) throw new RangeError("division by zero");
  // value = (a.units / 10^a.scale) / (b.units / 10^b.scale), scaled by 10^DIVISION_SCALE.
  const numerator = a.units * pow10(DIVISION_SCALE + b.scale);
  const denominator = b.units * pow10(a.scale);
  let q = numerator / denominator;
  const r = numerator % denominator;
  if (r !== 0n) {
    const twice = (r < 0n ? -r : r) * 2n;
    const d = denominator < 0n ? -denominator : denominator;
    if (twice >= d) q += (numerator < 0n) !== (denominator < 0n) ? -1n : 1n;
  }
  return make(q, DIVISION_SCALE);
}

/** Remainder with the sign of the dividend, like the Foundation `%`. The divisor must not be zero. */
export function rem(a: Decimal, b: Decimal): Decimal {
  if (b.units === 0n) throw new RangeError("division by zero");
  const [x, y, s] = align(a, b);
  return make(x % y, s);
}

export function floor(a: Decimal): Decimal {
  if (a.scale === 0) return a;
  const p = pow10(a.scale);
  let q = a.units / p;
  if (a.units % p !== 0n && a.units < 0n) q -= 1n;
  return make(q, 0);
}

export function ceil(a: Decimal): Decimal {
  if (a.scale === 0) return a;
  const p = pow10(a.scale);
  let q = a.units / p;
  if (a.units % p !== 0n && a.units > 0n) q += 1n;
  return make(q, 0);
}

/** Rounds to an integer, half away from zero (the Foundation `round`). */
export function round(a: Decimal): Decimal {
  if (a.scale === 0) return a;
  const p = pow10(a.scale);
  const sign = a.units < 0n ? -1n : 1n;
  const magnitude = a.units < 0n ? -a.units : a.units;
  let q = magnitude / p;
  if ((magnitude % p) * 2n >= p) q += 1n;
  return make(q * sign, 0);
}

/** The nearest JS number. Only for display and for comparing against the Foundation evaluator. */
export function toNumber(a: Decimal): number {
  return Number(toString(a));
}
