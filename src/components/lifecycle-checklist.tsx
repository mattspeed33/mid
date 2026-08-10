"use client";

import Link from "next/link";
import { StatusIcon } from "@/components/status";
import { formatDate } from "@/lib/format";
import type { LifecycleStep } from "@/lib/reservation-lifecycle";

// Where this booking stands, at the top of Overview. Purely presentational — the
// rules live in lib/reservation-lifecycle.ts.
//
// Unlike OnboardingChecklist, which disappears at 100% because activation is a
// thing you finish, this stays put: a completed booking's dates are worth seeing
// for the whole stay, and a list that vanished the moment it was satisfied would
// make you wonder whether it had ever been there.
export function LifecycleChecklist({
  steps,
  onJump,
}: {
  steps: LifecycleStep[];
  onJump: (tabId: string) => void;
}) {
  const done = steps.filter((s) => s.done).length;

  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">
          Lifecycle
        </h2>
        <span className="text-[12px] tabular-nums text-muted">
          {done} of {steps.length} done
        </span>
      </div>

      <ol className="card overflow-hidden">
        {steps.map((s) => (
          <li
            key={s.id}
            className="flex items-center gap-3 px-4 py-2.5 [&:not(:last-child)]:border-b [&:not(:last-child)]:border-line"
          >
            <StatusIcon
              tone={s.done ? "success" : s.tone === "negative" ? "negative" : "neutral"}
              size={20}
            />
            <span
              className={`min-w-0 flex-1 truncate text-[13px] ${
                s.done ? "text-muted" : "font-medium text-ink"
              }`}
            >
              {s.label}
            </span>

            {s.done ? (
              s.at && (
                <span className="shrink-0 text-[12.5px] tabular-nums text-faint">
                  {formatDate(s.at)}
                </span>
              )
            ) : s.href ? (
              <Link
                href={s.href}
                className="shrink-0 text-[12.5px] font-medium text-accent hover:underline"
              >
                {s.hint} →
              </Link>
            ) : s.tab ? (
              <button
                type="button"
                onClick={() => onJump(s.tab as string)}
                className="shrink-0 text-[12.5px] font-medium text-accent hover:underline"
              >
                {s.hint} →
              </button>
            ) : (
              // A waiting step with nowhere to go — say so, don't fake an action.
              <span className="shrink-0 text-[12.5px] text-faint">{s.hint}</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
