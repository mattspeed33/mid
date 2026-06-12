import "server-only";
import { auth } from "@clerk/nextjs/server";

// The tenant key for every row. `currentOwner()` is called at the top of each
// server action that reads or writes tenant data: reads filter
// `.eq("owner_id", owner)`, writes stamp `owner_id: owner`. One missed call is a
// cross-tenant leak, so this is the single chokepoint.
export async function currentOwner(): Promise<string> {
  const { userId } = await auth();
  if (!userId) throw new Error("Not authenticated");
  return userId;
}

// Non-throwing variant for code that may run signed-out (e.g. the root layout).
export async function currentOwnerOrNull(): Promise<string | null> {
  const { userId } = await auth();
  return userId ?? null;
}
