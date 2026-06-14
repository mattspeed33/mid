import { notFound } from "next/navigation";
import { getPortalLead, markPortalOpened } from "@/actions/leads";

export const dynamic = "force-dynamic";

// Public tenant portal (token-scoped, no login). Phase 1: this is the landing the
// AI's first response links to — opening it advances the lead to "Portal Opened".
// Phase 2 fills this with the guided conversion sequence (review → screen → sign →
// deposit → autopay).
export default async function PortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const lead = await getPortalLead(token);
  if (!lead) notFound();

  // Record the open (advances stage; idempotent on repeat visits).
  await markPortalOpened(token);

  const name = lead.guest_name?.split(" ")[0] || "there";

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="card w-full p-8">
        <div className="mb-3 text-[28px]">👋</div>
        <h1 className="text-[16px] font-semibold text-ink">
          Hi {name}, welcome!
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          Thanks for your interest. Your host has your inquiry and will be in
          touch with next steps — screening, your lease, and securing the dates.
        </p>
        <p className="mt-4 text-[12px] text-faint">
          You can keep this link; everything for your stay will live here.
        </p>
      </div>
    </div>
  );
}
