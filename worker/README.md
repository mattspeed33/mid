# Modernova — Furnished Finder worker

The **event-driven, multi-tenant** agent. It's an idle HTTP service: the app pings
it when it queues a reply, and it opens **one** remote browser session (via
[Steel](https://steel.dev)) to post that reply into the FF thread, then closes. No
polling, no always-on browser — browser time is consumed only for the seconds it
takes to post a real reply. Inbox capture is fully email-driven (the app's Resend
inbound webhook), so the browser only ever **posts**.

```
app (Vercel)                              worker (this — idle HTTP service)
  Settings → Connect FF (Steel viewer)      GET  /health        → ok
    → captures auth (cookies/localStorage)   POST /run {ownerId} → 202, then async:
      into ff_connections.auth_context          outbox empty? → no session (free)
  AI queues a reply ──▶ triggerFfPost ─────▶    else: Steel session w/ saved auth
  /api/agent/outbox  ◀───────────────────────    → post queued replies into FF
  /api/agent/outbox/:id/posted ◀─────────────    → mark posted
  ff_connections (status/health) ◀───────────    → refresh auth / mark expired
```

## Why a separate service
The app is serverless (Vercel) and can't run Playwright over CDP within function
limits. This is a tiny long-running Node HTTP server. It connects to **remote**
Steel browsers over CDP, so the container needs no browser binary — just `node` +
`playwright-core`.

## Run locally
```
cd worker
npm install
cp .env.example .env          # fill all values (incl. STEEL_API_KEY)
npm start                     # starts the HTTP server on PORT (default 8080)
npm run drain-all             # one-off: drain every connected owner's outbox
# trigger a run by hand:
curl -XPOST localhost:8080/run -H "authorization: Bearer $AGENT_SECRET" \
  -H 'content-type: application/json' -d '{"ownerId":"user_..."}'
```

## Deploy to Railway

This folder has a `Dockerfile` + `railway.json` (single replica, `/health` check).
The worker is now a **web service** — it must expose a port and have a public URL so
the Vercel app can reach `POST /run`.

1. [railway.app](https://railway.app) → service from `mattspeed33/mid`,
   **Settings → Root Directory = `worker`**.
2. **Settings → Networking → Generate Domain** (binds to `PORT`, which Railway sets).
   Copy the `https://…up.railway.app` URL.
3. **Variables:** `APP_URL`, `AGENT_SECRET`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `STEEL_API_KEY`, `MAX_IMPORT`. (`PORT` is automatic.)
4. **Deploy.** Logs should show `FF worker (event-driven) listening on :<port>`.
5. In **Vercel**, set `FF_WORKER_URL` = the Railway domain (Production) so the app
   can trigger `/run`.

Keep it to **one replica** (a persistent FF login is single-session). `railway.json`
sets `numReplicas: 1`.

## Env
- `APP_URL`, `AGENT_SECRET` — the app + its agent-API bearer (must match the app)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — to read/update `ff_connections`
- `STEEL_API_KEY` — the Steel remote-browser key
- `MAX_IMPORT` (default 60) — bounds a manual `--once` drain
- `PORT` — provided by Railway

## Notes
- Setup per landlord = clicking "Connect Furnished Finder" once in the app; the app
  captures the auth into `ff_connections.auth_context` (cookies + localStorage),
  which the worker replays via Steel's `sessionContext`. No FF credentials are stored.
- When the saved login expires, the owner's connection is marked `expired` and the
  app prompts them to reconnect.
- Cost ≈ (number of real FF replies) × seconds/post of Steel session time. Zero when
  idle — `/run` opens no session if the outbox is empty.
