// Demo-opslag in de browser (localStorage). Zelfde interface als de GitHub-opslag,
// zodat alle functies werken zonder token. Handig om de app te verkennen.

import { uid } from './util.js';

export class LocalBackend {
  constructor(user, key = 'pp:demo') {
    this.kind = 'demo';
    this.key = key;
    this.user = user;
    this.files = {};
    this.version = null;
    this.historyUrl = null;
  }

  commitUrl() { return null; }

  read() {
    try { return JSON.parse(localStorage.getItem(this.key) || 'null'); } catch { return null; }
  }

  write(store) {
    try {
      localStorage.setItem(this.key, JSON.stringify(store));
    } catch {
      // Opslag vol of geblokkeerd: werk dan alleen in het geheugen verder
    }
    this.mem = store;
  }

  exists() { return !!(this.read() || this.mem); }

  async identify() { return this.user; }

  async sync() {
    const store = this.read() || this.mem;
    if (!store) return { changed: false, files: this.files };
    if (store.version === this.version) return { changed: false, files: this.files };
    this.version = store.version;
    this.files = store.files;
    return { changed: true, files: this.files };
  }

  async commit(message, mutate) {
    await this.sync();
    const working = structuredClone(this.files);
    const changes = mutate(working);
    const paths = Object.keys(changes || {});
    if (!paths.length) return { files: this.files, noop: true };
    const store = this.read() || this.mem || { files: {}, commits: [] };
    for (const p of paths) store.files[p] = changes[p];
    store.commits = [{ sha: uid('c'), message, date: new Date().toISOString(), login: this.user.login, avatarUrl: null, url: null }, ...(store.commits || [])].slice(0, 300);
    store.version = uid('v');
    this.write(store);
    this.version = store.version;
    this.files = store.files;
    return { files: this.files };
  }

  async initialize(initialFiles, commits = []) {
    const store = { files: initialFiles, commits, version: uid('v') };
    this.write(store);
    this.version = null;
    return this.sync();
  }

  async recentCommits() {
    const store = this.read() || this.mem;
    return (store?.commits || []).slice(0, 100);
  }

  reset() { try { localStorage.removeItem(this.key); } catch { /* */ } this.mem = null; }
}
