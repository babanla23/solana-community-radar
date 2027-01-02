# Solana Community Radar

Free browser dashboard for Solana token discovery.

## Features
- Reads latest Solana token profiles, boosted-token feeds and pair-search results from public DexScreener endpoints.
- Adds GeckoTerminal's paginated Solana new-pool feed (up to five pages per refresh) and DexPaprika's independent newest-pools feed, then merges tokens by contract address.
- Uses DexPaprika as a second independent source; its keyless tier can lag the newest hour, while GeckoTerminal public API is rate-limited, so pagination is deliberately capped to protect refresh reliability.
- Opens on a Radar Top 300 priority list of active and newly created Solana tokens, with separate Trending 6H, 1H, 5M and New 1H/5M views.
- Ranks tokens using DexScreener market data: 6H/1H/5M volume and transactions, liquidity, positive price movement and pair age.
- Keeps All Projects available separately, including projects without a Community link or market-data minimum.
- The Radar Top 300 is an independent estimate, not DexScreener's exact proprietary ranking order.
- Enriches discovered tokens with market pairs and available activity metrics.
- Uses 57 keyword searches alongside the five DexScreener profile/boost feeds, paginated GeckoTerminal Solana new-pools, and DexPaprika newest-pools. All Projects has no minimum liquidity, volume, market-cap, or Community-link requirement.
- Search, sorting, new/established filters, and a watchlist.
- Add an exact X Community URL to a project. X profile URLs are never presented as Community links.
- Keeps projects visible when a Community URL is not known.

## Current limitations
- A free GitHub Actions runner refreshes the discovery snapshot approximately every five minutes. The phone downloads a single static JSON file rather than sending dozens of market-data requests itself.
- DexScreener's public API documents pair market data, but not the proprietary ranking used on its homepage. The Radar therefore calculates and labels its own Top 300 score from available activity, liquidity and age metrics; the exact DexScreener board remains available through the link on the dashboard.
- Watchlist and manually added Community URLs are saved in the current browser only, not synced to a cloud database.
- X Community discovery uses a budget-capped GitHub Actions workflow and your TwitterAPIs key stored as a repository secret. It searches token-specific Community names from the full discovery snapshot in rotating batches, then checks public member rosters for linked project accounts.
- DexScreener feeds are discovery sources, not a complete list of all Solana tokens.

## TikTok Radar by PLUTO

A separate page at [TikTok Radar](https://babanla23.github.io/solana-community-radar/tiktok-radar.html) adds General Radar, Crypto Radar, Mention Finder, Creator Finder, and Trending & Hashtags modes. It uses a server-side Cloudflare Worker so provider credentials never appear in browser code.

The first adapter uses HasData keyword video/user search. Its published free tier currently includes 1,000 credits per month (100 successful TikTok scrapes). Mention Finder checks caption text and structured @mentions returned in search results; it cannot guarantee every tagged post. Trending & Hashtags is currently keyword discovery, not a complete platform-wide trend feed.

To connect live search, follow [the Cloudflare Worker setup guide](cloudflare/TIKTOK-RADAR-SETUP.md) and configure the `HASDATA_API_KEY` secret. The page and Worker source are committed, but live search remains inactive until that secret is configured and the Worker is deployed.

## Publish for free with GitHub Pages
1. Open repository Settings, then Pages.
2. Under Build and deployment, select Deploy from a branch.
3. Select branch main and folder /(root), then Save.
4. GitHub will publish the site at https://babanla23.github.io/solana-community-radar/.

The site uses no paid subscription or custom domain.

## How the Radar Top 300 is ranked
The discovery runner collects Solana token profiles, boosts, community takeovers and pair-search results through DexScreener's public API, plus paginated Solana new-pool feeds from GeckoTerminal and DexPaprika. It calculates percentile scores for 6H activity (50% of the overall score), 1H activity (20%), 5M activity (10%) and pair freshness (20%). Each activity window considers volume, transaction count, positive price movement and liquidity. The dashboard displays the first 300 projects in this Radar ranking, plus separate 6H/1H/5M activity and recent-pair views.

This is a transparent independent estimate, not a copy of DexScreener's proprietary rank order. See the [official DexScreener API reference](https://docs.dexscreener.com/api/reference) for the public market-data endpoints.

## Deep X Community lookup (optional free-credit test)

The GitHub Actions workflow searches public X Communities using Solana ecosystem terms and rotating batches of names/tickers from the full discovery snapshot (currently hundreds of tokens, including tokens found outside DexScreener). It then matches known Solana-linked X handles against public Community member rosters. It can therefore discover Communities not listed on DexScreener and associate them with project accounts when a public roster match exists. A missing match does not prove that an account has no Community.

### One-time secure setup
1. In the repository, open **Settings → Secrets and variables → Actions → New repository secret**.
2. Name the secret exactly `TWITTERAPIS_KEY` and paste the API key there. Do not put the key in `index.html`, `community-data.json`, or a chat message.
3. The workflow runs when the enrichment script or discovery snapshot changes; you can also start it from **Actions → Discover X profile communities → Run workflow**.
4. The default run budget is capped at $0.15 and preserves at least $0.02 of provider credits. The script checks the provider balance before making paid reads. Each run searches broad Solana terms plus up to 40 rotating token-specific queries, so subsequent runs cover more of the full token list instead of repeating the same first batch. The target set can include up to 1,000 Solana-linked X accounts.
5. When it finishes, the generated public data file `community-data.json` is committed to the repository. GitHub Pages redeploys the site, and confirmed roster matches appear under the matching project cards.

### API usage and privacy
- The provider's balance-check endpoint is free. Each X profile lookup and each Community-membership page is currently listed at $0.0008 per request.
- A 20-profile test normally uses about $0.032 if each profile needs one user lookup and one membership page. A 250-profile batch normally uses about $0.40. Profiles with more than 100 Communities may need additional pages, still subject to the hard run budget.
- Results are public X profile and Community metadata. The API key stays in GitHub Actions Secrets and is not published to the website.
- Community rosters are cached for 30 days to avoid repeatedly paying to scan the same lists. New token-specific search batches rotate across the full discovery snapshot; unmatched profiles are not labelled as having zero memberships.
- The discovery input includes DexScreener, GeckoTerminal and DexPaprika feeds plus pair enrichment and keyword searches. It is broader than DexScreener alone, but it is still not a complete index of every Solana token or X account.

Latest X Community lookup data is published in `community-data.json`. The workflow runs on relevant discovery/enrichment updates and can also be started manually; every run remains subject to the configured spend cap.


## PLUTO AI background service (setup required)

A separate Cloudflare Worker and D1 schema are being prepared for authenticated, scheduled quote observation. Once deployed and connected, quote observation can continue while the dashboard is closed and your computer is asleep. It is not yet an automated trading bot: the first background milestone is quote-only research, with no wallet, signer, transaction, or real-money execution.

See [the background service setup and security guide](cloudflare/PLUTO-AI-BACKGROUND-SETUP.md). The Worker is not active until its D1 database, Cloudflare Access policy, Jupiter API key secret, and deployment are configured. The current browser observer still pauses when the tab is hidden.
