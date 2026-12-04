"use client";

import { useSyncExternalStore } from "react";
import type { StorageError } from "@/storage/errors";

export interface StorageErrorMessage {
  code: StorageError["code"];
  /** Whether the message should name the data-export option and link to /data. */
  mentionsExport: boolean;
  text: string;
}

/** User-facing text for each storage error (Requirements 8.4, 8.5, 8.10, 8.11, 10.3). */
export function describeStorageError(error: StorageError): StorageErrorMessage {
  switch (error.code) {
    case "STORAGE_ACCESS_DENIED":
      return {
        code: error.code,
        mentionsExport: true,
        text: "Access to browser storage was denied, so nothing can be saved. Use the data export option to keep a copy of your work.",
      };
    case "STORAGE_QUOTA_EXCEEDED":
      return {
        code: error.code,
        mentionsExport: true,
        text: "The storage quota is exhausted, so the last change was not saved. Use the data export option to keep a copy of your work.",
      };
    case "STORAGE_SCHEMA_NEWER":
      return {
        code: error.code,
        mentionsExport: false,
        text: "The stored data was written by a newer version of SCHEMWEAVE. Nothing was changed.",
      };
    case "PUBLISHED_VERSION_IMMUTABLE":
      return { code: error.code, mentionsExport: false, text: "A published version cannot be changed or deleted." };
    default:
      return { code: error.code, mentionsExport: false, text: "The write failed. Previously stored data is unchanged." };
  }
}

let current: StorageErrorMessage | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

/** Synchronous: subscribers are notified on the same tick the error is reported. */
export function reportStorageError(error: StorageError): void {
  current = describeStorageError(error);
  emit();
}

export function clearStorageError(): void {
  current = null;
  emit();
}

export function getStorageError(): StorageErrorMessage | null {
  return current;
}

/** Reports the error of a failed Result and returns whether the result was ok. */
export function reportIfError<T>(result: { ok: true; value: T } | { ok: false; error: StorageError }): result is { ok: true; value: T } {
  if (!result.ok) reportStorageError(result.error);
  return result.ok;
}

export function useStorageError(): StorageErrorMessage | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}
