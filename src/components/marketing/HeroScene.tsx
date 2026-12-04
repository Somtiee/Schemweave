import { cn } from "@/lib/utils";

/**
 * The signature illustration: four kinds of document converge into a schema, a source-linked rule becomes a workflow,
 * and the workflow becomes an application. It is a conceptual drawing with made-up shapes, not a screenshot, and the
 * page says so. It plays once (CSS keyframes that end in the finished state) and never loops, so it costs no battery.
 * With reduced motion it renders finished. The captions below the drawing are real text so they stay readable on a phone.
 */

const DOCS = [
  { tag: "XLSX", y: 6, dot: "fill-primary" },
  { tag: "CSV", y: 98, dot: "fill-accent" },
  { tag: "PDF", y: 190, dot: "fill-thread" },
  { tag: "DOCX", y: 282, dot: "fill-fg" },
] as const;
const DELAYS = ["sw-d1", "sw-d2", "sw-d3", "sw-d4", "sw-d5", "sw-d6", "sw-d7"] as const;

function Doc({ y, tag, dot, delay }: { y: number; tag: string; dot: string; delay: string }) {
  return (
    <g className={cn("sw-pop", delay)}>
      <rect x={1} y={y} width={106} height={76} rx={6} className="fill-surface stroke-border-strong" strokeWidth={1.25} />
      <circle cx={16} cy={y + 17} r={4} className={dot} />
      <text x={26} y={y + 21} className="fill-fg font-mono text-[11px] font-medium">
        {tag}
      </text>
      {[0, 1, 2].map((i) => (
        <rect key={i} x={12} y={y + 34 + i * 12} width={i === 2 ? 40 : 82} height={5} rx={2.5} className="fill-border" />
      ))}
    </g>
  );
}

function Node({ x, y, w, label, delay, tone = "plain" }: { x: number; y: number; w: number; label: string; delay: string; tone?: "plain" | "rule" }) {
  return (
    <g className={cn("sw-pop", delay)}>
      <rect x={x} y={y} width={w} height={34} rx={6} className={cn("stroke-border-strong", tone === "rule" ? "fill-primary-soft" : "fill-surface")} strokeWidth={1.25} />
      <text x={x + w / 2} y={y + 21.5} textAnchor="middle" className="fill-fg font-mono text-[10.5px]">
        {label}
      </text>
    </g>
  );
}

