---
target: the Home tab
total_score: 31
p0_count: 0
p1_count: 1
timestamp: 2026-06-11T13-44-58Z
slug: src-components-property-home-tsx
---
# Critique — Home tab (related lists) + Calendar

Target: property-home.tsx, related-table.tsx, pill.tsx, related-section.tsx; calendar-view.tsx secondary.

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 3 | Optimistic + failure toast, but no "saved" tick; activity log noisy |
| 2 | Match System / Real World | 4 | Plain labels, familiar pills, area-based paint/flooring |
| 3 | User Control and Freedom | 3 | Esc-cancel + two-step delete, but calendar create has no undo |
| 4 | Consistency and Standards | 3 | Type is a pill; Provider/Company is plain text — contradicts locked spec |
| 5 | Error Prevention | 3 | Calendar create on already-booked day, no dup guard |
| 6 | Recognition Rather Than Recall | 3 | Editable cells & row-delete reveal on hover only (invisible on touch) |
| 7 | Flexibility and Efficiency | 3 | Inline add + keyboard edit; no bulk/reorder |
| 8 | Aesthetic and Minimalist Design | 4 | Detector-clean; restrained pills; half-day bars a craft win |
| 9 | Error Recovery | 3 | Edits revert + toast; accidental calendar create unrecoverable |
| 10 | Help and Documentation | 2 | None beyond "+ Add the first one" empty states |
| Total | | 31/40 | Good — solid surface, a few intent/robustness gaps |

## Anti-Patterns Verdict
Not AI-looking. detect.mjs returned [] across all five files. Half-day timeline (afternoon-in/morning-out, turnover gaps, month-edge corner rounding) reads as intentional domain craft. Pills are restrained tints. No browser overlay this run (no automation MCP); code-level review.

## What's Working
1. Half-day calendar — turnover gaps done correctly incl. month-boundary clipping.
2. Collection<T> system well-factored — state + optimistic CRUD + toast; RelatedTable is a clean column-config renderer reusing the record edit grammar.
3. Restraint held — detector-clean, AA-safe pills, no card-grid reflex across four collections.

## Priority Issues
- [P1] Provider/Company isn't a pill — contradicts the locked "pills for Type AND Company" decision. provider is type:"text". Fix: give provider/vendor a pill type; tagHue hash already handles free text. -> /impeccable colorize
- [P2] Activity feed drowns in "Updated a utility" — every cell commit logs one contentless event. Fix: field-level detail (summarizePatch style) or coalesce/skip per-cell update logs. -> /impeccable harden
- [P2] Row delete invisible on touch — opacity-0 hover-only trash button; no hover on phones. Fix: reveal on tap/focus or persist on coarse pointers. -> /impeccable adapt
- [P2] Calendar create eager + dup-blind — full-height click cell over 24px bars creates overlapping bookings on booked days, no confirm/undo. Fix: skip/confirm on covered days, constrain click target. -> /impeccable harden

## Persona Red Flags
- Sam (a11y): delete/edit affordances hover-only; tiny autopay checkbox tap target. Pills pass contrast.
- Alex (power): no bulk add/delete/duplicate; data entry is click-create-then-edit per row.
- Owner-operator: on phone can't delete a row; stray calendar tap books a guest.

## Minor
- Editable cells look static until hover (consistent but no first-run discoverability).
- Four Collections each mount a fixed toast; simultaneous failures overlap.
- Nested horizontal scroll on Home tab at mid widths.
