import type { AppConfig } from "../weavespec/schema";

/**
 * Accent palettes for generated applications. Every pair is checked for WCAG AA contrast in
 * tests/core/phase06/themes.test.ts: the accent on the surface, the text on the accent, and the accent on its soft tint.
 */
export type Accent = NonNullable<AppConfig["accent"]>;
export interface Palette {
  primary: string;
  primaryFg: string;
  soft: string;
}

export const SURFACES = { light: "#ffffff", dark: "#171f1b" } as const;

export const ACCENT_PALETTES: Readonly<Record<Accent, { light: Palette; dark: Palette }>> = {
  forest: { light: { primary: "#224b3c", primaryFg: "#ffffff", soft: "#e3eee5" }, dark: { primary: "#83c49b", primaryFg: "#101714", soft: "#1c2e24" } },
  indigo: { light: { primary: "#4f46e5", primaryFg: "#ffffff", soft: "#eef2ff" }, dark: { primary: "#818cf8", primaryFg: "#0b0b14", soft: "#1c1b3d" } },
  teal: { light: { primary: "#0f766e", primaryFg: "#ffffff", soft: "#ccfbf1" }, dark: { primary: "#2dd4bf", primaryFg: "#0b0b14", soft: "#0f2f2c" } },
  rose: { light: { primary: "#be123c", primaryFg: "#ffffff", soft: "#ffe4e6" }, dark: { primary: "#fb7185", primaryFg: "#0b0b14", soft: "#3a1420" } },
  amber: { light: { primary: "#92400e", primaryFg: "#ffffff", soft: "#fef3c7" }, dark: { primary: "#fbbf24", primaryFg: "#0b0b14", soft: "#3a2a0a" } },
  slate: { light: { primary: "#334155", primaryFg: "#ffffff", soft: "#e2e8f0" }, dark: { primary: "#cbd5e1", primaryFg: "#0b0b14", soft: "#1e293b" } },
};

export const ACCENT_LABEL: Readonly<Record<Accent, string>> = { forest: "Forest", indigo: "Indigo", teal: "Teal", rose: "Rose", amber: "Amber", slate: "Slate" };

/** The CSS custom properties to set on the application root for an accent. */
export function accentVars(accent: Accent | undefined, dark: boolean): Record<string, string> {
  const p = ACCENT_PALETTES[accent ?? "forest"][dark ? "dark" : "light"];
  return { "--color-primary": p.primary, "--color-primary-fg": p.primaryFg, "--color-primary-soft": p.soft };
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2 contrast ratio of two colors written #rrggbb. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
