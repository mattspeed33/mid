"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { submitIntake, type PublicIntake } from "@/actions/guest-intake";
import {
  ALLOWED_DOC_TYPES,
  docError,
  dobError,
  dobToIso,
  formatBytes,
  formatUsPhone,
  phoneError,
  requiredText,
} from "@/lib/intake";
import { formatDate } from "@/lib/format";

// The guest-details form: five questions, one at a time, then a review.
//
// One question per screen because the alternative — a single page asking a
// stranger for their date of birth, their employer and a photo of their
// passport — reads like a credit application. One question at a time is also
// why every field here is required: there is nothing to skip past.

const QUESTION_COUNT = 5;
const REVIEW_STEP = QUESTION_COUNT;

const INPUT =
  "field-touch w-full rounded-[12px] border border-line-strong bg-surface px-4 py-3 text-[16px] text-ink outline-none transition-colors focus:border-accent";

/* ---------- shell ---------- */

// Exported so the invalid-token page wears the same chrome instead of dumping
// the guest onto an unbranded error.
export function IntakeShell({
  companyName,
  progress,
  stepLabel,
  children,
}: {
  companyName: string | null;
  progress?: number; // 0–1
  stepLabel?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-app">
      <header
        className="sticky top-0 border-b border-line bg-surface/85 backdrop-blur"
        style={{ zIndex: "var(--z-sticky)" }}
      >
        <div className="mx-auto flex max-w-[640px] items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white"
              style={{ background: "var(--color-accent)" }}
              aria-hidden
            >
              {(companyName?.[0] || "•").toUpperCase()}
            </span>
            <span className="truncate text-[17px] font-bold tracking-[-0.02em] text-ink">
              {companyName ?? "Your stay"}
            </span>
          </div>
          {stepLabel && (
            <span className="shrink-0 text-[13px] font-medium tabular-nums text-muted">
              {stepLabel}
            </span>
          )}
        </div>
        {progress !== undefined && (
          // The text label beside this carries the same information, which is
          // what keeps the orange fill compliant at its native contrast.
          <div
            className="h-[3px] w-full bg-line"
            role="progressbar"
            aria-valuenow={Math.round(progress * QUESTION_COUNT)}
            aria-valuemin={0}
            aria-valuemax={QUESTION_COUNT}
            aria-valuetext={stepLabel}
            aria-label="Progress"
          >
            {/* Floored at 6% so question 1 doesn't open on an empty track that
                reads as "nothing is happening". The text label carries the
                exact position. */}
            <div
              className="h-full bg-accent transition-[width] duration-300"
              style={{
                width: `${Math.max(6, Math.round(progress * 100))}%`,
                transitionTimingFunction: "var(--ease-out-quint)",
              }}
            />
          </div>
        )}
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="w-full max-w-[560px]">{children}</div>
      </main>
    </div>
  );
}

/* ---------- the form ---------- */

