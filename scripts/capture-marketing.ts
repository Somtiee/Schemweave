import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";

/**
 * Captures the real product screenshots the landing page shows (public/marketing). It builds the five demo
 * applications in a fresh browser profile, so every image is the running product on synthetic data, never a mock-up.
 *   npx tsx scripts/capture-marketing.ts [baseUrl]
 */
const base = process.argv[2] ?? "http://localhost:3100";
const out = path.resolve(__dirname, "..", "public", "marketing");
mkdirSync(out, { recursive: true });
const tmp = path.resolve(__dirname, "..", "docs", "screenshots", "phase08b", "marketing-source");
mkdirSync(tmp, { recursive: true });

async function shot(page: Page, name: string) {
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(out, `${name}.jpg`), type: "jpeg", quality: 74 });
  console.log("saved", name);
}
/** The picture is of the graph, not of the toolbars above it: a 16:10 clip that starts at the canvas, whatever the scroll position. */
async function captureCanvas(page: Page, name: string) {
  // The stylesheet smooth-scrolls when motion is allowed, so a scroll never settles for the screenshot. Reduced motion turns that off.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(1500);
  // The whole graph is eleven columns wide, so fitting it makes the nodes unreadable. Zoom in with the canvas's own control.
  for (let i = 0; i < 5; i++) {
    await page.locator(".react-flow__controls-zoomin").click();
    await page.waitForTimeout(350);
  }
  await page.waitForTimeout(600);
  const box = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="flow-canvas"]')!.getBoundingClientRect();
    return { left: Math.round(r.x), top: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
  });
  // The window is tall enough to show the whole canvas. Take the plain screenshot, then crop it: the graph library is never "stable" for an element screenshot.
  await page.screenshot({ path: path.join(tmp, "workflow-fullpage.jpg"), type: "jpeg", quality: 55, fullPage: true });
  console.log("canvas box", JSON.stringify(box));
  const full = await page.screenshot({ type: "png" });
  const { default: sharp } = await import("sharp");
  if (box.top < 0 || box.top > 1400) throw new Error(`canvas is outside the window: ${JSON.stringify(box)}`);
  const height = Math.min(box.height, 1500 - box.top);
  await sharp(full).extract({ left: box.left, top: box.top, width: Math.min(box.width, 1440 - box.left), height }).jpeg({ quality: 78 }).toFile(path.join(out, `${name}.jpg`));
  console.log("saved", name);
}
async function build(page: Page, id: string) {
  await page.goto(`${base}/projects/new`);
  await page.getByTestId(`demo-build-${id}`).click();
  await page.getByTestId(`demo-status-${id}`).filter({ hasText: "Built:" }).waitFor({ timeout: 240_000 });
}

(async () => {
  const browser = await chromium.launch();
  // The workflow picture needs the canvas on screen, which is below the first 900 px; a tall window shows it without scrolling.
  const context = await browser.newContext({ viewport: { width: 1440, height: process.env.ONLY === "workflow" ? 1500 : 900 }, colorScheme: "light" });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  await page.goto(`${base}/`);
  await page.evaluate(() => localStorage.setItem("theme", "light"));

  const storiesOnly = process.env.ONLY === "stories" || process.env.ONLY === "workflow";
  if (storiesOnly) await build(page, "procurement");
  if (process.env.ONLY === "workflow") {
    await page.goto(`${base}/workflow`);
    await page.getByTestId("flow-node").first().waitFor();
    await captureCanvas(page, "showcase-workflow");
    await browser.close();
    return;
  }
  for (const id of storiesOnly ? [] : ["inventory", "leave", "transcripts", "assets", "procurement"]) {
    await build(page, id);
    await page.goto(`${base}/runtime`);
    await page.getByTestId("app-runtime").waitFor();
    // The first records page shows tables, filters and real rows, which says more than the overview tiles.
    await page.getByTestId("app-nav").getByRole("link").nth(1).click();
    await page.getByTestId("app-main").getByRole("heading").first().waitFor();
    await shot(page, `usecase-${id}`);
  }

  // The remaining screens are the procurement project, which was built last and is the active one.
  await page.goto(`${base}/publish`);
  await page.getByTestId("publish-summary").fill("Policy v1");
  await page.getByTestId("publish").click();
  await page.getByTestId("publish-message").filter({ hasText: "Published version 1" }).waitFor();
  await page.getByTestId("activate").first().click();
  await page.getByTestId("active-badge").waitFor();

  if (!storiesOnly) {
  await page.goto(`${base}/explorer`);
  await shot(page, "showcase-explorer");
  await page.goto(`${base}/schema`);
  await shot(page, "showcase-schema");
  await page.goto(`${base}/workflow`);
  await page.getByTestId("flow-node").first().waitFor();
  await page.waitForTimeout(1500);
  await captureCanvas(page, "showcase-workflow");
  await page.goto(`${base}/studio`);
  await shot(page, "showcase-studio");
  await page.goto(`${base}/lab`);
  await shot(page, "showcase-lab");
  await page.goto(`${base}/history`);
  await page.getByRole("tab", { name: "Versions and rollback" }).click();
  await shot(page, "showcase-history");
  }

  await page.goto(`${base}/import`);
  await shot(page, "story-documents");
  await page.goto(`${base}/trace`);
  await shot(page, "story-trace");
  await page.goto(`${base}/history`);
  await page.getByRole("tab", { name: "Merge" }).click();
  await shot(page, "story-sync");
  await page.goto(`${base}/studio`);
  await page.getByRole("tab", { name: "Page layout" }).click();
  await page.getByTestId("layout-seed").click();
  await shot(page, "story-studio");

  await browser.close();
  copyFileSync(path.join(out, "showcase-workflow.jpg"), path.join(tmp, "showcase-workflow.jpg"));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
