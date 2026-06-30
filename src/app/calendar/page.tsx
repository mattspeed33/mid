import { redirect } from "next/navigation";

// Calendar is now a view of Reservations (one home for "when is what booked"),
// not a separate tab. Keep this route as a redirect so old links/bookmarks land
// on the calendar view rather than 404.
export default function CalendarPage() {
  redirect("/reservations?view=calendar");
}
