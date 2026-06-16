import { Skeleton } from "@/components/skeleton";

// Inbox loading state — thread list rail + empty reading pane.
export default function InboxLoading() {
  return (
    <div className="flex h-screen">
      <div className="w-[380px] shrink-0 border-r border-line px-5 py-5">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="mt-3 h-7 w-32" />
        <div className="mt-5 flex flex-col gap-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="rounded-xl px-3 py-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-2 h-4 w-40" />
              <Skeleton className="mt-1.5 h-3 w-28" />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center">
        <Skeleton className="h-4 w-48" />
      </div>
    </div>
  );
}
