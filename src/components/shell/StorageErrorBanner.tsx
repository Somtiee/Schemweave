"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportStorageError, useStorageError } from "@/lib/storage-errors";
import { openDb } from "@/storage/db";

/** Probes the Local_Store once per page load and renders the current storage error, if any. */
export function StorageErrorBanner() {
  const message = useStorageError();

  useEffect(() => {
    let cancelled = false;
    void openDb().then((result) => {
      if (!cancelled && !result.ok) reportStorageError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!message) return null;
  return (
    <div role="alert" data-testid="storage-error" className="border-b border-danger bg-bg px-4 py-3 text-sm text-danger">
      <p>{message.text}</p>
      {message.mentionsExport ? (
        <p className="mt-1">
          <Link href="/data" className="underline">
            Open data export
          </Link>
        </p>
      ) : null}
    </div>
  );
}
