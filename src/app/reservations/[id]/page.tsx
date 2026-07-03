import { notFound } from "next/navigation";
import { getProperty } from "@/actions/properties";
import { getReservation, listReservations } from "@/actions/reservations";
import {
  listCandidatePayouts,
  listLinkedPayouts,
} from "@/actions/transactions";
import { listEvents } from "@/actions/events";
import { getSettings } from "@/actions/settings";
import { getLeaseForReservation } from "@/actions/leases";
import { getTurnoverForReservation } from "@/actions/turnovers";
import { ReservationDetail } from "@/components/reservation-detail";
import { ActivityFeed } from "@/components/activity-feed";

export const dynamic = "force-dynamic";

export default async function ReservationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const reservation = await getReservation(id);
  if (!reservation) notFound();

  const [
    property,
    siblings,
    linkedPayouts,
    candidates,
    events,
    settings,
    lease,
    turnover,
  ] = await Promise.all([
    getProperty(reservation.property_id),
    listReservations({}),
    listLinkedPayouts(id),
    listCandidatePayouts(id),
    listEvents("reservation", id),
    getSettings(),
    getLeaseForReservation(id),
    getTurnoverForReservation(id),
  ]);

  return (
    <ReservationDetail
      reservation={reservation}
      propertyName={property?.name ?? "Unknown property"}
      siblingIds={siblings.map((s) => s.id)}
      linkedPayouts={linkedPayouts}
      candidates={candidates}
      lease={lease}
      turnover={turnover}
      basis={settings.rent_days_basis}
      activitySlot={
        <ActivityFeed
          events={events}
          recordType="reservation"
          createdAt={reservation.created_at}
        />
      }
    />
  );
}
