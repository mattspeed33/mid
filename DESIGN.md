# Modernova — Design System

Attio-aligned product UI. Tokens in `src/app/globals.css` (`@theme`), one font
(Inter), tables as the hero, quiet chrome.

## Color (OKLCH, hue ~250 cool tint; never pure #000/#fff)
| Token | Use |
|---|---|
| `--color-app` | content background (barely-tinted near-white) |
| `--color-sidebar` / `--color-sidebar-*` | dark second neutral layer for nav |
| `--color-surface` | subtle lift (panels, hovered rows) |
| `--color-hover` | row/control hover |
| `--color-selected` | selected row / active state tint |
| `--color-ink` / `--color-muted` / `--color-faint` | text ramp (primary→metadata) |
| `--color-line` (hairline) / `--color-line-strong` | dividers; borders are 1px hairlines, not boxes |
| `--color-accent` | primary interactive + selection + focus only |
| `--color-ink-btn` | dark primary button fill (Attio-style, NOT the blue accent) |
| `--color-income` / `--color-expense` | green/red, meaning only |
| `--color-entity-a/b`, platform dots | small dots, never fills |

## Type (fixed rem scale, ratio ~1.15; Inter)
- Page title: 15px / 600 / tracking -0.01em (quiet, not 22px).
- Section label: 11px / 600 / uppercase / tracking-wider / faint.
- Body + table: 13px. Secondary/meta: 12px. Money: `tabular-nums`.
- Headings use `-0.01em` tracking; no display sizes anywhere.

## Components
- **Button:** `.btn` base; `.btn-primary` = dark ink fill + white text;
  `.btn-secondary` = hairline border, transparent. One vocabulary everywhere.
  Primary actions are dark, not blue.
- **Table:** top + bottom hairline, row dividers `--color-line` at ~60% , header
  row small/uppercase/faint, hover = `--color-hover`, no outer rounded box, no
  zebra. Padding `px-3 py-2`, tight.
- **Page header:** `<PageHeader title meta action />` — consistent 15px title +
  muted meta line + right-aligned action. Used on every route.
- **Inline edit:** click field → input; commit on blur/Enter, Esc cancels. No modals.
- **Badges:** dot + label (entity, status, platform). Never filled pills.
- **Empty state:** dashed hairline, quiet centered copy that teaches.

## Motion
150–200ms, `--ease-out-quint` (`cubic-bezier(0.22,1,0.36,1)`); color/opacity only.
`prefers-reduced-motion`: instant. Radius token `--radius: 7px`.
