import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");
const START = "<!-- tokens:start -->";
const END = "<!-- tokens:end -->";

/** Reads every token declared in the @theme block of globals.css. */
export function readTokens(css: string): Array<[string, string]> {
  const block = /@theme static \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  return [...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]);
}

function table(tokens: Array<[string, string]>): string {
  return ["| Token | Value |", "|---|---|", ...tokens.map(([k, v]) => `| \`${k}\` | \`${v}\` |`)].join("\n");
}

function inline(tokens: Array<[string, string]>): string {
  return tokens.map(([k, v]) => `\`${k}\` \`${v}\``).join(", ") + ".";
}

export function renderTokenSections(css: string): string {
  const all = readTokens(css);
  const color = all.filter(([k]) => k.startsWith("--color-"));
  const dark = color.filter(([k]) => k.endsWith("-dark"));
  const light = color.filter(([k]) => !k.endsWith("-dark"));
  const pick = (prefix: string) => all.filter(([k]) => k.startsWith(prefix));
  return [
    START,
    "## Light theme colors",
    "",
    table(light),
    "",
    "## Dark theme colors",
    "",
    table(dark),
    "",
    "## Radii",
    "",
    inline(pick("--radius-")),
    "",
    "## Spacing",
    "",
    inline(pick("--space-")),
    "",
    "## Typography",
    "",
    inline([...pick("--font-"), ...pick("--text-")]),
    END,
  ].join("\n");
}

function replaceSection(file: string, section: string): void {
  const text = readFileSync(file, "utf8");
  const a = text.indexOf(START);
  const b = text.indexOf(END);
  if (a < 0 || b < 0) throw new Error(`${file} has no token markers`);
  writeFileSync(file, text.slice(0, a) + section + text.slice(b + END.length), "utf8");
}

function main(): number {
  const section = renderTokenSections(readFileSync(path.join(root, "src", "app", "globals.css"), "utf8"));
  replaceSection(path.join(root, "docs", "DESIGN_SYSTEM.md"), section);
  replaceSection(path.join(root, ".kiro", "steering", "design-system.md"), section);
  console.log("Updated token sections in docs/DESIGN_SYSTEM.md and .kiro/steering/design-system.md");
  return 0;
}

if (typeof require !== "undefined" && require.main === module) process.exit(main());
