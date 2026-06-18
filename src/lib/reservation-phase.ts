// A reservation's temporal phase, derived from its dates relative to today.
// There is no stored status: the value is a pure function of the stay window, so
// it can never go stale. Past = Completed, present = Active, future = Upcoming.
export const RESERVATION_PHASES = ["Upcoming", "Active", "Completed"] as const;
export type ReservationPhase = (typeof RESERVATION_PHASES)[number];

// check_out is exclusive — a stay ending today is already Completed; a stay with
// today in [check_in, check_out) is Active.
export function reservationPhase(
  checkIn: string,
  checkOut: string,
  today: string,
): ReservationPhase {
  if (checkOut <= today) return "Completed";
  if (checkIn <= today) return "Active";
  return "Upcoming";
}
