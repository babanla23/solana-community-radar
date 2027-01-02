import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../pluto-ai.html", import.meta.url), "utf8");
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
assert.equal(scripts.length, 3, "Expected three inline PLUTO AI scripts including historical replay.");

const mint = "So11111111111111111111111111111111111111112";
const liveMint = "EPjFWdd5AufqSSqeM2qfN1xzybapC8G4wEGGkZwyTDt1";
const now = Date.now();
const geckoRows = Array.from({ length: 120 }, (_, index) => {
  const close = 100 + 8 * Math.sin(index * 0.31) + index * 0.025;
  const timestamp = Math.floor(now / 1000) - (120 - index) * 3600;
  return [timestamp, close, close * 1.02, close * 0.98, close, 2500 + index];
}).reverse();
const geckoPayload = {
  data: { id: "mock-request", type: "ohlcv_request_response", attributes: { ohlcv_list: geckoRows } },
  meta: {
    base: { name: "Solana", symbol: "SOL", address: mint },
    quote: { name: "USD Coin", symbol: "USDC", address: "MockUSDC111111111111111111111111111111111" },
  },
};
const geckoPoolPayload = {
  data: {
    id: "solana_PoolMock123",
    type: "pool",
    attributes: {
      address: "PoolMock123",
      name: "SOL / USDC",
      reserve_in_usd: "50000",
      base_token_balance: "3000000",
      base_token_liquidity_usd: "25000",
      quote_token_balance: "25000",
      quote_token_liquidity_usd: "25000",
      volume_usd: { h1: "1200", h24: "20000" },
      price_change_percentage: { h1: "2.5", h24: "8.5" },
      transactions: {
        h1: { buys: 6, sells: 4, buyers: 5, sellers: 4, unique_traders: 8 },
        h24: { buys: 50, sells: 45 },
      },
      pool_created_at: "2026-12-01T00:00:00Z",
    },
    relationships: {
      base_token: { data: { id: "solana_" + mint, type: "token" } },
      quote_token: { data: { id: "solana_MockUSDC111111111111111111111111111111111", type: "token" } },
      dex: { data: { id: "raydium", type: "dex" } },
    },
  },
};
let mockedPoolAddress = "PoolMock123";
let mockedPoolMint = mint;
let geckoPoolStatus = 200;
const snapshot = {
  updatedAt: new Date(now).toISOString(),
  tokens: [{
    address: mint,
    name: "Solana",
    symbol: "SOL",
    priceUsd: "100",
    liquidity: 1_000_000,
    volumeH1: 50_000,
    priceChangeH1: 2,
    pairCreatedAt: now - 48 * 60 * 60 * 1000,
    priorityScore: 90,
    links: [],
  }, {
    address: mint,
    name: "Solana deeper liquidity pair",
    symbol: "SOL",
    pairAddress: "PoolMock123",
    priceUsd: "100",
    liquidity: 2_000_000,
    volumeH1: 60_000,
    priceChangeH1: 2,
    pairCreatedAt: now - 48 * 60 * 60 * 1000,
    priorityScore: 91,
    links: [],
  }],
};
const communityRoster = {
  updatedAt: new Date(now).toISOString(),
  accounts: {
    alpha: {
      handle: "alpha",
      user: { username: "alpha", profileUrl: "https://x.com/alpha" },
      projects: [{ address: mint }],
      communities: [{
        id: "111111111",
        name: "Alpha Solana Builders",
        url: "https://x.com/i/communities/111111111",
        memberCount: 1200,
      }],
    },
    beta: {
      handle: "beta",
      user: { username: "beta", profileUrl: "https://x.com/beta" },
      projects: [{ address: mint }],
      communities: [{
        id: "222222222",
        name: "Beta Solana Traders",
        url: "https://x.com/i/communities/222222222",
        memberCount: 3400,
      }],
    },
  },
};
const rugReport = {
  mint,
  tokenProgram: "Tokenkeg",
  token: { mintAuthority: null, freezeAuthority: "FreezeAuthority", supply: "1000000000", decimals: 9 },
  tokenMeta: { mutable: false },
  score: 5000,
  score_normalised: 45,
  totalMarketLiquidity: 125000,
  totalHolders: 500,
  graphInsidersDetected: 2,
  topHolders: [
    { address: "AcctOne", owner: "OwnerOne", pct: 30, uiAmountString: "300", insider: true },
    { address: "AcctOneAlt", owner: "OwnerOne", pct: 5, uiAmountString: "50", insider: false },
    { address: "AcctTwo", owner: "OwnerTwo", pct: 10, uiAmountString: "100", insider: false },
    { address: "AcctNoOwner", pct: 2, uiAmountString: "20" },
  ],
  markets: [{ marketType: "raydium", lp: { lpLockedPct: 75.5 } }],
  insiderNetworks: [{ id: "insider-net-1", type: "trade", size: 8, activeAccounts: 4 }],
  risks: [{ name: "Freeze authority enabled", level: "danger", description: "Freeze authority remains active." }],
};

