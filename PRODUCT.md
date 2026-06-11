# Modernova — Product Context

Single-user property-management app for a landlord running 5 furnished mid-term
rentals across two LLCs (Auto Nova, Novus Holdings). Replaces a $80/mo dual
QuickBooks setup and a Notion property database.

- **User:** the owner-operator. One person, in a task — checking who's staying,
  reconciling a payout, categorizing a statement, updating a unit's lockbox code.
- **Register:** **product** (design serves the task; the tool should disappear).
- **North star:** Attio (attio.com). A precision data tool: dense tables, quiet
  chrome, restrained tinted neutrals, color only with meaning. Not a SaaS
  marketing page, not a template admin panel.
- **Surfaces:** Dashboard (metrics + alerts), Calendar (timeline + month),
  Reservations, Transactions, Properties — each a record surface or a rollup.

## Design principles
- Earned familiarity over novelty. Match the conventions of Linear / Notion /
  Stripe / Attio; never invent affordances for standard tasks.
- Tables and inline-editable detail views are the primary surfaces. No card
  grids for records. No modals — inline / full-page / progressive disclosure.
- Restrained palette: tinted-neutral greys, one accent for interactive/selection,
  semantic green/red for income/expense, per-LLC + per-platform dots.
- Density is welcome; whitespace rhythm over borders and dividers.
- Motion conveys state only, 150–250ms, exponential ease-out, no decoration.

## Stack
Next.js (App Router) · TypeScript · Tailwind v4 · Supabase (server-only,
service-role) · `@anthropic-ai/sdk` (categorization) · `node-ical` (feed sync) ·
Vercel. See DESIGN.md for the design system.
