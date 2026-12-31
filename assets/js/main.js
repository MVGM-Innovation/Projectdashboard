// Opstarten, routering, app-layout en globale acties.

import {
  state, CONFIG, subscribe, setRenderer, connect, loadSession, saveSession, startPolling, syncNow, disconnect, isDemo, personName, projectById,
} from './store.js';
import { esc, fmtElapsed, timeAgo } from './util.js';
import { icon, avatar, toast, initTooltip, anyModalOpen, uiLock } from './ui.js';
import { mountCharts, tableToggleHandler } from './charts.js';
import { myTimer, elapsedMs, startTimerFlow, stopTimerFlow, openEntryModal } from './timer.js';

import dashboard from './views/dashboard.js';
import hours from './views/hours.js';
import projects from './views/projects.js';
import project from './views/project.js';
import planning from './views/planning.js';
import activity from './views/activity.js';
import reports from './views/reports.js';
import settings from './views/settings.js';
import tasks, { taskActions, checkNewTasks, myUrgentCount, openTaskModal } from './views/tasks.js';
import meeting, { meetingLive } from './views/meeting.js';
import { anyModalOpen as modalOpen } from './ui.js';
import { renderLogin, renderInit, loginActions } from './views/login.js';
import { openDiagnostics } from './views/diagnose.js';
import { oauthEnabled, startOAuth, completeOAuthIfPresent } from './auth-oauth.js';
import { checkNewMessages, setOpenChatHook, totalUnread } from './views/collab.js';
import { setPollFast } from './store.js';
import { adviceActions } from './views/advice.js';
import { wizardActions } from './views/wizard.js';
import { weekcheckActions } from './views/weekcheck.js';
import { stepActions } from './views/steps.js';
import { solutionActions } from './views/solutions.js';
import budget from './views/budget.js';

// Niet in een frame laten openen (bescherming tegen clickjacking)
if (window.top !== window.self) {
  const a = document.createElement('a');
  a.href = location.href; a.target = '_top'; a.textContent = 'Deze app kan niet in een frame worden geopend — open hem in een eigen venster';
  document.body.replaceChildren(a);
  throw new Error('framed');
}

const ROUTES = [
  { re: /^\/?$/, view: dashboard, nav: 'dashboard' },
  { re: /^\/uren$/, view: hours, nav: 'uren' },
  { re: /^\/taken$/, view: tasks, nav: 'taken' },
  { re: /^\/projecten$/, view: projects, nav: 'projecten' },
  { re: /^\/project\/([^/]+)$/, view: project, nav: 'projecten' },
  { re: /^\/overleg$/, view: meeting, nav: 'overleg' },
  { re: /^\/overleg\/([^/]+)$/, view: meeting, nav: 'overleg' },
  { re: /^\/overleg\/([^/]+)\/(.+)$/, view: meeting, nav: 'overleg' },
  { re: /^\/planning$/, view: planning, nav: 'planning' },
  { re: /^\/budget$/, view: budget, nav: 'budget' },
  { re: /^\/budget\/([^/]+)$/, view: budget, nav: 'budget' },
  { re: /^\/activiteit$/, view: activity, nav: 'activiteit' },
  { re: /^\/rapportages$/, view: reports, nav: 'rapportages' },
  { re: /^\/instellingen$/, view: settings, nav: 'instellingen' },
];

const NAV = [
  { key: 'dashboard', href: '#/', label: 'Dashboard', icon: 'dashboard' },
  { key: 'uren', href: '#/uren', label: 'Mijn uren', icon: 'clock' },
  { key: 'taken', href: '#/taken', label: 'Taken', icon: 'tasks' },
  { key: 'projecten', href: '#/projecten', label: 'Projecten', icon: 'folder' },
  { key: 'overleg', href: '#/overleg', label: 'Overleg', icon: 'meeting' },
  { key: 'planning', href: '#/planning', label: 'Planning', icon: 'gantt' },
  { key: 'budget', href: '#/budget', label: 'Budget', icon: 'calculator' },
  { key: 'activiteit', href: '#/activiteit', label: 'Activiteit', icon: 'activity' },
  { key: 'rapportages', href: '#/rapportages', label: 'Rapportages', icon: 'report' },
  { key: 'instellingen', href: '#/instellingen', label: 'Instellingen', icon: 'settings' },
];

