// Centrale staat van de app: sessie, data (afgeleid uit de JSON-bestanden) en synchronisatie.

import { GitHubBackend, PlannerError } from './backend-github.js';
import { LocalBackend } from './backend-local.js';
import { generateDemo } from './demo.js';
import { refreshOAuth } from './auth-oauth.js';

export const CONFIG = Object.assign({
  appName: 'Projectplanner',
  orgName: 'MVGM',
  dataRepo: '',
  dataBranch: 'planner-data',
  logo: '',
  pollSeconds: 30,
  oauth: { clientId: '', exchangeUrl: '' },
}, window.PLANNER_CONFIG || {});

// Projectkleuren — volgorde gevalideerd op kleurenblind-onderscheid (aangrenzende paren ΔE ≥ 14).
export const PROJECT_COLORS = [
  { hex: '#0a8fb3', name: 'Teal' },
  { hex: '#e07b39', name: 'Oranje' },
  { hex: '#7a5aa6', name: 'Violet' },
  { hex: '#2e8b57', name: 'Groen' },
  { hex: '#3b6fc4', name: 'Blauw' },
  { hex: '#b5443a', name: 'Rood' },
  { hex: '#c99a2e', name: 'Goud' },
  { hex: '#d0587e', name: 'Roze' },
];
export const OTHER_COLOR = '#9aabb8';

export const PROJECT_STATUS = {
  idee: { label: 'Idee', order: 4 },
  gepland: { label: 'Gepland', order: 2 },
  actief: { label: 'Actief', order: 1 },
  onhold: { label: 'On hold', order: 3 },
  afgerond: { label: 'Afgerond', order: 5 },
};

export const DEFAULT_SETTINGS = {
  teamName: 'Ons team',
  workTypes: ['Ontwikkeling', 'Analyse', 'Ontwerp', 'Overleg', 'Testen', 'Documentatie', 'Projectmanagement', 'Support'],
  weekHours: 32,
  projectShare: 80, // % van de week dat iemand echt aan projecten kan werken
  reserve: 15, // % speling op uren en tijd bij een nieuwe planning
};

export const DATA_FILES = {
  projects: 'data/projects.json',
  settings: 'data/settings.json',
  live: 'data/live.json',
  team: 'data/team.json',
  tasks: 'data/tasks.json',
  agenda: 'data/agenda.json',
};
export const meetingPath = (id) => `data/meetings/${id}.json`;

export function initialFiles() {
  return {
    [DATA_FILES.projects]: { schema: 1, projects: [] },
    [DATA_FILES.settings]: { schema: 1, ...DEFAULT_SETTINGS },
    [DATA_FILES.live]: { schema: 1, timers: {} },
    [DATA_FILES.team]: { schema: 1, members: {} },
  };
}

const emptyDb = () => ({
  projects: [], entries: [], events: [], live: {}, settings: { ...DEFAULT_SETTINGS }, team: {},
  projectById: new Map(), entriesByProject: new Map(), people: new Map(),
  notesByProject: new Map(), chatByProject: new Map(),
  tasks: [], tasksByProject: new Map(),
  meetings: [], meetingById: new Map(), agenda: [],
});

export const state = {
  session: null,
  backend: null,
  user: null,
  files: {},
  db: emptyDb(),
  sync: { status: 'idle', last: null, error: null },
  ready: false,
  needsInit: false,
  repoInfo: null,
  readOnly: null,
};

/* ---------- Pub/sub ---------- */
let renderFn = () => {};
export const setRenderer = (fn) => { renderFn = fn; };
/** Direct opnieuw tekenen (na een filterwijziging in een scherm) */
export const rerender = () => renderFn();

const listeners = new Set();
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const notify = (reason) => { for (const fn of listeners) { try { fn(reason); } catch (e) { console.error(e); } } };

