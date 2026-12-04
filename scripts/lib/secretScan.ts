export interface SecretMatch {
  line: number;
  pattern: string;
}

const PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "aws-access-key", regex: /AKIA[0-9A-Z]{16}/ },
  { name: "secret-key-prefix", regex: /sk-[A-Za-z0-9]{20,}/ },
  { name: "private-key", regex: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "assigned-secret", regex: /(secret|key|token|password)[A-Za-z0-9_]*["']?\s*[:=]\s*["'][A-Za-z0-9_-]{32,}["']/i },
];

/** Returns the line and pattern name of every match. The matched text is never returned. */
export function scanForSecrets(text: string): SecretMatch[] {
  const out: SecretMatch[] = [];
  text.split(/\r?\n/).forEach((content, index) => {
    for (const p of PATTERNS) if (p.regex.test(content)) out.push({ line: index + 1, pattern: p.name });
  });
  return out;
}

export const SECRET_PATTERN_NAMES = PATTERNS.map((p) => p.name);