/* ---------- Acties (event delegation) ---------- */
const actions = {
  ...loginActions,
  ...taskActions,
  ...adviceActions,
  ...wizardActions,
  ...weekcheckActions,
  ...stepActions,
  ...solutionActions,
  'timer:start': (el) => startTimerFlow({ projectId: el.dataset.project, phaseId: el.dataset.phase || undefined }),
  'timer:stop': () => stopTimerFlow(),
  'entry:new': (el) => openEntryModal(null, { projectId: el.dataset.project || '', date: el.dataset.date || '' }),
  'entry:edit': (el) => { const e = state.db.entries.find((x) => x.id === el.dataset.id); if (e) openEntryModal(e); },
  'chart:table': (el) => tableToggleHandler(el),
  'diag:open': () => openDiagnostics(),
  'nav:toggle': () => document.body.classList.toggle('nav-open'),
  'sync:now': async () => { await syncNow({ quiet: false }); toast('Bijgewerkt met de laatste wijzigingen', 'success', { timeout: 1800 }); },
  'app:logout': () => {
    const wasOauth = state.session?.auth === 'oauth';
    disconnect();
    location.hash = '#/';
    render();
    toast(wasOauth ? 'Uitgelogd. Op een gedeelde computer: log ook uit op github.com, of kies “Met een ander GitHub-account inloggen”.' : 'Uitgelogd', 'info', { timeout: 6000 });
  },
  'app:switch': async () => {
    const s = state.session;
    disconnect();
    if (oauthEnabled() && s?.mode === 'github') {
      await startOAuth({ owner: s.owner, repo: s.repo, branch: s.branch, remember: false, switchAccount: true });
      return;
    }
    location.hash = '#/';
    render();
    toast('Log in met je eigen GitHub-account of je eigen token', 'info');
  },
  'usermenu:toggle': (el) => {
    const menu = el.parentElement.querySelector('.menu');
    const open = menu.hidden;
    menu.hidden = !open;
    el.setAttribute('aria-expanded', String(open));
  },
};
for (const r of ROUTES) Object.assign(actions, r.view.actions || {});

function handle(type) {
  return (ev) => {
    const attr = type === 'click' ? 'data-action' : `data-on-${type}`;
    const el = ev.target.closest?.(`[${attr}]`);
    if (!el) return;
    const name = el.getAttribute(attr);
    const fn = actions[name];
    if (!fn) return;
    if (type === 'click' && (el.tagName === 'A' || el.tagName === 'BUTTON')) ev.preventDefault();
    Promise.resolve(fn(el, ev)).catch((e) => { console.error(e); toast(e.message || String(e), 'error'); });
  };
}
document.addEventListener('click', (ev) => {
  // gebruikersmenu sluiten bij klikken ernaast
  const m = document.querySelector('.user-menu .menu:not([hidden])');
  if (m && !ev.target.closest('.user-menu')) { m.hidden = true; m.parentElement.querySelector('.user-chip')?.setAttribute('aria-expanded', 'false'); }
  if (m && ev.target.closest('.menu [data-action]')) m.hidden = true;
});
document.addEventListener('click', handle('click'));
document.addEventListener('change', handle('change'));
document.addEventListener('input', handle('input'));
document.addEventListener('submit', (ev) => {
  ev.preventDefault(); // formulieren worden nooit "echt" verstuurd
  const el = ev.target.closest('[data-on-submit]');
  if (!el) return;
  const fn = actions[el.getAttribute('data-on-submit')];
  if (fn) Promise.resolve(fn(el, ev)).catch((e) => toast(e.message || String(e), 'error'));
});

/* ---------- Routering & rendering ---------- */
function currentRoute() {
  const path = (location.hash || '#/').slice(1).split('?')[0] || '/';
  for (const r of ROUTES) {
    const m = path.match(r.re);
    if (m) return { ...r, params: m.slice(1).map(decodeURIComponent) };
  }
  return { ...ROUTES[0], params: [] };
}

function brandHtml() {
  const logo = CONFIG.logo ? `<img class="brand-logo" src="${esc(CONFIG.logo)}" alt="${esc(CONFIG.orgName)}">` : `<span class="brand-org">${esc(CONFIG.orgName)}</span>`;
  return `<a class="brand" href="#/">${logo}<span class="brand-sep"></span><span class="brand-app">${esc(CONFIG.appName)}</span></a>`;
}