/* ---------- Data afleiden ---------- */
export function applyFiles(files) {
  state.files = files || {};
  const db = emptyDb();
  db.projects = (files[DATA_FILES.projects]?.projects || []).slice();
  db.settings = { ...DEFAULT_SETTINGS, ...(files[DATA_FILES.settings] || {}) };
  db.live = files[DATA_FILES.live]?.timers || {};
  db.team = files[DATA_FILES.team]?.members || {};
  db.tasks = (files[DATA_FILES.tasks]?.tasks || []).slice();
  for (const t of db.tasks) {
    if (!t.projectId) continue;
    if (!db.tasksByProject.has(t.projectId)) db.tasksByProject.set(t.projectId, []);
    db.tasksByProject.get(t.projectId).push(t);
  }
  for (const [path, f] of Object.entries(files)) {
    if (path.startsWith('data/entries/')) db.entries.push(...(f?.entries || []));
    else if (path.startsWith('data/activity/')) db.events.push(...(f?.events || []));
    else if (path.startsWith('data/notes/')) {
      const pid = path.slice('data/notes/'.length, -'.json'.length);
      db.notesByProject.set(pid, (f?.notes || []).map((n) => ({ ...n, projectId: pid })));
    } else if (path.startsWith('data/meetings/')) {
      const m = f?.meeting;
      if (m && !m.deleted) db.meetings.push(m);
    } else if (path.startsWith('data/chat/')) {
      const pid = path.split('/')[2];
      if (!db.chatByProject.has(pid)) db.chatByProject.set(pid, []);
      db.chatByProject.get(pid).push(...(f?.messages || []).map((m) => ({ ...m, projectId: pid })));
    }
  }
  db.agenda = (files[DATA_FILES.agenda]?.items || []).slice().sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  db.meetings.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.createdAt < b.createdAt ? 1 : -1));
  for (const m of db.meetings) db.meetingById.set(m.id, m);
  db.entries.sort((a, b) => (a.start < b.start ? 1 : -1));
  for (const list of db.chatByProject.values()) list.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  for (const list of db.notesByProject.values()) list.sort((a, b) => (!!b.pinned - !!a.pinned) || (a.updatedAt < b.updatedAt ? 1 : -1));
  db.events.sort((a, b) => (a.ts < b.ts ? 1 : -1));
  for (const p of db.projects) { db.projectById.set(p.id, p); db.entriesByProject.set(p.id, []); }
  for (const e of db.entries) {
    if (!db.entriesByProject.has(e.projectId)) db.entriesByProject.set(e.projectId, []);
    db.entriesByProject.get(e.projectId).push(e);
  }
  // Mensen: team + iedereen die ooit iets gedaan heeft
  const addPerson = (login, name) => {
    if (!login) return;
    const cur = db.people.get(login);
    if (!cur) db.people.set(login, { login, name: name || db.team[login]?.name || login });
    else if (name && cur.name === login) cur.name = name;
  };
  for (const [login, m] of Object.entries(db.team)) addPerson(login, m.name);
  for (const e of db.entries) addPerson(e.user);
  for (const p of db.projects) { addPerson(p.owner); (p.members || []).forEach((m) => addPerson(m)); }
  for (const login of Object.keys(db.live)) addPerson(login, db.live[login]?.name);
  for (const list of db.chatByProject.values()) for (const m of list) addPerson(m.user);
  for (const list of db.notesByProject.values()) for (const n of list) { addPerson(n.createdBy); addPerson(n.updatedBy); }
  for (const t of db.tasks) { addPerson(t.assignee); addPerson(t.createdBy); }
  for (const m of db.meetings) { addPerson(m.chair); addPerson(m.scribe); (m.attendees || []).forEach((l) => addPerson(l)); }
  if (state.user) addPerson(state.user.login, state.user.name);
  state.db = db;
}

export const personName = (login) => state.db.people.get(login)?.name || login || 'onbekend';
export const projectById = (id) => state.db.projectById.get(id);
export const projectEntries = (id) => state.db.entriesByProject.get(id) || [];
export const projectNotes = (id) => state.db.notesByProject.get(id) || [];
export const projectChat = (id) => state.db.chatByProject.get(id) || [];
export const projectTasks = (id) => state.db.tasksByProject.get(id) || [];
export const isDemo = () => state.backend?.kind === 'demo';

/* ---------- Overleg ---------- */
export const meetingById = (id) => state.db.meetingById.get(id);
/** Het overleg dat nu loopt (niet afgerond), het meest recente eerst. */
export const openMeeting = () => state.db.meetings.find((m) => m.status === 'open') || null;
export const doneMeetings = () => state.db.meetings.filter((m) => m.status === 'done');
/** Het laatst afgeronde overleg vóór dit overleg (of überhaupt, zonder argument). */
export function previousMeeting(m = null) {
  return doneMeetings().find((x) => !m || (x.id !== m.id && ((x.date || '') < (m.date || '') || ((x.date || '') === (m.date || '') && x.createdAt < m.createdAt)))) || null;
}
export const meetingTasks = (id) => state.db.tasks.filter((t) => t.meetingId === id);
/** Agendapunten die nog niet in een afgerond overleg zijn behandeld. */
export const openAgenda = () => state.db.agenda.filter((a) => !a.meetingId);
export const me = () => state.user?.login;

