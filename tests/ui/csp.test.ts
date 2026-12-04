import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS, buildCsp, generateNonce } from "@/lib/csp";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("buildCsp", () => {
  const prod = buildCsp("abc123", false);

  it("keeps unsafe-inline and unsafe-eval out of production script-src and includes the nonce", () => {
    const script = directive(prod, "script-src");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(script).toContain("'nonce-abc123'");
    expect(script).toContain("'strict-dynamic'");
  });

  it("restricts defaults, framing and other sources", () => {
    expect(prod).toContain("default-src 'self'");
    expect(prod).toContain("frame-ancestors 'none'");
    expect(prod).toContain("object-src 'none'");
    expect(prod).toContain("base-uri 'self'");
    expect(directive(prod, "worker-src")).toBe("worker-src 'self'");
    expect(prod).toContain("form-action 'self'");
    expect(directive(prod, "style-src")).not.toContain("'unsafe-inline'");
    expect(prod).not.toMatch(/https?:\/\//);
  });

  it("adds only unsafe-eval to script-src in development", () => {
    const dev = buildCsp("abc123", true);
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(dev.replace(" 'unsafe-eval'", "")).toBe(prod);
  });

  it("differs between two nonces only in the nonce", () => {
    const a = buildCsp("AAAA", false);
    const b = buildCsp("BBBB", false);
    expect(a).not.toBe(b);
    expect(a.replaceAll("AAAA", "N")).toBe(b.replaceAll("BBBB", "N"));
  });

  it("mints a fresh 16-byte base64 nonce each time", () => {
    const a = generateNonce();
    const b = generateNonce();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });

  it("defines the fixed security headers", () => {
    expect(SECURITY_HEADERS["X-Content-Type-Options"]).toBe("nosniff");
    expect(SECURITY_HEADERS["Referrer-Policy"]).toBe("no-referrer");
    expect(SECURITY_HEADERS["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=()");
  });
});
