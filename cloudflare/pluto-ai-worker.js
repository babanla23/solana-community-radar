/**
 * PLUTO AI background quote observer.
 * Runs on Cloudflare Cron, independent of any browser tab or device.
 * Paper/research only: no signer, wallet, swap transaction or broadcast.
 */
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MAX_DURATION_MS = 20 * 60_000;
const MAX_SAMPLES = 20;
const MIN_INTERVAL_MS = 60_000;
const MAX_USD_SIZE = 1000;
const ALLOWED_ORIGIN = "https://babanla23.github.io";
let jwksCache = null;
let jwksFetchedAt = 0;

function json(data, status = 200, origin = ALLOWED_ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    }
  });
}

function decodeBase64Url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

async function accessIdentity(request, env) {
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!assertion || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const parts = assertion.split(".");
  if (parts.length !== 3) return null;
  let header, claims;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  } catch { return null; }
  const issuer = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, "");
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== "RS256" || claims.iss !== issuer || !claims.sub ||
      !claims.email || !Number.isFinite(claims.exp) || claims.exp <= now ||
      (claims.nbf && claims.nbf > now)) return null;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  const allowed = String(env.PLUTO_ALLOWED_EMAILS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(String(claims.email).toLowerCase())) return null;

  if (!jwksCache || Date.now() - jwksFetchedAt > 60 * 60_000) {
    const response = await fetch(issuer + "/cdn-cgi/access/certs", { cf: { cacheTtl: 3600 } });
    if (!response.ok) return null;
    jwksCache = await response.json();
    jwksFetchedAt = Date.now();
  }
  const jwk = (jwksCache.keys || []).find(key => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) return null;
  try {
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1])
    );
    return valid ? { email: String(claims.email).toLowerCase(), sub: claims.sub } : null;
  } catch { return null; }
}

function validMint(value) {
  return typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
}

function rawAmount(usd, price, decimals) {
  const amount = Math.floor((usd / price) * (10 ** decimals));
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Calculated token amount is outside the safe supported range.");
  return String(amount);
}

async function jupiter(url, env) {
  const headers = { Accept: "application/json" };
  if (env.JUPITER_API_KEY) headers["x-api-key"] = env.JUPITER_API_KEY;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("Jupiter quote request failed (HTTP " + response.status + ").");
  return response.json();
}

