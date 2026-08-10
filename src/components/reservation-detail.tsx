"use client";

import { useState, useTransition, type ReactNode } from "react";
import {
  deleteReservation,
  updateReservation,
} from "@/actions/reservations";
import { linkPayout } from "@/actions/transactions";
import { generateCheckoutLink } from "@/actions/stripe";
import { reconcileReservationPayments } from "@/actions/reconcile";
import { generateLease, sendLease } from "@/actions/leases";
import {
  generateIntakeLink,
  sendIntakeLink,
  updateIntakeField,
} from "@/actions/guest-intake";
import {
  PLATFORMS,
  type BookingRequest,
  type GuestIntake,
  type IntakeEditable,
  type Lease,
  type Platform,
  type Reservation,
  type ReservationConflict,
  type Transaction,
  type Turnover,
} from "@/lib/types";
import { Badge } from "@/components/status";
import { TURNOVER_STATUS_META } from "@/components/turnover-list";
import Link from "next/link";
import { reservationPhase } from "@/lib/reservation-phase";
import { ConflictNotice } from "@/components/conflict-notice";
import { formatDate, formatMoney } from "@/lib/format";
import { fieldLabel } from "@/lib/field-labels";
import { paidToDate, payTone } from "@/lib/payment-status";
import { buildLifecycle } from "@/lib/reservation-lifecycle";
import { LifecycleChecklist } from "@/components/lifecycle-checklist";
import {
  buildMonthlyPlan,
  buildPaymentSchedule,
  computeReservationTotal,
  nightsBetween,
} from "@/lib/pricing";
import { platformColor } from "@/components/platform-badge";
import { PlatformIcon } from "@/components/platform-icon";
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
  RecordToast,
  RecordTopBar,
  SelectField,
  Tabs,
  TextField,
  siblingNav,
  useRouter,
} from "@/components/record-view";

type Editable = Omit<Reservation, "id" | "created_at" | "updated_at">;

// Where the guest is in the intake, in one line the operator can scan.
function intakeStatusLabel(intake: GuestIntake | null): string {
  if (!intake) return "Not sent";
  if (intake.status === "submitted" && intake.submitted_at)
    return `Submitted ${formatDate(intake.submitted_at.slice(0, 10))}`;
  if (intake.status === "opened" && intake.opened_at)
    return `Opened ${formatDate(intake.opened_at.slice(0, 10))}`;
  return `Sent ${formatDate(intake.created_at.slice(0, 10))}`;
}

const PRICING_INPUTS: (keyof Editable)[] = [
  "check_in",
  "check_out",
  "monthly_rent",
  "cleaning_fee",
  "pet_fee",
];

