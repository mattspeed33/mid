---
target: portal
total_score: 35
p0_count: 0
p1_count: 1
timestamp: 2026-06-20T15-25-57Z
slug: src-components-portal-booking-tsx
---
# Critique — Tenant booking portal (post-iteration)

## Design Health: 35/40 (Good, top of band; up from 29)

| # | Heuristic | Score | Key issue |
|---|-----------|-------|-----------|
| 1 | Visibility of system status | 4 | Submit/success states, map skeleton, calendar selection all clear |
| 2 | Match system / real world | 4 | Strong Airbnb model, plain language |
| 3 | User control & freedom | 4 | Lightbox Esc/arrows, URL Back/refresh, edit-dates, all-listings |
| 4 | Consistency & standards | 4 | Faithful to medianOS tokens/components |
| 5 | Error prevention | 2 | No minimum-stay enforcement for a 30+ day MTR product; no guest-count |
| 6 | Recognition vs recall | 4 | Labeled fields, visible CTA, mobile bar |
| 7 | Flexibility & efficiency | 3 | Single-month calendar; no arrow-key grid nav |
| 8 | Aesthetic & minimalist | 4 | Clean, on-brand; booking card is dense but that's the widget |
| 9 | Error recovery | 3 | One inline error line; no field-level validation |
| 10 | Help & documentation | 3 | Reassurance + map caption; no what's-included/cancellation/response-time |

## Anti-patterns verdict
Not AI slop. Detector clean (0 findings), rides the committed medianOS system, real two-step booking + lightbox + area map. The prior tells (placeholder-only form, thin header) are fixed.

## What's working
1. Mobile conversion: sticky price + "Request to book" bar; booking is reachable without scrolling the page.
2. Two-step booking card with labeled contact fields — clean until intent, accessible.
3. Lightbox a11y (dialog, Esc/arrows, alt, focus restore) + approximate-area map with skeleton.

## Priority issues
- [P1] No minimum-stay enforcement. Product is 30+ day MTR; the calendar accepts any range and submits a 2-night request. Block sub-minimum ranges and show "N-night minimum". (settings.min_stay_nights already exists for the AI.)
- [P2] No guest-count selector. "sleeps N" is shown but party size isn't captured; matters for MTR fit/pricing.
- [P2] Tall sticky booking card can overflow short laptops. With calendar + breakdown + 4 contact fields, the "Send request" CTA can sit below the fold while sticky. Cap height with internal scroll or release sticky when taller than viewport.
- [P2] Mobile sticky bar doesn't reflect the contact step. Once "Request to book" reveals contact, the bottom bar still says "Request to book" (duplicate of the on-screen Send button). Hide it or switch to "Send request".
- [P3] Trust/help content thin: no what's-included, cancellation, or host response-time to build confidence before requesting.

## Persona red flags
- Riley: a 1-night request submits (min-stay gap); refresh mid-contact loses typed contact + step.
- Casey (mobile): contact step + persistent "Request to book" bar is briefly confusing.
- Jordan: no min-stay or what's-included guidance; may request the wrong thing.

## Minor observations
- Calendar single-month; 30+ day stays span months → lots of "next" clicks. A two-month or min-stay-aware view would help.
- Amenity ✓ list is a flat 2-col; fine, but no grouping/iconography.
- Map area string keeps ZIP ("City, ST ZIP") — acceptably approximate.

## Questions to consider
- Should the calendar make the 30-day-minimum the obvious default rather than something a user discovers by error?
- Does the booking card need guest count to hand the operator a complete request?
