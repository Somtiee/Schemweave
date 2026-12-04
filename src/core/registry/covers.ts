import { CODE_REGISTRY, type CodeEntry, type CodeKind } from "./codes";

/** Looks up an entry by (code, kind). Returns undefined when the pair is not registered. */
export function findCode(code: string, kind: CodeKind): CodeEntry | undefined {
  return CODE_REGISTRY.find((entry) => entry.code === code && entry.kind === kind);
}

/** Every entry whose phase is Foundation. */
export function foundationEntries(): CodeEntry[] {
  return CODE_REGISTRY.filter((entry) => entry.phase === "Foundation");
}
