import Link from "next/link";
import { listProperties } from "@/actions/properties";
import { listTransactions, type TxnFilters } from "@/actions/transactions";
import { FiltersBar } from "@/components/filters-bar";
import { formatMoney, formatMonth } from "@/lib/format";
import {
  byCategory,
  byEntity,
  byMonth,
  byProperty,
  totals,
} from "@/lib/rollups";
import type { Entity } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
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
  const propName = new Map(properties.map((p) => [p.id, p.name]));

  const t = totals(transactions);
  const months = byMonth(transactions);
  const props = byProperty(transactions);
  const entities = byEntity(transactions);
  const cats = byCategory(transactions);

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <h1 className="text-[22px] font-semibold tracking-tight text-ink">
        Dashboard
      </h1>

      <div className="mt-6">
        <FiltersBar properties={properties} />
      </div>

      {transactions.length === 0 ? (
        <div className="mt-10 rounded-lg border border-dashed border-line py-16 text-center">
          <p className="text-[14px] text-muted">
            No transactions in this view.
          </p>
          <p className="mt-1 text-[13px] text-faint">
            <Link href="/transactions/upload" className="text-accent">
              Upload a statement
            </Link>{" "}
            to get started.
          </p>
        </div>
      ) : (
        <>
          {/* Quiet totals line — no hero-metric blocks. */}
          <div className="mt-7 flex flex-wrap items-baseline gap-x-8 gap-y-2 border-y border-line py-4 text-[14px]">
            <Metric label="Income" value={formatMoney(t.income)} tone="income" />
            <Metric
              label="Expenses"
              value={formatMoney(t.expense)}
              tone="expense"
            />
            <Metric
              label="Net"
              value={formatMoney(t.net)}
              tone={t.net >= 0 ? "income" : "expense"}
              strong
            />
            <span className="text-[12px] text-faint">Transfers excluded</span>
          </div>

          <RollupTable
            title="By month"
            cols={["Month", "Income", "Expenses", "Net"]}
            rows={months.map((m) => [
              formatMonth(m.month),
              formatMoney(m.income),
              formatMoney(m.expense),
              formatMoney(m.net),
            ])}
          />

          <RollupTable
            title="By property"
            cols={["Property", "Income", "Expenses", "Net"]}
            rows={props.map((p) => [
              p.propertyId
                ? (propName.get(p.propertyId) ?? "Unknown")
                : "Unassigned",
              formatMoney(p.income),
              formatMoney(p.expense),
              formatMoney(p.net),
            ])}
          />

          <RollupTable
            title="By entity"
            cols={["Entity", "Income", "Expenses", "Net"]}
            rows={entities.map((e) => [
              e.entity ?? "Unassigned",
              formatMoney(e.income),
              formatMoney(e.expense),
              formatMoney(e.net),
            ])}
          />

          <RollupTable
            title="By category"
            cols={["Category", "Total"]}
            rows={cats.map((c) => [c.category, formatMoney(c.total)])}
          />
        </>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
  strong,
}: {
  label: string;
  value: string;
  tone: "income" | "expense";
  strong?: boolean;
}) {
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="text-[12px] uppercase tracking-wider text-faint">
        {label}
      </span>
      <span
        className={`tabular-nums ${strong ? "text-[16px] font-semibold" : "text-[15px]"} ${tone === "income" ? "text-income" : "text-expense"}`}
      >
        {value}
      </span>
    </span>
  );
}

function RollupTable({
  title,
  cols,
  rows,
}: {
  title: string;
  cols: string[];
  rows: string[][];
}) {
  return (
    <section className="mt-9">
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
        {title}
      </h2>
      <div className="overflow-hidden rounded-lg border border-line">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-faint">
              {cols.map((c, i) => (
                <th
                  key={c}
                  className={`px-3 py-2 font-medium ${i > 0 ? "text-right" : ""}`}
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr
                key={ri}
                className="border-b border-line/70 last:border-0 hover:bg-hover/60"
              >
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`px-3 py-2 ${ci > 0 ? "text-right tabular-nums text-ink" : "text-ink"}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
