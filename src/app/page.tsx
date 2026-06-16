import { listLeads, getLeadIngestAddress } from "@/actions/leads";
import { listProperties } from "@/actions/properties";
import { getSettings } from "@/actions/settings";
import { getFfStatus } from "@/actions/ff-connect";
import { computeAgentMetrics, listAiActivity } from "@/actions/agent-activity";
import { AgentHome } from "@/components/agent-home";
import type { OnboardingStep } from "@/components/onboarding-checklist";

export const dynamic = "force-dynamic";

// The home screen is the AI activity dashboard — it proves the AI earned its keep
// and hands off to the full pipeline board at /pipeline.
export default async function HomePage() {
  const [leads, properties, settings, ff, metrics, activity, ingestAddress] =
    await Promise.all([
      listLeads(),
      listProperties(),
      getSettings(),
      getFfStatus(),
      computeAgentMetrics(),
      listAiActivity(12),
      getLeadIngestAddress(),
    ]);

  const active = leads.filter((l) => l.stage !== "lost");
  const attention = active.filter((l) => l.needs_attention);
  const stageCounts: Record<string, number> = {};
  for (const l of active) stageCounts[l.stage] = (stageCounts[l.stage] ?? 0) + 1;

  // First-run activation — real account state drives each step.
  const onboarding: OnboardingStep[] = [
    {
      label: "Connect Furnished Finder",
      description: "Let the agent read your inquiries and post your replies.",
      href: "/settings",
      cta: "Connect",
      done: ff.status === "connected",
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
    <AgentHome
      companyName={settings.company_name}
      metrics={metrics}
      activity={activity}
      attention={attention}
      stageCounts={stageCounts}
      activeCount={active.length}
      ingestAddress={ingestAddress}
      hasLeads={leads.length > 0}
      onboarding={onboarding}
    />
  );
}