export function sortedProjects({ includeArchived = false } = {}) {
  return state.db.projects
    .filter((p) => includeArchived || !p.archived)
    .sort((a, b) => (PROJECT_STATUS[a.status]?.order ?? 9) - (PROJECT_STATUS[b.status]?.order ?? 9) || a.name.localeCompare(b.name, 'nl'));
}

/* ---------- Kanbanbord: kolommen en volgorde ---------- */
export const BOARD_COLUMNS = ['idee', 'gepland', 'actief', 'onhold', 'afgerond'];

/** Volgorde binnen een kolom: handmatige plek (boardOrder) eerst, daarna deadline en naam. */
export function boardCompare(a, b) {
  const ao = Number.isFinite(a.boardOrder) ? a.boardOrder : Infinity;
  const bo = Number.isFinite(b.boardOrder) ? b.boardOrder : Infinity;
  if (ao !== bo) return ao < bo ? -1 : 1;
  return (a.endDate || '9999').localeCompare(b.endDate || '9999') || String(a.name).localeCompare(String(b.name), 'nl');
}

/** Zet `item` in `list` vóór beforeId, anders ná afterId, anders achteraan. Muteert `list`. */
export function placeProject(list, item, { beforeId = null, afterId = null } = {}) {
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list.splice(i, 1);
  let at = beforeId ? list.findIndex((x) => x.id === beforeId) : -1;
  if (at < 0 && afterId) { at = list.findIndex((x) => x.id === afterId); if (at >= 0) at += 1; }
  if (at < 0) at = list.length;
  list.splice(at, 0, item);
  return list;
}

export function nextProjectColor() {
  const used = new Map();
  for (const p of state.db.projects.filter((x) => !x.archived && x.status !== 'afgerond')) used.set(p.color, (used.get(p.color) || 0) + 1);
  let best = PROJECT_COLORS[0].hex;
  let bestN = Infinity;
  for (const c of PROJECT_COLORS) { const n = used.get(c.hex) || 0; if (n < bestN) { best = c.hex; bestN = n; } }
  return best;
}

export function nextProjectCode() {
  const year = new Date().getFullYear();
  let max = 0;
  for (const p of state.db.projects) {
    const m = String(p.code || '').match(/(\d+)$/);
    if (m && String(p.code).includes(String(year))) max = Math.max(max, +m[1]);
  }
  return `P-${year}-${String(max + 1).padStart(3, '0')}`;
}

/* ---------- Sessie ---------- */
const SESSION_KEY = 'pp:session';

export function detectRepo() {
  if (CONFIG.dataRepo && CONFIG.dataRepo.includes('/')) {
    const [owner, repo] = CONFIG.dataRepo.split('/');
    return { owner, repo, fromConfig: true };
  }
  const host = location.hostname;
  const m = host.match(/^([a-z0-9-]+)\.github\.io$/i);
  if (m) {
    const seg = location.pathname.split('/').filter(Boolean)[0];
    return { owner: m[1], repo: seg || host, fromConfig: false };
  }
  return null;
}

export function loadSession() {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const s = JSON.parse(store.getItem(SESSION_KEY) || 'null');
      if (s) return s;
    } catch { /* */ }
  }
  return null;
}

export function saveSession(s) {
  clearSession();
  const store = s.remember ? localStorage : sessionStorage;
  try { store.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* */ }
}

export function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* */ }
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* */ }
}

/* ---------- Opstarten ---------- */
export const DEMO_USER = { login: 'demo', name: 'Jij (demo)', avatarUrl: null };

