import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";

/**
 * Phase 04 fixtures: one procurement scenario spread over five independent documents. Everything is ORIGINAL and
 * SYNTHETIC. The wording was written after the Phase 03 fixtures and does not reuse their sentences, so the rule
 * and schema tests run on documents the engine was not tuned against.
 *
 *   suppliers.xlsx          the supplier master data (a spreadsheet)
 *   purchase-orders.csv     orders that refer to suppliers (a CSV file)
 *   procurement-policy.docx procedures, form lines and approval policy (Word)
 *   spending-authority.pdf  limits and an approval table (PDF)
 *   order-rules.md          further rules, one of them hand-edge-case (Markdown)
 *
 * Two conflicts are planted on purpose: the DOCX and the PDF disagree about the director threshold, and the DOCX
 * and the Markdown file set a minimum and a maximum for the order total that no value can satisfy together.
 */

const OUT = path.resolve(__dirname, "..", "tests", "fixtures", "phase04");
mkdirSync(OUT, { recursive: true });
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function suppliers(): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Suppliers");
  ws.getRow(1).values = ["Supplier id", "Company", "Contact email", "Rating"];
  const rows: Array<[string, string, string, number]> = [
    ["S-1001", "Alder Tooling Ltd", "orders@alder-tooling.example", 5],
    ["S-1002", "Birch Fasteners", "sales@birch-fasteners.example", 4],
    ["S-1003", "Cedar Packaging", "hello@cedar-packaging.example", 3],
    ["S-1004", "Dune Logistics", "desk@dune-logistics.example", 4],
    ["S-1005", "Elm Electronics", "supply@elm-electronics.example", 5],
    ["S-1006", "Fir Chemicals", "team@fir-chemicals.example", 2],
    ["S-1007", "Gale Textiles", "office@gale-textiles.example", 3],
    ["S-1008", "Hazel Plastics", "info@hazel-plastics.example", 4],
    ["S-1009", "Iris Components", "trade@iris-components.example", 5],
    ["S-1010", "Juniper Metals", "buy@juniper-metals.example", 3],
  ];
  rows.forEach((r, i) => (ws.getRow(i + 2).values = r));
  await wb.xlsx.writeFile(path.join(OUT, "suppliers.xlsx"));
}

function orders(): void {
  const lines = [
    "Order number,Supplier reference,Order total,Status,Order date,Approved",
    'PO-5001,S-1001,"$1,250.00",open,2026-02-02,yes',
    'PO-5002,S-1002,"$48,000.00",closed,2026-02-04,yes',
    'PO-5003,S-1003,"$320.50",open,2026-02-09,no',
    'PO-5004,S-1001,"$75,400.00",open,2026-02-11,yes',
    'PO-5005,S-1004,"$129,900.00",closed,2026-02-15,yes',
    'PO-5006,S-1005,"$12,000.00",open,2026-02-18,no',
    'PO-5007,S-1006,"$260,000.00",open,2026-02-21,no',
    'PO-5008,S-1002,"$4,980.00",closed,2026-02-24,yes',
    'PO-5009,S-1007,"$890.00",cancelled,2026-03-01,no',
    'PO-5010,S-1003,"$15,750.00",open,2026-03-03,yes',
  ];
  writeFileSync(path.join(OUT, "purchase-orders.csv"), lines.join("\n") + "\n");
}

async function policyDocx(): Promise<void> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/_rels/document.xml.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  zip.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>`);
  zip.file("word/numbering.xml", `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`);
  const p = (text: string, extra = "") => `<w:p>${extra}<w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
  const heading = (text: string, level = 1) => p(text, `<w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr>`);
  const item = (text: string) => p(text, '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>');
  const body = [
    heading("Procurement Guidelines (synthetic)", 1),
    p("These guidelines describe how the example company buys goods."),
    heading("Placing an order", 2),
    item("Raise the purchase order in the buying tool."),
    item("Obtain the approvals that the order total needs."),
    item("Send the order to the supplier."),
    heading("Approvals", 2),
    p("Purchase orders above 250,000 require finance director approval."),
    p("Purchase orders above 50,000 must be approved by a department head."),
    p("Each purchase order must include a signed quote."),
    p("Orders must be paid within 45 days of delivery."),
    p("Order total must not exceed 90."),
    p("Staff must not approve their own purchase orders."),
    heading("Order form", 2),
    p("Order number: ________________"),
    p("Supplier reference: ________________"),
    p("Order total: ________________"),
  ].join("");
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
  writeFileSync(path.join(OUT, "procurement-policy.docx"), await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

function makePdf(objects: string[]): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  const offsets: number[] = [];
  let length = (parts[0] as Buffer).length;
  objects.forEach((body, i) => {
    offsets.push(length);
    const chunk = Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, "latin1");
    parts.push(chunk);
    length += chunk.length;
  });
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}

function authorityPdf(): void {
  const lines = [
    "BT /F2 18 Tf 72 740 Td (Spending Authority \\(synthetic\\)) Tj ET",
    "BT /F1 11 Tf 72 716 Td (This sheet sets who may commit company money.) Tj ET",
    "BT /F2 14 Tf 72 688 Td (1. Limits by role) Tj ET",
    "BT /F2 11 Tf 72 664 Td (Approver) Tj ET BT /F2 11 Tf 300 664 Td (Order total limit) Tj ET",
    "BT /F1 11 Tf 72 646 Td (Buyer) Tj ET BT /F1 11 Tf 300 646 Td (Up to 5,000) Tj ET",
    "BT /F1 11 Tf 72 628 Td (Department head) Tj ET BT /F1 11 Tf 300 628 Td (Up to 50,000) Tj ET",
    "BT /F1 11 Tf 72 610 Td (Finance director) Tj ET BT /F1 11 Tf 300 610 Td (Up to 250,000) Tj ET",
    "BT /F2 14 Tf 72 580 Td (2. Further rules) Tj ET",
    "BT /F1 11 Tf 72 556 Td (Purchase orders above 100,000 require finance director approval.) Tj ET",
    "BT /F1 11 Tf 72 538 Td (Order total must not exceed 5,000,000.) Tj ET",
    "BT /F1 11 Tf 72 520 Td (Suppliers must be reviewed every 12 months unless the contract says otherwise.) Tj ET",
  ].join("\n");
  const stream = `<< /Length ${Buffer.byteLength(lines, "latin1")} >>\nstream\n${lines}\nendstream`;
  const pdf = makePdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    stream,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ]);
  writeFileSync(path.join(OUT, "spending-authority.pdf"), pdf);
}

function rulesMarkdown(): void {
  const text = [
    "# Order rules (synthetic)",
    "",
    "Notes kept by the purchasing team.",
    "",
    "## Checks",
    "",
    "Order status must be one of open, closed, cancelled.",
    "",
    "Order total must be at least 100.",
    "",
    "Contracts require legal approval.",
    "",
  ].join("\n");
  writeFileSync(path.join(OUT, "order-rules.md"), text);
}

async function main(): Promise<void> {
  await suppliers();
  orders();
  await policyDocx();
  authorityPdf();
  rulesMarkdown();
  console.log(`Wrote phase 04 fixtures to ${OUT}`);
}
void main();