let confirmResult = false;
let failSnapshotFetch = false;
let geckoHttpStatus = 200;
let jupiterHttpStatus = 200;
let jupiterOrderStatus = 200;
const confirmMessages = [];
const alertMessages = [];
const requestLog = [];
const geckoRequests = [];
const geckoPoolRequests = [];
const jupiterRequests = [];
const downloadedBlobs = new Map();
const revokedObjectUrls = [];
let downloadSequence = 0;
let lastDownload = null;
const storage = new Map([['pluto-ai-execution-assumptions-v1', JSON.stringify({ feePct: 0.30, slippagePct: 0.50, networkCostUsd: 0.02 })]]);
const elements = new Map();
const riskButtons = [];

function element(id) {
  if (!elements.has(id)) {
    const defaults = {
      starting: "100000",
      size: "25",
      "fee-pct": "0.30",
      "slippage-pct": "0.50",
      "network-cost": "0.02",
      "bt-timeframe": "hour|1",
      "bt-limit": "1000",
      "bt-size": "25",
      search: "",
      sort: "priorityScore",
      "nx-live-query": "Solana",
      "nx-strategy": "all",
      "nx-sort": "score",
      "nx-filter": "",
      "nx-max-pct": "1",
      "nx-max-open": "5",
    };
    const node = {
      id,
      value: defaults[id] || "",
      textContent: "",
      innerHTML: "",
      className: "",
      style: {},
      hidden: false,
      disabled: false,
      open: false,
      handlers: {},
      onclick: null,
      oninput: null,
      onchange: null,
      addEventListener(name, handler) { this.handlers[name] = handler; },
      querySelectorAll(selector) {
        if (id === "nx-signal-list" && selector === "[data-nx-risk]") {
          const b = {
            onclick: null,
            getAttribute(name) { return name === "data-nx-risk" ? mint : null; },
          };
          riskButtons.push(b);
          return [b];
        }
        return [];
      },
      showModal() { this.open = true; },
      close() { this.open = false; },
      click() { if (this.onclick) this.onclick(); },
      remove() {},
    };
    elements.set(id, node);
  }
  return elements.get(id);
}

const documentMock = {
  hidden: false,
  getElementById: element,
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement() { const anchor = { href: "", download: "", click() { lastDownload = { href: this.href, download: this.download }; }, remove() {} }; return anchor; },
  body: { appendChild() {} },
};
const localStorageMock = {
  getItem(key) { return storage.has(key) ? storage.get(key) : null; },
  setItem(key, value) { storage.set(key, String(value)); },
};

