import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

/**
 * Writes the scanned-PDF fixtures for the OCR tests. Each page is a real raster image: Chromium renders synthetic text
 * to a JPEG, and the JPEG is the only content of the page (DCTDecode image XObject). There is no text layer, hidden or
 * visible, so the only way to read these pages is to recognize the pixels.
 *
 *   tests/fixtures/phase08a/ocr/ScannedPolicy.pdf   one scanned page
 *   tests/fixtures/phase08a/ocr/MixedPolicy.pdf     page 1 has a text layer, page 2 is scanned
 *   tests/fixtures/phase08a/ocr/BlurredScan.pdf     one scanned page, blurred and small, to test graceful failure
 *   tests/fixtures/phase08a/ocr/*.jpg               the same page images, for recognition tests outside a browser
 *
 * Run: npx tsx scripts/build-ocr-fixtures.ts
 */

const OUT = path.resolve(__dirname, "..", "tests", "fixtures", "phase08a", "ocr");
const WIDTH = 1240;
const HEIGHT = 1754;

const POLICY_LINES = [
  "Travel Expense Policy (synthetic)",
  "Synthetic example for verification. It describes no real organisation.",
  "All travel claims require manager approval.",
  "Travel claims above 2,000 require finance approval.",
  "The claim amount must be greater than 0.",
  "Each travel claim must include a receipt.",
];

function html(lines: string[], blur = 0): string {
  const body = lines.map((l, i) => `<p style="margin:0 0 28px 0;${i === 0 ? "font-size:44px;font-weight:700" : ""}">${l.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join("");
  return `<!doctype html><html><body style="margin:0;background:#fff"><div style="width:${WIDTH}px;height:${HEIGHT}px;padding:110px 120px;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;font-size:34px;color:#111;filter:blur(${blur}px)">${body}</div></body></html>`;
}

async function render(lines: string[], options: { blur?: number; scale?: number } = {}): Promise<Buffer> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: options.scale ?? 1 });
    await page.setContent(html(lines, options.blur ?? 0));
    return await page.screenshot({ type: "jpeg", quality: 88, fullPage: false });
  } finally {
    await browser.close();
  }
}

/** The pixel size stored in a JPEG's SOF0 or SOF2 marker. */
function jpegSize(jpg: Buffer): { width: number; height: number } {
  let i = 2;
  while (i < jpg.length) {
    if (jpg[i] !== 0xff) throw new Error("not a JPEG marker");
    const marker = jpg[i + 1] as number;
    const length = jpg.readUInt16BE(i + 2);
    if (marker === 0xc0 || marker === 0xc2) return { height: jpg.readUInt16BE(i + 5), width: jpg.readUInt16BE(i + 7) };
    i += 2 + length;
  }
  throw new Error("no frame header");
}

type Page = { kind: "image"; jpg: Buffer } | { kind: "text"; lines: string[] };

/** A minimal PDF: A4 pages, each either one full-page JPEG or Helvetica text. */
function pdf(pages: Page[]): Buffer {
  const objects: Buffer[] = [];
  const add = (body: Buffer | string): number => {
    objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"));
    return objects.length;
  };
  const stream = (dict: string, data: Buffer) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, "latin1"), data, Buffer.from("\nendstream", "latin1")]);
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const pagesId = 2 + pages.length * 3 + 1; // reserved below
  const pageIds: number[] = [];
  for (const p of pages) {
    if (p.kind === "image") {
      const { width, height } = jpegSize(p.jpg);
      const img = add(stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, p.jpg));
      const content = add(stream("", Buffer.from("q 595 0 0 842 0 0 cm /Im0 Do Q", "latin1")));
      pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${content} 0 R >>`));
    } else {
      const text = p.lines.map((l, i) => `BT /F1 ${i === 0 ? 18 : 12} Tf 60 ${780 - i * 28} Td (${l.replace(/[\\()]/g, (c) => `\\${c}`)}) Tj ET`).join("\n");
      const content = add(stream("", Buffer.from(text, "latin1")));
      pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
    }
  }
  // Renumber: the Pages object must have the id the pages point at.
  while (objects.length < pagesId - 1) add("null");
  add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
  const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  const offsets: number[] = [];
  let at = parts[0]!.length;
  objects.forEach((o, i) => {
    offsets.push(at);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), o, Buffer.from("\nendobj\n", "latin1")]);
    parts.push(chunk);
    at += chunk.length;
  });
  const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${at}\n%%EOF\n`, "latin1"));
  return Buffer.concat(parts);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const clear = await render(POLICY_LINES);
  const second = await render(["Travel Policy, page 2 (synthetic)", "Claims above 10,000 require director approval.", "The receipt date must be within 30 days of the trip."]);
  const blurred = await render(POLICY_LINES, { blur: 7, scale: 0.35 });
  writeFileSync(path.join(OUT, "ScannedPolicy.jpg"), clear);
  writeFileSync(path.join(OUT, "MixedPage2.jpg"), second);
  writeFileSync(path.join(OUT, "BlurredScan.jpg"), blurred);
  writeFileSync(path.join(OUT, "ScannedPolicy.pdf"), pdf([{ kind: "image", jpg: clear }]));
  writeFileSync(path.join(OUT, "MixedPolicy.pdf"), pdf([{ kind: "text", lines: ["Travel Policy, page 1 (synthetic)", "Synthetic example for verification. It describes no real organisation.", "All travel claims require manager approval."] }, { kind: "image", jpg: second }]));
  writeFileSync(path.join(OUT, "BlurredScan.pdf"), pdf([{ kind: "image", jpg: blurred }]));
  for (const f of ["ScannedPolicy.pdf", "MixedPolicy.pdf", "BlurredScan.pdf", "ScannedPolicy.jpg", "MixedPage2.jpg", "BlurredScan.jpg"]) console.log(f);
}

void main();
