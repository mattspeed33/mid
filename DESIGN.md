# medianOS — Design System

"The operating system for the middle." Ink + paper carry everything; **median-orange
`#FF6A3D`** is the one loud accent (primary action / "the middle"); **green `#4F6B4A`**
means "live." The brand's atomic element is the **median bar** — a small vertical
orange rounded bar that recurs as the list bullet, the active-nav marker, the section
divider, the live cursor, and the median line in charts. All tokens in
`src/app/globals.css` (`@theme`) so the whole app reskins at once.

## Color (tokens → value)
| Token | Hex | Use |
|---|---|---|
| `--color-ink` | `#141312` | primary text, dark surfaces, primary buttons, AI bubble |
| body text | `#3A3833` | body copy on light |
| `--color-muted` | `#6B6A66` | slate — secondary text |
| `--color-faint` | `#9A968E` | micro labels, meta, eyebrows |
| `--color-app` | `#ECEAE4` | warm neutral page background |
| `--color-work` | `#FAFAF8` | paper — light work surface |
| `--color-surface` | `#FFFFFF` | cards / inputs / bubbles |
| `--color-surface-2` | `#EEECE6` | chips, rails, draft |
| `--color-hover` | `#FAF6F2` | hover / active tint |
| `--color-line` / `-strong` | `#E4E2DC` / `#D8D4CB` | dividers / control borders |
| `--color-accent` | `#FF6A3D` | **median orange** — THE accent (reserve it) |
| `--color-accent-strong` | `#E5471A` | pressed/hover orange |
| `--color-accent-soft` | `#FBE7DE` | soft orange pill ("needs you") |
| `--color-income` | `#4F6B4A` | live / on-track / positive (bg `#EAF1E7`) |
| `--color-warm` / `--color-expense` | `#C24A20` | "needs you" / loss |
| sidebar | `#141312` | dark nav; ink `#9A958C`, active `#F4F2EE` |

Logic: **ink + paper carry everything; orange is the only loud color and means "the
middle / primary action"; green means live.** Never use orange and green to mean the
same thing. Use orange sparingly — one primary action per view.

## Type
- **Display / headings / numbers:** Space Mono (`--font-serif`), 700, tracking `-0.01em`.
  Monospaced figures for money/stats.
- **Body / UI:** Space Grotesk (`--font-sans`), 400–700.
- **Micro labels / eyebrows:** IBM Plex Mono (`--font-mono-label`), 600, `0.14em`,
  uppercase, `#9A968E`, ~10px (`.eyebrow`).

## The median bar (`src/components/median-bar.tsx`)
`<MedianBar variant="bullet|marker|cursor" />` — bullet 3×15, marker 3×16 (active
orange; inactive reserves the width transparent so labels don't shift), cursor 11×24
blinking (`.median-cursor`). `<MedianDivider/>` = 1px rule + centered bar.

## Logo (`src/components/median-logo.tsx`)
`<MedianWordmark reversed?/>` (median 700 + orange bar + os 400, Space Mono) and
`<MedianMark/>` (boxplot glyph on an ink tile). SVG assets in `/public`; favicon at
`src/app/icon.svg`.

## Components
- **Buttons:** `.btn-primary` (ink fill), `.btn-accent` (median orange — sparingly),
  `.btn-secondary` (ghost, hairline border). Hover lifts `translateY(-1px)`.
- **Card:** `.card` — `#fff`, 1px `#E4E2DC`, radius 16px, soft shadow
  `0 2px 8px rgba(0,0,0,.07)`. Big numbers in Space Mono 700.
- **Status chips** (`status.tsx`): Live (green), Needs-you (orange-red), Draft (slate).
- **Input:** focus → border `#C9A98E` + `0 0 0 3px rgba(255,106,61,.10)` ring.
- **Nav:** dark `#141312`; wordmark + `● LIVE`; median-bar active markers.
- **Charts:** series/bars stay slate `#D8D4CB`; the median/reference line is always
  median-orange (`2.5px`, optional `MED` tag).

## Motion
150–250ms, `--ease-out-quint`; state not decoration. `prefers-reduced-motion` →
instant (also neutralizes the median-cursor blink). Radii: 16 (cards) / 10 (controls).

## Voice
Plain, confident, operator-to-operator. Lowercase wordmark. Tagline: "The operating
system for the middle." No hype words, no em-dashes.
