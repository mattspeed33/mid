import { listLeads } from "@/actions/leads";
import { listProperties } from "@/actions/properties";
import { getSettings } from "@/actions/settings";
import { gmailStatus } from "@/actions/gmail";
import { computeAgentMetrics, listAiActivity } from "@/actions/agent-activity";
import { listBookingRequests } from "@/actions/booking-requests";
import { listPaymentActivity } from "@/actions/payments";
import { AgentHome } from "@/components/agent-home";
import { OnboardingWizard } from "@/components/onboarding-wizard";
import type { OnboardingStep } from "@/components/onboarding-checklist";

export const dynamic = "force-dynamic";

const LAST_STEP = 3;

// The home screen is the AI activity dashboard — it proves the AI earned its keep
// and hands off to the full pipeline board at /pipeline.
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const [leads, properties, settings, gmail, metrics, activity, requests, payments] =
    await Promise.all([
      listLeads(),
      listProperties(),
      getSettings(),
      gmailStatus(),
      computeAgentMetrics(),
      listAiActivity(12),
      listBookingRequests(),
      listPaymentActivity(8),
    ]);

  // Brand-new (or never-finished) owners see the dashboard blurred behind a
  // floating setup wizard instead of a separate page. The wizard sets
  // onboarded_at on Finish or Skip, so this never traps them here.
  const showOnboarding = !settings.onboarded_at;
  const stepParam = Number(sp.step);
  const initialStep = Number.isFinite(stepParam)
    ? Math.max(0, Math.min(LAST_STEP, stepParam))
    : 0;
  const gmailFlag =
    sp.gmail === "connected" || sp.gmail === "error" ? sp.gmail : null;

  const active = leads.filter((l) => l.stage !== "lost");
  // Pending requests get their own panel, so keep them out of "Needs you" —
  // one item shouldn't ask for your attention in two places.
  const pendingRequests = requests.filter((r) => r.status === "pending");
  const requestLeadIds = new Set(pendingRequests.map((r) => r.lead_id));
  const attention = active.filter(
    (l) => l.needs_attention && !requestLeadIds.has(l.id),
  );
  // The one money figure above the fold: monthly rent in play across the active
  // pipeline (each active lead's matched property). Derived from data already
  // loaded — no extra query. Unassigned leads contribute nothing.
  const propRent = new Map(properties.map((p) => [p.id, p.monthly_rent ?? 0]));
  const pipelineValue = active.reduce(
    (sum, l) => sum + (l.property_id ? propRent.get(l.property_id) ?? 0 : 0),
    0,
  );

  // First-run activation — real account state drives each step.
  const onboarding: OnboardingStep[] = [
    {
      label: "Connect Gmail",
      description:
        "We read new Furnished Finder messages from Gmail and reply by email as you.",
      href: "/settings",
      cta: "Connect",
      done: gmail.connected,
    },
    {
      label: "Add a property",
      description: "So the AI can answer with real rates, dates, and details.",
      href: "/properties",
      cta: "Add",
      done: properties.length > 0,
    },
    {
      label: "Set your AI voice & autonomy",
      description: "Teach the AI how you write and how freely it can reply.",
      href: "/settings",
      cta: "Set up",
      done: !!settings.ai_voice_sample?.trim(),
    },
  ];

  return (
    <>
      <AgentHome
        companyName={settings.company_name}
        metrics={metrics}
        activity={activity}
        attention={attention}
        requests={pendingRequests}
        payments={payments}
        pipelineValue={pipelineValue}
        activeCount={active.length}
        hasLeads={leads.length > 0}
        onboarding={onboarding}
        autonomy={settings.lead_autonomy}
      />
      {showOnboarding && (
        <OnboardingWizard
          settings={settings}
          gmail={gmail}
          initialStep={initialStep}
          gmailFlag={gmailFlag}
        />
      )}
    </>
  );
}
