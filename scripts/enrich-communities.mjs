import fs from "node:fs/promises";

const API = "https://api.twitterapis.com";
const DEX = "https://api.dexscreener.com";
const KEY = (process.env.TWITTERAPIS_KEY || "").trim().replace(/^Bearer\s+/i, "").replace(/^"(.*)"$|^'(.*)'$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted);
const MAX_PROFILES = Math.max(1, Math.min(250, Number(process.env.MAX_PROFILES || 250)));
const MAX_SPEND_USD = Math.max(0.01, Math.min(0.40, Number(process.env.MAX_SPEND_USD || 0.40)));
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

function membershipsFromPayload(payload) {
  if (Array.isArray(payload?.communities)) return payload.communities;
  if (Array.isArray(payload?.data?.communities)) return payload.data.communities;
  return [];
}

function classifyRole(community, userId) {
  const id = String(userId);
  const creatorId = community?.creator?.id == null ? "" : String(community.creator.id);
  const adminId = community?.admin?.id == null ? "" : String(community.admin.id);
  if (creatorId === id && adminId === id) return "Creator & admin";
  if (creatorId === id) return "Creator";
  if (adminId === id) return "Admin";
  return "Joined · role not confirmed";
}

function normaliseCommunity(community, userId) {
  const id = community?.id == null ? "" : String(community.id);
  if (!id) return null;
  return {
    id,
    name: community.name || "Unnamed X Community",
    description: community.description || "",
    url: "https://x.com/i/communities/" + id,
    memberCount: Number(community.member_count || 0),
    moderatorCount: Number(community.moderator_count || 0),
    role: classifyRole(community, userId),
    creator: community.creator ? {
      id: String(community.creator.id || ""),
      username: community.creator.username || "",
      name: community.creator.name || ""
    } : null,
    admin: community.admin ? {
      id: String(community.admin.id || ""),
      username: community.admin.username || "",
      name: community.admin.name || ""
    } : null,
    primaryTopic: community.primary_topic?.name || "",
    joinPolicy: community.join_policy || "",
    createdAt: community.created_at || null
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
  const usableBudget = Math.max(0, Math.min(MAX_SPEND_USD, remainingCredits - 0.05));
  let callBudget = Math.floor(usableBudget / READ_PRICE + 1e-9);
  let callsAttempted = 0;
  let checked = 0;
  let failed = 0;
  let skippedCached = 0;
  const now = Date.now();

  console.log("TwitterAPIs balance: $" + remainingCredits.toFixed(4) + " remaining.");
  console.log("This run may use up to $" + usableBudget.toFixed(4) + " and will preserve at least $0.05.");
  if (callBudget < 2) {
    console.log("Not enough safe budget for a profile lookup plus a membership lookup. No paid requests made.");
    return;
  }

  const byHandle = new Map();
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

  const candidates = [...byHandle.values()].sort((a, b) => a.handle.localeCompare(b.handle));
  console.log("Discovered " + candidates.length + " distinct X profiles in DexScreener feeds and coin searches.");

  for (const candidate of candidates) {
    const existing = previous.accounts[candidate.handle.toLowerCase()];
    const checkedAt = existing?.checkedAt ? Date.parse(existing.checkedAt) : 0;
    const isFresh = existing?.status === "checked" && checkedAt && now - checkedAt < 30 * 24 * 60 * 60 * 1000;
    if (isFresh) {
      existing.projects = mergeProjects(existing.projects, candidate.projects);
      skippedCached++;
      continue;
    }
    if (checked >= MAX_PROFILES || callBudget < 2) break;

    try {
      callsAttempted++;
      callBudget--;
      const userPayload = await apiGet("/user/info", { username: candidate.handle });
      const user = userPayload?.user || userPayload?.data?.user || userPayload?.data || null;
      if (!user?.id) {
        previous.accounts[candidate.handle.toLowerCase()] = {
          handle: candidate.handle,
          projects: candidate.projects,
          checkedAt: new Date().toISOString(),
          status: "profile_not_resolved",
          communities: [],
          error: "X profile lookup did not return a numeric user ID."
        };
        checked++;
        continue;
      }

      let allCommunities = [];
      let cursor = "";
      let pageCount = 0;
      let truncatedBySafetyLimit = false;
      do {
        if (callBudget < 1) break;
        callsAttempted++;
        callBudget--;
        const membershipPayload = await apiGet("/community/memberships", {
          user_id: user.id,
          count: 100,
          cursor
        });
        const page = membershipsFromPayload(membershipPayload);
        allCommunities.push(...page);
        cursor = membershipPayload?.next_cursor || membershipPayload?.data?.next_cursor || "";
        pageCount++;
        if (membershipPayload?.has_more === false || page.length === 0) cursor = "";
        if (pageCount >= 20 && cursor) {
          console.warn("Pagination safety limit reached for @" + candidate.handle + ".");
          truncatedBySafetyLimit = true;
          cursor = "";
        }
      } while (cursor);

      const communities = allCommunities
        .map(item => normaliseCommunity(item, user.id))
        .filter(Boolean)
        .filter((item, index, list) => list.findIndex(other => other.id === item.id) === index);

      previous.accounts[candidate.handle.toLowerCase()] = {
        handle: user.username || candidate.handle,
        user: {
          id: String(user.id),
          username: user.username || candidate.handle,
          name: user.name || "",
          followersCount: Number(user.followers_count || 0),
          profileUrl: "https://x.com/" + (user.username || candidate.handle)
        },
        projects: mergeProjects(existing?.projects, candidate.projects),
        checkedAt: new Date().toISOString(),
        status: cursor || truncatedBySafetyLimit ? "partial" : "checked",
        communityPages: pageCount,
        communities
      };
      checked++;
      console.log("@" + candidate.handle + ": " + communities.length + " Communities found.");
      await new Promise(resolve => setTimeout(resolve, 180));
    } catch (error) {
      failed++;
      console.warn("@" + candidate.handle + ": " + error.message);
      if (error.status === 401) throw new Error("TwitterAPIs rejected the key. Check the TWITTERAPIS_KEY repository secret.");
      if (error.status === 402) {
        callBudget = 0;
        console.warn("Provider reports insufficient credits. Stopping safely.");
        break;
      }
      if (error.status === 429) {
        callBudget = 0;
        console.warn("Provider rate limit reached. Stopping safely.");
        break;
      }
      previous.accounts[candidate.handle.toLowerCase()] = {
        ...(existing || {}),
        handle: candidate.handle,
        projects: mergeProjects(existing?.projects, candidate.projects),
        checkedAt: new Date().toISOString(),
        status: "lookup_error",
        communities: existing?.communities || [],
        error: error.message
      };
      if (callBudget < 2) break;
    }
  }

  previous.version = 1;
  previous.updatedAt = new Date().toISOString();
  previous.lastRun = {
    discoveredProfiles: candidates.length,
    newlyCheckedProfiles: checked,
    cachedProfilesSkipped: skippedCached,
    failedProfiles: failed,
    attemptedApiCalls: callsAttempted,
    startingCredits: remainingCredits,
    spendCeiling: usableBudget
  };

  await fs.writeFile(OUTPUT, JSON.stringify(previous, null, 2) + "\n");
  const totalAccounts = Object.keys(previous.accounts).length;
  const totalCommunities = Object.values(previous.accounts).reduce((sum, item) => sum + (item.communities?.length || 0), 0);
  console.log("Saved " + totalAccounts + " profiles and " + totalCommunities + " Community memberships to " + OUTPUT + ".");
  console.log("Newly checked: " + checked + "; cached: " + skippedCached + "; errors: " + failed + "; attempted reads: " + callsAttempted + ".");
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
