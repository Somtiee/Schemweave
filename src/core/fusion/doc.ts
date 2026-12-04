import CFB from "cfb";

/**
 * Word 97-2003 (.doc) text and table reader. It reads two streams of the compound file, WordDocument and the table
 * stream, and nothing else: no macro storage, no embedded object pool, no field is evaluated and no link is followed.
 *
 * It follows the [MS-DOC] layout: the File Information Block gives the length of the main text and the place of the
 * piece table (Clx), and each piece says where its characters are and whether they are 8-bit (CP-1252) or UTF-16.
 * Encrypted files are refused. Tables are read from Word's cell marks (U+0007); a row ends with an extra mark.
 */

export interface DocParagraph {
  /** 1-based paragraph number in the main text. */
  paragraph: number;
  text: string;
}
export interface DocTable {
  paragraph: number;
  rows: string[][];
}
export type DocSegment = { kind: "line"; para: DocParagraph } | { kind: "table"; table: DocTable };
export type DocRead = { ok: true; segments: DocSegment[]; characters: number; warnings: string[] } | { ok: false; code: string; message: string };

const MAX_TEXT_CHARS = 5_000_000;
const MAX_PIECES = 100_000;

const CP1252: Record<number, number> = { 0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178 };

function streamBytes(container: CFB.CFB$Container, name: string): Uint8Array | null {
  const entry = CFB.find(container, name);
  if (!entry || !entry.content) return null;
  const c = entry.content as unknown as ArrayLike<number>;
  return c instanceof Uint8Array ? c : Uint8Array.from(c as ArrayLike<number>);
}

function readText(word: Uint8Array, table: Uint8Array, ccpText: number, fcClx: number, lcbClx: number): string | { error: string } {
  if (fcClx + lcbClx > table.byteLength || lcbClx <= 0) return { error: "the piece table lies outside the table stream" };
  const view = new DataView(table.buffer, table.byteOffset + fcClx, lcbClx);
  let at = 0;
  // Skip property modifiers (Prc) until the piece table (Pcdt).
  while (at < lcbClx && view.getUint8(at) === 0x01) {
    const cb = view.getInt16(at + 1, true);
    if (cb < 0) return { error: "a property block has a negative size" };
    at += 3 + cb;
  }
  if (at >= lcbClx || view.getUint8(at) !== 0x02) return { error: "the piece table is missing" };
  const lcb = view.getUint32(at + 1, true);
  at += 5;
  if (at + lcb > lcbClx || lcb < 4) return { error: "the piece table has an impossible size" };
  const n = Math.floor((lcb - 4) / 12);
  if (n <= 0 || n > MAX_PIECES) return { error: "the piece table has no usable pieces" };
  const cps: number[] = [];
  for (let i = 0; i <= n; i++) cps.push(view.getUint32(at + 4 * i, true));
  const pcd = at + 4 * (n + 1);
  const parts: string[] = [];
  let total = 0;
  for (let i = 0; i < n && total < ccpText; i++) {
    const start = cps[i] as number;
    const end = Math.min(cps[i + 1] as number, ccpText);
    if (end <= start) continue;
    const count = end - start;
    const raw = view.getUint32(pcd + 8 * i + 2, true);
    const compressed = (raw & 0x40000000) !== 0;
    const fc = raw & 0x3fffffff;
    const offset = compressed ? fc / 2 : fc;
    const length = compressed ? count : count * 2;
    if (!Number.isInteger(offset) || offset + length > word.byteLength) return { error: "a piece points outside the document stream" };
    if (compressed) {
      let s = "";
      for (let k = 0; k < count; k++) {
        const b = word[offset + k] as number;
        s += String.fromCharCode(CP1252[b] ?? b);
      }
      parts.push(s);
    } else {
      parts.push(new TextDecoder("utf-16le").decode(word.subarray(offset, offset + length)));
    }
    total += count;
    if (total > MAX_TEXT_CHARS) return { error: "the document text is longer than the limit" };
  }
  return parts.join("");
}

