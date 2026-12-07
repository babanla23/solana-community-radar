# X Radar in-site collection setup

The **Collect latest posts** button now calls the Cloudflare Worker at `/collect`. The Worker dispatches the existing GitHub Actions workflow server-side. Visitors do not need to open GitHub or receive a GitHub token.

## Required Cloudflare Worker secrets

In Cloudflare Dashboard → Workers & Pages → `radar-search` → Settings → Variables and Secrets, add:

- `RADAR_ADMIN_TOKEN`: a long, random owner-only token (at least 32 random bytes). This is the token entered when the owner clicks Collect latest posts.
- `GITHUB_ACTIONS_TOKEN`: a fine-grained GitHub PAT limited to this repository, with **Actions: Read and write** permission. It is used only by the Worker to dispatch the workflow. Keep it secret.
- Keep the existing `TWITTERAPI_IO_KEY` secret unchanged.

After adding secrets, deploy the updated `cloudflare/x-radar-worker.js` to the existing Worker. Do not put any of these values in the website source.

## Usage and protection

- The browser asks for the owner token on first use and keeps it only in session storage for that browser tab/session.
- The Worker validates the token and allows one collection trigger per IP per five minutes (best-effort isolate throttle).
- Add a Cloudflare dashboard Rate Limiting rule for the Worker route as a second layer; in-memory Worker limits alone are not a durable global rate limiter.
- GitHub Actions still runs the existing capped one-page collection and publishes `x-radar-data.json`. It remains an administrative backend, not a page visitors need to open.
- After the workflow finishes, the published snapshot is fetched by X Radar. Search X remains a separate live-search feature.

## Important

The code change alone does not activate collection until the two new Worker secrets are configured and the Worker is redeployed. Never share `RADAR_ADMIN_TOKEN` or `GITHUB_ACTIONS_TOKEN` publicly. If the token is exposed, rotate it immediately.
