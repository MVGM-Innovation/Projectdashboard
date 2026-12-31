// Herbruikbare onderdelen voor meerdere schermen.

import { state, me, projectById, personName, sortedProjects, PROJECT_STATUS } from '../store.js';
import {
  esc, fmtDuration, fmtHours, fmtElapsed, timeAgo, timeKey, fmtDate, fmtDateShort, dateKey, fmtDayLong, plural,
} from '../util.js';
import { icon, avatar, projectLabel, healthBadge, projectDot } from '../ui.js';
import { myTimer, elapsedMs, phaseOptions, workTypeOptions, updateRunningTimer, startTimerFlow } from '../timer.js';
import { projectStats } from '../stats.js';
import { progress } from '../charts.js';

/* ---------- Timerkaart ---------- */
const draft = { projectId: '', phaseId: '', workType: '', description: '' };

export function timerCard({ compact = false } = {}) {
  const t = myTimer();
  const projOpts = (sel) => `<option value="">— Kies een project —</option>${sortedProjects().filter((p) => p.status === 'actief' || p.status === 'gepland' || p.id === sel).map((p) => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}`;
  if (t) {
    const p = projectById(t.projectId);
    return `<div class="card timer-card running${compact ? ' compact' : ''}">
      <div class="timer-head"><span class="pulse"></span><span class="eyebrow">Timer loopt${t.unsynced ? ' · alleen op dit apparaat' : ' · zichtbaar voor je team'}</span></div>
      <div class="timer-main">
        <div class="timer-display" data-tick-elapsed>${fmtElapsed(elapsedMs(t))}</div>
        <button class="btn btn-stop btn-lg" data-action="timer:stop">${icon('stop')}Stop &amp; vastleggen</button>
      </div>
      <form class="timer-fields">
        <label class="field"><span>Project</span><select name="projectId" data-on-change="timercard:live-project">${projOpts(t.projectId)}</select></label>
        <label class="field"><span>Fase</span><select name="phaseId" data-on-change="timercard:live-field">${phaseOptions(t.projectId, t.phaseId)}</select></label>
        <label class="field"><span>Soort werk</span><select name="workType" data-on-change="timercard:live-field">${workTypeOptions(t.workType)}</select></label>
        <label class="field span-3"><span>Waar werk je aan?</span><input type="text" name="description" maxlength="500" value="${esc(t.description || '')}" placeholder="Korte beschrijving…" data-on-input="timercard:live-desc" data-on-change="timercard:live-field"></label>
      </form>
      <div class="timer-foot muted small">Gestart om ${esc(timeKey(t.startedAt))}${p ? ` · ${projectDot(p.color)} ${esc(p.name)}` : ''}</div>
    </div>`;
  }
  return `<div class="card timer-card${compact ? ' compact' : ''}">
    <div class="timer-head"><span class="eyebrow">${icon('clock')}Timer</span><button class="btn btn-ghost btn-sm" data-action="entry:new">${icon('plus')}Uren handmatig toevoegen</button></div>
    <form class="timer-fields" data-on-submit="timercard:start">
      <label class="field span-2"><span>Project</span><select name="projectId" data-on-change="timercard:draft-project">${projOpts(draft.projectId)}</select></label>
      <label class="field"><span>Fase</span><select name="phaseId" data-on-change="timercard:draft">${phaseOptions(draft.projectId, draft.phaseId)}</select></label>
      <label class="field span-2"><span>Waar ga je aan werken?</span><input type="text" name="description" maxlength="500" value="${esc(draft.description)}" placeholder="Optioneel — kan ook bij het stoppen" data-on-input="timercard:draft"></label>
      <label class="field"><span>Soort werk</span><select name="workType" data-on-change="timercard:draft">${workTypeOptions(draft.workType)}</select></label>
      <div class="timer-go"><button class="btn btn-gold btn-lg" type="submit">${icon('play')}Start timer</button></div>
    </form>
  </div>`;
}

