// Activiteit: wie heeft wanneer wat gelogd — plus de echte Git-historie van de data-branch.

import { state, personName, sortedProjects, rerender, isDemo } from '../store.js';
import { esc, groupBy, dateKey, fmtDayLong, timeKey, timeAgo, fmtDuration, sum, startOfDay, addDays } from '../util.js';
import { icon, avatar } from '../ui.js';
import { activityList, cardHead } from './components.js';
import { download, toCSV } from '../export.js';

const view = { source: 'app', user: '', project: '', type: '', limit: 60, commits: null, loading: false, error: null };

const TYPES = [['', 'Alle soorten'], ['entry', 'Urenregistraties'], ['project', 'Projectwijzigingen'], ['milestone', 'Mijlpalen'], ['note', 'Notities'], ['task', 'Taken'], ['meeting', 'Overleg'], ['settings', 'Instellingen']];

function filtered() {
  return state.db.events.filter((e) => (!view.user || e.user === view.user) && (!view.project || e.projectId === view.project) && (!view.type || e.type.startsWith(view.type)));
}

async function loadCommits() {
  view.loading = true; view.error = null; rerender();
  try { view.commits = await state.backend.recentCommits(); } catch (e) { view.error = e.message; }
  view.loading = false; rerender();
}

function commitsHtml() {
  if (view.loading) return '<div class="loading-line"><div class="boot-spinner small"></div>Historie ophalen bij GitHub…</div>';
  if (view.error) return `<div class="notice error">${icon('alert')}<span>${esc(view.error)}</span></div>`;
  if (!view.commits) return '';
  if (!view.commits.length) return '<p class="muted small empty-line">Nog geen commits.</p>';
  const days = groupBy(view.commits, (c) => dateKey(c.date));
  return [...days.entries()].map(([day, list]) => `
    <div class="day-group"><h3 class="day-h">${esc(fmtDayLong(day))}</h3>
      <ul class="commits">${list.map((c) => `<li>
        ${c.avatarUrl ? `<span class="avatar" style="--s:28px;--h:200"><img src="${esc(c.avatarUrl)}&s=56" alt=""></span>` : avatar(c.login, { size: 28 })}
        <div class="commit-body"><div class="commit-msg">${esc(c.message.split('\n')[0])}</div><div class="muted small"><b>${esc(personName(c.login))}</b> (@${esc(c.login)}) · ${esc(timeKey(c.date))}${c.verified ? ' · <span class="badge tone-good">geverifieerd</span>' : ''}</div></div>
        ${c.url ? `<a class="commit-sha" href="${esc(c.url)}" target="_blank" rel="noopener" title="Bekijk wijziging op GitHub">${esc(c.sha.slice(0, 7))}${icon('external')}</a>` : ''}
      </li>`).join('')}</ul>
    </div>`).join('');
}

