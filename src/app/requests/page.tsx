import { listBookingRequests } from "@/actions/booking-requests";
import { PageHeader } from "@/components/page-header";
import { RequestList } from "@/components/request-list";

export const dynamic = "force-dynamic";

export default async function RequestsPage() {
  const requests = await listBookingRequests();
  const pending = requests.filter((r) => r.status === "pending").length;

  return (
    <div className="mx-auto max-w-4xl px-8 py-8">
      <PageHeader
        eyebrow="Nº 07 · Requests"
        title="Booking requests"
        meta={
          pending > 0
            ? `${pending} ${pending === 1 ? "request needs" : "requests need"} your answer`
            : "All caught up"
        }
      />

      <div className="mt-6">
        <RequestList items={requests} />
      </div>
    </div>
  );
}
