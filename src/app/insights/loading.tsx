import { Skeleton } from "@/components/skeleton";

// Insights loading state — hero figure + chart cards.
export default function InsightsLoading() {
  return (
    <div className="mx-auto max-w-[1140px] px-11 pb-16 pt-9">
      <Skeleton className="h-3 w-28" />
      <div className="mt-5 flex items-end justify-between gap-8 border-b border-line pb-7">
        <div>
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-3 h-16 w-56" />
          <Skeleton className="mt-3.5 h-6 w-40" />
        </div>
        <Skeleton className="h-24 w-[300px]" />
      </div>
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="card p-6">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-4 h-28 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
