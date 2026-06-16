import { notFound } from "next/navigation";
import { getPortalData } from "@/actions/portal";
import { PortalBooking } from "@/components/portal-booking";

export const dynamic = "force-dynamic";

// Public tenant booking portal (token-scoped, no login). The AI's replies link
// here. The tenant picks a property, enters dates, reads the details, and submits
// a booking request. (Marking the lead "Portal Opened" happens client-side on
// mount — it's a write/revalidate, which can't run during render.)
export default async function PortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const data = await getPortalData(token);
  if (!data) notFound();

  return <PortalBooking data={data} token={token} />;
}
