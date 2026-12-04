import { SEMVER_REGEX } from "./schema";

export type SemverTuple = [number, number, number];

/** Strict MAJOR.MINOR.PATCH parse. Returns null for anything else (leading zeros, pre-release, etc.). */
export function parseSemver(text: unknown): SemverTuple | null {
  if (typeof text !== "string" || !SEMVER_REGEX.test(text)) return null;
  const parts = text.split(".").map(Number);
  return [parts[0] as number, parts[1] as number, parts[2] as number];
}

/** Returns a negative number, 0 or a positive number by semantic-version precedence. */
export function compareSemver(a: SemverTuple, b: SemverTuple): number {
  for (let i = 0; i < 3; i++) {
    const diff = (a[i] as number) - (b[i] as number);
    if (diff !== 0) return diff;
  }
  return 0;
}
