// One header pattern for every route — Terra journal style: a "plate stamp"
// eyebrow row (Nº 0X · NAME, optional right stamp), then a serif title, optional
// meta, and right-aligned actions.
export function PageHeader({
  title,
  meta,
  action,
  eyebrow,
  stamp,
}: {
  title: string;
  meta?: string;
  action?: React.ReactNode;
  eyebrow?: string;
  stamp?: string;
}) {
  return (
    <header>
      {(eyebrow || stamp) && (
        <div className="eyebrow mb-3 flex items-center justify-between">
          <span>{eyebrow}</span>
          {stamp && <span>{stamp}</span>}
        </div>
      )}
      <div className="flex min-h-[32px] items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-[22px] font-semibold">{title}</h1>
          {meta && <p className="mt-1 text-[13px] text-muted">{meta}</p>}
        </div>
        {action && <div className="flex items-center gap-2.5">{action}</div>}
      </div>
    </header>
  );
}
