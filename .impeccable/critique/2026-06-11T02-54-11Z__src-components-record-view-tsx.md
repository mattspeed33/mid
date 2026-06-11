---
target: the record view
total_score: 27
p0_count: 0
p1_count: 3
timestamp: 2026-06-11T02-54-11Z
slug: src-components-record-view-tsx
---
# Critique — Record View (`property-detail` · `reservation-detail` · `record-view` · `activity-feed`)

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 2 | Optimistic saves with no success/failure signal; busy "…" only on some fields |
| 2 | Match System / Real World | 4 | Plain, domain-correct labels throughout |
| 3 | User Control and Freedom | 3 | Esc-cancel, breadcrumb, prev/next — but native confirm(), no Esc on notes |
| 4 | Consistency and Standards | 3 | Strong visual vocabulary; save-feedback diverges (property vs reservation) |
| 5 | Error Prevention | 2 | Delete guarded, but check-out can precede check-in; no save-error handling |
| 6 | Recognition Rather Than Recall | 4 | Labeled field icons, tab counts, breadcrumb, "n of N" |
| 7 | Flexibility and Efficiency | 2 | Tab+Enter reaches fields, but no record-nav shortcuts, tabs aren't roving |
| 8 | Aesthetic and Minimalist Design | 4 | Borderless Highlights, hairlines, restrained — detector clean |
| 9 | Error Recovery | 1 | Failed saves revert silently to console.error; no message anywhere |
| 10 | Help and Documentation | 2 | None — acceptable for a single-user tool, but scored honestly |
| **Total** | | **27/40** | **Acceptable — strong craft, weak state/feedback layer** |

## Anti-Patterns Verdict

Does this look AI-generated? No.

- **LLM assessment:** Deliberate Attio-lineage product surface, not a template. Borderless Highlights grid, hairline rail, icon-led fields, "Set a value…" empties are committed choices. No hero-metric block, no identical card grid, no eyebrow scaffolding, no gradient text.
- **Deterministic scan:** detect.mjs returned [] (exit 0) on all four files — zero slop tells.
- **Visual overlays:** Unavailable — no general browser-automation MCP in session; reviewed at code level.

The gap isn't appearance — the interface looks more finished than it behaves. Every issue is interaction-robustness, not visual craft.

## What's Working

1. Restraint that reads as intent — Highlights uses border-y + whitespace, not cards. Detector-clean.
2. Inline edit is keyboard-reachable — real `<button>`s, Tab→Enter opens, Esc cancels.
3. Graceful degradation — activity feed synthetic "Created" anchor, favorite localStorage guards, prev/next end-disabling.

## Priority Issues

- **[P1] Tab strip overflows/clips on mobile.** 5-tab non-wrapping flex row inside overflow-x-hidden main; later tabs unreachable at ~375px. Fix: overflow-x-auto / collapse. Command: /impeccable adapt
- **[P1] Saves fail silently.** Optimistic update reverts on error with only console.error; no toast/inline error. Data-integrity illusion. Command: /impeccable harden
- **[P1] `faint` text fails WCAG AA (~3.2:1).** Applied to activity timestamps, Highlights labels, tab counts, "n of N", section labels. Fix: reclassify small text to muted (token can't reach AA without colliding with muted). Command: /impeccable colorize
- **[P2] Inconsistent save-busy feedback.** Property text/money show "…"; date/select and all reservation fields show nothing. Command: /impeccable harden
- **[P2] Tabs aren't a real tablist.** No role=tablist/tab, aria-selected, roving arrow-key nav. Command: /impeccable audit

## Persona Red Flags

- **Alex (Power User):** No keyboard shortcut to switch records/tabs; "n of N" pager implies traversal it doesn't deliver. No ⌘K yet.
- **Sam (Accessibility):** faint metadata fails 4.5:1; tab strip not a semantic tablist. Focus ring present (good); status uses dot + text, not color-alone (good).
- **Owner-Operator (project persona):** On-site on a phone — hits tab clipping (can't open Notes/Feeds); silent save failure on bad signal loses a lockbox edit without warning.

## Minor Observations

- Delete uses native confirm() — off-brand (P3).
- No check_out > check_in validation; clamps to 0 nights silently (P2).
- Notes textarea has no Esc-to-cancel, unlike every other field (P3).
- Inline-edit field buttons ~28px tall — under 44px touch target on mobile (P3).

## Questions to Consider

- What would a trustworthy save feel like — optimistic with a quiet "saved" tick, or pessimistic with a spinner?
- Should the mobile record collapse the rail into a tab rather than stacking it above the tabs?
