"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { searchRecords } from "@/actions/search";

// ⌘K / Ctrl+K command palette (Terra). Opens via the shortcut or the sidebar
// Search button (which dispatches a "palette:open" event). Jump to any screen or
// search records (guests, properties, reservations); ↑/↓ move, Enter activates,
// Esc closes.
type Item = {
  label: string;
  kind: string;
  glyph: string;
  href: string;
  sub?: string | null;
};

const SCREENS: Item[] = [
  { label: "Home", kind: "Grow", glyph: "⌂", href: "/" },
  { label: "Pipeline", kind: "Grow", glyph: "▦", href: "/pipeline" },
  { label: "Requests", kind: "Grow", glyph: "◳", href: "/requests" },
  { label: "Replies", kind: "Grow", glyph: "✉", href: "/inbox" },
  { label: "Automations", kind: "Grow", glyph: "⚡", href: "/automations" },
  { label: "Reservations", kind: "Operate", glyph: "▣", href: "/reservations" },
  { label: "Turnovers", kind: "Operate", glyph: "⟲", href: "/turnovers" },
  { label: "Calendar", kind: "Operate", glyph: "▤", href: "/reservations?view=calendar" },
  { label: "Properties", kind: "Operate", glyph: "⌂", href: "/properties" },
  { label: "Insights", kind: "Books", glyph: "◫", href: "/insights" },
  { label: "Transactions", kind: "Books", glyph: "⇄", href: "/transactions" },
  { label: "Settings", kind: "Screen", glyph: "⚙", href: "/settings" },
];

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [records, setRecords] = useState<Item[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const q = query.trim().toLowerCase();
  const screenMatches = q
    ? SCREENS.filter(
        (s) =>
          s.label.toLowerCase().includes(q) || s.kind.toLowerCase().includes(q),
      )
    : SCREENS;
  const results = q ? [...screenMatches, ...records] : SCREENS;

  // Record search: find a guest / property / reservation by name. Debounced so we
  // don't query on every keystroke; cancelled on change so stale hits can't land.
  // All state updates happen inside the timeout (never synchronously in the effect
  // body) to avoid cascading renders.
  useEffect(() => {
    const term = query.trim();
    let cancelled = false;
    const t = setTimeout(() => {
      if (cancelled) return;
      if (term.length < 2) {
        setRecords([]);
        return;
      }
      searchRecords(term)
        .then((hits) => {
          if (!cancelled) setRecords(hits);
        })
        .catch(() => {
          if (!cancelled) setRecords([]);
        });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setOpen((o) => !o);
        setQuery("");
        setIndex(0);
      }
    }
    function onOpen() {
      setOpen(true);
      setQuery("");
      setIndex(0);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("palette:open", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("palette:open", onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 30);
  }, [open]);

  if (!open) return null;

  function activate(item: Item | undefined) {
    if (!item) return;
    setOpen(false);
    router.push(item.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      activate(results[index]);
    }
  }

  return (
    <div
      onClick={() => setOpen(false)}
      onKeyDown={onKeyDown}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(20,19,18,0.38)",
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: "12vh",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[560px] max-w-[90vw] overflow-hidden"
        style={{
          background: "#FAFAF8",
          border: "1px solid #D8D4CB",
          borderRadius: 18,
          boxShadow: "0 30px 70px -20px rgba(20,19,18,0.45)",
          animation: "terraPalette .22s var(--ease-out-quint)",
        }}
      >
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <span className="text-[18px] text-faint">⌕</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            placeholder="Search guests, properties, reservations — or jump to a screen…"
            className="flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
          />
          <span className="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-faint">
            ESC
          </span>
        </div>
        <div className="max-h-[340px] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="px-6 py-6 text-center text-[14px] text-faint">
              No matches for “{query}”.
            </div>
          ) : (
            results.map((r, i) => (
              <div
                key={r.href}
                onClick={() => activate(r)}
                onMouseEnter={() => setIndex(i)}
                className="flex cursor-pointer items-center gap-2.5 rounded-[10px] px-3 py-2.5"
                style={{ background: i === index ? "#FAF6F2" : "transparent" }}
              >
                <span className="w-[26px] shrink-0 text-center text-faint">
                  {r.glyph}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-medium text-ink">
                    {r.label}
                  </span>
                  {r.sub && (
                    <span className="block truncate text-[12px] text-faint">
                      {r.sub}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-faint">
                  {r.kind}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
