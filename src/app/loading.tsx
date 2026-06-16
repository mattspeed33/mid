import { Skeleton } from "@/components/skeleton";

// Home dashboard loading state — mirrors the metric band + feed/queue layout.
export default function HomeLoading() {
  return (
    <div className="paper-surface min-h-full">
      <div className="mx-auto max-w-[1100px] px-8 py-8">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-7 w-44" />

        <div className="mt-6 card flex flex-col divide-y divide-line sm:flex-row sm:divide-x sm:divide-y-0">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex-1 px-5 py-4">
              <Skeleton className="h-7 w-16" />
              <Skeleton className="mt-2.5 h-3 w-24" />
            </div>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-[1.4fr_1fr]">
          <div className="card p-0">
            <div className="border-b border-line px-5 py-3.5">
              <Skeleton className="h-5 w-40" />
            </div>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-5 py-3">
                <Skeleton className="h-[22px] w-[22px] rounded-full" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-3 w-12" />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-5">
            <div className="card p-5">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="mt-4 h-4 w-full" />
              <Skeleton className="mt-2 h-4 w-3/4" />
            </div>
            <div className="card p-5">
              <Skeleton className="h-5 w-24" />
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="mt-3 h-4 w-full" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
