# Design system

SCHEMWEAVE's identity is documents being woven into executable software. The mark is a woven grid: horizontal threads (documents) interlace with vertical threads (logic), with one ink-coloured node where a rule is enforced. Since Phase 08B the palette is a deep forest green for action, a warm brass "thread" for the logic thread of the mark, and a second muted green as the accent, on a warm off-white canvas (light) or a green-black canvas (dark). Success is a separate, brighter green and always comes with an icon or a word, because two greens must never be the only difference between two states. Warning is amber and danger is red. There is no gradient decoration. Surfaces are flat with one-pixel borders and two restrained shadows (`--shadow-sm`, `--shadow-md`).

## Phase 08B additions

- **Fluid display type** (`globals.css`): `.sw-display` (36 px on a 320 px phone to 68 px on wide screens), `.sw-title`, `.sw-lead` and `.sw-eyebrow` (mono, uppercase, accent). Headings use `text-wrap: balance` and body text `text-wrap: pretty`.
- **Tabular numerals** in every table and in any element with the `.tabular` class, so money and counts align.
- **Thread colour** `--color-thread` (`#a8742a` light, `#d8b45f` dark) is a brand and diagram colour. It is not a status colour.
- **Framed product images**: `.sw-frame` is a bordered, lightly shadowed window edge for screenshots and live previews.
- **Scroll reveal**: `.sw-reveal` animates only where `animation-timeline: view()` is supported and motion is allowed. Elsewhere content is simply shown.
- **Accents of generated applications**: `forest` (the new default) joins indigo, teal, rose, amber and slate, so every generated application inherits the brand unless its builder chooses another accent.
- **Contrast**: every pair the tests check (text on `bg`, `surface` and `surface-2`; soft tints; strong borders at 3:1; the focus ring) was computed with a one-off script before the values were written (the script was removed afterwards), and `tests/ui/contrast.test.ts` keeps checking them.

Tokens are defined in `src/app/globals.css` as a Tailwind v4 `@theme` block, with a `.dark` block that maps each color to its dark twin. The tables below are generated from that file by `npm run gen:design-docs`, and `.kiro/steering/design-system.md` carries the same tables. A unit test checks that the two documents and the stylesheet agree.

<!-- tokens:start -->
## Light theme colors

| Token | Value |
|---|---|
| `--color-bg` | `#f7f8f5` |
| `--color-surface` | `#ffffff` |
| `--color-surface-2` | `#eef1ec` |
| `--color-fg` | `#17231e` |
| `--color-muted` | `#55645b` |
| `--color-border` | `#dfe5de` |
| `--color-border-strong` | `#76857b` |
| `--color-primary` | `#224b3c` |
| `--color-primary-fg` | `#ffffff` |
| `--color-primary-soft` | `#e3eee5` |
| `--color-accent` | `#3f6b55` |
| `--color-accent-soft` | `#e6efe8` |
| `--color-success` | `#17653f` |
| `--color-success-soft` | `#d3ecdd` |
| `--color-warning` | `#85470a` |
| `--color-danger` | `#b0261c` |

## Dark theme colors

| Token | Value |
|---|---|
| `--color-bg-dark` | `#101714` |
| `--color-surface-dark` | `#171f1b` |
| `--color-surface-2-dark` | `#202b24` |
| `--color-fg-dark` | `#f0f5f0` |
| `--color-muted-dark` | `#a2b0a6` |
| `--color-border-dark` | `#303d34` |
| `--color-border-strong-dark` | `#6e8076` |
| `--color-primary-dark` | `#83c49b` |
| `--color-primary-fg-dark` | `#101714` |
| `--color-primary-soft-dark` | `#1c2e24` |
| `--color-accent-dark` | `#6fb08c` |
| `--color-accent-soft-dark` | `#1b2a22` |
| `--color-success-dark` | `#5fd08f` |
| `--color-success-soft-dark` | `#143323` |
| `--color-warning-dark` | `#f2b84b` |
| `--color-danger-dark` | `#f28b82` |

## Radii

`--radius-sm` `3px`, `--radius-md` `6px`, `--radius-lg` `10px`.

## Spacing

`--space-1` `4px`, `--space-2` `8px`, `--space-3` `12px`, `--space-4` `16px`, `--space-6` `24px`, `--space-8` `32px`.

## Typography

`--font-sans` `var(--font-geist-sans), system-ui, sans-serif`, `--font-mono` `var(--font-geist-mono), ui-monospace, monospace`, `--text-xs` `12px`, `--text-sm` `14px`, `--text-base` `16px`, `--text-lg` `18.66px`, `--text-xl` `24px`, `--text-2xl` `32px`, `--text-3xl` `44px`, `--text-4xl` `60px`.
<!-- tokens:end -->

## Brand assets

| Asset | Path | Use |
|---|---|---|
| Mark (color) | `public/brand/mark.svg` | Product mark on light or dark backgrounds |
| Logo (mark and wordmark) | `public/brand/logo.svg` | Light backgrounds |
| Logo for dark backgrounds | `public/brand/logo-dark.svg` | Dark backgrounds |
| Mark (single color) | `public/brand/mark-mono.svg` | Stamps and one-color print |
| Favicon | `src/app/icon.svg` | Browser tab, served by Next.js |
| Apple touch icon | `src/app/apple-icon.png` | Home screen, rendered from the mark by `npm run gen:brand` |
| Social image | `public/brand/og.png` | Link previews, rendered by `npm run gen:brand` |

