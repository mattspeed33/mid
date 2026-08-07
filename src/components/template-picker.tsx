"use client";

import { useEffect, useRef, useState } from "react";
import type { EmailTemplate } from "@/lib/types";

// The "+" in the composer: pull any Automations template into the draft by hand,
// without waiting for a rule to fire. Templates are already written and already
// resolve their {tokens} against this guest — the only thing missing was a way to
// send one on the spot.
//
// Anchored above the button (composers sit at the bottom of their pane, so a
// downward menu would open off-screen). Caller pre-filters to enabled templates.
export function TemplatePicker({
  templates,
  onPick,
  disabled,
}: {
  templates: EmailTemplate[];
  onPick: (id: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const searchable = templates.length > 5;
  const q = query.trim().toLowerCase();
  const results = q
    ? templates.filter((t) => t.name.toLowerCase().includes(q))
    : templates;

  // Close on click-outside. Escape is handled on the popover itself so it only
  // fires while focus is inside — Escape in the textarea still belongs to the
  // textarea.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open && searchable) setTimeout(() => inputRef.current?.focus(), 20);
  }, [open, searchable]);

  if (templates.length === 0) return null;

  function pick(t: EmailTemplate | undefined) {
    if (!t) return;
    setOpen(false);
    setQuery("");
    setIndex(0);
    onPick(t.id);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(results[index]);
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setOpen((o) => !o);
          setQuery("");
          setIndex(0);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Insert a template"
        title="Insert a template"
        className="flex h-[30px] w-[30px] items-center justify-center rounded-full border border-line-strong bg-surface text-[17px] leading-none text-muted transition-colors hover:border-faint hover:text-ink disabled:opacity-40"
        style={open ? { borderColor: "var(--color-accent)", color: "var(--color-ink)" } : undefined}
      >
        <span className="-mt-px">+</span>
      </button>

      {open && (
        <div
          onKeyDown={onKeyDown}
          role="menu"
          className="absolute bottom-full left-0 mb-2 w-[260px] overflow-hidden"
          style={{
            zIndex: "var(--z-dropdown)",
            background: "#FAFAF8",
            border: "1px solid #D8D4CB",
            borderRadius: 14,
            boxShadow: "0 18px 40px -14px rgba(20,19,18,0.35)",
          }}
        >
          {searchable && (
            <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
              <span className="text-[13px] text-faint">⌕</span>
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setIndex(0);
                }}
                placeholder="Search templates…"
                className="w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
              />
            </div>
          )}
          <div className="max-h-[240px] overflow-y-auto p-1.5">
            {results.length === 0 ? (
              <p className="px-3 py-4 text-center text-[12.5px] text-faint">
                No templates match.
              </p>
            ) : (
              results.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  role="menuitem"
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => pick(t)}
                  className="block w-full truncate rounded-lg px-3 py-2 text-left text-[13px] transition-colors"
                  style={
                    i === index
                      ? { background: "#EEECE6", color: "#141312" }
                      : { color: "#6B6A66" }
                  }
                >
                  {t.name}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
