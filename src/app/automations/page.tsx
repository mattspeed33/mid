import { listAutomations } from "@/actions/automations";
import { listTemplates } from "@/actions/templates";
import { listProperties } from "@/actions/properties";
import { isStripeReady } from "@/actions/stripe";
import { PageHeader } from "@/components/page-header";
import { AutomationsView } from "@/components/automations-view";

export const dynamic = "force-dynamic";

export default async function AutomationsPage() {
  // stripeReady lets a rule warn *before* it silently fails to make a payment
  // link, rather than after an approval has already gone out.
  const [templates, automations, properties, stripeReady] = await Promise.all([
    listTemplates(),
    listAutomations(),
    listProperties(),
    isStripeReady(),
  ]);
  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <PageHeader
        eyebrow="Nº 04 · Automations"
        title="Automations"
        meta="Email templates + rules that fire on a date or on approval."
      />
      <div className="mt-6">
        <AutomationsView
          templates={templates}
          automations={automations}
          properties={properties}
          stripeReady={stripeReady}
        />
      </div>
    </div>
  );
}