The React components `LogoMark` and `Wordmark` in `src/components/brand` draw the same mark with token colors, so it follows the theme.

## Typography

Geist Sans for interface and headings, Geist Mono for identifiers, expressions and code. Both are bundled by the `geist` package through `next/font/local`, so no request leaves the origin. Headings use tight tracking and a 1.05 line height at display sizes. Body text is 16 px with a 1.55 line height. Identifiers always use the mono face.

## Theme behavior

- Three options: light, dark, system. The selected option is marked with `aria-pressed` and a filled style. System resolves from the operating-system preference and follows changes without a reload.
- `next-themes` applies the class on `<html>` from a nonce-tagged script before first paint. A small script before it removes a stored value that is not one of the three options, so the system option applies.
- The choice is stored in `localStorage` on the device only. If saving fails the theme still applies for the session and the page shows "The theme selection could not be saved."

## Layout system

- **Public site** (`src/app/(site)`): sticky header with anchor navigation, a drawer on small screens, a footer. Content width 1152 px.
- **Workspace** (`src/app/(app)`): top bar with project switcher, breadcrumbs, search and theme control. A collapsible left sidebar from 1024 px. Below 1024 px the sidebar becomes a drawer and a bottom tab bar offers the four most used destinations and a More button. Wide data tables scroll inside their own container and mobile lists reflow into stacked rows.
- **Breakpoints** tested in the browser: 360, 390, 768, 1024, 1440 and 1920 px.

## Component inventory

Primitives (`src/components/ui`): `Button` (primary, secondary, ghost, danger; sm, md, lg, icon), `Card`, `Badge` (neutral, info, accent, success, warning, danger), `Dialog`, `Modal`, `Drawer`, `Input`, `Select`, `Field`, `Table`, `Skeleton`.
Brand (`src/components/brand`): `LogoMark`, `Wordmark`, `Logo`, and the shared geometry used by the static SVG files.
Shell (`src/components/shell`): `ThemeProvider`, `ThemeToggle`, `StorageIndicator`, `StorageErrorBanner`, `ErrorView`.
Workspace (`src/components/workspace`): `WorkspaceProvider`, `AppShell`, `Sidebar` and `NavList`, `Breadcrumbs`, `ProjectSwitcher`, `CommandPalette`, `PageHeader`, `DevelopmentState`, `ModuleShell`, `ProjectGate`, `ProjectManager`, `PublishedList`, `WorkflowDiagram`.
Marketing (`src/components/marketing`): `SiteHeader`, `SiteFooter`, `Section`, `HeroScene`, `ProductPreview`, `SimulationPreview`, `VersionPreview`, `DemoTools` (`ValidatorDemo`, `ExpressionDemo`), `Faq`.
Shared (`src/components/shared`): `StatusBadge`, `NotAvailableControl`, `EmptyState`, `LoadingState`, `ErrorState`, `UntrustedText`, `PreviewLabel`.

## Honesty patterns

- **PreviewLabel** marks anything that illustrates a feature without being it. Real engine panels say "Real engine, preview interface".
- **DevelopmentState** closes every workspace page that belongs to a module. It shows the module's Feature_Matrix status, lists what works today and what is planned, and names the requirement ids.
- **PageHeader** shows "Planned" or "In progress" next to the title for modules that are not finished.
- Disabled controls for unbuilt actions are real `disabled` buttons with a visible explanation, never clickable fakes.
- Statuses on the public site are read from the generated Status_Registry, not typed by hand.

## Motion

Decorative motion is CSS keyframes only (`sw-draw`, `sw-fade-up`, `sw-pop`, `sw-flow`), because the CSP forbids inline style attributes and libraries that write them during server rendering. Every animation ends in its final visual state, so reduced motion (durations forced to 0 ms) renders the finished illustration.

## Screenshots

Real screenshots of the production build are in `docs/screenshots`, captured by `npm run screenshots` (desktop 1440 px in light and dark, mobile 390 px).
## Accessibility rules

- Text reaches at least 4.5:1 contrast in both themes. Control borders reach 3:1. `tests/ui/contrast.test.ts` computes the ratios from the tokens.
- Every control is reachable with Tab and operable by keyboard. The focus indicator is a 2px outline with a 2px offset.
- Dialogs and drawers trap focus, close on Escape, restore focus to the opener and lock page scroll. The command palette is a combobox with a listbox and `aria-activedescendant`.
- Tables have captions and header cells with scope. Status is never conveyed by color alone: every badge carries text.
- With reduced motion enabled, animation and transition durations are 0 ms and animations end in their final state. Loading indicators use the `motion-exempt` class.
- No horizontal page scrolling from 320 px to 1920 px.
- Previews of features that are not built carry a visible "Preview" label. Nothing is presented as working unless the Feature_Matrix says it is.
