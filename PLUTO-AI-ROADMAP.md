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

The existing Community Radar snapshot remains the primary discovery source. NEXUS live search is supplemental and does not replace the existing discovery workflow. No wallet, secret, signing or real-money execution was added.

## What was reused versus not assumed

The NEXUS repository's market search, token-profile/boost discovery, Solana filtering, pair metrics, refresh behavior and research-score function were present in working frontend code. The old Strategy, Risk Manager, Analytics and Logs pages contained explanatory placeholder content; they were not treated as implemented strategy execution, verified portfolio analytics or hard trading controls. PLUTO AI now brings across the research concepts and adds functioning paper-only checks without pretending the placeholders were complete.

## Next stages

1. **Data-quality and market monitoring:** validate timestamps, missing fields, duplicate pools, and price freshness; add a safe refresh status and stale-data warning.
2. **Risk research:** evaluate a maintained rug-check source and independent liquidity/holder/authority checks. Never label a token safe based on a single score.
3. **Smart-wallet intelligence:** evaluate GMGN integration, verify supported endpoints, data licensing, costs and rate limits; show source timestamps and wallet evidence.
4. **AI research assistant:** add xAI analysis only after a server-side secret store and rate limiting are configured. Send public token metrics, not user secrets.
5. **Historical replay and strategy tests:** add reproducible backtests with fees, slippage assumptions and clear limitations.
6. **Portfolio analytics:** optional export and performance summaries; keep risk sizing conservative.
7. **Execution:** not included. Requires a separate design, threat model, explicit user approval and additional safeguards.

## Deployment

The branch can be previewed through GitHub Pages once a preview deployment is enabled, or merged to the configured Pages branch after review. No secrets or paid provider keys are required for Stage 1.
