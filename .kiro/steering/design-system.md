---
inclusion: always
---

# Design system tokens

Source of truth: `src/app/globals.css`. `docs/DESIGN_SYSTEM.md` repeats these values. Never edit the token tables by hand. Change `globals.css`, then run `npm run gen:design-docs`. A unit test compares the token names and values in the two documents and the stylesheet.

The palette is indigo (primary), violet (accent) and emerald (success) on cool, slightly indigo-tinted neutrals. Surfaces are `bg`, `surface` and `surface-2`.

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

## Rules

- Use token-based Tailwind classes (`bg-surface`, `text-fg`, `border-border`, `text-primary`). Do not hard-code colors.
- Text on a background must reach 4.5:1 in both themes. Control borders use `border-strong` (3:1). The focus ring reaches 3:1.
- Every interactive control is reachable by Tab and operable by keyboard. The focus indicator is a 2px outline with a 2px offset.
- With reduced motion enabled, animations and transitions run for 0 ms and end in their final state. Loading and progress indicators use the `motion-exempt` class.
- No horizontal page scrolling from 320 px to 1920 px. Wide tables scroll inside their own container.
- No inline `style` attributes and no `<style>` tags in rendered HTML. The CSP does not allow them. Use classes, SVG attributes and CSS keyframes. Do not use libraries that write style attributes during server rendering.
- Previews of unbuilt features must be labeled as previews. Never invent testimonials, customer logos, statistics or certifications.
