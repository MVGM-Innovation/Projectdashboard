// Opslag in een GitHub-repository via de GitHub REST API (Git Data API).
//
// Alle data staat als JSON-bestanden op een aparte branch (standaard "planner-data"),
// zodat GitHub Pages niet bij elke urenregistratie opnieuw hoeft te bouwen.
// Elke wijziging is precies één commit, op naam van de ingelogde GitHub-gebruiker.
// Gelijktijdige wijzigingen van collega's worden opgevangen: als de branch intussen
// is veranderd, wordt de wijziging opnieuw toegepast op de nieuwste data (optimistic locking).

import { pool, sleep } from './util.js';

const API = 'https://api.github.com';

export class PlannerError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

function b64decodeUtf8(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** SHA-1 zoals git die voor een blob berekent, zodat we na een commit niet opnieuw hoeven te downloaden. */
async function gitBlobSha(content) {
  const body = new TextEncoder().encode(content);
  const header = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(header.length + body.length);
  all.set(header, 0);
  all.set(body, header.length);
  const hash = await crypto.subtle.digest('SHA-1', all);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function serialize(obj) {
  return `${JSON.stringify(obj, null, 1)}\n`;
}

export class GitHubBackend {
  constructor({ token, owner, repo, branch }) {
    this.kind = 'github';
    this.token = token;
    this.owner = owner;
    this.repo = repo;
    this.branch = branch || 'planner-data';
    this.head = null;
    this.treeSha = null;
    this.files = {};
    this.blobShas = {};
    this.refEtag = null;
    this.rate = null;
    this.cacheKey = `pp:cache:${owner}/${repo}@${this.branch}`;
  }

  get repoPath() { return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`; }
  get repoUrl() { return `https://github.com/${this.owner}/${this.repo}`; }
  get historyUrl() { return `${this.repoUrl}/commits/${encodeURIComponent(this.branch)}`; }
  commitUrl(sha) { return `${this.repoUrl}/commit/${sha}`; }

  /** Ververst het toegangstoken (alleen bij "Inloggen met GitHub"); één verversing tegelijk. */
  async renewToken() {
    if (!this.refresh) throw new PlannerError('auth', 'Je sessie is verlopen. Log opnieuw in.');
    if (!this.renewing) {
      this.renewing = (async () => {
        try {
          const t = await this.refresh();
          this.token = t.token;
          this.expiresAt = t.expiresAt;
          if (this.onTokenRefreshed) this.onTokenRefreshed(t);
        } finally {
          this.renewing = null;
        }
      })();
    }
    return this.renewing;
  }

  async req(method, path, body, { noStore = false, etag = null, allow = [], retried = false } = {}) {
    if (this.refresh && this.expiresAt && Date.now() > this.expiresAt - 2 * 60 * 1000) await this.renewToken();
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      Authorization: `Bearer ${this.token}`,
    };
    if (body) headers['Content-Type'] = 'application/json';
    if (etag) headers['If-None-Match'] = etag;
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        cache: noStore || method !== 'GET' ? 'no-store' : 'default',
      });
    } catch (e) {
      throw new PlannerError('offline', 'Geen verbinding met GitHub. Controleer je internetverbinding.');
    }
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining != null) this.rate = { remaining: +remaining, limit: +(res.headers.get('x-ratelimit-limit') || 0), reset: +(res.headers.get('x-ratelimit-reset') || 0) };
    if (res.status === 304) return { status: 304 };
    if (res.status === 401 && this.refresh && !retried) {
      await this.renewToken();
      return this.req(method, path, body, { noStore, etag, allow, retried: true });
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok && !allow.includes(res.status)) {
      const err = this.toError(res.status, data, remaining, res.headers.get('x-github-sso'));
      err.status = res.status;
      throw err;
    }
    return { status: res.status, data, etag: res.headers.get('etag'), headers: res.headers };
  }

  toError(status, data, remaining, ssoHeader = null) {
    const msg = (data && data.message) || '';
    const ssoUrl = (ssoHeader || '').match(/url=(\S+)/)?.[1] || null;
    if (ssoUrl) {
      const e = new PlannerError('sso', `De organisatie ${this.owner} gebruikt single sign-on en je token is daar nog niet voor geautoriseerd.`, msg);
      e.ssoUrl = ssoUrl;
      return e;
    }
    if (status === 401) return new PlannerError('auth', 'Je GitHub-token is ongeldig of verlopen. Log opnieuw in met een nieuw token.', msg);
    if (status === 403 && remaining === '0') return new PlannerError('ratelimit', 'De GitHub-limiet voor API-verzoeken is bereikt. Probeer het over een paar minuten opnieuw.', msg);
    if (status === 403 && /saml|single sign-on|sso/i.test(msg)) {
      return new PlannerError('sso', `De organisatie ${this.owner} gebruikt single sign-on. Autoriseer je token voor SSO: GitHub → Settings → Developer settings → Personal access tokens → bij je token “Configure SSO” → ${this.owner} → Authorize. (GitHub: “${msg}”)`, msg);
    }
    if (status === 403) {
      const role = this.permissions && this.permissions.push === false
        ? ` Let op: je GitHub-account heeft alleen leesrechten op ${this.owner}/${this.repo}; vraag een beheerder om Write-toegang.`
        : '';
      return new PlannerError('forbidden', `GitHub weigert het opslaan (403). Mogelijke oorzaken: je token heeft geen “Contents: Read and write”, je token wacht nog op goedkeuring van een beheerder van ${this.owner}, of je account heeft geen schrijfrechten.${role}${msg ? ` (GitHub: “${msg}”)` : ''}`, msg);
    }
    if (status === 404) return new PlannerError('notfound', `Repository ${this.owner}/${this.repo} niet gevonden, of je token heeft er geen toegang toe.`, msg);
    if (status === 409 && /empty/i.test(msg)) return new PlannerError('empty', 'De repository is nog leeg. Zet eerst de app-bestanden in de repository.', msg);
    return new PlannerError('http', `GitHub gaf een fout (${status}): ${msg || 'onbekend'}`, msg);
  }

  get tokenType() {
    if (/^ghu_/.test(this.token)) return 'github-app';
    if (/^gho_/.test(this.token)) return 'oauth-app';
    if (/^github_pat_/.test(this.token)) return 'fine-grained';
    if (/^ghp_/.test(this.token)) return 'classic';
    return 'onbekend';
  }

  /**
   * Controleert stap voor stap wat dit token met deze repository kan.
   * De schrijftest maakt alleen een los git-object aan (geen commit, niets zichtbaar).
   */
  async diagnose() {
    const out = { tokenType: this.tokenType, owner: this.owner, repo: this.repo, branch: this.branch, checks: [] };
    const add = (key, status, extra = {}) => out.checks.push({ key, status, ...extra });
    // 1. Token
    try {
      const r = await this.req('GET', '/user', null, { noStore: true });
      out.user = { login: r.data.login, name: r.data.name || r.data.login };
      out.scopes = r.headers.get('x-oauth-scopes');
      add('token', 'ok', { login: r.data.login });
      if (this.tokenType === 'classic' && out.scopes != null && !/(^|,\s*)repo(\s*,|$)/.test(out.scopes)) add('scope', 'fail', { scopes: out.scopes });
    } catch (e) {
      add('token', 'fail', { code: e.code, message: e.detail || e.message });
      return finish(out);
    }
    // 2. Repository
    try {
      const r = await this.req('GET', this.repoPath, null, { noStore: true });
      out.repoInfo = { private: r.data.private, visibility: r.data.visibility, permissions: r.data.permissions || {}, fullName: r.data.full_name, defaultBranch: r.data.default_branch, size: r.data.size };
      this.permissions = out.repoInfo.permissions;
      add('repo', 'ok', { fullName: r.data.full_name });
      add('visibility', r.data.private ? 'ok' : 'warn', { visibility: r.data.visibility || (r.data.private ? 'private' : 'public') });
      const p = out.repoInfo.permissions;
      const role = p.admin ? 'admin' : p.maintain ? 'maintain' : p.push ? 'write' : p.triage ? 'triage' : 'read';
      add('role', p.push ? 'ok' : 'fail', { role });
    } catch (e) {
      add('repo', 'fail', { code: e.code, message: e.detail || e.message, ssoUrl: e.ssoUrl });
      return finish(out);
    }
    // 3. Data-branch
    try {
      const r = await this.req('GET', `${this.repoPath}/git/ref/heads/${encodeURIComponent(this.branch)}`, null, { noStore: true, allow: [404, 409] });
      add('branch', r.status === 200 ? 'ok' : 'warn', { exists: r.status === 200 });
    } catch (e) {
      add('branch', 'fail', { code: e.code, message: e.detail || e.message });
    }
    // 4. Schrijftest (los blob-object, wordt nergens aan gekoppeld)
    try {
      await this.req('POST', `${this.repoPath}/git/blobs`, { content: 'projectplanner schrijftest', encoding: 'utf-8' });
      add('write', 'ok');
    } catch (e) {
      add('write', 'fail', { code: e.code, message: e.detail || e.message, ssoUrl: e.ssoUrl });
    }
    return finish(out);

    function finish(o) {
      const st = (k) => o.checks.find((c) => c.key === k)?.status;
      o.can = {
        login: st('token') === 'ok',
        read: st('repo') === 'ok' && st('branch') === 'ok',
        write: st('write') === 'ok' && st('role') === 'ok',
        init: st('write') === 'ok' && st('role') === 'ok' && st('branch') === 'warn',
      };
      return o;
    }
  }

  /* ---------- Identiteit & toegang ---------- */
  async identify() {
    const { data } = await this.req('GET', '/user');
    return { login: data.login, name: data.name || data.login, avatarUrl: data.avatar_url, url: data.html_url };
  }

  async repoInfo() {
    const { data } = await this.req('GET', this.repoPath);
    this.permissions = data.permissions || {};
    return { private: data.private, defaultBranch: data.default_branch, permissions: this.permissions, fullName: data.full_name };
  }

  /* ---------- Lokale cache (snelle opstart) ---------- */
  restoreCache() {
    try {
      const c = JSON.parse(localStorage.getItem(this.cacheKey) || 'null');
      if (c && c.head) {
        this.head = c.head; this.treeSha = c.treeSha; this.files = c.files || {}; this.blobShas = c.blobShas || {};
        return true;
      }
    } catch { /* cache kapot → negeren */ }
    return false;
  }

  persist() {
    if (this.persistCache === false) return;
    try {
      localStorage.setItem(this.cacheKey, JSON.stringify({ head: this.head, treeSha: this.treeSha, files: this.files, blobShas: this.blobShas }));
    } catch { /* quota vol: geen ramp, alleen langzamere opstart */ }
  }

  clearCache() { try { localStorage.removeItem(this.cacheKey); } catch { /* */ } }

  /* ---------- Lezen ---------- */
  async getRef() {
    const r = await this.req('GET', `${this.repoPath}/git/ref/heads/${encodeURIComponent(this.branch)}`, null, { noStore: true, etag: this.head ? this.refEtag : null, allow: [404] });
    if (r.status === 304) return { unchanged: true };
    if (r.status === 404) return { missing: true };
    this.refEtag = r.etag;
    return { sha: r.data.object.sha };
  }

  /** Haalt de nieuwste stand op. Downloadt alleen bestanden die echt veranderd zijn. */
  async sync() {
    const ref = await this.getRef();
    if (ref.missing) throw new PlannerError('not-initialized', `De data-branch "${this.branch}" bestaat nog niet.`);
    if (ref.unchanged || ref.sha === this.head) return { changed: false, files: this.files };
    const sha = ref.sha;
    const { data: commit } = await this.req('GET', `${this.repoPath}/git/commits/${sha}`);
    const { data: tree } = await this.req('GET', `${this.repoPath}/git/trees/${commit.tree.sha}?recursive=1`);
    const wanted = tree.tree.filter((t) => t.type === 'blob' && t.path.startsWith('data/') && t.path.endsWith('.json'));
    const files = {};
    const shas = {};
    await pool(wanted, 6, async (t) => {
      shas[t.path] = t.sha;
      if (this.blobShas[t.path] === t.sha && this.files[t.path]) {
        files[t.path] = this.files[t.path];
        return;
      }
      const { data: blob } = await this.req('GET', `${this.repoPath}/git/blobs/${t.sha}`);
      try {
        files[t.path] = JSON.parse(b64decodeUtf8(blob.content));
      } catch (e) {
        console.warn('Kon bestand niet lezen', t.path, e);
      }
    });
    this.head = sha;
    this.treeSha = commit.tree.sha;
    this.files = files;
    this.blobShas = shas;
    this.persist();
    return { changed: true, files };
  }

  /* ---------- Schrijven ---------- */
  /**
   * mutate(files) krijgt een kopie van alle data en geeft { pad: nieuwObject } terug.
   * Bij een conflict (iemand anders was net eerder) wordt mutate opnieuw uitgevoerd op de nieuwste data.
   */
  async commit(message, mutate) {
    for (let attempt = 0; attempt < 6; attempt++) {
      await this.sync();
      const working = structuredClone(this.files);
      const changes = mutate(working);
      const paths = Object.keys(changes || {});
      if (!paths.length) return { files: this.files, noop: true };
      const contents = Object.fromEntries(paths.map((p) => [p, serialize(changes[p])]));
      const { data: tree } = await this.req('POST', `${this.repoPath}/git/trees`, {
        base_tree: this.treeSha,
        tree: paths.map((path) => ({ path, mode: '100644', type: 'blob', content: contents[path] })),
      });
      const { data: commit } = await this.req('POST', `${this.repoPath}/git/commits`, { message, tree: tree.sha, parents: [this.head] });
      const upd = await this.req('PATCH', `${this.repoPath}/git/refs/heads/${encodeURIComponent(this.branch)}`, { sha: commit.sha, force: false }, { allow: [409, 422] });
      if (upd.status === 409 || upd.status === 422) {
        // Iemand anders heeft net iets opgeslagen → opnieuw proberen op de nieuwste versie
        await sleep(250 * (attempt + 1) + Math.random() * 400);
        continue;
      }
      this.head = commit.sha;
      this.treeSha = tree.sha;
      this.refEtag = null;
      for (const p of paths) {
        this.files[p] = changes[p];
        this.blobShas[p] = await gitBlobSha(contents[p]);
      }
      this.persist();
      return { files: this.files, commitSha: commit.sha };
    }
    throw new PlannerError('conflict', 'Opslaan lukte niet door veel gelijktijdige wijzigingen. Probeer het nog een keer.');
  }

  /** Maakt de data-branch aan (los van de code, "orphan" branch) met startbestanden. */
  async initialize(initialFiles) {
    const readme = '# Projectplanner-data\n\nDeze branch bevat de data van de Projectplanner (projecten, uren en activiteit) als JSON.\nNiet handmatig bewerken tenzij je weet wat je doet — elke wijziging in de app is hier een commit.\n';
    const tree = [
      { path: 'README.md', mode: '100644', type: 'blob', content: readme },
      ...Object.entries(initialFiles).map(([path, obj]) => ({ path, mode: '100644', type: 'blob', content: serialize(obj) })),
    ];
    const { data: t } = await this.req('POST', `${this.repoPath}/git/trees`, { tree });
    const { data: c } = await this.req('POST', `${this.repoPath}/git/commits`, { message: '🚀 Projectplanner-opslag aangemaakt', tree: t.sha, parents: [] });
    await this.req('POST', `${this.repoPath}/git/refs`, { ref: `refs/heads/${this.branch}`, sha: c.sha });
    this.head = null;
    this.refEtag = null;
    return this.sync();
  }

  /** Git-historie van de data-branch (wie heeft wanneer wat opgeslagen). */
  async recentCommits(page = 1) {
    const { data } = await this.req('GET', `${this.repoPath}/commits?sha=${encodeURIComponent(this.branch)}&per_page=50&page=${page}`, null, { noStore: true });
    return data.map((c) => ({
      sha: c.sha,
      message: c.commit.message,
      date: c.commit.author?.date || c.commit.committer?.date,
      login: c.author?.login || c.commit.author?.name || 'onbekend',
      avatarUrl: c.author?.avatar_url || null,
      url: c.html_url,
      verified: !!c.commit.verification?.verified,
    }));
  }
}
