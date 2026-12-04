import {
  BUILTIN_NAMES,
  MAX_AST_DEPTH,
  MAX_EXPRESSION_LENGTH,
  astDepth,
  type BinOp,
  type BuiltinName,
  type Expr,
} from "./ast";
import { lex, type ExprError, type Token } from "./lexer";

export type ParseOutcome = { ok: true; ast: Expr } | { ok: false; error: ExprError };

const FORBIDDEN_NAMES = new Set(["__proto__", "constructor", "prototype"]);
const GLOBAL_NAMES = new Set([
  "globalThis",
  "window",
  "this",
  "self",
  "global",
  "document",
  "process",
  "navigator",
  "localStorage",
  "indexedDB",
  "eval",
  "Function",
  "Object",
  "require",
  "module",
  "import",
]);
const BUILTIN_SET: ReadonlySet<string> = new Set(BUILTIN_NAMES);

/** Syntactic nesting guard: bounds parser recursion for inputs such as 1,000 nested parentheses. */
const MAX_NESTING = 256;

class ParseFailure {
  constructor(readonly error: ExprError) {}
}

class Parser {
  private pos = 0;
  private nesting = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos] as Token;
  }
  private next(): Token {
    const t = this.tokens[this.pos] as Token;
    if (t.kind !== "eof") this.pos++;
    return t;
  }
  private fail(token: Token, message: string): never {
    throw new ParseFailure({ code: "SYNTAX_ERROR", message, line: token.line, column: token.column });
  }
  private isOp(t: Token, ...ops: string[]): boolean {
    return t.kind === "op" && ops.includes(t.text);
  }
  private isKw(t: Token, kw: string): boolean {
    return t.kind === "keyword" && t.text === kw;
  }
  private isPunct(t: Token, p: string): boolean {
    return t.kind === "punct" && t.text === p;
  }
  private enter(token: Token): void {
    this.nesting++;
    if (this.nesting > MAX_NESTING) {
      throw new ParseFailure({
        code: "LIMIT_EXCEEDED",
        message: `expression nesting exceeds the limit of ${MAX_NESTING} levels`,
        line: token.line,
        column: token.column,
        limit: "nesting",
      });
    }
  }
  private leave(): void {
    this.nesting--;
  }

  parseAll(): Expr {
    const first = this.peek();
    if (first.kind === "eof") this.fail({ ...first, line: 1, column: 1 }, "expression is empty");
    const expr = this.parseOr();
    const t = this.peek();
    if (t.kind !== "eof") {
      if (this.isPunct(t, ",")) this.fail(t, "statement separators are not allowed");
      this.fail(t, `unexpected token "${t.text}"`);
    }
    return expr;
  }

  private parseOr(): Expr {
    this.enter(this.peek());
    let left = this.parseAnd();
    while (this.isKw(this.peek(), "or")) {
      this.next();
      const right = this.parseAnd();
      left = { kind: "binary", op: "or", left, right };
    }
    this.leave();
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.isKw(this.peek(), "and")) {
      this.next();
      const right = this.parseNot();
      left = { kind: "binary", op: "and", left, right };
    }
    return left;
  }

  private parseNot(): Expr {
    const t = this.peek();
    if (this.isKw(t, "not")) {
      this.enter(t);
      this.next();
      const operand = this.parseNot();
      this.leave();
      return { kind: "unary", op: "not", operand };
    }
    return this.parseEq();
  }

  private parseEq(): Expr {
    const left = this.parseRel();
    const t = this.peek();
    if (this.isOp(t, "==", "!=")) {
      this.next();
      const right = this.parseRel();
      const after = this.peek();
      if (this.isOp(after, "==", "!=")) this.fail(after, "comparison operators cannot be chained");
      return { kind: "binary", op: t.text as BinOp, left, right };
    }
    return left;
  }

  private parseRel(): Expr {
    const left = this.parseAdd();
    const t = this.peek();
    if (this.isOp(t, "<", "<=", ">", ">=") || this.isKw(t, "in")) {
      this.next();
      const right = this.parseAdd();
      const after = this.peek();
      if (this.isOp(after, "<", "<=", ">", ">=") || this.isKw(after, "in")) {
        this.fail(after, "comparison operators cannot be chained");
      }
      return { kind: "binary", op: t.text as BinOp, left, right };
    }
    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    while (this.isOp(this.peek(), "+", "-")) {
      const op = this.next().text as BinOp;
      const right = this.parseMul();
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseMul(): Expr {
    let left = this.parseUnary();
    while (this.isOp(this.peek(), "*", "/", "%")) {
      const op = this.next().text as BinOp;
      const right = this.parseUnary();
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseUnary(): Expr {
    const t = this.peek();
    if (this.isOp(t, "-")) {
      this.enter(t);
      this.next();
      const operand = this.parseUnary();
      this.leave();
      return { kind: "unary", op: "-", operand };
    }
    return this.parsePrimary();
  }

  private checkName(t: Token): void {
    if (FORBIDDEN_NAMES.has(t.text)) this.fail(t, `the name "${t.text}" is not allowed`);
  }

  private parsePrimary(): Expr {
    const t = this.peek();
    switch (t.kind) {
      case "string":
        this.next();
        return { kind: "string", value: t.value as string };
      case "number":
        this.next();
        return { kind: "number", value: t.value as number };
      case "date":
        this.next();
        return { kind: "date", iso: t.value as string };
      case "keyword": {
        if (t.text === "true" || t.text === "false") {
          this.next();
          return { kind: "boolean", value: t.text === "true" };
        }
        if (t.text === "null") {
          this.next();
          return { kind: "null" };
        }
        return this.fail(t, `unexpected keyword "${t.text}"`);
      }
      case "ident":
        return this.parseIdentifierExpr(t);
      case "punct": {
        if (t.text === "(") {
          this.enter(t);
          this.next();
          const inner = this.parseOr();
          const close = this.peek();
          if (!this.isPunct(close, ")")) this.fail(close.kind === "eof" ? t : close, 'expected ")"');
          this.next();
          this.leave();
          return inner;
        }
        if (t.text === "[") {
          this.enter(t);
          this.next();
          const items: Expr[] = [];
          if (!this.isPunct(this.peek(), "]")) {
            items.push(this.parseOr());
            while (this.isPunct(this.peek(), ",")) {
              this.next();
              items.push(this.parseOr());
            }
          }
          const close = this.peek();
          if (!this.isPunct(close, "]")) this.fail(close.kind === "eof" ? t : close, 'expected "]"');
          this.next();
          this.leave();
          return { kind: "list", items };
        }
        return this.fail(t, `unexpected token "${t.text}"`);
      }
      case "eof":
        return this.fail(t, "unexpected end of expression");
      default:
        return this.fail(t, `unexpected token "${t.text}"`);
    }
  }

  private parseIdentifierExpr(t: Token): Expr {
    this.checkName(t);
    this.next();
    const after = this.peek();

    if (this.isPunct(after, "(")) {
      if (!BUILTIN_SET.has(t.text)) this.fail(t, `unknown function "${t.text}"`);
      this.enter(after);
      this.next();
      const args: Expr[] = [];
      if (!this.isPunct(this.peek(), ")")) {
        args.push(this.parseOr());
        while (this.isPunct(this.peek(), ",")) {
          this.next();
          args.push(this.parseOr());
        }
      }
      const close = this.peek();
      if (!this.isPunct(close, ")")) this.fail(close.kind === "eof" ? after : close, 'expected ")"');
      this.next();
      this.leave();
      return { kind: "call", name: t.text as BuiltinName, args };
    }

    if (GLOBAL_NAMES.has(t.text)) this.fail(t, `reference to global "${t.text}" is not allowed`);

    if (this.isPunct(after, ".")) {
      this.next();
      const member = this.peek();
      if (member.kind !== "ident") this.fail(member.kind === "eof" ? after : member, "expected a field name after \".\"");
      this.checkName(member);
      this.next();
      const further = this.peek();
      if (this.isPunct(further, ".")) this.fail(further, "property chains of more than two identifiers are not allowed");
      return { kind: "field", qualifier: t.text, name: member.text };
    }
    return { kind: "field", name: t.text };
  }
}

/** Parses expression text. Returns exactly one of an AST or an error; never throws. */
export function parseExpression(text: string): ParseOutcome {
  if (typeof text !== "string") {
    return { ok: false, error: { code: "SYNTAX_ERROR", message: "expression must be a string", line: 1, column: 1 } };
  }
  if (text.length > MAX_EXPRESSION_LENGTH) {
    return {
      ok: false,
      error: {
        code: "LIMIT_EXCEEDED",
        message: `expression exceeds the length limit of ${MAX_EXPRESSION_LENGTH} characters`,
        line: 1,
        column: 1,
        limit: "length",
      },
    };
  }
  const lexed = lex(text);
  if (!lexed.ok) return lexed;
  try {
    const ast = new Parser(lexed.tokens).parseAll();
    if (astDepth(ast) > MAX_AST_DEPTH) {
      return {
        ok: false,
        error: {
          code: "LIMIT_EXCEEDED",
          message: `expression exceeds the AST depth limit of ${MAX_AST_DEPTH}`,
          line: 1,
          column: 1,
          limit: "depth",
        },
      };
    }
    return { ok: true, ast };
  } catch (e) {
    if (e instanceof ParseFailure) return { ok: false, error: e.error };
    return {
      ok: false,
      error: { code: "SYNTAX_ERROR", message: "expression could not be parsed", line: 1, column: 1 },
    };
  }
}
