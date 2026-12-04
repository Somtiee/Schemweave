/**
 * Writes the source documents of the demo applications (public/demo/<id>/) and of the unseen verification use case
 * (tests/fixtures/phase08/unseen/) from their descriptions. Every file is synthetic. Run with `npm run gen:demo`.
 * The output is deterministic apart from the ZIP timestamps, which are fixed by the writers below.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { DEMOS, type DemoDescription, type DemoFile, type DocBlock } from "../src/lib/demos/catalog";
import { UNSEEN_USE_CASE } from "../tests/fixtures/phase08/unseen-catalog";

const ROOT = path.resolve(__dirname, "..");

const xml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function writeXlsx(file: Extract<DemoFile, { kind: "xlsx" }>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date(Date.UTC(2026, 0, 1));
  wb.modified = new Date(Date.UTC(2026, 0, 1));
  const sheet = wb.addWorksheet(file.sheet);
  for (const row of file.rows) sheet.addRow(row);
  sheet.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function writeCsv(file: Extract<DemoFile, { kind: "csv" }>): Buffer {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return Buffer.from(file.rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n", "utf8");
}

async function writeDocx(blocks: DocBlock[]): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>',
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    "word/_rels/document.xml.rels",
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>',
  );
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  zip.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>`);
  zip.file("word/numbering.xml", `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`);

  const p = (text: string, extra = "") => `<w:p>${extra}<w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
  const body = blocks
    .map((b) => {
      switch (b.type) {
        case "heading":
          return p(b.text, `<w:pPr><w:pStyle w:val="Heading${b.level ?? 1}"/></w:pPr>`);
        case "p":
          return p(b.text);
        case "item":
          return p(b.text, '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>');
        case "table":
          return `<w:tbl>${b.rows.map((r) => `<w:tr>${r.map((c) => `<w:tc>${p(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
      }
    })
    .join("");
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

function makePdf(objects: Array<string | Buffer>): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  const offsets: number[] = [];
  let length = parts[0]!.length;
  objects.forEach((body, i) => {
    offsets.push(length);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"), Buffer.from("\nendobj\n", "latin1")]);
    parts.push(chunk);
    length += chunk.length;
  });
  const xrefOffset = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}

/** One text line per source line; a line starting with "# " is a bold heading. Text is ASCII and escaped for PDF. */
function writePdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const rows = lines.length;
  if (rows > 40) throw new Error(`a demo PDF page holds 40 lines; this one has ${rows}`);
  let y = 760;
  const ops: string[] = [];
  for (const line of lines) {
    const heading = line.startsWith("# ");
    const text = heading ? line.slice(2) : line;
    if (text.length > 96) throw new Error(`a PDF line is longer than 96 characters: ${text.slice(0, 40)}...`);
    ops.push(`BT /${heading ? "F2 14" : "F1 11"} Tf 72 ${y} Td (${esc(text)}) Tj ET`);
    y -= heading ? 26 : 20;
  }
  const content = ops.join("\n");
  const stream = `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`;
  return makePdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    stream,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ]);
}

async function writeFiles(dir: string, files: DemoFile[]): Promise<string[]> {
  mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  for (const f of files) {
    let bytes: Buffer;
    switch (f.kind) {
      case "xlsx":
        bytes = await writeXlsx(f);
        break;
      case "csv":
        bytes = writeCsv(f);
        break;
      case "docx":
        bytes = await writeDocx(f.blocks);
        break;
      case "pdf":
        bytes = writePdf(f.lines);
        break;
    }
    writeFileSync(path.join(dir, f.fileName), bytes);
    written.push(f.fileName);
  }
  return written;
}

async function main(): Promise<void> {
  const demos: DemoDescription[] = DEMOS;
  for (const demo of demos) {
    const names = await writeFiles(path.join(ROOT, "public", "demo", demo.id), demo.files);
    console.log(`public/demo/${demo.id}: ${names.join(", ")}`);
  }
  const unseen = await writeFiles(path.join(ROOT, "tests", "fixtures", "phase08", "unseen"), UNSEEN_USE_CASE.files);
  console.log(`tests/fixtures/phase08/unseen: ${unseen.join(", ")}`);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
