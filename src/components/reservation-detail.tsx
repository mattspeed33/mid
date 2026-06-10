"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  deleteReservation,
  updateReservation,
} from "@/actions/reservations";
import { linkPayout } from "@/actions/transactions";
import {
  PLATFORMS,
  RESERVATION_STATUSES,
  type Platform,
  type Reservation,
  type ReservationStatus,
  type Transaction,
} from "@/lib/types";
import { formatDate, formatMoney } from "@/lib/format";

type Editable = Omit<Reservation, "id" | "created_at" | "updated_at">;

export function ReservationDetail({
  reservation,
  propertyName,
  linkedPayouts,
  candidates,
}: {
  reservation: Reservation;
  propertyName: string;
  linkedPayouts: Transaction[];
  candidates: Transaction[];
}) {
  const router = useRouter();
  const [r, setR] = useState(reservation);
  const [pending, startTransition] = useTransition();

  async function save<K extends keyof Editable>(key: K, value: Editable[K]) {
    if (r[key] === value) return;
    const next = { ...r, [key]: value };
    setR(next);
    try {
      await updateReservation(r.id, { [key]: value } as Partial<Editable>);
    } catch (e) {
      setR(r);
      console.error(e);
    }
  }

  function remove() {
    if (!confirm("Delete this reservation? This cannot be undone.")) return;
    startTransition(async () => {
      await deleteReservation(r.id);
      router.push("/reservations");
    });
  }

  const linkedTotal = linkedPayouts.reduce((s, t) => s + Number(t.amount), 0);
  const paidState =
    r.total_rent == null
      ? linkedPayouts.length
        ? "Linked"
        : "Unlinked"
      : linkedTotal >= r.total_rent
        ? "Paid"
        : linkedPayouts.length
          ? "Partially paid"
          : "Unpaid";
  const paidColor =
    paidState === "Paid"
      ? "text-income"
      : paidState === "Unpaid"
        ? "text-expense"
        : "text-muted";

  return (
    <div className="mx-auto max-w-3xl px-8 py-8">
      <button
        onClick={() => router.push("/reservations")}
        className="mb-5 text-[13px] text-muted transition-colors hover:text-ink"
      >
        ← Reservations
      </button>

      <div className="flex items-baseline justify-between">
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">
          {r.guest_name || "Reservation"}
        </h1>
        <span className="text-[13px] text-muted">{propertyName}</span>
      </div>
      {r.external_uid && (
        <p className="mt-1 text-[12px] text-faint">
          Synced from {r.platform} iCal · dates update automatically
        </p>
      )}

      {/* Details */}
      <section className="mt-8">
        <dl className="divide-y divide-line border-y border-line">
          <TextRow
            label="Guest"
            value={r.guest_name}
            onSave={(v) => save("guest_name", v)}
          />
          <SelectRow
            label="Platform"
            value={r.platform}
            options={PLATFORMS}
            onSave={(v) => save("platform", v as Platform)}
          />
          <SelectRow
            label="Status"
            value={r.status}
            options={RESERVATION_STATUSES}
            onSave={(v) => save("status", v as ReservationStatus)}
          />
          <DateRow
            label="Check-in"
            value={r.check_in}
            onSave={(v) => v && save("check_in", v)}
          />
          <DateRow
            label="Check-out"
            value={r.check_out}
            onSave={(v) => v && save("check_out", v)}
          />
          <MoneyRow
            label="Total rent"
            value={r.total_rent}
            onSave={(v) => save("total_rent", v)}
          />
        </dl>
      </section>

      {/* Notes */}
      <section className="mt-8">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
          Notes
        </h2>
        <NotesRow value={r.notes} onSave={(v) => save("notes", v)} />
      </section>

      {/* Reconciliation */}
      <section className="mt-9">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-faint">
            Payout reconciliation
          </h2>
          <span className={`text-[13px] font-medium ${paidColor}`}>
            {paidState}
            {r.total_rent != null && (
              <span className="ml-2 font-normal text-faint">
                {formatMoney(linkedTotal)} of {formatMoney(r.total_rent)}
              </span>
            )}
          </span>
        </div>

        {linkedPayouts.length > 0 && (
          <ul className="mb-3 divide-y divide-line rounded-lg border border-line">
            {linkedPayouts.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between px-3 py-2 text-[13px]"
              >
                <span className="text-muted tabular-nums">
                  {formatDate(t.date)}
                </span>
                <span className="flex-1 px-3 text-ink">{t.payee}</span>
                <span className="tabular-nums text-income">
                  {formatMoney(t.amount)}
                </span>
                <button
                  onClick={() =>
                    startTransition(async () => {
                      await linkPayout(t.id, null);
                      router.refresh();
                    })
                  }
                  className="ml-3 text-[12px] text-muted transition-colors hover:text-expense"
                >
                  Unlink
                </button>
              </li>
            ))}
          </ul>
        )}

        <LinkPayout
          candidates={candidates}
          disabled={pending}
          onLink={(txnId) =>
            startTransition(async () => {
              await linkPayout(txnId, r.id);
              router.refresh();
            })
          }
        />
      </section>

      <div className="mt-12 border-t border-line pt-5">
        <button
          onClick={remove}
          className="text-[13px] text-expense transition-opacity hover:opacity-80"
        >
          Delete reservation
        </button>
      </div>
    </div>
  );
}

