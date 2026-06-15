# Modernova — Furnished Finder worker

The **always-on, multi-tenant** agent. One instance serves every landlord: each
loop it reads all connected owners, attaches to each one's persistent **Browserbase**
context (already logged into FF — set up once via the app's "Connect Furnished
Finder" live view), imports their inbox, and posts the AI's queued replies. No
per-user infrastructure, no laptop.

```
app (Vercel)                         worker (this, always-on)
  Settings → Connect FF (live view)     every SYNC_INTERVAL:
    → persists Browserbase context        for each connected owner:
                                            Browserbase session on their context
  /api/agent/import  ◀───────────────────  read FF inbox (Stream API) → import
  /api/agent/outbox  ◀───────────────────  post queued AI replies into FF threads
  ff_connections (status/health)  ◀──────  mark synced / expired
```

## Why a separate service
The app is serverless (Vercel) and can't hold a persistent browser/poll loop. This
is a long-running Node process. It connects to **remote** Browserbase browsers over
CDP, so the container needs no browser binary — just `node` + `playwright-core`.

## Run locally
```
cd worker
npm install
cp .env.example .env        # fill all values
npm run once                # single pass over all connected owners
npm start                   # continuous loop
```

## Deploy (Railway / Fly / Render — a worker, not a web service)
Build the `Dockerfile` and set the env vars from `.env.example`. Keep one instance
running; it processes owners with `CONCURRENCY` parallelism each pass.

## Env
- `APP_URL`, `AGENT_SECRET` — the app + its agent-API bearer (must match the app)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — to read `ff_connections`
- `BROWSERBASE_API_KEY`, `BROWSERBASE_PROJECT_ID`
- `SYNC_INTERVAL` (ms, default 300000), `CONCURRENCY` (default 3), `MAX_IMPORT` (60)

## Notes
- Setup per landlord = clicking "Connect Furnished Finder" once in the app. This
  service needs no per-user config.
- When a context's FF login expires, the owner's connection is marked `expired` and
  the app prompts them to reconnect.
- Cost ≈ owners × passes/day × minutes/pass of Browserbase session time. Tune
  `SYNC_INTERVAL`/`CONCURRENCY`.
