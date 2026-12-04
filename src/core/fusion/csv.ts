import { MAX_TEXT_LINES } from "./limits";
import type { FusionIssue } from "./types";

/**
 * RFC 4180 style CSV with three real-world additions: a UTF-8 byte-order mark, LF or CRLF line endings,
 * and a delimiter chosen from the first line (comma, semicolon or tab).
 */

export type CsvParse =
  | { ok: true; rows: string[][]; delimiter: string; truncated: boolean }
  | { ok: false; issue: FusionIssue };

const CANDIDATES = [",", ";", "\t"];

export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  let best = ",";
  let bestCount = 0;
  for (const d of CANDIDATES) {
    let count = 0;
    let quoted = false;
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch === d) count++;
    }
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

export function parseCsv(input: string): CsvParse {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let truncated = false;
  let quoteStartLine = 1;

  const endRow = () => {
    row.push(field);
    field = "";
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === "") {
      inQuotes = true;
      quoteStartLine = line;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
      if (rows.length >= MAX_TEXT_LINES) {
        truncated = true;
        break;
      }
    } else {
      field += ch;
    }
  }
  if (inQuotes) {
    return {
      ok: false,
      issue: {
        code: "FILE_UNPARSABLE",
        severity: "error",
        path: `line ${quoteStartLine}`,
        message: "a quoted field is never closed",
      },
    };
  }
  if (field !== "" || row.length > 0) endRow();
  return { ok: true, rows, delimiter, truncated };
}