const fetchMock = async (url, options = {}) => {
  const address = String(url);
  requestLog.push({ url: address, options });
  if (address.includes("discovery-data.json")) {
    if (failSnapshotFetch) return { ok: false, status: 503, async json() { return {}; } };
    return { ok: true, status: 200, async json() { return JSON.parse(JSON.stringify(snapshot)); } };
  }
  if (address.includes("community-data.json")) {
    return { ok: true, status: 200, async json() { return communityRoster; } };
  }
  if (address.includes("api.jup.ag/price/v3")) {
    jupiterRequests.push({ url: address, options, at: Date.now() });
    return { ok: jupiterHttpStatus === 200, status: jupiterHttpStatus, async json() {
      return { [mint]: { usdPrice: "1e2", decimals: 9, blockId: 999999 } };
    } };
  }
  if (address.includes("api.jup.ag/swap/v2/order")) {
    jupiterRequests.push({ url: address, options, at: Date.now() });
    const parsedUrl = new URL(address);
    const amount = parsedUrl.searchParams.get("amount");
    const inputValue = Number(amount) / 1e9 * 100;
    const outputValue = inputValue * 0.99;
    return { ok: jupiterOrderStatus === 200, status: jupiterOrderStatus, async json() {
      return {
        inputMint: parsedUrl.searchParams.get("inputMint"),
        outputMint: parsedUrl.searchParams.get("outputMint"),
        inAmount: amount,
        outAmount: String(Math.round(outputValue * 1e6)),
        inUsdValue: inputValue,
        outUsdValue: outputValue,
        priceImpact: 1,
        router: "metis",
        routePlan: [{ swapInfo: { label: "Raydium CPMM" }, percent: 100 }],
        transaction: null,
      };
    } };
  }
  if (address.includes("api.rugcheck.xyz")) {
    return { ok: true, status: 200, async json() { return rugReport; } };
  }
  if (address.includes("api.mainnet.solana.com")) {
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          result: {
            context: { slot: 123456 },
            value: {
              owner: "Tokenkeg",
              data: {
                parsed: {
                  type: "mint",
                  info: {
                    mintAuthority: null,
                    freezeAuthority: "FreezeAuthority",
                    supply: "1000000000",
                    decimals: 9,
                  },
                },
              },
            },
          },
        };
      },
    };
  }
  if (address.includes("api.geckoterminal.com") && address.includes("/pools/") && !address.includes("/ohlcv/")) {
    geckoPoolRequests.push({ url: address, options });
    const body = JSON.parse(JSON.stringify(geckoPoolPayload));
    body.data.attributes.address = mockedPoolAddress;
    body.data.relationships.base_token.data.id = "solana_" + mockedPoolMint;
    body.data.id = "solana_" + mockedPoolAddress;
    return { ok: geckoPoolStatus === 200, status: geckoPoolStatus, async json() { return body; } };
  }
  if (address.includes("api.geckoterminal.com")) {
    geckoRequests.push({ url: address, options });
    return { ok: geckoHttpStatus === 200, status: geckoHttpStatus, async json() { return geckoPayload; } };
  }
  if (address.includes("api.dexscreener.com")) {
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          pairs: [
            {
              chainId: "solana",
              baseToken: { address: mint, name: "Solana", symbol: "SOL" },
              priceUsd: "120",
              liquidity: { usd: 1_200_000 },
              volume: { h1: 60_000, h24: 1_000_000 },
              priceChange: { h1: 3 },
              pairCreatedAt: now - 48 * 60 * 60 * 1000,
              pairAddress: "LivePairOne",
            },
            {
              chainId: "solana",
              baseToken: { address: liveMint, name: "Live discovery token", symbol: "LIVE" },
              priceUsd: "2",
              liquidity: { usd: 200_000 },
              volume: { h1: 10_000, h24: 200_000 },
              priceChange: { h1: 2 },
              pairCreatedAt: now - 48 * 60 * 60 * 1000,
              pairAddress: "LivePairTwo",
            },
          ],
        };
      },
    };
  }
  throw new Error("Unexpected request: " + address);
};

class TestURL extends URL {
  static createObjectURL(blob) {
    const value = "blob:pluto-ai-test/" + (++downloadSequence);
    downloadedBlobs.set(value, blob);
    return value;
  }
  static revokeObjectURL(value) { revokedObjectUrls.push(value); }
}

const sandbox = {
  document: documentMock,
  localStorage: localStorageMock,
  fetch: fetchMock,
  alert(message) { alertMessages.push(String(message)); },
  confirm(message) { confirmMessages.push(String(message)); return confirmResult; },
  setInterval() { return 1; },
  clearInterval() {},
  setTimeout,
  clearTimeout,
  AbortController,
  URL: TestURL,
  URLSearchParams,
  Blob,
  console,
  Math,
};
sandbox.window = sandbox;
sandbox.mint = mint;
sandbox.liveMint = liveMint;
const context = createContext(sandbox);
runInContext(scripts[0], context, { filename: "pluto-ai-main.js" });
runInContext(scripts[1], context, { filename: "pluto-ai-nexus.js" });
runInContext(scripts[2], context, { filename: "pluto-ai-backtest.js" });

