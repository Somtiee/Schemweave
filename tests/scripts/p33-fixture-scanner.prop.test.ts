import { describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { scanContent } from "../../scripts/lib/fixtureScan";

const safeWord = fc.stringMatching(/^[A-Za-z ]{0,12}$/);
const emailArb = fc.tuple(fc.stringMatching(/^[a-z]{3,8}$/), fc.stringMatching(/^[a-z]{3,8}$/)).map(([a, b]) => `${a}@${b}.test`);
const phoneArb = fc.tuple(fc.integer({ min: 100, max: 999 }), fc.integer({ min: 1000000, max: 9999999 })).map(([a, b]) => `${a}-${String(b).slice(0, 3)}-${String(b).slice(3)}`);
const ssnArb = fc.tuple(fc.integer({ min: 100, max: 999 }), fc.integer({ min: 10, max: 99 }), fc.integer({ min: 1000, max: 9999 })).map(([a, b, c]) => `${a}-${b}-${c}`);

// Feature: schemweave-platform, Property 33: The fixture scanner's pattern detection is exact and deterministic
describe("Property 33: fixture scanner detection is exact and deterministic", () => {
  it("is deterministic and finds nothing in text of plain letters", () => {
    fc.assert(
      fc.property(fc.array(safeWord, { maxLength: 6 }), (lines) => {
        const text = lines.join("\n");
        expect(scanContent(text)).toEqual(scanContent(text));
        expect(scanContent(text)).toEqual([]);
      }),
    );
  });

  it("reports an injected email, phone or id exactly when it is not allow-listed", () => {
    fc.assert(
      fc.property(
        fc.array(safeWord, { minLength: 1, maxLength: 4 }),
        fc.oneof(emailArb.map((v) => ({ v, category: "email" as const })), phoneArb.map((v) => ({ v, category: "phone" as const })), ssnArb.map((v) => ({ v, category: "nationalId" as const }))),
        fc.nat(),
        fc.boolean(),
        (lines, injected, at, allow) => {
          const index = at % (lines.length + 1);
          const withValue = [...lines.slice(0, index), `value ${injected.v} end`, ...lines.slice(index)];
          const found = scanContent(withValue.join("\n"), allow ? [injected.v] : []);
          if (allow) expect(found).toEqual([]);
          else expect(found).toEqual([{ line: index + 1, category: injected.category }]);
          expect(JSON.stringify(found)).not.toContain(injected.v);
        },
      ),
    );
  });
});
