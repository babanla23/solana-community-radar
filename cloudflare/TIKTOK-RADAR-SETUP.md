# TikTok Radar by PLUTO — setup

## What is in this first build

- `tiktok-radar.html`: standalone PLUTO-branded page with General Radar, Crypto Radar, Mention Finder, Creator Finder, and Trending & Hashtags modes.
- `cloudflare/tiktok-radar-worker.js`: server-side HasData adapter. The browser never receives the provider API key.
- The existing Community Radar, X Radar, and Audience Finder navigation now link to TikTok Radar.

## Provider and free allowance

The first adapter uses the HasData TikTok Search API. Its published free plan currently includes 1,000 credits/month, equivalent to 100 successful TikTok scrapes. Search supports keyword video search and user search. HasData documents caption text, hashtags, parsed @mentions, creator handles, video URLs, and engagement counts in its search results.

Monid remains a candidate provider for a second adapter. Its published Free Social API advertises TikTok search/profile/video/comments/transcript tools and a shared free call allowance. Its agent/MCP flow is not the same as a simple browser REST endpoint, so do not put a Monid key in this Worker or guess an endpoint. Add it only after its direct API contract is confirmed.

## Deploy the Worker

1. In Cloudflare, create a Worker named `tiktok-radar`.
2. Paste the complete contents of `cloudflare/tiktok-radar-worker.js` into the Worker editor and deploy it.
3. In Worker Settings → Variables and Secrets, add a secret named `HASDATA_API_KEY` with the API key from HasData.
4. Keep the Worker URL as `https://tiktok-radar.babanlaakorede23.workers.dev/`. If Cloudflare gives the Worker a different URL, update `API_URL` in `tiktok-radar.html`.
5. Confirm the Worker route is reachable from `https://babanla23.github.io`.

## Important behaviour / limitations in this first pass

- Searches are user-triggered. There is no background polling.
- The Worker has a basic per-IP request throttle. Add a Cloudflare rate-limiting rule before promoting the endpoint widely; HasData's free monthly quota is finite.
- General and Crypto Radar use keyword video search.
- Trending & Hashtags uses HasData's separate TikTok Discover endpoint and sorts the returned topic sample by plays. This is not a complete platform-wide trending ranking.
- Creator Finder uses HasData keyword search with `type=user`.
- Mention Finder searches the supplied term and checks returned caption text plus the structured `mentions` array. It cannot guarantee discovery of every post where a person is tagged; the API returns a sample of public search results.
- Trending & Hashtags uses a Discover topic feed; it is not a platform-wide TikTok trending ranking.
- Date and sort controls are intentionally not exposed until the selected provider endpoint supports those parameters in this adapter.
- TikTok's official Research API is restricted to approved, eligible non-commercial research projects, so it is not the foundation for this commercial/social-discovery tool.

## Live verification

The repository files are committed, but a live search has not been run. It requires the HasData key to be configured as the Cloudflare Worker secret. Never paste the key into chat or commit it to GitHub.
