# PLUTO AI — staged build plan

PLUTO AI is an integrated research and paper-trading area for Community Radar. The existing discovery pipeline and dashboard remain the source of token discovery data.

## Stage 1 — delivered in this branch

- Add `pluto-ai.html` as a separate PLUTO AI workspace linked from the Community Radar header.
- Load the existing public `discovery-data.json` snapshot; do not duplicate or replace discovery jobs.
- Show searchable token candidates, snapshot prices, liquidity, 1-hour volume and transparent basic heuristic flags.
- Add a local browser-only paper ledger with virtual cash, hypothetical buys and closes, and mark-to-snapshot open P/L.
- Keep paper positions in this browser's local storage. No wallet connection, private key, transaction signing, transaction broadcasting, or paid API integration.
- Keep Community Radar intact; the new page is additive.

## Safety and data limitations

- Snapshot prices are not guaranteed live execution prices and can be stale.
- Basic flags (low liquidity, low 1-hour volume, large 1-hour price move, and very new pair) are screening heuristics only. They are not a rug-pull detector, audit, or investment recommendation.
- The paper ledger is local to one browser/device and is not synced or backed up.
- The app must never ask for seed phrases or private keys.
- Real trading remains out of scope until separately requested and explicitly approved after paper testing.


## Stage 2 — NEXUS research merge and data-quality controls

- Reuse the working NEXUS DexScreener search endpoint as an optional, user-triggered Solana lookup. Search results remain visibly separate from the Community Radar snapshot and can be added to the paper lab.
- Port the explainable NEXUS 0–100 market-research scoring approach, adapted to the available Community Radar 1-hour volume and price-change fields. The page shows the score components and keeps basic risk flags separate.
- Add strategy candidate labels for Momentum, Breakout, Trend and new-pair watch. These are research tags only; they do not claim that the strategy implementations or performance tracking from the old NEXUS mock-up were operational.
- Add snapshot-quality checks for freshness, duplicate addresses, missing prices, missing liquidity, missing 1-hour volume and invalid negative values.
- Add local paper-entry guardrails: a maximum position percentage, maximum concurrent positions, duplicate-position prevention, and a stale-snapshot block (with a short freshness window for tokens just searched live).
- Add a local NEXUS activity log. It stays in the current browser and is not a server-side audit trail.
- Add fee-aware paper execution assumptions: editable estimated DEX fee and slippage per side, applied to simulated entry and exit fills; each position retains the assumptions used at entry.
- Add NEXUS-style portfolio analytics from actual closed paper trades: closed test count, win rate, profit factor and average net P/L per close. Metrics are aggregate paper results only and remain blank until trades exist; no strategy-specific track record is invented.
- Add open P/L after estimated exit costs, realized P/L, a browser-local closed-trade history (up to 200 records), and CSV export. Existing legacy paper positions remain readable and are not retroactively assigned fees or slippage.

The existing Community Radar snapshot remains the primary discovery source. NEXUS live search is supplemental and does not replace the existing discovery workflow. No wallet, secret, signing or real-money execution was added.

## What was reused versus not assumed

The NEXUS repository's market search, token-profile/boost discovery, Solana filtering, pair metrics, refresh behavior and research-score function were present in working frontend code. The old Strategy, Risk Manager, Analytics and Logs pages contained explanatory placeholder content; they were not treated as implemented strategy execution, verified portfolio analytics or hard trading controls. PLUTO AI now brings across the research concepts and adds functioning paper-only checks without pretending the placeholders were complete.


## Stage 3 — RugCheck and independent mint-authority research

