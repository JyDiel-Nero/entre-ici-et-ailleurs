/* ════════════════════════════════════════════════════════════════
   ADD-COMMENT — Cloudflare Pages Function
   POST /api/add-comment { slug, name, text, replyTo?, adminReply? }
   Stockage : Cloudflare KV (namespace EIA_KV)
   ════════════════════════════════════════════════════════════════ */

function stripTags(str) {
  return str.replace(/<[^>]*>/g, "").trim();
}

/* Compte autorisé à répondre « en tant qu'auteur » (même règle que /api/cms) */
const ALLOWED_LOGIN = "JyDiel-Nero";

/* Vérifie auprès de GitHub que le jeton appartient bien au compte de l'auteur.
   Avant cette vérification, n'importe quel en-tête « Bearer … » suffisait. */
async function isOwnerToken(authHeader) {
  const m = (authHeader || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  try {
    const res = await fetch("https://api.github.com/user", {
      headers: {
        "Authorization": "Bearer " + m[1].trim(),
        "Accept": "application/vnd.github+json",
        "User-Agent": "Horloger-CMS",
      },
    });
    if (!res.ok) return false;
    const u = await res.json();
    return !!(u && u.login && u.login.toLowerCase() === ALLOWED_LOGIN.toLowerCase());
  } catch (_) {
    return false;
  }
}

/* Empreinte de l'adresse IP (jamais stockée en clair) pour limiter la fréquence */
async function ipHash(ip, salt) {
  const data = new TextEncoder().encode((salt || "eia-comments") + "|" + ip);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map(function(b) { return b.toString(16).padStart(2, "0"); }).join("").slice(0, 32);
}

export async function onRequestPost(context) {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json",
  };

  try {
    const body = await context.request.json();
    const { slug, name, text, replyTo, adminReply, website } = body;

    /* Champ piège invisible : seul un robot le remplit. On fait semblant d'accepter. */
    if (website) {
      return new Response(JSON.stringify({ id: "x", name: stripTags(name || ""), text: stripTags(text || ""), date: new Date().toISOString(), approved: true, replyTo: null, isAdmin: false }), { status: 201, headers });
    }

    const cleanName = stripTags(name || "");
    const cleanText = stripTags(text || "");

    if (cleanName.length < 2) {
      return new Response(JSON.stringify({ error: "Le prénom doit contenir au moins 2 caractères." }), { status: 400, headers });
    }
    if (cleanText.length < 10) {
      return new Response(JSON.stringify({ error: "Le commentaire doit contenir au moins 10 caractères." }), { status: 400, headers });
    }
    if (cleanText.length > 500) {
      return new Response(JSON.stringify({ error: "Le commentaire ne doit pas dépasser 500 caractères." }), { status: 400, headers });
    }
    if (!slug) {
      return new Response(JSON.stringify({ error: "Slug requis." }), { status: 400, headers });
    }

    /* Vérification de l'auteur : le jeton doit appartenir au compte ALLOWED_LOGIN */
    let isAdmin = false;
    if (adminReply) {
      isAdmin = await isOwnerToken(context.request.headers.get("Authorization"));
      if (!isAdmin) {
        return new Response(JSON.stringify({ error: "Session d'auteur expirée : reconnectez-vous à L'Horloger, puis réessayez." }), { status: 403, headers });
      }
    }

    const kv = context.env.EIA_KV;

    /* Limite : un commentaire par minute et par visiteur (l'auteur n'est pas limité) */
    if (!isAdmin) {
      try {
        const ip = context.request.headers.get("CF-Connecting-IP") || "unknown";
        const rlKey = "rl:comment:" + (await ipHash(ip, context.env.LIKES_SALT));
        if (await kv.get(rlKey)) {
          return new Response(JSON.stringify({ error: "Merci de patienter une minute avant un nouveau commentaire." }), { status: 429, headers });
        }
        await kv.put(rlKey, "1", { expirationTtl: 60 });
      } catch (_) {}
    }
    const key = `comments:${slug}`;

    let data = { comments: [] };
    try {
      const raw = await kv.get(key);
      if (raw) data = JSON.parse(raw);
    } catch (_) {}

    const comment = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: cleanName,
      text: cleanText,
      date: new Date().toISOString(),
      approved: true,
      replyTo: (isAdmin && replyTo) ? replyTo : null,
      isAdmin: isAdmin,
    };

    data.comments.push(comment);
    await kv.put(key, JSON.stringify(data));

    /* Notification stockée dans KV */
    if (!isAdmin) {
      try {
        await kv.put(`notif:${Date.now()}`, JSON.stringify({
          type: "new_comment",
          slug,
          name: cleanName,
          text: cleanText,
          date: new Date().toISOString(),
          read: false,
        }));
      } catch (_) {}
    }

    return new Response(JSON.stringify(comment), { status: 201, headers });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Erreur serveur" }), { status: 500, headers });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
  });
}
