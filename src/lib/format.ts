// Display helpers shared across server and client components.

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatMoney(n: number | null | undefined): string {
  if (n == null) return "—";
  return usd.format(n);
}

// Signed money for transaction amounts (keeps the leading minus visible).
export function formatSigned(n: number): string {
  return usd.format(n);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  // iso is YYYY-MM-DD; render without timezone drift.
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// "2026-06" -> "June 2026"
export function formatMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}
