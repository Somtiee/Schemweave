import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8");

function token(name: string): string {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(css);
  if (!m) throw new Error(`token --${name} not found`);
  return m[1] as string;
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const THEMES = {
  light: (n: string) => token(`color-${n}`),
  dark: (n: string) => token(`color-${n}-dark`),
} as const;

describe("WCAG contrast of design tokens", () => {
  it("computes known reference ratios", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });

  for (const [theme, get] of Object.entries(THEMES)) {
    describe(`${theme} theme`, () => {
      it.each(["fg", "muted", "primary", "accent", "danger", "success", "warning"])("renders %s text on the background and on surfaces at least 4.5:1", (name) => {
        for (const surface of ["bg", "surface", "surface-2"]) expect(contrast(get(name), get(surface)), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      });

      it.each(["primary", "accent", "success"])("renders %s text on its soft background at least 4.5:1", (name) => {
        expect(contrast(get(name), get(`${name}-soft`))).toBeGreaterThanOrEqual(4.5);
      });

      it("keeps control borders (border-strong) at least 3:1 against surfaces", () => {
        expect(contrast(get("border-strong"), get("surface"))).toBeGreaterThanOrEqual(3);
        expect(contrast(get("border-strong"), get("bg"))).toBeGreaterThanOrEqual(3);
      });

      it("renders button text on the primary color at least 4.5:1", () => {
        expect(contrast(get("primary-fg"), get("primary"))).toBeGreaterThanOrEqual(4.5);
      });

      it("keeps the focus ring (primary) at least 3:1 against the background", () => {
        expect(contrast(get("primary"), get("bg"))).toBeGreaterThanOrEqual(3);
      });
    });
  }

  it("maps every light token to a dark twin in the .dark block", () => {
    const dark = /\.dark\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    for (const name of ["bg", "surface", "surface-2", "fg", "primary", "primary-fg", "primary-soft", "accent", "accent-soft", "muted", "border", "border-strong", "danger", "success", "success-soft", "warning"]) {
      expect(dark).toContain(`--color-${name}: var(--color-${name}-dark);`);
    }
  });
});
