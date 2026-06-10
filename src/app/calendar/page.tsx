import { listProperties } from "@/actions/properties";
import { listReservations } from "@/actions/reservations";
import { CalendarView } from "@/components/calendar-view";
import { SyncButton } from "@/components/sync-button";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  const [reservations, properties] = await Promise.all([
    listReservations(),
    listProperties(),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <header className="mb-6 flex items-end justify-between">
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">
          Calendar
        </h1>
        <SyncButton />
      </header>
      <CalendarView reservations={reservations} properties={properties} />
    </div>
  );
}
