import { listTurnovers } from "@/actions/turnovers";
import { PageHeader } from "@/components/page-header";
import { TurnoverList } from "@/components/turnover-list";

export const dynamic = "force-dynamic";

export default async function TurnoversPage() {
  const turnovers = await listTurnovers();
  const needed = turnovers.filter((t) => t.status === "needed").length;

  return (
    <div className="mx-auto max-w-4xl px-8 py-8">
      <PageHeader
        eyebrow="Nº 06 · Turnovers"
        title="Turnovers"
        meta={
          needed > 0
            ? `${needed} ${needed === 1 ? "turnover needs" : "turnovers need"} scheduling`
            : "All caught up"
        }
      />

      <div className="mt-6">
        <TurnoverList items={turnovers} />
      </div>
    </div>
  );
}