export function GuestIntakeForm({
  token,
  intake,
}: {
  token: string;
  intake: PublicIntake;
}) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<"forward" | "back">("forward");

  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [year, setYear] = useState("");
  const [phone, setPhone] = useState(intake.phoneHint ?? "");
  const [employer, setEmployer] = useState("");
  const [employerPhone, setEmployerPhone] = useState("");
  // File and its preview URL move together: deriving the URL in an effect would
  // mean an extra render per pick, and a stale blob to revoke.
  const [picked, setPicked] = useState<{ file: File; url: string | null } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);

  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState(intake.submitted);

  const firstInput = useRef<HTMLInputElement | null>(null);
  const monthRef = useRef<HTMLInputElement | null>(null);
  const dayRef = useRef<HTMLInputElement | null>(null);
  const yearRef = useRef<HTMLInputElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const ctaRef = useRef<HTMLButtonElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  // Move focus with the question, so a keyboard or screen-reader user lands on
  // the thing being asked instead of at the top of the document.
  //
  // The upload and review steps have no text input, and firstInput still holds
  // the *previous* step's element, which is now detached — focusing it silently
  // does nothing, focus falls to <body>, and Enter stops submitting the form
  // (the "press Enter" hint would be a lie). Hence the isConnected check and
  // the fall back to the button.
  useEffect(() => {
    if (done) return;
    const input = firstInput.current;
    if (input?.isConnected) input.focus({ preventScroll: true });
    else ctaRef.current?.focus({ preventScroll: true });
  }, [step, done]);

  // Unmount only. Re-picks revoke the old URL inline, in pickFile.
  useEffect(
    () => () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    },
    [],
  );

  const file = picked?.file ?? null;

  if (done) {
    return <DoneScreen intake={intake} justSubmitted={!intake.submitted} />;
  }

  function validate(which: number): string | null {
    switch (which) {
      case 0:
        return dobError(month, day, year);
      case 1:
        return phoneError(phone);
      case 2:
        return requiredText(employer, "Please enter where you work.");
      case 3:
        return phoneError(employerPhone, "employer phone number");
      case 4:
        return file
          ? docError({ type: file.type, size: file.size })
          : "Please add a photo of your ID.";
      default:
        return null;
    }
  }

  function goTo(next: number, direction: "forward" | "back") {
    setDir(direction);
    setFieldError(null);
    setStep(next);
  }

  function advance() {
    const problem = validate(step);
    if (problem) {
      setFieldError(problem);
      return;
    }
    goTo(step + 1, "forward");
  }

  function back() {
    if (step === 0) return;
    goTo(step - 1, "back");
  }

  async function doSubmit() {
    // Re-check every answer, not just the last one: the guest can jump back
    // from Review and empty a field.
    for (let i = 0; i < QUESTION_COUNT; i += 1) {
      const problem = validate(i);
      if (problem) {
        setFieldError(problem);
        goTo(i, "back");
        return;
      }
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const fd = new FormData();
      fd.append("date_of_birth", dobToIso(month, day, year));
      fd.append("phone", phone);
      fd.append("employer", employer.trim());
      fd.append("employer_phone", employerPhone);
      if (file) fd.append("id_doc", file);
      const res = await submitIntake(token, fd);
      if (res.ok) setDone(true);
      else setSubmitError(res.error);
    } catch {
      setSubmitError(
        "We couldn't send that. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function pickFile(next: File | null) {
    setFieldError(null);
    if (!next) return;

    // Revoke whatever the last pick created before replacing it.
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    const problem = docError({ type: next.type, size: next.size });
    if (problem) {
      setFieldError(problem);
      setPicked(null);
      return;
    }
    // Only images get a thumbnail; a PDF gets a glyph instead.
    const url = next.type.startsWith("image/") ? URL.createObjectURL(next) : null;
    previewUrlRef.current = url;
    setPicked({ file: next, url });
  }

  const onReview = step === REVIEW_STEP;
  const answers = [
    {
      label: "Date of birth",
      value:
        month && day && year
          ? formatDate(dobToIso(month, day, year))
          : "",
      step: 0,
    },
    { label: "Phone", value: phone, step: 1 },
    { label: "Employer", value: employer, step: 2 },
    { label: "Employer phone", value: employerPhone, step: 3 },
    { label: "ID document", value: file?.name ?? "", step: 4 },
  ];

  return (
    <IntakeShell
      companyName={intake.companyName}
      progress={step / QUESTION_COUNT}
      stepLabel={onReview ? "Review" : `${step + 1} of ${QUESTION_COUNT}`}
    >
      {/* Announced on every advance, so the step change isn't silent. */}
      <p aria-live="polite" className="sr-only">
        {onReview
          ? "Review your answers"
          : `Question ${step + 1} of ${QUESTION_COUNT}`}
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (onReview) void doSubmit();
          else advance();
        }}
        noValidate
      >
        <div
          key={step}
          data-dir={dir}
          className="gi-step card min-h-[320px] p-6 sm:p-10"
        >
          {onReview ? (
            <>
              <h1 className="text-balance text-[26px] font-bold leading-[1.15] tracking-[-0.02em] text-ink sm:text-[30px]">
                Does this all look right?
              </h1>
              <p className="mt-2.5 text-[14px] leading-relaxed text-muted">
                Select anything you&apos;d like to change.
              </p>
              <dl className="mt-7 divide-y divide-line border-y border-line">
                {answers.map((a) => (
                  <div key={a.label} className="flex items-baseline gap-4 py-3">
                    <dt className="w-[38%] shrink-0 text-[13px] text-muted">
                      {a.label}
                    </dt>
                    <dd className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => goTo(a.step, "back")}
                        className="w-full truncate text-left text-[15px] text-ink transition-colors hover:text-accent"
                      >
                        {a.value || "Not answered"}
                      </button>
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          ) : (
            <>
              <h1
                id={`gi-q-${step}`}
                className="text-balance text-[26px] font-bold leading-[1.15] tracking-[-0.02em] text-ink sm:text-[30px]"
              >
                {QUESTIONS[step].title}
              </h1>
              <p className="mt-2.5 text-[14px] leading-relaxed text-muted">
                {step === 1 && intake.phoneHint
                  ? "We have this from your booking request. Change it if it's wrong."
                  : QUESTIONS[step].help}
              </p>

              <div className="mt-7">
                {/* min-w-0 on the fieldset is load-bearing: the UA stylesheet
                    gives fieldset `min-inline-size: min-content`, which pins it
                    open at its widest content and overflowed every viewport
                    under 414px. The row flexes rather than using fixed box
                    widths for the same reason. */}
                {step === 0 && (
                  <fieldset className="min-w-0">
                    <legend className="sr-only">Date of birth</legend>
                    <div className="flex w-full max-w-[340px] items-center gap-2">
                      <DobBox
                        ref={(el) => {
                          monthRef.current = el;
                          firstInput.current = el;
                        }}
                        label="Month"
                        placeholder="MM"
                        value={month}
                        size={2}
                        onChange={(v) => {
                          setMonth(v);
                          setFieldError(null);
                          if (v.length === 2) dayRef.current?.focus();
                        }}
                      />
                      <span aria-hidden className="text-[18px] text-faint">
                        /
                      </span>
                      <DobBox
                        ref={dayRef}
                        label="Day"
                        placeholder="DD"
                        value={day}
                        size={2}
                        onChange={(v) => {
                          setDay(v);
                          setFieldError(null);
                          if (v.length === 2) yearRef.current?.focus();
                        }}
                        onEmptyBackspace={() => monthRef.current?.focus()}
                      />
                      <span aria-hidden className="text-[18px] text-faint">
                        /
                      </span>
                      <DobBox
                        ref={yearRef}
                        label="Year"
                        placeholder="YYYY"
                        value={year}
                        size={4}
                        wide
                        onChange={(v) => {
                          setYear(v);
                          setFieldError(null);
                        }}
                        onEmptyBackspace={() => dayRef.current?.focus()}
                      />
                    </div>
                  </fieldset>
                )}

                {step === 1 && (
                  <input
                    ref={firstInput}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    aria-labelledby={`gi-q-${step}`}
                    placeholder="(555) 555-5555"
                    value={phone}
                    onChange={(e) => {
                      setPhone(formatUsPhone(e.target.value));
                      setFieldError(null);
                    }}
                    className={INPUT}
                  />
                )}

                {step === 2 && (
                  <input
                    ref={firstInput}
                    type="text"
                    autoComplete="organization"
                    aria-labelledby={`gi-q-${step}`}
                    placeholder="Mercy General Hospital"
                    value={employer}
                    onChange={(e) => {
                      setEmployer(e.target.value);
                      setFieldError(null);
                    }}
                    className={INPUT}
                  />
                )}

                {step === 3 && (
                  <input
                    ref={firstInput}
                    type="tel"
                    inputMode="tel"
                    aria-labelledby={`gi-q-${step}`}
                    placeholder="(555) 555-5555"
                    value={employerPhone}
                    onChange={(e) => {
                      setEmployerPhone(formatUsPhone(e.target.value));
                      setFieldError(null);
                    }}
                    className={INPUT}
                  />
                )}

                {step === 4 && (
                  <IdUpload
                    file={file}
                    previewUrl={picked?.url ?? null}
                    dragging={dragging}
                    companyName={intake.companyName}
                    inputRef={fileInput}
                    onDraggingChange={setDragging}
                    onPick={pickFile}
                  />
                )}
              </div>
            </>
          )}

          {fieldError && (
            <p role="alert" className="mt-3 text-[13.5px] font-medium text-expense">
              {fieldError}
            </p>
          )}
          {submitError && (
            <p role="alert" className="mt-3 text-[13.5px] font-medium text-expense">
              {submitError}
            </p>
          )}

          <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
            <button
              ref={ctaRef}
              type="submit"
              disabled={submitting}
              className="btn gi-cta w-full sm:w-auto"
            >
              {onReview
                ? submitting
                  ? "Sending…"
                  : "Send it over"
                : step === QUESTION_COUNT - 1
                  ? "Review"
                  : "Continue"}
            </button>
            {/* Desktop only: on touch there is no Enter key to press. */}
            <span className="hidden text-[13px] text-muted sm:inline">
              or press Enter ↵
            </span>
            {step > 0 && (
              <button
                type="button"
                onClick={back}
                disabled={submitting}
                className="text-[13px] text-muted transition-colors hover:text-ink sm:ml-auto"
              >
                ← Back
              </button>
            )}
          </div>
        </div>
      </form>

      <p className="mt-5 px-2 text-center text-[12.5px] leading-relaxed text-muted">
        {intake.propertyName
          ? `For your stay at ${intake.propertyName}. `
          : ""}
        Your answers go only to {intake.companyName}.
      </p>
    </IntakeShell>
  );
}

/* ---------- pieces ---------- */

const QUESTIONS: { title: string; help: string }[] = [
  {
    title: "When were you born?",
    help: "So the right name and date go on your lease.",
  },
  {
    title: "What's the best number to reach you?",
    help: "For check-in details, and anything urgent during your stay.",
  },
  {
    title: "Where do you work?",
    help: "Your employer's name, as it appears on your pay stub.",
  },
  {
    title: "What's your employer's phone number?",
    help: "A main line or HR number is fine.",
  },
  {
    title: "Last one: a photo of your ID",
    help: "A driver's license or passport. Get the whole card in frame and make sure the text is readable.",
  },
];

function DobBox({
  ref,
  label,
  placeholder,
  value,
  size,
  wide,
  onChange,
  onEmptyBackspace,
}: {
  ref: React.Ref<HTMLInputElement>;
  label: string;
  placeholder: string;
  value: string;
  size: number;
  wide?: boolean;
  onChange: (v: string) => void;
  onEmptyBackspace?: () => void;
}) {
  // min-w-0 lets the input shrink below its intrinsic ~20ch width; the flex
  // ratios keep MM / DD / YYYY proportional at any viewport.
  return (
    <input
      ref={ref}
      type="text"
      inputMode="numeric"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      maxLength={size}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, size))}
      onKeyDown={(e) => {
        // Backspace on an empty box steps back a box, so correcting a typo
        // doesn't mean reaching for the mouse.
        if (e.key === "Backspace" && value === "" && onEmptyBackspace) {
          e.preventDefault();
          onEmptyBackspace();
        }
      }}
      className={`field-touch min-w-0 rounded-[12px] border border-line-strong bg-surface px-1 py-3 text-center text-[20px] tabular-nums text-ink outline-none transition-colors focus:border-accent ${
        wide ? "flex-[1.6]" : "flex-1"
      }`}
    />
  );
}

