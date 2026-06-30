import { listProperties } from "@/actions/properties";
import {
  listReservations,
  type ReservationFilters,
} from "@/actions/reservations";
import { listPayments } from "@/actions/payments";
import { AddReservation } from "@/components/add-reservation";
import { CalendarView } from "@/components/calendar-view";
import { PageHeader } from "@/components/page-header";
import { ReservationFiltersBar } from "@/components/reservation-filters";
import { ReservationTabs } from "@/components/reservation-tabs";
import { ReservationTable } from "@/components/reservation-table";
import { ReservationViewToggle } from "@/components/reservation-view-toggle";
import { PaymentsView } from "@/components/payments-view";
import { SyncButton } from "@/components/sync-button";
import type { Platform } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ReservationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const view =
    sp.view === "payments"
      ? "payments"
      : sp.view === "calendar"
        ? "calendar"
        : "bookings";
  const filters: ReservationFilters = {
    propertyId: sp.propertyId || undefined,
    platform: (sp.platform as Platform) || undefined,
    when: (sp.when as ReservationFilters["when"]) || undefined,
    from: sp.from || undefined,
    to: sp.to || undefined,
  };

  const properties = await listProperties();
  // Bookings = filtered list; Calendar = the whole booking set across properties.
  const reservations =
    view === "bookings"
      ? await listReservations(filters)
      : view === "calendar"
        ? await listReservations()
        : [];
  const payments = view === "payments" ? await listPayments() : null;

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <PageHeader
        eyebrow="Nº 05 · Reservations"
        title="Reservations"
        meta={
          view === "payments"
            ? "Payments"
            : view === "calendar"
              ? "Calendar"
              : `${reservations.length} ${reservations.length === 1 ? "reservation" : "reservations"}`
        }
        action={
          <>
            <SyncButton />
            <AddReservation properties={properties} />
          </>
        }
      />

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <ReservationViewToggle />
        {view === "bookings" && <ReservationTabs />}
      </div>

      {view === "bookings" ? (
        <>
          <div className="mt-4">
            <ReservationFiltersBar properties={properties} />
          </div>
          <div className="mt-5">
            <ReservationTable
              reservations={reservations}
              properties={properties}
            />
          </div>
        </>
      ) : view === "calendar" ? (
        <div className="mt-5">
          <CalendarView reservations={reservations} properties={properties} />
        </div>
      ) : (
        payments && (
          <div className="mt-5">
            <PaymentsView data={payments} properties={properties} />
          </div>
        )
      )}
    </div>
  );
}
