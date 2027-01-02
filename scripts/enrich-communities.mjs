import fs from "node:fs/promises";

const API = "https://api.twitterapis.com";
const DEX = "https://api.dexscreener.com";
const KEY = (process.env.TWITTERAPIS_KEY || "").trim().replace(/^Bearer\s+/i, "").replace(/^"(.*)"$|^'(.*)'$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted);
const MAX_COMMUNITIES = Math.max(1, Math.min(250, Number(process.env.MAX_COMMUNITIES || 120)));
const MAX_SPEND_USD = Math.max(0.01, Math.min(0.40, Number(process.env.MAX_SPEND_USD || 0.15)));
const READ_PRICE = 0.0008;
const OUTPUT = "community-data.json";

if (!KEY) {
  console.error("Missing TWITTERAPIS_KEY. Add it as a GitHub Actions repository secret.");
  process.exit(1);
}
const invalidKeyCharacter = [...KEY].some(character => {
  const code = character.codePointAt(0);
  return code < 33 || code > 126;
});
if (invalidKeyCharacter) {
  console.error("TWITTERAPIS_KEY contains a masked bullet, whitespace, or non-ASCII character. Copy the full revealed API key from the provider dashboard and replace the GitHub secret. Do not paste the key into chat.");
  process.exit(1);
}

const queries = [
  "solana","bonk","jupiter","jito","raydium","wif","pump","orca","pyth","render",
  "helium","drift","tensor","bome","popcat","mew","pengu","trump","fartcoin","moodeng",
  "nosana","grass","kmno","cloud","step","mnde","honey","nos","jup"
];
const feeds = [
  "/token-profiles/latest/v1",
  "/token-profiles/recent-updates/v1",
  "/token-boosts/latest/v1",
  "/token-boosts/top/v1",
  "/community-takeovers/latest/v1"
];

const communityQueries = [
  "Solana", "Solana ecosystem", "Solana crypto", "Solana builders", "Solana developers",
  "Solana DeFi", "Solana trading", "Solana memecoin", "Solana meme coins", "Solana NFT",
  "Solana launchpad", "Solana community", "Solana alpha", "Solana traders",
  "Pump.fun", "Pump fun", "pumpfun", "Raydium", "Jupiter exchange", "BONK",
  "dogwifhat", "WIF Solana", "Meteora Solana", "Orca Solana", "Jito Solana",
  "Pyth Network", "Helium Solana", "Drift Protocol", "Tensor Solana", "Marinade Finance",
  "Solana memes", "Solana shitcoins", "Solana onchain", "Solana web3",
  "crypto communities", "crypto traders", "crypto alpha", "DeFi", "memecoin",
  "meme coin", "web3 builders", "crypto launchpad", "token launch", "onchain trading",
  "crypto founders", "blockchain developers", "NFT traders"
];

