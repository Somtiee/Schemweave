/**
 * Deterministic identifiers. The same inputs always give the same id, so a proposal keeps its identity across
 * sessions, a re-run of extraction does not create duplicates, and an accepted element can be found again.
 * This is not a security hash: it only needs to be stable and well spread.
 */

function fnv1a(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const hex = (n: number) => n.toString(16).padStart(8, "0");

/** `prefix-` followed by 16 hex digits derived from the parts. Parts are joined with an unambiguous separator. */
export function stableId(prefix: string, ...parts: Array<string | number>): string {
  const text = parts.map((p) => String(p).replace(/\u0001/g, "")).join("\u0001");
  return `${prefix}-${hex(fnv1a(text, 0x811c9dc5))}${hex(fnv1a(text, 0x9747b28c))}`;
}

/** Lowercase words of a name: splits camelCase, snake_case, kebab-case and spaces. */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** A naive singular form, enough to match "customers" with "customer". Not linguistics. */
export function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("ses")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export const normalizeName = (name: string): string => words(name).map(singular).join(" ");

/** `camelCase` form of a phrase, used for generated field and document keys. */
export function camel(phrase: string): string {
  const w = words(phrase);
  if (w.length === 0) return "";
  return (w[0] as string) + w.slice(1).map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join("");
}

export function titleCase(phrase: string): string {
  return words(phrase)
    .map((x) => x.charAt(0).toUpperCase() + x.slice(1))
    .join(" ");
}
