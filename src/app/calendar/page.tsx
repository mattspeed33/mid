import { listProperties } from "@/actions/properties";
import { listReservations } from "@/actions/reservations";
import { CalendarView } from "@/components/calendar-view";
import { PageHeader } from "@/components/page-header";
import { SyncButton } from "@/components/sync-button";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  const [reservations, properties] = await Promise.all([
    listReservations(),
    listProperties(),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <div className="mb-6">
        <PageHeader
          eyebrow="Nº 06 · Calendar"
          title="Calendar"
          action={<SyncButton />}
        />
      </div>
      <CalendarView reservations={reservations} properties={properties} />
    </div>
  );
}
