import { describe, expect, it } from "vitest";
import { ACCENT_PALETTES, SURFACES, contrast } from "../../../src/core/app/themes";
import { ACCENTS } from "../../../src/core/weavespec/schema";

describe("accent palettes meet WCAG AA in both themes", () => {
  for (const accent of ACCENTS) {
    for (const mode of ["light", "dark"] as const) {
      it(`${accent}, ${mode}`, () => {
        const p = ACCENT_PALETTES[accent][mode];
        expect(contrast(p.primary, SURFACES[mode]), "accent text on the surface").toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.primaryFg, p.primary), "text on an accent button").toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.primary, p.soft), "accent text on its tint").toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
