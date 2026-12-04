import { analyseTable, type RawCell } from "./analyse";
import { buildJson, parseJsonText } from "./json";
import { classifyLines, type SourceLine } from "./lines";
import { parseCsv } from "./csv";
import { detectFile } from "./detect";
import { convertDocx, readHtml } from "./docx";
import { readPdf, PdfCancelled } from "./pdf";
import { buildPdf } from "./pdfModel";
import { MAX_BLOCKS, MAX_FILE_BYTES } from "./limits";
import { readWorkbook } from "./xlsx";
import { readLegacyWorkbook } from "./xls";
import { readDoc } from "./doc";
import { buildText } from "./text";
import { sha256Hex } from "../weavespec/hash";
import {
  FUSION_SCHEMA,
  type EngineOptions,
  type FusionBlock,
  type FusionDocument,
  type FusionFileType,
  type FusionIssue,
  type FusionStats,
  type FusionTable,
  type ImportOutcome,
} from "./types";

/**
 * The import engine. Detects the file type, runs the matching parser, and returns a normalized document or
 * a list of issues. It never throws. It never returns raw library error messages, because those can quote
 * document content; only codes and fixed sentences leave this module.
 */

type Fail = { ok: false; issues: FusionIssue[] };
const failure = (code: string, severity: FusionIssue["severity"], path: string, message: string): Fail => ({
  ok: false,
  issues: [{ code, severity, path, message }],
});

const cancelledOutcome = (path: string): Fail =>
  failure("IMPORT_CANCELLED", "info", path, "processing was cancelled; nothing was stored");

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

interface Ctx {
  blocks: FusionBlock[];
  issues: FusionIssue[];
  tables: FusionTable[];
  tableSeq: number;
  blockSeq: number;
  fileName: string;
  pages?: number;
  sheets?: number;
  lines?: number;
  truncated: boolean;
  scannedPages?: number[];
}

export async function importFile(fileName: string, bytes: Uint8Array, options: EngineOptions = {}): Promise<ImportOutcome> {
  const stop = () => options.signal?.aborted === true;
  const progress = (stage: "detect" | "archive" | "parse" | "normalize" | "done", fraction: number) =>
    options.onProgress?.({ stage, fraction });

  if (bytes.byteLength > MAX_FILE_BYTES) {
    return failure("FILE_TOO_LARGE", "error", fileName, "the file is larger than 25 MB");
  }
  progress("detect", 0.05);
  const detected = detectFile(fileName, bytes);
  if (!detected.ok) return failure(detected.code, "error", fileName, detected.message);
  if (stop()) return cancelledOutcome(fileName);

  const ctx: Ctx = {
    blocks: [],
    issues: [],
    tables: [],
    tableSeq: 0,
    blockSeq: 0,
    fileName,
    truncated: false,
  };
  const makeId = () => `b${++ctx.blockSeq}`;
  const nextTableId = () => `t${++ctx.tableSeq}`;
  progress("archive", 0.15);

  let parsed: Fail | null = null;
  try {
    parsed = await parseByType(detected.type, bytes, ctx, { makeId, nextTableId, stop, progress });
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (e instanceof PdfCancelled || stop()) return cancelledOutcome(fileName);
    if (name === "PasswordException") return failure("FILE_ENCRYPTED", "error", fileName, "the PDF is password protected");
    if (name === "InvalidPDFException" || name === "MissingPDFException" || name === "UnexpectedResponseException") {
      return failure("CORRUPTED_DOCUMENT", "error", fileName, "the PDF structure is damaged and cannot be read");
    }
    return failure("CORRUPTED_DOCUMENT", "error", fileName, "the file could not be read; it may be damaged");
  }
  if (parsed) return parsed;
  if (stop()) return cancelledOutcome(fileName);

  progress("normalize", 0.9);
  if (ctx.blocks.length > MAX_BLOCKS) {
    ctx.blocks = ctx.blocks.slice(0, MAX_BLOCKS);
    ctx.truncated = true;
    ctx.issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", path: fileName, message: `only the first ${MAX_BLOCKS} blocks were kept` });
  }
  if (ctx.blocks.length === 0 && !ctx.issues.some((i) => i.code === "SCANNED_PDF")) {
    ctx.issues.push({ code: "EMPTY_DOCUMENT", severity: "warning", path: fileName, message: "no content could be extracted from this file" });
  }

  const stats = countStats(ctx);
  const contentHash = await sha256Hex(bytes);
  const structureFingerprint = await sha256Hex(JSON.stringify(shapeOf(ctx.blocks)));
  const document: FusionDocument = {
    schema: FUSION_SCHEMA,
    fileName,
    fileType: detected.type,
    byteSize: bytes.byteLength,
    contentHash,
    structureFingerprint,
    blocks: ctx.blocks,
    issues: ctx.issues,
    stats,
    truncated: ctx.truncated,
    ...(ctx.scannedPages && ctx.scannedPages.length > 0 ? { scannedPages: ctx.scannedPages } : {}),
  };
  progress("done", 1);
  return { ok: true, document };
}

