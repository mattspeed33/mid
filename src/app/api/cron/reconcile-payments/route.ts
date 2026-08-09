import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/agent-auth";
import { reconcileAllPayments } from "@/actions/reconcile";

export const dynamic = "force-dynamic";
// Walks every reservation with a payment link and asks Stripe about each, so
// give it room. It's idempotent, so a timeout just means the next run finishes.
export const maxDuration = 300;

// Daily drift repair. The Stripe webhook is push-based and lossy — an endpoint
// added after a payment, one failed delivery, a rotated signing secret — and
// nothing in the app would ever notice. This pulls the truth instead, so a
// missed event heals itself within a day rather than waiting to be spotted.
export async function GET(req: Request) {
  if (!cronAuthorized(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await reconcileAllPayments();
  return NextResponse.json(result);
}
