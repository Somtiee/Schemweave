import mammoth from "mammoth";
import type { SourceLine } from "./lines";

/**
 * DOCX. Mammoth converts the document to a small HTML subset (headings, paragraphs, lists, tables). This module
 * reads that HTML as TEXT ONLY: nothing is rendered, no attribute is followed, no script or style runs. Images
 * are not read at all; mammoth is given an image handler that returns nothing.
 */

export interface DocxRead {
  html: string;
  messages: Array<{ type: string; message: string }>;
}

export async function convertDocx(bytes: Uint8Array): Promise<DocxRead> {
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  // Node reads `buffer`, the browser build reads `arrayBuffer`. Passing both selects the right one in each.
  const input = { buffer: bytes, arrayBuffer } as never;
  const result = await mammoth.convertToHtml(input, {
    convertImage: mammoth.images.imgElement(async () => ({ src: "" })),
  });
  return { html: result.value, messages: result.messages.map((m) => ({ type: m.type, message: m.message })) };
}

export type DocxSegment =
  | { kind: "line"; line: SourceLine }
  | { kind: "table"; rows: string[][]; paragraph: number; section: string };

export interface HtmlRead {
  segments: DocxSegment[];
  images: number;
  paragraphs: number;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x")) return String.fromCodePoint(Math.min(parseInt(body.slice(2), 16), 0x10ffff));
    if (body.startsWith("#")) return String.fromCodePoint(Math.min(Number(body.slice(1)), 0x10ffff));
    return ENTITY[body] ?? whole;
  });
}

const HEADING = /^h([1-6])$/;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;

/**
 * Reads the mammoth HTML subset into ordered segments. Paragraph numbers count the paragraph-level elements
 * mammoth produced, in order, including empty ones. Each list item becomes a numbered line when its list is
 * ordered, so the classifier can group the steps of a procedure.
 */
export function readHtml(html: string): HtmlRead {
  const segments: DocxSegment[] = [];
  let paragraph = 0;
  let section = "";
  let images = 0;
  let inTable = 0;
  let rows: string[][] = [];
  let row: string[] | null = null;
  let cell: string | null = null;
  let tableStart = 0;
  let tableSection = "";
  let block: { heading?: number; numbered?: number } | null = null;
  let buffer = "";
  const lists: Array<{ ordered: boolean; count: number }> = [];

  const text = (raw: string) => {
    const t = decodeEntities(raw);
    if (inTable > 0 && cell !== null) cell += t;
    else if (block) buffer += t;
  };

  let last = 0;
  TAG.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TAG.exec(html)) !== null) {
    text(html.slice(last, m.index));
    last = TAG.lastIndex;
    const closing = m[1] === "/";
    const name = (m[2] ?? "").toLowerCase();
    const heading = HEADING.exec(name);

    if (name === "img" && !closing) {
      images++;
      continue;
    }
    if (name === "br" && !closing) {
      if (inTable > 0 && cell !== null) cell += " ";
      else if (block) buffer += " ";
      continue;
    }
    if (name === "table") {
      if (!closing) {
        if (inTable === 0) {
          rows = [];
          tableStart = paragraph;
          tableSection = section;
        }
        inTable++;
      } else {
        inTable--;
        if (inTable === 0) {
          segments.push({ kind: "table", rows, paragraph: tableStart, section: tableSection });
          rows = [];
        }
      }
      continue;
    }
    if (inTable > 0) {
      if (name === "tr") {
        if (!closing) row = [];
        else if (row) {
          rows.push(row);
          row = null;
        }
      } else if (name === "td" || name === "th") {
        if (!closing) cell = "";
        else if (cell !== null) {
          row?.push(cell.replace(/\s+/g, " ").trim());
          cell = null;
        }
      }
      continue;
    }
    if (name === "ol" || name === "ul") {
      if (!closing) lists.push({ ordered: name === "ol", count: 0 });
      else lists.pop();
      continue;
    }
    if (name === "p" || name === "li" || heading) {
      if (!closing) {
        const numbered = name === "li" && lists.length > 0 ? lists[lists.length - 1] : undefined;
        if (numbered?.ordered) numbered.count++;
        block = {
          ...(heading ? { heading: Number(heading[1]) } : {}),
          ...(numbered?.ordered ? { numbered: numbered.count } : {}),
        };
        buffer = "";
      } else if (block) {
        paragraph++;
        const value = buffer.replace(/\s+/g, " ").trim();
        if (block.heading !== undefined) {
          section = value;
          if (value !== "") {
            segments.push({
              kind: "line",
              line: { text: value, heading: block.heading, source: { kind: "docx", paragraph, section: value } },
            });
          }
        } else if (value !== "") {
          const shown = block.numbered !== undefined ? `${block.numbered}. ${value}` : value;
          segments.push({ kind: "line", line: { text: shown, source: { kind: "docx", paragraph, section } } });
        }
        block = null;
        buffer = "";
      }
      continue;
    }
    // Any other tag (strong, em, a, span...) carries text only.
  }
  text(html.slice(last));
  return { segments, images, paragraphs: paragraph };
}
