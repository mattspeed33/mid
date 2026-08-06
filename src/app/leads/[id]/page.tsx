import Link from "next/link";
import { notFound } from "next/navigation";
import { getLead } from "@/actions/leads";
import { markLeadRead } from "@/actions/inbox";
import { listLeadMessages } from "@/actions/conversation";
import { getProperty } from "@/actions/properties";
import { matchLead } from "@/actions/lead-match";
import { listEvents } from "@/actions/events";
import { listTemplates } from "@/actions/templates";
import { listRequestsForLead } from "@/actions/booking-requests";
import { ActivityFeed } from "@/components/activity-feed";
import { LeadDetail } from "@/components/lead-detail";

export const dynamic = "force-dynamic";

export default async function LeadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const lead = await getLead(id);
  if (!lead) notFound();
  // Opening the lead in the pipeline lens clears unread too — same conversation,
  // so the inbox badge must not go stale just because you read it here.
  await markLeadRead(id);

  const [property, events, messages, templates, matches, requests] =
    await Promise.all([
      lead.property_id ? getProperty(lead.property_id) : Promise.resolve(null),
      listEvents("lead", id),
      listLeadMessages(id),
      listTemplates(),
      matchLead(id),
      listRequestsForLead(id),
    ]);

  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/pipeline"
          className="text-[13px] text-muted transition-colors hover:text-accent"
        >
          ← Pipeline
        </Link>
        {/* Same conversation, triage lens — one store, no separate "thread". */}
        <Link
          href={`/inbox?c=${lead.id}`}
          title="Same conversation as here — the inbox is just the reply-now lens"
          className="text-[13px] font-semibold text-accent transition-opacity hover:opacity-80"
        >
          View in inbox →
        </Link>
      </div>

      <div className="mt-4">
        <LeadDetail
          lead={lead}
          propertyName={property?.name ?? null}
          messages={messages}
          templates={templates}
          match={matches[0] ?? null}
          requests={requests}
        />
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-[15px] font-semibold text-ink">Activity</h2>
        <ActivityFeed
          events={events}
          recordType="lead"
          createdAt={lead.created_at}
        />
      </section>
    </div>
  );
}
