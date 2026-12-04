import { isValidIsoDate, type BuiltinName } from "./ast";

export interface DateValue {
  kind: "date";
  iso: string;
}
export type Value = string | number | boolean | null | DateValue;

export type ValueType = "string" | "number" | "boolean" | "null" | "date";

export function isDateValue(v: unknown): v is DateValue {
  return (
    v !== null &&
    typeof v === "object" &&
    (v as { kind?: unknown }).kind === "date" &&
    typeof (v as { iso?: unknown }).iso === "string"
  );
}

export function typeOf(v: Value): ValueType {
  if (v === null) return "null";
  if (isDateValue(v)) return "date";
  return typeof v as "string" | "number" | "boolean";
}

/** Normalizes -0 to 0 so equal results compare equal. */
export function num(n: number): number {
  return n === 0 ? 0 : n;
}

// Civil-date arithmetic (proleptic Gregorian) without the native Date object.
function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z0: number): { y: number; m: number; d: number } {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: m <= 2 ? y + 1 : y, m, d };
}

function parts(d: DateValue): { y: number; m: number; d: number } {
  return { y: Number(d.iso.slice(0, 4)), m: Number(d.iso.slice(5, 7)), d: Number(d.iso.slice(8, 10)) };
}

function dayNumber(d: DateValue): number {
  const p = parts(d);
  return daysFromCivil(p.y, p.m, p.d);
}

export type BuiltinResult = { ok: true; value: Value } | { ok: false; message: string };

interface BuiltinDef {
  arity: number;
  args: ValueType[] | "coalesce";
  impl: (args: Value[]) => BuiltinResult;
}

const ok = (value: Value): BuiltinResult => ({ ok: true, value });

const BUILTINS: Record<BuiltinName, BuiltinDef> = {
  abs: { arity: 1, args: ["number"], impl: (a) => ok(num(Math.abs(a[0] as number))) },
  round: {
    arity: 1,
    args: ["number"],
    impl: (a) => {
      const n = a[0] as number;
      return ok(num(Math.sign(n) * Math.floor(Math.abs(n) + 0.5)));
    },
  },
  floor: { arity: 1, args: ["number"], impl: (a) => ok(num(Math.floor(a[0] as number))) },
  ceil: { arity: 1, args: ["number"], impl: (a) => ok(num(Math.ceil(a[0] as number))) },
  min: { arity: 2, args: ["number", "number"], impl: (a) => ok(Math.min(a[0] as number, a[1] as number)) },
  max: { arity: 2, args: ["number", "number"], impl: (a) => ok(Math.max(a[0] as number, a[1] as number)) },
  len: { arity: 1, args: ["string"], impl: (a) => ok((a[0] as string).length) },
  lower: { arity: 1, args: ["string"], impl: (a) => ok((a[0] as string).toLowerCase()) },
  upper: { arity: 1, args: ["string"], impl: (a) => ok((a[0] as string).toUpperCase()) },
  trim: { arity: 1, args: ["string"], impl: (a) => ok((a[0] as string).trim()) },
  contains: {
    arity: 2,
    args: ["string", "string"],
    impl: (a) => ok((a[0] as string).includes(a[1] as string)),
  },
  startsWith: {
    arity: 2,
    args: ["string", "string"],
    impl: (a) => ok((a[0] as string).startsWith(a[1] as string)),
  },
  endsWith: {
    arity: 2,
    args: ["string", "string"],
    impl: (a) => ok((a[0] as string).endsWith(a[1] as string)),
  },
  isEmpty: { arity: 1, args: ["string"], impl: (a) => ok((a[0] as string).length === 0) },
  coalesce: {
    arity: 2,
    args: "coalesce",
    impl: (a) => {
      const [x, y] = a as [Value, Value];
      if (x === null) return ok(y);
      if (y !== null && typeOf(x) !== typeOf(y)) {
        return { ok: false, message: "coalesce arguments must share one type or be null" };
      }
      return ok(x);
    },
  },
  daysBetween: {
    arity: 2,
    args: ["date", "date"],
    impl: (a) => ok(num(dayNumber(a[1] as DateValue) - dayNumber(a[0] as DateValue))),
  },
  addDays: {
    arity: 2,
    args: ["date", "number"],
    impl: (a) => {
      const n = a[1] as number;
      if (!Number.isInteger(n)) return { ok: false, message: "addDays requires an integer number of days" };
      const c = civilFromDays(dayNumber(a[0] as DateValue) + n);
      if (c.y < 0 || c.y > 9999) return { ok: false, message: "addDays result is outside years 0000 to 9999" };
      const iso = `${String(c.y).padStart(4, "0")}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
      if (!isValidIsoDate(iso)) return { ok: false, message: "addDays produced an invalid date" };
      return ok({ kind: "date", iso });
    },
  },
  year: { arity: 1, args: ["date"], impl: (a) => ok(parts(a[0] as DateValue).y) },
  month: { arity: 1, args: ["date"], impl: (a) => ok(parts(a[0] as DateValue).m) },
  day: { arity: 1, args: ["date"], impl: (a) => ok(parts(a[0] as DateValue).d) },
};

/** Applies a built-in. Wrong arity or argument type returns a failure (reported as TYPE_MISMATCH). */
export function callBuiltin(name: BuiltinName, args: Value[]): BuiltinResult {
  const def = BUILTINS[name];
  if (args.length !== def.arity) {
    return { ok: false, message: `${name} expects ${def.arity} argument(s) but received ${args.length}` };
  }
  if (def.args !== "coalesce") {
    for (let i = 0; i < def.args.length; i++) {
      const expected = def.args[i] as ValueType;
      const actual = typeOf(args[i] as Value);
      if (actual !== expected) {
        return { ok: false, message: `${name} argument ${i + 1} must be a ${expected} but received a ${actual}` };
      }
    }
  }
  return def.impl(args);
}
