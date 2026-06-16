// Quiet placeholder block for async lists. Pairs with route-level loading.tsx so
// navigations show structure immediately instead of a blank gap. The pulse is
// neutralized under prefers-reduced-motion by the global motion block.
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton rounded-md ${className}`} aria-hidden />;
}