assert.ok(html.includes('id="nx-exit-drift-result"'), "Exit quote panel should expose the quote-drift monitor.");
assert.ok(html.includes('id="nx-exit-observe-start"') && html.includes('id="nx-exit-observe-stop"'), "Quote observation must have explicit start and stop controls.");
assert.ok(html.includes("setTimeout(runExitObservation,60000)"), "Automated quote observations must be spaced at least 60 seconds apart.");
assert.ok(html.includes("exitObservation.attempts>=20") && html.includes("20*60*1000"), "Quote observation must stop after 20 samples or 20 minutes.");
assert.equal(runInContext("window.plutoExitObservationState().active", context), false, "Quote observation must be off by default.");
const driftSummary = runInContext("window.plutoQuoteDriftSummary([{at:1000,outUsd:24.8,impact:1.2},{at:11000,outUsd:24.55,impact:1.7}])", context);
assert.equal(driftSummary.samples, 2, "Quote drift summary should count comparable observations.");
assert.ok(Math.abs(driftSummary.outputChangeUsd - (-0.25)) < 1e-9, "Quote drift should calculate the change in estimated output.");
assert.ok(Math.abs(driftSummary.outputChangePct - ((24.55 / 24.8 - 1) * 100)) < 1e-9, "Quote drift should calculate percentage change against the first quote.");
assert.ok(Math.abs(driftSummary.impactChangePp - 0.5) < 1e-9, "Quote drift should report price-impact movement in percentage points.");
assert.equal(runInContext("window.plutoQuoteDriftSummary([{at:1000,outUsd:24.8,impact:1.2}])", context), null, "A single quote must not be presented as measured drift.");

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
await wait(25);

assert.ok(sandbox.refresh, "Main snapshot refresh must be available.");
await sandbox.refresh();
await wait(25);

const researchHtml = element("nx-signal-list").innerHTML;
assert.ok(researchHtml.includes("Linked X account @alpha"), "First linked X account should appear.");
assert.ok(researchHtml.includes("Linked X account @beta"), "Second linked X account must not be overwritten.");
assert.ok(researchHtml.includes("Alpha Solana Builders"), "First account Community should appear.");
assert.ok(researchHtml.includes("Beta Solana Traders"), "Second account Community should appear.");
assert.ok(element("nx-community-state").textContent.includes("2 accounts"), "Roster status should count tracked accounts.");
assert.ok(element("nx-community-state").textContent.includes("1 token addresses"), "Roster status should count unique token addresses.");
assert.ok(researchHtml.includes("Solana deeper liquidity pair"), "Research queue should select the highest-liquidity duplicate pair.");
assert.equal((researchHtml.match(/<article class="nx-signal"/g) || []).length, 1, "Duplicate mint records must collapse to one research candidate.");

const riskButton = riskButtons.at(-1);
assert.ok(riskButton && typeof riskButton.onclick === "function", "Risk report button should be wired.");
riskButton.onclick();
await wait(25);
assert.ok(element("nx-risk-result").innerHTML.includes("AcctOne"), "Risk report should display holder account details.");
assert.ok(element("nx-risk-result").innerHTML.includes("OwnerTwo"), "Risk report should distinguish owner keys.");
assert.ok(element("nx-risk-result").innerHTML.includes("Alpha") === false, "Holder report should remain separate from X social evidence.");
assert.ok(element("nx-risk-result").innerHTML.includes("insider flag"), "RugCheck insider flags should be presented.");
assert.ok(element("nx-risk-result").innerHTML.includes("Insider networks · RugCheck data"), "Insider-network detail section should render.");
assert.ok(element("nx-risk-result").innerHTML.includes("Owner group #1 · 35.00%"), "Two holder token accounts belonging to one reported owner must be grouped into one owner share.");
assert.ok(element("nx-risk-result").innerHTML.includes("Records without owner key"), "Missing owner-key records must be counted separately.");
assert.ok(element("nx-risk-dialog").open, "Risk report dialog should open.");
assert.ok(element("nx-risk-dialog").handlers.close, "Quote observation must stop when the research dialog closes through any route.");
assert.equal(element("nx-exit-quote").disabled, false, "Trade-size exit impact should be enabled for the selected mint.");
assert.equal(element("nx-exit-observe-start").disabled, false, "Opt-in quote observation should be enabled after selecting a token.");
assert.equal(element("nx-exit-observe-stop").disabled, true, "Quote observation stop control should remain disabled until observation starts.");
assert.ok(element("nx-exit-observe-start").handlers.click && element("nx-exit-observe-stop").handlers.click, "Quote observation start and stop controls should be wired.");
assert.equal(element("nx-liquidity-check").disabled, false, "Live pool verification should be enabled when the token has a known pool.");
assert.ok(element("nx-liquidity-check").handlers.click, "Live GeckoTerminal pool verification should be wired.");
element("nx-liquidity-check").handlers.click();
await wait(30);
assert.ok(geckoPoolRequests.length === 1, "Pool verification should make one independent GeckoTerminal request.");
assert.ok(element("nx-liquidity-result").innerHTML.includes("$50,000.00"), "Pool verification should render the independent reserve snapshot.");
assert.ok(element("nx-liquidity-result").innerHTML.includes("$1,200.00"), "Pool verification should render one-hour pool volume.");
assert.ok(element("nx-liquidity-result").innerHTML.includes("3,000,000"), "Pool verification should render the selected mint's side balance when composition is available.");
assert.ok(element("nx-liquidity-result").innerHTML.includes("$25,000.00"), "Pool verification should render the selected mint's reserve value when composition is available.");
assert.equal(new URL(geckoPoolRequests[0].url).searchParams.get("include"), "base_token,quote_token,dex", "Pool request should include base/quote and DEX relationships.");
assert.equal(new URL(geckoPoolRequests[0].url).searchParams.get("include_composition"), "true", "Pool request should request base/quote reserve composition.");
runInContext("Date.now = () => " + (now + 20000), context);
runInContext("tokens.filter((t) => t.address === mint).forEach((t) => { t.pairAddress = 'PoolMockWrong'; })", context);
mockedPoolAddress = "DifferentPool";
element("nx-liquidity-check").handlers.click();
await wait(30);
assert.ok(element("nx-liquidity-status").textContent.includes("different pool"), "GeckoTerminal liquidity data must be rejected when the provider returns a different pool address.");
mockedPoolAddress = "PoolMock123";
runInContext("tokens.filter((t) => t.address === mint).forEach((t) => { t.pairAddress = 'PoolMock123'; })", context);
runInContext("Date.now = () => " + (now + 30000), context);

