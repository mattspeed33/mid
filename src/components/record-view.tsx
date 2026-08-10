"use client";

// Attio-style record shell, shared by the property and reservation records.
// Three zones: a full-width top bar (breadcrumb · prev/next · favorite), a
// left "Record Details" rail of icon-led inline-editable fields, and a tabbed
// main area. Field primitives live here so both records share one vocabulary.
//
// Density and chrome mirror Attio: 13px values, hairline dividers, leading
// field icons, "Set a value…" empties (in `muted`, not `faint`, so they clear
// the 4.5:1 contrast floor), and quiet state-only motion.

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

/* ============================ top bar ============================ */

export function RecordTopBar({
  parent,
  title,
  nav,
  favoriteKey,
  eyebrow,
}: {
  parent: { label: string; href: string };
  title: string;
  nav?: { index: number; total: number; prevHref?: string; nextHref?: string };
  favoriteKey?: string;
  eyebrow?: string;
}) {
  const router = useRouter();

  // `[` / `]` jump to the previous / next sibling record, unless the user is
  // typing in a field. Mirrors the on-screen pager for keyboard-first users.
  useEffect(() => {
    if (!nav) return;
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        el?.isContentEditable
      ) {
        return;
      }
      if (e.key === "[" && nav!.prevHref) {
        e.preventDefault();
        router.push(nav!.prevHref);
      } else if (e.key === "]" && nav!.nextHref) {
        e.preventDefault();
        router.push(nav!.nextHref);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav, router]);

  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-5">
      {eyebrow && (
        <span className="eyebrow mr-1.5 hidden sm:inline">{eyebrow}</span>
      )}
      <Link
        href={parent.href}
        className="text-[13px] text-muted transition-colors hover:text-ink"
      >
        {parent.label}
      </Link>
      <span className="text-faint">/</span>
      <span className="truncate text-[13px] text-ink">{title}</span>
      {favoriteKey && <FavoriteStar recordKey={favoriteKey} />}

      {nav && nav.total > 1 && (
        <div className="ml-auto flex items-center gap-1 text-[12px] text-muted">
          <NavArrow href={nav.prevHref} dir="prev" />
          <span className="tabular-nums px-0.5">
            {nav.index + 1} <span className="text-faint">of</span> {nav.total}
          </span>
          <NavArrow href={nav.nextHref} dir="next" />
        </div>
      )}
    </div>
  );
}

function NavArrow({ href, dir }: { href?: string; dir: "prev" | "next" }) {
  const path =
    dir === "prev" ? "M9.5 3.5 5 8l4.5 4.5" : "M6.5 3.5 11 8l-4.5 4.5";
  const cls =
    "flex h-6 w-6 items-center justify-center rounded-md transition-colors";
  const glyph = (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
      <path
        d={path}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
  if (!href) {
    return (
      <span className={`${cls} cursor-not-allowed text-line-strong`} aria-disabled>
        {glyph}
      </span>
    );
  }
  return (
    <Link
      href={href}
      aria-label={dir === "prev" ? "Previous record" : "Next record"}
      className={`${cls} text-muted hover:bg-hover hover:text-ink`}
    >
      {glyph}
    </Link>
  );
}

// Favorites live in localStorage as one shared list. Reading via
// useSyncExternalStore keeps every star (and other tabs) in sync without a
// setState-in-effect, and renders unfavorited on the server to avoid a mismatch.
const FAV_KEY = "mn:favorites";
const favListeners = new Set<() => void>();

function readFavorites(): string[] {
  try {
    const set = JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]");
    return Array.isArray(set) ? set : [];
  } catch {
    return [];
  }
}

