import { listProperties } from "@/actions/properties";
import {
  listReservations,
  type ReservationFilters,
} from "@/actions/reservations";
import { AddReservation } from "@/components/add-reservation";
import { ReservationFiltersBar } from "@/components/reservation-filters";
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
    from: sp.from || undefined,
    to: sp.to || undefined,
  };

  const [reservations, properties] = await Promise.all([
    listReservations(filters),
    listProperties(),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">
            Reservations
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            {reservations.length}{" "}
            {reservations.length === 1 ? "reservation" : "reservations"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <SyncButton />
          <AddReservation properties={properties} />
        </div>
      </header>

      <div className="mt-6">
        <ReservationFiltersBar properties={properties} />
      </div>

      <div className="mt-5">
        <ReservationTable reservations={reservations} properties={properties} />
      </div>
    </div>
  );
}