// Jupiter quote-only exit-impact tests, after GeckoTerminal's monotonic-clock checks.
assert.ok(element("nx-exit-quote").handlers.click, "Jupiter exit-impact quote button should be wired.");
element("nx-exit-size").value = "25";
element("nx-exit-quote").handlers.click();
await wait(2250);
assert.equal(jupiterRequests.length, 2, "Exit-impact estimate should request current price then one amount-specific route quote.");
const jupiterPriceUrl = new URL(jupiterRequests[0].url);
const jupiterOrderUrl = new URL(jupiterRequests[1].url);
assert.equal(jupiterPriceUrl.searchParams.get("ids"), mint, "Jupiter price request must target the selected mint.");
assert.equal(jupiterOrderUrl.searchParams.get("inputMint"), mint, "Jupiter route must sell the selected token.");
assert.equal(jupiterOrderUrl.searchParams.get("outputMint"), "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Jupiter exit quote must route into USDC.");
assert.equal(jupiterOrderUrl.searchParams.get("amount"), "250000000", "A $25 exit at a $100 token price and 9 decimals must convert to the exact raw token amount.");
assert.equal(jupiterOrderUrl.searchParams.has("taker"), false, "Quote-only request must not supply a taker wallet.");
assert.equal(jupiterRequests[1].options.headers["x-api-key"], undefined, "Keyless prototype must not embed an API key.");
assert.ok(element("nx-exit-result").innerHTML.includes("$24.75"), "Trade-size estimator must display the routed USDC output.");
assert.ok(element("nx-exit-result").innerHTML.includes("1.000%"), "Trade-size estimator must display Jupiter price impact.");
assert.ok(element("nx-exit-result").innerHTML.includes("$24.73"), "Net exit estimate must subtract only the configured network-cost assumption.");
assert.ok(element("nx-exit-result").innerHTML.includes("Raydium CPMM"), "Trade-size estimator should disclose the selected route.");
assert.ok(element("nx-exit-status").textContent.includes("No transaction"), "Quote flow must explicitly confirm that no transaction was requested.");
assert.ok(jupiterRequests[1].at - jupiterRequests[0].at >= 2000, "Jupiter public keyless calls must respect the 0.5 requests-per-second ceiling.");
runInContext("Date.now = () => " + (now + 60000), context);
element("nx-exit-size").value = "50";
element("nx-exit-quote").handlers.click();
await wait(2250);
assert.equal(new URL(jupiterRequests[3].url).searchParams.get("amount"), "500000000", "A larger exit size must produce a proportionally larger raw sell amount.");
assert.equal(new URL(jupiterRequests[3].url).searchParams.has("taker"), false, "Larger quote must remain quote-only without a wallet.");

