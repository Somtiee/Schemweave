"use client";

/** Saves text as a file through a temporary object URL. Nothing is sent over the network. */
export function downloadText(fileName: string, text: string, mimeType = "application/json"): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mimeType};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Saves bytes as a file through a temporary object URL. Nothing is sent over the network. */
export function downloadBytes(fileName: string, bytes: Uint8Array, mimeType = "application/zip"): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