function favSubscribe(cb: () => void) {
  favListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    favListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

function toggleFavorite(recordKey: string) {
  const set = readFavorites();
  const next = set.includes(recordKey)
    ? set.filter((k) => k !== recordKey)
    : [...set, recordKey];
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  // `storage` only fires in other tabs; notify this tab's stars directly.
  favListeners.forEach((l) => l());
}

function FavoriteStar({ recordKey }: { recordKey: string }) {
  const on = useSyncExternalStore(
    favSubscribe,
    () => readFavorites().includes(recordKey),
    () => false,
  );

  return (
    <button
      onClick={() => toggleFavorite(recordKey)}
      aria-pressed={on}
      aria-label={on ? "Remove from favorites" : "Add to favorites"}
      className={`ml-1 flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-hover ${
        on ? "text-accent" : "text-faint hover:text-muted"
      }`}
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
        <path
          d="M8 1.8l1.78 3.84 4.22.52-3.1 2.9.82 4.14L8 11.2 4.28 13.2l.82-4.14-3.1-2.9 4.22-.52L8 1.8Z"
          fill={on ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/* ============================ layout ============================ */

export function RecordBody({
  rail,
  children,
}: {
  rail: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col lg:flex-row">
      <aside className="shrink-0 border-b border-line px-5 py-5 lg:w-[320px] lg:border-b-0 lg:border-r">
        {rail}
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function RailHeader({
  initial,
  tint,
  title,
  onRename,
  meta,
}: {
  initial: string;
  tint?: string;
  title: string;
  onRename?: (v: string) => void;
  meta?: ReactNode;
}) {
  return (
    <div className="mb-5 flex items-start gap-3">
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[15px] font-semibold text-white"
        style={{ backgroundColor: tint ?? "var(--color-ink-btn)" }}
      >
        {initial}
      </span>
      <div className="min-w-0 flex-1">
        {onRename ? (
          <InlineTitle value={title} onSave={onRename} />
        ) : (
          <h1 className="truncate text-[16px] font-semibold text-ink">{title}</h1>
        )}
        {meta && <div className="mt-0.5 text-[12px] text-muted">{meta}</div>}
      </div>
    </div>
  );
}

export function RailSection({
  label,
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-4 first:mt-0">
      {label && (
        <h2 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
          {label}
        </h2>
      )}
      <dl>{children}</dl>
    </section>
  );
}

/* ============================ tabs ============================ */

export function Tabs({
  tabs,
  idBase = "rec",
  orientation = "horizontal",
  active: activeProp,
  onActiveChange,
}: {
  tabs: { id: string; label: string; count?: number; content: ReactNode }[];
  idBase?: string;
  orientation?: "horizontal" | "vertical";
  // Controlled when both are supplied — lets something outside the bar (a
  // checklist row saying "lease not signed") steer which panel is open.
  // Omit them and the bar keeps owning its own state, as every caller did.
  active?: string;
  onActiveChange?: (id: string) => void;
}) {
  const [uncontrolled, setUncontrolled] = useState(tabs[0]?.id);
  const active = activeProp ?? uncontrolled;
  const setActive = (id: string) => {
    setUncontrolled(id);
    onActiveChange?.(id);
  };
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const vertical = orientation === "vertical";

  // Arrow / Home / End move selection and focus together (roving tabindex).
  // Both axes are accepted so the control works in either orientation.
  function onKeyDown(e: React.KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === active);
    if (i === -1) return;
    let next = i;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    const id = tabs[next].id;
    setActive(id);
    btnRefs.current[id]?.focus();
  }

  const tablist = (
    <div
      role="tablist"
      aria-orientation={orientation}
      onKeyDown={onKeyDown}
      className={
        vertical
          ? "flex w-44 shrink-0 flex-col gap-0.5"
          : "flex h-11 items-center gap-1 overflow-x-auto border-b border-line px-5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      }
    >
      {tabs.map((t) => {
        const on = t.id === active;
        return (
          <button
            key={t.id}
            ref={(el) => {
              btnRefs.current[t.id] = el;
            }}
            role="tab"
            id={`${idBase}-tab-${t.id}`}
            aria-selected={on}
            aria-controls={`${idBase}-panel-${t.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => setActive(t.id)}
            className={
              vertical
                ? `flex items-center justify-between gap-1.5 rounded-md px-3 py-2 text-left text-[13px] transition-colors ${
                    on
                      ? "bg-surface-2 font-medium text-ink"
                      : "text-muted hover:bg-hover hover:text-ink"
                  }`
                : `relative flex h-11 shrink-0 items-center gap-1.5 px-2.5 text-[13px] transition-colors ${
                    on ? "text-ink" : "text-muted hover:text-ink"
                  }`
            }
          >
            {t.label}
            {t.count != null && (
              <span
                className={`tabular-nums rounded px-1 text-[11px] ${
                  on ? "bg-selected text-accent-strong" : "bg-hover text-muted"
                }`}
              >
                {t.count}
              </span>
            )}
            {on && !vertical && (
              <span className="absolute inset-x-1.5 -bottom-px h-0.5 rounded-full bg-ink" />
            )}
          </button>
        );
      })}
    </div>
  );

  const panels = (
    <div className={vertical ? "min-w-0 flex-1" : "px-6 py-6"}>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`${idBase}-panel-${t.id}`}
          aria-labelledby={`${idBase}-tab-${t.id}`}
          hidden={t.id !== active}
        >
          {t.content}
        </div>
      ))}
    </div>
  );

  if (vertical) {
    return <div className="flex gap-6">{tablist}{panels}</div>;
  }
  return (
    <>
      {tablist}
      {panels}
    </>
  );
}

/* ============================ highlights ============================ */

export function Highlights({
  items,
}: {
  items: { label: string; value: ReactNode; tone?: "income" | "expense" }[];
}) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
        Highlights
      </h2>
      <div className="grid grid-cols-2 gap-x-8 gap-y-5 border-y border-line py-4 sm:grid-cols-3">
        {items.map((it) => (
          <div key={it.label} className="min-w-0">
            <div className="text-[12px] text-muted">{it.label}</div>
            <div
              className={`mt-1 tabular-nums text-[18px] font-semibold ${
                it.tone === "income"
                  ? "text-income"
                  : it.tone === "expense"
                    ? "text-expense"
                    : "text-ink"
              }`}
            >
              {it.value}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function MainSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mb-8 last:mb-0">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/* ============================ field rows ============================ */

export type IconName =
  | "building"
  | "tag"
  | "status"
  | "pin"
  | "wifi"
  | "lock"
  | "filter"
  | "money"
  | "calendar"
  | "user"
  | "globe"
  | "note"
  | "hash"
  | "clock"
  | "bed"
  | "bath"
  | "car"
  | "trash"
  | "phone"
  | "mail";

export function FieldRow({
  icon,
  label,
  dense,
  children,
}: {
  icon: IconName;
  label: string;
  // Narrower label column, for rows sitting side by side in a grid rather than
  // stacked down the 320px rail the default width is tuned for.
  dense?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="group flex items-center gap-2 py-px">
      <span className="flex w-[18px] shrink-0 justify-center text-faint">
        <FieldIcon name={icon} />
      </span>
      <span
        className={`${dense ? "w-[68px]" : "w-[104px]"} shrink-0 text-[13px] text-muted`}
      >
        {label}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const EMPTY = "Set a value…";

export function TextField({
  value,
  onSave,
  mono,
  busy,
}: {
  value: string | null;
  onSave: (v: string | null) => void;
  mono?: boolean;
  busy?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  if (editing) {
    return (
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
        className={`field-touch w-full rounded-md border border-accent bg-app px-1.5 py-1 text-[13px] text-ink outline-none ${
          mono ? "font-mono" : ""
        }`}
      />
    );
  }
  return (
    <FieldButton
      onClick={() => {
        setDraft(value ?? "");
        setEditing(true);
      }}
      empty={!value}
      mono={mono}
    >
      {value || EMPTY}
      {busy && <span className="ml-2 text-faint">…</span>}
    </FieldButton>
  );
}

export function MoneyField({
  value,
  format,
  onSave,
  busy,
}: {
  value: number | null;
  format: (n: number) => string;
  onSave: (v: number | null) => void;
  busy?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value?.toString() ?? "");
  if (editing) {
    return (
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
        className="field-touch w-full rounded-md border border-accent bg-app px-1.5 py-1 text-[13px] tabular-nums text-ink outline-none"
      />
    );
  }
  return (
    <FieldButton
      onClick={() => {
        setDraft(value?.toString() ?? "");
        setEditing(true);
      }}
      empty={value == null}
    >
      <span className="tabular-nums">{value != null ? format(value) : EMPTY}</span>
      {busy && <span className="ml-2 text-faint">…</span>}
    </FieldButton>
  );
}

export function NumberField({
  value,
  onSave,
  busy,
  suffix,
}: {
  value: number | null;
  onSave: (v: number | null) => void;
  busy?: boolean;
  suffix?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value?.toString() ?? "");
  if (editing) {
    return (
      <input
        autoFocus
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          const n = parseFloat(draft.replace(/[^0-9.]/g, ""));
          onSave(Number.isFinite(n) ? n : null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(value?.toString() ?? "");
            setEditing(false);
          }
        }}
        className="field-touch w-full rounded-md border border-accent bg-app px-1.5 py-1 text-[13px] tabular-nums text-ink outline-none"
      />
    );
  }
  return (
    <FieldButton
      onClick={() => {
        setDraft(value?.toString() ?? "");
        setEditing(true);
      }}
      empty={value == null}
    >
      <span className="tabular-nums">
        {value != null ? `${value}${suffix ? ` ${suffix}` : ""}` : EMPTY}
      </span>
      {busy && <span className="ml-2 text-faint">…</span>}
    </FieldButton>
  );
}

export function DateField({
  value,
  onSave,
  busy,
}: {
  value: string;
  onSave: (v: string) => void;
  busy?: boolean;
}) {
  return (
    // min-w-0 + w-full: a native date input's intrinsic width is far wider than
    // its text (it reserves room for the picker button), and it won't shrink on
    // its own. Left unconstrained it overflows its column and paints over the
    // next field — visible as jumbled labels wherever fields sit side by side.
    <span className="flex w-full min-w-0 items-center">
      <input
        type="date"
        value={value}
        onChange={(e) => onSave(e.target.value)}
        className="field-touch -ml-1.5 w-full min-w-0 rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[13px] tabular-nums text-ink transition-colors hover:bg-hover focus:border-accent focus:outline-none"
      />
      {busy && <span className="ml-1 text-faint">…</span>}
    </span>
  );
}

export function SelectField<T extends string>({
  value,
  options,
  onSave,
  renderValue,
  busy,
}: {
  value: T;
  options: readonly T[];
  onSave: (v: T) => void;
  renderValue?: (v: T) => ReactNode;
  busy?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (editing || !renderValue) {
    return (
      <span className="inline-flex w-full items-center">
        <select
          autoFocus={editing}
          value={value}
          onChange={(e) => {
            onSave(e.target.value as T);
            setEditing(false);
          }}
          onBlur={() => setEditing(false)}
          className="field-touch -ml-1.5 w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[13px] text-ink transition-colors hover:bg-hover focus:border-accent focus:outline-none"
        >
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        {busy && <span className="ml-1 text-faint">…</span>}
      </span>
    );
  }
  return (
    <FieldButton onClick={() => setEditing(true)} empty={false}>
      {renderValue(value)}
      {busy && <span className="ml-2 text-faint">…</span>}
    </FieldButton>
  );
}

function FieldButton({
  onClick,
  empty,
  mono,
  children,
}: {
  onClick: () => void;
  empty: boolean;
  mono?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`field-touch -mx-1.5 flex w-full min-w-0 items-center rounded-md px-1.5 py-1 text-left text-[13px] transition-colors hover:bg-hover ${
        empty ? "text-muted" : "text-ink"
      } ${mono ? "font-mono" : ""}`}
    >
      {/* Truncate long single-line values (e.g. Stripe URLs) so they never
          overflow the narrow rail; the full value shows on click-to-edit. */}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

/* inline title for the rail header */
function InlineTitle({
  value,
  onSave,
}: {
  value: string;
  onSave: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          onSave(draft.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        className="w-full rounded-md border border-accent bg-app px-1 py-0.5 text-[16px] font-semibold text-ink outline-none"
      />
    );
  }
  return (
    <h1
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      className="-mx-1 cursor-text truncate rounded px-1 text-[16px] font-semibold text-ink transition-colors hover:bg-hover"
    >
      {value}
    </h1>
  );
}

/* ============================ delete affordance ============================ */

export function DangerRow({
  label,
  onConfirm,
}: {
  label: string;
  onConfirm: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="mt-6 border-t border-line pt-4">
      {confirming ? (
        <div className="flex items-center gap-3 text-[13px]">
          <span className="text-muted">Confirm delete?</span>
          <button
            onClick={onConfirm}
            className="font-medium text-expense transition-opacity hover:opacity-80"
          >
            Delete
          </button>
          <button
            onClick={() => setConfirming(false)}
            className="text-muted transition-colors hover:text-ink"
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          onClick={() => setConfirming(true)}
          className="text-[13px] text-expense transition-opacity hover:opacity-80"
        >
          {label}
        </button>
      )}
    </div>
  );
}

// Inline two-step delete: a quiet text button that arms into Delete / Cancel.
// The lightweight sibling of DangerRow, for card footers and list-row actions.
export function InlineDelete({
  label,
  onConfirm,
}: {
  label: string;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  if (armed) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px]">
        <button
          onClick={onConfirm}
          className="font-medium text-expense transition-opacity hover:opacity-80"
        >
          Delete
        </button>
        <button
          onClick={() => setArmed(false)}
          className="text-muted transition-colors hover:text-ink"
        >
          Cancel
        </button>
      </span>
    );
  }
  return (
    <button
      onClick={() => setArmed(true)}
      className="text-[12px] text-muted transition-colors hover:text-expense"
    >
      {label}
    </button>
  );
}

/* ============================ toast ============================ */

// Non-blocking status pill for save failures / validation. Dark, bottom-center,
// auto-dismissing. role="status" + aria-live announce it to screen readers.
export function RecordToast({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDismiss, 4000);
    return () => clearTimeout(t);
  }, [message, onDismiss]);

  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      style={{ zIndex: "var(--z-toast)" }}
      className="record-toast fixed bottom-5 left-1/2 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-xl bg-ink-btn px-3.5 py-2.5 text-[13px] text-white shadow-pop"
    >
      <span>{message}</span>
      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        className="text-white/70 transition-colors hover:text-white"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
          <path
            d="M4 4l8 8M12 4l-8 8"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}

/* small util so pages can build sibling navigation */
export function siblingNav(
  ids: string[],
  currentId: string,
  hrefFor: (id: string) => string,
) {
  const index = ids.indexOf(currentId);
  if (index === -1) return undefined;
  return {
    index,
    total: ids.length,
    prevHref: index > 0 ? hrefFor(ids[index - 1]) : undefined,
    nextHref: index < ids.length - 1 ? hrefFor(ids[index + 1]) : undefined,
  };
}

/* re-export router for callers that delete + redirect */
export { useRouter };

/* ============================ icons ============================ */

function FieldIcon({ name }: { name: IconName }) {
  const p = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.3,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  const wrap = (children: ReactNode) => (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
      {children}
    </svg>
  );
  switch (name) {
    case "building":
      return wrap(
        <>
          <rect x="3" y="2.5" width="7" height="11" rx="1" {...p} />
          <path d="M10 6h3v7.5H10M5 5h3M5 7.5h3M5 10h3" {...p} />
        </>,
      );
    case "tag":
      return wrap(
        <>
          <path d="M8.5 2.5H3v5.5l5.5 5.5 5-5L8.5 2.5Z" {...p} />
          <circle cx="5.4" cy="5.4" r="0.9" fill="currentColor" stroke="none" />
        </>,
      );
    case "status":
      return wrap(
        <>
          <circle cx="8" cy="8" r="5.5" {...p} />
          <circle cx="8" cy="8" r="2.2" fill="currentColor" stroke="none" />
        </>,
      );
    case "pin":
      return wrap(
        <>
          <path d="M8 14s4.5-4 4.5-7.5a4.5 4.5 0 1 0-9 0C3.5 10 8 14 8 14Z" {...p} />
          <circle cx="8" cy="6.4" r="1.6" {...p} />
        </>,
      );
    case "wifi":
      return wrap(
        <>
          <path d="M2.5 6a8 8 0 0 1 11 0M4.5 8.5a4.5 4.5 0 0 1 7 0" {...p} />
          <circle cx="8" cy="11.5" r="0.9" fill="currentColor" stroke="none" />
        </>,
      );
    case "lock":
      return wrap(
        <>
          <rect x="3.5" y="7" width="9" height="6.5" rx="1.2" {...p} />
          <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" {...p} />
        </>,
      );
    case "filter":
      return wrap(<path d="M3 4h10l-4 4.5v4l-2 1v-5L3 4Z" {...p} />);
    case "money":
      return wrap(
        <>
          <rect x="2.5" y="4" width="11" height="8" rx="1.4" {...p} />
          <circle cx="8" cy="8" r="1.8" {...p} />
        </>,
      );
    case "calendar":
      return wrap(
        <>
          <rect x="2.5" y="3.5" width="11" height="10" rx="1.4" {...p} />
          <path d="M2.5 6.2h11M5.5 2.5v2.4M10.5 2.5v2.4" {...p} />
        </>,
      );
    case "user":
      return wrap(
        <>
          <circle cx="8" cy="5.5" r="2.4" {...p} />
          <path d="M3.5 13c.6-2.4 2.3-3.6 4.5-3.6S11.9 10.6 12.5 13" {...p} />
        </>,
      );
    case "globe":
      return wrap(
        <>
          <circle cx="8" cy="8" r="5.5" {...p} />
          <path d="M2.5 8h11M8 2.5c1.8 1.6 1.8 9.4 0 11M8 2.5c-1.8 1.6-1.8 9.4 0 11" {...p} />
        </>,
      );
    case "note":
      return wrap(
        <>
          <path d="M4 2.5h8v11H4z" {...p} />
          <path d="M6 6h4M6 8.5h4M6 11h2.5" {...p} />
        </>,
      );
    case "hash":
      return wrap(
        <path d="M6 2.5 4.5 13.5M11.5 2.5 10 13.5M3 5.5h10M2.5 10.5h10" {...p} />,
      );
    case "clock":
      return wrap(
        <>
          <circle cx="8" cy="8" r="5.5" {...p} />
          <path d="M8 5v3l2 1.5" {...p} />
        </>,
      );
    case "bed":
      return wrap(
        <path
          d="M2.5 5v8M2.5 8.5h11V13M13.5 8.5a2 2 0 0 0-2-2H7v2M2.5 11h11"
          {...p}
        />,
      );
    case "bath":
      return wrap(
        <>
          <path d="M2.5 8.5h11v1.5a2.5 2.5 0 0 1-2.5 2.5H5a2.5 2.5 0 0 1-2.5-2.5V8.5Z" {...p} />
          <path d="M4 8.5V4.2A1.7 1.7 0 0 1 5.7 2.5c.9 0 1.3.5 1.5 1M4 13l-.7 1M12 13l.7 1" {...p} />
        </>,
      );
    case "car":
      return wrap(
        <>
          <path d="M2.5 10.5v-2l1.3-3a1.5 1.5 0 0 1 1.4-1h5.6a1.5 1.5 0 0 1 1.4 1l1.3 3v2" {...p} />
          <path d="M2.5 10.5h11v2H2.5z" {...p} />
          <circle cx="5" cy="12.5" r="1" {...p} />
          <circle cx="11" cy="12.5" r="1" {...p} />
        </>,
      );
    case "trash":
      return wrap(
        <path
          d="M3 4.5h10M6.5 4.5V3.5a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1M4.5 4.5l.5 8a1 1 0 0 0 1 .9h4a1 1 0 0 0 1-.9l.5-8"
          {...p}
        />,
      );
    case "phone":
      return wrap(
        <path
          d="M5 2.5 6.5 6 5 7.5a8 8 0 0 0 3.5 3.5L10 9.5 13.5 11v2a1 1 0 0 1-1.1 1A10.5 10.5 0 0 1 3 4.6 1 1 0 0 1 4 3.5h1Z"
          {...p}
        />,
      );
    case "mail":
      return wrap(
        <>
          <rect x="2" y="3.5" width="12" height="9" rx="1.5" {...p} />
          <path d="M2.5 4.5 8 8.5l5.5-4" {...p} />
        </>,
      );
  }
}
