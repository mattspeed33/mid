import {
  getThreadWithMessages,
  listThreads,
  markThreadRead,
} from "@/actions/inbox";
import { listProperties } from "@/actions/properties";
import { listReservations } from "@/actions/reservations";
import { listTemplates } from "@/actions/templates";
import { syncGmailForCurrentOwner } from "@/actions/gmail";
import { InboxView } from "@/components/inbox-view";

export const dynamic = "force-dynamic";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const t = sp.t;
  // Pull any new Gmail replies before listing, so they show on load (fail-soft).
  await syncGmailForCurrentOwner();
  const [threads, properties, reservations, templates] = await Promise.all([
    listThreads(),
    listProperties(),
    listReservations({}),
    listTemplates(),
  ]);
  const selected = t ? await getThreadWithMessages(t) : null;
  // Opening a thread clears its unread flag (and refreshes the sidebar badge).
  if (selected) await markThreadRead(t!);

  return (
    <InboxView
      threads={threads}
      properties={properties}
      reservations={reservations}
      templates={templates}
      selected={selected}
    />
  );
}
