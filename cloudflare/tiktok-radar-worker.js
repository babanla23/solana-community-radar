/**
 * TikTok Radar by PLUTO — Cloudflare Worker
 * Required secret: HASDATA_API_KEY
 * Public TikTok search runs only on explicit user submission.
 */
const ALLOWED_ORIGIN = "https://babanla23.github.io";
const BASE = "https://api.hasdata.com/scrape/tiktok";
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 8;
const recent = new Map();
function cors(origin){return {"Access-Control-Allow-Origin":origin||ALLOWED_ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"86400","Vary":"Origin"};}
function json(data,status,origin){return new Response(JSON.stringify(data),{status,headers:{...cors(origin),"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});}
function clean(v,n=180){return String(v||"").replace(/[\r\n\t]+/g," ").trim().slice(0,n);}
export default {async fetch(request,env){
 const origin=request.headers.get("Origin")||"";
 if(origin&&origin!==ALLOWED_ORIGIN)return new Response("Origin not allowed",{status:403});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors(origin)});
 if(request.method!=="POST")return json({error:"Use POST to search TikTok."},405,origin);
 if(!env.HASDATA_API_KEY)return json({error:"TikTok search is not configured yet. Add HASDATA_API_KEY to this Worker’s secrets."},503,origin);
 const ip=request.headers.get("CF-Connecting-IP")||"unknown",now=Date.now();
 const recentForIp=(recent.get(ip)||[]).filter(t=>now-t<WINDOW_MS);
 if(recentForIp.length>=MAX_PER_WINDOW)return json({error:"Search limit reached for this connection. Please try again later."},429,origin);
 recentForIp.push(now);recent.set(ip,recentForIp);
 let body;try{body=await request.json();}catch{return json({error:"Invalid JSON request."},400,origin);}
 const mode=clean(body.mode,24),query=clean(body.query,180);
 if(!query)return json({error:"Enter a search term."},400,origin);
 const params=new URLSearchParams();
 params.set("keyword",query);
 if(body.nextPageToken)params.set("nextPageToken",clean(body.nextPageToken,500));
 if(mode==="creators")params.set("type","user");
 else if(mode!=="trending")params.set("type","video");
 // HasData's keyword search does not document a date filter or sorting parameter;
 // those controls are applied only where the endpoint supports them.
 const endpoint=mode==="trending"?"/discover":"/search";
 const url=BASE+endpoint+"?"+params.toString();
 try{
  const upstream=await fetch(url,{headers:{"x-api-key":env.HASDATA_API_KEY,"Content-Type":"application/json","Accept":"application/json"},signal:AbortSignal.timeout(25000)});
  const raw=await upstream.json().catch(()=>({}));
  if(!upstream.ok)return json({error:raw.message||raw.error||"TikTok provider request failed.",status:upstream.status},upstream.status===429?429:502,origin);
  const payload=raw.data&&typeof raw.data==="object"?raw.data:raw;
  const records=Array.isArray(payload)?payload:[];
  const videos=mode==="creators"?[]:(Array.isArray(payload.videos)?payload.videos:records);
  const users=mode==="creators"?(Array.isArray(payload.users)?payload.users:records):(Array.isArray(payload.users)?payload.users:[]);
  const pagination=payload.pagination||{hasMore:!!payload.hasMore,nextPageToken:payload.nextPageToken||null};
  const warning=mode==="trending"?"HasData Discover returns a topic-page sample, not a complete platform-wide trending ranking.":"HasData keyword search returns a sample of public results; results are not exhaustive.";
  return json({ok:true,provider:"HasData",mode,videos,users,pagination,count:videos.length||users.length,warning},200,origin);
 }catch(err){return json({error:err.name==="TimeoutError"?"TikTok provider timed out. Please retry.":"Could not contact TikTok provider."},502,origin);}
}};
