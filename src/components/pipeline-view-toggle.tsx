"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

// Switches the pipeline between the Kanban board and a flat list. Writes the
// `view` URL param (empty/board = Kanban).
const VIEWS = [
  { value: "", label: "Board" },
  { value: "list", label: "List" },
  { value: "archived", label: "Archived" },
] as const;

export function PipelineViewToggle() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const v = params.get("view");
  const current = v === "list" ? "list" : v === "archived" ? "archived" : "";

  function select(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set("view", value);
    else next.delete("view");
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <div className="inline-flex rounded-lg border border-line bg-app p-0.5">
      {VIEWS.map((v) => {
        const active = current === v.value;
        return (
          <button
            key={v.value}
            onClick={() => select(v.value)}
            aria-pressed={active}
            className={`rounded-md px-3 py-1 text-[13px] transition-colors ${
              active
                ? "bg-surface text-ink shadow-card"
                : "text-muted hover:text-ink"
            }`}
          >
            {v.label}
          </button>
        );
      })}
    </div>
  );
}