export function ReservationDetail({
  reservation,
  propertyName,
  siblingIds,
  linkedPayouts,
  candidates,
  lease,
  turnover,
  intake,
  request,
  stripeCustomerUrl,
  activitySlot,
  conversationSlot,
  messageCount,
  basis,
}: {
  reservation: Reservation;
  propertyName: string;
  siblingIds: string[];
  linkedPayouts: Transaction[];
  candidates: Transaction[];
  lease: Lease | null;
  turnover: Turnover | null;
  // Null for manual and iCal-synced bookings, which never had a portal request.
  request: BookingRequest | null;
  intake: GuestIntake | null;
  // Null until the guest actually checks out — there's no customer before then.
  stripeCustomerUrl: string | null;
  activitySlot: ReactNode;
  conversationSlot: ReactNode;
  messageCount: number;
  basis: number;
}) {
  const router = useRouter();
  const [r, setR] = useState(reservation);
  const [notesDraft, setNotesDraft] = useState(reservation.notes ?? "");
  const [toast, setToast] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ReservationConflict | null>(null);
  const [saving, setSaving] = useState<keyof Editable | null>(null);
  const [generating, setGenerating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [leaseState, setLeaseState] = useState<Lease | null>(lease);
  const [leaseBusy, setLeaseBusy] = useState<null | "gen" | "send">(null);
  const [intakeState, setIntakeState] = useState<GuestIntake | null>(intake);
  const [intakeBusy, setIntakeBusy] = useState<null | "send" | "copy">(null);
  const [savingIntake, setSavingIntake] = useState<keyof IntakeEditable | null>(
    null,
  );
  const [pending, startTransition] = useTransition();
  // Held here rather than inside Tabs so the lifecycle checklist can send you to
  // the tab that clears a pending step.
  const [tab, setTab] = useState("overview");

  // Intake fields live on guest_intakes, not reservations, so they save through
  // their own action — but the optimistic/rollback/toast shape matches save().
  async function saveIntake<K extends keyof IntakeEditable>(
    key: K,
    value: IntakeEditable[K],
  ) {
    if (!intakeState || intakeState[key] === value) return;
    setSavingIntake(key);
    const prev = intakeState;
    setIntakeState({ ...intakeState, [key]: value });
    try {
      const res = await updateIntakeField(r.id, { [key]: value });
      if (!res.ok) {
        setIntakeState(prev);
        setToast(res.error ?? `Couldn't save ${fieldLabel(key)}.`);
      }
    } catch (e) {
      setIntakeState(prev);
      setToast(`Couldn't save ${fieldLabel(key)} — check your connection.`);
      console.error(e);
    } finally {
      setSavingIntake(null);
    }
  }

  async function doSendIntake() {
    setIntakeBusy("send");
    try {
      const res = await sendIntakeLink(r.id);
      if (res.ok) {
        setToast("Guest-details form emailed.");
        router.refresh();
      } else {
        setToast(res.error || "Couldn't send the form.");
      }
    } finally {
      setIntakeBusy(null);
    }
  }

  async function doCopyIntakeLink() {
    setIntakeBusy("copy");
    try {
      const res = await generateIntakeLink(r.id);
      if (!res.ok || !res.url) {
        setToast(res.error || "Couldn't build the link.");
        return;
      }
      await navigator.clipboard.writeText(res.url);
      setToast("Link copied.");
      if (!intakeState && res.intake) setIntakeState(res.intake);
    } catch {
      setToast("Couldn't copy to the clipboard.");
    } finally {
      setIntakeBusy(null);
    }
  }

  async function doGenerateLease() {
    setLeaseBusy("gen");
    try {
      const res = await generateLease(r.id);
      if (res.ok && res.lease) {
        setLeaseState(res.lease);
        setR((cur) => ({ ...cur, lease_url: cur.lease_url }));
        setToast("Lease generated.");
        router.refresh();
      } else {
        setToast(res.error || "Couldn't generate the lease.");
      }
    } finally {
      setLeaseBusy(null);
    }
  }

  async function doSendLease() {
    setLeaseBusy("send");
    try {
      const res = await sendLease(r.id);
      if (res.ok) {
        setLeaseState((cur) =>
          cur && cur.status !== "signed" ? { ...cur, status: "sent" } : cur,
        );
        setToast("Lease emailed to the guest.");
      } else {
        setToast(res.error || "Couldn't send the lease.");
      }
    } finally {
      setLeaseBusy(null);
    }
  }

  // Ask Stripe what actually happened, rather than trusting that every webhook
  // arrived. The button exists because a missed delivery is otherwise invisible.
  async function doReconcile() {
    setSyncing(true);
    try {
      const res = await reconcileReservationPayments(r.id);
      if (!res.ok) {
        setToast(res.error || "Couldn't sync from Stripe.");
        return;
      }
      const parts: string[] = [];
      if (res.imported > 0)
        parts.push(
          `Recorded ${res.imported} payment${res.imported === 1 ? "" : "s"} (${formatMoney(res.paidTotal)}).`,
        );
      else if (res.alreadyKnown > 0) parts.push("Already up to date.");
      else parts.push("Stripe has no payments for this reservation yet.");
      if (res.warnings.length) parts.push(res.warnings[0]);
      setToast(parts.join(" "));
      router.refresh();
    } catch (e) {
      setToast("Couldn't reach Stripe.");
      console.error(e);
    } finally {
      setSyncing(false);
    }
  }

  async function generateLink() {
    setGenerating(true);
    try {
      const res = await generateCheckoutLink(r.id);
      if (res.ok && res.url) {
        setR((cur) => ({ ...cur, checkout_url: res.url! }));
        setToast("Stripe payment link created.");
      } else {
        setToast(res.error || "Couldn't create the payment link.");
      }
    } finally {
      setGenerating(false);
    }
  }

  async function save<K extends keyof Editable>(key: K, value: Editable[K]) {
    if (r[key] === value) return;
    setSaving(key);
    setConflict(null);
    const prev = r;
    // Mirror the server's pricing rules locally for instant feedback (same pure
    // formula, so they agree): editing the total marks it custom; clearing that
    // flag or changing a pricing input re-derives the total.
    const next = { ...r, [key]: value };
    if (key === "total_rent") {
      next.rent_is_custom = true;
    } else if (key === "rent_is_custom" && value === false) {
      next.total_rent = computeReservationTotal(next, basis);
    } else if (PRICING_INPUTS.includes(key) && !next.rent_is_custom) {
      next.total_rent = computeReservationTotal(next, basis);
    }
    setR(next);
    try {
      const res = await updateReservation(r.id, {
        [key]: value,
      } as Partial<Editable>);
      if (!res.ok) {
        // Overlapping dates were rejected — undo the optimistic edit and warn.
        setR(prev);
        setConflict(res.conflict);
      }
    } catch (e) {
      setR(prev);
      if (key === "notes") setNotesDraft(prev.notes ?? "");
      setToast(`Couldn't save ${fieldLabel(key)} — check your connection.`);
      console.error(e);
    } finally {
      setSaving(null);
    }
  }

  // Reject an inverted stay (check-out on or before check-in) before it persists.
  function saveDate(key: "check_in" | "check_out", v: string) {
    if (!v) return;
    const ci = key === "check_in" ? v : r.check_in;
    const co = key === "check_out" ? v : r.check_out;
    if (Date.parse(co) <= Date.parse(ci)) {
      setToast("Check-out must be after check-in.");
      return;
    }
    save(key, v);
  }

  function remove() {
    startTransition(async () => {
      await deleteReservation(r.id);
      router.push("/reservations");
    });
  }

  const linkedTotal = linkedPayouts.reduce((s, t) => s + Number(t.amount), 0);
  // Paid-to-date, not paid-in-full. A three-month stay isn't "unpaid" in month
  // one — what matters is whether the guest is current on the schedule so far.
  const pay = paidToDate(r, linkedTotal, basis);
  const paidState = pay.label;
  const paidTone = payTone(pay.state);

  // Built from live component state (leaseState, not the lease prop) so that
  // generating or sending a lease updates the checklist without a refetch.
  const lifecycle = buildLifecycle({
    reservation: r,
    request,
    lease: leaseState,
    pay,
    linkedPayouts,
    turnover,
  });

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
            busy={saving === "guest_name"}
            onSave={(v) => save("guest_name", v)}
          />
        </FieldRow>
        <FieldRow icon="mail" label="Email">
          <TextField
            value={r.guest_email}
            busy={saving === "guest_email"}
            onSave={(v) => save("guest_email", v)}
          />
        </FieldRow>
        <FieldRow icon="globe" label="Platform">
          <SelectField
            value={r.platform}
            options={PLATFORMS}
            busy={saving === "platform"}
            onSave={(v) => save("platform", v as Platform)}
            renderValue={(v) => (
              <span className="inline-flex items-center gap-2">
                <PlatformIcon platform={v} />
                {v}
              </span>
            )}
          />
        </FieldRow>
        <FieldRow icon="status" label="Status">
          <span className="block px-1.5 py-1 text-[13px] text-ink">
            {reservationPhase(
              r.check_in,
              r.check_out,
              new Date().toISOString().slice(0, 10),
            )}
          </span>
        </FieldRow>
        <FieldRow icon="calendar" label="Check-in">
          <DateField
            value={r.check_in}
            busy={saving === "check_in"}
            onSave={(v) => saveDate("check_in", v)}
          />
        </FieldRow>
        <FieldRow icon="calendar" label="Check-out">
          <DateField
            value={r.check_out}
            busy={saving === "check_out"}
            onSave={(v) => saveDate("check_out", v)}
          />
        </FieldRow>
        {turnover && (
          <FieldRow icon="status" label="Turnover">
            <Link
              href="/turnovers"
              className="inline-flex items-center gap-2 px-1.5 py-1 hover:opacity-80"
            >
              <Badge tone={TURNOVER_STATUS_META[turnover.status].tone}>
                {TURNOVER_STATUS_META[turnover.status].label}
              </Badge>
            </Link>
          </FieldRow>
        )}
        {conflict && (
          <div className="px-1 pt-1">
            <ConflictNotice
              conflict={conflict}
              onDismiss={() => setConflict(null)}
            />
          </div>
        )}
      </RailSection>

      <RailSection label="Guest details">
        <FieldRow icon="calendar" label="Date of birth">
          {/* "" renders as the empty native date input — DateField's value is
              non-null because reservation dates always are; a DOB may not be. */}
          <DateField
            value={intakeState?.date_of_birth ?? ""}
            busy={savingIntake === "date_of_birth"}
            onSave={(v) => saveIntake("date_of_birth", v || null)}
          />
        </FieldRow>
        <FieldRow icon="phone" label="Phone">
          <TextField
            value={intakeState?.phone ?? null}
            busy={savingIntake === "phone"}
            onSave={(v) => saveIntake("phone", v)}
          />
        </FieldRow>
        <FieldRow icon="building" label="Employer">
          <TextField
            value={intakeState?.employer ?? null}
            busy={savingIntake === "employer"}
            onSave={(v) => saveIntake("employer", v)}
          />
        </FieldRow>
        <FieldRow icon="phone" label="Employer phone">
          <TextField
            value={intakeState?.employer_phone ?? null}
            busy={savingIntake === "employer_phone"}
            onSave={(v) => saveIntake("employer_phone", v)}
          />
        </FieldRow>
        <FieldRow icon="note" label="ID document">
          {intakeState?.id_doc_path ? (
            // Opens /api/guest-doc/<id>, which mints a 5-minute signed URL —
            // there is no durable link to a guest's ID anywhere.
            <a
              href={`/api/guest-doc/${intakeState.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="block truncate px-1.5 py-1 text-[13px] text-ink hover:text-accent"
            >
              {intakeState.id_doc_name ?? "View document"} ↗
            </a>
          ) : (
            <span className="block px-1.5 py-1 text-[13px] text-faint">
              Not uploaded yet
            </span>
          )}
        </FieldRow>
        <FieldRow icon="clock" label="Status">
          <span className="block px-1.5 py-1 text-[13px] text-ink">
            {intakeStatusLabel(intakeState)}
          </span>
        </FieldRow>
        <div className="flex flex-wrap items-center gap-x-3 px-1 pt-1">
          <button
            onClick={doSendIntake}
            disabled={intakeBusy !== null || !r.guest_email}
            className="text-[12px] text-accent transition-opacity hover:opacity-80 disabled:opacity-50"
          >
            {intakeBusy === "send"
              ? "Sending…"
              : intakeState
                ? "Resend the form"
                : "Send the guest-details form"}
          </button>
          <button
            onClick={doCopyIntakeLink}
            disabled={intakeBusy !== null}
            className="text-[12px] text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            {intakeBusy === "copy" ? "Copying…" : "Copy link"}
          </button>
          {!r.guest_email && (
            <span className="text-[12px] text-faint">
              Add a guest email to send it
            </span>
          )}
        </div>
      </RailSection>

      <RailSection label="Booking links">
        <FieldRow icon="note" label="Lease URL">
          <TextField
            value={r.lease_url}
            busy={saving === "lease_url"}
            onSave={(v) => save("lease_url", v)}
          />
        </FieldRow>
        <FieldRow icon="money" label="Payment link">
          <TextField
            value={r.checkout_url}
            busy={saving === "checkout_url"}
            onSave={(v) => save("checkout_url", v)}
          />
        </FieldRow>
        <div className="px-1 pt-1">
          <button
            onClick={generateLink}
            disabled={generating || r.monthly_rent == null}
            className="text-[12px] text-accent transition-opacity hover:opacity-80 disabled:opacity-50"
          >
            {generating
              ? "Generating…"
              : r.checkout_url
                ? "Regenerate Stripe subscription link"
                : "Generate Stripe subscription link"}
          </button>
          {r.monthly_rent != null && (
            <span className="ml-2 text-[12px] text-faint">
              {formatMoney(r.monthly_rent)}/mo · first{" "}
              {formatMoney(
                r.monthly_rent + (r.cleaning_fee ?? 0) + (r.pet_fee ?? 0),
              )}
            </span>
          )}
        </div>
      </RailSection>

      <DangerRow label="Delete reservation" onConfirm={remove} />
    </>
  );

  return (
    <div className="flex min-h-full flex-col">
      <RecordTopBar
        eyebrow="Reservation"
        parent={{ label: "Reservations", href: "/reservations" }}
        title={title}
        nav={nav}
        favoriteKey={`reservation:${r.id}`}
      />
      <RecordBody rail={rail}>
        <Tabs
          active={tab}
          onActiveChange={setTab}
          tabs={[
            {
              id: "overview",
              label: "Overview",
              content: (
                <>
                  <LifecycleChecklist steps={lifecycle} onJump={setTab} />

                  <Highlights
                    items={[
                      {
                        label: "Nights",
                        value: nightsBetween(r.check_in, r.check_out),
                      },
                      {
                        label: "Total",
                        value:
                          r.total_rent != null
                            ? formatMoney(r.total_rent)
                            : "—",
                      },
                      { label: "Payout", value: paidState, tone: paidTone },
                    ]}
                  />

                  <PricingBreakdown
                    r={r}
                    saving={saving}
                    onSave={save}
                    onRecalc={() => save("rent_is_custom", false)}
                    basis={basis}
                  />
                </>
              ),
            },
            {
              id: "messages",
              label: "Messages",
              count: messageCount || undefined,
              content: (
                <MainSection title="Conversation">{conversationSlot}</MainSection>
              ),
            },
            {
              id: "activity",
              label: "Activity",
              content: <MainSection title="Activity">{activitySlot}</MainSection>,
            },
            {
              id: "payments",
              label: "Payments",
              content: (() => {
                const schedule = buildPaymentSchedule(r, basis);
                const paidCount = linkedPayouts.length;
                const today = new Date().toISOString().slice(0, 10);
                const status =
                  r.payment_status === "paid"
                    ? { label: "Paid", cls: "bg-income/10 text-income" }
                    : r.payment_status === "failed"
                      ? { label: "Payment failed", cls: "bg-expense/10 text-expense" }
                      : { label: "Not charged yet", cls: "bg-hover text-muted" };
                return (
                  <>
                    <MainSection title="Payment status">
                      <div className="card flex items-center justify-between gap-3 p-3 text-[13px]">
                        <span
                          className={`rounded px-2 py-0.5 text-[12px] ${status.cls}`}
                        >
                          {status.label}
                        </span>
                        {r.checkout_url ? (
                          <span className="flex items-center gap-3">
                            {stripeCustomerUrl && (
                              <a
                                href={stripeCustomerUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[12px] text-muted transition-colors hover:text-ink"
                              >
                                Stripe customer ↗
                              </a>
                            )}
                            <a
                              href={r.checkout_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[12px] text-accent transition-opacity hover:opacity-80"
                            >
                              Open payment link →
                            </a>
                          </span>
                        ) : (
                          <span className="text-[12px] text-faint">
                            No payment link yet
                          </span>
                        )}
                      </div>
                    </MainSection>

                    <MainSection title="Charge schedule">
                      {schedule.length === 0 ? (
                        <p className="px-1 text-[13px] text-faint">
                          Set a monthly rent to project the payment schedule.
                        </p>
                      ) : (
                        <ul className="card divide-y divide-line overflow-hidden text-[13px]">
                          {schedule.map((c, i) => {
                            const state =
                              i < paidCount
                                ? { label: "Paid", cls: "text-income" }
                                : c.dueDate < today
                                  ? { label: "Due", cls: "text-expense" }
                                  : { label: "Upcoming", cls: "text-muted" };
                            return (
                              <li
                                key={`${c.dueDate}-${i}`}
                                className="flex items-center gap-3 px-3 py-2"
                              >
                                <span className="w-24 shrink-0 text-muted tabular-nums">
                                  {formatDate(c.dueDate)}
                                </span>
                                <span className="flex-1 text-ink">
                                  {chargeLabel(c.kind)}
                                </span>
                                <span className="tabular-nums text-ink">
                                  {formatMoney(c.amount)}
                                </span>
                                <span
                                  className={`w-20 shrink-0 text-right text-[12px] ${state.cls}`}
                                >
                                  {state.label}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </MainSection>

                    <MainSection
                      title="Payout reconciliation"
                      action={
                        <span className="flex items-center gap-3">
                          {pay.state !== "unknown" && (
                            <span className="text-[12px] tabular-nums text-faint">
                              {formatMoney(pay.paid)} of {formatMoney(pay.dueToDate)}{" "}
                              due so far
                              {pay.shortfall > 0
                                ? ` · ${formatMoney(pay.shortfall)} short`
                                : ""}
                            </span>
                          )}
                          <button
                            onClick={doReconcile}
                            disabled={syncing}
                            className="shrink-0 text-[12px] text-accent transition-opacity hover:opacity-80 disabled:opacity-50"
                          >
                            {syncing ? "Syncing…" : "Sync from Stripe"}
                          </button>
                        </span>
                      }
                    >
                      {linkedPayouts.length > 0 && (
                        <ul className="mb-3 divide-y divide-line card overflow-hidden">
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
                );
              })(),
            },
            {
              id: "lease",
              label: "Lease",
              content: (() => {
                const ls = leaseState;
                const statusBadge =
                  ls?.status === "signed"
                    ? { label: "Signed", cls: "bg-income/10 text-income" }
                    : ls?.status === "sent"
                      ? { label: "Sent", cls: "bg-hover text-ink" }
                      : ls
                        ? { label: "Draft", cls: "bg-hover text-muted" }
                        : { label: "Not generated", cls: "bg-hover text-muted" };
                return (
                  <MainSection
                    title="Lease"
                    action={
                      <span
                        className={`rounded px-2 py-0.5 text-[12px] ${statusBadge.cls}`}
                      >
                        {statusBadge.label}
                      </span>
                    }
                  >
                    {!ls ? (
                      <div className="card p-4 text-[13px]">
                        <p className="text-muted">
                          Generate a lease for this reservation from your lease
                          template (Settings → Lease). The guest can sign it at a
                          private link.
                        </p>
                        <button
                          onClick={doGenerateLease}
                          disabled={leaseBusy === "gen"}
                          className="btn btn-primary mt-3 disabled:opacity-50"
                        >
                          {leaseBusy === "gen" ? "Generating…" : "Generate lease"}
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3">
                        <div className="card flex flex-col gap-2 p-4 text-[13px]">
                          {ls.status === "signed" ? (
                            <p className="text-income">
                              ✓ Signed by{" "}
                              <span className="text-ink">{ls.signer_name}</span>
                              {ls.signed_at
                                ? ` on ${formatDate(ls.signed_at.slice(0, 10))}`
                                : ""}
                              .
                            </p>
                          ) : (
                            <p className="text-muted">
                              Awaiting the guest&apos;s signature.
                            </p>
                          )}
                          {r.lease_url && (
                            <div className="flex items-center gap-3">
                              <a
                                href={r.lease_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="truncate text-[12px] text-accent hover:opacity-80"
                              >
                                {r.lease_url}
                              </a>
                              <button
                                onClick={() => {
                                  navigator.clipboard?.writeText(r.lease_url!);
                                  setToast("Lease link copied.");
                                }}
                                className="shrink-0 text-[12px] text-muted hover:text-ink"
                              >
                                Copy
                              </button>
                              <a
                                href={`/lease/${ls.token}/pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="shrink-0 text-[12px] text-accent hover:opacity-80"
                              >
                                PDF
                              </a>
                            </div>
                          )}
                          <div className="flex gap-2 pt-1">
                            {ls.status !== "signed" && (
                              <button
                                onClick={doSendLease}
                                disabled={leaseBusy === "send"}
                                className="btn btn-primary disabled:opacity-50"
                              >
                                {leaseBusy === "send" ? "Sending…" : "Send to guest"}
                              </button>
                            )}
                            <button
                              onClick={doGenerateLease}
                              disabled={leaseBusy === "gen"}
                              className="rounded-md border border-line px-2.5 py-1 text-[13px] text-muted transition-colors hover:text-ink disabled:opacity-50"
                            >
                              {leaseBusy === "gen" ? "Regenerating…" : "Regenerate"}
                            </button>
                          </div>
                        </div>
                        <details className="[&_summary]:cursor-pointer">
                          <summary className="text-[12px] text-muted hover:text-ink">
                            Preview lease text
                          </summary>
                          <pre className="card mt-2 max-h-80 overflow-auto whitespace-pre-wrap p-4 font-sans text-[12px] leading-relaxed text-ink">
                            {ls.body}
                          </pre>
                        </details>
                      </div>
                    )}
                  </MainSection>
                );
              })(),
            },
            {
              id: "notes",
              label: "Notes",
              content: (
                <textarea
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  onBlur={() => save("notes", notesDraft.trim() || null)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setNotesDraft(r.notes ?? "");
                      (e.target as HTMLTextAreaElement).blur();
                    }
                  }}
                  rows={8}
                  placeholder="Add notes…"
                  className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
                />
              ),
            },
          ]}
        />
      </RecordBody>
      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