- Add an on-demand RugCheck full token report using the documented public endpoint `GET /v1/tokens/{mint}/report`.
- Display the provider's normalized risk score, detected risk items, mint/freeze authority fields, holder data, insider-network signals, market liquidity, and market-level LP lock information only when the report supplies those fields.
- Show the report retrieval time and cache it locally for nine minutes; do not imply the provider's underlying report is necessarily fresh. RugCheck documents that free reports can be cached for up to 10 minutes and that pools below $1,000 liquidity are excluded from its analysis.
- Add a separate read-only Solana mainnet RPC `getAccountInfo` request using `jsonParsed` to independently inspect a mint account's mint authority, freeze authority, raw supply, decimals, token program owner and RPC context slot. This does not sign, submit, or simulate transactions.
- Compare the authority fields returned by RugCheck and Solana RPC when both sources provide them. Display mismatches and unavailable data explicitly; never translate missing data into a pass.
- Do not call `getTokenLargestAccounts` from the default public mainnet RPC: Solana's current documentation says that method is disabled on the public mainnet endpoint and returns HTTP 429. RugCheck's top-holder data is shown as provider-sourced information only; independent holder concentration requires a supported RPC provider or another documented source.
- Keep all checks on-demand to avoid flooding free public endpoints. This is informational research, not a security audit or a guarantee against loss.
- When a fresh local RugCheck result contains named risks or a normalized score above 40, require an explicit confirmation before opening the paper position. Cancelling the prompt cancels the simulated entry; this is not a real trading block.

## GMGN integration decision

The official GMGN documentation describes agent query access that can expose token, market, holder, portfolio and wallet activity information, but it requires GMGN-issued credentials. Trading additionally requires private-key configuration. GMGN's published documentation also states that its data API is not generally open to the public. PLUTO therefore does not embed GMGN credentials, private keys, trading skills or unofficial scraping. A future read-only adapter can be added only after a documented data-access route and credentials are available.


## Stage 4 — Community Radar social evidence bridge

- Load the existing published `community-data.json` roster as a supplemental public data source. Refresh it no more often than every five minutes while the PLUTO AI page is visible.
- Match X accounts to token candidates using the account-to-project token addresses already published by Community Radar.
- Show project-listed direct X Community links separately from Communities found on a linked X account. Ordinary X profiles and tweet URLs are not converted into Community links.
- Display the roster update date and avoid claiming that account membership proves official token-team ownership, endorsement or control of a Community.
- Keep the social roster read-only; no X credentials, automated joins, posts, or DMs are added.

- Add an editable USD network/priority-cost estimate per side to paper fills; snapshot the assumptions per position and include both sides in the closed-trade ledger and CSV.

- Ensure research, paper buys and mark-to-market use the same canonical token record: newest validated live quote first, otherwise the highest-liquidity pair for a mint. Quality checks continue to read the original published snapshot rather than temporarily overlaid live quote values.

- Preserve multiple linked X accounts per mint and de-duplicate their Community URLs; account membership is labelled as an association, not proof of token-team ownership.

- Expand RugCheck rendering to show provider-returned holder-account and owner fields separately, holder percentage/amount and insider flags, insider-network details, and an explicit explanation of the normalized score direction.

- Add browser-runtime CI tests for the above behaviors, including risk-prompt cancellation, finalized RPC authority comparison, paper buy/close reconciliation, network costs and live quote expiry.

- Use one shared throttle timestamp for user-triggered DexScreener searches so the search guard cannot run with an undeclared state variable.

- Clone token records on each successful snapshot refresh so live NEXUS overlays cannot mutate a reusable source object. Clear overlay backups only after a successful refresh; if refresh fails, expired live data restores the saved snapshot.
- Keep the discovery feed, research queue and paper execution on the same canonical per-mint record (fresh live lookup first, otherwise highest-liquidity pair); the quality panel evaluates base snapshot values rather than temporary overlays.
- Block paper entries when the published snapshot is stale, except for a token with a recent validated live lookup. Add runtime coverage for both paths and for failed-refresh recovery.
- Neutralize formula-leading CSV strings before export and delay revocation of temporary download URLs.

## Stage 6 — Historical replay and strategy backtesting