runInContext("Date.now = () => " + (now + 120000), context);
element("nx-exit-size").value = "25";
element("nx-exit-observe-start").handlers.click();
await wait(2250);
assert.equal(runInContext("window.plutoExitObservationState().active", context), true, "Opt-in quote observation should remain active after its first successful sample.");
assert.equal(runInContext("window.plutoExitObservationState().attempts", context), 1, "Quote observation should count its first sample.");
assert.ok(element("nx-exit-observe-status").textContent.includes("next sample in 60 seconds"), "Quote observation should schedule the next sample at the conservative interval.");
assert.equal(element("nx-exit-observe-export").disabled, false, "A valid quote sample should enable observation export.");
element("nx-exit-observe-export").handlers.click();
assert.equal(lastDownload.download, "pluto-ai-quote-observations.csv", "Quote observations should export to a dedicated CSV file.");
const quoteCsv = await downloadedBlobs.get(lastDownload.href).text();
assert.ok(quoteCsv.includes("sampled_at_utc,mint_address,raw_sell_amount,estimated_usdc_output,price_impact_percent"), "Observation CSV should include timestamp, mint, sell size, output and price impact.");
element("nx-exit-observe-stop").handlers.click();
assert.equal(runInContext("window.plutoExitObservationState().active", context), false, "Stop control must immediately stop quote observation.");

runInContext("Date.now = () => " + (now + 30000), context);

confirmResult = false;
const beforeCancelled = vmBookLength(context);
sandbox.openPosition(mint);
assert.equal(vmBookLength(context), beforeCancelled, "Cancelling a fresh RugCheck risk prompt must prevent the paper buy.");
assert.ok(confirmMessages.some((message) => message.includes("PLUTO local review prompt triggered at 40+")), "The local score review threshold should be disclosed in the confirmation.");

confirmResult = true;
sandbox.openPosition(mint);
const afterConfirmedBuy = getBook(context);
const position = afterConfirmedBuy.positions.find((p) => p.address === mint && p.networkCostUsd === 0.02);
if (!position) {
  console.error("Paper buy diagnostics:", JSON.stringify({
    positions: afterConfirmedBuy.positions,
    cash: afterConfirmedBuy.cash,
    initial: afterConfirmedBuy.initial,
    alerts: alertMessages,
    confirms: confirmMessages,
    riskStatus: element("nx-risk-status").textContent,
    feedStatus: element("feedstatus").textContent,
    priceInput: element("size").value,
    maxPositionPct: element("nx-max-pct").value,
    maxPositions: element("nx-max-open").value,
    networkCost: element("network-cost").value,
    hasOpenPosition: typeof sandbox.openPosition,
  }));
}
assert.ok(position, "Confirmed paper buy should create a position.");
assert.ok(Math.abs(position.cashCost - 25.095) < 1e-9, "Entry cost must include notional, DEX fee and per-side network estimate.");
assert.ok(Math.abs(position.entry - 100.5) < 1e-9, "Entry fill must include the slippage assumption.");

await element("nx-authority-check").handlers.click();
assert.ok(element("nx-authority-result").innerHTML.includes("Both authority fields match"), "RPC and RugCheck authority fields should be compared.");
const rpcRequest = requestLog.find((entry) => entry.url.includes("api.mainnet.solana.com"));
assert.ok(rpcRequest, "Read-only Solana RPC request should be sent.");
assert.equal(JSON.parse(rpcRequest.options.body).params[1].commitment, "finalized", "RPC authority verification should use finalized commitment.");

