import Link from "next/link";
import { listProperties } from "@/actions/properties";
import { listTransactions, type TxnFilters } from "@/actions/transactions";
import { getEntityPrefsMap, getSettings } from "@/actions/settings";
import { FiltersBar } from "@/components/filters-bar";
import { PageHeader } from "@/components/page-header";
import { TransactionTable } from "@/components/transaction-table";
import type { Entity } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const filters: TxnFilters = {
    from: sp.from || undefined,
    to: sp.to || undefined,
    propertyId: sp.propertyId || undefined,
    entity: (sp.entity as Entity) || undefined,
  };

  const [transactions, properties, entityPrefs, settings] = await Promise.all([
    listTransactions(filters),
    listProperties(),
    getEntityPrefsMap(),
    getSettings(),
  ]);
  const entityLabels = Object.fromEntries(
    Object.entries(entityPrefs).map(([k, v]) => [k, v.label]),
  );

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <PageHeader
        eyebrow="Nº 09 · Transactions"
        title="Transactions"
        meta={`${transactions.length} ${transactions.length === 1 ? "transaction" : "transactions"}`}
        action={
          <Link href="/transactions/upload" className="btn btn-primary">
            Upload statement
          </Link>
        }
      />

      {sp.imported && (
        <div className="mt-5 rounded-md bg-income/10 px-3 py-2 text-[13px] text-income-strong">
          Imported {sp.imported}{" "}
          {sp.imported === "1" ? "transaction" : "transactions"}.
        </div>
      )}

      <div className="mt-6">
        <FiltersBar
          properties={properties}
          entityLabels={entityLabels}
          fiscalStartMonth={settings.fiscal_year_start_month}
        />
      </div>

      <div className="mt-5">
        <TransactionTable initialRows={transactions} properties={properties} />
      </div>
    </div>
  );
}
