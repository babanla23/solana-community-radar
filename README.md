# Solana Community Radar

Free browser dashboard for Solana token discovery.

## Features
- Reads latest Solana token profiles and boosted-token feeds from public DexScreener endpoints.
- Enriches discovered tokens with market pairs and available activity metrics.
- Search, sorting, new/established filters, and a watchlist.
- Add an exact X Community URL to a project. X profile URLs are never presented as Community links.
- Keeps projects visible when a Community URL is not known.

## Current limitations
- Scans every five minutes while this webpage is open. Background scans while all browsers are closed are not yet configured.
- Watchlist and manually added Community URLs are saved in the current browser only, not synced to a cloud database.
- X Community URL discovery is manual; no paid X API is used.
- DexScreener feeds are discovery sources, not a complete list of all Solana tokens.

## Publish for free with GitHub Pages
1. Open repository Settings, then Pages.
2. Under Build and deployment, select Deploy from a branch.
3. Select branch main and folder /(root), then Save.
4. GitHub will publish the site at https://babanla23.github.io/solana-community-radar/.

The site uses no paid subscription or custom domain.
