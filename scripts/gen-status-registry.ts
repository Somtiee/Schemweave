import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildRegistry, checkMatrix, parseMatrix, renderRegistryModule } from "./lib/featureMatrix";

const root = path.resolve(__dirname, "..");

function main(): number {
  const matrixPath = path.join(root, "docs", "FEATURE_MATRIX.md");
  const outPath = path.join(root, "src", "lib", "status-registry.generated.ts");
  let markdown: string;
  try {
    markdown = readFileSync(matrixPath, "utf8");
  } catch {
    console.error("FEATURE_MATRIX_UNREADABLE docs/FEATURE_MATRIX.md could not be read");
    return 1;
  }
  const parsed = parseMatrix(markdown);
  const issues = checkMatrix(parsed.rows);
  if (!parsed.headerFound || issues.length > 0) {
    for (const i of issues) console.error(`${i.code} ${i.path} ${i.message}`);
    if (!parsed.headerFound) console.error("INVALID_MATRIX_ROW docs/FEATURE_MATRIX.md has no table with a Requirement_ID header");
    return 1;
  }
  writeFileSync(outPath, renderRegistryModule(buildRegistry(parsed.rows)), "utf8");
  console.log(`Wrote src/lib/status-registry.generated.ts (${parsed.rows.length} rows)`);
  return 0;
}

if (typeof require !== "undefined" && require.main === module) process.exit(main());
