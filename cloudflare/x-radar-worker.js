/**
 * Community Radar — FROM PLUTO
 * Cloudflare Worker: live, user-triggered X search via TwitterAPI.io.
 *
 * Required Worker secret: TWITTERAPI_IO_KEY
 * No cron trigger. Requests are made only when the frontend submits a search.
 */
const ALLOWED_ORIGIN = "https://babanla23.github.io";
const API_URL = "https://api.twitterapi.io/twitter/tweet/advanced_search";
const MAX_RESULTS = 200;
const PAGE_SIZE = 20;
const MAX_PAGES = 10;
const PROFILE_BATCH_SIZE = 100;
const REQUEST_TIMEOUT_MS = 25000;

// Best-effort per-isolate throttle. Configure a Cloudflare rate-limiting rule
// as an additional account-level safeguard before making the endpoint public.
const recentRequests = new Map();
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 4;

const recentVisitorAlerts = new Map();

function cleanText(value, max = 100) {
  return String(value || "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

async function sendVisitorAlert(request, env, origin) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return json({ error: "Visitor alerts are not configured." }, 503, origin);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid visitor event." }, 400, origin); }
  const type = body && body.type;
  if (type !== "page_view" && type !== "click") return json({ error: "Unsupported visitor event." }, 400, origin);
  const page = cleanText(body.page, 80);
  const action = type === "click" ? cleanText(body.action, 80) : "";
  if (!page || (type === "click" && !action)) return json({ error: "Missing event details." }, 400, origin);

  const ip = request.headers.get("CF-Connecting-IP") || "Unavailable";
  const now = Date.now();
  const throttleKey = type + ":" + ip + ":" + page + (type === "click" ? ":" + action : "");
  const cooldown = type === "page_view" ? 10 * 60_000 : 60_000;
  if (now - (recentVisitorAlerts.get(throttleKey) || 0) < cooldown) return json({ ok: true, throttled: true }, 202, origin);
  recentVisitorAlerts.set(throttleKey, now);

  const geo = request.cf || {};
  const location = [geo.city, geo.region, geo.country].filter(Boolean).join(", ") || "Unavailable";
  const network = geo.asOrganization || (geo.asn ? "AS" + geo.asn : "Unavailable");
  const userAgent = cleanText(request.headers.get("User-Agent"), 220) || "Unavailable";
  let referrer = "Direct / unavailable";
  try { const rawReferrer = request.headers.get("Referer"); if (rawReferrer) referrer = new URL(rawReferrer).hostname; } catch {}

  const lines = [
    "PLUTO · Community Radar visitor alert",
    "Event: " + (type === "page_view" ? "Page visit" : "Button/link click"),
    "Page: " + page,
    ...(action ? ["Action: " + action] : []),
    "IP: " + ip,
    "Approx. location: " + location,
    "Network: " + network,
    "Referrer: " + referrer,
    "Browser/device: " + userAgent,
    "Time: " + new Date(now).toISOString()
  ];
  try {
    const telegram = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: lines.join("\n"), disable_web_page_preview: true })
    });
    if (!telegram.ok) { recentVisitorAlerts.delete(throttleKey); return json({ error: "Telegram could not deliver the visitor alert." }, 502, origin); }
    return json({ ok: true }, 200, origin);
  } catch {
    recentVisitorAlerts.delete(throttleKey);
    return json({ error: "Visitor alert delivery failed." }, 502, origin);
  }
}


