import { getThreadWithMessages, listThreads } from "@/actions/inbox";
import { listProperties } from "@/actions/properties";
import { listReservations } from "@/actions/reservations";
import { InboxView } from "@/components/inbox-view";

export const dynamic = "force-dynamic";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const t = sp.t;
  const [threads, properties, reservations] = await Promise.all([
    listThreads(),
    listProperties(),
    listReservations({}),
  ]);
  const selected = t ? await getThreadWithMessages(t) : null;

  return (
    <InboxView
      threads={threads}
      properties={properties}
      reservations={reservations}
      selected={selected}
    />
  );
}
