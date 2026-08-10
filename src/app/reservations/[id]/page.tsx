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
import { getConversationForReservation } from "@/actions/conversation";
import { listTemplates } from "@/actions/templates";
import { getIntakeForReservation } from "@/actions/guest-intake";
import { getRequestForReservation } from "@/actions/booking-requests";
import { customerDashboardUrl, stripeAccountMode } from "@/lib/stripe";
import { currentOwner } from "@/lib/owner";
import { ReservationDetail } from "@/components/reservation-detail";
import { ActivityFeed } from "@/components/activity-feed";
import { Conversation } from "@/components/conversation";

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
    conversation,
    templates,
    intake,
    request,
  ] = await Promise.all([
    getProperty(reservation.property_id),
    listReservations({}),
    listLinkedPayouts(id),
    listCandidatePayouts(id),
    listEvents("reservation", id),
    getSettings(),
    getLeaseForReservation(id),
    getTurnoverForReservation(id),
    getConversationForReservation(id),
    listTemplates(),
    getIntakeForReservation(id),
    getRequestForReservation(id),
  ]);

  // Deep link to this guest's Stripe customer page. Resolved server-side
  // because the live/test segment depends on which key the property's entity
  // uses, and the client must never see the key.
  let stripeCustomerUrl: string | null = null;
  if (reservation.stripe_customer_id) {
    const mode = await stripeAccountMode(await currentOwner(), property?.entity ?? null);
    if (mode) stripeCustomerUrl = customerDashboardUrl(reservation.stripe_customer_id, mode);
  }

  return (
    <ReservationDetail
      reservation={reservation}
      propertyName={property?.name ?? "Unknown property"}
      siblingIds={siblings.map((s) => s.id)}
      linkedPayouts={linkedPayouts}
      candidates={candidates}
      lease={lease}
      turnover={turnover}
      intake={intake}
      request={request}
      stripeCustomerUrl={stripeCustomerUrl}
      basis={settings.rent_days_basis}
      messageCount={conversation.messages.length}
      activitySlot={
        <ActivityFeed
          events={events}
          recordType="reservation"
          createdAt={reservation.created_at}
        />
      }
      conversationSlot={
        // Keyed because this one is a CLIENT component crossing into another
        // client component through a prop slot: it arrives as a reconstructed
        // list, and React wants a key. activitySlot needs none — it's a server
        // component, so it arrives already rendered.
        <Conversation
          key="reservation-conversation"
          variant="reservation"
          reservationId={reservation.id}
          lead={conversation.lead}
          messages={conversation.messages}
          guestName={reservation.guest_name}
          guestEmail={reservation.guest_email}
          templates={templates}
        />
      }
    />
  );
}
