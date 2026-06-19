import { notFound } from "next/navigation";
import { getProperty, listProperties } from "@/actions/properties";
import { listPropertyPhotos } from "@/actions/property-photos";
import { listFeeds } from "@/actions/feeds";
import { listReservations } from "@/actions/reservations";
import { listTransactions } from "@/actions/transactions";
import { listEvents } from "@/actions/events";
import { getEntityPrefsMap } from "@/actions/settings";
import {
  listAppliances,
  listFlooring,
  listPaintColors,
  listUtilities,
} from "@/actions/home";
import { PropertyDetail } from "@/components/property-detail";
import { PropertyListingEditor } from "@/components/property-listing-editor";
import { FeedManager } from "@/components/feed-manager";
import { ReservationTable } from "@/components/reservation-table";
import { ActivityFeed } from "@/components/activity-feed";
import { PropertyHome } from "@/components/property-home";
import { formatMoney } from "@/lib/format";
import { occupancyStats, totals } from "@/lib/rollups";

export const dynamic = "force-dynamic";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export default async function PropertyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const property = await getProperty(id);
  if (!property) notFound();

  const [
    allProperties,
    feeds,
    reservations,
    transactions,
    events,
    utilities,
    appliances,
    paintColors,
    flooring,
    photos,
    entityPrefs,
  ] = await Promise.all([
    listProperties(),
    listFeeds(id),
    listReservations({ propertyId: id }),
    listTransactions({ propertyId: id }),
    listEvents("property", id),
    listUtilities(id),
    listAppliances(id),
    listPaintColors(id),
    listFlooring(id),
    listPropertyPhotos(id),
    getEntityPrefsMap(),
  ]);

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const monthFrom = `${y}-${pad(m + 1)}-01`;
  const monthTo = `${y}-${pad(m + 1)}-${pad(new Date(y, m + 1, 0).getDate())}`;
  const occ = occupancyStats([...reservations], [property], monthFrom, monthTo, id);
  const pnl = totals(transactions);

  // Live status for the record pill: occupied now (until checkout) or vacant
  // (with the next booking date, if any). Derived from real reservations.
  const today = now.toISOString().slice(0, 10);
  const current = reservations.find(
    (r) => r.check_in <= today && today < r.check_out,
  );
  const nextUp = reservations
    .filter((r) => r.check_in > today)
    .sort((a, b) => (a.check_in < b.check_in ? -1 : 1))[0];
  const liveStatus = current
    ? { occupied: true, until: current.check_out, nextFrom: null }
    : { occupied: false, until: null, nextFrom: nextUp?.check_in ?? null };

  const highlights = [
    { label: "Occupancy", value: `${Math.round(occ.occupancy * 100)}%` },
    { label: "ADR", value: formatMoney(occ.adr) },
    { label: "Booking rev", value: formatMoney(occ.revenue) },
    {
      label: "Net (all-time)",
      value: formatMoney(pnl.net),
      tone: pnl.net >= 0 ? ("income" as const) : ("expense" as const),
    },
  ];

  return (
    <PropertyDetail
      property={property}
      siblingIds={allProperties.map((p) => p.id)}
      liveStatus={liveStatus}
      highlights={highlights}
      reservationCount={reservations.length}
      feedCount={feeds.length}
      reservationsSlot={
        <ReservationTable reservations={reservations} properties={[property]} />
      }
      feedsSlot={<FeedManager propertyId={id} feeds={feeds} />}
      activitySlot={
        <ActivityFeed
          events={events}
          recordType="property"
          createdAt={property.created_at}
        />
      }
      homeSlot={
        <PropertyHome
          propertyId={id}
          utilities={utilities}
          appliances={appliances}
          paintColors={paintColors}
          flooring={flooring}
          houseRules={property.house_rules}
        />
      }
      listingSlot={
        <PropertyListingEditor property={property} initialPhotos={photos} />
      }
      entityPrefs={entityPrefs}
    />
  );
}
