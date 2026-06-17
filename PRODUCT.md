# Modernova — Product Context

An **AI-powered GTM CRM for mid-term-rental (MTR) operators** (the Furnished
Finder niche — travel nurses and traveling professionals on 30+ day furnished
stays). Other tools store tenants as records; Modernova treats them as **leads to
convert**. The AI reads each Furnished Finder inquiry, enriches and scores it,
replies in the operator's voice within pricing/vacancy guardrails, and drives the
tenant to a booking portal — then hands the operator a recorded, actionable
booking. A property back-office (reservations, calendar, properties) and a
walled-off personal-accounting suite (transactions, Schedule-E insights) sit
behind the GTM core.

- **User:** the owner-operator — one busy, non-technical person running a handful
  of furnished units. Their job is to convert inquiries into signed tenants; the
  AI does the repetitive work and surfaces only what needs them.
- **Register:** **product** (design serves the task; the tool disappears).
- **Brand / design system: medianOS** (see DESIGN.md). "The operating system for the
  middle." Ink + paper carry everything; median-orange `#FF6A3D` is the one loud
  accent (primary action / "the middle"); green means "live"; the **median bar** is
  the recurring atomic element. Space Mono (display/numbers) + Space Grotesk (UI) +
  IBM Plex Mono (micro labels). Dark nav. Not a SaaS marketing page, not a template
  admin panel.
- **Surfaces (tiered nav):**
  - **Grow** — Home (AI activity dashboard: leads handled / qualified & routed /
    time saved + a recent-AI-activity feed + a needs-you queue), Pipeline (Kanban
    of leads), Inbox, Automations.
  - **Operate** — Reservations, Calendar, Properties.
  - **Books** (secondary, personal-portfolio accounting) — Insights, Transactions.

## Design principles
- Earned familiarity over novelty. Match Linear / Notion / Stripe / Attio; never
  invent affordances for standard tasks.
- Tables and inline-editable detail views are the primary surfaces. No card grids
  for records. No modals — inline / full-page / progressive disclosure.
- Flat warm surfaces: page bg `#ECEAE4`, paper `#FAFAF8`, white cards. No dot grid.
- Restrained palette: ink + paper carry everything; median-orange is the only loud
  color (primary action / "the middle"), green means "live." Reserve the orange.
- Accessibility is non-negotiable: the secondary text ramp clears WCAG AA on its
  actual surface.
- Density is welcome; whitespace rhythm over heavy borders.
- Motion conveys state only, 150–250ms, exponential ease-out, no decoration.

## Stack
Next.js 16 (App Router, Turbopack) · TypeScript · Tailwind v4 · Supabase
(server-only, service-role; app-layer tenancy via `owner_id`) · Clerk (auth) ·
`@anthropic-ai/sdk` (enrich/score/draft/converse + categorization) · `node-ical`
(feed sync) · Resend + Gmail (email; Furnished Finder runs over Gmail — read FF
notifications + reply by email, no browser) · Stripe (payments) · Vercel. See
DESIGN.md for the design system.
