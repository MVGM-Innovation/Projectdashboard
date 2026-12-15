// "Inloggen met GitHub" via een GitHub App (OAuth-webflow met state + PKCE).
//
// Waarom een klein uitwisselpunt (exchangeUrl)? GitHub geeft het toegangstoken alleen af
// in ruil voor de code + het geheime client secret, en die stap kan niet vanuit de browser
// (geen CORS). Het uitwisselpunt (zie tools/oauth-worker.js) doet alleen die ene ruil en bewaart niets.

import { CONFIG } from './store.js';
import { PlannerError } from './backend-github.js';

const PENDING_KEY = 'pp:oauth-pending';

export const oauthEnabled = () => !!(CONFIG.oauth && CONFIG.oauth.clientId && CONFIG.oauth.exchangeUrl);

/** Het adres waar GitHub na inloggen naar terugstuurt: de app zelf, zonder #route of ?query. */
export const redirectUri = () => `${location.origin}${location.pathname}`;

function randomString(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return b64url(a);
}

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function pkceChallenge(verifier) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(hash));
}

/**
 * Stuurt de gebruiker naar GitHub om in te loggen.
 * switchAccount = true toont altijd de accountkiezer van GitHub (handig op een gedeelde computer).
 */
export async function startOAuth({ owner, repo, branch, remember = false, switchAccount = false, returnHash = '' }) {
  const state = randomString(24);
  const verifier = randomString(48);
  const challenge = await pkceChallenge(verifier);
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, verifier, owner, repo, branch, remember, returnHash, ts: Date.now() }));
  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', CONFIG.oauth.clientId);
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('allow_signup', 'false');
  if (switchAccount) url.searchParams.set('prompt', 'select_account');
  location.assign(url.toString());
}

/**
 * Verwerkt de terugkeer van GitHub (?code=…&state=…). Geeft een sessie terug, of null als er niets te verwerken is.
 * Haalt de code direct uit de adresbalk, zodat hij niet in de geschiedenis of bladwijzers blijft staan.
 */
export async function completeOAuthIfPresent() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  if (!code && !error) return null;
  const pending = (() => { try { return JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null'); } catch { return null; } })();
  sessionStorage.removeItem(PENDING_KEY);
  history.replaceState(null, '', `${location.pathname}${pending?.returnHash || location.hash || ''}`);
  if (error) {
    if (error === 'access_denied') throw new PlannerError('oauth', 'Inloggen geannuleerd: je hebt de Projectplanner geen toestemming gegeven op GitHub.');
    throw new PlannerError('oauth', `GitHub meldt: ${params.get('error_description') || error}`);
  }
  if (!pending || !state || pending.state !== state) {
    throw new PlannerError('oauth', 'Inloggen is afgebroken omdat de beveiligingscontrole niet klopte. Klik opnieuw op “Inloggen met GitHub”.');
  }
  if (Date.now() - pending.ts > 15 * 60 * 1000) throw new PlannerError('oauth', 'Het inlogverzoek is verlopen. Probeer het opnieuw.');
  const tok = await exchange({ code, code_verifier: pending.verifier, redirect_uri: redirectUri() });
  return {
    mode: 'github',
    auth: 'oauth',
    ...tokenFields(tok),
    owner: pending.owner,
    repo: pending.repo,
    branch: pending.branch,
    remember: !!pending.remember,
  };
}

/** Nieuw toegangstoken met het refresh-token (GitHub App-tokens verlopen na 8 uur). */
export async function refreshOAuth(refreshToken) {
  if (!refreshToken) throw new PlannerError('auth', 'Je sessie is verlopen. Log opnieuw in met GitHub.');
  const tok = await exchange({ grant_type: 'refresh_token', refresh_token: refreshToken });
  return tokenFields(tok);
}

function tokenFields(tok) {
  const now = Date.now();
  return {
    token: tok.access_token,
    refreshToken: tok.refresh_token || null,
    expiresAt: tok.expires_in ? now + tok.expires_in * 1000 : null,
    refreshExpiresAt: tok.refresh_token_expires_in ? now + tok.refresh_token_expires_in * 1000 : null,
  };
}

const ERRORS = {
  bad_verification_code: 'De inlogcode is verlopen of al gebruikt. Probeer opnieuw in te loggen.',
  bad_refresh_token: 'Je sessie is verlopen. Log opnieuw in met GitHub.',
  incorrect_client_credentials: 'De koppeling is niet goed ingesteld (client ID of secret klopt niet). Neem contact op met de beheerder.',
  redirect_uri_mismatch: 'Het terugkeeradres klopt niet met de instellingen van de GitHub App. De beheerder moet de Callback URL controleren.',
  unverified_user_email: 'Je GitHub-account heeft nog geen bevestigd e-mailadres.',
  origin_not_allowed: 'Dit adres mag de inlogkoppeling niet gebruiken. De beheerder moet ALLOWED_ORIGIN controleren.',
};

async function exchange(body) {
  let res;
  try {
    res = await fetch(CONFIG.oauth.exchangeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
    });
  } catch {
    throw new PlannerError('oauth', 'De inlogkoppeling is niet bereikbaar. Controleer je verbinding, of vraag de beheerder of het uitwisselpunt (exchangeUrl) online is en in de beveiligingsregels van index.html staat.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* */ }
  if (!data || data.error || !data.access_token) {
    const code = data?.error || `http_${res.status}`;
    const err = new PlannerError(code === 'bad_refresh_token' ? 'auth' : 'oauth', ERRORS[code] || `Inloggen via GitHub mislukt (${code}${data?.error_description ? `: ${data.error_description}` : ''}).`);
    err.detail = code;
    throw err;
  }
  return data;
}
