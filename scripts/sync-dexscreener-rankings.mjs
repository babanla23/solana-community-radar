import fs from "node:fs/promises";
import WebSocket from "ws";

const OUTPUT = "dexscreener-data.json";
const USER_AGENT = "DEX Screener/2.0.852004 Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86 Build/RSR1.201013.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36";
const MAX_PAGES = 2;
const NEW_PAIR_PAGES = 5;
const PAGE_TIMEOUT_MS = 18000;

const RANKINGS = [
  { key: "trending5m", label: "Trending 5M", timeframe: "h24", rankBy: "trendingScoreM5", order: "desc", maxPages: MAX_PAGES },
  { key: "trending1h", label: "Trending 1H", timeframe: "h24", rankBy: "trendingScoreH1", order: "desc", maxPages: MAX_PAGES },
  { key: "new5m", label: "New 5M", timeframe: "h24", rankBy: "pairAge", order: "asc", maxAgeMinutes: 5, maxPages: NEW_PAIR_PAGES },
  { key: "new1h", label: "New 1H", timeframe: "h24", rankBy: "pairAge", order: "asc", maxAgeMinutes: 60, maxPages: NEW_PAIR_PAGES }
];

function getCookieHeader(response) {
  let values = [];
  if (typeof response.headers.getSetCookie === "function") {
    values = response.headers.getSetCookie();
  } else {
    const value = response.headers.get("set-cookie");
    if (value) values = [value];
  }
  return values.map(value => value.split(";")[0]).filter(Boolean).join("; ");
}

async function getDexCookies() {
  const response = await fetch("https://dd.dexscreener.com/ds-data/dexes", {
    headers: {
      "User-Agent": USER_AGENT,
      "Accept": "application/json, text/plain, */*",
      "Accept-Encoding": "gzip, deflate, br",
      "Connection": "keep-alive"
    }
  });
  if (!response.ok) {
    throw new Error("DexScreener bootstrap request failed with HTTP " + response.status);
  }
  return getCookieHeader(response);
}

function readPairsMessage(raw) {
  let payload;
  try {
    payload = JSON.parse(raw.toString());
  } catch {
    return null;
  }
  if (Array.isArray(payload?.pairs)) return payload.pairs;
  if (Array.isArray(payload?.data?.pairs)) return payload.data.pairs;
  return null;
}

function requestPage(url, cookieHeader) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let socket;
    const finish = (error, pairs) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (socket && socket.readyState === WebSocket.OPEN) socket.close();
        else if (socket && socket.readyState !== WebSocket.CLOSED) socket.terminate();
      } catch {}
      if (error) reject(error);
      else resolve(pairs);
    };

    const timer = setTimeout(() => {
      finish(new Error("Timed out waiting for a DexScreener ranking response."));
    }, PAGE_TIMEOUT_MS);

    try {
      socket = new WebSocket(url, ["wss"], {
        origin: "https://dexscreener.com",
        headers: {
          Origin: "https://io.dexscreener.com",
          "User-Agent": USER_AGENT,
          "x-client-name": "dex-screener-app",
          ...(cookieHeader ? { cookie: cookieHeader } : {})
        },
        handshakeTimeout: PAGE_TIMEOUT_MS,
        maxPayload: 16 * 1024 * 1024
      });

      socket.on("open", () => {
        try { socket.send("ping"); } catch {}
      });
      socket.on("message", raw => {
        const pairs = readPairsMessage(raw);
        if (pairs) finish(null, pairs);
      });
      socket.on("error", error => finish(error));
      socket.on("close", () => {
        if (!settled) finish(new Error("DexScreener closed the ranking connection before returning pairs."));
      });
      socket.on("unexpected-response", (_request, response) => {
        finish(new Error("DexScreener ranking connection returned HTTP " + response.statusCode + "."));
      });
    } catch (error) {
      finish(error);
    }
  });
}

function rankingUrl(definition, page) {
  const params = new URLSearchParams();
  params.set("rankBy[key]", definition.rankBy);
  params.set("rankBy[order]", definition.order);
  return "wss://io.dexscreener.com/dex/screener/pairs/" +
    definition.timeframe + "/" + page + "?" + params.toString();
}

