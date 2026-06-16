# Modernova — Design System

The **"Terra" journal theme, evolved**: a warm, identity-carrying surface for the
home dashboard, portal, and empty states; a calm near-white **work surface** for
the dense data screens where the operator is in a task. Newsreader (serif) for
display/headings over Hanken Grotesk (sans) for UI/body, terracotta accent,
sage/amber/purple semantic status. All tokens in `src/app/globals.css` (`@theme`)
so the whole app reskins at once.

## Surface tiering (the core of the evolved direction)
- **Work surface** (`--color-work`, near-white warm, no dot grid) — applied to the
  authenticated content area via `.app-main`. Backs pipeline, inbox, reservations,
  calendar, properties, settings, and all tables. Calm where data lives.
- **Paper** (`--color-app`, warm + radial dot grid) — the base canvas; opted back
  into via `.paper-surface` for the home dashboard and empty states, and used by
  the public portal/auth surfaces (the body carries it). The sidebar keeps the
  warm paper + dots as the second neutral layer.

## Color (warm tint; never pure #000/#fff)
| Token | Use |
|---|---|
| `--color-app` | warm paper base (carries the dot grid) — warm surfaces only |
| `--color-work` | calm near-white work surface — dense data screens |
| `--color-sidebar` / `--color-sidebar-*` | warm second neutral layer for nav |
| `--color-surface` | white cards / bubbles / inputs |
| `--color-surface-2` | soft cream — chips, segmented rails, badges |
| `--color-hover` / `--color-selected` | row/control hover, active nav pill |
| `--color-ink` / `--color-muted` / `--color-faint` | text ramp (primary→metadata) — **tuned to clear WCAG AA on white/work** |
| `--color-line` (hairline) / `--color-line-strong` | dividers; borders are 1px hairlines |
| `--color-accent` (terracotta `#b65a36`) | primary interactive + selection + focus + AI only |
| `--color-ink-btn` | dark ink primary button fill (NOT the accent) |
| `--color-income` (sage) / `--color-expense` (loss) | money + outcomes, meaning only |
| `--color-warm` (amber) | "needs you" / paused / internal notes |
| `--color-entity-a` (purple) / `--color-entity-b` (sage) | small dots, never fills |

Accessibility: `--color-muted`/`--color-faint`/`.eyebrow` are darkened so secondary
text clears AA (≥4.5:1) on white and the work surface. Don't lighten them back for
"elegance"; carry hierarchy with size/weight, not sub-AA grays.

## Type (fixed px scale; serif + sans pairing)
- Display/headings: **Newsreader serif**, `-0.01em` tracking. Page title (h1) 22px;
  section 17–21px; the dashboard/insights hero number is the one large display figure.
- Body/UI: **Hanken Grotesk**. Base 15px; table/secondary 13px; meta 12px.
- Section label / eyebrow: 11px / 700 / uppercase / `0.09em` / `--color-faint`.
- Money + counts: `tabular-nums`.

## Components
- **Button:** `.btn` base; `.btn-primary` = dark ink fill + white text;
  `.btn-secondary` = white surface + hairline border. One vocabulary everywhere;
  primary actions are dark ink, not the accent.
- **Card:** `.card` — white, 1px `--color-line`, `--radius` (16px), `--shadow-card`.
- **Status:** `StatusIcon` (tinted glyph) + `Badge` (soft pill) from
  `src/components/status.tsx`, five tones (success/info/warm/expense/neutral). Status
  is never conveyed by color alone — always glyph or label too.
- **Table:** hairline header (small/uppercase/faint), row dividers `--color-line`,
  hover `--color-hover`, no outer box, no zebra; tight padding.
- **Page header:** `<PageHeader eyebrow title meta action />` on every route.
- **Inline edit:** click field → input; commit on blur/Enter, Esc cancels. No modals.
- **Empty state:** dashed hairline, quiet centered copy that teaches the interface.

## Motion
150–250ms, `--ease-out-quint`; color/opacity/transform only, state not decoration.
Screen-enter `terraFade`/`terraSlideIn`; `prefers-reduced-motion` → instant. Radii:
`--radius` 16px (cards), `--radius-sm` 10px (controls).
