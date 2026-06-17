import { listAutomations } from "@/actions/automations";
import { listTemplates } from "@/actions/templates";
import { listProperties } from "@/actions/properties";
import { PageHeader } from "@/components/page-header";
import { AutomationsView } from "@/components/automations-view";

export const dynamic = "force-dynamic";

export default async function AutomationsPage() {
  const [templates, automations, properties] = await Promise.all([
    listTemplates(),
    listAutomations(),
    listProperties(),
  ]);
  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <PageHeader
        eyebrow="Nº 04 · Automations"
        title="Automations"
        meta="Email templates + date-triggered rules with dynamic variables."
      />
      <div className="mt-6">
        <AutomationsView
          templates={templates}
          automations={automations}
          properties={properties}
        />
      </div>
    </div>
  );
}