async function takeSample(db, session, env, now) {
  const priceData = await jupiter("https://api.jup.ag/price/v3?ids=" + encodeURIComponent(session.mint), env);
  const meta = priceData && priceData[session.mint];
  const price = Number(meta && meta.usdPrice);
  const decimals = Number(meta && meta.decimals);
  if (!(price > 0) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error("Jupiter did not return a valid token USD price and decimals.");
  }
  const amount = rawAmount(Number(session.usd_size), price, decimals);
  const params = new URLSearchParams({
    inputMint: session.mint,
    outputMint: USDC,
    amount,
    slippageBps: "50",
    swapMode: "ExactIn"
  });
  const quote = await jupiter("https://api.jup.ag/swap/v2/order?" + params.toString(), env);
  if (!quote || quote.inputMint !== session.mint || quote.outputMint !== USDC ||
      String(quote.inAmount) !== amount || !quote.outAmount ||
      !Array.isArray(quote.routePlan) || !quote.routePlan.length) {
    throw new Error("Jupiter returned no valid exact-size sell route.");
  }
  const outputUsd = Number(quote.outUsdValue);
  const impact = Number(quote.priceImpact);
  if (!Number.isFinite(outputUsd) || outputUsd <= 0 || !Number.isFinite(impact)) {
    throw new Error("Jupiter quote is missing comparable USD output or price impact.");
  }
  await db.prepare(
    "INSERT INTO pluto_observations (session_id, sampled_at, mint, usd_size, token_price_usd, token_decimals, token_amount_raw, output_usd, price_impact) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(session.id, now, session.mint, session.usd_size, price, decimals, amount, outputUsd, impact).run();
  const count = Number(session.sample_count || 0) + 1;
  const status = count >= MAX_SAMPLES || now >= session.ends_at ? "completed" : "active";
  await db.prepare(
    "UPDATE pluto_observation_sessions SET sample_count = ?, last_sample_at = ?, last_error = NULL, status = ?, updated_at = ? WHERE id = ?"
  ).bind(count, now, status, now, session.id).run();
}

async function scheduledHandler(env) {
  if (!env.PLUTO_DB || !env.JUPITER_API_KEY) return;
  const now = Date.now();
  const { results = [] } = await env.PLUTO_DB.prepare(
    "SELECT * FROM pluto_observation_sessions WHERE status = 'active' AND ends_at > ? AND sample_count < ? AND (last_sample_at IS NULL OR last_sample_at <= ?) ORDER BY created_at ASC LIMIT 10"
  ).bind(now, MAX_SAMPLES, now - MIN_INTERVAL_MS).all();
  for (const session of results) {
    // Atomic claim prevents overlapping cron invocations from double-sampling.
    const claim = await env.PLUTO_DB.prepare(
      "UPDATE pluto_observation_sessions SET last_sample_at = ?, updated_at = ? WHERE id = ? AND status = 'active' AND (last_sample_at IS NULL OR last_sample_at <= ?)"
    ).bind(now, now, session.id, now - MIN_INTERVAL_MS).run();
    if (!claim.meta || claim.meta.changes !== 1) continue;
    try {
      await takeSample(env.PLUTO_DB, session, env, now);
    } catch (error) {
      await env.PLUTO_DB.prepare(
        "UPDATE pluto_observation_sessions SET last_error = ?, updated_at = ? WHERE id = ? AND status = 'active'"
      ).bind(String(error && error.message || "Quote sample failed").slice(0, 300), now, session.id).run();
    }
  }
  await env.PLUTO_DB.prepare(
    "UPDATE pluto_observation_sessions SET status = 'completed', updated_at = ? WHERE status = 'active' AND (ends_at <= ? OR sample_count >= ?)"
  ).bind(now, now, MAX_SAMPLES).run();
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || ALLOWED_ORIGIN;
    if (origin !== ALLOWED_ORIGIN) return new Response("Origin not allowed", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin"
      }
    });
    if (!env.PLUTO_DB) return json({ error: "PLUTO background database is not configured." }, 503, origin);
    const identity = await accessIdentity(request, env);
    if (!identity) return json({ error: "Sign in through the protected PLUTO Cloudflare Access application." }, 401, origin);
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname.endsWith("/api/status")) {
      const { results = [] } = await env.PLUTO_DB.prepare(
        "SELECT id, mint, usd_size, status, started_at, ends_at, sample_count, last_sample_at, last_error FROM pluto_observation_sessions WHERE owner_email = ? ORDER BY created_at DESC LIMIT 10"
      ).bind(identity.email).all();
      return json({ sessions: results }, 200, origin);
    }
    if (request.method === "GET" && url.pathname.endsWith("/api/observations")) {
      const sessionId = String(url.searchParams.get("sessionId") || "");
      if (!sessionId) return json({ error: "Missing observation session ID." }, 400, origin);
      const { results = [] } = await env.PLUTO_DB.prepare(
        "SELECT sampled_at, mint, usd_size, token_price_usd, token_decimals, token_amount_raw, output_usd, price_impact FROM pluto_observations WHERE session_id = ? AND session_id IN (SELECT id FROM pluto_observation_sessions WHERE owner_email = ?) ORDER BY sampled_at ASC LIMIT 20"
      ).bind(sessionId, identity.email).all();
      return json({ observations: results }, 200, origin);
    }
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, origin);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400, origin); }
    const now = Date.now();
    if (url.pathname.endsWith("/api/observe/start")) {
      const mint = String(body.mint || "");
      const usd = Number(body.usdSize);
      if (!validMint(mint) || !Number.isFinite(usd) || usd < 1 || usd > MAX_USD_SIZE) {
        return json({ error: "Choose a valid Solana mint and a USD observation size from $1 to $1,000." }, 400, origin);
      }
      if (!env.JUPITER_API_KEY) return json({ error: "Jupiter API key is not configured as a Worker secret." }, 503, origin);
      const active = await env.PLUTO_DB.prepare(
        "SELECT COUNT(*) AS count FROM pluto_observation_sessions WHERE owner_email = ? AND status = 'active'"
      ).bind(identity.email).first();
      if (Number(active && active.count || 0) >= 3) return json({ error: "Maximum of three concurrent observation sessions." }, 429, origin);
      const id = crypto.randomUUID();
      await env.PLUTO_DB.prepare(
        "INSERT INTO pluto_observation_sessions (id, owner_email, mint, usd_size, status, started_at, ends_at, sample_count, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, 0, ?, ?)"
      ).bind(id, identity.email, mint, usd, now, now + MAX_DURATION_MS, now, now).run();
      return json({ ok: true, id, message: "Background observation started. It runs on Cloudflare even when your browser is closed." }, 201, origin);
    }
    if (url.pathname.endsWith("/api/observe/stop")) {
      const id = String(body.id || "");
      if (!id) return json({ error: "Missing observation session ID." }, 400, origin);
      const result = await env.PLUTO_DB.prepare(
        "UPDATE pluto_observation_sessions SET status = 'stopped', updated_at = ? WHERE id = ? AND owner_email = ? AND status = 'active'"
      ).bind(now, id, identity.email).run();
      return json({ ok: Boolean(result.meta && result.meta.changes === 1) }, 200, origin);
    }
    return json({ error: "Unknown endpoint." }, 404, origin);
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(scheduledHandler(env));
  }
};