let descT;
export const timerCardActions = {
  'timercard:draft': (el) => { draft[el.name] = el.value; },
  'timercard:draft-project': (el) => {
    draft.projectId = el.value;
    const form = el.form;
    const p = projectById(el.value);
    const today = dateKey(new Date());
    const cur = p?.phases?.find((ph) => ph.start <= today && ph.end >= today);
    draft.phaseId = cur?.id || '';
    form.elements.phaseId.innerHTML = phaseOptions(el.value, draft.phaseId);
  },
  'timercard:start': async (form) => {
    const projectId = form.elements.projectId.value;
    if (!projectId) { form.elements.projectId.focus(); form.elements.projectId.classList.add('invalid'); return; }
    const ok = await startTimerFlow({ projectId, phaseId: form.elements.phaseId.value || null, workType: form.elements.workType.value, description: form.elements.description.value.trim() });
    if (ok) { draft.description = ''; }
  },
  'timercard:live-desc': (el) => {
    clearTimeout(descT);
    updateRunningTimer({ description: el.value });
    descT = setTimeout(() => {}, 0);
  },
  'timercard:live-field': (el) => updateRunningTimer({ [el.name]: el.name === 'description' ? el.value.trim() : el.value || null }, { commit: true }),
  'timercard:live-project': (el) => {
    const p = projectById(el.value);
    if (!p) return;
    const today = dateKey(new Date());
    const cur = p.phases?.find((ph) => ph.start <= today && ph.end >= today);
    el.form.elements.phaseId.innerHTML = phaseOptions(p.id, cur?.id);
    updateRunningTimer({ projectId: p.id, phaseId: cur?.id || null }, { commit: true });
  },
};

/* ---------- Live: wie werkt nu waaraan ---------- */
export function liveList() {
  const timers = Object.entries(state.db.live).sort((a, b) => (a[1].startedAt < b[1].startedAt ? -1 : 1));
  if (!timers.length) return `<p class="muted small empty-line">Er loopt op dit moment geen timer bij het team.</p>`;
  return `<ul class="live-list">${timers.map(([login, t]) => {
    const p = projectById(t.projectId);
    const ph = p?.phases?.find((x) => x.id === t.phaseId);
    return `<li>
      ${avatar(login, { size: 34 })}
      <div class="live-body">
        <div class="live-who"><b>${esc(personName(login))}</b>${login === me() ? ' <span class="tag">jij</span>' : ''}</div>
        <div class="live-what">${projectLabel(p)}${ph ? `<span class="muted"> · ${esc(ph.name)}</span>` : ''}</div>
        ${t.description ? `<div class="live-desc">${esc(t.description)}</div>` : ''}
      </div>
      <div class="live-time"><span class="pulse"></span><span data-live-since="${esc(t.startedAt)}">${fmtElapsed(Date.now() - new Date(t.startedAt).getTime())}</span></div>
    </li>`;
  }).join('')}</ul>`;
}

/* ---------- Activiteit ---------- */
const statusLabel = (s) => PROJECT_STATUS[s]?.label || s;

export function activityText(ev) {
  const p = projectById(ev.projectId);
  const plink = p ? projectLabel(p) : `<b>${esc(ev.name || 'een project')}</b>`;
  switch (ev.type) {
    case 'entry.add': return `logde <b>${esc(fmtDuration(ev.minutes))}</b> op ${plink}`;
    case 'entry.edit': return `paste een registratie aan op ${plink}${ev.prevMinutes != null && ev.prevMinutes !== ev.minutes ? ` <span class="muted">(${esc(fmtDuration(ev.prevMinutes))} → ${esc(fmtDuration(ev.minutes))})</span>` : ''}`;
    case 'entry.delete': return `verwijderde <b>${esc(fmtDuration(ev.minutes))}</b> van ${plink}`;
    case 'project.create': return `maakte project ${plink} aan${ev.steps ? ` <span class="muted">(met ${esc(plural(ev.steps, 'stap', 'stappen'))})</span>` : ''}`;
    case 'project.plan': return `maakte een stappenplan voor ${plink} <span class="muted">(${esc(plural(ev.steps || 0, 'stap', 'stappen'))})</span>`;
    case 'project.replan': return `werkte de planning van ${plink} bij${ev.to && ev.from !== ev.to ? ` <span class="muted">(einddatum ${ev.from ? `${esc(fmtDateShort(ev.from))} → ` : ''}${esc(fmtDateShort(ev.to))})</span>` : ''}`;
    case 'project.checkin': return `deed de weekcheck van ${plink}: <b>${esc({ goed: 'loopt goed', letop: 'let op', vast: 'loopt vast' }[ev.mood] || '')}</b>${ev.steps ? ` <span class="muted">(${esc(plural(ev.steps, 'stap', 'stappen'))} afgevinkt)</span>` : ''}`;
    case 'milestone.phase': return `rondde fase <b>${esc(ev.phase || '')}</b> af in ${plink}`;
    case 'project.update': return `wijzigde ${esc((ev.fields || []).join(', ') || 'gegevens')} van ${plink}`;
    case 'project.status': return `zette ${plink} van <i>${esc(statusLabel(ev.from))}</i> op <b>${esc(statusLabel(ev.to))}</b>`;
    case 'project.archive': return `archiveerde ${plink}`;
    case 'project.unarchive': return `haalde ${plink} terug uit het archief`;
    case 'project.delete': return `verwijderde project <b>${esc(ev.name)}</b>`;
    case 'milestone.done': return `rondde mijlpaal <b>${esc(ev.milestone)}</b> af in ${plink}`;
    case 'settings.update': return 'wijzigde de instellingen';
    case 'task.create': return `maakte taak <b>${esc(ev.title || '')}</b>${ev.assignee && ev.assignee !== ev.user ? ` voor <b>${esc(personName(ev.assignee))}</b>` : ''}${p ? ` in ${plink}` : ''}`;
    case 'task.assign': return `gaf taak <b>${esc(ev.title || '')}</b> aan <b>${esc(personName(ev.assignee))}</b>${p ? ` in ${plink}` : ''}`;
    case 'task.done': return `rondde taak <b>${esc(ev.title || '')}</b> af${p ? ` in ${plink}` : ''}`;
    case 'note.create': return `maakte notitie <b>${esc(ev.title || '')}</b> in ${plink}`;
    case 'note.edit': return `werkte notitie <b>${esc(ev.title || '')}</b> bij in ${plink}`;
    case 'note.delete': return `verwijderde notitie <b>${esc(ev.title || '')}</b> uit ${plink}`;
    case 'meeting.start': return `startte het overleg <a href="#/overleg/${esc(ev.meetingId)}"><b>${esc(ev.title || '')}</b></a>`;
    case 'meeting.finish': return `rondde het overleg <a href="#/overleg/${esc(ev.meetingId)}"><b>${esc(ev.title || '')}</b></a> af <span class="muted">(${esc(plural(ev.decisions || 0, 'besluit', 'besluiten'))}, ${esc(plural(ev.actions || 0, 'actiepunt', 'actiepunten'))})</span>`;
    case 'meeting.decision': return `legde in het overleg een besluit vast${p ? ` over ${plink}` : ''}: <b>“${esc(ev.text || '')}”</b>`;
    case 'meeting.agenda': return `zette <b>${esc(ev.title || '')}</b> op de agenda van het overleg${p ? ` (${plink})` : ''}`;
    default: return esc(ev.type);
  }
}

