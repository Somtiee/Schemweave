import { hasEntry, scanZip } from "./zip";
import type { FusionFileType } from "./types";

/**
 * Decides what a file is from its extension and its leading bytes. A mismatch is an error: the file
 * is never parsed as a type it does not claim to be.
 */

export type Detection =
  | { ok: true; type: FusionFileType; zipEntries?: import("./zip").ZipEntry[] }
  | { ok: false; code: string; message: string };

const TEXT_TYPES = new Set<FusionFileType>(["csv", "json", "txt", "md"]);
const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const SUPPORTED_EXTENSIONS: Record<string, FusionFileType> = {
  xlsx: "xlsx",
  csv: "csv",
  pdf: "pdf",
  docx: "docx",
  json: "json",
  txt: "txt",
  md: "md",
  markdown: "md",
  xls: "xls",
  doc: "doc",
};

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  return magic.every((b, i) => bytes[i] === b);
}

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}

export function detectFile(fileName: string, bytes: Uint8Array): Detection {
  const ext = extensionOf(fileName);
  const claimed = SUPPORTED_EXTENSIONS[ext];
  if (!claimed) {
    return { ok: false, code: "UNSUPPORTED_FILE_TYPE", message: `the .${ext || "(none)"} type is not supported` };
  }
  if (bytes.byteLength === 0) return { ok: false, code: "FILE_UNPARSABLE", message: "the file is empty" };

  const isCfb = startsWith(bytes, CFB_MAGIC);
  // Phase 08A: a compound file is read only when it is named .xls or .doc. The reader then checks for the Workbook or
  // WordDocument stream itself. An encrypted XLSX or DOCX is also a compound file, and it is still refused here.
  if (claimed === "xls" || claimed === "doc") {
    if (!isCfb) return { ok: false, code: "CONTENT_TYPE_MISMATCH", message: `the file is named .${ext} but is not an Office 97-2003 compound file` };
    return { ok: true, type: claimed };
  }
  if (isCfb) {
    return {
      ok: false,
      code: "UNSUPPORTED_FILE_TYPE",
      message: "this is an Office 97-2003 file with the wrong name, or an encrypted Office file; name it .xls or .doc if it is a legacy file",
    };
  }

  if (claimed === "pdf") {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(1024, bytes.byteLength)));
    if (!head.includes("%PDF-")) {
      return { ok: false, code: "CONTENT_TYPE_MISMATCH", message: "the file is named .pdf but does not contain a PDF header" };
    }
    return { ok: true, type: "pdf" };
  }

  if (claimed === "xlsx" || claimed === "docx") {
    const isZip = bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!isZip) {
      return { ok: false, code: "CONTENT_TYPE_MISMATCH", message: `the file is named .${ext} but is not a ZIP-based document` };
    }
    const scan = scanZip(bytes);
    if (!scan.ok) return { ok: false, code: scan.code, message: scan.message };
    const expected = claimed === "xlsx" ? "xl/workbook.xml" : "word/document.xml";
    if (!hasEntry(scan.entries, expected)) {
      return {
        ok: false,
        code: "CONTENT_TYPE_MISMATCH",
        message: `the archive does not contain ${expected}, so it is not a .${ext} file`,
      };
    }
    return { ok: true, type: claimed, zipEntries: scan.entries };
  }

  // Text formats: must decode as UTF-8 with no binary bytes.
  if (TEXT_TYPES.has(claimed) || claimed === "txt") {
    if (bytes.includes(0)) {
      return { ok: false, code: "CONTENT_TYPE_MISMATCH", message: "the file contains binary data, not text" };
    }
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return { ok: false, code: "FILE_UNPARSABLE", message: "the text is not valid UTF-8" };
    }
    return { ok: true, type: claimed };
  }
  return { ok: false, code: "UNSUPPORTED_FILE_TYPE", message: "the type is not supported" };
}