function shellHtml() {
  const repo = state.backend?.kind === 'github' ? `${state.backend.owner}/${state.backend.repo}` : null;
  return `<div class="shell">
    <aside class="sidebar">
      ${brandHtml()}
      <div class="team-name">${esc(state.db.settings.teamName || '')}</div>
      <nav class="nav">${NAV.map((n) => `<a href="${n.href}" data-nav="${n.key}">${icon(n.icon)}<span>${n.label}</span></a>`).join('')}</nav>
      <div class="sidebar-foot">
        ${isDemo() ? `<div class="demo-flag">${icon('info')}<span>Demomodus — data staat alleen in deze browser</span></div>` : `<a class="repo-link" href="${esc(state.backend.historyUrl)}" target="_blank" rel="noopener">${icon('github')}<span>${esc(repo)}<small>branch ${esc(state.backend.branch)}</small></span></a>`}
      </div>
    </aside>
    <div class="nav-scrim" data-action="nav:toggle"></div>
    <div class="main-col">
      <header class="topbar">
        <button class="icon-btn menu-btn" data-action="nav:toggle" aria-label="Menu">${icon('menu')}</button>
        <div class="topbar-title" id="page-title"></div>
        <div class="topbar-right">
          <button class="btn btn-ghost btn-sm task-add-btn" data-action="task:new" title="Taak toevoegen (sneltoets T)">${icon('tasks')}<span>Taak</span><kbd>T</kbd></button>
          <div id="timer-pill"></div>
          <button class="sync" id="sync-ind" data-action="sync:now"></button>
          <div class="user-menu">
            <button class="user-chip" data-action="usermenu:toggle" aria-haspopup="true" aria-expanded="false" title="Ingelogd als @${esc(state.user?.login || '')}">${avatar(state.user?.login, { size: 32, title: false })}<span class="user-name">${esc(personName(state.user?.login))}<small>@${esc(state.user?.login || '')}</small></span>${icon('chevronDown')}</button>
            <div class="menu" role="menu" hidden>
              <div class="menu-head">${avatar(state.user?.login, { size: 40, title: false })}<div><b>${esc(personName(state.user?.login))}</b><small>@${esc(state.user?.login || '')} · ${isDemo() ? 'demo' : state.session?.auth === 'oauth' ? 'via GitHub' : 'via token'}</small></div></div>
              <p class="menu-note">${isDemo() ? 'Je werkt met voorbeelddata in deze browser.' : 'Alles wat je opslaat, staat op naam van dit GitHub-account.'}</p>
              ${!isDemo() ? `<button role="menuitem" data-action="app:switch">${icon('users')}Wissel van account</button>` : ''}
              ${!isDemo() ? `<button role="menuitem" data-action="diag:open">${icon('check')}Verbinding &amp; rechten</button>` : ''}
              <button role="menuitem" data-action="app:logout">${icon('logout')}${isDemo() ? 'Demo verlaten' : 'Uitloggen'}</button>
            </div>
          </div>
        </div>
      </header>
      <div id="banner"></div>
      <main id="main" tabindex="-1"></main>
    </div>
  </div>`;
}

function timerPillHtml() {
  const t = myTimer();
  if (!t) {
    return `<button class="btn btn-gold btn-sm timer-start-btn" data-action="entry:new" title="Uren handmatig toevoegen">${icon('plus')}<span>Uren</span></button>`;
  }
  const p = projectById(t.projectId);
  return `<div class="timer-pill${t.unsynced ? ' unsynced' : ''}" title="${t.unsynced ? 'Timer loopt alleen op dit apparaat' : 'Timer loopt — zichtbaar voor je team'}">
    <span class="pulse"></span>
    <a href="#/uren" class="timer-pill-proj">${esc(p?.name || 'Project')}</a>
    <span class="timer-pill-time" data-tick-elapsed>${fmtElapsed(elapsedMs(t))}</span>
    <button class="icon-btn stop" data-action="timer:stop" aria-label="Timer stoppen" title="Stoppen en vastleggen">${icon('stop')}</button>
  </div>`;
}

function syncHtml() {
  const s = state.sync;
  const map = {
    saving: ['saving', 'Opslaan…', 'refresh'],
    syncing: ['saving', 'Bijwerken…', 'refresh'],
    error: ['error', 'Fout bij synchroniseren', 'alert'],
    offline: ['error', 'Offline', 'alert'],
    ok: ['ok', s.last ? `Bijgewerkt ${timeAgo(s.last)}` : 'Gesynchroniseerd', 'check'],
    idle: ['ok', 'Gereed', 'check'],
  };
  const [cls, label, ic] = map[s.status] || map.idle;
  const title = s.error ? `${s.error} — klik om opnieuw te proberen` : `${isDemo() ? 'Demodata in deze browser' : 'Gesynchroniseerd met GitHub'} — klik om te verversen`;
  return { cls, html: `${icon(ic)}<span>${esc(label)}</span>`, title };
}

