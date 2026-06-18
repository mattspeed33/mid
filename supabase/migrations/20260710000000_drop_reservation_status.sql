-- Reservation status is now a derived temporal phase (Completed/Active/Upcoming),
-- computed from check_in/check_out vs. today in app code (src/lib/reservation-phase.ts).
-- Storing it caused staleness (a manual row never re-derived after its dates passed),
-- so drop the column, its index, and the now-unused enum type. Idempotent.

drop index if exists reservations_status_idx;
alter table reservations drop column if exists status;
drop type if exists reservation_status;

-- Refresh PostgREST's schema cache so the dropped column stops being selectable.
notify pgrst, 'reload schema';
