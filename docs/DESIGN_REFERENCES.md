# Design references

This records what was actually examined for the Phase 08B redesign, and what was not. No template was purchased, and no template asset, layout, logo or source was copied.

## What was inspected

| Reference | How it was reached | What it gave |
|---|---|---|
| Framer template **getRelay** (listing page) | Fetched with the web tool, 2026-11-30 | The text of the listing: a dark workflow SaaS template whose signature is an animated workflow builder, a hero product dashboard and a how-it-works walkthrough |
| getRelay live preview (`getrelay.framer.website`) | Fetched with the web tool | The page's full text and order: hero with a product dashboard, a four-step "describe, review, connect, run" walkthrough, a before/after comparison of manual work against the product, a workflow builder section, capabilities in mixed-size blocks, templates, integrations, pricing, FAQ |
| Framer template **Replr** (listing page) | Fetched with the web tool | A calm light canvas with one confident accent, dark presentation-style product visuals, a design-system page that documents colours, text styles and components |
| Replr live preview (`replr.framer.website`) | Fetched with the web tool | The page's text: a hero, capabilities, core features, a blog strip, customer results |

## What this does not cover

- The fetch returns text, not rendering. **Typography, spacing, hero composition, motion, section transitions and mobile layouts of these templates were not observed.** Nothing in SCHEMWEAVE's type scale, spacing or animation is derived from them.
- The other Framer templates (Scalable, Convert, Pretty, the marketplace index) and the product references (Linear, Figma, Notion, Airtable, Vercel, React Flow) and technical references (Devpost, Kiro, Next.js, shadcn/ui, Motion, Playwright, WCAG quick reference) were **not opened** in this phase. The WCAG 2.2 target-size and contrast criteria applied here come from the project's existing accessibility tests, not from a fresh reading of the quick reference.

## What was taken from what was read

Ideas about structure, not appearance:

- **A product visual that is the product.** Relay's signature is a working workflow graph, and Replr leads with a dashboard. SCHEMWEAVE shows real screenshots of itself, and says so.
- **Before and after.** Relay contrasts the manual process with the product. SCHEMWEAVE's equivalent is one purchase request under two versions of a policy (`VersionPreview`, `RouteComparator`).
- **One accent, calm canvas.** Replr's description of a light canvas with a single accent informed the choice of a warm off-white canvas with one deep green.
- **A design-system document.** Replr ships one; `docs/DESIGN_SYSTEM.md` is updated for the same purpose.

Deliberately not taken: dark-only presentation, pricing tiers and plans, customer logos, testimonials and statistics. SCHEMWEAVE has none of these and the landing test fails if they appear.

## Fonts and assets

- Geist Sans and Geist Mono, from the `geist` package (SIL Open Font License), bundled with no network request. Two typefaces only.
- Icons from `lucide-react` (ISC). The logo, hero drawing and every diagram are original SVG in this repository.
- Screenshots in `public/marketing` are of the running application on synthetic data, made by `scripts/capture-marketing.ts`.
