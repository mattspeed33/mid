"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { refreshInbox, unreadConversationCount } from "@/actions/inbox";
import { pendingTurnoverCount } from "@/actions/turnovers";
import { pendingRequestCount } from "@/actions/booking-requests";
import { MedianBar } from "@/components/median-bar";
import { MedianMark, MedianWordmark } from "@/components/median-logo";

// How often, while the tab is visible, to pull new mail + recount in the
// background so a fresh reply lights the badge without opening the Inbox.
const POLL_MS = 60_000;

// Nav is tiered so the product reads as one GTM tool: Grow is the core loop,
// Operate is the booking back-office, and Books (accounting) is the walled-off
// secondary, demoted to the bottom.
const NAV_GROUPS: {
  label: string;
  items: {
    href: string;
    label: string;
    icon: (p: { className?: string }) => React.ReactElement;
    exact?: boolean;
  }[];
}[] = [
  {
    label: "Grow",
    items: [
      { href: "/", label: "Home", icon: HomeIcon, exact: true },
      { href: "/pipeline", label: "Pipeline", icon: PipelineIcon },
      // Requests sit in Grow, not Operate: answering one is the conversion
      // moment, the end of the lead loop rather than back-office upkeep.
      { href: "/requests", label: "Requests", icon: RequestsIcon },
      { href: "/inbox", label: "Replies", icon: InboxIcon },
      { href: "/automations", label: "Automations", icon: AutomationsIcon },
    ],
  },
  {
    label: "Operate",
    items: [
      { href: "/reservations", label: "Reservations", icon: ReservationsIcon },
      { href: "/turnovers", label: "Turnovers", icon: TurnoversIcon },
      { href: "/properties", label: "Properties", icon: PropertiesIcon },
    ],
  },
  {
    label: "Books",
    items: [
      { href: "/insights", label: "Insights", icon: DashboardIcon },
      { href: "/transactions", label: "Transactions", icon: TransactionsIcon },
    ],
  },
];

