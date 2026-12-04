/**
 * Geometry of the SCHEMWEAVE mark and wordmark. The React components and the static SVG files
 * (scripts/gen-brand-assets.ts) both read from here so that they cannot drift apart.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MARK_VIEWBOX = "0 0 48 48";
const THREAD = 8;
const POSITIONS = [4, 20, 36];
const GAP = 2.4;

export interface ThreadPiece extends Rect {
  kind: "h" | "v";
}

/** Cuts a bar `[from, to]` around the given crossings, leaving a gap on each side of the thread that passes over. */
function pieces(from: number, to: number, cuts: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let cursor = from;
  for (const c of [...cuts].sort((a, b) => a - b)) {
    const a = c - GAP;
    if (a > cursor) out.push([cursor, a]);
    cursor = c + THREAD + GAP;
  }
  if (to > cursor) out.push([cursor, to]);
  return out;
}

/**
 * A 3 by 3 weave. Horizontal threads are documents, vertical threads are logic. At every crossing one
 * thread passes over the other, alternating, and the thread underneath is cut with a small gap.
 * No stroke is used, so the mark works on any background.
 */
export const MARK_PIECES: ThreadPiece[] = [];
for (const [r, y] of POSITIONS.entries()) {
  const cuts = POSITIONS.filter((_x, c) => (r + c) % 2 === 1).map((x) => x); // vertical over: cut the horizontal thread
  for (const [a, b] of pieces(2, 46, cuts)) MARK_PIECES.push({ kind: "h", x: a, y, width: b - a, height: THREAD });
}
for (const [c, x] of POSITIONS.entries()) {
  const cuts = POSITIONS.filter((_y, r) => (r + c) % 2 === 0); // horizontal over: cut the vertical thread
  for (const [a, b] of pieces(2, 46, cuts)) MARK_PIECES.push({ kind: "v", x, y: a, width: THREAD, height: b - a });
}

/** The node (ink colored): a rule enforced where the weave crosses at its center. */
export const NODE = { cx: 24, cy: 24, r: 4 };
export const WORDMARK_VIEWBOX = "0 0 234 28";
const ADVANCE = 24;

const LETTERS: Record<string, string> = {
  S: "M17 2.5H2.5V12.5H15.5V23.5H1",
  C: "M17 2.5H2.5V23.5H17",
  H: "M2.5 2.5V23.5M15.5 2.5V23.5M2.5 13H15.5",
  E: "M17 2.5H2.5V23.5H17M2.5 13H14",
  M: "M2.5 23.5V2.5L9 12L15.5 2.5V23.5",
  W: "M1.5 2.5L5.5 23.5L9 10L12.5 23.5L16.5 2.5",
  A: "M1.5 23.5L9 2.5L16.5 23.5M4.5 16H13.5",
  V: "M1.5 2.5L9 23.5L16.5 2.5",
};

export interface WordmarkPart {
  /** "lead" letters use the foreground color, "tail" letters use the primary color. */
  tone: "lead" | "tail";
  letter: string;
  /** SVG path data already translated to its position in the wordmark. */
  d: string;
}

function translate(d: string, dx: number, dy: number): string {
  // Paths use absolute commands with H and V, so each coordinate pair or single coordinate is shifted by command.
  return d.replace(/([MLHV])([^MLHV]*)/g, (_m, cmd: string, args: string) => {
    const nums = args.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    if (cmd === "H") return `H${nums[0]! + dx}`;
    if (cmd === "V") return `V${nums[0]! + dy}`;
    const out: number[] = [];
    for (let i = 0; i < nums.length; i += 2) out.push(nums[i]! + dx, nums[i + 1]! + dy);
    return `${cmd}${out.join(" ")}`;
  });
}

const WORD = "SCHEMWEAVE";

export const WORDMARK_PARTS: WordmarkPart[] = [...WORD].map((letter, i) => ({
  tone: i < 5 ? "lead" : "tail",
  letter,
  d: translate(LETTERS[letter] as string, i * ADVANCE, 1),
}));

export const WORDMARK_STROKE = 3;

/** Fixed colors for the static files. Components use theme tokens instead. */
export const BRAND = {
  light: { ink: "#17231e", doc: "#224b3c", logic: "#a8742a", gap: "#f7f8f5" },
  dark: { ink: "#f0f5f0", doc: "#83c49b", logic: "#d8b45f", gap: "#101714" },
};

const r = (rect: Rect, fill: string) => `<rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" fill="${fill}"/>`;

/** Static SVG of the mark. `background` adds a rounded square behind it (used for icons). */
export function markSvg(palette: typeof BRAND.light, options: { background?: string; size?: number; mono?: string } = {}): string {
  const h = options.mono ?? palette.doc;
  const v = options.mono ?? palette.logic;
  const n = options.mono ?? palette.ink;
  const body = [
    ...MARK_PIECES.map((t) => r(t, t.kind === "h" ? h : v)),
    `<circle cx="${NODE.cx}" cy="${NODE.cy}" r="${NODE.r}" fill="${n}"/>`,
  ].join("");
  const size = options.size ?? 48;
  const bg = options.background ? `<rect width="48" height="48" rx="10" fill="${options.background}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEWBOX}" width="${size}" height="${size}" role="img" aria-label="SCHEMWEAVE">${bg}${body}</svg>\n`;
}
/** Static SVG of mark and wordmark side by side. */
export function logoSvg(palette: typeof BRAND.light): string {
  const word = WORDMARK_PARTS.map(
    (p) => `<path d="${p.d}" fill="none" stroke="${p.tone === "lead" ? palette.ink : palette.doc}" stroke-width="${WORDMARK_STROKE}" stroke-linejoin="miter" stroke-linecap="square"/>`,
  ).join("");
  const mark = markSvg(palette).replace(/<svg[^>]*>/, "").replace("</svg>\n", "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 48" width="300" height="48" role="img" aria-label="SCHEMWEAVE"><g>${mark}</g><g transform="translate(58 10)">${word}</g></svg>\n`;
}