- Add an on-demand GeckoTerminal Public API v2 Solana pool OHLCV adapter. No API key is placed in browser code. The adapter sends the chosen token mint in the `token` parameter and verifies the returned pool metadata contains that mint before accepting candles.
- Request UTC timestamped OHLCV with explicit empty intervals, validate and deduplicate rows, and sort them chronologically. Respect the public endpoint's approximate 10-calls-per-minute limit with a client cooldown and a short in-memory cache.
- Start with a transparent 9/21 simple-moving-average crossover replay. Signals form only after a candle closes; fills are modelled at the next candle open. Apply the currently selected DEX fee, slippage and per-side network-cost assumptions to both entry and exit.
- Report candle range/count, trade count, win rate, profit factor, maximum drawdown, net simulated P/L, total assumed costs, and a buy-and-hold baseline. Chart historical close prices and mark simulated entries/exits. Export completed backtest trades to a separate formula-safe CSV containing the signal candle and fill candle indices.
- Clearly state limitations: a keyless public endpoint, pool-specific coverage, at most 1,000 candles per request, public recent-history window, no partial fills/MEV/latency/market impact modelling, and backtest results are not predictive.
- Add runtime tests for candle normalization, selected-mint validation, next-candle execution (no look-ahead), risk-cost accounting and historical replay output.

- Store token quantity, gross proceeds, net proceeds, all estimated costs and P/L reconciliation fields on every simulated trade; include them in the replay CSV alongside signal and fill candle indices.

- Clear the previous replay output immediately when a new run starts and on every failure, so stale metrics cannot be mistaken for the latest attempt. Handle provider HTTP 429 responses explicitly and maintain a conservative local request cooldown.

## Stage 7 — Holder ownership grouping and independent pool liquidity

- Group RugCheck's first 10 returned token-account records by their reported `owner` key. Present account-level and owner-group percentages separately, count records with missing owner keys, and disclose that the provider sample is not a complete token-supply census or proof of beneficial ownership.
- Add a separate on-demand GeckoTerminal Public API v2 pool lookup using the token's selected Community Radar pool address.
- Verify both the exact pool address and that one pool-side token relationship contains the selected mint before showing any reserve/volume/activity data.
- Show current reported USD reserves and, when the provider returns it, base/quote pool composition and the selected mint's side balance. Also show 1H/24H volume and price change, buy/sell counts, unique trader count, pool first-trade date and DEX ID only when returned.
- Share one conservative browser cooldown across GeckoTerminal historical candles and pool checks; cache successful pool data briefly, reject mismatched pool responses, and do not reuse stale metrics after failures.
- No API key is required for the documented public GeckoTerminal v2 pool route. Provider-reported reserves are not a guaranteed executable sale value.

## Stage 8 — Trade-size exit impact and routed quote checks

- Add an on-demand Jupiter Price API v3 lookup for current USD price and token decimals. Convert a user-entered USD exit size to the token's exact raw amount using integer arithmetic, including very small prices expressed in scientific notation.
- Request Jupiter Swap API v2 `GET /order` for exact input token → USDC, with no `taker` field. This is a quote-only request; do not process or retain any transaction payload.
- Validate input mint, output mint, and exact raw input amount in the response before displaying any quote.
- Display estimated USDC output, Jupiter price impact, route labels, router and PLUTO's configured network-cost deduction. Warn that this is an indicative, moment-in-time quote, not a fill guarantee.
- Apply local 2% and 5% impact review bands as transparent PLUTO warnings only; they are not provider risk classifications or trading approval.
- Respect the keyless Jupiter 0.5 requests-per-second rate with a shared cooldown. Never put an API key in browser code; if API access requires authentication, configure a server-side secret.
- Add runtime tests for decimal-safe size conversion, route/mint matching, USDC output, price-impact rendering, rate spacing, and the absence of a taker wallet or transaction creation.

## Stage 8 — Quote drift observation before execution

- After an exact-size Jupiter quote succeeds, retain a browser-session baseline keyed to the selected mint and raw sell amount. A changed mint or sell size starts a new observation series.
- Permit comparable samples no more frequently than every 10 seconds; keep at most 20 in-memory observations and never persist them to a server or local storage.
- Compare estimated USDC output and reported price impact against the first quote for the same token and size. Display output change in USD and percent, price-impact movement in percentage points, sample count and observation times.
- Reject missing/non-numeric quote fields from drift calculations and never show a drift figure from a single sample. Explain that quote-to-quote drift is not actual execution slippage or fill quality.
- Add runtime tests for output delta, percentage delta, impact movement and the single-sample case. No order is created, no taker wallet is supplied, and automated execution remains disabled.

