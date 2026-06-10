import { notFound } from "next/navigation";
import { getProperty } from "@/actions/properties";
import { getReservation } from "@/actions/reservations";
import {
  listCandidatePayouts,
  listLinkedPayouts,
} from "@/actions/transactions";
import { ReservationDetail } from "@/components/reservation-detail";

export const dynamic = "force-dynamic";

export default async function ReservationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const reservation = await getReservation(id);
  if (!reservation) notFound();

  const [property, linkedPayouts, candidates] = await Promise.all([
    getProperty(reservation.property_id),
    listLinkedPayouts(id),
    listCandidatePayouts(id),
  ]);

  return (
    <ReservationDetail
      reservation={reservation}
      propertyName={property?.name ?? "Unknown property"}
      linkedPayouts={linkedPayouts}
      candidates={candidates}
    />
  );
}