const typeIcon = (t) => (t.startsWith('entry') ? 'clock' : t.startsWith('milestone') ? 'flag' : t.startsWith('settings') ? 'settings' : t.startsWith('note') ? 'note' : t.startsWith('task') ? 'tasks' : t.startsWith('meeting') ? 'meeting' : 'folder');

export function activityList(events, { showDate = false } = {}) {
  if (!events.length) return '<p class="muted small empty-line">Nog geen activiteit.</p>';
  return `<ul class="feed">${events.map((ev) => `
    <li class="feed-item type-${esc(ev.type.split('.')[0])}">
      ${avatar(ev.user, { size: 32 })}
      <div class="feed-body">
        <div class="feed-line"><b>${esc(personName(ev.user))}</b> ${activityText(ev)}</div>
        ${ev.description && ev.type !== 'project.update' ? `<div class="feed-desc">“${esc(ev.description)}”</div>` : ''}
        <div class="feed-meta" title="${esc(fmtDate(ev.ts, { dateStyle: 'full', timeStyle: 'short' }))}"><span class="feed-ic">${icon(typeIcon(ev.type))}</span>${esc(showDate ? timeKey(ev.ts) : timeAgo(ev.ts))}${ev.source === 'timer' ? ' · via timer' : ev.source === 'handmatig' ? ' · handmatig' : ''}</div>
      </div>
    </li>`).join('')}</ul>`;
}

