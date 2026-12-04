/** Identifier rule (Req 1.3): a non-empty string of 1 to 128 UTF-16 characters. */
export function isValidId(s: unknown): s is string {
  return typeof s === "string" && s.length >= 1 && s.length <= 128;
}

let lastMs = 0;
let counter = 0;

/**
 * Default id generator. Ids are opaque strings; the schema only requires 1 to 128 characters. An id starts with the
 * moment it was made (base 36, fixed width) and a counter for the same millisecond, so ids sort in the order they were
 * made. That is what lets the history list keep entries that share a timestamp "in the order they were recorded".
 * A random UUID follows, so two ids made anywhere are still unique.
 */
export function newId(): string {
  const now = Math.max(Date.now(), lastMs);
  counter = now === lastMs ? counter + 1 : 0;
  lastMs = now;
  return `${now.toString(36).padStart(9, "0")}${counter.toString(36).padStart(3, "0")}-${globalThis.crypto.randomUUID()}`;
}