runInContext("tokens[0].priceUsd = '101'", context);
sandbox.closePosition(position.id);
// Restore the snapshot price after the controlled mark-to-market variation used for P/L testing.
runInContext("tokens[0].priceUsd = '100'", context);
const closed = getBook(context).history[0];
assert.ok(closed, "Closing a position should create closed-trade history.");
assert.ok(Math.abs(closed.pnl - (closed.netProceeds - closed.cashCost)) < 1e-9, "Realized P/L must reconcile to net proceeds minus entry cash cost.");
assert.ok(Math.abs(closed.networkFeeTotal - 0.04) < 1e-9, "Closed trade history must include network costs on both sides.");
assert.equal(getBook(context).positions.length, 0, "Closed paper position should leave the open ledger.");
assert.equal(String(element("perf-closed").textContent), "1", "Performance widget should count the closed paper trade.");
runInContext("book.history[0].name = '=HYPERLINK(\"https://example.test\")'", context);
element("export-history").click();
assert.ok(lastDownload && lastDownload.download === "pluto-ai-paper-trades.csv", "Closed paper history should export as CSV.");
const exportedCsv = await downloadedBlobs.get(lastDownload.href).text();
assert.ok(exportedCsv.includes("\"'=HYPERLINK("), "CSV export must neutralize spreadsheet formula injection.");
assert.ok(exportedCsv.includes("networkFeeTotal"), "CSV export must include network cost accounting.");
assert.equal(element("perf-win-rate").textContent, "0.0%", "Performance widget should calculate the losing trade win rate.");

// Historical candle replay: provider rows are newest-first; the engine must sort and validate them.
element("bt-token-select").value = mint;
element("bt-token-address").value = mint;
element("bt-pool-address").value = "PoolMock123";
assert.ok(element("bt-run").handlers.click, "Historical replay button should be wired.");
element("bt-run").handlers.click();
await wait(40);
assert.equal(element("bt-result").hidden, false, "Valid GeckoTerminal candles should render replay results.");
assert.equal(Number(element("bt-candle-count").textContent), 120, "Replay should use the provider's validated candle count.");
assert.equal(geckoRequests.length, 1, "One replay should make one public OHLCV request.");
const replayUrl = new URL(geckoRequests[0].url);
assert.equal(replayUrl.searchParams.get("token"), mint, "Historical chart must request the chosen mint.");
assert.equal(replayUrl.searchParams.get("include_empty_intervals"), "true", "Replay should request explicit empty candle intervals.");
assert.equal(geckoRequests[0].options.headers.accept, "application/json;version=20230203", "Replay should set the documented GeckoTerminal API version header.");
assert.ok(Number(element("bt-trade-count").textContent) > 0, "Oscillating price fixture should produce completed crossover trades.");
assert.ok(Number.isFinite(Number(element("bt-max-dd").textContent.replace("%", ""))), "Backtest should calculate maximum drawdown.");
if (!element("bt-price-chart").innerHTML.includes("<polyline")) {
  console.error("Backtest chart diagnostics:", JSON.stringify({
    status: element("bt-status").textContent,
    chartHtml: element("bt-price-chart").innerHTML,
    chartId: element("bt-price-chart").id,
    resultHidden: element("bt-result").hidden,
    candleCount: element("bt-candle-count").textContent,
    tradeCount: element("bt-trade-count").textContent,
  }));
}
assert.ok(element("bt-price-chart").innerHTML.includes("<polyline"), "Backtest should render the historical close-price chart.");
assert.ok(element("bt-trade-list").innerHTML.includes("Entry"), "Backtest trade list should show entry and exit information.");
const replayTradeSignals = runInContext("window.plutoBacktestLastRun.result.trades", context);
assert.ok(element("bt-export").handlers.click, "Backtest trade CSV export should be wired.");
runInContext("window.plutoBacktestLastRun.result.trades[0].exitReason = '=HYPERLINK(test)'", context);
element("bt-export").handlers.click();
assert.ok(lastDownload && lastDownload.download === "pluto-ai-backtest-trades.csv", "Backtest trades should export to a separate CSV file.");
const replayCsv = await downloadedBlobs.get(lastDownload.href).text();
assert.ok(replayCsv.includes("signal_candle_index") && replayCsv.includes("entry_candle_index") && replayCsv.includes("gross_exit_proceeds_usd") && replayCsv.includes("net_exit_proceeds_usd"), "Backtest CSV should include signal/fill indices and gross/net exit proceeds.");
assert.ok(replayCsv.includes("'=HYPERLINK("), "Backtest CSV must neutralize formula-leading text.");
assert.ok(replayTradeSignals.every((trade) => trade.entryIndex > trade.signalIndex), "Every simulated entry must occur after its signal candle closes to prevent look-ahead bias.");
assert.ok(replayTradeSignals.every((trade) => Math.abs(trade.pnl - (trade.netExitProceeds - trade.cashCost)) < 1e-8), "Each backtest P/L must reconcile to net exit proceeds minus entry cash cost.");
assert.ok(replayTradeSignals.every((trade) => Math.abs(trade.totalCosts - (trade.buyFee + trade.sellFee + trade.networkFee)) < 1e-8), "Every backtest trade must reconcile DEX fees and network costs.");

