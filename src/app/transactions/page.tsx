import Link from "next/link";
import { listProperties } from "@/actions/properties";
import { listTransactions, type TxnFilters } from "@/actions/transactions";
import { FiltersBar } from "@/components/filters-bar";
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

  const [transactions, properties] = await Promise.all([
    listTransactions(filters),
    listProperties(),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">
            Transactions
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            {transactions.length}{" "}
            {transactions.length === 1 ? "transaction" : "transactions"}
          </p>
        </div>
        <Link
          href="/transactions/upload"
          className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
        >
          Upload statement
        </Link>
      </header>

      {sp.imported && (
        <div className="mt-5 rounded-md bg-income/10 px-3 py-2 text-[13px] text-income">
          Imported {sp.imported}{" "}
          {sp.imported === "1" ? "transaction" : "transactions"}.
        </div>
      )}

      <div className="mt-6">
        <FiltersBar properties={properties} />
      </div>

      <div className="mt-5">
        <TransactionTable initialRows={transactions} properties={properties} />
      </div>
    </div>
  );
}
