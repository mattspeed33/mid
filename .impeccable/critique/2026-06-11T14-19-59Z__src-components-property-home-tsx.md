---
target: the Home tab
total_score: 34
p0_count: 0
p1_count: 0
timestamp: 2026-06-11T14-19-59Z
slug: src-components-property-home-tsx
---
# Critique (re-run) — Home tab (related lists) + Calendar

Target: property-home.tsx, related-table.tsx, pill.tsx, related-section.tsx; calendar-view.tsx secondary.

## Design Health Score — 34/40 (was 31)

| # | Heuristic | Was | Now |
|---|-----------|-----|-----|
| 1 | Visibility of System Status | 3 | 3 |
| 2 | Match System / Real World | 4 | 4 |
| 3 | User Control and Freedom | 3 | 4 |
| 4 | Consistency and Standards | 3 | 4 |
| 5 | Error Prevention | 3 | 4 |
| 6 | Recognition Rather Than Recall | 3 | 3 |
| 7 | Flexibility and Efficiency | 3 | 3 |
| 8 | Aesthetic and Minimalist Design | 4 | 4 |
| 9 | Error Recovery | 3 | 3 |
| 10 | Help and Documentation | 2 | 2 |
| Total | | 31 | 34 |

+3 lift; bumps land exactly where the fixes were (consistency P1, prevention + control via calendar dup-guard). No regressions. Detector clean ([], exit 0).

## Fixes verified
- P1 closed: Provider/Company renders as a soft tinted pill (edits as text). Consistent with Type pill.
- P2: quieter activity logging (lifecycle-only); touch-visible row delete; calendar refuses create on booked days.
- P3: single shared toast; cursor-text editability cue; sticky first table column on horizontal scroll.

## Remaining ceiling (deliberate non-goals this pass)
- Help/discoverability (h6/h10): editable cells look like text until hover on desktop; no first-run hint.
- Power-user efficiency (h7): no bulk entry; six appliances = six add-then-edit cycles. Candidate for /impeccable harden.
- Positive save feedback (h1): failures toast, successes silent; a saved-tick would complete the loop.

## Persona
- Owner-operator: both on-phone blockers resolved (row delete now visible; calendar can't double-book).
- Alex (power user): remaining gap — bulk data entry.
