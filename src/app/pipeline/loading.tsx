import { Skeleton } from "@/components/skeleton";

// Pipeline board loading state — a row of column placeholders.
export default function PipelineLoading() {
  return (
    <div className="mx-auto max-w-[1400px] px-8 py-8">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-7 w-36" />

      <div className="mt-6 flex gap-3 overflow-hidden">
        {Array.from({ length: 5 }).map((_, c) => (
          <div key={c} className="w-72 shrink-0">
            <div className="flex items-center justify-between px-1 pb-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-5" />
            </div>
            <div className="flex flex-col gap-2">
              {Array.from({ length: c < 2 ? 3 : 1 }).map((_, i) => (
                <div key={i} className="card p-3">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="mt-2 h-3 w-24" />
                  <Skeleton className="mt-2.5 h-5 w-20" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
