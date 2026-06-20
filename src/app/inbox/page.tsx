import {
  getLeadWithMessages,
  listInboxConversations,
  markLeadRead,
} from "@/actions/inbox";
import { listProperties } from "@/actions/properties";
import { listReservations } from "@/actions/reservations";
import { listTemplates } from "@/actions/templates";
import { InboxView } from "@/components/inbox-view";

export const dynamic = "force-dynamic";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const c = sp.c;
  const [conversations, properties, reservations, templates] = await Promise.all([
    listInboxConversations(),
    listProperties(),
    listReservations({}),
    listTemplates(),
  ]);
  const selected = c ? await getLeadWithMessages(c) : null;
  // Opening a conversation clears its unread flag (and refreshes the sidebar badge).
  if (selected) await markLeadRead(c!);

  return (
    <InboxView
      conversations={conversations}
      properties={properties}
      reservations={reservations}
      templates={templates}
      selected={selected}
    />
  );
}