export function HeroScene({ className }: { className?: string }) {
  const threads = [
    { d: "M108 44 C134 44 130 150 156 150", tone: "stroke-primary" },
    { d: "M108 136 C134 136 130 168 156 168", tone: "stroke-accent" },
    { d: "M108 228 C134 228 130 186 156 186", tone: "stroke-thread" },
    { d: "M108 320 C134 320 130 204 156 204", tone: "stroke-fg" },
  ];
  return (
    <figure className={className} data-testid="hero-scene">
      <svg viewBox="0 0 640 372" className="h-auto w-full" aria-hidden="true" focusable="false">
        {DOCS.map((d, i) => (
          <Doc key={d.tag} y={d.y} tag={d.tag} dot={d.dot} delay={DELAYS[i] as string} />
        ))}
        {threads.map((t, i) => (
          <path key={i} d={t.d} fill="none" strokeWidth={3} strokeLinecap="round" className={cn("sw-thread", t.tone, DELAYS[Math.min(i + 1, 6)])} />
        ))}

        {/* The schema: one entity with typed fields, one marked as a key. */}
        <g className="sw-pop sw-d5">
          <rect x={156} y={96} width={124} height={176} rx={8} className="fill-surface stroke-border-strong" strokeWidth={1.25} />
          <path d="M156 128 H280" className="stroke-border" strokeWidth={1} />
          <text x={168} y={117} className="fill-fg font-mono text-[10.5px] font-medium">
            PurchaseRequest
          </text>
          {["id", "amount", "supplier", "status"].map((f, i) => (
            <g key={f}>
              <text x={168} y={152 + i * 30} className="fill-muted font-mono text-[10.5px]">
                {f}
              </text>
              <rect x={226} y={142 + i * 30} width={42} height={14} rx={3} className="fill-surface-2" />
              {i === 0 ? <circle cx={217} cy={149 + i * 30} r={3} className="fill-thread" /> : null}
            </g>
          ))}
        </g>

        {/* The rule, linked to the sentence in the policy it came from. */}
        <g className="sw-pop sw-d6">
          <rect x={150} y={292} width={136} height={50} rx={6} className="fill-primary-soft stroke-primary" strokeWidth={1.25} />
          <text x={162} y={313} className="fill-primary font-mono text-[10.5px] font-medium">
            amount &gt; 500000
          </text>
          <text x={162} y={330} className="fill-muted font-mono text-[9.5px]">
            policy.pdf, section 2
          </text>
        </g>
        <path d="M218 272 V292" className="sw-thread stroke-thread sw-d6" strokeWidth={2} fill="none" strokeLinecap="round" />

        {/* The workflow the rule decides. */}
        <path d="M280 184 H312" className="sw-thread stroke-border-strong sw-d6" strokeWidth={2} fill="none" strokeLinecap="round" />
        <Node x={312} y={30} w={92} label="Submit" delay="sw-d6" />
        <path d="M358 64 V92" className="stroke-border-strong" strokeWidth={1.5} fill="none" />
        <g className="sw-pop sw-d6">
          <path d="M358 92 L398 128 L358 164 L318 128 Z" className="fill-primary-soft stroke-primary" strokeWidth={1.25} />
          <text x={358} y={131} textAnchor="middle" className="fill-primary font-mono text-[10px] font-medium">
            amount?
          </text>
        </g>
        <path d="M358 164 V204" className="stroke-border-strong" strokeWidth={1.5} fill="none" />
        <Node x={312} y={204} w={92} label="Finance" delay="sw-d7" />
        <path d="M358 238 V262" className="stroke-border-strong" strokeWidth={1.5} fill="none" />
        <Node x={312} y={262} w={92} label="Director" delay="sw-d7" tone="rule" />
        <path d="M358 296 V316" className="stroke-border-strong" strokeWidth={1.5} fill="none" />
        <Node x={312} y={316} w={92} label="Approved" delay="sw-d7" />

        {/* The application the workflow produces. */}
        <path d="M404 184 H440" className="sw-thread stroke-primary sw-d7" strokeWidth={2.5} fill="none" strokeLinecap="round" />
        <g className="sw-pop sw-d7">
          <rect x={440} y={18} width={198} height={336} rx={10} className="fill-surface stroke-border-strong" strokeWidth={1.25} />
          <path d="M440 46 H638" className="stroke-border" strokeWidth={1} />
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={454 + i * 11} cy={32} r={3} className="fill-border-strong" />
          ))}
          <rect x={440} y={46} width={50} height={308} className="fill-surface-2" />
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={450} y={62 + i * 20} width={30} height={5} rx={2.5} className={i === 1 ? "fill-primary" : "fill-border-strong"} />
          ))}
          <rect x={502} y={60} width={64} height={46} rx={5} className="fill-surface stroke-border" strokeWidth={1} />
          <rect x={574} y={60} width={52} height={46} rx={5} className="fill-surface stroke-border" strokeWidth={1} />
          <rect x={510} y={70} width={26} height={12} rx={2} className="fill-fg" />
          <rect x={582} y={70} width={20} height={12} rx={2} className="fill-fg" />
          <rect x={510} y={90} width={40} height={4} rx={2} className="fill-border-strong" />
          <rect x={582} y={90} width={30} height={4} rx={2} className="fill-border-strong" />
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <rect x={502} y={124 + i * 34} width={124} height={26} rx={4} className={i === 2 ? "fill-primary-soft stroke-primary" : "fill-surface stroke-border"} strokeWidth={1} />
              <rect x={510} y={134 + i * 34} width={44} height={5} rx={2.5} className="fill-border-strong" />
              <rect x={590} y={131 + i * 34} width={28} height={12} rx={6} className={i === 2 ? "fill-thread" : "fill-surface-2"} />
            </g>
          ))}
        </g>
      </svg>
      <figcaption>
        <ol className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4" aria-label="What the drawing shows">
          {[
            ["1", "Documents in"],
            ["2", "Schema and rules, with sources"],
            ["3", "A workflow that follows the rules"],
            ["4", "An application that runs it"],
          ].map(([n, t], i) => (
            <li key={n} className={cn("sw-fade-up flex items-baseline gap-2 text-muted", DELAYS[i + 3])}>
              <span className="font-mono text-xs text-accent">{n}</span>
              {t}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted">A conceptual drawing with synthetic names, not a screenshot. The next section shows the real product.</p>
      </figcaption>
    </figure>
  );
}
