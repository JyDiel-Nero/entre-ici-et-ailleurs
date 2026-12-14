/* ════════════════════════════════════════════════════════════════
   LIKE-POST — Cloudflare Pages Function
   POST /api/like-post { slug, action: 'like'|'unlike' }
   Anti-spam : 1 like par visiteur et par article.
   L'adresse IP n'est plus stockée en clair : seule une empreinte SHA-256
   (salée par la variable d'environnement LIKES_SALT si elle existe) est gardée.
   Les anciennes IP en clair sont converties en empreinte au premier passage.
   Stockage : Cloudflare KV
   ════════════════════════════════════════════════════════════════ */

async function ipHash(ip, salt) {
  const data = new TextEncoder().encode((salt || "eia-likes") + "|" + ip);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return "h:" + Array.from(new Uint8Array(buf)).map(function(b) { return b.toString(16).padStart(2, "0"); }).join("").slice(0, 32);
}

export async function onRequestPost(context) {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json",
  };

  try {
    const body = await context.request.json();
    const { slug, action } = body;

    if (!slug || (action !== "like" && action !== "unlike")) {
      return new Response(JSON.stringify({ error: "Slug ou action invalide" }), { status: 400, headers });
    }

    /* IP pour anti-spam */
    const ip = context.request.headers.get("CF-Connecting-IP") || "unknown";
    const hid = await ipHash(ip, context.env.LIKES_SALT);

    const kv = context.env.EIA_KV;
    const key = `likes:${slug}`;

    let data = { count: 0, ips: [] };
    try {
      const raw = await kv.get(key);
      if (raw) data = JSON.parse(raw);
    } catch (_) {}

    if (!Array.isArray(data.ips)) data.ips = [];
    /* Migration : l'IP en clair éventuellement présente est remplacée par son empreinte */
    const rawIdx = data.ips.indexOf(ip);
    if (rawIdx !== -1) data.ips[rawIdx] = hid;
    const alreadyLiked = data.ips.indexOf(hid) !== -1;

    if (action === "like" && !alreadyLiked) {
      data.count = (data.count || 0) + 1;
      data.ips.push(hid);
    } else if (action === "unlike" && alreadyLiked) {
      data.count = Math.max(0, (data.count || 0) - 1);
      data.ips = data.ips.filter(function(x) { return x !== hid; });
    }

    await kv.put(key, JSON.stringify(data));

    return new Response(JSON.stringify({ slug, count: data.count }), { status: 200, headers });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Erreur serveur" }), { status: 500, headers });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
  });
}
