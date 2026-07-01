-- Lease questionnaire answers for the AI lease generator (Settings → Lease).
-- Stored as JSON so the operator can tweak their answers and regenerate the
-- lease template. The generated lease itself still lives in lease_templates.body
-- and flows through generateLease unchanged. Mirrors the kb_faqs jsonb pattern.

alter table settings
  add column if not exists lease_intake jsonb;

-- Refresh PostgREST's schema cache so the new column is immediately usable.
notify pgrst, 'reload schema';