function normaliseToken(pair) {
  const address = pair?.baseToken?.address;
  if (pair?.chainId !== "solana" || !address) return null;
  const links = [
    ...(pair.info?.socials || []).map(item => ({
      type: item.type || "social",
      label: item.type || "Social",
      url: item.url
    })),
    ...(pair.info?.websites || []).map(item => ({
      type: "website",
      label: item.label || "Website",
      url: item.url
    }))
  ].filter(item => typeof item.url === "string" && /^https?:\/\//i.test(item.url));
  const uniqueLinks = links.filter((item, index) =>
    links.findIndex(other => other.url === item.url) === index
  );
  return {
    address,
    name: pair.baseToken.name || "",
    symbol: pair.baseToken.symbol || "",
    icon: pair.info?.imageUrl || "",
    links: uniqueLinks,
    pairCreatedAt: Number(pair.pairCreatedAt || 0)
  };
}

async function collectRanking(definition, cookieHeader) {
  const pairs = [];
  let pagesRead = 0;
  for (let page = 1; page <= (definition.maxPages || MAX_PAGES); page++) {
    const pagePairs = await requestPage(rankingUrl(definition, page), cookieHeader);
    pagesRead++;
    pairs.push(...pagePairs);
    if (!pagePairs.length || pagePairs.length < 100) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const byAddress = new Map();
  for (const pair of pairs) {
    const token = normaliseToken(pair);
    if (token && !byAddress.has(token.address)) byAddress.set(token.address, token);
  }
  return { tokens: [...byAddress.values()].sort((a, b) => a.address.localeCompare(b.address)), pagesRead, pairRows: pairs.length };
}

function signature(data) {
  const sourceSignature = Object.fromEntries(
    Object.entries(data.sources || {}).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [
      key,
      (value.tokens || []).map(token => ({
        address: token.address,
        name: token.name,
        symbol: token.symbol,
        icon: token.icon,
        links: token.links,
        pairCreatedAt: token.pairCreatedAt
      })).sort((a, b) => a.address.localeCompare(b.address))
    ])
  );
  return JSON.stringify(sourceSignature);
}

function aggregateTokens(sources) {
  const map = new Map();
  for (const [sourceKey, source] of Object.entries(sources)) {
    for (const token of source.tokens || []) {
      const prior = map.get(token.address) || { ...token, sources: [] };
      prior.sources = [...new Set([...prior.sources, source.label])];
      prior.links = [...(prior.links || []), ...(token.links || [])]
        .filter((item, index, list) => item.url && list.findIndex(other => other.url === item.url) === index);
      if (!prior.icon && token.icon) prior.icon = token.icon;
      if (!prior.name && token.name) prior.name = token.name;
      if (!prior.symbol && token.symbol) prior.symbol = token.symbol;
      map.set(token.address, prior);
    }
  }
  return [...map.values()].sort((a, b) => a.address.localeCompare(b.address));
}

async function main() {
  const previous = await fs.readFile(OUTPUT, "utf8")
    .then(JSON.parse)
    .catch(() => ({ version: 1, sources: {}, tokens: [] }));
  // Diagnostic: test the public ranking pages' server-rendered HTML before using the internal socket.
  for (const target of [
    "https://dexscreener.com/solana?rankBy=trendingScoreM5&order=desc",
    "https://dexscreener.com/solana?rankBy=trendingScoreH1&order=desc",
    "https://dexscreener.com/new-pairs/solana?rankBy=pairAge&order=asc"
  ]) {
    try {
      const response = await fetch(target, { headers: {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9"
      }});
      const html = await response.text();
      const serverDataIndex = html.indexOf("__SERVER_DATA");
      const pairIndex = html.indexOf('"pairs"');
      const initialStateIndex = html.indexOf("__INITIAL_STATE__");
      const nextDataIndex = html.indexOf("__NEXT_DATA__");
      console.log("HTML TEST " + target + " status=" + response.status +
        " bytes=" + html.length + " serverData=" + serverDataIndex +
        " pairs=" + pairIndex + " initialState=" + initialStateIndex +
        " nextData=" + nextDataIndex + " title=" + (html.match(/<title[^>]*>(.*?)<\/title>/i)?.[1] || "").slice(0,120));
      if (serverDataIndex >= 0) console.log("SERVER_DATA CONTEXT " + html.slice(Math.max(0,serverDataIndex-100),serverDataIndex+1500));
      else if (pairIndex >= 0) console.log("PAIRS CONTEXT " + html.slice(Math.max(0,pairIndex-100),pairIndex+1200));
    } catch (error) {
      console.log("HTML TEST FAILED " + target + ": " + error.message);
    }
  }

  const cookies = await getDexCookies();

  const requestCache = new Map();
  const results = await Promise.all(RANKINGS.map(async definition => {
    try {
      // New 5M and New 1H share the same newest-first DexScreener ranking.
      // Cache that socket request once, then apply the two creation-time windows locally.
      const cacheKey = [definition.timeframe, definition.rankBy, definition.order, definition.maxPages || MAX_PAGES].join("|");
      if (!requestCache.has(cacheKey)) {
        requestCache.set(cacheKey, collectRanking(definition, cookies));
      }
      const rawResult = await requestCache.get(cacheKey);
      if (!rawResult.pairRows) throw new Error("The ranking returned no pair rows; keeping the last successful snapshot.");
      const result = definition.maxAgeMinutes
        ? { ...rawResult, tokens: rawResult.tokens.filter(token => {
            const age = Date.now() - Number(token.pairCreatedAt || 0);
            return token.pairCreatedAt && age >= 0 && age <= definition.maxAgeMinutes * 60 * 1000;
          }) }
        : rawResult;
      console.log(definition.label + ": " + result.tokens.length + " unique Solana tokens within the requested view across " +
        result.pairRows + " pair rows (" + result.pagesRead + " pages).");
      return { definition, result, error: null };
    } catch (error) {
      console.warn(definition.label + " failed: " + error.message);
      return { definition, result: null, error };
    }
  }));

  const sources = { ...(previous.sources || {}) };
  let successfulSources = 0;
  for (const item of results) {
    if (!item.result) continue;
    successfulSources++;
    sources[item.definition.key] = {
      label: item.definition.label,
      timeframe: item.definition.timeframe,
      rankBy: item.definition.rankBy,
      order: item.definition.order,
      pagesRead: item.result.pagesRead,
      pairRows: item.result.pairRows,
      tokens: item.result.tokens
    };
  }
  if (!successfulSources) {
    throw new Error("All four ranking views failed. The previous published snapshot was left untouched.");
  }

  const tokens = aggregateTokens(sources);
  const next = {
    version: 1,
    updatedAt: previous.updatedAt || new Date().toISOString(),
    lastSuccessfulSources: Object.keys(sources),
    sources,
    tokens
  };
  if (signature(next) !== signature(previous)) {
    next.updatedAt = new Date().toISOString();
  }

  await fs.writeFile(OUTPUT, JSON.stringify(next, null, 2) + "\n");
  console.log("Combined snapshot: " + tokens.length + " unique Solana tokens across " +
    Object.keys(sources).length + " ranking views. Successful views this run: " + successfulSources + "/4.");
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
