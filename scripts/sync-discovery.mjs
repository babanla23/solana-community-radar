import fs from "node:fs/promises";

const DEX = "https://api.dexscreener.com";
const GECKO = "https://api.geckoterminal.com/api/v2";
const DEXPAPRIKA = "https://api.dexpaprika.com";
const GECKO_MAX_PAGES = 5;
const OUTPUT = "discovery-data.json";
const REQUEST_TIMEOUT_MS = 15000;
const SEARCH_CONCURRENCY = 6;
const DETAIL_CONCURRENCY = 4;
const DETAIL_LIMIT = 600;

const queries = [
  "solana","bonk","jupiter","jito","raydium","wif","pump","orca","pyth","render",
  "helium","drift","tensor","bome","popcat","mew","pengu","trump","fartcoin","moodeng",
  "nosana","grass","kmno","cloud","step","mnde","honey","nos","jup","pumpfun","pump.fun",
  "pumpswap","moonshot","moonit","bags","believe","launchlab","meteora","solana meme",
  "meme coin","depin","ai agent","agent","defi","gaming","nft","launchpad","samo","slerf",
  "wen","saga","jito restaking","perps","token2022","cat coin","dog coin","frog coin"
];

const feeds = [
  { key: "latestProfiles", label: "Latest token profiles", path: "/token-profiles/latest/v1" },
  { key: "recentProfiles", label: "Recently updated profiles", path: "/token-profiles/recent-updates/v1" },
  { key: "latestBoosts", label: "Latest token boosts", path: "/token-boosts/latest/v1" },
  { key: "topBoosts", label: "Top token boosts", path: "/token-boosts/top/v1" },
  { key: "communityTakeovers", label: "Community takeovers", path: "/community-takeovers/latest/v1" }
];

async function getJson(path, base = DEX) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(base + path, {
      headers: { accept: "application/json" },
      signal: controller.signal
    });
    if (!response.ok) throw new Error("HTTP " + response.status + " for " + path);
    return await response.json();
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Timed out: " + path);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function mapLimit(items, limit, worker) {
  const output = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      output[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return output;
}

