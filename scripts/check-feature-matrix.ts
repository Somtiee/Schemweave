import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CODES } from "../src/core/registry/codes";
import type { ValidationIssue } from "../src/core/weavespec/validate";
import { buildRegistry, checkMatrix, parseMatrix, renderRegistryModule } from "./lib/featureMatrix";

const root = path.resolve(__dirname, "..");

export interface CheckOptions {
  matrixPath?: string;
  registryPath?: string;
}

export interface CheckOutcome {
  exitCode: 0 | 1;
  issues: ValidationIssue[];
}

/** Never modifies the matrix. Exit code 1 on any issue. */
export function runMatrixCheck(options: CheckOptions = {}): CheckOutcome {
  const matrixPath = options.matrixPath ?? path.join(root, "docs", "FEATURE_MATRIX.md");
  const registryPath = options.registryPath ?? path.join(root, "src", "lib", "status-registry.generated.ts");

  if (!existsSync(matrixPath)) {
    return {
      exitCode: 1,
      issues: [{ code: CODES.FEATURE_MATRIX_UNREADABLE, severity: "error", path: matrixPath, message: "the Feature_Matrix file does not exist" }],
    };
  }
  let markdown: string;
  try {
    markdown = readFileSync(matrixPath, "utf8");
  } catch {
    return {
      exitCode: 1,
      issues: [{ code: CODES.FEATURE_MATRIX_UNREADABLE, severity: "error", path: matrixPath, message: "the Feature_Matrix file could not be read" }],
    };
  }

  const parsed = parseMatrix(markdown);
  const issues = checkMatrix(parsed.rows);
  if (!parsed.headerFound) {
    issues.push({ code: CODES.INVALID_MATRIX_ROW, severity: "error", path: matrixPath, message: "no table with a Requirement_ID header was found" });
  }
  if (issues.length === 0) {
    const expected = renderRegistryModule(buildRegistry(parsed.rows));
    let actual: string | null = null;
    try {
      actual = readFileSync(registryPath, "utf8");
    } catch {
      actual = null;
    }
    if (actual === null || actual.replace(/\r\n/g, "\n") !== expected) {
      issues.push({
        code: CODES.INVALID_MATRIX_ROW,
        severity: "error",
        path: registryPath,
        message: "generated Status_Registry is out of date",
      });
    }
  }
  return { exitCode: issues.length > 0 ? 1 : 0, issues };
}

function main(): number {
  const outcome = runMatrixCheck();
  for (const i of outcome.issues) console.error(`${i.code} (${i.severity}) ${i.path}: ${i.message}`);
  if (outcome.exitCode === 0) console.log("Feature_Matrix check passed.");
  return outcome.exitCode;
}

if (typeof require !== "undefined" && require.main === module) process.exit(main());
