"use client";

import { useState, useTransition, type ReactNode } from "react";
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
import { platformColor } from "@/components/platform-badge";
import {
  DangerRow,
  DateField,
  FieldRow,
  Highlights,
  MainSection,
  MoneyField,
  RailHeader,
  RailSection,
  RecordBody,
  RecordTopBar,
  SelectField,
  Tabs,
  TextField,
  siblingNav,
  useRouter,
} from "@/components/record-view";

type Editable = Omit<Reservation, "id" | "created_at" | "updated_at">;

function nights(checkIn: string, checkOut: string): number {
  return Math.max(
    0,
    Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000),
  );
}

export function ReservationDetail({
  reservation,
  propertyName,
  siblingIds,
  linkedPayouts,
  candidates,
  activitySlot,
}: {
  reservation: Reservation;
  propertyName: string;
  siblingIds: string[];
  linkedPayouts: Transaction[];
  candidates: Transaction[];
  activitySlot: ReactNode;
}) {
  const router = useRouter();
  const [r, setR] = useState(reservation);
  const [notesDraft, setNotesDraft] = useState(reservation.notes ?? "");
  const [pending, startTransition] = useTransition();

  async function save<K extends keyof Editable>(key: K, value: Editable[K]) {
    if (r[key] === value) return;
    const prev = r;
    setR({ ...r, [key]: value });
    try {
      await updateReservation(r.id, { [key]: value } as Partial<Editable>);
    } catch (e) {
      setR(prev);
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
  const paidTone: "income" | "expense" | undefined =
    paidState === "Paid"
      ? "income"
      : paidState === "Unpaid"
        ? "expense"
        : undefined;

  const title = r.guest_name || "Reservation";
  const nav = siblingNav(siblingIds, r.id, (id) => `/reservations/${id}`);

  const rail = (
    <>
      <RailHeader
        initial={(title[0] || "R").toUpperCase()}
        tint={platformColor(r.platform)}
        title={title}
        onRename={(v) => save("guest_name", v || null)}
        meta={
          r.external_uid
            ? `${propertyName} · synced from ${r.platform}`
            : propertyName
        }
      />

      <RailSection label="Record details">
        <FieldRow icon="building" label="Property">
          <span className="block px-1.5 py-1 text-[13px] text-ink">
            {propertyName}
          </span>
        </FieldRow>
        <FieldRow icon="user" label="Guest">
          <TextField
            value={r.guest_name}
            onSave={(v) => save("guest_name", v)}
          />
        </FieldRow>
        <FieldRow icon="globe" label="Platform">
          <SelectField
            value={r.platform}
            options={PLATFORMS}
            onSave={(v) => save("platform", v as Platform)}
            renderValue={(v) => (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: platformColor(v) }}
                />
                {v}
              </span>
            )}
          />
        </FieldRow>
        <FieldRow icon="status" label="Status">
          <SelectField
            value={r.status}
            options={RESERVATION_STATUSES}
            onSave={(v) => save("status", v as ReservationStatus)}
            renderValue={(v) => v}
          />
        </FieldRow>
        <FieldRow icon="calendar" label="Check-in">
          <DateField value={r.check_in} onSave={(v) => v && save("check_in", v)} />
        </FieldRow>
        <FieldRow icon="calendar" label="Check-out">
          <DateField
            value={r.check_out}
            onSave={(v) => v && save("check_out", v)}
          />
        </FieldRow>
        <FieldRow icon="money" label="Total rent">
          <MoneyField
            value={r.total_rent}
            format={formatMoney}
            onSave={(v) => save("total_rent", v)}
          />
        </FieldRow>
      </RailSection>

      <DangerRow label="Delete reservation" onConfirm={remove} />
    </>
  );

  return (
    <div className="flex min-h-full flex-col">
      <RecordTopBar
        parent={{ label: "Reservations", href: "/reservations" }}
        title={title}
        nav={nav}
        favoriteKey={`reservation:${r.id}`}
      />
      <RecordBody rail={rail}>
        <Tabs
          tabs={[
            {
              id: "overview",
              label: "Overview",
              content: (
                <>
                  <Highlights
                    items={[
                      {
                        label: "Nights",
                        value: nights(r.check_in, r.check_out),
                      },
                      {
                        label: "Total rent",
                        value:
                          r.total_rent != null
                            ? formatMoney(r.total_rent)
                            : "—",
                      },
                      { label: "Payout", value: paidState, tone: paidTone },
                    ]}
                  />

                  <MainSection
                    title="Payout reconciliation"
                    action={
                      r.total_rent != null && (
                        <span className="text-[12px] text-faint tabular-nums">
                          {formatMoney(linkedTotal)} of{" "}
                          {formatMoney(r.total_rent)}
                        </span>
                      )
                    }
                  >
                    {linkedPayouts.length > 0 && (
                      <ul className="mb-3 divide-y divide-line overflow-hidden rounded-lg border border-line">
                        {linkedPayouts.map((t) => (
                          <li
                            key={t.id}
                            className="flex items-center justify-between px-3 py-2 text-[13px]"
                          >
                            <span className="text-muted tabular-nums">
                              {formatDate(t.date)}
                            </span>
                            <span className="flex-1 px-3 text-ink">
                              {t.payee}
                            </span>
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
                  </MainSection>
                </>
              ),
            },
            {
              id: "activity",
              label: "Activity",
              content: <MainSection title="Activity">{activitySlot}</MainSection>,
            },
            {
              id: "notes",
              label: "Notes",
              content: (
                <textarea
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  onBlur={() => save("notes", notesDraft.trim() || null)}
                  rows={8}
                  placeholder="Add notes…"
                  className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
                />
              ),
            },
          ]}
        />
      </RecordBody>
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
      <p className="text-[13px] text-muted">
        No matching income transactions found near these dates for this property.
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
        className="btn btn-secondary"
      >
        Link
      </button>
    </div>
  );
}
