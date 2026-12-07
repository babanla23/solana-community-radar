import fs from "node:fs/promises";

const API = "https://api.twitterapi.io";
const KEY = (process.env.TWITTERAPI_IO_KEY || "").trim();
const OUTPUT = "x-radar-data.json";
const CREDITS_PER_TWEET = 15;
const MAX_TWEETS = 20;
const MAX_SEARCH_CREDITS = CREDITS_PER_TWEET * MAX_TWEETS;
const BALANCE_CHECK_CREDITS = 15; // Conservatively include the account-info request minimum.
const MAX_TOTAL_CREDITS = MAX_SEARCH_CREDITS + BALANCE_CHECK_CREDITS;
const PRESERVE_CREDITS = 300;
const SEARCH = {
  id: "solana",
  label: "Solana conversation",
  query: "solana lang:en -filter:retweets"
};

if (!KEY) throw new Error("Missing TWITTERAPI_IO_KEY GitHub Actions secret.");
if (/[\r\n]/.test(KEY)) throw new Error("TWITTERAPI_IO_KEY contains a line break. Update it in GitHub Secrets; never paste it into chat.");

async function request(path, params = {}) {
  const url = new URL(path, API);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetch(url, {
    headers: { "X-API-Key": KEY, accept: "application/json" },
    signal: AbortSignal.timeout(30000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || body.error || ("TwitterAPI.io HTTP " + response.status));
    error.status = response.status;
    throw error;
  }
  return body;
}

function normaliseTweet(tweet) {
  const id = String(tweet.id || "");
  const author = tweet.author || {};
  const username = author.userName || author.username || "";
  return {
    id,
    searchId: SEARCH.id,
    searchLabel: SEARCH.label,
    text: String(tweet.text || ""),
    url: tweet.url || (id && username ? "https://x.com/" + encodeURIComponent(username) + "/status/" + id : ""),
    createdAt: tweet.createdAt || tweet.created_at || null,
    author: {
      username,
      name: author.name || username,
      followers: Number(author.followers || 0),
      verified: Boolean(author.isBlueVerified || author.verified)
    },
    metrics: {
      likes: Number(tweet.likeCount || 0),
      reposts: Number(tweet.retweetCount || 0),
      replies: Number(tweet.replyCount || 0),
      quotes: Number(tweet.quoteCount || 0),
      views: Number(tweet.viewCount || 0)
    }
  };
}

async function main() {
  // Account balance check. No tweet search is made unless the full one-page cap
  // plus the protected reserve is available.
  const account = await request("/oapi/my/info");
    const rechargeCredits = Number(account.recharge_credits || 0);
  const bonusCredits = Number(account.total_bonus_credits || 0);
  const startingCredits = rechargeCredits + bonusCredits;
  console.log("Account credit fields: " + Object.entries(account).filter(([k]) => /credit/i.test(k)).map(([k, v]) => k + "=" + v).join(", "));
  const requiredCredits = MAX_TOTAL_CREDITS + PRESERVE_CREDITS;
  console.log("Starting credits: " + startingCredits);
  console.log("Maximum collection spend including balance check: " + MAX_TOTAL_CREDITS + " credits ($0.00315).");
  console.log("Protected reserve: " + PRESERVE_CREDITS + " credits ($0.0030).");

  if (!Number.isFinite(startingCredits) || startingCredits < requiredCredits) {
    throw new Error("Safety stop: need at least " + requiredCredits + " credits to protect the reserve. No tweet search was made.");
  }

  // Exactly one search page. No retries, pagination or scheduled paid polling.
  const payload = await request("/twitter/tweet/advanced_search", {
    query: SEARCH.query,
    queryType: "Latest"
  });

  const rawTweets = Array.isArray(payload.tweets) ? payload.tweets.slice(0, MAX_TWEETS) : [];
  const tweets = rawTweets.map(normaliseTweet).filter(tweet => tweet.id && tweet.text);
  const output = {
    version: 1,
    provider: "TwitterAPI.io",
    updatedAt: new Date().toISOString(),
    testMode: true,
    callsMade: 1,
    maximumCalls: 1,
    retriesUsed: 0,
    maximumTweets: MAX_TWEETS,
    estimatedMaximumSpendUsd: 0.00315,
    startingCredits,
    preservedCredits: PRESERVE_CREDITS,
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
  console.log("Prepared snapshot with " + tweets.length + " posts. One search page only.");
}

main().catch(error => {
  console.error("X Radar collection stopped: " + (error.message || error));
  process.exit(1);
});
