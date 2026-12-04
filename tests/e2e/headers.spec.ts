import { expect, test } from "@playwright/test";

test.describe("security headers", () => {
  test("sends a strict CSP and the fixed security headers", async ({ request }) => {
    const res = await request.get("/");
    expect(res.status()).toBe(200);
    const csp = res.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    const script = csp.split("; ").find((d) => d.startsWith("script-src ")) ?? "";
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(script).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    expect(res.headers()["referrer-policy"]).toBe("no-referrer");
    expect(res.headers()["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=()");
  });

  test("mints a different nonce for every response", async ({ request }) => {
    const a = (await request.get("/")).headers()["content-security-policy"];
    const b = (await request.get("/")).headers()["content-security-policy"];
    expect(a).not.toBe(b);
  });

  test("applies the response nonce to the page's scripts", async ({ request }) => {
    const res = await request.get("/");
    const nonce = /'nonce-([^']+)'/.exec(res.headers()["content-security-policy"] ?? "")?.[1];
    const html = await res.text();
    expect(nonce).toBeTruthy();
    const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1] as string);
    expect(scripts.length).toBeGreaterThan(0);
    for (const attrs of scripts) expect(attrs, attrs).toContain(`nonce="${nonce}"`);
  });

  test("loads nothing from a foreign origin and raises no CSP violation", async ({ page, baseURL }) => {
    const origin = new URL(baseURL as string).origin;
    const foreign: string[] = [];
    const violations: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (!url.startsWith(origin) && !url.startsWith("data:") && !url.startsWith("blob:")) foreign.push(url);
    });
    page.on("console", (msg) => {
      if (/Content Security Policy|Refused to/i.test(msg.text())) violations.push(msg.text());
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.goto("/workspace");
    await page.waitForLoadState("networkidle");
    expect(foreign).toEqual([]);
    expect(violations).toEqual([]);
  });
});
