# Modernova — Furnished Finder reply agent

A small, standalone Playwright worker that closes the FF reply loop. It is a
**separate service** from the Modernova app and talks to it only over the
bearer-authed agent API.

**Capture is NOT this agent's job.** New FF "Traveler Message" emails include the
full message, so the app captures leads by email-forward + AI extraction. This
agent does one thing: take the replies you've approved in the app and **post them
back into the matching Furnished Finder thread** (FF replies can't be sent by
email).

## How it fits

```
FF email  ──forward──▶  app (AI extract → lead, scored, drafted)
                          │  you approve the reply in the pipeline
                          ▼
                    app outbox  ◀──poll──  THIS AGENT  ──posts reply──▶  FF thread
                          ▲                                   │
                          └──────────── mark posted ◀─────────┘
```

API it uses (bearer `AGENT_SECRET`):
- `GET  {APP_URL}/api/agent/outbox?ownerId=…` → `[{ leadId, externalId, guestName, body }]`
- `POST {APP_URL}/api/agent/outbox/:leadId/posted`

`externalId` is the FF thread URL (the email's "Reply to This Message" link), which
the app extracts and stores. The agent opens it and posts `body`.

## Setup

```bash
cd agent
npm install
npx playwright install chromium      # one-time browser download
cp .env.example .env                 # then fill AGENT_SECRET + OWNER_ID
```

`.env` must set `AGENT_SECRET` to the **same** value as the app, and `OWNER_ID` to
your Clerk user id. `APP_URL` defaults to `http://localhost:3001`.

## Run

```bash
npm run login      # headed: sign into FF by hand (incl. 2FA), session is saved
npm run start      # headless: poll the outbox and post replies on a loop
npm run once       # single pass (good for testing)
```

`login` saves `storageState.json`; `start`/`once` reuse it. If FF logs you out,
just run `login` again.

## Confirming the FF selectors

The only FF-specific knowledge lives in `src/selectors.mjs`. FF's markup isn't a
stable contract, so before the first real run, open an FF message thread, inspect
the reply textarea and send button, and paste the real selectors there (each field
takes a list of candidates; the first match wins). On a failed post the agent
writes `error-<leadId>.png` so you can see what it saw.

## Notes

- Nothing here touches the database — only the two API endpoints above.
- Failed posts stay in the outbox and retry on the next pass.
- Keep this out of the Vercel deploy; run it on a small always-on box (or your
  machine) where a real browser can run.
