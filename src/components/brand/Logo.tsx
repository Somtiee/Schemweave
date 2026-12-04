import { cn } from "@/lib/utils";
import {
  MARK_PIECES,
  MARK_VIEWBOX,
  NODE,
  WORDMARK_PARTS,
  WORDMARK_STROKE,
  WORDMARK_VIEWBOX,
} from "./geometry";

/** The woven mark. Colors follow the theme. The gaps are real gaps, so it works on any surface. */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox={MARK_VIEWBOX}
      className={cn("h-8 w-8 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {MARK_PIECES.map((p) => (
        <rect key={`${p.kind}${p.x}-${p.y}`} x={p.x} y={p.y} width={p.width} height={p.height} className={p.kind === "h" ? "fill-primary" : "fill-thread"} />
      ))}
      <circle cx={NODE.cx} cy={NODE.cy} r={NODE.r} className="fill-fg" />
    </svg>
  );
}
/** The wordmark drawn as paths: SCHEM in the foreground color, WEAVE in the primary color. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox={WORDMARK_VIEWBOX} className={cn("h-3.5 w-auto shrink-0", className)} aria-hidden="true" focusable="false">
      {WORDMARK_PARTS.map((p, i) => (
        <path
          key={`${p.letter}${i}`}
          d={p.d}
          fill="none"
          strokeWidth={WORDMARK_STROKE}
          strokeLinejoin="miter"
          strokeLinecap="square"
          className={p.tone === "lead" ? "stroke-fg" : "stroke-primary"}
        />
      ))}
    </svg>
  );
}

/** Mark and wordmark with an accessible name. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <Wordmark />
      <span className="sr-only">SCHEMWEAVE</span>
    </span>
  );
}