function cleanLinks(links = []) {
  const output = [];
  for (const link of links || []) {
    const url = typeof link?.url === "string" ? link.url : "";
    if (!/^https?:\/\//i.test(url)) continue;
    const item = {
      type: link.type || link.label || "social",
      label: link.label || link.type || "Link",
      url
    };
    if (!output.some(existing => existing.url === url)) output.push(item);
  }
  return output;
}

function addProfile(map, item, source) {
  if (item?.chainId !== "solana" || !item.tokenAddress) return;
  const address = item.tokenAddress;
  const current = map.get(address) || {
    address,
    name: "",
    symbol: "",
    description: "",
    icon: "",
    links: [],
    url: "",
    sources: [],
    volume: 0,
    liquidity: 0,
    marketCap: 0,
    pairCreatedAt: 0,
    volumeM5: 0, volumeH1: 0, volumeH6: 0,
    txnsM5: 0, txnsH1: 0, txnsH6: 0,
    priceChangeM5: 0, priceChangeH1: 0, priceChangeH6: 0,
    boostsActive: 0
  };

  current.name = item.description || current.name;
  current.symbol = item.symbol || current.symbol;
  current.description = item.description || current.description;
  current.icon = item.icon || current.icon;
  current.url = item.url || current.url;
  current.links = cleanLinks([...current.links, ...(item.links || [])]);
  current.sources = [...new Set([...current.sources, source])];
  map.set(address, current);
}

function addPair(map, pair, source) {
  if (pair?.chainId !== "solana" || !pair.baseToken?.address) return;
  const address = pair.baseToken.address;
  const current = map.get(address) || {
    address,
    name: "",
    symbol: "",
    description: "",
    icon: "",
    links: [],
    url: "",
    sources: [],
    volume: 0,
    liquidity: 0,
    marketCap: 0,
    pairCreatedAt: 0,
    volumeM5: 0, volumeH1: 0, volumeH6: 0,
    txnsM5: 0, txnsH1: 0, txnsH6: 0,
    priceChangeM5: 0, priceChangeH1: 0, priceChangeH6: 0,
    boostsActive: 0
  };

  const liquidity = Number(pair.liquidity?.usd || 0);
  const existingLiquidity = Number(current.liquidity || 0);
  current.name = pair.baseToken.name || current.name;
  current.symbol = pair.baseToken.symbol || current.symbol;
  current.url = pair.url || current.url;
  current.links = cleanLinks([
    ...current.links,
    ...(pair.info?.socials || []),
    ...(pair.info?.websites || []).map(item => ({ ...item, type: "website" }))
  ]);
  current.sources = [...new Set([...current.sources, source])];

  // Keep the highest-liquidity pair for comparable market figures, but never
  // drop a token because these values are zero or unavailable.
  if (!current.pairAddress || liquidity > existingLiquidity) {
    current.pairAddress = pair.pairAddress || "";
    current.volume = Number(pair.volume?.h24 || 0);
    current.liquidity = liquidity;
    current.marketCap = Number(pair.marketCap || pair.fdv || 0);
    current.pairCreatedAt = Number(pair.pairCreatedAt || current.pairCreatedAt || 0);
    current.priceUsd = Number(pair.priceUsd || 0);
    current.fdv = Number(pair.fdv || 0);
    current.volumeM5 = Number(pair.volume?.m5 || 0);
    current.volumeH1 = Number(pair.volume?.h1 || 0);
    current.volumeH6 = Number(pair.volume?.h6 || 0);
    current.txnsM5 = Number(pair.txns?.m5?.buys || 0) + Number(pair.txns?.m5?.sells || 0);
    current.txnsH1 = Number(pair.txns?.h1?.buys || 0) + Number(pair.txns?.h1?.sells || 0);
    current.txnsH6 = Number(pair.txns?.h6?.buys || 0) + Number(pair.txns?.h6?.sells || 0);
    current.priceChangeM5 = Number(pair.priceChange?.m5 || 0);
    current.priceChangeH1 = Number(pair.priceChange?.h1 || 0);
    current.priceChangeH6 = Number(pair.priceChange?.h6 || 0);
    current.boostsActive = Number(pair.boosts?.active || 0);
  }

  if (pair.info?.imageUrl && !current.icon) current.icon = pair.info.imageUrl;
  map.set(address, current);
}


function addGeckoPool(map, pool, included = []) {
  if (pool?.type !== "pool") return;
  const attrs = pool.attributes || {};
  const baseId = pool.relationships?.base_token?.data?.id || "";
  const tokenMeta = included.find(item => item?.type === "token" && item.id === baseId)?.attributes || {};
  const address = tokenMeta.address || baseId.replace(/^solana_/, "");
  if (!address) return;

  const current = map.get(address) || {
    address, name: "", symbol: "", description: "", icon: "", links: [], url: "",
    sources: [], volume: 0, liquidity: 0, marketCap: 0, pairCreatedAt: 0,
    volumeM5: 0, volumeH1: 0, volumeH6: 0,
    txnsM5: 0, txnsH1: 0, txnsH6: 0,
    priceChangeM5: 0, priceChangeH1: 0, priceChangeH6: 0, boostsActive: 0
  };

  const liquidity = Number(attrs.reserve_in_usd || 0);
  const createdAt = Date.parse(attrs.pool_created_at || "") || 0;
  current.sources = [...new Set([...(current.sources || []), "GeckoTerminal: New Solana pools"])];
  if (liquidity >= Number(current.liquidity || 0) || !current.pairCreatedAt) {
    current.name = tokenMeta.name || current.name || String(attrs.name || "").split("/")[0].trim();
    current.symbol = tokenMeta.symbol || current.symbol || "";
    current.icon = tokenMeta.image_url || current.icon || "";
    current.liquidity = liquidity || Number(current.liquidity || 0);
    current.volume = Number(attrs.volume_usd?.h24 || current.volume || 0);
    current.marketCap = Number(attrs.market_cap_usd || attrs.fdv_usd || current.marketCap || 0);
    current.fdv = Number(attrs.fdv_usd || current.fdv || 0);
    current.priceUsd = Number(attrs.base_token_price_usd || current.priceUsd || 0);
    current.pairCreatedAt = createdAt || current.pairCreatedAt || 0;
    current.volumeM5 = Number(attrs.volume_usd?.m5 || current.volumeM5 || 0);
    current.volumeH1 = Number(attrs.volume_usd?.h1 || current.volumeH1 || 0);
    current.volumeH6 = Number(attrs.volume_usd?.h6 || current.volumeH6 || 0);
    current.txnsM5 = Number(attrs.transactions?.m5?.buys || 0) + Number(attrs.transactions?.m5?.sells || 0);
    current.txnsH1 = Number(attrs.transactions?.h1?.buys || 0) + Number(attrs.transactions?.h1?.sells || 0);
    current.txnsH6 = Number(attrs.transactions?.h6?.buys || 0) + Number(attrs.transactions?.h6?.sells || 0);
    current.priceChangeM5 = Number(attrs.price_change_percentage?.m5 || 0);
    current.priceChangeH1 = Number(attrs.price_change_percentage?.h1 || 0);
    current.priceChangeH6 = Number(attrs.price_change_percentage?.h6 || 0);
  }
  map.set(address, current);
}

function addDexPaprikaPool(map, pool) {
  if (!pool) return; // The request is already scoped to /networks/solana.
  const poolTokens = Array.isArray(pool.tokens) ? pool.tokens : [];
  if (!poolTokens.length) return;

  // Add every non-quote asset from a pool. This deliberately avoids liquidity,
  // volume, and age cutoffs so small and newly discovered projects stay visible.
  const quoteSymbols = new Set(["SOL", "WSOL", "USDC", "USDT", "USDH", "UXD"]);
  const candidates = poolTokens.filter(token =>
    (token?.address || token?.id) && !quoteSymbols.has(String(token.symbol || "").toUpperCase())
  );
  const selected = candidates.length ? candidates : poolTokens.filter(token => token?.address || token?.id);
  for (const token of selected) {
    const address = token.address || token.id;
    const current = map.get(address) || {
      address, name: "", symbol: "", description: "", icon: "", links: [], url: "",
      sources: [], volume: 0, liquidity: 0, marketCap: 0, pairCreatedAt: 0,
      volumeM5: 0, volumeH1: 0, volumeH6: 0,
      txnsM5: 0, txnsH1: 0, txnsH6: 0,
      priceChangeM5: 0, priceChangeH1: 0, priceChangeH6: 0, boostsActive: 0
    };
    current.name = token.name || current.name;
    current.symbol = token.symbol || current.symbol;
    current.sources = [...new Set([...(current.sources || []), "DexPaprika: Newest Solana pools"])];
    current.liquidity = Math.max(Number(current.liquidity || 0), Number(pool.liquidity_usd || 0));
    current.volume = Math.max(Number(current.volume || 0), Number(pool.volume_usd_24h || 0));
    current.pairCreatedAt = Math.max(current.pairCreatedAt || 0, Date.parse(pool.created_at || "") || 0);
    map.set(address, current);
  }
}

function percentileMap(tokens, field) {
  const positive = tokens
    .filter(token => Number(token[field] || 0) > 0)
    .sort((a, b) => Number(a[field]) - Number(b[field]));
  const scores = new Map();
  for (let start = 0; start < positive.length;) {
    let end = start + 1;
    const value = Number(positive[start][field]);
    while (end < positive.length && Number(positive[end][field]) === value) end++;
    const averageRank = (start + end - 1) / 2;
    const score = positive.length > 1 ? averageRank / (positive.length - 1) * 100 : 100;
    for (let i = start; i < end; i++) scores.set(positive[i].address, score);
    start = end;
  }
  return scores;
}

function applyRadarRanking(tokens) {
  const fields = [
    "volumeM5", "txnsM5", "priceChangeM5",
    "volumeH1", "txnsH1", "priceChangeH1",
    "volumeH6", "txnsH6", "priceChangeH6", "liquidity"
  ];
  const ranks = Object.fromEntries(fields.map(field => [field, percentileMap(tokens, field)]));
  const value = (field, address) => ranks[field].get(address) || 0;
  const now = Date.now();

  const scored = tokens.map(token => {
    const address = token.address;
    const liquidity = value("liquidity", address);
    const trend5mScore =
      value("volumeM5", address) * 0.38 +
      value("txnsM5", address) * 0.32 +
      value("priceChangeM5", address) * 0.12 +
      liquidity * 0.18;
    const trend1hScore =
      value("volumeH1", address) * 0.38 +
      value("txnsH1", address) * 0.32 +
      value("priceChangeH1", address) * 0.12 +
      liquidity * 0.18;
    const trend6hScore =
      value("volumeH6", address) * 0.38 +
      value("txnsH6", address) * 0.32 +
      value("priceChangeH6", address) * 0.12 +
      liquidity * 0.18;
    const ageMs = token.pairCreatedAt > 0 ? Math.max(0, now - token.pairCreatedAt) : Infinity;
    const newScore = Number.isFinite(ageMs)
      ? Math.max(0, 100 - ageMs / (7 * 24 * 60 * 60 * 1000) * 100)
      : 0;
    const priorityScore =
      trend6hScore * 0.50 +
      trend1hScore * 0.20 +
      trend5mScore * 0.10 +
      newScore * 0.20;

    return {
      ...token,
      trend5mScore: Number(trend5mScore.toFixed(2)),
      trend1hScore: Number(trend1hScore.toFixed(2)),
      trend6hScore: Number(trend6hScore.toFixed(2)),
      newScore: Number(newScore.toFixed(2)),
      priorityScore: Number(priorityScore.toFixed(2))
    };
  });

  return scored
    .sort((a, b) =>
      b.priorityScore - a.priorityScore ||
      b.trend6hScore - a.trend6hScore ||
      b.volumeH6 - a.volumeH6 ||
      b.pairCreatedAt - a.pairCreatedAt
    )
    .map((token, index) => ({ ...token, priorityRank: index + 1 }));
}

function stableSignature(tokens) {
  return JSON.stringify(tokens.map(token => ({
    address: token.address,
    name: token.name,
    symbol: token.symbol,
    description: token.description,
    icon: token.icon,
    links: token.links,
    url: token.url,
    sources: [...(token.sources || [])].sort(),
    volume: token.volume,
    liquidity: token.liquidity,
    marketCap: token.marketCap,
    pairCreatedAt: token.pairCreatedAt,
    priceUsd: token.priceUsd,
    fdv: token.fdv,
    pairAddress: token.pairAddress,
    volumeM5: token.volumeM5,
    volumeH1: token.volumeH1,
    volumeH6: token.volumeH6,
    txnsM5: token.txnsM5,
    txnsH1: token.txnsH1,
    txnsH6: token.txnsH6,
    priceChangeM5: token.priceChangeM5,
    priceChangeH1: token.priceChangeH1,
    priceChangeH6: token.priceChangeH6,
    boostsActive: token.boostsActive,
    trend5mScore: token.trend5mScore,
    trend1hScore: token.trend1hScore,
    trend6hScore: token.trend6hScore,
    newScore: token.newScore,
    priorityScore: token.priorityScore,
    priorityRank: token.priorityRank
  })).sort((a, b) => a.address.localeCompare(b.address)));
}

async function main() {
  const previous = await fs.readFile(OUTPUT, "utf8")
    .then(JSON.parse)
    .catch(() => ({ version: 1, tokens: [] }));

  console.log("Starting free Solana discovery snapshot.");
  const feedResults = await Promise.all(feeds.map(async feed => {
    try {
      const result = await getJson(feed.path);
      const items = Array.isArray(result) ? result : [];
      console.log(feed.label + ": " + items.length + " entries.");
      return { feed, items, success: true };
    } catch (error) {
      console.warn(feed.label + " failed: " + error.message);
      return { feed, items: [], success: false };
    }
  }));


  let geckoPools = [];
  let geckoIncluded = [];
  let geckoPagesFetched = 0;
  for (let page = 1; page <= GECKO_MAX_PAGES; page++) {
    try {
      const result = await getJson("/networks/solana/new_pools?include=base_token&page=" + page, GECKO);
      const pagePools = Array.isArray(result?.data) ? result.data : [];
      geckoPools.push(...pagePools);
      geckoIncluded.push(...(Array.isArray(result?.included) ? result.included : []));
      geckoPagesFetched++;
      console.log("GeckoTerminal Solana new pools page " + page + ": " + pagePools.length + " entries.");
      if (pagePools.length < 20) break;
      // GeckoTerminal's public API is limited to about 10 calls/minute.
      if (page < GECKO_MAX_PAGES) await new Promise(resolve => setTimeout(resolve, 6200));
    } catch (error) {
      console.warn("GeckoTerminal new-pools page " + page + " failed: " + error.message);
      break;
    }
  }
  console.log("GeckoTerminal Solana new pools total: " + geckoPools.length + " across " + geckoPagesFetched + " pages.");

  let dexPaprikaPools = [];
  let dexPaprikaSuccess = false;
  try {
    const result = await getJson("/networks/solana/pools/search?order_by=created_at&sort=desc&limit=100&detailed=true", DEXPAPRIKA);
    dexPaprikaPools = Array.isArray(result?.results) ? result.results : [];
    dexPaprikaSuccess = true;
    console.log("DexPaprika newest Solana pools: " + dexPaprikaPools.length + " entries.");
  } catch (error) {
    console.warn("DexPaprika new-pools feed failed: " + error.message);
  }

  let completedSearches = 0;
  const searchResults = await mapLimit(queries, SEARCH_CONCURRENCY, async query => {
    try {
      const result = await getJson("/latest/dex/search?q=" + encodeURIComponent(query));
      completedSearches++;
      console.log("Search " + completedSearches + "/" + queries.length + ": " + query +
        " (" + (result?.pairs || []).length + " pairs).");
      return { query, pairs: result?.pairs || [], success: true };
    } catch (error) {
      completedSearches++;
      console.warn("Search failed (" + query + "): " + error.message);
      return { query, pairs: [], success: false };
    }
  });

  const successfulFeeds = feedResults.filter(item => item.success).length;
  const successfulSearches = searchResults.filter(item => item.success).length;
  if (successfulFeeds === 0 && successfulSearches < 10 && geckoPools.length === 0 && dexPaprikaPools.length === 0) {
    throw new Error("Too few DexScreener sources responded. Existing discovery data was preserved.");
  }

  const tokens = new Map();
  for (const { feed, items } of feedResults) {
    for (const item of items) addProfile(tokens, item, feed.label);
  }
  for (const pool of geckoPools) addGeckoPool(tokens, pool, geckoIncluded);
  for (const pool of dexPaprikaPools) addDexPaprikaPool(tokens, pool);
  for (const { query, pairs } of searchResults) {
    for (const pair of pairs) addPair(tokens, pair, "Search: " + query);
  }

  const missingPairAddresses = [...tokens.values()]
    .filter(token => !token.pairAddress)
    .map(token => token.address)
    .slice(0, DETAIL_LIMIT);
  const chunks = [];
  for (let i = 0; i < missingPairAddresses.length; i += 30) {
    chunks.push(missingPairAddresses.slice(i, i + 30));
  }

  const detailResults = await mapLimit(chunks, DETAIL_CONCURRENCY, async addresses => {
    try {
      const result = await getJson("/tokens/v1/solana/" + addresses.join(","));
      return Array.isArray(result) ? result : [];
    } catch (error) {
      console.warn("Token enrichment failed: " + error.message);
      return [];
    }
  });
  for (const pairs of detailResults) {
    for (const pair of pairs) addPair(tokens, pair, "Token pair enrichment");
  }

  const list = [...tokens.values()]
    .map(token => ({
      ...token,
      links: cleanLinks(token.links),
      sources: [...new Set(token.sources || [])]
    }))
    .sort((a, b) => a.address.localeCompare(b.address));

  if (!list.length) {
    throw new Error("No Solana projects were returned. Existing discovery data was preserved.");
  }

  const next = {
    version: 1,
    updatedAt: previous.updatedAt || new Date().toISOString(),
    lastRun: {
      profileFeedEntries: feedResults.reduce((sum, item) => sum + item.items.length, 0),
      geckoTerminalNewPools: geckoPools.length,
      geckoTerminalPagesFetched: geckoPagesFetched,
      dexPaprikaNewPools: dexPaprikaPools.length,
      dexPaprikaSuccess,
      successfulFeeds,
      successfulSearches,
      totalSearches: queries.length,
      pairRows: searchResults.reduce((sum, item) => sum + item.pairs.length, 0),
      enrichedTokenBatches: detailResults.length,
      uniqueSolanaTokens: list.length
    },
    tokens: list
  };

  const rankedList = applyRadarRanking(list);
  const changed = stableSignature(rankedList) !== stableSignature(previous.tokens || []);
  if (changed) {
    next.updatedAt = new Date().toISOString();
    await fs.writeFile(OUTPUT, JSON.stringify({ ...next, tokens: rankedList }) + "\n");
    console.log("Published snapshot updated: " + list.length + " unique Solana tokens.");
  } else {
    console.log("Snapshot contents unchanged; no unnecessary commit will be made.");
  }
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
