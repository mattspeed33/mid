---
target: the dashboard
total_score: 32
p0_count: 0
p1_count: 0
timestamp: 2026-06-11T15-30-41Z
slug: src-app-page-tsx
---
# Critique — Dashboard (re-themed)

Target: src/app/page.tsx (+ status.tsx, filters-bar.tsx, tokens). Visual evidence: Playwright screenshot 1440x900.

## Design Health Score — 32/40 (Good)

| # | Heuristic | Score | Key issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 3 | Sync chip + clear states; no loading skeletons |
| 2 | Match System / Real World | 4 | Plain, correct labels |
| 3 | User Control and Freedom | 3 | Filters + Clear, but only raw from/to dates |
| 4 | Consistency and Standards | 3 | Color does double duty — coral = expense AND highlight metric |
| 5 | Error Prevention | 3 | n/a mostly |
| 6 | Recognition Rather Than Recall | 4 | Everything visible, labeled, status glyphs |
| 7 | Flexibility and Efficiency | 3 | No quick date presets (reference "Last 7 days") |
| 8 | Aesthetic and Minimalist Design | 4 | Clean, airy, detector-clean |
| 9 | Error Recovery | 3 | n/a |
| 10 | Help and Documentation | 2 | None |
| Total | | 32 | Good |

## Anti-Patterns Verdict
Not AI-slop. Detector []. Cohesive light card system with intent; adjacent to hero-metric/card-grid bans but earns them (unequal real metrics, differentiated status cards). No gradient text/glass/eyebrows.

## What's Working
1. Coherent re-theme on screen (sidebar pill, white cards, ambient wash, soft filter controls — one system).
2. Status reads instantly (green-check Staying now / gray-x Vacant, "1 staying now" chip).
3. Strong scan order: headline numbers -> secondary stats -> activity -> rollups.

## Priority Issues
- [P2] Coral occupancy reads as an alarm; color does double duty (semantic vs highlight). Fix: occupancy in ink / calm highlight; reserve green/red for money. Also $0.00 net shows green (zero as positive). -> /impeccable colorize
- [P2] Activity grid uses repeat(auto-fill) -> 2 cards strand the right third empty. Switch to auto-fit so cards fill the row. -> /impeccable layout
- [P2] No quick date ranges; raw From/To. Add presets (This month / Last 7 / 30 / This year). -> enhancement
- [P3] Faint metadata ("June 2026", "29/60 nights booked") low-emphasis.

## Persona
- Alex (power): raw date entry, no presets/keyboard range.
- Sam (a11y): occupancy alarm-red is not color-alone (label present) so passes, but still mis-signals severity. Coral large/bold clears 3:1.
