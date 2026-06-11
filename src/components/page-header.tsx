// One header pattern for every route: a quiet 15px title (Attio-restrained, not
// a 22px shout), an optional muted meta line, and right-aligned actions.
export function PageHeader({
  title,
  meta,
  action,
}: {
  title: string;
  meta?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex min-h-[32px] items-center justify-between gap-4">
      <div>
        <h1 className="text-[15px] font-semibold text-ink">{title}</h1>
        {meta && <p className="mt-0.5 text-[12px] text-muted">{meta}</p>}
      </div>
      {action && <div className="flex items-center gap-2.5">{action}</div>}
    </header>
  );
}
