import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { scanForSecrets } from "./lib/secretScan";

const root = path.resolve(__dirname, "..");

function walk(dir: string, filter: (f: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, filter, out);
    else if (filter(full)) out.push(full);
  }
  return out;
}

function trackedFiles(): string[] {
  try {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return out.split("\0").filter(Boolean).map((f) => path.join(root, f));
  } catch {
    return [];
  }
}

/** Scans tracked and untracked-but-not-ignored files, the production client bundle and saved logs. Prints file and line only. */
function main(): number {
  const files = new Set<string>(trackedFiles());
  const bundle = path.join(root, ".next", "static");
  if (existsSync(bundle)) for (const f of walk(bundle, (x) => /\.(js|css|map)$/.test(x))) files.add(f);
  for (const f of walk(root, (x) => /\.log$/.test(x) && !x.includes(`${path.sep}node_modules${path.sep}`) && !x.includes(`${path.sep}.next${path.sep}`))) files.add(f);

  let found = 0;
  let scanned = 0;
  for (const file of files) {
    let text: string;
    try {
      if (statSync(file).size > 20 * 1024 * 1024) continue;
      const buffer = readFileSync(file);
      if (buffer.includes(0)) continue;
      text = buffer.toString("utf8");
    } catch {
      continue;
    }
    scanned++;
    for (const m of scanForSecrets(text)) {
      found++;
      console.error(`SECRET_PATTERN ${path.relative(root, file)}:${m.line} (${m.pattern})`);
    }
  }
  console.log(`Secret scan: ${scanned} files scanned, ${found} matches.`);
  return found > 0 ? 1 : 0;
}

if (typeof require !== "undefined" && require.main === module) process.exit(main());