interface Hooks {
  makeId: () => string;
  nextTableId: () => string;
  stop: () => boolean;
  progress: (stage: "parse", fraction: number) => void;
}

function addTable(ctx: Ctx, table: FusionTable, hooks: Hooks): void {
  ctx.tables.push(table);
  ctx.blocks.push({ kind: "table", id: hooks.makeId(), table, source: table.source });
}

async function parseByType(type: FusionFileType, bytes: Uint8Array, ctx: Ctx, hooks: Hooks): Promise<Fail | null> {
  const path = ctx.fileName;
  hooks.progress("parse", 0.3);

  switch (type) {
    case "csv": {
      const parsedCsv = parseCsv(decodeText(bytes));
      if (!parsedCsv.ok) return { ok: false, issues: [parsedCsv.issue] };
      if (parsedCsv.truncated) ctx.issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", path, message: "the file is longer than the line limit; the rest was not read" });
      const rows: Array<Array<RawCell | null>> = parsedCsv.rows.map((r) => r.map((c) => ({ raw: c === "" ? null : c })));
      if (rows.length === 0) return null;
      const built = analyseTable({ rows, title: path, kind: "csv", idPrefix: hooks.nextTableId(), issuePath: path });
      ctx.issues.push(...built.issues);
      if (built.table.rows.length > 0 || built.table.columns.length > 0) addTable(ctx, built.table, hooks);
      return null;
    }

    case "txt":
    case "md": {
      const built = buildText(decodeText(bytes), type, path, hooks.makeId);
      ctx.issues.push(...built.issues);
      ctx.lines = built.lines;
      ctx.truncated = ctx.truncated || built.truncated;
      for (const block of built.blocks) ctx.blocks.push(block);
      for (const t of built.tables) ctx.tables.push(t);
      return null;
    }

    case "json": {
      const json = parseJsonText(decodeText(bytes));
      if (!json.ok) return { ok: false, issues: [{ ...json.issue, path: `${path} ${json.issue.path}` }] };
      const built = buildJson(json.value, hooks.makeId);
      ctx.issues.push(...built.issues);
      for (const block of built.blocks) ctx.blocks.push(block);
      for (const t of built.tables) ctx.tables.push(t);
      return null;
    }

    case "xlsx": {
      const read = await readWorkbook(bytes, hooks.stop);
      ctx.sheets = read.sheets.length;
      if (read.truncated) {
        ctx.truncated = true;
        ctx.issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", path, message: "a row, column or cell limit was reached; some sheet content is missing" });
      }
      let anyRows = false;
      read.sheets.forEach((sheet, index) => {
        const built = analyseTable({
          rows: sheet.rows,
          title: sheet.hidden ? `${sheet.name} (hidden)` : sheet.name,
          kind: "sheet",
          sheetName: sheet.name,
          idPrefix: hooks.nextTableId(),
          issuePath: `sheet:${sheet.name}`,
        });
        ctx.issues.push(...built.issues);
        if (built.table.rows.length > 0) {
          anyRows = true;
          addTable(ctx, built.table, hooks);
        }
        hooks.progress("parse", 0.3 + (0.6 * (index + 1)) / Math.max(read.sheets.length, 1));
      });
      void anyRows;
      return null;
    }

    case "xls": {
      let read;
      try {
        read = readLegacyWorkbook(bytes, hooks.stop);
      } catch (e) {
        if (e instanceof Error && e.message === "cancelled") throw e;
        return { ok: false, issues: [{ code: "CORRUPTED_DOCUMENT", severity: "error", path, message: "the Excel 97-2003 workbook could not be read; it may be damaged, encrypted or not a workbook" }] };
      }
      ctx.sheets = read.sheets.length;
      if (read.truncated) {
        ctx.truncated = true;
        ctx.issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", path, message: "a row, column or cell limit was reached; some sheet content is missing" });
      }
      read.sheets.forEach((sheet, index) => {
        const built = analyseTable({ rows: sheet.rows, title: sheet.hidden ? `${sheet.name} (hidden)` : sheet.name, kind: "sheet", sheetName: sheet.name, idPrefix: hooks.nextTableId(), issuePath: `sheet:${sheet.name}` });
        ctx.issues.push(...built.issues);
        if (built.table.rows.length > 0) addTable(ctx, built.table, hooks);
        hooks.progress("parse", 0.3 + (0.6 * (index + 1)) / Math.max(read.sheets.length, 1));
      });
      return null;
    }

    case "doc": {
      const read = readDoc(bytes);
      if (!read.ok) return { ok: false, issues: [{ code: read.code, severity: "error", path, message: read.message }] };
      const pending: SourceLine[] = [];
      let section = "";
      const flush = () => {
        if (pending.length > 0) for (const b of classifyLines(pending.splice(0, pending.length), hooks.makeId)) ctx.blocks.push(b);
      };
      for (const seg of read.segments) {
        if (seg.kind === "line") {
          if (section === "") section = seg.para.text.slice(0, 80);
          pending.push({ text: seg.para.text, source: { kind: "doc", paragraph: seg.para.paragraph, section } });
          continue;
        }
        flush();
        const rows: Array<Array<RawCell | null>> = seg.table.rows.map((r) => r.map((c) => ({ raw: c === "" ? null : c })));
        if (rows.length === 0) continue;
        const built = analyseTable({ rows, title: `Table in section "${section.slice(0, 60)}"`, kind: "csv", idPrefix: hooks.nextTableId(), issuePath: `doc paragraph ${seg.table.paragraph}` });
        built.table.source = { kind: "doc", paragraph: seg.table.paragraph, section };
        ctx.issues.push(...built.issues);
        addTable(ctx, built.table, hooks);
      }
      flush();
      for (const w of read.warnings) ctx.issues.push({ code: "UNSUPPORTED_LAYOUT", severity: "warning", path, message: w });
      ctx.issues.push({ code: "UNSUPPORTED_LAYOUT", severity: "info", path, message: "Word 97-2003 text and tables were read; headings, lists, images and formatting are not interpreted in this format" });
      return null;
    }

    case "docx": {
      const docx = await convertDocx(bytes);
      const html = readHtml(docx.html);
      const pending: SourceLine[] = [];
      const flush = () => {
        if (pending.length > 0) for (const b of classifyLines(pending.splice(0, pending.length), hooks.makeId)) ctx.blocks.push(b);
      };
      for (const seg of html.segments) {
        if (seg.kind === "line") {
          pending.push(seg.line);
          continue;
        }
        flush();
        const rows: Array<Array<RawCell | null>> = seg.rows.map((r) => r.map((c) => ({ raw: c === "" ? null : c })));
        if (rows.length === 0) continue;
        const built = analyseTable({
          rows,
          title: `Table in section "${seg.section.slice(0, 60)}"`,
          kind: "csv",
          idPrefix: hooks.nextTableId(),
          issuePath: `docx paragraph ${seg.paragraph}`,
        });
        built.table.source = { kind: "docx", paragraph: seg.paragraph, section: seg.section };
        ctx.issues.push(...built.issues);
        addTable(ctx, built.table, hooks);
      }
      flush();
      ctx.lines = html.paragraphs;
      // Mammoth's own warnings name element types, never content. They are grouped and counted.
      const grouped = new Map<string, number>();
      for (const m of docx.messages) grouped.set(m.message, (grouped.get(m.message) ?? 0) + 1);
      for (const [message, count] of grouped) {
        ctx.issues.push({ code: "UNSUPPORTED_LAYOUT", severity: "warning", path, message: `layout not interpreted: ${message.slice(0, 160)}`, count });
      }
      if (html.images > 0) {
        ctx.issues.push({ code: "UNSUPPORTED_LAYOUT", severity: "info", path, message: `${html.images} image(s) were not extracted`, count: html.images });
      }
      return null;
    }

    case "pdf": {
      const read = await readPdf(bytes, hooks.stop);
      ctx.pages = read.pageCount;
      if (read.truncated) {
        ctx.truncated = true;
        ctx.issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", path, message: `only the first ${read.pages.length} pages were read` });
      }
      const built = buildPdf(read.pages, path, hooks.makeId, hooks.nextTableId);
      ctx.issues.push(...built.issues);
      for (const block of built.blocks) ctx.blocks.push(block);
      for (const t of built.tables) ctx.tables.push(t);
      ctx.scannedPages = built.scannedPages;
      return null;
    }
  }
}

function countStats(ctx: Ctx): FusionStats {
  let rows = 0;
  let statements = 0;
  let fields = 0;
  let procedures = 0;
  for (const b of ctx.blocks) {
    if (b.kind === "table") rows += b.table.rows.length;
    if (b.kind === "statement") statements++;
    if (b.kind === "field") fields++;
    if (b.kind === "procedure") procedures++;
  }
  const stats: FusionStats = {
    blocks: ctx.blocks.length,
    tables: ctx.tables.length,
    rows,
    statements,
    fields,
    procedures,
  };
  if (ctx.pages !== undefined) stats.pages = ctx.pages;
  if (ctx.sheets !== undefined) stats.sheets = ctx.sheets;
  if (ctx.lines !== undefined) stats.lines = ctx.lines;
  return stats;
}

/** The shape of a document without its content: block kinds and table headers. Used for revision comparison. */
function shapeOf(blocks: FusionBlock[]): unknown[] {
  return blocks.map((b) =>
    b.kind === "table" ? ["table", b.table.columns.map((c) => `${c.name}:${c.type}`)] : [b.kind],
  );
}
