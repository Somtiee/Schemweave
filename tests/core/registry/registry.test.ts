import { describe, expect, it } from "vitest";
import { CODE_REGISTRY } from "../../../src/core/registry/codes";
import { findCode, foundationEntries } from "../../../src/core/registry/covers";

describe("Code_Registry", () => {
  it("has unique (code, kind) pairs", () => {
    const keys = CODE_REGISTRY.map((e) => `${e.code}|${e.kind}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("lists every Foundation code named in Requirement 29.10", () => {
    const foundation = [
      "DUPLICATE_ID", "DANGLING_REFERENCE", "MISSING_PRIMARY_KEY", "INVALID_INITIAL_STATE", "INVALID_EXPRESSION",
      "MISSING_PROVENANCE", "SCHEMA_VIOLATION", "INVALID_JSON", "UNSUPPORTED_NEWER_VERSION", "UNSUPPORTED_OLDER_VERSION",
      "MIGRATION_FAILED", "INVALID_SPEC_VERSION", "SYNTAX_ERROR", "LIMIT_EXCEEDED", "STEP_LIMIT_EXCEEDED",
      "TYPE_MISMATCH", "UNKNOWN_FIELD", "DIVISION_BY_ZERO", "STORAGE_ACCESS_DENIED", "STORAGE_QUOTA_EXCEEDED",
      "STORAGE_SCHEMA_NEWER", "STORAGE_WRITE_FAILED", "PUBLISHED_VERSION_IMMUTABLE", "NO_ENABLED_TRANSITION",
      "ACTION_FAILED", "PACKAGE_TOO_LARGE", "PACKAGE_HASH_MISMATCH", "PACKAGE_RESOURCE_LIMIT_EXCEEDED",
      "UNALLOWED_REAL_DATA_PATTERN", "FIXTURE_UNREADABLE", "KIRO_USAGE_UNVERIFIED_ENTRY", "DUPLICATE_REQUIREMENT_ID",
      "MISSING_TEST_REFERENCE", "FEATURE_MATRIX_UNREADABLE", "INVALID_MATRIX_ROW", "SPEC_MIGRATED",
    ];
    const names = new Set(foundationEntries().map((e) => e.code));
    for (const code of foundation) expect(names.has(code), code).toBe(true);
  });

  it("registers UNKNOWN_ACTION once as validation and once as workflowRejection", () => {
    expect(CODE_REGISTRY.filter((e) => e.code === "UNKNOWN_ACTION").map((e) => e.kind).sort()).toEqual([
      "validation",
      "workflowRejection",
    ]);
    expect(findCode("UNKNOWN_ACTION", "validation")?.owner).toBe("Req 2.8");
    expect(findCode("UNKNOWN_ACTION", "workflowRejection")?.owner).toBe("Req 17.7");
  });

  it("lists the Later codes with phase Later", () => {
    const later = [
      "RULE_APPROVED", "RULE_REJECTED", "FILE_TOO_LARGE", "ARCHIVE_LIMIT_EXCEEDED", "REVISION_UNCHANGED",
      "POLICY_CONFLICT", "SEMANTIC_EXTENSION_ENABLED", "SEMANTIC_EXTENSION_DISABLED", "SEMANTIC_DATA_TRANSMITTED",
      "SEMANTIC_SERVICE_UNAVAILABLE",
    ];
    for (const code of later) {
      const entries = CODE_REGISTRY.filter((e) => e.code === code);
      expect(entries.length, code).toBeGreaterThan(0);
      for (const entry of entries) expect(entry.phase, code).toBe("Later");
    }
  });

  it("marks SPEC_MIGRATED as a Foundation audit code", () => {
    expect(findCode("SPEC_MIGRATED", "audit")?.phase).toBe("Foundation");
  });

  it("gives every validation entry a severity", () => {
    for (const e of CODE_REGISTRY.filter((x) => x.kind === "validation")) expect(e.severity, e.code).toBeDefined();
  });
});