/* ---------- Urentabel ---------- */
export function entriesTable(entries, { showUser = true, showProject = true, groupByDay = false, editable = true, limit = 300 } = {}) {
  if (!entries.length) return '<p class="muted small empty-line">Geen registraties in deze selectie.</p>';
  const rows = entries.slice(0, limit);
  const head = `<tr><th>Datum</th><th>Tijd</th><th class="num">Duur</th>${showProject ? '<th>Project</th>' : ''}<th>Fase / soort</th><th>Omschrijving</th>${showUser ? '<th>Wie</th>' : ''}<th></th></tr>`;
  const row = (e) => {
    const p = projectById(e.projectId);
    const ph = p?.phases?.find((x) => x.id === e.phaseId);
    const mine = e.user === me();
    return `<tr>
      <td class="nowrap">${esc(fmtDate(e.start, { weekday: 'short', day: 'numeric', month: 'short' }))}</td>
      <td class="nowrap muted">${esc(timeKey(e.start))}–${esc(timeKey(e.end))}</td>
      <td class="num nowrap"><b>${esc(fmtDuration(e.minutes))}</b></td>
      ${showProject ? `<td>${projectLabel(p)}</td>` : ''}
      <td class="muted small">${esc([ph?.name, e.workType].filter(Boolean).join(' · ') || '—')}</td>
      <td class="desc">${esc(e.description)}${e.updatedAt ? ' <span class="muted small" title="Aangepast">(aangepast)</span>' : ''}</td>
      ${showUser ? `<td>${avatar(e.user, { size: 24 })}</td>` : ''}
      <td class="actions">${editable && mine ? `<button class="icon-btn" data-action="entry:edit" data-id="${esc(e.id)}" aria-label="Bewerken" title="Bewerken">${icon('edit')}</button>` : ''}</td>
    </tr>`;
  };
  let body = '';
  if (groupByDay) {
    let cur = null;
    const totals = new Map();
    for (const e of rows) { const k = dateKey(e.start); totals.set(k, (totals.get(k) || 0) + e.minutes); }
    for (const e of rows) {
      const k = dateKey(e.start);
      if (k !== cur) { cur = k; body += `<tr class="group"><td colspan="${6 + (showProject ? 1 : 0) + (showUser ? 1 : 0)}"><span>${esc(fmtDayLong(e.start))}</span><b>${esc(fmtDuration(totals.get(k)))}</b></td></tr>`; }
      body += row(e);
    }
  } else body = rows.map(row).join('');
  const more = entries.length > limit ? `<p class="muted small pad-s">Eerste ${limit} van ${entries.length} registraties getoond. Gebruik Rapportages voor het volledige overzicht of een export.</p>` : '';
  return `<div class="table-wrap"><table class="table">${head}${body}</table></div>${more}`;
}

/* ---------- Projectstatus-tabel ---------- */
export function projectHealthTable(projects, { now = new Date() } = {}) {
  if (!projects.length) return '<p class="muted small empty-line">Geen projecten.</p>';
  return `<div class="table-wrap"><table class="table health-table">
    <tr><th>Project</th><th>Status</th><th class="w-progress">Budget vs. doorlooptijd</th><th class="num">Uren</th><th>Deadline · prognose</th></tr>
    ${projects.map((p) => {
      const s = projectStats(p, now);
      const tone = s.healthInfo.tone;
      return `<tr>
        <td>${projectLabel(p)}${p.client ? `<div class="muted small">${esc(p.client)}</div>` : ''}</td>
        <td>${healthBadge(s.health)}</td>
        <td class="w-progress">${progress(s.budgetPct, s.timePct, { tone, label: p.name })}</td>
        <td class="num nowrap"><b>${fmtHours(s.spent)}</b><span class="muted"> / ${s.budget ? fmtHours(s.budget) : '—'} u</span></td>
        <td class="nowrap"><b>${s.end ? esc(fmtDateShort(s.end)) : '—'}</b>${s.forecastEnd && p.status !== 'afgerond' ? `<div class="small ${s.health === 'slow' ? 'text-warning' : 'muted'}">klaar ± ${esc(fmtDateShort(s.forecastEnd))}</div>` : ''}</td>
      </tr>`;
    }).join('')}
  </table></div>`;
}

export function kpi({ label, value, unit = '', sub = '', icon: ic = null, tone = '' }) {
  return `<div class="kpi ${tone ? `tone-${tone}` : ''}">
    <div class="kpi-label">${ic ? icon(ic) : ''}${esc(label)}</div>
    <div class="kpi-value">${value}${unit ? `<span class="kpi-unit">${esc(unit)}</span>` : ''}</div>
    ${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
  </div>`;
}

export function cardHead(title, right = '', sub = '') {
  return `<div class="card-head"><div><h2>${esc(title)}</h2>${sub ? `<p class="card-sub">${sub}</p>` : ''}</div><div class="card-tools">${right}</div></div>`;
}

export const tableToggleBtn = () => `<button class="btn btn-ghost btn-sm" data-action="chart:table" aria-pressed="false" title="Toon als tabel">${icon('table')}Tabel</button>`;

export function weeklyTable(w) {
  const rows = w.series.map((s) => `<tr><td><span class="lg-sw" style="--c:${s.color}"></span> ${esc(s.name)}</td>${s.values.map((v) => `<td class="num">${v ? fmtHours(v) : '·'}</td>`).join('')}<td class="num"><b>${fmtHours(s.values.reduce((a, b) => a + b, 0))}</b></td></tr>`).join('');
  const totals = w.categories.map((_, i) => w.series.reduce((a, s) => a + s.values[i], 0));
  return `<div class="table-wrap"><table class="table compact"><tr><th>Project</th>${w.categories.map((c) => `<th class="num">${esc(c)}</th>`).join('')}<th class="num">Totaal</th></tr>${rows}<tr class="total"><td>Totaal (uren)</td>${totals.map((v) => `<td class="num">${fmtHours(v)}</td>`).join('')}<td class="num">${fmtHours(totals.reduce((a, b) => a + b, 0))}</td></tr></table></div>`;
}