export async function connect(session) {
  state.session = session;
  state.needsInit = false;
  if (session.mode === 'demo') {
    const be = new LocalBackend(DEMO_USER);
    if (!be.exists()) {
      const demo = generateDemo(new Date(), DEMO_USER);
      await be.initialize(demo.files, demo.commits);
    }
    state.backend = be;
    state.user = DEMO_USER;
    const r = await be.sync();
    applyFiles(r.files);
    state.ready = true;
    state.sync = { status: 'ok', last: new Date(), error: null };
    return;
  }
  const be = new GitHubBackend({ token: session.token, owner: session.owner, repo: session.repo, branch: session.branch || CONFIG.dataBranch });
  be.persistCache = session.remember !== false; // "alleen dit tabblad": ook geen kopie van de data bewaren
  if (session.auth === 'oauth') {
    // GitHub App-tokens verlopen na 8 uur: automatisch verversen en de sessie bijwerken
    be.expiresAt = session.expiresAt;
    be.refresh = async () => {
      // Heeft een ander tabblad net ververst? Gebruik dan dat token (refresh-tokens zijn eenmalig).
      const stored = loadSession();
      if (stored?.auth === 'oauth' && stored.token && stored.token !== be.token && (!stored.expiresAt || stored.expiresAt > Date.now() + 2 * 60 * 1000)) {
        return { token: stored.token, refreshToken: stored.refreshToken, expiresAt: stored.expiresAt, refreshExpiresAt: stored.refreshExpiresAt };
      }
      return refreshOAuth(stored?.refreshToken || state.session?.refreshToken || session.refreshToken);
    };
    be.onTokenRefreshed = (t) => {
      state.session = { ...state.session, ...t };
      saveSession(state.session);
    };
  }
  state.backend = be;
  const hadCache = be.restoreCache();
  state.user = await be.identify();
  const roleCheck = (i) => { state.repoInfo = i; state.readOnly = i.permissions && i.permissions.push === false ? { code: 'role', message: 'Je GitHub-account heeft alleen leesrechten op deze repository.' } : null; };
  if (!hadCache) roleCheck(await be.repoInfo());
  else be.repoInfo().then((i) => { roleCheck(i); notify('sync'); }).catch(() => {});
  if (hadCache) { applyFiles(be.files); state.ready = true; notify('data'); }
  try {
    const r = await be.sync();
    applyFiles(r.files);
    state.ready = true;
    state.sync = { status: 'ok', last: new Date(), error: null };
  } catch (e) {
    if (e.code === 'not-initialized') { state.needsInit = true; state.ready = true; applyFiles({}); return; }
    throw e;
  }
}

export async function initializeStorage() {
  const r = await state.backend.initialize(initialFiles());
  applyFiles(r.files);
  state.needsInit = false;
  notify('data');
}

export async function syncNow({ quiet = true } = {}) {
  if (!state.backend || state.needsInit) return;
  if (state.sync.status === 'saving') return;
  if (!quiet) { state.sync.status = 'syncing'; notify('sync'); }
  try {
    const r = await state.backend.sync();
    state.sync = { status: 'ok', last: new Date(), error: null };
    if (r.changed) { applyFiles(r.files); notify('data'); } else if (!quiet) notify('sync');
  } catch (e) {
    state.sync = { status: e.code === 'offline' ? 'offline' : 'error', last: state.sync.last, error: e.message };
    notify('sync');
    if (e.code === 'auth') throw e;
  }
}

/** Voert een wijziging uit (één commit). op = { message, mutate }. Wijzigingen gaan op volgorde. */
let saveQueue = Promise.resolve();
export function save(op) {
  const run = saveQueue.then(() => doSave(op), () => doSave(op));
  saveQueue = run.catch(() => {});
  return run;
}

async function doSave(op) {
  state.sync = { ...state.sync, status: 'saving' };
  notify('sync');
  try {
    const r = await state.backend.commit(op.message, op.mutate);
    applyFiles(r.files);
    state.sync = { status: 'ok', last: new Date(), error: null };
    state.readOnly = null;
    notify('data');
    return r;
  } catch (e) {
    if (e.code === 'forbidden' || e.code === 'sso') state.readOnly = { code: e.code, message: e.message };
    state.sync = { status: e.code === 'offline' ? 'offline' : 'error', last: state.sync.last, error: e.message };
    notify('sync');
    throw e;
  }
}

let pollTimer = null;
let pollFast = false;
/** Als de chat open staat sneller controleren (een ongewijzigde stand kost geen API-tegoed). */
export function setPollFast(fast) {
  if (fast === pollFast) return;
  pollFast = fast;
  if (pollTimer) startPolling();
  if (fast) syncNow().catch(() => {});
}
export function startPolling() {
  stopPolling();
  const secs = pollFast ? 5 : Math.max(10, +CONFIG.pollSeconds || 30);
  pollTimer = setInterval(() => { if (document.visibilityState === 'visible') syncNow().catch(() => {}); }, secs * 1000);
}
export function stopPolling() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; }

export function disconnect() {
  stopPolling();
  if (state.backend?.kind === 'github') state.backend.clearCache();
  try { Object.keys(localStorage).filter((k) => k.startsWith('pp:read:')).forEach((k) => localStorage.removeItem(k)); } catch { /* */ }
  clearSession();
  state.session = null; state.backend = null; state.user = null; state.ready = false; state.readOnly = null; state.repoInfo = null;
  applyFiles({});
}

export function resetDemo() {
  if (state.backend?.kind === 'demo') state.backend.reset();
}

export { PlannerError };
