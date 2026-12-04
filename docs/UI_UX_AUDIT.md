# UI and UX audit (before Phase 08B)

Made from real screenshots of the production build before any redesign work, in `docs/screenshots/phase08b/before/` (27 images, 1440 by 900, plus 390 by 844 on phones). Each finding below was seen in those images.

## Landing page (`landing-light-top.jpg`, `landing-light-full.jpg`)

- The headline runs to four lines of very large type, and the last two words are set apart in indigo, so the eye lands on "Your next application" before it knows what the product is.
- The hero art is three small document cards and two thin lines, and the application it leads to is out of frame. At 1440 wide, about half the hero is empty grid.
- The sections repeat one pattern, a heading over a grid of equal bordered cards (eight modules, three differentiators, five use cases, seven formats), so nothing has more weight than anything else.
- Colour is indigo on a cool grey, with violet and emerald chips: the default look of generic SaaS, with no tie to documents or business software.
- The copy said OCR "is not built" and that `.xls` and `.doc` are unsupported. Phase 08A made both untrue.
- Use cases were text cards with no picture of the application.

## Workspace overview (`workspace-light.jpg`)

- Every "next step" carried the same filled check icon and a "partly built" badge, whatever the project's state, so the list said nothing about what to do next.
- Eight statistic tiles of equal weight led the page, including counts that were zero.
- The sidebar had nine groups of one to three items, and the group "Logic" held one link.

## Workflow designer (`workflow-light.jpg`)

- About twenty controls (undo, redo, arrange, node kind, add, inspect, and twelve palette buttons) filled the screen above the graph. The canvas started below the fold at 900 px, and the graph itself was not visible in the screenshot.
- Every node type looked the same.

## Generated application (`runtime-procurement-light.jpg`, `-mobile.jpg`)

- The overview showed entity names as written in the code (`DepartmentBudget records`) and four tiles reading "0".
- The accent was indigo for every generated application, whatever the business.
- The permanent role-simulation notice is correct and required, but it was a heavy bar of the same weight as the content.

## Documents, schema, rules, lab, studio, history, validation (`*-light.jpg`)

- Consistent but unremarkable: a page title, a paragraph, tabs, then forms and tables. The shared `PageHeader` and "Development state" card were identical on every route.
- Technical content (field types, keys, constraints) was readable, which is worth keeping.

## Things the audit found that were good and were kept

- Clear grouped navigation with a collapsible sidebar, a command palette, a project switcher and breadcrumbs.
- Honest status labels and previews labelled as previews.
- Keyboard and screen-reader support, and no horizontal scroll at the sizes tested in earlier phases.

## What this phase changed in response

See `docs/PHASE_08B_COMPLETION.md`. Findings not addressed are listed there as known limitations.
