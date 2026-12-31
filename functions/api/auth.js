/**
 * GitHub OAuth handler for Decap CMS — Cloudflare Pages Function
 * Route: /api/auth
 *
 * Setup (one-time):
 * 1. GitHub → Settings → Developer settings → OAuth Apps → New OAuth App
 *    - Homepage URL: https://jydielintime.com
 *    - Callback URL: https://jydielintime.com/api/auth
 * 2. Cloudflare Pages → entre-ici-et-ailleurs → Settings → Environment variables
 *    - OAUTH_CLIENT_ID = (your GitHub OAuth App client ID)
 *    - OAUTH_CLIENT_SECRET = (your GitHub OAuth App client secret)
 */

const GITHUB_AUTH  = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN = 'https://github.com/login/oauth/access_token';

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const params = url.searchParams;
  const SITE_ORIGIN = url.origin;

  const CLIENT_ID     = env.OAUTH_CLIENT_ID;
  const CLIENT_SECRET = env.OAUTH_CLIENT_SECRET;

  /* ── Step 1: Redirect to GitHub ── */
  if (!params.get('code')) {
    if (!CLIENT_ID) return errorPage('OAUTH_CLIENT_ID not set in Cloudflare env vars');

    /* mode=redirect : connexion sans fenêtre pop-up (application installée sur téléphone).
       Le jeton revient dans la même page ; un cookie à usage unique protège l'aller-retour. */
    const redirectMode = params.get('mode') === 'redirect';
    const state = (redirectMode ? 'r.' : '') + crypto.randomUUID();
    const redirect = new URL(GITHUB_AUTH);
    redirect.searchParams.set('client_id', CLIENT_ID);
    redirect.searchParams.set('scope', 'repo,user');
    redirect.searchParams.set('state', state);
    redirect.searchParams.set('redirect_uri', `${SITE_ORIGIN}/api/auth`);

    if (redirectMode) {
      return new Response(null, { status: 302, headers: {
        'Location': redirect.toString(),
        'Set-Cookie': `hl_oauth_state=${state}; Path=/api/auth; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
        'Cache-Control': 'no-store'
      }});
    }
    return Response.redirect(redirect.toString(), 302);
  }

  /* ── Step 2: Exchange code for token ── */
  const code  = params.get('code');
  const state = params.get('state') || '';

  const isRedirect = state.indexOf('r.') === 0;
  if (isRedirect) {
    const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)hl_oauth_state=([^;]+)/);
    if (!m || m[1] !== state) {
      return errorPage('Session de connexion expirée ou invalide. Retournez dans L\'Horloger et réessayez.', '/horloger/');
    }
  }

  if (!CLIENT_ID || !CLIENT_SECRET) {
    return errorPage('OAuth env vars not set. Add OAUTH_CLIENT_ID and OAUTH_CLIENT_SECRET in Cloudflare Pages settings.');
  }

  let token = '';
  try {
    const res = await fetch(GITHUB_TOKEN, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        code,
        redirect_uri: `${SITE_ORIGIN}/api/auth`,
        state,
      }),
    });

    const data = await res.json();
    token = data.access_token;

    if (!token) {
      return errorPage(`GitHub returned no token: ${JSON.stringify(data)}`);
    }
  } catch (e) {
    return errorPage(`Token exchange failed: ${e.message}`);
  }

  /* ── Step 3 (mode redirection) : jeton rangé sur l'appareil, retour à L'Horloger ── */
  if (isRedirect) {
    const safeToken = JSON.stringify(token).replace(/</g, '\\u003c');
    return new Response(`<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connexion…</title></head>
<body style="background:#03050A;color:#C9A96E;font-family:Georgia,serif;text-align:center;padding-top:30vh">
<p>Connexion à L'Horloger…</p>
<script>
try { localStorage.setItem('horloger-token', ${safeToken}); } catch (e) {}
location.replace('/horloger/');
</script>
</body></html>`, { headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Set-Cookie': 'hl_oauth_state=; Path=/api/auth; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
    }});
  }

  /* ── Step 3: Return token to Decap CMS via postMessage ── */
  const html = `<!DOCTYPE html>
<html>
<head><title>Authentification…</title></head>
<body>
<p style="font-family:sans-serif;color:#888;text-align:center;margin-top:40px">
  Connexion en cours…
</p>
<script>
(function(){
  var msg = 'authorization:github:success:' + JSON.stringify({ token: ${JSON.stringify(token)}, provider: 'github' });
  if(!window.opener){
    document.body.innerHTML = '<p style="font-family:sans-serif;color:#888;text-align:center;margin-top:40px">Connecté. Vous pouvez fermer cette fenêtre.</p>';
    return;
  }
  function receive(e){
    window.removeEventListener('message', receive, false);
    window.opener.postMessage(msg, e.origin);
  }
  window.addEventListener('message', receive, false);
  window.opener.postMessage('authorizing:github', '*');
})();
</script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

function errorPage(msg, back) {
  return new Response(`<!DOCTYPE html>
<html>
<body style="font-family:sans-serif;color:#c00;padding:40px">
<h2>Erreur OAuth</h2>
<p>${msg}</p>
<p><a href="${back || '/admin'}">Retour</a></p>
</body>
</html>`, {
    status: 500,
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}
