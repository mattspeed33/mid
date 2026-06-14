-- Max vacancy between bookings: the largest idle gap (in days) the AI may leave
-- next to an existing booking when telling a traveler the place is "available."
-- A request that would strand a bigger gap is not offered freely — the AI steers
-- toward gap-closing dates and escalates to the operator.
alter table settings add column if not exists max_vacancy_days int;

notify pgrst, 'reload schema';
