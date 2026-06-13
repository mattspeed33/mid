"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDate, formatMoney } from "@/lib/format";
import type { PaymentsData } from "@/actions/payments";
import type { Property } from "@/lib/types";

type Lens = "upcoming" | "paid" | "failed";

const KIND_LABEL: Record<string, string> = {
  first: "First payment",
  month: "Monthly",
  final: "Final (prorated)",
};

export function PaymentsView({
  data,
  properties,
}: {
  data: PaymentsData;
  properties: Property[];
}) {
  const router = useRouter();
  const [lens, setLens] = useState<Lens>("upcoming");
  const propName = new Map(properties.map((p) => [p.id, p.name]));
  const who = (propertyId: string, guest: string | null) =>
    `${propName.get(propertyId) ?? "Unit"}${guest ? ` · ${guest}` : ""}`;

  const lenses: { value: Lens; label: string; count: number }[] = [
    { value: "upcoming", label: "Upcoming", count: data.upcoming.length },
    { value: "paid", label: "Paid", count: data.paid.length },
    { value: "failed", label: "Failed", count: data.failed.length },
  ];

  function go(href?: string) {
    if (href) router.push(href);
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-line bg-app p-0.5">
          {lenses.map((l) => {
            const active = lens === l.value;
            return (
              <button
                key={l.value}
                onClick={() => setLens(l.value)}
                aria-pressed={active}
                className={`rounded-md px-3 py-1 text-[13px] transition-colors ${
                  active
                    ? "bg-surface text-ink shadow-card"
                    : "text-muted hover:text-ink"
                }`}
              >
                {l.label}
                <span className="ml-1.5 text-faint tabular-nums">{l.count}</span>
              </button>
            );
          })}
        </div>
        {lens === "upcoming" && data.upcoming.length > 0 && (
          <span className="text-[13px] text-muted">
            Upcoming total{" "}
            <span className="font-medium text-ink tabular-nums">
              {formatMoney(data.totals.upcoming)}
            </span>
          </span>
        )}
      </div>

      <div className="card mt-5 overflow-hidden">
        {lens === "upcoming" &&
          (data.upcoming.length === 0 ? (
            <Empty>No upcoming charges.</Empty>
          ) : (
            <Table head={["Due", "Guest · Property", "Type", "Amount"]}>
              {data.upcoming.map((c, i) => (
                <tr
                  key={`${c.reservation_id}-${c.dueDate}-${i}`}
                  onClick={() => go(`/reservations/${c.reservation_id}`)}
                  className={ROW}
                >
                  <Cell muted>{formatDate(c.dueDate)}</Cell>
                  <Cell>{who(c.property_id, c.guest_name)}</Cell>
                  <Cell muted>{KIND_LABEL[c.kind] ?? c.kind}</Cell>
                  <Cell amount>{formatMoney(c.amount)}</Cell>
                </tr>
              ))}
            </Table>
          ))}

        {lens === "paid" &&
          (data.paid.length === 0 ? (
            <Empty>No payments received yet.</Empty>
          ) : (
            <Table head={["Date", "Guest · Property", "Source", "Amount"]}>
              {data.paid.map((t) => (
                <tr
                  key={t.id}
                  onClick={() =>
                    go(t.reservation_id ? `/reservations/${t.reservation_id}` : undefined)
                  }
                  className={t.reservation_id ? ROW : NOROW}
                >
                  <Cell muted>{formatDate(t.date)}</Cell>
                  <Cell>{who(t.property_id ?? "", t.payee)}</Cell>
                  <Cell muted>{t.source ?? ""}</Cell>
                  <Cell income>{formatMoney(t.amount)}</Cell>
                </tr>
              ))}
            </Table>
          ))}

        {lens === "failed" &&
          (data.failed.length === 0 ? (
            <Empty>No failed payments. 🎉</Empty>
          ) : (
            <Table head={["Check-in", "Guest · Property", "", "Status"]}>
              {data.failed.map((r) => (
                <tr key={r.id} onClick={() => go(`/reservations/${r.id}`)} className={ROW}>
                  <Cell muted>{formatDate(r.check_in)}</Cell>
                  <Cell>{who(r.property_id, r.guest_name)}</Cell>
                  <Cell />
                  <td className="px-3 py-2 text-right">
                    <span className="rounded bg-expense/10 px-1.5 py-0.5 text-[12px] text-expense">
                      Payment failed
                    </span>
                  </td>
                </tr>
              ))}
            </Table>
          ))}
      </div>
    </div>
  );
}

const ROW =
  "cursor-pointer border-b border-line/70 last:border-0 hover:bg-hover/60";
const NOROW = "border-b border-line/70 last:border-0";

function Table({
  head,
  children,
}: {
  head: string[];
  children: React.ReactNode;
}) {
  return (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="border-b border-line text-left text-[12px] text-faint">
          {head.map((h, i) => (
            <th
              key={i}
              className={`px-3 py-2 font-medium ${i === head.length - 1 ? "text-right" : ""}`}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Cell({
  children,
  muted,
  amount,
  income,
}: {
  children?: React.ReactNode;
  muted?: boolean;
  amount?: boolean;
  income?: boolean;
}) {
  const cls = [
    "px-3 py-2",
    income ? "text-right tabular-nums text-income" : "",
    amount ? "text-right tabular-nums text-ink" : "",
    !amount && !income ? (muted ? "text-muted" : "text-ink") : "",
  ].join(" ");
  return <td className={cls}>{children}</td>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 py-10 text-center text-[13px] text-faint">{children}</div>
  );
}
