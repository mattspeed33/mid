"use client";

// Collapsible related-list section for the property Home tab. Accessible
// disclosure (button + aria-expanded), a leading icon, a count, and a right-
// aligned "+ New". No position:absolute inside overflow — nothing to clip.

import { type ReactNode } from "react";

export function RelatedSection({
  icon,
  title,
  count,
  open,
  onToggle,
  onAdd,
  children,
}: {
  icon: ReactNode;
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  onAdd?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-line last:border-0">
      <div className="flex items-center gap-2 py-2">
        <button
          onClick={onToggle}
          aria-expanded={open}
          className="flex flex-1 items-center gap-2 rounded-md py-1 text-left transition-colors hover:text-ink"
        >
          <svg
            viewBox="0 0 16 16"
            className={`h-3 w-3 shrink-0 text-faint transition-transform duration-150 ${
              open ? "rotate-90" : ""
            }`}
            style={{ transitionTimingFunction: "var(--ease-out-quint)" }}
            fill="none"
            aria-hidden
          >
            <path
              d="M6 4l4 4-4 4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="flex h-4 w-4 shrink-0 items-center justify-center text-muted">
            {icon}
          </span>
          <span className="text-[13px] font-medium text-ink">{title}</span>
          <span className="tabular-nums text-[12px] text-muted">{count}</span>
        </button>
        {onAdd && (
          <button
            onClick={onAdd}
            className="rounded-md px-2 py-1 text-[12px] text-muted transition-colors hover:bg-hover hover:text-ink"
          >
            + New
          </button>
        )}
      </div>
      {open && <div className="pb-3">{children}</div>}
    </section>
  );
}
