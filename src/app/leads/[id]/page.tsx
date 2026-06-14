import Link from "next/link";
import { notFound } from "next/navigation";
import { getLead } from "@/actions/leads";
import { listLeadMessages } from "@/actions/conversation";
import { getProperty } from "@/actions/properties";
import { listEvents } from "@/actions/events";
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

  const [property, events, messages] = await Promise.all([
    lead.property_id ? getProperty(lead.property_id) : Promise.resolve(null),
    listEvents("lead", id),
    listLeadMessages(id),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <Link
        href="/"
        className="text-[13px] text-muted transition-colors hover:text-accent"
      >
        ← Pipeline
      </Link>

      <div className="mt-4">
        <LeadDetail
          lead={lead}
          propertyName={property?.name ?? null}
          messages={messages}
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
