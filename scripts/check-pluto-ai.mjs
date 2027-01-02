import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../pluto-ai.html", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");

const inlineScripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.ok(inlineScripts.length >= 2, "Expected the PLUTO AI inline scripts.");

for (let i = 0; i < inlineScripts.length; i += 1) {
  new Script(inlineScripts[i][1], { filename: "pluto-ai-inline-" + (i + 1) + ".js" });
}

const required = [
  'id="nx-live-search"',
  'id="nx-signal-list"',
  'id="nx-quality-grid"',
  'id="nx-risk-dialog"',
  'id="nx-authority-check"',
  "api.rugcheck.xyz/v1/tokens/",
  "api.mainnet.solana.com",
  "getAccountInfo",
  "Recent RugCheck report:",
  "Paper entry blocked: the Community Radar snapshot is stale",
  "function researchScore",
  'id="fee-pct"',
  'id="slippage-pct"',
  'id="realized"',
  'id="history"',
  "function positionMark",
  "function tokenForAddress",
  "pluto-ai-paper-trades.csv",
  "community-data.json",
  "function communityUrl",
  "Project-listed X Community",
  "Communities on linked X accounts",
  'id="paper-performance"',
  'id="perf-win-rate"',
  'id="perf-profit-factor"',
  "Portfolio-level results from closed paper trades",
  "Liquidity unavailable",
  "PLUTO local review prompt triggered at 40+",
  "liveOriginals",
  "lastLiveSearchAt",
  "GeckoTerminal Public API v2",
  "networkFee",
  "signal_candle_index",
  "grossExitProceeds:gross,netExitProceeds:net",
  "window.plutoBacktestLastRun=lastResult",
  "pluto-ai-backtest-trades.csv",
  "window.__plutoGeckoLastRequestAt",
  "reserve_in_usd",
  "verifyPoolLiquidity",
  "maxSupportedTransactionVersion:'0'",
  "No taker wallet was supplied",
  "window.__plutoJupiterLastRequestAt",
  "JUP_USDC_MINT",
  "function estimateExitImpact(fromObserver)",
  "function startExitObservation()",
  "function exportExitObservation()",
  "pluto-ai-quote-observations.csv",
  "stopExitObservation('Observation stopped because the research panel was closed.')",
  "setTimeout(runExitObservation,60000)",
  "exitObservation.attempts>=20",
  "20*60*1000",
  "exitObservation.key!==address+'|'+sizeText",
  "function usdToRaw(size,price,decimals)",
  "api.jup.ag/swap/v2/order",
  "api.jup.ag/price/v3",
  "controller?setTimeout(function(){controller.abort()},15000):null",
  "uniqueHolderAddresses",
  "selectedSide+'_token_balance'",
  "include_composition=true",
  "Records without owner key",
  "Owner group #",
  "ownerGroups",
  "lastResult=null;window.plutoBacktestLastRun=null;$bt('bt-result').hidden=true",
  "now-sharedLast<7500",
  'id="bt-price-chart"',
  'id="bt-run"',
  "base.address!==mint&&quote.address!==mint",
  "include_empty_intervals:'true'",
  "entryIndex:j,signalIndex:action.signalIndex",
  "actions[i+1]={type:'buy',signalIndex:i}",
  "function simulate(candles,assumptions,size)",
  "api.geckoterminal.com/api/v2/networks/solana/pools/",
  "uniqueTokens(source)",
  "setTimeout(function(){URL.revokeObjectURL(url)},1000)",
  "if(refreshed===true)liveOriginals={}",
  "d.tokens.map(function(t){return Object.assign({},t)})",
  "Insider networks · RugCheck data",
  "Holder account:",
  "commitment:'finalized'",
  "api.mainnet.solana.com",
  'id="network-cost"',
];

for (const marker of required) {
  assert.ok(html.includes(marker), "Missing required PLUTO AI feature: " + marker);
}

assert.ok(!html.includes("getTokenLargestAccounts"), "Do not use the disabled public mainnet top-holder RPC method.");
assert.ok(index.includes("pluto-ai.html"), "Community Radar navigation must link to PLUTO AI.");
assert.ok(
  !/\b(?:sendTransaction|sendRawTransaction|signTransaction)\s*\(/.test(html),
  "PLUTO AI must not add transaction signing or broadcasting.",
);
assert.ok(
  !/\b(?:GMGN_API_KEY|GMGN_PRIVATE_KEY|HELIUS_API_KEY|X-API-KEY)\b/.test(html),
  "Provider credentials must not be embedded in frontend code.",
);

console.log("PLUTO AI validation passed: " + inlineScripts.length + " inline scripts parsed; required features and safety guards found.");