const priorMint = geckoPayload.meta.base.address;
geckoPayload.meta.base.address = "DifferentMint111111111111111111111111111111";
element("bt-pool-address").value = "PoolMockWrong";
runInContext("Date.now = () => " + (now + 40000), context);
element("bt-run").handlers.click();
await wait(35);
assert.ok(element("bt-status").textContent.includes("not the base or quote token"), "Backtest must reject a pool that does not contain the selected mint.");
assert.equal(element("bt-result").hidden, true, "Failed replay must hide results from an earlier successful run.");
assert.equal(runInContext("window.plutoBacktestLastRun === null", context), true, "Failed replay must clear the prior result inspection object.");
geckoPayload.meta.base.address = priorMint;
runInContext("Date.now = () => " + (now + 41000), context);
element("bt-pool-address").value = "PoolMockThrottle";
const beforeThrottledRequest = geckoRequests.length;
element("bt-run").handlers.click();
await wait(10);
assert.equal(geckoRequests.length, beforeThrottledRequest, "Client-side cooldown must prevent too-frequent uncached provider calls.");
assert.ok(element("bt-status").textContent.includes("10 calls per minute"), "Cooldown status should explain the public API request limit.");
runInContext("Date.now = () => " + (now + 50000), context);
element("bt-pool-address").value = "PoolMock429";
geckoHttpStatus = 429;
element("bt-run").handlers.click();
await wait(20);
assert.ok(element("bt-status").textContent.includes("rate limit reached"), "HTTP 429 should produce a clear provider rate-limit message.");
geckoHttpStatus = 200;
runInContext("Date.now = () => " + (now + 22000), context);

runInContext("lastUpdated = new Date(Date.now() - 60 * 60 * 1000).toISOString()", context);
const beforeStaleEntry = vmBookLength(context);
sandbox.openPosition(mint);
assert.equal(vmBookLength(context), beforeStaleEntry, "A stale Community Radar snapshot must block normal paper entries.");
assert.ok(alertMessages.some((message) => message.includes("snapshot is stale")), "Stale-snapshot warning should explain why the entry was blocked.");

const liveSearch = element("nx-live-search");
assert.ok(liveSearch.handlers.click, "DexScreener search button should be wired.");
liveSearch.handlers.click();
await wait(25);
assert.ok(runInContext("tokens.some((t) => t.address === liveMint)", context, { filename: "live-token-check.js" }), "Live search token should be added to the lab.");
assert.equal(Number(runInContext("tokens.find((t) => t.address === mint).priceUsd", context, { filename: "live-overlay-check.js" })), 120, "Live result should temporarily overlay the snapshot price.");
sandbox.openPosition(liveMint);
const livePosition = getBook(context).positions.find((p) => p.address === liveMint);
assert.ok(livePosition, "A recent NEXUS live quote should permit a paper-only test despite a stale discovery snapshot.");
sandbox.closePosition(livePosition.id);

runInContext("Date.now = () => " + (now + 31 * 60 * 1000), context);
failSnapshotFetch = true;
await sandbox.refresh();
await wait(25);
assert.equal(Number(runInContext("tokens.find((t) => t.address === mint).priceUsd", context)), 100, "Expired live quote must restore the backed-up snapshot even when refresh fails.");
assert.equal(runInContext("tokens.some((t) => t.address === liveMint)", context), false, "Expired live-only tokens must be removed after a failed refresh.");
failSnapshotFetch = false;
await sandbox.refresh();
await wait(25);
assert.equal(Number(runInContext("tokens.find((t) => t.address === mint).priceUsd", context)), 100, "A successful refresh must continue using isolated snapshot data.");

function getBook(ctx) { return JSON.parse(runInContext("JSON.stringify(book)", ctx)); }
function vmBookLength(ctx) { return runInContext("book.positions.length", ctx); }

console.log("PLUTO AI runtime validation passed: Community multi-account join, RugCheck report, risk prompt, finalized RPC, fee/slippage/network-cost ledger, safe CSV export, realized P/L, stale-feed entry guards and live-quote restoration after failed refresh.");