/* ---------- reconciliation picker ---------- */

function LinkPayout({
  candidates,
  onLink,
  disabled,
}: {
  candidates: Transaction[];
  onLink: (txnId: string) => void;
  disabled: boolean;
}) {
  const [sel, setSel] = useState("");
  if (candidates.length === 0) {
    return (
      <p className="text-[13px] text-faint">
        No matching income transactions found near these dates for this
        property.
      </p>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <select
        value={sel}
        onChange={(e) => setSel(e.target.value)}
        className="flex-1 rounded-md border border-line bg-app px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
      >
        <option value="">Link an income transaction…</option>
        {candidates.map((t) => (
          <option key={t.id} value={t.id}>
            {formatDate(t.date)} · {t.payee} · {formatMoney(t.amount)}
          </option>
        ))}
      </select>
      <button
        disabled={!sel || disabled}
        onClick={() => sel && onLink(sel)}
        className="rounded-md border border-line px-3 py-1.5 text-[13px] text-ink transition-colors hover:bg-hover disabled:opacity-50"
      >
        Link
      </button>
    </div>
  );
}

/* ---------- field primitives ---------- */

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 py-2.5">
      <dt className="w-32 shrink-0 text-[13px] text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-[14px] text-ink">{children}</dd>
    </div>
  );
}

function TextRow({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string | null;
  onSave: (v: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  return (
    <Row label={label}>
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false);
            onSave(draft.trim() || null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setDraft(value ?? "");
              setEditing(false);
            }
          }}
          className="w-full rounded border border-accent bg-app px-2 py-1 text-[14px] text-ink outline-none"
        />
      ) : (
        <button
          onClick={() => {
            setDraft(value ?? "");
            setEditing(true);
          }}
          className={`-mx-2 w-full rounded px-2 py-1 text-left transition-colors hover:bg-hover ${value ? "text-ink" : "text-faint"}`}
        >
          {value || "Add"}
        </button>
      )}
    </Row>
  );
}

function SelectRow({
  label,
  value,
  options,
  onSave,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onSave: (v: string) => void;
}) {
  return (
    <Row label={label}>
      <select
        value={value}
        onChange={(e) => onSave(e.target.value)}
        className="-ml-2 rounded border border-transparent bg-transparent px-2 py-1 text-[14px] text-ink transition-colors hover:border-line focus:border-accent"
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Row>
  );
}

function DateRow({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (v: string) => void;
}) {
  return (
    <Row label={label}>
      <input
        type="date"
        value={value}
        onChange={(e) => onSave(e.target.value)}
        className="-ml-2 rounded border border-transparent bg-transparent px-2 py-1 text-[14px] tabular-nums text-ink transition-colors hover:border-line focus:border-accent"
      />
    </Row>
  );
}

function MoneyRow({
  label,
  value,
  onSave,
}: {
  label: string;
  value: number | null;
  onSave: (v: number | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value?.toString() ?? "");
  return (
    <Row label={label}>
      {editing ? (
        <input
          autoFocus
          inputMode="decimal"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false);
            const n = parseFloat(draft.replace(/[$,\s]/g, ""));
            onSave(Number.isFinite(n) ? n : null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              setDraft(value?.toString() ?? "");
              setEditing(false);
            }
          }}
          className="w-40 rounded border border-accent bg-app px-2 py-1 text-[14px] tabular-nums text-ink outline-none"
        />
      ) : (
        <button
          onClick={() => {
            setDraft(value?.toString() ?? "");
            setEditing(true);
          }}
          className={`-mx-2 rounded px-2 py-1 text-left tabular-nums transition-colors hover:bg-hover ${value != null ? "text-ink" : "text-faint"}`}
        >
          {value != null ? formatMoney(value) : "Add"}
        </button>
      )}
    </Row>
  );
}

function NotesRow({
  value,
  onSave,
}: {
  value: string | null;
  onSave: (v: string | null) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  return (
    <textarea
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onSave(draft.trim() || null)}
      rows={3}
      placeholder="Add notes…"
      className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[14px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
    />
  );
}
