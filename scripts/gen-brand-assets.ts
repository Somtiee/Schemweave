import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { BRAND, WORDMARK_PARTS, WORDMARK_STROKE, logoSvg, markSvg } from "../src/components/brand/geometry";

const root = path.resolve(__dirname, "..");
const out = (...p: string[]) => path.join(root, ...p);

async function main(): Promise<void> {
  mkdirSync(out("public", "brand"), { recursive: true });
  writeFileSync(out("public", "brand", "mark.svg"), markSvg(BRAND.light, { size: 96 }));
  writeFileSync(out("public", "brand", "mark-mono.svg"), markSvg(BRAND.light, { size: 96, mono: "#17231e" }));
  writeFileSync(out("public", "brand", "logo.svg"), logoSvg(BRAND.light));
  writeFileSync(out("public", "brand", "logo-dark.svg"), logoSvg(BRAND.dark));
  // Favicon: the mark on a dark rounded square so it reads on any browser tab color.
  writeFileSync(out("src", "app", "icon.svg"), markSvg({ ...BRAND.dark, gap: "#101714" }, { background: "#101714", size: 64 }));

  const browser = await chromium.launch();
  try {
    const icon = await browser.newPage({ viewport: { width: 180, height: 180 } });
    const iconMark = markSvg({ ...BRAND.dark, gap: "#101714" }, { background: "#101714", size: 180 });
    await icon.setContent(`<body style="margin:0;background:#101714">${iconMark}</body>`);
    await icon.screenshot({ path: out("src", "app", "apple-icon.png") });

    const font = readFileSync(out("node_modules", "geist", "dist", "fonts", "geist-sans", "Geist-Variable.woff2")).toString("base64");
    const word = WORDMARK_PARTS.map(
      (p) => `<path d="${p.d}" fill="none" stroke="${p.tone === "lead" ? "#f0f5f0" : "#83c49b"}" stroke-width="${WORDMARK_STROKE}" stroke-linecap="square"/>`,
    ).join("");
    const mark = markSvg({ ...BRAND.dark, gap: "#101714" }, { size: 96 });
    const og = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await og.setContent(`<!doctype html><html><head><style>
      @font-face{font-family:G;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}
      body{margin:0;width:1200px;height:630px;background:#101714;color:#f0f5f0;font-family:G,sans-serif;position:relative;overflow:hidden}
      .grid{position:absolute;inset:0;background-image:linear-gradient(to right,#303d34 1px,transparent 1px),linear-gradient(to bottom,#303d34 1px,transparent 1px);background-size:48px 48px;opacity:.55}
      .c{position:absolute;left:80px;top:80px;right:80px}
      .brand{display:flex;align-items:center;gap:20px}
      h1{font-size:76px;line-height:1.04;letter-spacing:-.03em;margin:90px 0 0;font-weight:640;max-width:980px}
      p{font-size:28px;color:#a2b0a6;margin:28px 0 0}
      b{color:#83c49b;font-weight:640}
    </style></head><body><div class="grid"></div><div class="c">
      <div class="brand">${mark}<svg viewBox="0 0 234 28" width="351" height="42">${word}</svg></div>
      <h1>From scattered documents to <b>connected software.</b></h1>
      <p>Weave your documents into software.</p></div></body></html>`);
    await og.screenshot({ path: out("public", "brand", "og.png") });
  } finally {
    await browser.close();
  }
  console.log("Wrote brand assets: public/brand/*.svg, public/brand/og.png, src/app/icon.svg, src/app/apple-icon.png");
}

void main();