let lastRouteKey = null;
let pendingRender = false;

export function render() {
  const app = document.getElementById('app');
  if (!state.session) { app.innerHTML = renderLogin(); document.title = `${CONFIG.appName} · Inloggen`; return; }
  if (!state.ready) { app.innerHTML = '<div class="boot"><div class="boot-spinner"></div><p>Gegevens ophalen uit GitHub…</p></div>'; return; }
  if (state.needsInit) { app.innerHTML = renderInit(); return; }
  if (!app.querySelector('.shell')) app.innerHTML = shellHtml();
  const route = currentRoute();
  const routeKey = location.hash;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === route.nav));
  const main = document.getElementById('main');
  const scroll = routeKey === lastRouteKey ? window.scrollY : 0;
  let html;
  try { html = route.view.render(...route.params); } catch (e) { console.error(e); html = `<div class="card pad"><h2>Er ging iets mis</h2><p>${esc(e.message)}</p></div>`; }
  main.innerHTML = html;
  const title = typeof route.view.title === 'function' ? route.view.title(...route.params) : route.view.title;
  const inMeeting = !!route.view.inMeeting?.(...route.params);
  document.body.classList.toggle('in-meeting', inMeeting);
  if (!inMeeting) document.body.classList.remove('presenting');
  document.getElementById('page-title').innerHTML = `<h1>${esc(title)}</h1>`;
  document.title = `${title} · ${CONFIG.appName}`;
  updateChrome();
  mountCharts(main);
  if (routeKey !== lastRouteKey) { setPollFast(false); window.scrollTo(0, 0); document.body.classList.remove('nav-open'); } else window.scrollTo(0, scroll);
  lastRouteKey = routeKey;
  route.view.mount?.(main, ...route.params);
  pendingRender = false;
}

function updateChrome() {
  const pill = document.getElementById('timer-pill');
  if (pill) pill.innerHTML = timerPillHtml();
  const taskNav = document.querySelector('[data-nav="taken"]');
  if (taskNav) {
    const n = state.ready ? myUrgentCount() : 0;
    let b = taskNav.querySelector('.nav-badge');
    if (n && !b) { b = document.createElement('span'); b.className = 'nav-badge'; taskNav.appendChild(b); }
    if (b) { if (n) { b.textContent = String(n); b.title = `${n} taken voor vandaag of te laat`; } else b.remove(); }
  }
  const projNav = document.querySelector('[data-nav="projecten"]');
  if (projNav) {
    const n = state.ready ? totalUnread() : 0;
    let b = projNav.querySelector('.nav-badge');
    if (n && !b) { b = document.createElement('span'); b.className = 'nav-badge'; projNav.appendChild(b); }
    if (b) { if (n) { b.textContent = n > 99 ? '99+' : String(n); b.title = `${n} ongelezen berichten`; } else b.remove(); }
  }
  const meetNav = document.querySelector('[data-nav="overleg"]');
  if (meetNav) {
    const live = state.ready && meetingLive();
    let b = meetNav.querySelector('.nav-badge');
    if (live && !b) { b = document.createElement('span'); b.className = 'nav-badge live'; b.textContent = 'live'; b.title = 'Er loopt nu een overleg'; meetNav.appendChild(b); }
    if (!live && b) b.remove();
  }
  const banner = document.getElementById('banner');
  if (banner) {
    banner.innerHTML = state.readOnly
      ? `<div class="banner">${icon('lock')}<span><b>Alleen-lezen.</b> Je kunt alles bekijken, maar opslaan lukt nog niet${state.readOnly.code === 'role' ? ': je account heeft alleen leesrechten' : state.readOnly.code === 'sso' ? ': je token is nog niet geautoriseerd voor single sign-on' : ''}.</span><button class="btn btn-sm btn-gold" data-action="diag:open">${icon('info')}Wat kan ik doen?</button></div>`
      : '';
  }
  const ind = document.getElementById('sync-ind');
  if (ind) { const s = syncHtml(); ind.className = `sync sync-${s.cls}`; ind.innerHTML = s.html; ind.title = s.title; }
}

