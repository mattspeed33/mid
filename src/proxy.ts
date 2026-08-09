import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Next.js 16 renamed Middleware → Proxy (same functionality). Clerk auth gates
// the whole app: every route requires a signed-in user EXCEPT the public ones
// below. Cron and webhooks carry their own secret guards (CRON_SECRET / Svix /
// Stripe signatures), and the Google OAuth callback must be reachable mid-flow.
const isPublicRoute = createRouteMatcher([
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/lease/(.*)", // public lease sign page (token-scoped)
  "/portal/(.*)", // public tenant portal (token-scoped)
  "/intake/(.*)", // public guest-details form (token-scoped)
  "/api/cron/(.*)",
  "/api/webhooks/(.*)",
  "/api/oauth/google/callback",
  "/api/oauth/slack/callback",
]);

export default clerkMiddleware(async (auth, request) => {
  if (!isPublicRoute(request)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    // Run on everything except Next internals and static files…
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // …and always on API routes.
    "/(api|trpc)(.*)",
  ],
};
