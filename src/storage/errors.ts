import { CODES } from "../core/registry/codes";

export type StorageErrorCode =
  | typeof CODES.STORAGE_ACCESS_DENIED
  | typeof CODES.STORAGE_QUOTA_EXCEEDED
  | typeof CODES.STORAGE_SCHEMA_NEWER
  | typeof CODES.STORAGE_WRITE_FAILED
  | typeof CODES.PUBLISHED_VERSION_IMMUTABLE;

export interface StorageError {
  code: StorageErrorCode;
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: StorageError };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = (code: StorageErrorCode, message: string): { ok: false; error: StorageError } => ({
  ok: false,
  error: { code, message },
});

interface ErrorLike {
  name?: unknown;
  message?: unknown;
  inner?: unknown;
}

function names(e: unknown): string[] {
  const out: string[] = [];
  let cur: unknown = e;
  for (let depth = 0; depth < 4 && cur && typeof cur === "object"; depth++) {
    const err = cur as ErrorLike;
    if (typeof err.name === "string") out.push(err.name);
    if (typeof err.message === "string") out.push(err.message);
    cur = err.inner;
  }
  return out;
}

/** Maps a Dexie, DOMException or other thrown value to a StorageError (design mapping table). */
export function mapDexieError(e: unknown): StorageError {
  const text = names(e);
  const has = (s: string) => text.some((t) => t.includes(s));
  if (has(CODES.PUBLISHED_VERSION_IMMUTABLE)) {
    return { code: CODES.PUBLISHED_VERSION_IMMUTABLE, message: "A Published_Version cannot be changed or deleted." };
  }
  if (has("QuotaExceededError") || has("QUOTA")) {
    return { code: CODES.STORAGE_QUOTA_EXCEEDED, message: "The browser storage quota is exhausted." };
  }
  if (has("VersionError")) {
    return { code: CODES.STORAGE_SCHEMA_NEWER, message: "The stored data was written by a newer version of SCHEMWEAVE." };
  }
  if (has("SecurityError") || has("InvalidStateError") || has("OpenFailedError") || has("UnknownError")) {
    return { code: CODES.STORAGE_ACCESS_DENIED, message: "Access to browser storage was denied." };
  }
  return { code: CODES.STORAGE_WRITE_FAILED, message: "The storage write failed. Previously stored data is unchanged." };
}
