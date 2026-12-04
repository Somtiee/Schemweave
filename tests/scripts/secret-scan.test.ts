import { describe, expect, it } from "vitest";
import { SECRET_PATTERN_NAMES, scanForSecrets } from "../../scripts/lib/secretScan";

// Secret-shaped values are assembled at run time so this file contains no literal that matches a pattern.
const awsKey = ["AK", "IA", "ABCDEFGHIJKLMNOP"].join("");
const skKey = ["s", "k-", "A1b2C3d4E5f6G7h8I9j0K1"].join("");
const pem = ["-----BEGIN ", "RSA ", "PRIVATE KEY-----"].join("");
const assigned = `const apiToken = "${"x1y2z3".repeat(6)}";`;

describe("secret scanner", () => {
  it("has four patterns", () => {
    expect(SECRET_PATTERN_NAMES).toHaveLength(4);
  });

  it.each([
    ["aws-access-key", `key ${awsKey}`],
    ["secret-key-prefix", `value ${skKey}`],
    ["private-key", pem],
    ["assigned-secret", assigned],
  ])("detects %s and reports only the line and pattern name", (name, text) => {
    const found = scanForSecrets(`line one\n${text}\nline three`);
    expect(found).toEqual([{ line: 2, pattern: name }]);
    expect(JSON.stringify(found)).not.toContain(awsKey);
    expect(JSON.stringify(found)).not.toContain(skKey);
  });

  it("ignores ordinary text and short values", () => {
    expect(scanForSecrets('const token = "short";\nplain text')).toEqual([]);
  });
});