/** Removes field codes (keeping the visible result) and Word's control characters, except paragraph and cell marks. */
function clean(text: string): string {
  let out = "";
  const stack: Array<"code" | "result"> = [];
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c === 0x13) {
      stack.push("code");
      continue;
    }
    if (c === 0x14) {
      if (stack.length > 0) stack[stack.length - 1] = "result";
      continue;
    }
    if (c === 0x15) {
      stack.pop();
      continue;
    }
    if (stack.includes("code")) continue;
    if (c === 0x0d || c === 0x07) out += ch;
    else if (c === 0x0b || c === 0x0c || c === 0x09) out += " ";
    else if (c === 0x1e) out += "-";
    else if (c < 0x20 || c === 0x1f) continue;
    else out += ch;
  }
  return out;
}

export function readDoc(bytes: Uint8Array): DocRead {
  let container: CFB.CFB$Container;
  try {
    container = CFB.read(bytes, { type: "array" });
  } catch {
    return { ok: false, code: "CORRUPTED_DOCUMENT", message: "the compound file structure could not be read" };
  }
  const word = streamBytes(container, "WordDocument");
  if (!word || word.byteLength < 0x200) return { ok: false, code: "CONTENT_TYPE_MISMATCH", message: "the file has no Word document stream, so it is not a Word 97-2003 document" };
  const fib = new DataView(word.buffer, word.byteOffset, word.byteLength);
  if (fib.getUint16(0, true) !== 0xa5ec) return { ok: false, code: "CONTENT_TYPE_MISMATCH", message: "the Word document stream does not start with a Word 97-2003 header" };
  const flags = fib.getUint16(0x0a, true);
  if ((flags & 0x0100) !== 0) return { ok: false, code: "UNSUPPORTED_FILE_TYPE", message: "the document is encrypted with a password, which is not supported" };
  const tableName = (flags & 0x0200) !== 0 ? "1Table" : "0Table";
  const table = streamBytes(container, tableName);
  if (!table) return { ok: false, code: "CORRUPTED_DOCUMENT", message: "the document's table stream is missing" };
  const ccpText = fib.getInt32(76, true);
  const fcClx = fib.getUint32(0x1a2, true);
  const lcbClx = fib.getUint32(0x1a6, true);
  if (ccpText < 0 || ccpText > MAX_TEXT_CHARS) return { ok: false, code: "IMPORT_LIMIT_EXCEEDED", message: "the document text is longer than the limit" };
  const text = readText(word, table, ccpText, fcClx, lcbClx);
  if (typeof text !== "string") return { ok: false, code: "CORRUPTED_DOCUMENT", message: text.error };

  const warnings: string[] = [];
  if (CFB.find(container, "Macros") || CFB.find(container, "VBA")) warnings.push("the document contains macros; they were not read or run");
  if (CFB.find(container, "ObjectPool")) warnings.push("the document contains embedded objects; they were not read");

  const segments: DocSegment[] = [];
  const paragraphs = clean(text).split("\r");
  let rows: string[][] = [];
  let row: string[] = [];
  let tableStart = 0;
  let width = 0;
  paragraphs.forEach((p, i) => {
    const n = i + 1;
    if (!p.includes("\x07")) {
      if (rows.length > 0 || row.length > 0) {
        if (row.length > 0) rows.push(row);
        segments.push({ kind: "table", table: { paragraph: tableStart, rows } });
        rows = [];
        row = [];
        width = 0;
      }
      const t = p.trim();
      if (t !== "") segments.push({ kind: "line", para: { paragraph: n, text: t } });
      return;
    }
    if (rows.length === 0 && row.length === 0) tableStart = n;
    // A cell paragraph ends with one mark; the row's end mark follows the last cell as a paragraph of its own.
    const pieces = p.split("\x07");
    for (let k = 0; k < pieces.length - 1; k++) {
      const value = (pieces[k] as string).trim();
      if (value === "" && row.length > 0 && (width === 0 || row.length >= width)) {
        if (width === 0) width = row.length;
        rows.push(row);
        row = [];
        continue;
      }
      row.push(value);
    }
  });
  if (rows.length > 0 || row.length > 0) {
    if (row.length > 0) rows.push(row);
    segments.push({ kind: "table", table: { paragraph: tableStart, rows } });
  }
  if (segments.some((s) => s.kind === "table" && new Set(s.table.rows.map((r) => r.length)).size > 1)) warnings.push("a table has rows of different lengths; check its columns");
  return { ok: true, segments, characters: ccpText, warnings };
}
