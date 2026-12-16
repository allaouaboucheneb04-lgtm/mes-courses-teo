// Cloudflare Worker (free plan + private KV binding PRINT_JOBS).
// Only authenticated Mes Courses Téo users can create short-lived jobs.
// A cryptographically random HTTPS URL is a temporary bearer capability.
const ORIGIN = "https://allaouaboucheneb04-lgtm.github.io";
const PROJECT = "taxi-budget-7b812";
const TTL = 600;
const MAX = 2 * 1024 * 1024;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Vary": "Origin" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, ...cors, "Content-Type": "application/json" } });

async function authenticated(request, env) {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9._-]+)$/)?.[1];
  if (!token || token.length > 8192 || !env.FIREBASE_WEB_API_KEY) return false;
  // Google validates the token; the audience check pins it to our own project.
  try {
    const claims = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (claims.aud !== PROJECT || claims.iss !== "https://securetoken.google.com/" + PROJECT || claims.exp <= Date.now() / 1000) return false;
    const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_WEB_API_KEY), {
      method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({idToken: token}),
    });
    if (!response.ok) return false;
    const result = await response.json();
    return !!result.users?.some(user => user.localId === claims.sub && !user.disabled);
  } catch { return false; }
}

async function readLimited(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/jobs" && request.method === "OPTIONS" && request.headers.get("Origin") === ORIGIN) {
        return new Response(null, {status: 204, headers: cors});
      }
      if (url.pathname === "/jobs" && request.method === "POST") {
        if (request.headers.get("Origin") !== ORIGIN || !(await authenticated(request, env))) return json({error:"Unauthorized"}, 401);
        if (request.headers.get("Content-Type") !== "image/png") return json({error:"PNG required"}, 415);
        const png = await readLimited(request);
        if (!png || png.length < 24 || ![137,80,78,71,13,10,26,10].every((byte,i) => png[i] === byte)) return json({error:"Invalid or oversized PNG"}, 400);
        const dimensions = new DataView(png.buffer);
        const width = dimensions.getUint32(16), height = dimensions.getUint32(20);
        if (![384,576].includes(width) || height < 1 || height > 12000) return json({error:"Invalid receipt size"}, 400);
        const id = crypto.randomUUID() + crypto.randomUUID().replace(/-/g,"");
        await env.PRINT_JOBS.put(id, png.buffer, {expirationTtl: TTL});
        return json({imageUrl: url.origin + "/print/" + id + ".png", expiresIn: TTL}, 201);
      }
      const match = /^\/print\/([a-f0-9-]{68})\.png$/.exec(url.pathname);
      if (request.method === "GET" && match) {
        const png = await env.PRINT_JOBS.get(match[1], {type:"arrayBuffer"});
        return png ? new Response(png, {headers: {...headers, "Content-Type":"image/png"}}) : new Response("Expired", {status:404, headers});
      }
      return new Response("Not found", {status:404, headers});
    } catch { return json({error:"Temporary print relay unavailable"}, 503); }
  }
};
