"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { findDuplicates, saveTransactions } from "@/actions/transactions";
import type { Category, Property, ReviewRow } from "@/lib/types";
import { formatDate, formatSigned } from "@/lib/format";
import { CategorySelect, PropertySelect } from "./category-select";

export function ReviewTable({
  initialRows,
  properties,
  source,
}: {
  initialRows: ReviewRow[];
  properties: Property[];
  source: string;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<ReviewRow[]>(initialRows);
  const [dupes, setDupes] = useState<Set<number> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const propOptions = properties.map((p) => ({ id: p.id, name: p.name }));

  function patch(i: number, patch: Partial<ReviewRow>) {
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  async function checkThenMaybeSave() {
    setError(null);
    setSaving(true);
    try {
      const dupeIdx = await findDuplicates(
        rows.map((r) => ({ date: r.date, payee: r.payee, amount: r.amount })),
      );
      if (dupeIdx.length > 0) {
        setDupes(new Set(dupeIdx)); // show the warning, require a choice
        setSaving(false);
        return;
      }
      await doSave(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setSaving(false);
    }
  }

  async function doSave(toSave: ReviewRow[]) {
    setSaving(true);
    setError(null);
    try {
      const count = await saveTransactions(toSave, source);
      router.push(`/transactions?imported=${count}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
      setSaving(false);
    }
  }

  const dupeCount = dupes?.size ?? 0;
  const nonDupeRows = dupes
    ? rows.filter((_, i) => !dupes.has(i))
    : rows;

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-[13px] text-muted">
          {rows.length} transactions from{" "}
          <span className="text-ink">{source}</span>. Review the suggested
          category and property, then save.
        </p>
        {!dupes && (
          <button
            onClick={checkThenMaybeSave}
            disabled={saving}
            className="rounded-md bg-accent px-3.5 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {saving ? "Checking…" : "Save all"}
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-md bg-expense/10 px-3 py-2 text-[13px] text-expense">
          {error}
        </div>
      )}

      {dupes && (
        <div className="mb-4 rounded-md border border-line bg-surface px-4 py-3">
          <p className="text-[13px] text-ink">
            {dupeCount} of these {rows.length} transactions already exist (same
            date, payee, and amount). They are highlighted below.
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              onClick={() => doSave(nonDupeRows)}
              disabled={saving || nonDupeRows.length === 0}
              className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              Skip duplicates, save {nonDupeRows.length}
            </button>
            <button
              onClick={() => doSave(rows)}
              disabled={saving}
              className="rounded-md border border-line px-3 py-1.5 text-[13px] text-ink transition-colors hover:bg-hover disabled:opacity-50"
            >
              Import all {rows.length} anyway
            </button>
            <button
              onClick={() => setDupes(null)}
              disabled={saving}
              className="px-3 py-1.5 text-[13px] text-muted transition-colors hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-line">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-faint">
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Payee</th>
              <th className="px-3 py-2 text-right font-medium">Amount</th>
              <th className="px-3 py-2 font-medium">Category</th>
              <th className="px-3 py-2 font-medium">Property</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const isDupe = dupes?.has(i);
              return (
                <tr
                  key={i}
                  className={`border-b border-line/70 last:border-0 ${isDupe ? "bg-expense/5" : "hover:bg-hover/60"}`}
                >
                  <td className="whitespace-nowrap px-3 py-2 text-muted tabular-nums">
                    {formatDate(r.date)}
                  </td>
                  <td className="px-3 py-2">
                    <span className="text-ink">{r.payee}</span>
                    {isDupe && (
                      <span className="ml-2 text-[11px] text-expense">
                        duplicate
                      </span>
                    )}
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${r.amount < 0 ? "text-expense" : "text-income"}`}
                  >
                    {formatSigned(r.amount)}
                  </td>
                  <td className="px-3 py-2">
                    <CategorySelect
                      value={r.category}
                      onChange={(v: Category) => patch(i, { category: v })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <PropertySelect
                      value={r.property_id}
                      properties={propOptions}
                      onChange={(v) => patch(i, { property_id: v })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