/* ---------- pricing breakdown ---------- */

function chargeLabel(kind: "first" | "month" | "final"): string {
  return kind === "first"
    ? "First payment"
    : kind === "final"
      ? "Final (prorated)"
      : "Monthly";
}

function PricingBreakdown({
  r,
  saving,
  onSave,
  onRecalc,
  basis,
}: {
  r: Reservation;
  saving: keyof Editable | null;
  onSave: <K extends keyof Editable>(key: K, value: Editable[K]) => void;
  onRecalc: () => void;
  basis: number;
}) {
  const n = nightsBetween(r.check_in, r.check_out);
  const plan = buildMonthlyPlan(r.monthly_rent, r.check_in, r.check_out, basis);

  return (
    <MainSection
      title="Pricing"
      action={
        r.rent_is_custom ? (
          <button
            onClick={onRecalc}
            className="text-[12px] text-accent transition-opacity hover:opacity-80"
          >
            Recalculate
          </button>
        ) : (
          <span className="text-[12px] text-faint">Auto · 30.5-day month</span>
        )
      }
    >
      <div className="card overflow-hidden divide-y divide-line text-[13px]">
        <PriceLine label="Monthly rent" hint="basis">
          <MoneyField
            value={r.monthly_rent}
            format={formatMoney}
            busy={saving === "monthly_rent"}
            onSave={(v) => onSave("monthly_rent", v)}
          />
        </PriceLine>
        <PriceLine
          label="Rent"
          hint={`${plan.fullMonths} ${plan.fullMonths === 1 ? "month" : "months"} × ${formatMoney(r.monthly_rent ?? 0)} · ${n} nights`}
        >
          <span className="block px-1.5 py-1 tabular-nums text-ink">
            {formatMoney(plan.fullMonths * (r.monthly_rent ?? 0))}
          </span>
        </PriceLine>
        {plan.finalProrated > 0 && (
          <PriceLine
            label="Final month (prorated)"
            hint={`${plan.remainderDays} ${plan.remainderDays === 1 ? "day" : "days"}`}
          >
            <span className="block px-1.5 py-1 tabular-nums text-ink">
              {formatMoney(plan.finalProrated)}
            </span>
          </PriceLine>
        )}
        <PriceLine label="Cleaning fee">
          <MoneyField
            value={r.cleaning_fee}
            format={formatMoney}
            busy={saving === "cleaning_fee"}
            onSave={(v) => onSave("cleaning_fee", v)}
          />
        </PriceLine>
        <PriceLine label="Pet fee">
          <MoneyField
            value={r.pet_fee}
            format={formatMoney}
            busy={saving === "pet_fee"}
            onSave={(v) => onSave("pet_fee", v)}
          />
        </PriceLine>
        <PriceLine label="Total" strong>
          <span className="flex items-center gap-2">
            {r.rent_is_custom && (
              <span className="rounded bg-hover px-1 text-[11px] text-muted">
                custom
              </span>
            )}
            <MoneyField
              value={r.total_rent}
              format={formatMoney}
              busy={saving === "total_rent"}
              onSave={(v) => onSave("total_rent", v)}
            />
          </span>
        </PriceLine>
      </div>
    </MainSection>
  );
}

function PriceLine({
  label,
  hint,
  strong,
  children,
}: {
  label: string;
  hint?: string;
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-1.5">
      <div className="min-w-0">
        <span className={strong ? "font-medium text-ink" : "text-muted"}>
          {label}
        </span>
        {hint && <span className="ml-2 text-[12px] text-faint">{hint}</span>}
      </div>
      <div className="w-40 shrink-0">{children}</div>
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