async function getJson(url, headers = {}) {
  const response = await fetch(url, { headers: { accept: "application/json", ...headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.message || body?.error || ("HTTP " + response.status);
    const error = new Error(message);
    error.status = response.status;
    error.code = body?.error;
    throw error;
  }
  return body;
}

async function dexGet(path) {
  return getJson(DEX + path);
}

async function apiGet(path, params = {}) {
  // Billing endpoints live at the API root; X data endpoints live under /twitter.
  const isBillingRoute = path.startsWith("/account/") || path.startsWith("/feedback");
  const routedPath = isBillingRoute ? path : "/twitter" + path;
  const url = new URL(routedPath, API);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  try {
    return await getJson(url, { authorization: "Bearer " + KEY });
  } catch (error) {
    // TwitterAPIs status guidance also documents x-api-key as an accepted auth header.
    // A 401 is not billed, so safely try the equivalent header once before stopping.
    if (error.status !== 401) throw error;
    return getJson(url, { "x-api-key": KEY });
  }
}

function cleanUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

function xHandle(value) {
  const url = cleanUrl(value);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!["x.com", "twitter.com"].includes(host)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 1) return null;
  const handle = parts[0];
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;
  if (["i","intent","search","home","explore","hashtag","share","settings","messages","notifications"].includes(handle.toLowerCase())) return null;
  return handle;
}

function addProject(map, handle, project) {
  if (!handle) return;
  const key = handle.toLowerCase();
  if (!map.has(key)) map.set(key, { handle, projects: [] });
  const entry = map.get(key);
  if (project?.address && !entry.projects.some(p => p.address === project.address)) {
    entry.projects.push({
      address: project.address,
      name: project.name || "",
      symbol: project.symbol || ""
    });
  }
}

function communitiesFromPayload(payload) {
  if (Array.isArray(payload?.communities)) return payload.communities;
  if (Array.isArray(payload?.data?.communities)) return payload.data.communities;
  return [];
}

function membersFromPayload(payload) {
  if (Array.isArray(payload?.members)) return payload.members;
  if (Array.isArray(payload?.data?.members)) return payload.data.members;
  return [];
}

function communityRelevance(community) {
  const name = String(community?.name || "").toLowerCase();
  const topic = String(community?.primary_topic?.name || "").toLowerCase();
  const text = name + " " + topic;
  const strong = ["solana", "pump.fun", "pump fun", "pumpfun", "raydium", "jupiter", "bonk", "dogwifhat", "wif", "meteora", "orca", "pyth", "jito", "drift", "tensor", "marinade"];
  const medium = ["crypto", "memecoin", "meme coin", "meme", "defi", "web3", "onchain", "token", "launchpad", "trading", "blockchain", "nft"];
  let score = 0;
  for (const term of strong) if (text.includes(term)) score += 8;
  for (const term of medium) if (text.includes(term)) score += 3;
  if (community?.is_nsfw) score -= 100;
  return score;
}

function normaliseCommunity(community, member) {
  const id = community?.id == null ? "" : String(community.id);
  if (!id) return null;
  const user = member?.user || {};
  return {
    id,
    name: community.name || "Unnamed X Community",
    description: "",
    url: "https://x.com/i/communities/" + id,
    memberCount: Number(community.member_count || 0),
    moderatorCount: 0,
    role: member?.role || "Member",
    creator: null,
    admin: null,
    primaryTopic: community.primary_topic?.name || "",
    joinPolicy: "",
    createdAt: null
  };
}

function mergeProjects(oldProjects = [], newProjects = []) {
  const map = new Map();
  for (const project of [...oldProjects, ...newProjects]) {
    if (project?.address) map.set(project.address, project);
  }
  return [...map.values()];
}

async function main() {
  const previous = await fs.readFile(OUTPUT, "utf8").then(JSON.parse).catch(() => ({ version: 1, accounts: {} }));
  if (!previous.accounts || typeof previous.accounts !== "object") previous.accounts = {};

  // This billing endpoint is free and lets the script enforce a hard spend ceiling.
  const balance = await apiGet("/account/me");
  const remainingCredits = Number(balance.credits_remaining || 0);
  const CREDIT_RESERVE = 0.02;
  const usableBudget = Math.max(0, Math.min(MAX_SPEND_USD, remainingCredits - CREDIT_RESERVE));
  let callBudget = Math.floor(usableBudget / READ_PRICE + 1e-9);
  let callsAttempted = 0;
  let failed = 0;
  let scannedCommunities = 0;
  let scannedMemberPages = 0;
  let membershipMatches = 0;
  const now = Date.now();

  console.log("TwitterAPIs balance: $" + remainingCredits.toFixed(4) + " remaining.");
  console.log("This run may use up to $" + usableBudget.toFixed(4) + " and will preserve at least $" + CREDIT_RESERVE.toFixed(2) + ".");
  if (callBudget < 2) {
    console.log("Not enough safe budget for community discovery and member reads. No paid requests made.");
    return;
  }

  // Build the target set from saved profiles, current DexScreener feeds, and the full
  // shared discovery snapshot (not just the small latest-profile feeds).
  const byHandle = new Map();
  for (const [key, old] of Object.entries(previous.accounts)) {
    if (!old?.handle) continue;
    byHandle.set(key.toLowerCase(), {
      handle: old.handle,
      projects: Array.isArray(old.projects) ? old.projects : []
    });
  }

  const feedResults = await Promise.all(feeds.map(path => dexGet(path).catch(error => {
    console.warn("DexScreener feed unavailable (" + path + "): " + error.message);
    return [];
  })));
  for (const list of feedResults) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item?.chainId !== "solana" || !item.tokenAddress) continue;
      for (const link of item.links || []) {
        const handle = xHandle(link.url);
        if (handle) addProject(byHandle, handle, {
          address: item.tokenAddress,
          name: item.description || "",
          symbol: item.symbol || ""
        });
      }
    }
  }

  const discovery = await fs.readFile("discovery-data.json", "utf8").then(JSON.parse).catch(() => ({ tokens: [] }));
  const discoveryTokens = Array.isArray(discovery.tokens) ? discovery.tokens : [];
  for (const token of discoveryTokens) {
    if (!token?.address) continue;
    for (const link of token.links || []) {
      const handle = xHandle(link.url);
      if (handle) addProject(byHandle, handle, {
        address: token.address, name: token.name || "", symbol: token.symbol || ""
      });
    }
  }

  const searchResults = await Promise.all(queries.map(query =>
    dexGet("/latest/dex/search?q=" + encodeURIComponent(query)).catch(() => ({ pairs: [] }))
  ));
  for (const result of searchResults) {
    for (const pair of result?.pairs || []) {
      if (pair?.chainId !== "solana" || !pair.baseToken?.address) continue;
      for (const social of pair.info?.socials || []) {
        const handle = xHandle(social.url);
        if (handle) addProject(byHandle, handle, {
          address: pair.baseToken.address,
          name: pair.baseToken.name || "",
          symbol: pair.baseToken.symbol || ""
        });
      }
    }
  }

  // Prioritise old failures and unmatched profiles when the target set is capped.
  const orderedTargets = [...byHandle.entries()].sort(([aKey], [bKey]) => {
    const priority = item => item?.status === "lookup_error" ? 0 : item?.status === "not_matched_in_scanned_rosters" ? 1 : item?.status === "matched_via_community_roster" ? 3 : 2;
    const delta = priority(previous.accounts[aKey]) - priority(previous.accounts[bKey]);
    if (delta) return delta;
    return Number(previous.accounts[bKey]?.user?.followersCount || 0) - Number(previous.accounts[aKey]?.user?.followersCount || 0);
  });
  const targets = new Map(orderedTargets.slice(0, 1000));
  console.log("Tracking " + targets.size + " Solana-linked X profiles. Community discovery will now run in reverse: search Communities, then match their public member rosters.");

  // The old account-to-membership route is no longer available. Search Communities by
  // Solana ecosystem terms, then match known project handles against each public roster.
  const discovered = new Map(Object.entries(previous.communityCatalog || {}).map(([id, item]) => [String(id), item]));
  const communitySearchQueries = [];
  // Search for Communities around actual newly discovered token names/tickers as well
  // as broad ecosystem terms. Newest pools are prioritised; weak/generic names are skipped.
  const tokenQueries = [...new Map([...discoveryTokens]
    .filter(token => token?.name && String(token.name).trim().length >= 4)
    .sort((a, b) => Number(b.pairCreatedAt || 0) - Number(a.pairCreatedAt || 0))
    .map(token => {
      const name = String(token.name).trim().replace(/\s+/g, " ").slice(0, 48);
      const symbol = String(token.symbol || "").trim();
      const query = symbol && symbol.length >= 2 && symbol.length <= 14
        ? name + " " + symbol + " Solana"
        : name + " Solana";
      return [query.toLowerCase(), query];
    }))].map(([, query]) => query);
  const tokenQueryBatchSize = 40;
  const tokenQueryCursor = Number(previous.tokenQueryCursor || 0) % Math.max(1, tokenQueries.length);
  const tokenQueryBatch = tokenQueries.length
    ? Array.from({ length: Math.min(tokenQueryBatchSize, tokenQueries.length) }, (_, i) =>
        tokenQueries[(tokenQueryCursor + i) % tokenQueries.length])
    : [];
  const broadQueries = communityQueries;
  const expandedCommunityQueries = [...new Set([...broadQueries, ...tokenQueryBatch])].slice(0, 90);
  const tokenQuerySet = new Set(tokenQueryBatch);
  let tokenQueriesCompleted = 0;
  console.log("Community search queue: " + broadQueries.length + " ecosystem queries + " +
    tokenQueryBatch.length + " rotating token-specific queries from " + tokenQueries.length + " discovered token names.");
  for (const query of expandedCommunityQueries) {
    if (callBudget < 1) break;
    try {
      callsAttempted++;
      callBudget--;
      const payload = await apiGet("/community/search", { query });
      for (const community of communitiesFromPayload(payload)) {
        const id = community?.id == null ? "" : String(community.id);
        if (id && !discovered.has(id)) discovered.set(id, community);
      }
      communitySearchQueries.push(query);
      if (tokenQuerySet.has(query)) tokenQueriesCompleted++;
    } catch (error) {
      failed++;
      console.warn("Community search for '" + query + "' failed: " + error.message);
      if (error.status === 401) throw new Error("TwitterAPIs rejected the key. Check the TWITTERAPIS_KEY repository secret.");
      if (error.status === 402 || error.status === 429) {
        callBudget = 0;
        console.warn("Provider credits or rate limit reached. Stopping safely.");
        break;
      }
    }
  }

  const communities = [...discovered.values()]
    .map(community => ({ ...community, _relevance: communityRelevance(community) }))
    .filter(community => community._relevance > 0)
    .sort((a, b) => b._relevance - a._relevance || Number(b.member_count || b.memberCount || 0) - Number(a.member_count || a.memberCount || 0));
  const dueCommunities = communities.filter(community => {
    const prior = previous.communityCatalog?.[String(community.id)];
    return !prior?.lastScannedAt || (Date.now() - Date.parse(prior.lastScannedAt)) >= 30 * 24 * 60 * 60 * 1000;
  });
  console.log("Community search returned " + communities.length + " relevant unique communities; " + dueCommunities.length + " are new or due for a 30-day refresh.");

  const matched = new Map();
  const pendingPages = [];
  const selectedCommunities = dueCommunities.slice(0, MAX_COMMUNITIES);
  for (const community of selectedCommunities) {
    if (callBudget < 1) break;
    const communityId = String(community.id);
    try {
      callsAttempted++;
      callBudget--;
      const payload = await apiGet("/community/members", {
        community_id: communityId,
        count: 100
      });
      const members = membersFromPayload(payload);
      scannedMemberPages++;
      scannedCommunities++;
      discovered.set(communityId, { ...(discovered.get(communityId) || community), lastScannedAt: new Date().toISOString(), lastMemberCount: members.length });
      for (const member of members) {
        const user = member?.user || {};
        const handle = String(user.username || "").toLowerCase();
        if (!handle || !targets.has(handle)) continue;
        const target = targets.get(handle);
        if (!matched.has(handle)) matched.set(handle, { user, communities: [] });
        const entry = matched.get(handle);
        if (!entry.communities.some(item => String(item.id) === communityId)) {
          const normalised = normaliseCommunity(community, member);
          if (normalised) entry.communities.push(normalised);
          membershipMatches++;
        }
        if (user.id && !entry.user.id) entry.user = user;
      }
      const cursor = payload?.next_cursor || payload?.data?.next_cursor || "";
      if (cursor) pendingPages.push({ community, cursor });
    } catch (error) {
      failed++;
      console.warn("Member roster for community " + communityId + " failed: " + error.message);
      if (error.status === 401) throw new Error("TwitterAPIs rejected the key. Check the TWITTERAPIS_KEY repository secret.");
      if (error.status === 402 || error.status === 429) {
        callBudget = 0;
        console.warn("Provider credits or rate limit reached. Stopping safely.");
        break;
      }
    }
  }

  // Use remaining budget to inspect second pages only after giving every selected community
  // a first-page opportunity. This avoids spending the whole budget deep in one roster.
  for (const item of pendingPages) {
    if (callBudget < 1) break;
    try {
      callsAttempted++;
      callBudget--;
      const payload = await apiGet("/community/members", {
        community_id: String(item.community.id),
        count: 100,
        cursor: item.cursor
      });
      scannedMemberPages++;
      const communityId = String(item.community.id);
      discovered.set(communityId, { ...(discovered.get(communityId) || item.community), lastScannedAt: new Date().toISOString(), lastMemberCount: membersFromPayload(payload).length });
      for (const member of membersFromPayload(payload)) {
        const user = member?.user || {};
        const handle = String(user.username || "").toLowerCase();
        if (!handle || !targets.has(handle)) continue;
        const target = targets.get(handle);
        if (!matched.has(handle)) matched.set(handle, { user, communities: [] });
        const entry = matched.get(handle);
        const communityId = String(item.community.id);
        if (!entry.communities.some(value => String(value.id) === communityId)) {
          const normalised = normaliseCommunity(item.community, member);
          if (normalised) entry.communities.push(normalised);
          membershipMatches++;
        }
        if (user.id && !entry.user.id) entry.user = user;
      }
    } catch (error) {
      failed++;
      console.warn("Second member page for community " + item.community.id + " failed: " + error.message);
      if (error.status === 401) throw new Error("TwitterAPIs rejected the key. Check the TWITTERAPIS_KEY repository secret.");
      if (error.status === 402 || error.status === 429) {
        callBudget = 0;
        console.warn("Provider credits or rate limit reached. Stopping safely.");
        break;
      }
    }
  }

  for (const [handle, result] of matched.entries()) {
    const existing = previous.accounts[handle] || {};
    const target = targets.get(handle);
    const user = result.user || {};
    const freshCommunities = result.communities;
    const mergedCommunities = [...(existing.communities || [])];
    for (const community of freshCommunities) {
      const index = mergedCommunities.findIndex(item => String(item.id) === String(community.id));
      if (index >= 0) mergedCommunities[index] = { ...mergedCommunities[index], ...community };
      else mergedCommunities.push(community);
    }
    previous.accounts[handle] = {
      ...existing,
      handle: user.username || existing.handle || target.handle,
      user: {
        ...(existing.user || {}),
        id: String(user.id || existing.user?.id || ""),
        username: user.username || existing.user?.username || target.handle,
        name: user.name || existing.user?.name || "",
        followersCount: Number(existing.user?.followersCount || 0),
        profileUrl: "https://x.com/" + (user.username || existing.user?.username || target.handle)
      },
      projects: mergeProjects(existing.projects, target.projects),
      checkedAt: new Date().toISOString(),
      status: "matched_via_community_roster",
      communityPages: freshCommunities.length,
      communities: mergedCommunities
    };
  }

  if (scannedMemberPages > 0) {
    for (const [handle, target] of targets) {
      if (matched.has(handle)) continue;
      const existing = previous.accounts[handle] || {};
      previous.accounts[handle] = {
        ...existing,
        handle: existing.handle || target.handle,
        projects: mergeProjects(existing.projects, target.projects),
        status: "not_matched_in_scanned_rosters",
        lastRosterScanAt: new Date().toISOString(),
        communities: Array.isArray(existing.communities) ? existing.communities : []
      };
      delete previous.accounts[handle].error;
    }
  }

  previous.communityCatalog = Object.fromEntries(discovered);
  previous.tokenQueryCursor = tokenQueries.length
    ? (tokenQueryCursor + tokenQueriesCompleted) % tokenQueries.length
    : 0;
  previous.version = 1;
  previous.updatedAt = new Date().toISOString();
  previous.lastRun = {
    discoveredProfiles: targets.size,
    newlyCheckedProfiles: targets.size,
    matchedProfiles: matched.size,
    unmatchedInScannedRosters: Math.max(0, targets.size - matched.size),
    cachedProfilesSkipped: Math.max(0, communities.length - dueCommunities.length),
    failedProfiles: failed,
    attemptedApiCalls: callsAttempted,
    estimatedSpendUsd: Number((callsAttempted * READ_PRICE).toFixed(4)),
    estimatedRemainingCredits: Number(Math.max(0, remainingCredits - callsAttempted * READ_PRICE).toFixed(4)),
    startingCredits: remainingCredits,
    spendCeiling: usableBudget,
    communitySearchQueries: communitySearchQueries.length,
    tokenQueriesAvailable: tokenQueries.length,
    tokenQueriesAttempted: tokenQueriesCompleted,
    nextTokenQueryCursor: previous.tokenQueryCursor,
    communitiesDiscovered: discovered.size,
    relevantCommunities: communities.length,
    previouslyScannedCommunitiesSkipped: Math.max(0, communities.length - dueCommunities.length),
    selectedCommunities: selectedCommunities.length,
    scannedCommunities,
    scannedMemberPages,
    membershipMatches,
    matchingCoverage: "Exact X usernames matched against relevance-ranked public Community member rosters discovered using Solana and crypto-specific keywords. Previously scanned communities are skipped for 30 days; unmatched profiles are not confirmed to have zero memberships."
  };

  await fs.writeFile(OUTPUT, JSON.stringify(previous, null, 2) + "\n");
  const totalAccounts = Object.keys(previous.accounts).length;
  const totalCommunities = Object.values(previous.accounts).reduce((sum, item) => sum + (item.communities?.length || 0), 0);
  console.log("Saved " + totalAccounts + " matched/previously known profiles and " + totalCommunities + " Community memberships to " + OUTPUT + ".");
  console.log("New matches: " + matched.size + "; Communities scanned: " + scannedCommunities + "; roster pages: " + scannedMemberPages + "; errors: " + failed + "; attempted reads: " + callsAttempted + ".");
}
main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