export function Sidebar({
  brand,
  inboxUnread = 0,
  pendingTurnovers = 0,
  pendingRequests = 0,
  failedPayments = 0,
}: {
  brand: { name: string; subtitle: string };
  inboxUnread?: number;
  pendingTurnovers?: number;
  pendingRequests?: number;
  // Only failures get a badge. A payment landing is good news, and good news
  // shouldn't wear the same nag as something waiting on you.
  failedPayments?: number;
}) {
  const pathname = usePathname();
  const settingsActive =
    pathname === "/settings" || pathname.startsWith("/settings/");

  // Live unread badge. Seeded from the server (SSR-accurate first paint), then:
  //  - recount on navigation (cheap, reflects current DB state),
  //  - background poll + focus → pull new Gmail replies and recount (so a new
  //    message lights the badge without opening the Inbox),
  //  - "inbox:refresh" (dispatched when a thread is opened/sent) → recount fast,
  //    so reading clears the badge near-instantly.
  const [unread, setUnread] = useState(inboxUnread);
  const [turnoversDue, setTurnoversDue] = useState(pendingTurnovers);
  const [requestsDue, setRequestsDue] = useState(pendingRequests);

  // Recount on each navigation.
  useEffect(() => {
    let cancelled = false;
    unreadConversationCount()
      .then((n) => !cancelled && setUnread(n))
      .catch(() => {});
    pendingTurnoverCount()
      .then((n) => !cancelled && setTurnoversDue(n))
      .catch(() => {});
    pendingRequestCount()
      .then((n) => !cancelled && setRequestsDue(n))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  // Background sync-poll, focus, and read-event — set up once.
  useEffect(() => {
    let cancelled = false;
    const apply = (n: number) => !cancelled && setUnread(n);
    const recount = () => unreadConversationCount().then(apply).catch(() => {});
    const syncAndCount = () => {
      if (document.hidden) return;
      refreshInbox().then(apply).catch(() => {});
    };

    syncAndCount();
    const id = window.setInterval(syncAndCount, POLL_MS);
    const onFocus = () => syncAndCount();
    // Reading/sending a thread commits server-side just after navigation; recount
    // immediately and once more shortly after to catch the committed state.
    const onInboxRefresh = () => {
      recount();
      window.setTimeout(recount, 700);
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("inbox:refresh", onInboxRefresh);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("inbox:refresh", onInboxRefresh);
    };
  }, []);

  return (
    <aside className="sticky top-0 flex h-screen w-[248px] shrink-0 self-start flex-col overflow-y-auto bg-sidebar px-4 py-5">
      {/* Brand: boxplot mark + medianOS wordmark + live status. */}
      <div className="px-2 pb-5 pt-1">
        <div className="flex items-center gap-2.5">
          <MedianMark size={30} />
          <MedianWordmark size={20} reversed />
        </div>
        <div className="mt-2 flex items-center gap-2 pl-0.5">
          <span
            className="inline-flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.1em]"
            style={{ fontFamily: "var(--font-plex-mono)", color: "#7fae84" }}
          >
            <span
              className="h-[6px] w-[6px] rounded-full"
              style={{ background: "#5fa56a" }}
            />
            Live
          </span>
          {brand.name && (
            <span
              className="truncate text-[9.5px] uppercase tracking-[0.1em]"
              style={{ fontFamily: "var(--font-plex-mono)", color: "#6a665e" }}
            >
              · {brand.name}
            </span>
          )}
        </div>
      </div>

      {/* Search → command palette */}
      <button
        onClick={() => window.dispatchEvent(new Event("palette:open"))}
        className="mx-1 mb-3.5 flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-[13.5px] transition-colors"
        style={{
          background: "rgba(255,255,255,0.05)",
          border: "1px solid rgba(255,255,255,0.10)",
          color: "var(--color-sidebar-ink)",
        }}
      >
        <span className="text-[14px]">⌕</span>
        <span>Search</span>
        <span
          className="ml-auto rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold"
          style={{ background: "rgba(255,255,255,0.08)", color: "#b8b3a9" }}
        >
          ⌘K
        </span>
      </button>

      <nav className="flex flex-col gap-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="flex flex-col gap-0.5">
            <div
              className="px-2.5 pb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em]"
              style={{ fontFamily: "var(--font-plex-mono)", color: "#6a665e" }}
            >
              {group.label}
            </div>
            {group.items.map(({ href, label, icon: Icon, exact }) => {
              const active = exact
                ? pathname === href
                : pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={[
                    "flex items-center gap-2 rounded-[10px] py-2 pr-2.5 text-[14px] transition-colors duration-150",
                    active
                      ? "font-semibold text-sidebar-ink-active"
                      : "font-medium text-sidebar-ink hover:bg-sidebar-hover hover:text-sidebar-ink-active",
                  ].join(" ")}
                  style={{
                    transitionTimingFunction: "var(--ease-out-quint)",
                    background: active ? "rgba(255,255,255,0.06)" : undefined,
                  }}
                >
                  <MedianBar variant="marker" active={active} />
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {label}
                  {href === "/inbox" && <NavBadge count={unread} noun="unread" />}
                  {href === "/requests" && (
                    <NavBadge count={requestsDue} noun="awaiting your answer" />
                  )}
                  {href === "/turnovers" && (
                    <NavBadge count={turnoversDue} noun="needing scheduling" />
                  )}
                  {href === "/reservations" && (
                    <NavBadge
                      count={failedPayments}
                      noun="with a failed payment"
                    />
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="mt-auto pt-2">
        <Link
          href="/settings"
          aria-current={settingsActive ? "page" : undefined}
          className={[
            "flex items-center gap-2 rounded-[10px] py-2 pr-2.5 text-[14px] transition-colors duration-150",
            settingsActive
              ? "font-semibold text-sidebar-ink-active"
              : "font-medium text-sidebar-ink hover:bg-sidebar-hover hover:text-sidebar-ink-active",
          ].join(" ")}
          style={{
            transitionTimingFunction: "var(--ease-out-quint)",
            background: settingsActive ? "rgba(255,255,255,0.06)" : undefined,
          }}
        >
          <MedianBar variant="marker" active={settingsActive} />
          <SettingsIcon className="h-[18px] w-[18px] shrink-0" />
          Settings
        </Link>
        <div className="mt-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] text-sidebar-ink">
          <UserButton
            showName
            appearance={{ elements: { rootBox: "w-full", userButtonBox: "flex-row-reverse justify-end gap-2" } }}
          />
        </div>
      </div>
    </aside>
  );
}

// Count pill, right-aligned in a nav row (light pill on the dark nav). `noun`
// names what's being counted so the label isn't "unread" on every badge.
function NavBadge({ count, noun }: { count: number; noun: string }) {
  if (count <= 0) return null;
  return (
    <span
      aria-label={`${count} ${noun}`}
      className="ml-auto inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums"
      style={{ background: "rgba(255,255,255,0.12)", color: "#e8e4dc" }}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

function SettingsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <circle cx="8" cy="8" r="2.1" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M8 1.5v1.6M8 12.9v1.6M14.5 8h-1.6M3.1 8H1.5M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1M12.6 12.6l-1.1-1.1M4.5 4.5 3.4 3.4"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

function HomeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M2 7l6-4.5L14 7v6.5a.5.5 0 0 1-.5.5H2.5a.5.5 0 0 1-.5-.5V7Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="9.5" r="1.4" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function PipelineIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect x="2" y="2.5" width="3.2" height="11" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="6.4" y="2.5" width="3.2" height="7.5" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="10.8" y="2.5" width="3.2" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function DashboardIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect x="2" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="9" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="2" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="9" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function RequestsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M2.5 3.5h11v9h-11z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path
        d="M2.5 6.5h11M6 9.5h4"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

function TurnoversIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M3 6.5A5 5 0 0 1 12.5 5M13 6.5v-3M13 9.5A5 5 0 0 1 3.5 11M3 9.5v3"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PropertiesIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d="M2 7l6-4.5L14 7v6.5a.5.5 0 0 1-.5.5H2.5a.5.5 0 0 1-.5-.5V7Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M6.5 14V9.5h3V14" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

function TransactionsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d="M3 5h8M3 5l2.5-2.5M3 5l2.5 2.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 11H5m8 0-2.5-2.5M13 11l-2.5 2.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function InboxIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M2.5 4.5a1.5 1.5 0 0 1 1.5-1.5h8a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5v-7Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path
        d="M5 6.5h6M5 9h3.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

function AutomationsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M8.5 1.5 4 8.5h3l-.5 6 5-7.5H8l.5-5.5Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ReservationsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5 6.5h6M5 9h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
