# PLUTO AI background service setup

This service moves bounded, read-only Jupiter quote observation off the browser. Cloudflare Cron runs once per minute, so it continues while the laptop is asleep, the screen is off, or the dashboard is closed. It does **not** yet run the automated paper strategy or place trades.

## Required Cloudflare resources

1. Create a Cloudflare D1 database named `pluto-ai-background`.
2. Apply `cloudflare/pluto-ai-schema.sql` to that database.
3. Replace the placeholder `database_id` in `cloudflare/wrangler-pluto-ai.toml` with the database ID.
4. Deploy the Worker from this directory using Wrangler, with `pluto-ai-worker.js` as the entry point and the provided config.
5. Create a Cloudflare Access self-hosted application for the Worker hostname. Restrict the policy to the owner's email only. The Access application audience tag is the `ACCESS_AUD`.
6. Set Worker variables `ACCESS_TEAM_DOMAIN` (for example `https://your-team.cloudflareaccess.com`), `ACCESS_AUD`, and `PLUTO_ALLOWED_EMAILS` (comma-separated exact allowed email addresses).
7. Add the Jupiter API key as a Worker secret named `JUPITER_API_KEY`. Never put it in GitHub Pages, HTML, a public repository, or browser storage.

## Endpoints

- `GET /api/status` — list the signed-in owner's latest observation sessions.\n- `GET /api/observations?sessionId=...` — retrieve up to 20 samples for a session owned by the signed-in user.
- `POST /api/observe/start` with `{"mint":"...","usdSize":25}` — start a bounded session.
- `POST /api/observe/stop` with `{"id":"..."}` — stop an active session.

The Worker validates the Cloudflare Access JWT signature, issuer, audience, expiry, and allowlisted email. Do not expose an admin token in frontend JavaScript.

## Safety limits

- Observation only: Jupiter price lookup plus exact-size quote-only sell route; no taker, signer, wallet, transaction construction, signing, or broadcast.
- One sample per minute, maximum 20 samples or 20 minutes, whichever comes first.
- Maximum three concurrent sessions per owner; USD size is limited to $1–$1,000.
- All observations are stored in D1, not in the browser.
- Quote output is an estimate, not an executed fill or proof of realizable slippage.
- A scheduled invocation can be delayed by provider availability, Cloudflare scheduling, or rate limits. It is not a millisecond execution system.

## Current status

The source and schema are prepared in the PLUTO feature branch. The service is not live until the D1 database, Access application, Worker secrets, and deployment are configured. The static GitHub Pages dashboard is not yet wired to these endpoints; the next integration step is the authenticated background-session controls and durable observation history in PLUTO.
