import { notFound } from "next/navigation";
import { getProperty } from "@/actions/properties";
import { getReservation, listReservations } from "@/actions/reservations";
import {
  listCandidatePayouts,
  listLinkedPayouts,
} from "@/actions/transactions";
import { listEvents } from "@/actions/events";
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

  const [property, siblings, linkedPayouts, candidates, events] =
    await Promise.all([
      getProperty(reservation.property_id),
      listReservations({}),
      listLinkedPayouts(id),
      listCandidatePayouts(id),
      listEvents("reservation", id),
    ]);

  return (
    <ReservationDetail
      reservation={reservation}
      propertyName={property?.name ?? "Unknown property"}
      siblingIds={siblings.map((s) => s.id)}
      linkedPayouts={linkedPayouts}
      candidates={candidates}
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
