import Link from "next/link";
import { StatusIcon } from "@/components/status";

// First-run activation: three steps to "the AI is working my leads." Shown on the
// home until all are done, driven by real account state (FF connection, a property,
// and the AI voice). Each open step links straight to where it's completed.
export interface OnboardingStep {
  label: string;
  description: string;
  href: string;
  cta: string;
  done: boolean;
}

export function OnboardingChecklist({ steps }: { steps: OnboardingStep[] }) {
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;

  return (
    <section className="card mt-6 overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h2 className="font-serif text-[17px] font-semibold">Get set up</h2>
        <span className="text-[12.5px] tabular-nums text-muted">
          {doneCount} of {steps.length} done
        </span>
      </div>
      <ol>
        {steps.map((s, i) => (
          <li
            key={s.label}
            className="flex items-center gap-3 px-5 py-3.5 [&:not(:last-child)]:border-b [&:not(:last-child)]:border-line"
          >
            <StatusIcon tone={s.done ? "success" : "neutral"} size={22} />
            <div className="min-w-0 flex-1">
              <div
                className={`text-[14px] font-semibold ${s.done ? "text-faint line-through" : "text-ink"}`}
              >
                <span className="tabular-nums text-faint">{i + 1}. </span>
                {s.label}
              </div>
              {!s.done && (
                <div className="mt-0.5 text-[12.5px] text-muted">
                  {s.description}
                </div>
              )}
            </div>
            {!s.done && (
              <Link
                href={s.href}
                className="btn btn-secondary shrink-0 px-3 py-1.5 text-[12.5px]"
              >
                {s.cta} →
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