// Hand-written inline SVG, matching how every other icon in this codebase is
// drawn. An emoji would render as a different picture on every platform.
function IdCardIcon() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-faint"
      aria-hidden
    >
      <rect x="2" y="5" width="20" height="14" rx="2.5" />
      <circle cx="8.5" cy="11" r="2" />
      <path d="M5.2 16c.6-1.4 1.9-2.2 3.3-2.2s2.7.8 3.3 2.2" />
      <path d="M15 10h4M15 13.5h4" />
    </svg>
  );
}

function IdUpload({
  file,
  previewUrl,
  dragging,
  companyName,
  inputRef,
  onDraggingChange,
  onPick,
}: {
  file: File | null;
  previewUrl: string | null;
  dragging: boolean;
  companyName: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onDraggingChange: (v: boolean) => void;
  onPick: (f: File | null) => void;
}) {
  return (
    <div>
      {/* No `capture` attribute on purpose: without it the mobile OS sheet
          offers both Camera and Photo Library, which is strictly more useful
          than forcing the camera on someone who already has a photo. */}
      <input
        ref={inputRef}
        id="gi-id-doc"
        type="file"
        className="gi-file-input"
        accept={ALLOWED_DOC_TYPES.join(",")}
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
      />

      {file ? (
        <div className="flex items-center gap-4 rounded-[12px] border border-line-strong bg-surface p-4">
          {previewUrl ? (
            // A local blob: URL for a file that hasn't left the browser yet —
            // next/image can't optimize it and shouldn't try.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt="The ID you selected"
              className="h-16 w-24 shrink-0 rounded-[8px] object-cover"
            />
          ) : (
            <span
              aria-hidden
              className="grid h-16 w-24 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-[12px] font-semibold text-muted"
            >
              PDF
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-medium text-ink">{file.name}</p>
            <p className="mt-0.5 text-[12.5px] text-muted">{formatBytes(file.size)}</p>
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="shrink-0 text-[13px] font-medium text-accent transition-opacity hover:opacity-80"
          >
            Replace
          </button>
        </div>
      ) : (
        <label
          htmlFor="gi-id-doc"
          onDragOver={(e) => {
            e.preventDefault();
            onDraggingChange(true);
          }}
          onDragLeave={() => onDraggingChange(false)}
          onDrop={(e) => {
            e.preventDefault();
            onDraggingChange(false);
            onPick(e.dataTransfer.files?.[0] ?? null);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-[12px] border border-dashed px-6 py-9 text-center transition-colors ${
            dragging
              ? "border-accent bg-accent-soft"
              : "border-line-strong bg-surface hover:border-faint"
          }`}
        >
          <IdCardIcon />
          <span className="mt-2.5 text-[15px] font-medium text-ink">
            Add a photo or PDF
          </span>
          <span className="mt-1 text-[13px] text-muted">
            Take a photo, choose a file, or drag one here
          </span>
        </label>
      )}

      <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
        Stored privately. Only {companyName} can open it, and it is never shared.
      </p>
    </div>
  );
}

function DoneScreen({
  intake,
  justSubmitted,
}: {
  intake: PublicIntake;
  justSubmitted: boolean;
}) {
  const firstName = intake.guestName?.trim().split(/\s+/)[0] ?? null;
  return (
    <IntakeShell companyName={intake.companyName} progress={1} stepLabel="Done">
      <div className="gi-step card p-8 text-center sm:p-10">
        <span
          aria-hidden
          className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent-soft text-[22px] text-accent-strong"
        >
          ✓
        </span>
        <h1 className="mt-4 text-balance text-[24px] font-bold tracking-[-0.02em] text-ink sm:text-[28px]">
          {justSubmitted
            ? firstName
              ? `You're all set, ${firstName}.`
              : "You're all set."
            : "You've already sent these in."}
        </h1>
        <p className="mx-auto mt-3 max-w-[42ch] text-[14.5px] leading-relaxed text-muted">
          {intake.companyName} has everything they need
          {intake.propertyName ? ` for ${intake.propertyName}` : ""}. You can
          close this page.
        </p>

        {!justSubmitted && intake.summary && (
          <dl className="mt-7 divide-y divide-line border-y border-line text-left">
            <SummaryRow
              label="Date of birth"
              value={
                intake.summary.dateOfBirth
                  ? formatDate(intake.summary.dateOfBirth)
                  : null
              }
            />
            <SummaryRow label="Phone" value={intake.summary.phone} />
            <SummaryRow label="Employer" value={intake.summary.employer} />
            <SummaryRow
              label="Employer phone"
              value={intake.summary.employerPhone}
            />
            <SummaryRow label="ID document" value={intake.summary.docName} />
          </dl>
        )}

        {intake.submittedAt && !justSubmitted && (
          <p className="mt-4 text-[12.5px] text-muted">
            Sent {formatDate(intake.submittedAt.slice(0, 10))}
          </p>
        )}
      </div>

      <p className="mt-5 text-center text-[12.5px] text-muted">
        Something wrong? Reply to your host&apos;s email and they&apos;ll sort it
        out.
      </p>
    </IntakeShell>
  );
}

function SummaryRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-baseline gap-4 py-2.5">
      <dt className="w-[38%] shrink-0 text-[13px] text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 truncate text-[14.5px] text-ink">
        {value || "—"}
      </dd>
    </div>
  );
}