export default {
  title: 'Activiteit',
  render() {
    const list = filtered();
    const people = [...state.db.people.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
    const shown = list.slice(0, view.limit);
    const days = groupBy(shown, (e) => dateKey(e.ts));
    // Week-samenvatting: logs per persoon afgelopen 7 dagen
    const since = addDays(startOfDay(new Date()), -6);
    const recentLogs = state.db.events.filter((e) => e.type === 'entry.add' && new Date(e.ts) >= since);
    const perUser = [...groupBy(recentLogs, (e) => e.user).entries()].map(([u, evs]) => ({ u, n: evs.length, m: sum(evs, (e) => e.minutes), last: evs[0].ts })).sort((a, b) => b.m - a.m);
    return `
      <nav class="tabs">
        <button class="${view.source === 'app' ? 'active' : ''}" data-action="activity:source" data-source="app">${icon('activity')}Activiteit</button>
        <button class="${view.source === 'git' ? 'active' : ''}" data-action="activity:source" data-source="git">${icon('github')}Git-historie</button>
      </nav>
      ${view.source === 'app' ? `
      <section class="grid grid-main">
        <div class="card">
          <div class="card-head">
            <div><h2>Tijdlijn</h2><p class="card-sub">${list.length} gebeurtenissen</p></div>
            <div class="card-tools wrap">
              <select data-on-change="activity:filter" data-key="user" aria-label="Persoon"><option value="">Iedereen</option>${people.map((p) => `<option value="${esc(p.login)}"${view.user === p.login ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
              <select data-on-change="activity:filter" data-key="project" aria-label="Project"><option value="">Alle projecten</option>${sortedProjects({ includeArchived: true }).map((p) => `<option value="${esc(p.id)}"${view.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
              <select data-on-change="activity:filter" data-key="type" aria-label="Soort">${TYPES.map(([k, l]) => `<option value="${k}"${view.type === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
              <button class="btn btn-ghost btn-sm" data-action="activity:csv">${icon('download')}CSV</button>
            </div>
          </div>
          ${shown.length ? [...days.entries()].map(([day, evs]) => `<div class="day-group"><h3 class="day-h">${esc(fmtDayLong(day))}<span class="muted">${evs.length}</span></h3>${activityList(evs, { showDate: true })}</div>`).join('') : '<p class="muted small empty-line">Geen activiteit voor deze filters.</p>'}
          ${list.length > view.limit ? `<div class="center pad-s"><button class="btn btn-ghost" data-action="activity:more">Meer laden (${list.length - view.limit} over)</button></div>` : ''}
        </div>
        <div class="card">
          ${cardHead('Afgelopen 7 dagen', '', 'Gelogde uren per persoon')}
          ${perUser.length ? `<ul class="who-list">${perUser.map((x) => `<li>${avatar(x.u, { size: 32 })}<div><b>${esc(personName(x.u))}</b><div class="muted small">${x.n} registraties · laatst ${esc(timeAgo(x.last))}</div></div><span class="num"><b>${esc(fmtDuration(x.m))}</b></span></li>`).join('')}</ul>` : '<p class="muted small empty-line">Geen registraties deze week.</p>'}
        </div>
      </section>` : `
      <section class="card">
        <div class="card-head">
          <div><h2>Git-historie van de data</h2><p class="card-sub">Elke wijziging in de planner is een commit op naam van de GitHub-gebruiker die hem deed. Dit is de onveranderbare audit-trail.</p></div>
          <div class="card-tools">${state.backend.historyUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(state.backend.historyUrl)}" target="_blank" rel="noopener">${icon('external')}Open op GitHub</a>` : ''}<button class="btn btn-ghost btn-sm" data-action="activity:reload">${icon('refresh')}Vernieuwen</button></div>
        </div>
        ${isDemo() ? `<div class="notice">${icon('info')}<span>In de demomodus wordt de historie gesimuleerd. Met GitHub zie je hier de echte commits, met links naar elke wijziging.</span></div>` : ''}
        ${commitsHtml()}
      </section>`}`;
  },
  mount() {
    if (view.source === 'git' && !view.commits && !view.loading && !view.error) loadCommits();
  },
  actions: {
    'activity:source': (el) => { view.source = el.dataset.source; rerender(); },
    'activity:filter': (el) => { view[el.dataset.key] = el.value; view.limit = 60; rerender(); },
    'activity:more': () => { view.limit += 100; rerender(); },
    'activity:reload': () => loadCommits(),
    'activity:csv': () => {
      const cols = [
        { label: 'Tijdstip', value: (e) => `${dateKey(e.ts)} ${timeKey(e.ts)}` },
        { label: 'Medewerker', value: (e) => personName(e.user) },
        { label: 'GitHub-account', value: (e) => e.user },
        { label: 'Soort', value: (e) => e.type },
        { label: 'Project', value: (e) => state.db.projectById.get(e.projectId)?.name || e.name || '' },
        { label: 'Uren', value: (e) => (e.minutes != null ? String((e.minutes / 60).toFixed(2)).replace('.', ',') : '') },
        { label: 'Omschrijving', value: (e) => e.description || e.milestone || (e.fields || []).join(', ') || '' },
      ];
      download(`activiteit-${dateKey(new Date())}.csv`, toCSV(cols, filtered()), 'text/csv;charset=utf-8');
    },
  },
};