## Stage 9 — Bounded opt-in quote observation

- Add explicit Start/Stop controls. Observation is disabled by default and requires the user to choose a token and exit size.
- Collect an initial exact-size Jupiter quote immediately, then request at most one comparable quote per minute while the browser tab is visible.
- Stop automatically after 20 samples or 20 minutes, whichever comes first. Pause while the tab is hidden and resume only when it becomes visible again.
- Stop the observation if the selected mint or USD exit size changes. Keep no more than 20 samples in memory; do not persist or upload the observations.
- Count failed requests as attempts, retain the last valid quote/drift display only with explicit timestamps, and keep errors visible. Observation never creates a swap order with a taker, transaction, wallet or signature.
- Add automated checks for opt-in default-off state, explicit controls, 60-second spacing, duration/sample caps and the existing quote-drift arithmetic.
- Add a formula-safe CSV export of timestamped quote samples (mint, exact raw sell size, estimated USDC output and price impact) so observations can be analysed outside the browser. Keep raw samples in memory only; export is an explicit user action.

## Next stages

1. **Quote reliability study:** collect repeated same-size quotes over different market conditions and compare the quote estimate against a separately observed, timestamped market reference. Do not claim execution slippage until actual, authorized paper/live fill telemetry exists; quotes alone cannot prove fills.
2. **Smart-wallet intelligence:** evaluate an approved GMGN query/data route or another documented provider; verify data access, licensing, costs and rate limits before building a connector.
3. **AI research assistant:** add xAI analysis only after a server-side secret store, access controls and rate limiting are configured. Send public token metrics, not user secrets.
4. **Historical replay and strategy tests:** add reproducible backtests with realistic fees, slippage assumptions, time-aligned data and clear limitations.
5. **Portfolio analytics:** add realized/unrealized summaries and exportable paper-trade history; keep risk sizing conservative.
6. **Execution:** not included. Requires a separate design, threat model, explicit user approval and additional safeguards.

## Deployment

The branch can be previewed through GitHub Pages once a preview deployment is enabled, or merged to the configured Pages branch after review. No secrets or paid provider keys are required for the current paper-only features. RugCheck and public Solana RPC availability may vary by browser, network and provider limits.


## Stage 10 — Cloud-hosted background observation foundation

- Add a Cloudflare Worker with a one-minute Cron trigger and D1 persistence so bounded quote observation can continue while the browser is closed, hidden, or the user's device is asleep.
- Protect owner endpoints with Cloudflare Access JWT signature, issuer, audience, expiry and email allowlist validation. Do not put an admin bearer token or Jupiter key in static frontend code.
- Add durable observation sessions and timestamped quote records. Sessions are capped at 20 minutes / 20 samples, $1–$1,000 observation size and three concurrent sessions per owner.
- The scheduled worker uses Jupiter Price v3 plus an exact-size Swap API v2 quote-only sell route without a taker. It stores estimated output and price impact only; it does not create, sign, or broadcast a transaction.
- Add atomic due-session claiming to avoid duplicate sampling when Cron invocations overlap.
- Add D1 schema, Wrangler configuration and a deployment/security guide.

**Current limitation:** this is the background quote-observation foundation, not yet the automated paper strategy. The Cloudflare D1 database, Access application, Worker secrets and deployment still need to be configured, and the PLUTO browser UI is not yet connected to these endpoints. The existing browser observer remains browser-bound until that integration is completed. Do not describe this milestone as unattended paper trading or live trading.

## Background execution architecture and next work

1. Configure and deploy the Cloudflare Worker + D1 + Access resources using `cloudflare/PLUTO-AI-BACKGROUND-SETUP.md`.
2. Connect the PLUTO UI to authenticated start/stop/status endpoints and durable observation history; test Access login and CORS from GitHub Pages.
3. Add a server-side quote-driven paper engine with durable virtual balance, positions, fees, slippage, daily loss limits, position caps, cooldowns, max runtime and an emergency stop.
4. Run a sustained unattended paper trial and reconcile every virtual fill against timestamped quote data before assessing performance.
5. Keep all wallet signing, transaction construction and real-money execution out of scope until separately designed and explicitly approved.
