import fs from "node:fs/promises";

const API = "https://api.twitterapis.com";
const KEY = (process.env.TWITTERAPIS_KEY || "").trim().replace(/^Bearer\s+/i, "");
const OUTPUT = "x-radar-data.json";
const PRICE_PER_CALL = 0.0008;
const PRESERVE_BALANCE = 0.05;
const SEARCH = {
  id: "solana",
  label: "Solana conversation",
  query: "solana lang:en -is:retweet"
};

if (!KEY) throw new Error("Missing TWITTERAPIS_KEY GitHub Actions secret.");
if (/[\r\n]/.test(KEY)) throw new Error("TWITTERAPIS_KEY contains a line break. Update it in GitHub Secrets; never paste it into chat.");

async function request(path, params = {}) {
  const url = new URL(path, API);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetch(url, {
    headers: { authorization: "Bearer " + KEY, accept: "application/json" },
    signal: AbortSignal.timeout(20000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || body.error || ("TwitterAPIs HTTP " + response.status));
    error.status = response.status;
    throw error;
  }
  return body;
}

async function checkProviderHealth() {
  // Public health probe: no API key and no billed read.
  const response = await fetch(API + "/health", {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10000)
  });
  const health = await response.json().catch(() => null);
  if (!response.ok || !health || typeof health !== "object") {
    throw new Error("TwitterAPIs health check failed (HTTP " + response.status + "). No paid search was attempted.");
  }
  if (String(health.reads || "").toLowerCase() === "degraded") {
    throw new Error("TwitterAPIs reports degraded read capacity. No paid search was attempted; try again later.");
  }
  console.log("Provider health check passed" + (health.reads ? " (reads: " + health.reads + ")" : "") + ".");
}

function normaliseTweet(tweet) {
  const id = String(tweet.id || tweet.rest_id || "");
  const author = tweet.author || tweet.user || {};
  const username = author.username || author.screen_name || author.userName || "";
  return {
    id,
    searchId: SEARCH.id,
    searchLabel: SEARCH.label,
    text: String(tweet.text || tweet.full_text || ""),
    url: tweet.url || (id && username ? "https://x.com/" + encodeURIComponent(username) + "/status/" + id : ""),
    createdAt: tweet.created_at || tweet.createdAt || null,
    author: {
      username,
      name: author.name || author.display_name || author.displayName || username,
      followers: Number(author.followers_count || author.followersCount || 0),
      verified: Boolean(author.verified || author.is_blue_verified)
    },
    metrics: {
      likes: Number(tweet.favorite_count || tweet.likeCount || tweet.favoriteCount || 0),
      reposts: Number(tweet.retweet_count || tweet.retweetCount || 0),
      replies: Number(tweet.reply_count || tweet.replyCount || 0),
      quotes: Number(tweet.quote_count || tweet.quoteCount || 0),
      views: Number(tweet.view_count || tweet.viewCount || 0)
    }
  };
}

async function main() {
  // Stop early during provider read-capacity incidents; this probe is free.
  await checkProviderHealth();

  // Check the current balance before any paid request.
  const balance = await request("/account/me");
  const startingCredits = Number(balance.credits_remaining || 0);
  const requiredBalance = PRESERVE_BALANCE + PRICE_PER_CALL;
  console.log("Starting credits: $" + startingCredits.toFixed(4));
  console.log("One-search maximum planned charge: $" + PRICE_PER_CALL.toFixed(4));
  console.log("Protected balance: $" + PRESERVE_BALANCE.toFixed(2));

  if (startingCredits + 1e-9 < requiredBalance) {
    throw new Error("Safety stop: balance is below $" + requiredBalance.toFixed(4) + ". No paid search was made.");
  }

  // Exactly one search request. No retry, no pagination, no scheduled polling.
  const payload = await request("/twitter/tweet/advanced_search", {
    query: SEARCH.query,
    product: "Latest",
    compact: "1"
  });

  const rawTweets = Array.isArray(payload.tweets) ? payload.tweets : [];
  const tweets = rawTweets.map(normaliseTweet).filter(tweet => tweet.id && tweet.text);
  const output = {
    version: 1,
    provider: "TwitterAPIs",
    updatedAt: new Date().toISOString(),
    testMode: true,
    callsMade: 1,
    maximumCalls: 1,
    retriesUsed: 0,
    estimatedMaximumSpendUsd: PRICE_PER_CALL,
    startingCredits,
    preservedBalanceUsd: PRESERVE_BALANCE,
    totalUniqueTweets: tweets.length,
    searches: [{
      id: SEARCH.id,
      label: SEARCH.label,
      query: SEARCH.query,
      returned: rawTweets.length,
      tweets
    }],
    tweets
  };
  await fs.writeFile(OUTPUT, JSON.stringify(output, null, 2) + "\n");
  console.log("Published snapshot prepared: " + tweets.length + " posts. One request only; no retry or pagination.");
}

main().catch(error => {
  console.error("X Radar test stopped: " + (error.message || error));
  process.exit(1);
});
