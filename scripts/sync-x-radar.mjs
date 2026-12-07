import fs from "node:fs/promises";

const API = "https://api.twitterapis.com";
const KEY = (process.env.TWITTERAPIS_KEY || "").trim().replace(/^Bearer\\s+/i, "").replace(/^"(.*)"$|^'(.*)'$/, (_, a, b) => a ?? b);
const OUTPUT = "x-radar-data.json";
const PRICE_PER_CALL = 0.0008;
const PRESERVE_BALANCE = 0.05;
const MAX_RETRIES_TOTAL = 1;
const FALLBACK_RETRY_DELAY_MS = 10000;
const MAX_RETRY_DELAY_MS = 300000;
const SEARCHES = [
  { id: "solana", label: "Solana conversation", query: "solana lang:en -is:retweet" },
  { id: "pump", label: "Pump.fun ecosystem", query: '("pump.fun" OR pumpfun OR pumpswap) lang:en -is:retweet' },
  { id: "meme", label: "Solana meme coins", query: '("solana meme" OR "solana memecoin") lang:en -is:retweet' }
];

if (!KEY) throw new Error("Missing TWITTERAPIS_KEY GitHub Actions secret.");
if ([...KEY].some(c => c.codePointAt(0) < 33 || c.codePointAt(0) > 126)) {
  throw new Error("TWITTERAPIS_KEY contains invalid characters. Replace it in GitHub Secrets; never paste it into chat.");
}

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
    error.retryAfter = response.headers.get('retry-after');
    throw error;
  }
  return body;
}

function normaliseTweet(tweet, search) {
  const id = String(tweet.id || tweet.rest_id || "");
  const author = tweet.author || tweet.user || {};
  const username = author.username || author.screen_name || "";
  const url = tweet.url || (id && username ? "https://x.com/" + encodeURIComponent(username) + "/status/" + id : "");
  return {
    id,
    searchId: search.id,
    searchLabel: search.label,
    text: String(tweet.text || tweet.full_text || ""),
    url,
    createdAt: tweet.created_at || tweet.createdAt || null,
    author: {
      username,
      name: author.name || author.display_name || username,
      followers: Number(author.followers_count || author.followersCount || 0),
      verified: Boolean(author.verified || author.is_blue_verified)
    },
    metrics: {
      likes: Number(tweet.favorite_count || tweet.likeCount || tweet.favoriteCount || 0),
      reposts: Number(tweet.retweet_count || tweet.retweetCount || tweet.retweet_count || 0),
      replies: Number(tweet.reply_count || tweet.replyCount || 0),
      quotes: Number(tweet.quote_count || tweet.quoteCount || 0),
      views: Number(tweet.view_count || tweet.viewCount || 0)
    }
  };
}

async function main() {
  // This balance lookup is free. No paid search is attempted unless the full
  // three-call test fits while preserving the existing $0.05 safety buffer.
  const balance = await request("/account/me");
  const startingCredits = Number(balance.credits_remaining || 0);
  const maximumSpend = (SEARCHES.length + MAX_RETRIES_TOTAL) * PRICE_PER_CALL;
  const availableAfterBuffer = Math.max(0, startingCredits - PRESERVE_BALANCE);
  console.log("Starting credits: $" + startingCredits.toFixed(4));
  console.log("Hard test ceiling: $" + maximumSpend.toFixed(4) + " across three searches plus at most one retry.");
  console.log("Required balance including preserved buffer: $" + (maximumSpend + PRESERVE_BALANCE).toFixed(4));

  if (availableAfterBuffer + 1e-9 < maximumSpend) {
    throw new Error("Safety stop: insufficient credits for all three calls while preserving $0.05. No paid searches were made.");
  }

  const results = [];
  let callsMade = 0;
  let retriesUsed = 0;
  for (const search of SEARCHES) {
    // Deliberately one page per query; never follow next_cursor in this test.
    const params = { query: search.query, product: "Latest", compact: "1" };
    let payload;
    try {
      callsMade++;
      payload = await request("/twitter/tweet/advanced_search", params);
    } catch (error) {
      const message = String(error.message || "");
      const transient = error.status === 429 || error.status === 503 ||
        /read capacity is temporarily unavailable|temporarily unavailable/i.test(message);
      if (!transient || retriesUsed >= MAX_RETRIES_TOTAL) throw error;
      let delayMs = FALLBACK_RETRY_DELAY_MS;
      if (error.retryAfter) {
        const seconds = Number(error.retryAfter);
        const parsed = Number.isFinite(seconds) ? seconds * 1000 : Math.max(0, Date.parse(error.retryAfter) - Date.now());
        if (Number.isFinite(parsed) && parsed > 0) delayMs = parsed;
      }
      if (delayMs > MAX_RETRY_DELAY_MS) throw new Error("Provider requested a retry delay longer than five minutes. Safety stop; no retry made.");
      retriesUsed++;
      console.log("Temporary provider capacity issue (HTTP " + (error.status || "unknown") + "). One bounded retry in " + Math.ceil(delayMs / 1000) + " seconds.");
      await new Promise(resolve => setTimeout(resolve, delayMs));
      callsMade++;
      payload = await request("/twitter/tweet/advanced_search", params);
    }
    const tweets = Array.isArray(payload.tweets) ? payload.tweets : [];
    results.push({
      id: search.id,
      label: search.label,
      query: search.query,
      returned: tweets.length,
      tweets: tweets.map(tweet => normaliseTweet(tweet, search)).filter(tweet => tweet.id && tweet.text)
    });
    console.log(search.label + ": " + tweets.length + " posts returned.");
  }

  const allTweets = new Map();
  for (const result of results) {
    for (const tweet of result.tweets) {
      const existing = allTweets.get(tweet.id);
      if (!existing) allTweets.set(tweet.id, tweet);
      else existing.searchLabel += " · " + result.label;
    }
  }

  const output = {
    version: 1,
    provider: "TwitterAPIs",
    updatedAt: new Date().toISOString(),
    testMode: true,
    callsMade,
    maximumCalls: 4,
    retriesUsed,
    estimatedMaximumSpendUsd: maximumSpend,
    startingCredits,
    preservedBalanceUsd: PRESERVE_BALANCE,
    totalUniqueTweets: allTweets.size,
    searches: results,
    tweets: [...allTweets.values()].sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0))
  };
  await fs.writeFile(OUTPUT, JSON.stringify(output, null, 2) + "\n");
  console.log("Saved " + output.totalUniqueTweets + " unique posts. Retry count: " + retriesUsed + ". No pagination or automatic repeat is enabled.");
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