/** Niet her-renderen terwijl iemand aan het typen is: wacht tot het veld de focus verliest. */
function safeRender() {
  if (uiLock.dragging) { pendingRender = true; updateChrome(); return; } // niet verversen midden in het slepen
  const a = document.activeElement;
  const main = document.getElementById('main');
  if (main && a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
    // Een leeg snel-invoerveld (bijv. "Nieuwe taak") mag gewoon mee-verversen; daarna komt de focus terug.
    if (a.matches('[data-soft-focus]') && !a.value) {
      const idx = [...main.querySelectorAll('[data-soft-focus]')].indexOf(a);
      render();
      main.querySelectorAll('[data-soft-focus]')[idx]?.focus({ preventScroll: true });
      return;
    }
    const route = currentRoute();
    if (route.view.update && route.view.update(main, ...route.params)) { updateChrome(); return; }
    pendingRender = true;
    updateChrome();
    return;
  }
  render();
}
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender && !document.activeElement?.matches?.('#main input, #main textarea, #main select')) render(); }, 50));

subscribe((reason) => {
  if (reason === 'sync') { updateChrome(); return; }
  if (state.ready && state.session) {
    const route = currentRoute();
    const viewing = route.view === project && document.visibilityState === 'visible' ? route.view.currentChat?.() : null;
    checkNewMessages({ viewingPid: viewing });
    checkNewTasks();
  }
  safeRender();
});

window.addEventListener('pp:read', () => updateChrome());

// Sneltoets T: taak toevoegen (niet tijdens typen of als er al een venster open is)
document.addEventListener('keydown', (e) => {
  if (e.key !== 't' && e.key !== 'T') return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const el = e.target;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
  if (!state.ready || !state.session || state.needsInit || modalOpen()) return;
  e.preventDefault();
  openTaskModal();
});

setOpenChatHook((pid) => {
  project.openTab(pid, 'chat');
  const target = `#/project/${pid}`;
  if (location.hash === target) render(); else location.hash = target;
});

window.addEventListener('hashchange', () => render());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.ready) syncNow().catch(() => {}); });

// Klok: lopende timers bijwerken zonder hele pagina te renderen
setInterval(() => {
  const t = myTimer();
  document.querySelectorAll('[data-tick-elapsed]').forEach((el) => { el.textContent = fmtElapsed(elapsedMs(t)); });
  document.querySelectorAll('[data-live-since]').forEach((el) => { el.textContent = fmtElapsed(Date.now() - new Date(el.dataset.liveSince).getTime()); });
  if (document.title && t) {
    const base = document.title.replace(/^⏱ [\d:]+ · /, '');
    document.title = `⏱ ${fmtElapsed(elapsedMs(t))} · ${base}`;
  } else if (document.title.startsWith('⏱')) document.title = document.title.replace(/^⏱ [\d:]+ · /, '');
}, 1000);
setInterval(() => updateChrome(), 30000);

/* ---------- Start ---------- */
export async function boot(session, { fresh = false } = {}) {
  try {
    state.session = session;
    state.ready = false;
    render();
    await connect(session);
    if (session.mode !== 'demo') saveSession(session);
    else saveSession({ mode: 'demo', remember: true });
    startPolling();
    render();
    checkNewMessages();
    checkNewTasks();
    if (fresh && state.user) toast(`Ingelogd als ${personName(state.user.login)} (@${state.user.login})`, 'success', { timeout: 3500 });
  } catch (e) {
    console.error(e);
    state.session = null;
    state.ready = false;
    if (e.code === 'auth') disconnect();
    render();
    if (session.mode === 'github' && ['notfound', 'forbidden', 'sso', 'empty'].includes(e.code)) {
      openDiagnostics({ session });
    } else {
      toast(e.message || 'Inloggen mislukt', 'error', session.mode === 'github' && e.code !== 'offline' ? { action: { label: 'Controleren', run: () => openDiagnostics({ session }) } } : {});
    }
    return false;
  }
  return true;
}

setRenderer(() => render());
initTooltip();

async function start() {
  // Terug van GitHub na "Inloggen met GitHub"?
  if (oauthEnabled() && /[?&](code|error)=/.test(location.search)) {
    document.getElementById('app').innerHTML = '<div class="boot"><div class="boot-spinner"></div><p>Inloggen via GitHub…</p></div>';
    try {
      const session = await completeOAuthIfPresent();
      if (session) { await boot(session, { fresh: true }); return; }
    } catch (e) {
      render();
      toast(e.message || 'Inloggen via GitHub mislukt', 'error');
      return;
    }
  }
  const saved = loadSession();
  if (saved) boot(saved); else render();
}
start();

// Waarschuwen bij sluiten als er een niet-gesynchroniseerde timer loopt of er wordt opgeslagen
window.addEventListener('beforeunload', (e) => {
  if (state.sync.status === 'saving') { e.preventDefault(); e.returnValue = ''; }
});

export { anyModalOpen };