function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function normalizeTweet(t) {
  const author = t.author || {};
  const id = String(t.id || t.tweetId || "");
  const username = String(author.userName || author.username || author.screen_name || t.username || "");
  const metrics = {
    likes: Number(t.likeCount ?? t.favorite_count ?? t.metrics?.likes ?? 0),
    reposts: Number(t.retweetCount ?? t.repost_count ?? t.metrics?.reposts ?? 0),
    replies: Number(t.replyCount ?? t.reply_count ?? t.metrics?.replies ?? 0),
    quotes: Number(t.quoteCount ?? t.metrics?.quotes ?? 0),
    views: Number(t.viewCount ?? t.views ?? t.metrics?.views ?? 0)
  };
  return {
    id,
    text: String(t.text || t.full_text || ""),
    url: String(t.url || (username && id ? `https://x.com/${username}/status/${id}` : "")),
    createdAt: String(t.createdAt || t.created_at || ""),
    author: {
      userId: String(author.id || author.userId || author.id_str || author.rest_id || author.user_id || t.authorId || t.author_id || ""),
      canDm: typeof author.canDm === "boolean" ? author.canDm : (typeof author.can_dm === "boolean" ? author.can_dm : null),
      username,
      name: String(author.name || author.displayName || username || "Unknown"),
      followers: Number(author.followers ?? author.followersCount ?? 0),
      verified: Boolean(author.isBlueVerified || author.isVerified || author.verified)
    },
    metrics
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (origin && origin !== ALLOWED_ORIGIN) {
      return new Response("Origin not allowed", { status: 403 });
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") {
      return json({ error: "Use POST to submit an X search." }, 405, origin);
    }

    const requestUrl = new URL(request.url);
    if (requestUrl.pathname.endsWith("/visit")) {
      return sendVisitorAlert(request, env, origin);
    }

    // Owner-only collection trigger. The browser never receives the GitHub token.
    if (requestUrl.pathname.endsWith("/collect")) {
      const supplied = request.headers.get("Authorization") || "";
      if (!env.RADAR_ADMIN_TOKEN || supplied !== "Bearer " + env.RADAR_ADMIN_TOKEN) {
        return json({ error: "Not authorized to start a collection." }, 401, origin);
      }
      if (!env.GITHUB_ACTIONS_TOKEN) {
        return json({ error: "Collection service is not configured yet." }, 503, origin);
      }
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const now = Date.now();
      const recent = (recentRequests.get("collect:" + clientIp) || []).filter(ts => now - ts < 5 * 60_000);
      if (recent.length >= 1) {
        return json({ error: "A collection was recently requested. Please wait five minutes." }, 429, origin);
      }
      recent.push(now);
      recentRequests.set("collect:" + clientIp, recent);
      try {
        const dispatch = await fetch("https://api.github.com/repos/babanla23/solana-community-radar/actions/workflows/x-radar-twitterapiio.yml/dispatches", {
          method: "POST",
          headers: {
            "Accept": "application/vnd.github+json",
            "Authorization": "Bearer " + env.GITHUB_ACTIONS_TOKEN,
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "PLUTO-Community-Radar"
          },
          body: JSON.stringify({ ref: "main" })
        });
        if (dispatch.status !== 204) {
          const detail = (await dispatch.text()).slice(0, 300);
          return json({ error: "GitHub could not start the collection workflow.", detail, status: dispatch.status }, 502, origin);
        }
        return json({ ok: true, message: "Collection started. The latest posts will appear after GitHub finishes publishing the snapshot." }, 202, origin);
      } catch {
        return json({ error: "Could not contact the collection service. Try again later." }, 502, origin);
      }
    }

    if (!env.TWITTERAPI_IO_KEY) {
      return json({ error: "The TwitterAPI.io secret is not configured on this Worker." }, 503, origin);
    }

    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const now = Date.now();
    const previous = (recentRequests.get(clientIp) || []).filter(ts => now - ts < WINDOW_MS);
    if (previous.length >= MAX_REQUESTS_PER_WINDOW) {
      return json({ error: "Search limit reached. Please wait a minute before searching again." }, 429, origin);
    }
    previous.push(now);
    recentRequests.set(clientIp, previous);

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON request." }, 400, origin);
    }

    const query = typeof body.query === "string" ? body.query.trim() : "";
    const requestedLimit = Number(body.limit || MAX_RESULTS);
    const limit = Math.min(MAX_RESULTS, Math.max(1, Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 100));

    if (!query || query.length > 400) {
      return json({ error: "Enter a search query between 1 and 400 characters." }, 400, origin);
    }

    const tweets = [];
    const seen = new Set();
    let cursor = "";
    let pagesFetched = 0;
    let providerWarning = "";

    try {
      while (tweets.length < limit && pagesFetched < MAX_PAGES) {
        // Avoid sending paginated requests in a rapid burst to the provider.
        if (pagesFetched > 0) await new Promise(resolve => setTimeout(resolve, 1200));
        const params = new URLSearchParams({ query, queryType: "Latest" });
        if (cursor) params.set("cursor", cursor);

        const upstream = await fetch(`${API_URL}?${params.toString()}`, {
          method: "GET",
          headers: { "X-API-Key": env.TWITTERAPI_IO_KEY, "Accept": "application/json" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });

        if (!upstream.ok) {
          const detail = (await upstream.text()).slice(0, 400);
          if (upstream.status === 429 && tweets.length > 0) {
            // Keep useful results from earlier pages instead of discarding them.
            providerWarning = "TwitterAPI.io rate-limited a later page, so these are partial results. Wait briefly before searching again.";
            break;
          }
          return json({
            error: upstream.status === 429
              ? "TwitterAPI.io rejected the first search request with a rate limit."
              : `X search provider returned an error (${upstream.status}).`,
            providerStatus: upstream.status,
            providerDetail: detail,
            retryAfter: upstream.headers.get("Retry-After") || ""
          }, upstream.status === 429 ? 429 : 502, origin);
        }

        const page = await upstream.json();
        pagesFetched += 1;
        const pageTweets = Array.isArray(page.tweets) ? page.tweets : [];
        for (const raw of pageTweets) {
          const tweet = normalizeTweet(raw);
          if (tweet.id && !seen.has(tweet.id)) {
            seen.add(tweet.id);
            tweets.push(tweet);
            if (tweets.length >= limit) break;
          }
        }

        if (!page.has_next_page || !page.next_cursor || pageTweets.length === 0) break;
        cursor = String(page.next_cursor);
      }

      // Enrich author IDs in batches so the UI can filter for active profiles
      // and the provider's canDm signal without one request per person.
      const authorIds = Array.from(new Set(
        tweets.map(tweet => tweet.author?.userId).filter(Boolean)
      )).slice(0, MAX_RESULTS);
      const profilesById = new Map();
      let profileCheckComplete = true;
      let profileWarning = "";
      let profileLookupMessage = "";
      if (authorIds.length === 0) {
        profileCheckComplete = false;
        profileWarning = "The search returned posts but no usable author IDs, so DM eligibility could not be checked.";
      }

      for (let start = 0; start < authorIds.length; start += PROFILE_BATCH_SIZE) {
        if (start > 0) await new Promise(resolve => setTimeout(resolve, 1200));
        const batchIds = authorIds.slice(start, start + PROFILE_BATCH_SIZE);
        const profileUrl = new URL("https://api.twitterapi.io/twitter/user/batch_info_by_ids");
        profileUrl.searchParams.set("userIds", batchIds.join(","));
        try {
          const profileResponse = await fetch(profileUrl.toString(), {
            method: "GET",
            headers: { "X-API-Key": env.TWITTERAPI_IO_KEY, "Accept": "application/json" },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
          });
          if (!profileResponse.ok) {
            profileCheckComplete = false;
            profileWarning = "Some profile checks could not be completed (" + profileResponse.status + "). Only profiles with confirmed DM eligibility are shown.";
            break;
          }
          const profileBody = await profileResponse.json();
          const profileRows = Array.isArray(profileBody.users)
            ? profileBody.users
            : (Array.isArray(profileBody.data?.users) ? profileBody.data.users : []);
          if ((profileBody.status && profileBody.status !== "success") || !profileRows.length) {
            profileCheckComplete = false;
            profileLookupMessage = cleanText(profileBody.msg || profileBody.message || "", 180);
            profileWarning = "The profile lookup returned no usable profiles for " + authorIds.length + " post authors. " + (profileLookupMessage || "DM eligibility could not be checked.");
            break;
          }
          for (const user of profileRows) {
            const id = String(user.id || user.userId || user.rest_id || "");
            if (!id) continue;
            profilesById.set(id, {
              userId: id,
              username: String(user.userName || user.username || user.screen_name || ""),
              name: String(user.name || user.userName || user.username || "Unknown"),
              followers: Number(user.followers || 0),
              following: Number(user.following || 0),
              statusesCount: Number(user.statusesCount || 0),
              accountCreatedAt: String(user.createdAt || ""),
              canDm: typeof user.canDm === "boolean" ? user.canDm : (typeof user.can_dm === "boolean" ? user.can_dm : null),
              isAutomated: typeof user.isAutomated === "boolean" ? user.isAutomated : null,
              unavailable: Boolean(user.unavailable),
              protected: Boolean(user.protected),
              verified: Boolean(user.isBlueVerified || user.isVerified)
            });
          }
        } catch {
          profileCheckComplete = false;
          profileWarning = "Profile eligibility could not be checked. Only profiles with confirmed DM eligibility are shown.";
          break;
        }
      }

      // If profile rows are absent but the search author's embedded profile explicitly
      // carries canDm, retain that positive signal. Never infer DM eligibility from null.
      for (const tweet of tweets) {
        const author = tweet.author || {};
        if (!author.userId || profilesById.has(author.userId) || author.canDm !== true) continue;
        profilesById.set(author.userId, {
          userId: author.userId,
          username: author.username,
          name: author.name,
          followers: Number(author.followers || 0),
          following: 0,
          statusesCount: 0,
          accountCreatedAt: "",
          canDm: true,
          isAutomated: null,
          unavailable: false,
          protected: false,
          verified: Boolean(author.verified)
        });
      }
      const profileList = Array.from(profilesById.values());
      const profileCanDmTrue = profileList.filter(profile => profile.canDm === true).length;
      const profileCanDmFalse = profileList.filter(profile => profile.canDm === false).length;
      const profileCanDmUnknown = profileList.filter(profile => profile.canDm === null).length;
      if (authorIds.length > 0 && profileList.length === 0 && !profileWarning) {
        profileCheckComplete = false;
        profileWarning = "No profiles could be matched to the search authors. The provider's ID fields may have changed.";
      }

      return json({
        query,
        count: tweets.length,
        limit,
        pagesFetched,
        warning: providerWarning,
        profileCheckComplete,
        profileWarning,
        authorIdsFound: authorIds.length,
        profilesReturned: profileList.length,
        profileCanDmTrue,
        profileCanDmFalse,
        profileCanDmUnknown,
        profiles: profileList,
        hasMore: tweets.length >= limit,
        provider: "TwitterAPI.io",
        tweets
      }, 200, origin);
    } catch (error) {
      const message = error?.name === "TimeoutError"
        ? "The X search request timed out. Try again."
        : "Unable to complete the X search. Please try again.";
      return json({ error: message }, 502, origin);
    }
  }
};
