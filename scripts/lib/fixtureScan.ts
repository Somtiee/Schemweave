export type PatternCategory = "email" | "phone" | "nationalId";

export interface ScanMatch {
  line: number;
  category: PatternCategory;
}

const EMAIL = /[^\s@"',;:<>()[\]{}\\]+@[^\s@"',;:<>()[\]{}\\]+\.[^\s@"',;:<>()[\]{}\\]+/g;
const PHONE = /(?<![\w])\+?\d[\d\-\s().]{5,13}\d(?!\w)/g;
const NATIONAL_ID_SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const NATIONAL_ID_PASSPORT = /\b[A-Z]{1,2}\d{6,9}\b/g;

const digitCount = (s: string) => (s.match(/\d/g) ?? []).length;

function allowed(value: string, allowList: ReadonlySet<string>): boolean {
  return allowList.has(value) || allowList.has(value.trim());
}

/**
 * Finds email, phone and national-id shapes that are not in the allow-list.
 * Returns only the line and category, never the matched text.
 */
export function scanContent(text: string, allowList: readonly string[] = []): ScanMatch[] {
  const allow = new Set(allowList);
  const matches: ScanMatch[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((content, index) => {
    const line = index + 1;
    for (const m of content.matchAll(EMAIL)) {
      if (!allowed(m[0], allow)) matches.push({ line, category: "email" });
    }
    for (const m of content.matchAll(NATIONAL_ID_SSN)) {
      if (!allowed(m[0], allow)) matches.push({ line, category: "nationalId" });
    }
    for (const m of content.matchAll(NATIONAL_ID_PASSPORT)) {
      if (!allowed(m[0], allow)) matches.push({ line, category: "nationalId" });
    }
    for (const m of content.matchAll(PHONE)) {
      const digits = digitCount(m[0]);
      const shown = m[0].trim();
      const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(shown);
      if (digits >= 7 && digits <= 15 && !isIsoDate && !/^\d{3}-\d{2}-\d{4}$/.test(shown) && !allowed(m[0], allow)) {
        matches.push({ line, category: "phone" });
      }
    }
  });
  return matches;
}
