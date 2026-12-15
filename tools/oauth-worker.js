/**
 * Uitwisselpunt voor "Inloggen met GitHub" — Cloudflare Worker (gratis abonnement is ruim voldoende).
 *
 * Wat doet dit? Precies één ding: de eenmalige inlogcode die GitHub aan de browser geeft,
 * ruilen voor een toegangstoken. Daarvoor is het geheime "client secret" van de GitHub App nodig,
 * en dat mag nooit in de app (in de browser) staan. GitHub staat deze ruil ook niet toe vanuit een browser.
 *
 * Het uitwisselpunt bewaart niets, logt geen tokens en accepteert alleen verzoeken vanaf de eigen app.
 *
 * Instellen (Cloudflare dashboard → Workers & Pages → jouw worker → Settings → Variables and Secrets):
 *   GITHUB_CLIENT_ID      Client ID van de GitHub App            (Text)
 *   GITHUB_CLIENT_SECRET  Client secret van de GitHub App        (Secret!)
 *   ALLOWED_ORIGIN        Adres van de app, zonder pad, bijv. https://mvgm-innovation.github.io
 *                         (meerdere mag, gescheiden door komma's)
 */

const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
    const originOk = allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': originOk ? origin : 'null',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };

    if (request.method === 'OPTIONS') return new Response(null, { status: originOk ? 204 : 403, headers: cors });
    if (!originOk) return json({ error: 'origin_not_allowed' }, 403, cors);
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return json({ error: 'not_configured' }, 500, cors);

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'invalid_request' }, 400, cors);
    }

    const params = { client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET };
    if (body && body.grant_type === 'refresh_token' && isToken(body.refresh_token)) {
      params.grant_type = 'refresh_token';
      params.refresh_token = body.refresh_token;
    } else if (body && isToken(body.code)) {
      params.code = body.code;
      if (isToken(body.code_verifier)) params.code_verifier = body.code_verifier;
      if (typeof body.redirect_uri === 'string' && body.redirect_uri.length < 500) {
        // Het terugkeeradres moet bij de eigen app horen
        let ru;
        try { ru = new URL(body.redirect_uri); } catch { return json({ error: 'invalid_request' }, 400, cors); }
        if (ru.origin !== origin) return json({ error: 'redirect_uri_mismatch' }, 400, cors);
        params.redirect_uri = body.redirect_uri;
      }
    } else {
      return json({ error: 'invalid_request' }, 400, cors);
    }

    let data;
    try {
      const gh = await fetch(GITHUB_TOKEN_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'projectplanner-login' },
        body: JSON.stringify(params),
      });
      data = await gh.json();
    } catch {
      return json({ error: 'github_unreachable' }, 502, cors);
    }

    if (!data || data.error || !data.access_token) {
      return json({ error: (data && data.error) || 'unknown_error', error_description: data && data.error_description }, 400, cors);
    }
    // Alleen de tokenvelden doorgeven
    return json({
      access_token: data.access_token,
      token_type: data.token_type,
      expires_in: data.expires_in,
      refresh_token: data.refresh_token,
      refresh_token_expires_in: data.refresh_token_expires_in,
    }, 200, cors);
  },
};

function isToken(v) {
  return typeof v === 'string' && v.length > 0 && v.length < 512 && /^[\w.~-]+$/.test(v);
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}
