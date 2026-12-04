import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";

/**
 * Measures the running production build at eight widths on the main routes:
 *   - horizontal page overflow (an element wider than the screen that no scrolling container holds),
 *   - interactive controls smaller than 24 by 24 CSS pixels (WCAG 2.2 target size, inline text links excepted).
 * Writes docs/RESPONSIVE_VERIFICATION.md from the measurements and screenshots of the landing page and workspace.
 *   npx tsx scripts/verify-responsive.ts [baseUrl]
 */
const base = process.argv[2] ?? "http://localhost:3100";
const WIDTHS = [320, 360, 390, 430, 768, 1024, 1440, 1920] as const;
const ROUTES = ["/", "/demo", "/projects/new", "/workspace", "/import", "/explorer", "/schema", "/rules", "/workflow", "/lab", "/studio", "/history", "/guard", "/analytics", "/port", "/publish", "/runtime"];
const shots = path.resolve(__dirname, "..", "docs", "screenshots", "phase08b", "responsive");
mkdirSync(shots, { recursive: true });

interface Result {
  route: string;
  width: number;
  overflow: number;
  wide: string[];
  small: number;
  smallExamples: string[];
}

async function measure(page: Page): Promise<Pick<Result, "overflow" | "wide" | "small" | "smallExamples">> {
  // esbuild (used by tsx) wraps named inner functions in a `__name` helper that does not exist in the page; define it as a no-op.
  await page.evaluate("window.__name = window.__name || ((f) => f)");
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: HTMLElement) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const x = getComputedStyle(p).overflowX;
        if (x === "auto" || x === "scroll" || x === "hidden" || x === "clip") return true;
      }
      return false;
    };
    const name = (el: Element) => `${el.tagName.toLowerCase()}${el.getAttribute("data-testid") ? `[${el.getAttribute("data-testid")}]` : ""}`;
    const wide = [...document.body.querySelectorAll<HTMLElement>("*")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.right > width + 1 && r.width > 0 && getComputedStyle(el).position !== "fixed" && !scrolls(el);
      })
      .slice(0, 4)
      .map((el) => `${name(el)} right=${Math.round(el.getBoundingClientRect().right)}`);
    const controls = [...document.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea, [role="tab"], [role="radio"]')].filter((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || cs.display === "none") return false;
      if (el.matches("a") && cs.display === "inline") return false; // inline text link: exempt in WCAG 2.2
      if (el.closest("[hidden], [aria-hidden='true'], .sr-only")) return false;
      if (el.className && typeof el.className === "string" && /\bsr-only\b/.test(el.className)) return false;
      return r.width < 24 || r.height < 24;
    });
    return { overflow: Math.max(0, document.documentElement.scrollWidth - width), wide, small: controls.length, smallExamples: controls.slice(0, 3).map((el) => `${name(el)} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`) };
  });
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  await page.goto(`${base}/projects/new`);
  await page.getByTestId("demo-build-procurement").click();
  await page.getByTestId("demo-status-procurement").filter({ hasText: "Built:" }).waitFor({ timeout: 240_000 });

  const results: Result[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 700 ? 800 : 900 });
    for (const route of ROUTES) {
      await page.goto(`${base}${route}`, { waitUntil: "load" });
      // The landing hero plays a one-shot animation of about three seconds; measure and photograph it finished.
      await page.waitForTimeout(route === "/" ? 4000 : route === "/workflow" || route === "/runtime" ? 1500 : 600);
      const m = await measure(page);
      results.push({ route, width, ...m });
      if ((route === "/" || route === "/workspace" || route === "/runtime") && [320, 390, 768, 1920].includes(width)) {
        await page.screenshot({ path: path.join(shots, `${route === "/" ? "landing" : route.slice(1)}-${width}.jpg`), type: "jpeg", quality: 72 });
      }
    }
    console.log("done", width);
  }
  await browser.close();

  const failing = results.filter((r) => r.overflow > 1);
  const small = results.filter((r) => r.small > 0);
  const rows = ROUTES.map((route) => {
    const cells = WIDTHS.map((w) => {
      const r = results.find((x) => x.route === route && x.width === w)!;
      return r.overflow > 1 ? `**+${r.overflow}px**` : r.small > 0 ? `ok (${r.small} small)` : "ok";
    });
    return `| \`${route}\` | ${cells.join(" | ")} |`;
  });
  const lines = [
    "# Responsive verification",
    "",
    `Generated by \`scripts/verify-responsive.ts\` on ${new Date().toISOString().slice(0, 10)} against the production build, with the procurement demo loaded. Every cell is a measurement, not a judgement.`,
    "",
    "- **ok** means no horizontal page overflow: no element is wider than the screen outside a scrolling container.",
    "- **+Npx** means the page is N pixels wider than the screen.",
    "- **(n small)** counts interactive controls under 24 by 24 CSS pixels, excluding inline text links, which WCAG 2.2 exempts.",
    "",
    `| Route | ${WIDTHS.map((w) => `${w}px`).join(" | ")} |`,
    `|---|${WIDTHS.map(() => "---").join("|")}|`,
    ...rows,
    "",
    `Pages measured: ${ROUTES.length} routes at ${WIDTHS.length} widths, ${results.length} measurements. Overflowing: ${failing.length}. With controls under 24 px: ${small.length}.`,
    "",
    "## Overflow details",
    failing.length === 0 ? "None." : failing.map((r) => `- \`${r.route}\` at ${r.width}px: ${r.wide.join("; ") || "document wider than the viewport"}`).join("\n"),
    "",
    "## Small controls",
    small.length === 0 ? "None." : small.slice(0, 40).map((r) => `- \`${r.route}\` at ${r.width}px: ${r.smallExamples.join("; ")}`).join("\n"),
    "",
    "Screenshots of the landing page, the workspace overview and the generated application at 320, 390, 768 and 1920 px are in `docs/screenshots/phase08b/responsive/`.",
    "",
  ];
  writeFileSync(path.resolve(__dirname, "..", "docs", "RESPONSIVE_VERIFICATION.md"), lines.join("\n"));
  writeFileSync(path.join(shots, "results.json"), JSON.stringify(results, null, 1));
  console.log(`overflowing: ${failing.length}, with small controls: ${small.length}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
