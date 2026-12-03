import fs from "node:fs/promises";

const DEX = "https://api.dexscreener.com";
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

async function getJson(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(DEX + path, {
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
    pairCreatedAt: 0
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
    pairCreatedAt: 0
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
  }

  if (pair.info?.imageUrl && !current.icon) current.icon = pair.info.imageUrl;
  map.set(address, current);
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
    pairAddress: token.pairAddress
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
  if (successfulFeeds === 0 && successfulSearches < 10) {
    throw new Error("Too few DexScreener sources responded. Existing discovery data was preserved.");
  }

  const tokens = new Map();
  for (const { feed, items } of feedResults) {
    for (const item of items) addProfile(tokens, item, feed.label);
  }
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
      successfulFeeds,
      successfulSearches,
      totalSearches: queries.length,
      pairRows: searchResults.reduce((sum, item) => sum + item.pairs.length, 0),
      enrichedTokenBatches: detailResults.length,
      uniqueSolanaTokens: list.length
    },
    tokens: list
  };

  const changed = stableSignature(list) !== stableSignature(previous.tokens || []);
  if (changed) {
    next.updatedAt = new Date().toISOString();
    await fs.writeFile(OUTPUT, JSON.stringify(next) + "\n");
    console.log("Published snapshot updated: " + list.length + " unique Solana tokens.");
  } else {
    console.log("Snapshot contents unchanged; no unnecessary commit will be made.");
  }
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
