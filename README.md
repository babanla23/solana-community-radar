# Solana Community Radar

Free browser dashboard for Solana token discovery.

## Features
- Reads latest Solana token profiles and boosted-token feeds from public DexScreener endpoints.
- Includes dedicated Trending 5M, Trending 1H and New Pairs tabs that open the matching DexScreener pages; automatic ranking import is not yet available.
- Enriches discovered tokens with market pairs and available activity metrics.
- Uses 57 keyword searches alongside the five DexScreener profile/boost feeds. All Projects has no minimum liquidity, volume, market-cap, or Community-link requirement.
- Search, sorting, new/established filters, and a watchlist.
- Add an exact X Community URL to a project. X profile URLs are never presented as Community links.
- Keeps projects visible when a Community URL is not known.

## Current limitations
- The browser scans the documented DexScreener profile, boost and pair-search feeds every five minutes while open.
- Trending 5M, Trending 1H, and New Pairs tabs are present, with direct links to the corresponding DexScreener pages. Automatic import is not active: DexScreener's official public REST documentation does not expose these ranking lists, the website pages returned a Cloudflare 403 to the GitHub background runner during testing, and the attempted internal ranking socket returned 404. The experimental import workflow is therefore manual-only and does not overwrite data when source requests fail.
- Watchlist and manually added Community URLs are saved in the current browser only, not synced to a cloud database.
- Optional deep X Community lookups use a manually triggered GitHub Actions workflow and your TwitterAPIs key stored as a repository secret.
- DexScreener feeds are discovery sources, not a complete list of all Solana tokens.

## Publish for free with GitHub Pages
1. Open repository Settings, then Pages.
2. Under Build and deployment, select Deploy from a branch.
3. Select branch main and folder /(root), then Save.
4. GitHub will publish the site at https://babanla23.github.io/solana-community-radar/.

The site uses no paid subscription or custom domain.

## Trending and New ranking import status
DexScreener's official public REST API documentation does not list the website's Trending/New ranking pages. An experimental background import was tested, but the website returned HTTP 403 from the GitHub runner and the internal ranking connection returned HTTP 404. The experimental workflow is manual-only and does not publish an empty snapshot when requests fail. The dashboard keeps direct links to DexScreener's live Trending 5M, Trending 1H and New Pairs pages. The standard profile, boost and pair-search feeds continue to work independently.

## Deep X Community lookup (optional free-credit test)

The optional GitHub Actions workflow checks X accounts linked from DexScreener and retrieves the public Communities associated with each account through TwitterAPIs. It labels accounts as **Creator**, **Admin**, or **Joined · role not confirmed** by comparing the returned creator/admin IDs with the X account ID. A public lookup cannot independently confirm a moderator role.

### One-time secure setup
1. In the repository, open **Settings → Secrets and variables → Actions → New repository secret**.
2. Name the secret exactly `TWITTERAPIS_KEY` and paste the API key there. Do not put the key in `index.html`, `community-data.json`, or a chat message.
3. Open **Actions → Discover X profile communities → Run workflow**.
4. Keep the default first-run limits: maximum 20 new profiles and maximum $0.04 in API reads, so we can validate the results before a larger batch. Once the lookup is confirmed, you can raise the inputs to at most 250 profiles and $0.40 per run. The script checks the provider balance first and preserves at least $0.05. The workflow is manual only; it does not run repeatedly in the background.
5. When it finishes, the generated public data file `community-data.json` is committed to the repository. GitHub Pages redeploys the site, and Community memberships appear under the matching project cards.

### API usage and privacy
- The provider's balance-check endpoint is free. Each X profile lookup and each Community-membership page is currently listed at $0.0008 per request.
- A 20-profile test normally uses about $0.032 if each profile needs one user lookup and one membership page. A 250-profile batch normally uses about $0.40. Profiles with more than 100 Communities may need additional pages, still subject to the hard run budget.
- Results are public X profile and Community metadata. The API key stays in GitHub Actions Secrets and is not published to the website.
- Completed profiles are cached for 30 days. Failed and partial lookups are eligible for retry. Run the workflow manually again to process more profiles or new profiles.
- The discovery input comes from DexScreener's current token-profile, boost and community-takeover feeds plus a curated set of Solana token searches. It is not a complete index of every Solana X account.

Latest X Community lookup data is published in `community-data.json`; the Community Discovery workflow is manual-only and has a capped first test.
