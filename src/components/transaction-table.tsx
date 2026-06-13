"use client";

import { useState } from "react";
import Link from "next/link";
import { updateTransaction } from "@/actions/transactions";
import type { Category, Property, Transaction } from "@/lib/types";
import { formatDate, formatSigned } from "@/lib/format";
import { RecordToast } from "./record-view";
import { CategorySelect, PropertySelect } from "./category-select";

// Saved transactions, with inline category/property reassignment.
export function TransactionTable({
  initialRows,
  properties,
}: {
  initialRows: Transaction[];
  properties: Property[];
}) {
  const [rows, setRows] = useState(initialRows);
  const [toast, setToast] = useState<string | null>(null);
  const propOptions = properties.map((p) => ({ id: p.id, name: p.name }));
  const entityByProperty = new Map(properties.map((p) => [p.id, p.entity]));

  async function update(id: string, patch: Partial<Transaction>) {
    const prev = rows; // snapshot to roll back to if the save fails
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    try {
      await updateTransaction(id, patch);
    } catch (e) {
      setRows(prev); // optimistic edit didn't persist — undo it
      setToast("Couldn't save that change — check your connection.");
      console.error(e);
    }
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-16 text-center">
        <p className="text-[14px] text-muted">No transactions match.</p>
        <p className="mt-1 text-[13px] text-faint">
          Adjust the filters, or{" "}
          <Link href="/transactions/upload" className="text-accent">
            upload a statement
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="card overflow-hidden">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-faint">
            <th className="px-3 py-2 font-medium">Date</th>
            <th className="px-3 py-2 font-medium">Payee</th>
            <th className="px-3 py-2 text-right font-medium">Amount</th>
            <th className="px-3 py-2 font-medium">Category</th>
            <th className="px-3 py-2 font-medium">Property</th>
            <th className="px-3 py-2 font-medium">Source</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              className="border-b border-line/70 last:border-0 hover:bg-hover/60"
            >
              <td className="whitespace-nowrap px-3 py-2 text-muted tabular-nums">
                {formatDate(r.date)}
              </td>
              <td className="max-w-[220px] px-3 py-2">
                <div className="truncate text-ink" title={r.reference ?? ""}>
                  {r.payee}
                </div>
              </td>
              <td
                className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${r.amount < 0 ? "text-expense" : "text-income"}`}
              >
                {formatSigned(r.amount)}
              </td>
              <td className="w-44 px-3 py-2">
                <CategorySelect
                  value={r.category}
                  onChange={(v: Category) => update(r.id, { category: v })}
                />
              </td>
              <td className="w-44 px-3 py-2">
                <PropertySelect
                  value={r.property_id}
                  properties={propOptions}
                  onChange={(v) =>
                    update(r.id, {
                      property_id: v,
                      entity: v ? (entityByProperty.get(v) ?? null) : null,
                    })
                  }
                />
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-faint">
                {r.source ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
