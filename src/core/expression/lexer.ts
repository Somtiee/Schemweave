import { MAX_IDENTIFIER_LENGTH, MAX_STRING_LITERAL_LENGTH, isValidIsoDate } from "./ast";

export interface ExprError {
  code: "SYNTAX_ERROR" | "LIMIT_EXCEEDED";
  message: string;
  line: number;
  column: number;
  /** Present for LIMIT_EXCEEDED: which limit fired. */
  limit?: "length" | "stringLength" | "depth" | "nesting";
}

export type TokenKind = "string" | "number" | "date" | "ident" | "keyword" | "op" | "punct" | "eof";

export interface Token {
  kind: TokenKind;
  text: string;
  /** Decoded string value, numeric value or ISO date, where applicable. */
  value?: string | number;
  line: number;
  column: number;
}

const KEYWORDS = new Set(["and", "or", "not", "in", "true", "false", "null"]);

export type LexResult = { ok: true; tokens: Token[] } | { ok: false; error: ExprError };

function isLetter(c: string): boolean {
  return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
}
function isDigit(c: string): boolean {
  return c >= "0" && c <= "9";
}

export function lex(input: string): LexResult {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const n = input.length;

  const fail = (message: string, l: number, c: number, code: ExprError["code"] = "SYNTAX_ERROR", limit?: ExprError["limit"]): LexResult => ({
    ok: false,
    error: limit ? { code, message, line: l, column: c, limit } : { code, message, line: l, column: c },
  });

  const advance = (count: number) => {
    for (let k = 0; k < count; k++) {
      if (input[i] === "\n") {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  while (i < n) {
    const ch = input[i] as string;
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance(1);
      continue;
    }
    const startLine = line;
    const startCol = col;

    if (ch === '"') {
      let decoded = "";
      let j = i + 1;
      let closed = false;
      while (j < n) {
        const c = input[j] as string;
        if (c === '"') {
          closed = true;
          break;
        }
        if (c === "\\") {
          const esc = input[j + 1];
          if (esc === undefined) break;
          if (esc === '"' || esc === "\\" || esc === "/") decoded += esc;
          else if (esc === "n") decoded += "\n";
          else if (esc === "r") decoded += "\r";
          else if (esc === "t") decoded += "\t";
          else if (esc === "b") decoded += "\b";
          else if (esc === "f") decoded += "\f";
          else if (esc === "u") {
            const hex = input.slice(j + 2, j + 6);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              return fail("invalid unicode escape in string literal", startLine, startCol);
            }
            decoded += String.fromCharCode(parseInt(hex, 16));
            j += 4;
          } else {
            return fail(`invalid escape sequence "\\${esc}" in string literal`, startLine, startCol);
          }
          j += 2;
        } else if (c.charCodeAt(0) < 0x20) {
          return fail("control character inside string literal", startLine, startCol);
        } else {
          decoded += c;
          j++;
        }
        if (decoded.length > MAX_STRING_LITERAL_LENGTH) {
          return fail(
            `string literal exceeds the limit of ${MAX_STRING_LITERAL_LENGTH} characters`,
            startLine,
            startCol,
            "LIMIT_EXCEEDED",
            "stringLength",
          );
        }
      }
      if (!closed) return fail("unterminated string literal", startLine, startCol);
      const raw = input.slice(i, j + 1);
      tokens.push({ kind: "string", text: raw, value: decoded, line: startLine, column: startCol });
      advance(raw.length);
      continue;
    }

    if (isDigit(ch)) {
      let j = i;
      while (j < n && isDigit(input[j] as string)) j++;
      if (input[j] === "." && j + 1 < n && isDigit(input[j + 1] as string)) {
        j++;
        while (j < n && isDigit(input[j] as string)) j++;
      }
      const raw = input.slice(i, j);
      const value = Number(raw);
      if (!Number.isFinite(value)) return fail("number literal is too large", startLine, startCol);
      tokens.push({ kind: "number", text: raw, value, line: startLine, column: startCol });
      advance(raw.length);
      continue;
    }

    if (ch === "@") {
      const raw = input.slice(i + 1, i + 11);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !isValidIsoDate(raw)) {
        return fail("invalid date literal, expected @YYYY-MM-DD for a valid calendar date", startLine, startCol);
      }
      if (isLetter(input[i + 11] ?? "") || isDigit(input[i + 11] ?? "")) {
        return fail("invalid date literal, expected @YYYY-MM-DD for a valid calendar date", startLine, startCol);
      }
      tokens.push({ kind: "date", text: `@${raw}`, value: raw, line: startLine, column: startCol });
      advance(11);
      continue;
    }

    if (isLetter(ch)) {
      let j = i;
      while (j < n && (isLetter(input[j] as string) || isDigit(input[j] as string))) j++;
      const raw = input.slice(i, j);
      if (raw.length > MAX_IDENTIFIER_LENGTH) {
        return fail(`identifier exceeds ${MAX_IDENTIFIER_LENGTH} characters`, startLine, startCol);
      }
      tokens.push({
        kind: KEYWORDS.has(raw) ? "keyword" : "ident",
        text: raw,
        line: startLine,
        column: startCol,
      });
      advance(raw.length);
      continue;
    }

    const two = input.slice(i, i + 2);
    if (two === "==" || two === "!=" || two === "<=" || two === ">=") {
      tokens.push({ kind: "op", text: two, line: startLine, column: startCol });
      advance(2);
      continue;
    }
    if ("<>+-*/%".includes(ch)) {
      tokens.push({ kind: "op", text: ch, line: startLine, column: startCol });
      advance(1);
      continue;
    }
    if ("()[],.".includes(ch)) {
      tokens.push({ kind: "punct", text: ch, line: startLine, column: startCol });
      advance(1);
      continue;
    }
    if (ch === "=") return fail("assignment is not allowed", startLine, startCol);
    if (ch === ";") return fail("statement separators are not allowed", startLine, startCol);
    return fail(`unexpected character "${ch}"`, startLine, startCol);
  }

  tokens.push({ kind: "eof", text: "", line, column: col });
  return { ok: true, tokens };
}
