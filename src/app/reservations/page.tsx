import { listProperties } from "@/actions/properties";
import {
  listReservations,
  type ReservationFilters,
} from "@/actions/reservations";
import { AddReservation } from "@/components/add-reservation";
import { PageHeader } from "@/components/page-header";
import { ReservationFiltersBar } from "@/components/reservation-filters";
import { ReservationTabs } from "@/components/reservation-tabs";
import { ReservationTable } from "@/components/reservation-table";
import { SyncButton } from "@/components/sync-button";
import type { Platform, ReservationStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ReservationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const filters: ReservationFilters = {
    propertyId: sp.propertyId || undefined,
    platform: (sp.platform as Platform) || undefined,
    status: (sp.status as ReservationStatus) || undefined,
    when: (sp.when as ReservationFilters["when"]) || undefined,
    from: sp.from || undefined,
    to: sp.to || undefined,
  };

  const [reservations, properties] = await Promise.all([
    listReservations(filters),
    listProperties(),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <PageHeader
        title="Reservations"
        meta={`${reservations.length} ${reservations.length === 1 ? "reservation" : "reservations"}`}
        action={
          <>
            <SyncButton />
            <AddReservation properties={properties} />
          </>
        }
      />

      <div className="mt-6">
        <ReservationTabs />
      </div>

      <div className="mt-4">
        <ReservationFiltersBar properties={properties} />
      </div>

      <div className="mt-5">
        <ReservationTable reservations={reservations} properties={properties} />
      </div>
    </div>
  );
}
