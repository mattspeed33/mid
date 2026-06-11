import { listTemplates } from "@/actions/templates";
import { PageHeader } from "@/components/page-header";
import { TemplatesManager } from "@/components/templates-manager";

export const dynamic = "force-dynamic";

export default async function AutomationsPage() {
  const templates = await listTemplates();
  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <PageHeader
        title="Automations"
        meta="Email templates with dynamic variables — sent manually or on a schedule."
      />
      <div className="mt-6">
        <TemplatesManager initial={templates} />
      </div>
    </div>
  );
}
