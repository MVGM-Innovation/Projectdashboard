// Weekoverleg: overzicht (#/overleg) en overlegmodus (#/overleg/<id>[/<stap>]).
// Eén scherm dat het team door het overleg leidt, met alle informatie uit de planner erbij.
// Aantekeningen, besluiten en actiepunten worden direct vastgelegd; de notulen maakt de app zelf.

import {
  state, me, save, rerender, personName, projectById, projectTasks, PROJECT_STATUS, BOARD_COLUMNS,
  meetingById, openMeeting, doneMeetings, previousMeeting, meetingTasks, openAgenda, setPollFast,
} from '../store.js';
import * as ops from '../ops.js';
import {
  esc, dateKey, parseDateKey, addDays, startOfDay, startOfWeek, isoWeek, sum, fmtHours, fmtDate, fmtDateShort,
  fmtDayLong, fmtTime, timeAgo, plural, fmtElapsed,
} from '../util.js';
import {
  icon, avatar, toast, openModal, confirmDialog, busy, formData, showFormError, healthBadge, projectDot, projectLabel, anyModalOpen,
} from '../ui.js';
import { chart, hbars, progress } from '../charts.js';
import {
  projectStats, phaseStats, burnup, HEALTH, filterEntries, totalsBy,
} from '../stats.js';
import { statusLine, lastCheckin, MOODS } from '../advice.js';
import { roundPriorities } from '../scenarios.js';
import { workload } from '../plan.js';
import { guardWrite } from './diagnose.js';
import {
  scenarioCard, nextUpCard, rebalanceCard, ideaLine, prioritiesCard, undecidedCard,
} from './solutions.js';
import { taskRow, quickAdd, sortTasks, matchProject, dueInfo } from './tasks.js';
import { richText } from './collab.js';
import { activityList, kpi, cardHead } from './components.js';
import { printReport, download } from '../export.js';

/* =========================================================
   Agenda-onderdelen
   ========================================================= */
export const SECTIONS = {
  terugblik: { label: 'Actiepunten vorige keer', icon: 'tasks', minutes: 5, help: 'Wat hebben we vorige keer afgesproken, en is het gedaan?' },
  cijfers: { label: 'Sinds vorig overleg', icon: 'report', minutes: 5, help: 'Uren, voortgang en wat er gebeurd is sinds het vorige overleg.' },
  projecten: { label: 'Projectenronde', icon: 'folder', minutes: 30, help: 'Per project: hoe het loopt, wat er kan gebeuren (doorgerekend) en wat jullie afspreken.' },
  vooruit: { label: 'Vooruitblik', icon: 'calendar', minutes: 5, help: 'Deadlines en mijlpalen van de komende vier weken, of het werk past, en ideeën die op een besluit wachten.' },
  agendapunten: { label: 'Agendapunten & rondvraag', icon: 'chat', minutes: 10, help: 'Punten die het team deze week heeft aangedragen, plus de rondvraag.' },
  afsluiting: { label: 'Afronden', icon: 'check', minutes: 5, help: 'Besluiten en actiepunten nalopen. Daarna maakt de app de notulen.' },
};
const SECTION_ORDER = Object.keys(SECTIONS);
const WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const TONE_RANK = { critical: 0, warning: 1, good: 2, neutral: 3, done: 4 };

export function meetingDefaults() {
  const d = state.db.settings.meeting || {};
  const sections = Array.isArray(d.sections) && d.sections.length ? d.sections : SECTION_ORDER.map((key) => ({ key, minutes: SECTIONS[key].minutes }));
  return { weekday: Number.isInteger(d.weekday) ? d.weekday : 1, time: d.time || '10:00', sections, title: d.title || 'Innovatieteamoverleg week {week}' };
}

export function nextMeetingDate(now = new Date()) {
  const { weekday } = meetingDefaults();
  const d = startOfDay(now);
  return addDays(d, (weekday - d.getDay() + 7) % 7);
}

const plannedMinutes = (m) => sum(m.sections || [], (s) => +s.minutes || 0);
const sectionOf = (m, key) => (m.sections || []).find((s) => s.key === key);

/** Agendapunten die bij dit overleg horen. */
export function agendaFor(m) {
  return state.db.agenda.filter((a) => (m.status === 'done' ? a.meetingId === m.id : !a.meetingId || a.meetingId === m.id));
}

/** Alle stappen van het overleg, in volgorde. */
export function steps(m) {
  const out = [];
  for (const sec of m.sections || []) {
    const k = sec.key;
    if (!SECTIONS[k]) continue;
    if (k === 'projecten') {
      const ids = (m.projectIds || []).filter((id) => projectById(id));
      if (!ids.length) out.push({ key: 's:projecten', section: k });
      for (const pid of ids) out.push({ key: `p:${pid}`, section: k, projectId: pid });
    } else if (k === 'agendapunten') {
      out.push({ key: 's:agendapunten', section: k });
      for (const a of agendaFor(m)) out.push({ key: `a:${a.id}`, section: k, agendaId: a.id });
    } else out.push({ key: `s:${k}`, section: k });
  }
  return out;
}

function refLabel(m, ref) {
  if (!ref) return 'Algemeen';
  const [kind, id] = [ref.slice(0, 1), ref.slice(2)];
  if (kind === 'p') return projectById(id)?.name || m.snapshot?.[id]?.name || 'Project';
  if (kind === 'a') return state.db.agenda.find((a) => a.id === id)?.title || 'Agendapunt';
  return SECTIONS[id]?.label || id;
}
const stepLabel = (m, st) => (st ? refLabel(m, st.key) : '');

const itemOf = (m, key) => m.items?.[key] || {};
const decisionsFor = (m, key) => (m.decisions || []).filter((d) => d.ref === key);
const actionsFor = (m, key) => meetingTasks(m.id).filter((t) => (t.meetingRef || null) === key);
function hasContent(m, key) {
  const it = itemOf(m, key);
  return !!(it.discussed || (it.notes || '').trim() || decisionsFor(m, key).length || actionsFor(m, key).length);
}

/* =========================================================
   Momentopname bij de start (voor "wat is er veranderd")
   ========================================================= */
function makeSnapshot(since, now = new Date()) {
  const bySince = new Map(totalsBy(filterEntries({ from: new Date(since) }), (e) => e.projectId));
  const out = {};
  for (const p of state.db.projects) {
    if (p.archived) continue;
    const s = projectStats(p, now);
    out[p.id] = {
      name: p.name, status: p.status, health: s.health, spent: Math.round(s.spent), budget: s.budget || 0,
      budgetPct: s.budgetPct, timePct: s.timePct, end: s.end ? dateKey(s.end) : null, forecastEnd: s.forecastEnd ? dateKey(s.forecastEnd) : null, work: s.work.known ? s.work.pct : null,
      openTasks: projectTasks(p.id).filter((t) => !t.done).length, sinceMinutes: bySince.get(p.id) || 0,
    };
  }
  return out;
}

function defaultRound(now = new Date()) {
  const soon = addDays(startOfDay(now), 28);
  return state.db.projects
    .filter((p) => !p.archived && ['actief', 'onhold', 'gepland'].includes(p.status))
    .map((p) => ({ p, s: projectStats(p, now) }))
    .sort((a, b) => (TONE_RANK[a.s.healthInfo.tone] ?? 5) - (TONE_RANK[b.s.healthInfo.tone] ?? 5)
      || BOARD_COLUMNS.indexOf(a.p.status) - BOARD_COLUMNS.indexOf(b.p.status) + (a.p.status === 'actief' ? -10 : 0) - (b.p.status === 'actief' ? -10 : 0)
      || a.p.name.localeCompare(b.p.name, 'nl'))
    .map(({ p, s }) => ({ p, s, checked: p.status === 'actief' || p.status === 'onhold' || (p.status === 'gepland' && (!s.start || s.start <= soon)) }));
}

/* =========================================================
   Aantekeningen: automatisch opslaan, zonder iets van een collega te overschrijven
   ========================================================= */
const drafts = new Map(); // `${mid}|${key}` → { text, base, baseText, dirty, saving, again, timer }
const rendered = new Map(); // `${mid}|${key}` → { base, text } zoals getoond
const dk = (mid, key) => `${mid}|${key}`;

function notesValue(m, key) {
  const k = dk(m.id, key);
  let d = drafts.get(k);
  if (d && !d.dirty && !d.saving) { drafts.delete(k); d = null; }
  const it = itemOf(m, key);
  if (d) { rendered.set(k, { base: d.base, text: d.baseText }); return d.text; }
  rendered.set(k, { base: it.updatedAt || null, text: it.notes || '' });
  return it.notes || '';
}

function setSaveState(k, text, tone = '') {
  document.querySelectorAll(`[data-save-state="${CSS.escape(k)}"]`).forEach((el) => { el.textContent = text; el.className = `save-state ${tone}`; });
}

function onNotesInput(el) {
  const { meeting: mid, key } = el.dataset;
  const k = dk(mid, key);
  let d = drafts.get(k);
  if (!d) { const r = rendered.get(k) || {}; d = { base: r.base || null, baseText: r.text || '' }; drafts.set(k, d); }
  d.text = el.value;
  d.dirty = true;
  setSaveState(k, 'Wijzigingen…');
  clearTimeout(d.timer);
  d.timer = setTimeout(() => flush(mid, key), 1800);
}

async function flush(mid, key) {
  const k = dk(mid, key);
  const d = drafts.get(k);
  if (!d) return;
  clearTimeout(d.timer);
  if (!d.dirty) return;
  if (d.saving) { d.again = true; return; }
  if (state.readOnly) { setSaveState(k, 'Niet opgeslagen (alleen-lezen)', 'bad'); return; }
  const text = d.text;
  d.dirty = false;
  d.saving = true;
  setSaveState(k, 'Opslaan…');
  try {
    const o = ops.setMeetingNotes(mid, key, text, { base: d.base, baseText: d.baseText });
    await save(o);
    const it = itemOf(meetingById(mid) || {}, key);
    d.base = it.updatedAt || null;
    d.baseText = it.notes || '';
    if (o.result.merged) {
      const ta = document.querySelector(`textarea[data-meeting="${CSS.escape(mid)}"][data-key="${CSS.escape(key)}"]`);
      if (ta) {
        const extra = ta.value.startsWith(text) ? ta.value.slice(text.length) : null;
        if (extra !== null) { ta.value = (it.notes || '') + extra; d.text = ta.value; d.dirty = !!extra; }
      }
      toast(`${personName(o.result.merged)} vulde deze aantekeningen tegelijk aan. Beide aanvullingen zijn bewaard.`, 'info', { timeout: 6000 });
    }
    setSaveState(k, d.dirty ? 'Wijzigingen…' : 'Opgeslagen', d.dirty ? '' : 'ok');
  } catch (e) {
    d.dirty = true;
    setSaveState(k, 'Niet opgeslagen', 'bad');
    toast(`Aantekeningen niet opgeslagen: ${e.message}`, 'error');
  } finally {
    d.saving = false;
    if (d.again || d.dirty) { d.again = false; if (d.dirty) d.timer = setTimeout(() => flush(mid, key), 1200); }
  }
}

async function flushAll() {
  const jobs = [];
  for (const [k, d] of drafts) if (d.dirty) { const [mid, ...rest] = k.split('|'); jobs.push(flush(mid, rest.join('|'))); }
  await Promise.all(jobs);
}
const anyDirty = () => [...drafts.values()].some((d) => d.dirty || d.saving);
window.addEventListener('beforeunload', (e) => { if (anyDirty()) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('focusout', (e) => {
  const ta = e.target.closest?.('textarea[data-on-input="meeting:notes"]');
  if (ta) flush(ta.dataset.meeting, ta.dataset.key);
});

/* =========================================================
   Tijdbewaking (per stap, op dit apparaat)
   ========================================================= */
let cur = null; // { mid, key, section }
const timeKeyOf = (mid) => `pp:mtime:${mid}`;
const timeCache = new Map();
function timeLog(mid) {
  if (!timeCache.has(mid)) { let v = {}; try { v = JSON.parse(localStorage.getItem(timeKeyOf(mid))) || {}; } catch { /* */ } timeCache.set(mid, v); }
  return timeCache.get(mid);
}
const fmtMS = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function sectionMs(m, secKey) {
  const log = timeLog(m.id);
  return sum(steps(m).filter((st) => st.section === secKey), (st) => log[st.key] || 0);
}
let tickN = 0;
setInterval(() => {
  if (!cur || !document.body.classList.contains('in-meeting') || document.visibilityState !== 'visible') return;
  const m = meetingById(cur.mid);
  if (!m || m.status !== 'open') return;
  const log = timeLog(cur.mid);
  log[cur.key] = (log[cur.key] || 0) + 1000;
  if (++tickN % 5 === 0) { try { localStorage.setItem(timeKeyOf(cur.mid), JSON.stringify(log)); } catch { /* */ } }
  document.querySelectorAll(`[data-step-time="${CSS.escape(cur.key)}"]`).forEach((el) => { el.textContent = fmtMS(log[cur.key]); });
  const sec = sectionOf(m, cur.section);
  const used = sectionMs(m, cur.section);
  document.querySelectorAll(`[data-sec-time="${cur.section}"]`).forEach((el) => {
    el.textContent = `${fmtMS(used)} / ${sec?.minutes || 0}′`;
    el.classList.toggle('over', sec && used > sec.minutes * 60000);
  });
  if (cur.key.startsWith('p:')) {
    const per = perProjectMs(m, cur.key.slice(2));
    document.querySelectorAll('[data-step-budget]').forEach((el) => el.classList.toggle('over', (log[cur.key] || 0) > per));
  }
}, 1000);
/** Richttijd per project: dringende projecten krijgen meer tijd (zelfde verdeling als bij "Sinds vorig overleg"). */
let shareCache = { key: '', at: 0, map: new Map() };
function perProjectMs(m, pid) {
  const minutes = sectionOf(m, 'projecten')?.minutes || 30;
  const key = `${m.id}|${minutes}|${(m.projectIds || []).join()}`;
  if (shareCache.key !== key || Date.now() - shareCache.at > 60000) shareCache = { key, at: Date.now(), map: new Map(roundPriorities(m.projectIds || [], minutes).map((r) => [r.p.id, r.minutes])) };
  return (shareCache.map.get(pid) || minutes / Math.max(1, (m.projectIds || []).length)) * 60000;
}

/* =========================================================
   Presentatiemodus en navigatie
   ========================================================= */
function stepHref(mid, key) { return `#/overleg/${encodeURIComponent(mid)}/${encodeURIComponent(key)}`; }
async function gotoStep(mid, key) {
  if (cur && cur.mid === mid) cur = { ...cur, key }; // direct bijwerken: twee keer snel → gaat ook twee stappen verder
  await flushAll();
  try { sessionStorage.setItem(`pp:mstep:${mid}`, key); } catch { /* */ }
  location.hash = stepHref(mid, key);
}
function currentIndex(m, key) { const list = steps(m); return { list, i: list.findIndex((s) => s.key === key) }; }

function setPresenting(on) {
  document.body.classList.toggle('presenting', on);
  if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  document.querySelectorAll('[data-action="meeting:present"]').forEach((b) => b.setAttribute('aria-pressed', String(on)));
}

document.addEventListener('keydown', (e) => {
  if (!document.body.classList.contains('in-meeting') || !cur) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const el = e.target;
  const typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  if (anyModalOpen() || document.querySelector('.popmenu')) return;
  if (typing) {
    if (e.key === 'Escape') { el.blur(); e.preventDefault(); }
    return;
  }
  const m = meetingById(cur.mid);
  if (!m) return;
  const { list, i } = currentIndex(m, cur.key);
  const k = e.key.toLowerCase();
  if (e.key === 'ArrowRight' || e.key === 'PageDown') { if (list[i + 1]) { e.preventDefault(); gotoStep(m.id, list[i + 1].key); } } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { if (list[i - 1]) { e.preventDefault(); gotoStep(m.id, list[i - 1].key); } } else if (k === 'n') { e.preventDefault(); document.querySelector('.discuss textarea')?.focus(); } else if (k === 'b') { e.preventDefault(); document.querySelector('.discuss .decision-add input')?.focus(); } else if (k === 'a') { e.preventDefault(); document.querySelector('.discuss .quick-task input')?.focus(); } else if (k === 'p') { e.preventDefault(); setPresenting(!document.body.classList.contains('presenting')); } else if (e.key === 'Escape' && document.body.classList.contains('presenting')) setPresenting(false);
});
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('presenting')) setPresenting(false); });

/* =========================================================
   Kleine bouwstenen
   ========================================================= */
const people = () => [...state.db.people.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
const avatarRow = (logins, size = 26, max = 8) => `<span class="avatars">${logins.slice(0, max).map((l) => avatar(l, { size })).join('')}${logins.length > max ? `<span class="more">+${logins.length - max}</span>` : ''}</span>`;
const fmtRange = (m) => `${m.startedAt ? fmtTime(m.startedAt) : ''}${m.endedAt ? `–${fmtTime(m.endedAt)}` : ''}`;
const hoursText = (min) => `${fmtHours(min)} u`;
const healthLabel = (k) => HEALTH[k]?.label || k || '—';
const statusLabel = (k) => PROJECT_STATUS[k]?.label || k || '—';

function decisionItem(m, d, { removable = true } = {}) {
  return `<li class="decision"><span class="decision-ic">${icon('check')}</span><div><div class="decision-text">${esc(d.text)}</div><div class="muted small">${esc(personName(d.by))} · ${esc(fmtTime(d.at))}</div></div>
    ${removable && m.status === 'open' ? `<button class="icon-btn" data-action="meeting:decision-del" data-meeting="${esc(m.id)}" data-id="${esc(d.id)}" aria-label="Besluit verwijderen" title="Verwijderen">${icon('x')}</button>` : ''}</li>`;
}

function discussPanel(m, key, { projectId = '', title = 'Bespreken', nextKey = null } = {}) {
  const k = dk(m.id, key);
  const it = itemOf(m, key);
  const decs = decisionsFor(m, key);
  const acts = sortTasks(actionsFor(m, key));
  const ro = !!state.readOnly;
  return `<aside class="discuss card" aria-label="${esc(title)}">
    <div class="discuss-block">
      <label class="discuss-h" for="notes-${esc(key)}">${icon('note')}<span>Aantekeningen</span><span class="grow"></span><span class="save-state" data-save-state="${esc(k)}">${it.updatedBy ? `${esc(personName(it.updatedBy))} · ${esc(timeAgo(it.updatedAt))}` : ''}</span></label>
      <textarea id="notes-${esc(key)}" class="notes-area" rows="6" maxlength="20000" data-on-input="meeting:notes" data-meeting="${esc(m.id)}" data-key="${esc(key)}" placeholder="Wat is er besproken? Updates, knelpunten, afspraken…"${ro ? ' readonly' : ''}>${esc(notesValue(m, key))}</textarea>
    </div>
    <div class="discuss-block">
      <h3 class="discuss-h">${icon('flag')}<span>Besluiten</span>${decs.length ? `<span class="count">${decs.length}</span>` : ''}</h3>
      ${decs.length ? `<ul class="decisions">${decs.map((d) => decisionItem(m, d)).join('')}</ul>` : ''}
      <form class="decision-add" data-on-submit="meeting:decision" data-meeting="${esc(m.id)}" data-key="${esc(key)}" data-project="${esc(projectId || '')}">
        <input type="text" name="text" maxlength="500" autocomplete="off" placeholder="Besluit vastleggen…" aria-label="Besluit" data-soft-focus${ro ? ' disabled' : ''}>
        <button class="btn btn-ghost btn-sm" type="submit"${ro ? ' disabled' : ''}>Vastleggen</button>
      </form>
    </div>
    <div class="discuss-block">
      <h3 class="discuss-h">${icon('tasks')}<span>Actiepunten</span>${acts.length ? `<span class="count">${acts.length}</span>` : ''}</h3>
      ${acts.length ? `<ul class="tasks">${acts.map((t) => taskRow(t, { showProject: false })).join('')}</ul>` : ''}
      ${ro ? '' : quickAdd({ projectId, meetingId: m.id, meetingRef: key, placeholder: 'Actiepunt… bijv. “Offerte opvragen @collega vrijdag”', button: 'Toevoegen' })}
    </div>
    <div class="discuss-foot">
      <button class="btn ${it.discussed ? 'btn-ghost is-done' : 'btn-primary'}" data-action="meeting:done" data-meeting="${esc(m.id)}" data-key="${esc(key)}"${nextKey ? ` data-next="${esc(nextKey)}"` : ''}${ro ? ' disabled' : ''}>${icon('check')}${it.discussed ? 'Besproken' : nextKey ? 'Besproken, volgende' : 'Besproken'}</button>
      <span class="muted small kbd-hints"><kbd>N</kbd> aantekening · <kbd>B</kbd> besluit · <kbd>A</kbd> actie</span>
    </div>
  </aside>`;
}

/* =========================================================
   Stappen (inhoud van het podium)
   ========================================================= */
function stageHead(sectionKey, title, sub = '', right = '') {
  const sec = SECTIONS[sectionKey];
  return `<header class="stage-head">
    <div><span class="eyebrow">${icon(sec.icon)}${esc(sec.label)}</span><h2>${title}</h2>${sub ? `<p class="muted">${sub}</p>` : ''}</div>
    <div class="stage-head-right">${right}</div>
  </header>`;
}

function stageTerugblik(m, next) {
  const prev = m.prevMeetingId ? meetingById(m.prevMeetingId) : null;
  const prevTasks = prev ? sortTasks(meetingTasks(prev.id)) : [];
  const done = prevTasks.filter((t) => t.done).length;
  const late = prevTasks.filter((t) => !t.done && t.due && t.due < dateKey(new Date())).length;
  const older = sortTasks(state.db.tasks.filter((t) => t.meetingId && t.meetingId !== m.id && t.meetingId !== prev?.id && !t.done));
  return `${stageHead('terugblik', prev ? `Afspraken van ${esc(fmtDayLong(prev.date))}` : 'Eerste overleg in de planner', prev ? `${plural(prevTasks.length, 'actiepunt', 'actiepunten')} · <b>${done}</b> afgerond${late ? ` · <span class="text-critical">${late} te laat</span>` : ''}` : 'Er is nog geen vorig overleg; volgende week staan hier de actiepunten van vandaag.')}
    <div class="stage-grid">
      <div class="stage-main">
        ${prev ? `<section class="card">
          ${cardHead('Actiepunten vorige keer', prevTasks.length ? `<span class="pill">${done}/${prevTasks.length} afgerond</span>` : '', 'Vink af wat klaar is; open punten blijven op de lijst van de eigenaar')}
          ${prevTasks.length ? `<ul class="tasks">${prevTasks.map((t) => taskRow(t)).join('')}</ul>` : '<p class="muted small empty-line">Vorige keer zijn er geen actiepunten vastgelegd.</p>'}
        </section>` : ''}
        ${older.length ? `<section class="card">${cardHead('Nog open van eerdere overleggen', `<span class="pill">${older.length}</span>`)}<ul class="tasks">${older.slice(0, 10).map((t) => taskRow(t)).join('')}</ul></section>` : ''}
        ${prev && (prev.decisions || []).length ? `<section class="card">${cardHead('Besluiten vorige keer', '', 'Ter herinnering')}<ul class="decisions">${prev.decisions.map((d) => `<li class="decision"><span class="decision-ic">${icon('check')}</span><div><div class="decision-text">${esc(d.text)}</div><div class="muted small">${esc(refLabel(prev, d.ref))}</div></div></li>`).join('')}</ul></section>` : ''}
      </div>
      ${discussPanel(m, 's:terugblik', { nextKey: next })}
    </div>`;
}

function stageCijfers(m, next) {
  const since = new Date(m.since);
  const entries = filterEntries({ from: since });
  const total = sum(entries, (e) => e.minutes);
  const perProj = totalsBy(entries, (e) => e.projectId).slice(0, 8).map(([pid, v]) => { const p = projectById(pid); return { labelHtml: p ? `${projectDot(p.color)}<span>${esc(p.name)}</span>` : 'Onbekend', value: v, color: p?.color }; });
  const perUser = totalsBy(entries, (e) => e.user).map(([login, v]) => ({ labelHtml: `${avatar(login, { size: 22 })}<span>${esc(personName(login))}</span>`, value: v, color: '#015b75' }));
  const sinceIso = since.toISOString();
  const tasksDone = state.db.tasks.filter((t) => t.done && t.doneAt && t.doneAt >= sinceIso).length;
  const events = state.db.events.filter((e) => e.ts >= sinceIso && !e.type.startsWith('entry') && !e.type.startsWith('meeting') && e.type !== 'settings.update');
  const milestones = events.filter((e) => e.type === 'milestone.done').length;
  const active = state.db.projects.filter((p) => !p.archived && p.status === 'actief').map((p) => projectStats(p));
  const attention = active.filter((s) => ['warning', 'critical'].includes(s.healthInfo.tone)).length;
  return `${stageHead('cijfers', `Sinds ${esc(fmtDayLong(since))}`, m.prevMeetingId ? 'Alles wat er sinds het vorige overleg is gebeurd' : 'De afgelopen week')}
    <div class="stage-grid">
      <div class="stage-main">
        <section class="kpis kpis-4">
          ${kpi({ label: 'Geschreven', value: fmtHours(total), unit: 'u', sub: `${plural(new Set(entries.map((e) => e.user)).size, 'persoon', 'personen')}`, icon: 'clock' })}
          ${kpi({ label: 'Taken afgerond', value: String(tasksDone), sub: 'door het hele team', icon: 'tasks' })}
          ${kpi({ label: 'Mijlpalen behaald', value: String(milestones), icon: 'flag' })}
          ${kpi({ label: 'Aandacht nodig', value: String(attention), sub: `van ${active.length} actieve projecten`, icon: 'alert', tone: attention ? 'warning' : '' })}
        </section>
        ${sectionOf(m, 'projecten') ? prioritiesCard(m, sectionOf(m, 'projecten').minutes || 30, (pid) => stepHref(m.id, `p:${pid}`)) : ''}
        <section class="grid grid-2col">
          <div class="card">${cardHead('Uren per project')}${hbars(perProj)}</div>
          <div class="card">${cardHead('Uren per persoon')}${hbars(perUser)}</div>
        </section>
        <section class="card">${cardHead('Wat er gebeurde', '', 'Statuswijzigingen, mijlpalen, taken en notities')}${activityList(events.slice(0, 10))}${events.length > 10 ? `<p class="muted small">En nog ${events.length - 10} andere wijzigingen. <a href="#/activiteit">Alle activiteit</a></p>` : ''}</section>
      </div>
      ${discussPanel(m, 's:cijfers', { nextKey: next })}
    </div>`;
}

function changeChips(prevSnap, p, s) {
  if (!prevSnap) return '';
  const chips = [];
  if (prevSnap.status !== p.status) chips.push(`<span class="chg">${icon('folder')}Status: ${esc(statusLabel(prevSnap.status))} → <b>${esc(statusLabel(p.status))}</b></span>`);
  if (prevSnap.health !== s.health) {
    const worse = (TONE_RANK[HEALTH[s.health]?.tone] ?? 5) < (TONE_RANK[HEALTH[prevSnap.health]?.tone] ?? 5);
    chips.push(`<span class="chg ${worse ? 'worse' : 'better'}">${icon(worse ? 'arrowDown' : 'arrowUp')}${esc(healthLabel(prevSnap.health))} → <b>${esc(healthLabel(s.health))}</b></span>`);
  }
  if ((prevSnap.budget || 0) !== (s.budget || 0)) chips.push(`<span class="chg">${icon('clock')}Budget ${hoursText(prevSnap.budget)} → <b>${hoursText(s.budget)}</b></span>`);
  const end = s.end ? dateKey(s.end) : null;
  if ((prevSnap.end || null) !== end) chips.push(`<span class="chg">${icon('calendar')}Deadline ${prevSnap.end ? esc(fmtDateShort(prevSnap.end)) : 'geen'} → <b>${end ? esc(fmtDateShort(end)) : 'geen'}</b></span>`);
  return chips.length ? `<div class="chg-row"><span class="muted small">Sinds vorig overleg:</span>${chips.join('')}</div>` : '';
}

function stageProject(m, st, next) {
  const p = projectById(st.projectId);
  const now = new Date();
  const s = projectStats(p, now);
  const prev = m.prevMeetingId ? meetingById(m.prevMeetingId) : null;
  const prevSnap = prev?.snapshot?.[p.id];
  const since = new Date(m.since);
  const sinceEntries = filterEntries({ from: since, projectIds: [p.id] });
  const sinceMin = sum(sinceEntries, (e) => e.minutes);
  const sinceUsers = [...new Set(sinceEntries.map((e) => e.user))];
  const open = sortTasks(projectTasks(p.id).filter((t) => !t.done && t.meetingId !== m.id));
  const lateTasks = open.filter((t) => t.due && t.due < dateKey(now)).length;
  const b = burnup(p, now);
  const today = startOfDay(now);
  const phases = (p.phases || []).map((ph) => ({ ph, ps: phaseStats(p, ph, now) }));
  const nextMs = (p.milestones || []).filter((x) => !x.done).sort((a, c) => (a.date || '9999').localeCompare(c.date || '9999'))[0];
  const sinceIso = since.toISOString();
  const events = state.db.events.filter((e) => e.projectId === p.id && e.ts >= sinceIso && !e.type.startsWith('entry') && !e.type.startsWith('meeting'));
  const points = agendaFor(m).filter((a) => a.projectId === p.id);
  const lastNotes = prev ? itemOf(prev, `p:${p.id}`).notes : '';
  const lastDecs = prev ? decisionsFor(prev, `p:${p.id}`) : [];
  const fc = s.forecastEnd ? `<b>${esc(fmtDateShort(s.forecastEnd))}</b>` : '—';
  const fcTone = s.forecastEnd && s.end && s.forecastEnd > s.end ? 'warning' : '';
  const statusSeg = `<div class="seg small status-seg" role="group" aria-label="Status">${BOARD_COLUMNS.map((k) => `<button class="${p.status === k ? 'active' : ''}" data-action="meeting:status" data-project="${esc(p.id)}" data-status="${k}" aria-pressed="${p.status === k}"${state.readOnly ? ' disabled' : ''}>${esc(statusLabel(k))}</button>`).join('')}</div>`;
  return `<header class="stage-head pstage-head" style="--c:${esc(p.color)}">
      <div>
        <span class="eyebrow">${icon('folder')}Projectenronde · ${esc(String(st.n))} van ${esc(String(st.total))}<span class="step-clock" data-step-budget title="Tijd bij dit project (richttijd ${Math.round(perProjectMs(m, p.id) / 60000)} min)">${icon('clock')}<span data-step-time="${esc(st.key)}">${fmtMS(timeLog(m.id)[st.key] || 0)}</span> / ${Math.round(perProjectMs(m, p.id) / 60000)}′</span></span>
        <h2>${projectDot(p.color)}<a href="#/project/${esc(p.id)}">${esc(p.name)}</a>${p.code ? ` <small class="code">${esc(p.code)}</small>` : ''}</h2>
        <p class="muted">${p.client ? `${esc(p.client)} · ` : ''}Projectleider ${esc(personName(p.owner))}${(p.members || []).length ? ` · ${avatarRow(p.members, 22, 6)}` : ''}</p>
      </div>
      <div class="stage-head-right">${healthBadge(s.health)}${statusSeg}</div>
    </header>
    ${changeChips(prevSnap, p, s)}
    <div class="stage-grid">
      <div class="stage-main">
        ${(() => { const line = statusLine(p, s); const c = lastCheckin(p); return `<section class="sl-box tone-${line.tone}"><b>${esc(line.title)}</b><span>${esc(line.text)}</span>${c ? `<span class="muted small">Weekcheck ${esc(personName(c.by))}, ${esc(fmtDateShort(c.at))}: <b>${esc(MOODS[c.mood]?.label || '')}</b>${c.note ? `. ${esc(c.note)}` : ''}</span>` : ''}</section>`; })()}
        <section class="kpis kpis-4">
          ${kpi({ label: 'Geschreven', value: fmtHours(s.spent), unit: s.budget ? `/ ${fmtHours(s.budget)} u` : 'u', sub: s.budget ? `${Math.round((s.budgetPct || 0) * 100)}% van het budget${s.timePct != null ? ` · ${Math.round(s.timePct * 100)}% van de tijd` : ''}` : 'geen budget', icon: 'clock', tone: s.healthInfo.tone === 'critical' ? 'critical' : '' })}
          ${kpi({ label: 'Sinds vorig overleg', value: `+${fmtHours(sinceMin)}`, unit: 'u', sub: sinceUsers.length ? avatarRow(sinceUsers, 20, 6) : 'niemand heeft uren geschreven', icon: 'activity' })}
          ${kpi({ label: s.fc ? 'Klaar rond' : 'Budget op rond', value: fc, sub: s.end ? `deadline ${esc(fmtDateShort(s.end))}` : 'geen deadline', icon: 'calendar', tone: fcTone })}
          ${kpi({ label: 'Open taken', value: String(open.length), sub: lateTasks ? `<span class="text-critical">${lateTasks} te laat</span>` : 'niets te laat', icon: 'tasks', tone: lateTasks ? 'warning' : '' })}
        </section>
        ${points.length ? `<section class="callout">${icon('chat')}<div><b>Aangedragen voor dit overleg</b><ul>${points.map((a) => `<li>${esc(a.title)} <span class="muted">— ${esc(personName(a.createdBy))}</span> <a href="${stepHref(m.id, `a:${a.id}`)}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="a:${esc(a.id)}">Naar dit punt</a></li>`).join('')}</ul></div></section>` : ''}
        ${scenarioCard(m, p, st.key)}
        ${nextUpCard(p, nextMeetingDate(addDays(now, 1)))}
        ${lastNotes || lastDecs.length ? `<details class="card last-time"${lastDecs.length || lastNotes ? ' open' : ''}><summary>${icon('note')}<b>Vorige keer besproken</b><span class="muted small">${esc(fmtDateShort(prev.date))}</span></summary>
          ${lastNotes ? `<div class="rich">${richText(lastNotes)}</div>` : ''}
          ${lastDecs.length ? `<ul class="decisions">${lastDecs.map((d) => `<li class="decision"><span class="decision-ic">${icon('check')}</span><div class="decision-text">${esc(d.text)}</div></li>`).join('')}</ul>` : ''}
        </details>` : ''}
        <section class="grid grid-2col stage-cards">
          <div class="card">
            ${cardHead('Voortgang', '', 'Geschreven uren t.o.v. budget en planning')}
            ${b && (b.points.length > 1 || s.budget) ? chart({
              type: 'burnup', height: 200, title: `Burn-up ${p.name}`, points: b.points, start: b.start, end: s.end, budget: s.budget, color: p.color,
              forecast: p.status !== 'afgerond' && s.end && s.projectedAtDeadline != null && s.end > today ? { date: s.end, value: s.projectedAtDeadline } : null,
              legend: false,
            }) : '<p class="muted small empty-line">Nog geen uren geschreven.</p>'}
            ${phases.length ? `<div class="mini-phases">${phases.map(({ ph, ps }) => {
              const tone = ps.pct > 1 ? 'critical' : ps.timePct != null && ps.pct != null && ps.pct - ps.timePct > 0.15 ? 'warning' : 'good';
              const nowPh = ps.start && ps.end && ps.start <= today && ps.end >= today;
              return `<div class="mini-phase${nowPh ? ' now' : ''}"><span class="mp-name">${esc(ph.name)}${nowPh ? ' <span class="tag">nu</span>' : ''}</span>${progress(ps.pct, ps.timePct, { tone, label: ph.name })}<span class="mp-num">${fmtHours(ps.spent)}/${ps.budget ? fmtHours(ps.budget) : '—'}</span></div>`;
            }).join('')}</div>` : ''}
            ${nextMs ? `<p class="next-ms">${icon('flag')}Volgende mijlpaal: <b>${esc(nextMs.name)}</b>${nextMs.date ? ` · ${esc(fmtDateShort(nextMs.date))}${parseDateKey(nextMs.date) < today ? ' <span class="text-critical">(verlopen)</span>' : ''}` : ''}</p>` : ''}
          </div>
          <div class="card">
            ${cardHead('Open taken', open.length > 6 ? `<a class="small" href="#/project/${esc(p.id)}">Alle ${open.length}</a>` : '')}
            ${open.length ? `<ul class="tasks">${open.slice(0, 6).map((t) => taskRow(t, { showProject: false })).join('')}</ul>` : '<p class="muted small empty-line">Geen open taken.</p>'}
            <h3 class="sub-h">Wat er gebeurde</h3>
            ${events.length ? activityList(events.slice(0, 5)) : '<p class="muted small empty-line">Geen wijzigingen sinds het vorige overleg.</p>'}
          </div>
        </section>
      </div>
      ${discussPanel(m, st.key, { projectId: p.id, nextKey: next })}
    </div>`;
}

function stageVooruit(m, next) {
  const now = new Date();
  const today = startOfDay(now);
  const until = addDays(today, 28);
  const inRange = (d) => d && d <= until;
  const live = state.db.projects.filter((p) => !p.archived && p.status !== 'afgerond' && p.status !== 'idee');
  const items = [];
  for (const p of live) {
    const s = projectStats(p, now);
    if (s.end && inRange(s.end)) items.push({ date: s.end, p, kind: 'deadline', text: 'Deadline', late: s.end < today });
    for (const ms of p.milestones || []) if (!ms.done && ms.date && inRange(parseDateKey(ms.date))) items.push({ date: parseDateKey(ms.date), p, kind: 'ms', text: ms.name, late: parseDateKey(ms.date) < today });
    for (const ph of p.phases || []) { const d = parseDateKey(ph.start); if (d && d >= today && d <= until) items.push({ date: d, p, kind: 'phase', text: `Start fase ${ph.name}` }); }
  }
  items.sort((a, b) => a.date - b.date);
  const ws = startOfWeek(today);
  const weeks = [0, 1, 2, 3].map((i) => addDays(ws, i * 7));
  const wl = workload({ from: now, weeks: 4 });
  const crew = new Set([...wl.load.keys(), ...live.flatMap((p) => [p.owner, ...(p.members || [])]).filter(Boolean)]);
  const planned = weeks.map((_, i) => sum([...crew], (l) => wl.loadOf(l)[i]));
  const room = weeks.map((_, i) => sum([...crew], (l) => wl.capacity(l)[i]));
  const ideas = state.db.projects.filter((p) => !p.archived && p.status === 'idee');
  return `${stageHead('vooruit', 'De komende vier weken', `${esc(fmtDateShort(today))} t/m ${esc(fmtDateShort(until))}`)}
    <div class="stage-grid">
      <div class="stage-main">
        <section class="card">
          ${cardHead('Deadlines, mijlpalen en nieuwe fasen')}
          ${items.length ? `<ul class="agenda-timeline">${items.map((x) => `<li class="${x.late ? 'late' : ''}">
            <span class="at-date">${esc(fmtDate(x.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
            <span class="at-ic">${icon(x.kind === 'deadline' ? 'calendar' : x.kind === 'ms' ? 'flag' : 'gantt')}</span>
            <span class="at-text"><b>${esc(x.text)}</b> · ${projectLabel(x.p)}${x.late ? ' <span class="text-critical">verlopen</span>' : ''}</span>
          </li>`).join('')}</ul>` : '<p class="muted small empty-line">Niets gepland in de komende vier weken.</p>'}
        </section>
        ${rebalanceCard(m)}
        <section class="grid grid-2col stage-cards">
          <div class="card">
            ${cardHead('Geplande uren per week', '', `Hele team, tegenover de tijd die er voor projecten is${crew.size ? ` (${plural(crew.size, 'persoon', 'personen')})` : ''}`)}
            ${hbars(weeks.map((w, i) => ({ label: `Week ${isoWeek(w)}`, value: planned[i], color: planned[i] > room[i] ? '#b5443a' : '#0a8fb3', tip: `${fmtHours(planned[i])} u gepland · ${fmtHours(room[i])} u beschikbaar` })), { max: Math.max(...room, ...planned) })}
            <p class="muted small">Beschikbaar: ${weeks.map((w, i) => `wk ${isoWeek(w)} ${Math.round(room[i] / 60)} u`).join(' · ')}</p>
          </div>
          <div class="card">
            ${cardHead('Ideeën', ideas.length ? `<span class="pill">${ideas.length}</span>` : '', 'Wachten op een besluit: inplannen of parkeren')}
            ${ideas.length ? `<ul class="idea-list">${ideas.map((p) => `<li>
              <div><b>${projectDot(p.color)}<a href="#/project/${esc(p.id)}">${esc(p.name)}</a></b><div class="muted small">${esc([p.client, personName(p.owner)].filter(Boolean).join(' · '))}</div><div class="small idea-fit">${esc(ideaLine(p))}</div></div>
              <div class="row gap-s wrap"><button class="btn btn-primary btn-sm" data-action="plan:make" data-project="${esc(p.id)}">${icon('gantt')}Maak planning</button><button class="btn btn-ghost btn-sm" data-action="meeting:status" data-project="${esc(p.id)}" data-status="gepland">${icon('calendar')}Alleen inplannen</button><button class="btn btn-ghost btn-sm" data-action="meeting:status" data-project="${esc(p.id)}" data-status="onhold">${icon('pause')}Parkeren</button></div>
            </li>`).join('')}</ul>` : '<p class="muted small empty-line">Geen openstaande ideeën. Nieuwe ideeën zet je op het kanbanbord in de kolom Idee.</p>'}
          </div>
        </section>
      </div>
      ${discussPanel(m, 's:vooruit', { nextKey: next })}
    </div>`;
}

function agendaAddForm(inMeeting = false) {
  return `<form class="agenda-add" data-on-submit="agenda:add"${inMeeting ? ' data-in-meeting="1"' : ''}>
    <span class="qt-icon">${icon('plus')}</span>
    <input type="text" name="title" maxlength="200" autocomplete="off" placeholder="${inMeeting ? 'Rondvraag: punt toevoegen…' : 'Punt voor het overleg… bijv. “Licenties Power BI verlengen? #esg”'}" aria-label="Agendapunt" data-soft-focus${state.readOnly ? ' disabled' : ''}>
    <button class="btn btn-primary btn-sm" type="submit"${state.readOnly ? ' disabled' : ''}>Toevoegen</button>
  </form>`;
}

function stageAgendaOverview(m, next) {
  const list = agendaFor(m);
  return `${stageHead('agendapunten', 'Aangedragen punten', list.length ? `${plural(list.length, 'punt', 'punten')} van het team` : 'Er zijn deze week geen punten aangedragen.')}
    <div class="stage-grid">
      <div class="stage-main">
        <section class="card">
          ${list.length ? `<ul class="agenda-list">${list.map((a) => {
            const done = hasContent(m, `a:${a.id}`);
            const p = a.projectId ? projectById(a.projectId) : null;
            return `<li class="${done ? 'done' : ''}">${avatar(a.createdBy, { size: 28 })}<div class="grow"><a href="${stepHref(m.id, `a:${a.id}`)}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="a:${esc(a.id)}"><b>${esc(a.title)}</b></a><div class="muted small">${esc(personName(a.createdBy))} · ${esc(timeAgo(a.createdAt))}${p ? ` · ${projectLabel(p, { link: false })}` : ''}</div></div>${done ? `<span class="pill good">${icon('check')}Besproken</span>` : ''}</li>`;
          }).join('')}</ul>` : '<p class="muted small empty-line">Geen punten. Gebruik de rondvraag hieronder.</p>'}
          ${agendaAddForm(true)}
        </section>
      </div>
      ${discussPanel(m, 's:agendapunten', { nextKey: next, title: 'Rondvraag' })}
    </div>`;
}

function stageAgendaItem(m, st, next) {
  const a = state.db.agenda.find((x) => x.id === st.agendaId);
  if (!a) return '<p class="muted">Dit agendapunt bestaat niet meer.</p>';
  const p = a.projectId ? projectById(a.projectId) : null;
  const s = p ? projectStats(p) : null;
  return `${stageHead('agendapunten', esc(a.title), `Aangedragen door ${esc(personName(a.createdBy))} · ${esc(timeAgo(a.createdAt))}`, `<button class="btn btn-ghost btn-sm" data-action="agenda:edit" data-id="${esc(a.id)}">${icon('edit')}Aanpassen</button>`)}
    <div class="stage-grid">
      <div class="stage-main">
        ${a.detail ? `<section class="card"><div class="rich">${richText(a.detail)}</div></section>` : ''}
        ${p ? `<section class="card mini-proj" style="--c:${esc(p.color)}">
          <div class="card-head"><div><h2>${projectDot(p.color)}${esc(p.name)}</h2><p class="card-sub">Gekoppeld project</p></div><div class="card-tools"><a class="btn btn-ghost btn-sm" href="#/project/${esc(p.id)}">${icon('external')}Project openen</a></div></div>
          <div class="row gap wrap">${healthBadge(s.health)}<span class="badge status status-${esc(p.status)}">${esc(statusLabel(p.status))}</span><span class="muted small">${fmtHours(s.spent)}${s.budget ? ` / ${fmtHours(s.budget)}` : ''} u${s.end ? ` · deadline ${esc(fmtDateShort(s.end))}` : ''}</span></div>
          ${s.budget ? progress(s.budgetPct, s.timePct, { tone: s.healthInfo.tone, label: p.name }) : ''}
        </section>` : ''}
        ${!a.detail && !p ? '<p class="muted stage-note">Geen toelichting. Leg hiernaast vast wat er besproken en besloten is.</p>' : ''}
      </div>
      ${discussPanel(m, st.key, { projectId: a.projectId || '', nextKey: next })}
    </div>`;
}

function stageAfsluiting(m) {
  const list = steps(m).filter((st) => st.key !== 's:afsluiting');
  const notDone = list.filter((st) => !hasContent(m, st.key));
  const acts = sortTasks(meetingTasks(m.id));
  const noDate = acts.filter((t) => !t.due && !t.done).length;
  const decs = m.decisions || [];
  const carry = agendaFor(m).filter((a) => !hasContent(m, `a:${a.id}`));
  return `${stageHead('afsluiting', 'Afronden', `${plural(list.length - notDone.length, 'onderdeel', 'onderdelen')} van ${list.length} besproken · ${plural(decs.length, 'besluit', 'besluiten')} · ${plural(acts.length, 'actiepunt', 'actiepunten')}`)}
    <div class="stage-grid">
      <div class="stage-main">
        ${undecidedCard(m, (pid) => stepHref(m.id, `p:${pid}`))}
        <section class="card">
          ${cardHead('Besluiten', `<span class="pill">${decs.length}</span>`)}
          ${decs.length ? `<ol class="decision-list">${decs.map((d) => `<li><b>${esc(d.text)}</b><span class="muted small"> · ${esc(refLabel(m, d.ref))}</span></li>`).join('')}</ol>` : '<p class="muted small empty-line">Nog geen besluiten vastgelegd.</p>'}
        </section>
        <section class="card">
          ${cardHead('Actiepunten', `<span class="pill">${acts.length}</span>`, noDate ? `<span class="text-warning">${noDate} zonder deadline</span>: geef ze een datum, dan komen ze op tijd terug` : 'Iedere eigenaar ziet zijn actiepunten op het dashboard')}
          ${acts.length ? `<ul class="tasks">${acts.map((t) => taskRow(t)).join('')}</ul>` : '<p class="muted small empty-line">Nog geen actiepunten vastgelegd.</p>'}
        </section>
        ${notDone.length ? `<section class="card">
          ${cardHead('Nog niet besproken', `<span class="pill">${notDone.length}</span>`, carry.length ? `${plural(carry.length, 'agendapunt schuift', 'agendapunten schuiven')} door naar het volgende overleg` : '')}
          <ul class="todo-steps">${notDone.map((st) => `<li><a href="${stepHref(m.id, st.key)}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="${esc(st.key)}">${esc(stepLabel(m, st))}</a>${st.key.startsWith('s:') ? '' : `<span class="muted small"> · ${esc(SECTIONS[st.section].label)}</span>`}</li>`).join('')}</ul>
        </section>` : ''}
        <section class="card finish-card">
          <div><h3>Overleg afronden</h3><p class="muted">De notulen worden direct gemaakt: met aanwezigen, per project de stand van zaken, alle besluiten en de actielijst. Je kunt ze afdrukken, als pdf bewaren of als tekst in Teams of Outlook plakken.</p></div>
          <div class="row gap-s wrap">
            <button class="btn btn-ghost" data-action="meeting:preview" data-meeting="${esc(m.id)}">${icon('report')}Voorbeeld notulen</button>
            <button class="btn btn-primary btn-lg" data-action="meeting:finish" data-meeting="${esc(m.id)}"${state.readOnly ? ' disabled' : ''}>${icon('check')}Overleg afronden</button>
          </div>
        </section>
      </div>
      ${discussPanel(m, 's:afsluiting', { title: 'Overige afspraken' })}
    </div>`;
}

/* =========================================================
   Overlegmodus
   ========================================================= */
function railHtml(m, curKey) {
  const list = steps(m);
  const log = timeLog(m.id);
  return `<nav class="meet-rail" aria-label="Agenda"><ol>${(m.sections || []).filter((s) => SECTIONS[s.key]).map((sec) => {
    const sub = list.filter((st) => st.section === sec.key);
    const active = sub.some((st) => st.key === curKey);
    const first = sub[0];
    const used = sum(sub, (st) => log[st.key] || 0);
    const allDone = sub.length && sub.every((st) => hasContent(m, st.key));
    const showSub = sec.key === 'projecten' ? sub.filter((st) => st.projectId) : sec.key === 'agendapunten' ? sub.filter((st) => st.agendaId) : [];
    return `<li class="rail-sec${active ? ' active' : ''}${allDone ? ' done' : ''}">
      <a href="${first ? stepHref(m.id, first.key) : '#'}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="${esc(first?.key || '')}"${first?.key === curKey ? ' aria-current="step"' : ''}>
        <span class="rail-ic">${allDone ? icon('check') : icon(SECTIONS[sec.key].icon)}</span><span class="rail-label">${esc(SECTIONS[sec.key].label)}</span>
        <span class="rail-time${used > sec.minutes * 60000 ? ' over' : ''}" data-sec-time="${esc(sec.key)}">${fmtMS(used)} / ${esc(String(sec.minutes))}′</span>
      </a>
      ${showSub.length ? `<ol class="rail-sub">${showSub.map((st) => {
        const p = st.projectId ? projectById(st.projectId) : null;
        const tone = p ? projectStats(p).healthInfo.tone : '';
        const done = hasContent(m, st.key);
        return `<li class="${st.key === curKey ? 'current' : ''}${done ? ' done' : ''}"><a href="${stepHref(m.id, st.key)}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="${esc(st.key)}"${st.key === curKey ? ' aria-current="step"' : ''}>
          <span class="rail-dot ${done ? 'done' : ''} tone-${esc(tone)}">${done ? icon('check') : ''}</span><span class="rail-label">${esc(stepLabel(m, st))}</span>
        </a></li>`;
      }).join('')}</ol>` : ''}
    </li>`;
  }).join('')}</ol>
  <div class="rail-foot">${state.readOnly ? '' : agendaAddForm(true)}</div>
  </nav>`;
}

function meetingModeHtml(m, stepKey) {
  const list = steps(m);
  let i = list.findIndex((s) => s.key === stepKey);
  if (i < 0) i = 0;
  const st = list[i];
  const nextSt = list[i + 1];
  const prevSt = list[i - 1];
  cur = { mid: m.id, key: st.key, section: st.section };
  try { sessionStorage.setItem(`pp:mstep:${m.id}`, st.key); } catch { /* */ }
  const projSteps = list.filter((x) => x.projectId);
  if (st.projectId) { st.n = projSteps.indexOf(st) + 1; st.total = projSteps.length; }
  const nk = nextSt?.key || null;
  let stage;
  if (st.key === 's:terugblik') stage = stageTerugblik(m, nk);
  else if (st.key === 's:cijfers') stage = stageCijfers(m, nk);
  else if (st.projectId) stage = stageProject(m, st, nk);
  else if (st.key === 's:projecten') stage = `${stageHead('projecten', 'Geen projecten in de ronde')}<p class="muted">Kies via <b>Aanpassen</b> welke projecten je wilt bespreken.</p>`;
  else if (st.key === 's:vooruit') stage = stageVooruit(m, nk);
  else if (st.key === 's:agendapunten') stage = stageAgendaOverview(m, nk);
  else if (st.agendaId) stage = stageAgendaItem(m, st, nk);
  else stage = stageAfsluiting(m);
  const discussed = list.filter((x) => x.key !== 's:afsluiting' && hasContent(m, x.key)).length;
  return `<div class="meet">
    <header class="meet-bar">
      <div class="meet-title"><span class="live-dot" title="Overleg loopt"></span><div><b>${esc(m.title)}</b><span class="muted small">${esc(fmtDayLong(m.date))} · voorzitter ${esc(personName(m.chair))} · notulist ${esc(personName(m.scribe))}</span></div></div>
      <div class="meet-progress" title="${discussed} van ${list.length - 1} onderdelen besproken"><div class="meet-progress-bar"><span style="width:${Math.round((discussed / Math.max(1, list.length - 1)) * 100)}%"></span></div><span class="small">${discussed}/${list.length - 1}</span></div>
      <div class="meet-clock" title="Verstreken tijd · gepland ${plannedMinutes(m)} minuten">${icon('clock')}<span data-live-since="${esc(m.startedAt)}">${esc(fmtElapsed(Date.now() - new Date(m.startedAt).getTime()))}</span><span class="muted">/ ${plannedMinutes(m)} min</span></div>
      <div class="meet-people" title="Aanwezig: ${esc((m.attendees || []).map(personName).join(', '))}">${avatarRow(m.attendees || [], 26, 7)}</div>
      <div class="meet-tools">
        <button class="btn btn-ghost btn-sm" data-action="meeting:present" aria-pressed="${document.body.classList.contains('presenting')}" title="Presentatiemodus: volledig scherm, groter lettertype (sneltoets P)">${icon('dashboard')}<span>Presenteren</span></button>
        <button class="btn btn-ghost btn-sm" data-action="meeting:setup" data-meeting="${esc(m.id)}" title="Aanwezigen, projecten en agenda aanpassen">${icon('settings')}<span>Aanpassen</span></button>
      </div>
    </header>
    <div class="meet-body">
      ${railHtml(m, st.key)}
      <section class="meet-stage" aria-live="polite">
        ${stage}
        <footer class="meet-nav">
          ${prevSt ? `<a class="btn btn-ghost" href="${stepHref(m.id, prevSt.key)}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="${esc(prevSt.key)}">${icon('chevronLeft')}<span>${esc(stepLabel(m, prevSt))}</span></a>` : '<span></span>'}
          <span class="muted small kbd-hints"><kbd>←</kbd> <kbd>→</kbd> vorige/volgende · <kbd>P</kbd> presenteren</span>
          ${nextSt ? `<a class="btn btn-primary" href="${stepHref(m.id, nextSt.key)}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="${esc(nextSt.key)}"><span>${esc(stepLabel(m, nextSt))}</span>${icon('chevronRight')}</a>` : '<span></span>'}
        </footer>
      </section>
    </div>
  </div>`;
}

/* =========================================================
   Notulen
   ========================================================= */
function snapLine(m, pid) {
  const sn = m.snapshot?.[pid];
  if (!sn) return '';
  const parts = [statusLabel(sn.status)];
  if (!['paused', 'planned', 'done', 'none'].includes(sn.health)) parts.push(healthLabel(sn.health));
  parts.push(sn.budget ? `${fmtHours(sn.spent)} / ${fmtHours(sn.budget)} u (${Math.round((sn.budgetPct || 0) * 100)}%)` : `${fmtHours(sn.spent)} u`);
  if (sn.sinceMinutes) parts.push(`+${fmtHours(sn.sinceMinutes)} u sinds vorig overleg`);
  if (sn.end) parts.push(`deadline ${fmtDateShort(sn.end)}`);
  if (sn.work != null) parts.push(`${Math.round(sn.work * 100)}% van het werk af`);
  if (sn.forecastEnd && sn.status === 'actief') parts.push(`${sn.work != null ? 'verwacht klaar' : 'budget op'} rond ${fmtDateShort(sn.forecastEnd)}`);
  return parts.join(' · ');
}

/** Gestructureerde notulen; gebruikt voor zowel HTML als platte tekst. */
function minutesModel(m) {
  const blocks = [];
  const keyBlock = (key, title, sub = '') => ({
    key, title, sub, notes: itemOf(m, key).notes || '', decisions: decisionsFor(m, key), actions: sortTasks(actionsFor(m, key)),
  });
  for (const sec of m.sections || []) {
    const k = sec.key;
    if (!SECTIONS[k]) continue;
    const b = { section: k, title: SECTIONS[k].label, parts: [] };
    if (k === 'terugblik') {
      const prev = m.prevMeetingId ? meetingById(m.prevMeetingId) : null;
      const review = m.review || (prev ? meetingTasks(prev.id).map((t) => ({ id: t.id, title: t.title, assignee: t.assignee, due: t.due, done: t.done })) : []);
      b.review = review;
      b.prevDate = prev?.date || null;
      b.parts.push(keyBlock('s:terugblik', ''));
    } else if (k === 'cijfers') {
      const total = sum(Object.values(m.snapshot || {}), (x) => x.sinceMinutes || 0);
      b.summary = `${fmtHours(total)} u geschreven sinds ${fmtDateShort(m.since)}.`;
      b.parts.push(keyBlock('s:cijfers', ''));
    } else if (k === 'projecten') {
      for (const pid of m.projectIds || []) b.parts.push(keyBlock(`p:${pid}`, projectById(pid)?.name || m.snapshot?.[pid]?.name || 'Project', snapLine(m, pid)));
    } else if (k === 'agendapunten') {
      for (const a of agendaFor(m)) b.parts.push(keyBlock(`a:${a.id}`, a.title, `aangedragen door ${personName(a.createdBy)}`));
      b.parts.push(keyBlock('s:agendapunten', 'Rondvraag'));
    } else b.parts.push(keyBlock(`s:${k}`, k === 'afsluiting' ? 'Overige afspraken' : ''));
    blocks.push(b);
  }
  return { blocks, decisions: m.decisions || [], actions: sortTasks(meetingTasks(m.id)) };
}

const actionLine = (t) => `${t.title} — ${personName(t.assignee)}${t.due ? `, vóór ${fmtDateShort(t.due)}` : ''}${t.done ? ' (afgerond)' : ''}`;

function minutesHtml(m) {
  const md = minutesModel(m);
  const absent = (m.absent || []).filter(Boolean);
  const partHtml = (p) => {
    const empty = !p.notes.trim() && !p.decisions.length && !p.actions.length;
    if (empty && (!p.title || p.key.startsWith('s:'))) return '';
    return `<div class="min-part">
      ${p.title ? `<h3>${esc(p.title)}</h3>` : ''}${p.sub ? `<p class="min-sub">${esc(p.sub)}</p>` : ''}
      ${p.notes.trim() ? `<div class="rich">${richText(p.notes)}</div>` : empty && p.title ? '<p class="muted">Niet besproken.</p>' : ''}
      ${p.decisions.length ? `<p class="min-label">Besluiten</p><ul class="min-dec">${p.decisions.map((d) => `<li>${esc(d.text)}</li>`).join('')}</ul>` : ''}
      ${p.actions.length ? `<p class="min-label">Actiepunten</p><ul class="min-act">${p.actions.map((t) => `<li>${esc(actionLine(t))}</li>`).join('')}</ul>` : ''}
    </div>`;
  };
  return `<div class="minutes">
    <table class="min-meta">
      <tr><th>Datum</th><td>${esc(fmtDayLong(m.date))} ${m.startedAt ? `· ${esc(fmtRange(m))}` : ''}</td></tr>
      <tr><th>Voorzitter</th><td>${esc(personName(m.chair))}</td></tr>
      <tr><th>Notulist</th><td>${esc(personName(m.scribe))}</td></tr>
      <tr><th>Aanwezig</th><td>${esc((m.attendees || []).map(personName).join(', ') || '—')}${m.guests ? `; gasten: ${esc(m.guests)}` : ''}</td></tr>
      ${absent.length ? `<tr><th>Afwezig</th><td>${esc(absent.map(personName).join(', '))}</td></tr>` : ''}
    </table>
    ${md.blocks.map((b, i) => `<section class="min-sec">
      <h2>${i + 1}. ${esc(b.title)}</h2>
      ${b.review ? (b.review.length ? `<table class="ptable"><tr><th>Actiepunt</th><th>Wie</th><th>Deadline</th><th>Status</th></tr>${b.review.map((r) => `<tr><td>${esc(r.title)}</td><td>${esc(personName(r.assignee))}</td><td>${r.due ? esc(fmtDateShort(r.due)) : '—'}</td><td>${r.done ? 'Afgerond' : r.due && r.due < m.date ? 'Te laat' : 'Open'}</td></tr>`).join('')}</table>` : `<p class="muted">${b.prevDate ? 'Geen actiepunten van vorige keer.' : 'Eerste overleg in de planner.'}</p>`) : ''}
      ${b.summary ? `<p>${esc(b.summary)}</p>` : ''}
      ${b.parts.map(partHtml).join('') || (b.review || b.summary ? '' : '<p class="muted">Geen bijzonderheden.</p>')}
    </section>`).join('')}
    <section class="min-sec">
      <h2>Besluitenlijst</h2>
      ${md.decisions.length ? `<ol>${md.decisions.map((d) => `<li>${esc(d.text)} <span class="muted">(${esc(refLabel(m, d.ref))})</span></li>`).join('')}</ol>` : '<p class="muted">Geen besluiten.</p>'}
    </section>
    <section class="min-sec">
      <h2>Actielijst</h2>
      ${md.actions.length ? `<table class="ptable"><tr><th>Actiepunt</th><th>Wie</th><th>Deadline</th><th>Onderwerp</th></tr>${md.actions.map((t) => `<tr><td>${esc(t.title)}${t.done ? ' ✓' : ''}</td><td>${esc(personName(t.assignee))}</td><td>${t.due ? esc(fmtDateShort(t.due)) : '—'}</td><td>${esc(refLabel(m, t.meetingRef))}</td></tr>`).join('')}</table>` : '<p class="muted">Geen actiepunten.</p>'}
    </section>
  </div>`;
}

export function minutesText(m) {
  const md = minutesModel(m);
  const L = [];
  L.push(`${m.title}`);
  L.push(`${fmtDayLong(m.date)}${m.startedAt ? `, ${fmtRange(m)}` : ''}`);
  L.push(`Voorzitter: ${personName(m.chair)} · Notulist: ${personName(m.scribe)}`);
  L.push(`Aanwezig: ${(m.attendees || []).map(personName).join(', ') || '—'}${m.guests ? `; gasten: ${m.guests}` : ''}`);
  if ((m.absent || []).length) L.push(`Afwezig: ${m.absent.map(personName).join(', ')}`);
  md.blocks.forEach((b, i) => {
    L.push('', `${i + 1}. ${b.title.toUpperCase()}`);
    if (b.review) { if (b.review.length) b.review.forEach((r) => L.push(`- [${r.done ? 'x' : ' '}] ${r.title} (${personName(r.assignee)})`)); else L.push(b.prevDate ? 'Geen actiepunten van vorige keer.' : 'Eerste overleg in de planner.'); }
    if (b.summary) L.push(b.summary);
    let any = false;
    for (const p of b.parts) {
      const empty = !p.notes.trim() && !p.decisions.length && !p.actions.length;
      if (empty && (!p.title || p.key.startsWith('s:'))) continue;
      any = true;
      if (p.title) L.push('', `${p.title}${p.sub ? ` — ${p.sub}` : ''}`);
      if (p.notes.trim()) L.push(p.notes.trim());
      else if (empty) L.push('Niet besproken.');
      p.decisions.forEach((d) => L.push(`Besluit: ${d.text}`));
      p.actions.forEach((t) => L.push(`Actie: ${actionLine(t)}`));
    }
    if (!any && !b.review && !b.summary) L.push('Geen bijzonderheden.');
  });
  L.push('', 'BESLUITENLIJST');
  if (md.decisions.length) md.decisions.forEach((d, i) => L.push(`${i + 1}. ${d.text} (${refLabel(m, d.ref)})`)); else L.push('Geen besluiten.');
  L.push('', 'ACTIELIJST');
  if (md.actions.length) md.actions.forEach((t) => L.push(`- ${actionLine(t)} · ${refLabel(m, t.meetingRef)}`)); else L.push('Geen actiepunten.');
  return L.join('\n');
}

function minutesPageHtml(m) {
  const acts = meetingTasks(m.id);
  const openActs = acts.filter((t) => !t.done).length;
  return `<section class="toolbar">
      <a class="btn btn-ghost" href="#/overleg">${icon('chevronLeft')}Alle overleggen</a>
      <div class="row gap-s toolbar-end">
        <button class="btn btn-ghost" data-action="meeting:copy" data-meeting="${esc(m.id)}" title="Als tekst kopiëren, om in Teams of Outlook te plakken">${icon('copy')}<span class="btn-label">Kopiëren als tekst</span></button>
        <button class="btn btn-ghost" data-action="meeting:download" data-meeting="${esc(m.id)}" title="Downloaden als tekstbestand">${icon('download')}<span class="btn-label">Downloaden</span></button>
        <button class="btn btn-primary" data-action="meeting:print" data-meeting="${esc(m.id)}">${icon('printer')}<span class="btn-label">Afdrukken / pdf</span></button>
      </div>
    </section>
    <section class="grid grid-main">
      <article class="card minutes-card">
        <header class="minutes-head"><span class="eyebrow">${icon('note')}Notulen</span><h2>${esc(m.title)}</h2></header>
        ${minutesHtml(m)}
      </article>
      <aside class="stack-col">
        <section class="card">
          ${cardHead('Actiepunten', `<span class="pill">${acts.length - openActs}/${acts.length} afgerond</span>`)}
          ${acts.length ? `<ul class="tasks">${sortTasks(acts).map((t) => taskRow(t)).join('')}</ul>` : '<p class="muted small empty-line">Geen actiepunten.</p>'}
        </section>
        <section class="card">
          ${cardHead('Over dit overleg')}
          <p class="small">Afgerond ${m.endedAt ? `${esc(fmtDate(m.endedAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))} door ${esc(personName(m.endedBy))}` : ''}.</p>
          <p class="small muted">Iets vergeten of een typefout? Heropen het overleg, pas het aan en rond het opnieuw af.</p>
          <button class="btn btn-ghost btn-sm" data-action="meeting:reopen" data-meeting="${esc(m.id)}"${state.readOnly ? ' disabled' : ''}>${icon('refresh')}Heropenen</button>
        </section>
      </aside>
    </section>`;
}

/* =========================================================
   Overzichtspagina #/overleg
   ========================================================= */
const dview = { q: '', project: '', all: false };

function decisionLogHtml() {
  const q = dview.q.trim().toLowerCase();
  const rows = [];
  for (const m of state.db.meetings) for (const d of m.decisions || []) rows.push({ m, d });
  rows.sort((a, b) => (a.d.at < b.d.at ? 1 : -1));
  const filtered = rows.filter(({ m, d }) => (!dview.project || d.projectId === dview.project) && (!q || `${d.text} ${refLabel(m, d.ref)}`.toLowerCase().includes(q)));
  const shown = dview.all ? filtered : filtered.slice(0, 12);
  if (!rows.length) return '<p class="muted small empty-line">Nog geen besluiten. Besluiten die je in het overleg vastlegt, komen hier samen: handig voor “waarom hebben we dit ook alweer besloten?”.</p>';
  return `${shown.length ? `<ul class="decision-log">${shown.map(({ m, d }) => `<li>
      <div class="decision-text">${esc(d.text)}</div>
      <div class="muted small">${d.projectId && projectById(d.projectId) ? `${projectLabel(projectById(d.projectId))} · ` : `${esc(refLabel(m, d.ref))} · `}<a href="#/overleg/${esc(m.id)}">${esc(fmtDateShort(m.date))}</a> · ${esc(personName(d.by))}</div>
    </li>`).join('')}</ul>` : '<p class="muted small empty-line">Geen besluiten gevonden.</p>'}
    ${filtered.length > shown.length ? `<button class="btn btn-ghost btn-sm" data-action="decisions:all">Alle ${filtered.length} tonen</button>` : ''}`;
}

function overviewHtml() {
  const open = openMeeting();
  const prev = previousMeeting();
  const agenda = openAgenda();
  const actions = sortTasks(state.db.tasks.filter((t) => t.meetingId && !t.done));
  const done = doneMeetings();
  const def = meetingDefaults();
  const next = nextMeetingDate();
  const round = defaultRound().filter((x) => x.checked).length;
  const prevOpen = prev ? meetingTasks(prev.id).filter((t) => !t.done).length : 0;
  const projs = state.db.projects.filter((p) => !p.archived).sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  let hero;
  if (open) {
    const list = steps(open);
    const discussed = list.filter((x) => x.key !== 's:afsluiting' && hasContent(open, x.key)).length;
    let resume = null;
    try { resume = sessionStorage.getItem(`pp:mstep:${open.id}`); } catch { /* */ }
    hero = `<section class="card meet-hero live">
      <div class="meet-hero-main">
        <span class="eyebrow"><span class="live-dot"></span>Nu bezig</span>
        <h2>${esc(open.title)}</h2>
        <p class="muted">Gestart om ${esc(fmtTime(open.startedAt))} door ${esc(personName(open.createdBy))} · voorzitter ${esc(personName(open.chair))} · ${discussed} van ${list.length - 1} onderdelen besproken</p>
        ${avatarRow(open.attendees || [], 28, 10)}
      </div>
      <div class="meet-hero-side"><a class="btn btn-gold btn-lg" href="${stepHref(open.id, resume || list[0]?.key || 's:terugblik')}">${icon('play')}Deelnemen</a></div>
    </section>`;
  } else {
    hero = `<section class="card meet-hero">
      <div class="meet-hero-main">
        <span class="eyebrow">${icon('calendar')}Volgend overleg</span>
        <h2>${esc(fmtDayLong(next).replace(/^./, (c) => c.toUpperCase()))} · ${esc(def.time)}</h2>
        <ul class="hero-facts">
          <li>${icon('folder')}<b>${round}</b> projecten in de ronde</li>
          <li>${icon('chat')}<b>${agenda.length}</b> aangedragen ${agenda.length === 1 ? 'punt' : 'punten'}</li>
          <li>${icon('tasks')}<b>${prevOpen}</b> open ${prevOpen === 1 ? 'actiepunt' : 'actiepunten'} van vorige keer</li>
        </ul>
      </div>
      <div class="meet-hero-side">
        <button class="btn btn-gold btn-lg" data-action="meeting:new">${icon('play')}Overleg starten</button>
        <p class="muted small">De agenda staat al klaar: actiepunten, cijfers, projecten, vooruitblik en de aangedragen punten.</p>
      </div>
    </section>`;
  }
  return `${hero}
    <section class="grid grid-main">
      <div class="card">
        ${cardHead('Agendapunten voor het volgende overleg', agenda.length ? `<span class="pill">${agenda.length}</span>` : '', 'Iedereen kan de hele week punten aandragen; koppel met <code>#project</code>')}
        ${agendaAddForm(false)}
        ${agenda.length ? `<ul class="agenda-list">${agenda.map((a) => {
          const p = a.projectId ? projectById(a.projectId) : null;
          return `<li>${avatar(a.createdBy, { size: 28 })}<div class="grow"><b>${esc(a.title)}</b>${a.detail ? `<div class="small">${esc(a.detail)}</div>` : ''}<div class="muted small">${esc(personName(a.createdBy))} · ${esc(timeAgo(a.createdAt))}${p ? ` · ${projectLabel(p)}` : ''}</div></div>
            <button class="icon-btn" data-action="agenda:edit" data-id="${esc(a.id)}" aria-label="Agendapunt aanpassen" title="Aanpassen">${icon('edit')}</button>
            <button class="icon-btn" data-action="agenda:del" data-id="${esc(a.id)}" aria-label="Agendapunt verwijderen" title="Verwijderen">${icon('trash')}</button></li>`;
        }).join('')}</ul>` : '<p class="muted small empty-line">Nog geen punten aangedragen.</p>'}
      </div>
      <div class="card">
        ${cardHead('Open actiepunten uit overleggen', actions.length ? `<span class="pill">${actions.length}</span>` : '', 'Deze komen in het volgende overleg terug')}
        ${actions.length ? `<ul class="tasks">${actions.slice(0, 10).map((t) => taskRow(t)).join('')}</ul>${actions.length > 10 ? `<p class="small"><a href="#/taken">Alle ${actions.length} in Taken</a></p>` : ''}` : '<p class="muted small empty-line">Alle actiepunten zijn afgerond.</p>'}
      </div>
    </section>
    <section class="grid grid-main">
      <div class="card">
        ${cardHead('Besluitenlijst', '', 'Alle besluiten uit het overleg, doorzoekbaar')}
        <div class="row gap-s wrap decision-tools">
          <div class="search">${icon('search')}<input type="search" placeholder="Zoek in besluiten…" value="${esc(dview.q)}" data-on-input="decisions:search" aria-label="Zoek in besluiten"></div>
          <select data-on-change="decisions:project" aria-label="Project"><option value="">Alle projecten</option>${projs.map((p) => `<option value="${esc(p.id)}"${dview.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        </div>
        <div id="decision-log">${decisionLogHtml()}</div>
      </div>
      <div class="card">
        ${cardHead('Eerdere overleggen', done.length ? `<span class="pill">${done.length}</span>` : '')}
        ${done.length ? `<ul class="meeting-list">${done.map((m) => {
          const acts = meetingTasks(m.id);
          return `<li><a href="#/overleg/${esc(m.id)}"><span class="ml-date"><b>${esc(String(parseDateKey(m.date).getDate()))}</b>${esc(fmtDate(m.date, { month: 'short' }))}</span>
            <span class="grow"><b>${esc(m.title)}</b><span class="muted small">${plural((m.decisions || []).length, 'besluit', 'besluiten')} · ${plural(acts.length, 'actiepunt', 'actiepunten')}${acts.some((t) => !t.done) ? ` (${acts.filter((t) => !t.done).length} open)` : ''}</span></span>
            ${avatarRow(m.attendees || [], 22, 4)}</a></li>`;
        }).join('')}</ul>` : '<p class="muted small empty-line">Nog geen afgeronde overleggen. Na het eerste overleg staan de notulen hier.</p>'}
      </div>
    </section>`;
}

/* =========================================================
   Overleg starten / aanpassen
   ========================================================= */
function openSetupModal(existing = null) {
  if (!guardWrite()) return;
  const editing = !!existing;
  if (!editing && openMeeting()) { location.hash = `#/overleg/${openMeeting().id}`; return; }
  const def = meetingDefaults();
  const date = existing?.date || dateKey(new Date());
  const ppl = people();
  const team = new Set(Object.keys(state.db.team));
  for (const p of state.db.projects) if (!p.archived && ['actief', 'gepland', 'onhold'].includes(p.status)) { if (p.owner) team.add(p.owner); (p.members || []).forEach((x) => team.add(x)); }
  if (me()) team.add(me());
  const attendees = new Set(existing?.attendees || [...team]);
  const round = defaultRound();
  if (editing) {
    const chosen = new Set(existing.projectIds || []);
    for (const r of round) r.checked = chosen.has(r.p.id);
  }
  const secs = editing ? existing.sections : def.sections;
  const secMap = new Map(secs.map((s) => [s.key, s]));
  const prev = previousMeeting(existing);
  const weekNo = isoWeek(parseDateKey(date));
  const title = existing?.title || def.title.replace('{week}', String(weekNo));
  openModal({
    title: editing ? 'Overleg aanpassen' : 'Overleg starten',
    size: 'lg',
    body: `<form class="form" id="meeting-form" novalidate>
      <div class="grid-2">
        <label class="field"><span>Titel</span><input type="text" name="title" maxlength="120" value="${esc(title)}"></label>
        <label class="field"><span>Datum</span><input type="date" name="date" value="${esc(date)}"></label>
      </div>
      <div class="grid-2">
        <label class="field"><span>Voorzitter</span><select name="chair">${ppl.map((x) => `<option value="${esc(x.login)}"${x.login === (existing?.chair || me()) ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Notulist</span><select name="scribe">${ppl.map((x) => `<option value="${esc(x.login)}"${x.login === (existing?.scribe || me()) ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select><small class="hint">De notulist typt de aantekeningen; anderen kunnen meekijken en aanvullen.</small></label>
      </div>
      <fieldset class="field"><legend>Aanwezig</legend>
        <div class="check-grid">${ppl.map((x) => `<label class="check"><input type="checkbox" name="attendees" value="${esc(x.login)}" data-multi="1"${attendees.has(x.login) ? ' checked' : ''}><span>${avatar(x.login, { size: 20 })}${esc(x.name)}</span></label>`).join('')}</div>
        <input type="text" name="guests" maxlength="200" placeholder="Gasten (optioneel), bijv. “Sanne (IT)”" value="${esc(existing?.guests || '')}">
      </fieldset>
      <fieldset class="field"><legend>Projecten in de ronde <small class="muted">— die aandacht nodig hebben staan bovenaan</small></legend>
        <div class="check-list">${round.map(({ p, s, checked }) => `<label class="check"><input type="checkbox" name="projectIds" value="${esc(p.id)}" data-multi="1"${checked ? ' checked' : ''}><span>${projectDot(p.color)}<b>${esc(p.name)}</b> <span class="muted small">${esc(statusLabel(p.status))}</span> ${['warning', 'critical'].includes(s.healthInfo.tone) ? healthBadge(s.health, { withHelp: false }) : ''}</span></label>`).join('') || '<p class="muted small">Geen actieve of geplande projecten.</p>'}</div>
      </fieldset>
      <fieldset class="field"><legend>Agenda</legend>
        <div class="sec-list">${SECTION_ORDER.map((k) => { const sv = secMap.get(k); return `<div class="sec-row">
          <label class="check"><input type="checkbox" name="sec_${k}"${sv || k === 'afsluiting' ? ' checked' : ''}${k === 'afsluiting' ? ' disabled' : ''}><span>${icon(SECTIONS[k].icon)}<b>${esc(SECTIONS[k].label)}</b><small class="muted">${esc(SECTIONS[k].help)}</small></span></label>
          <label class="sec-min"><input type="number" name="min_${k}" min="1" max="180" value="${esc(String(sv?.minutes || SECTIONS[k].minutes))}" aria-label="Minuten voor ${esc(SECTIONS[k].label)}"><span>min</span></label>
        </div>`; }).join('')}</div>
        <p class="hint">${icon('info')}${editing ? 'Wat al besproken is, blijft bewaard.' : `${prev ? `Vergelijkt met het overleg van ${esc(fmtDateShort(prev.date))}.` : 'Dit is het eerste overleg; vanaf volgende week zie je per project wat er veranderd is.'} De dag en de agenda worden onthouden voor de volgende keer.`}</p>
      </fieldset>
    </form>`,
    footer: `${editing ? `<button class="btn btn-ghost btn-danger-text" data-delete>${icon('trash')}Overleg verwijderen</button>` : ''}<span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn ${editing ? 'btn-primary' : 'btn-gold'}" data-save>${icon(editing ? 'check' : 'play')}${editing ? 'Opslaan' : 'Overleg starten'}</button>`,
    onMount: (el, api) => {
      const form = el.querySelector('#meeting-form');
      el.querySelector('[data-delete]')?.addEventListener('click', async () => {
        api.close();
        const ok = await confirmDialog({ title: 'Overleg verwijderen?', message: 'Gebruik dit alleen als het overleg per ongeluk is gestart. Aantekeningen en besluiten verdwijnen uit de lijst; actiepunten blijven gewone taken.', confirmLabel: 'Verwijderen', danger: true });
        if (!ok) return;
        try { await save(ops.deleteMeeting(existing.id)); toast('Overleg verwijderd'); location.hash = '#/overleg'; } catch (e) { toast(e.message, 'error'); }
      });
      el.querySelector('[data-save]').addEventListener('click', async (ev) => {
        const d = formData(form);
        if (!d.title) return showFormError(form, 'Geef het overleg een titel.');
        if (!d.date) return showFormError(form, 'Kies een datum.');
        const sections = SECTION_ORDER.filter((k) => k === 'afsluiting' || form.elements[`sec_${k}`].checked).map((k) => ({ key: k, minutes: Math.max(1, Math.min(180, +form.elements[`min_${k}`].value || SECTIONS[k].minutes)) }));
        const att = d.attendees || [];
        const known = [...state.db.people.keys()];
        const base = { title: d.title, date: d.date, chair: d.chair, scribe: d.scribe, attendees: att, absent: known.filter((l) => team.has(l) && !att.includes(l)), guests: d.guests || '', sections, projectIds: round.filter((r) => (d.projectIds || []).includes(r.p.id)).map((r) => r.p.id) };
        await busy(ev.currentTarget, async () => {
          try {
            if (editing) {
              await save(ops.updateMeeting(existing.id, base));
              api.close();
              toast('Overleg aangepast', 'success');
            } else {
              const now = new Date();
              const since = prev?.startedAt || addDays(now, -7).toISOString();
              const o = ops.createMeeting({ ...base, prevMeetingId: prev?.id || null, since, snapshot: makeSnapshot(since, now) }, { defaults: { weekday: parseDateKey(d.date).getDay(), time: def.time, sections, title: /\bweek\s+\d+\b/i.test(d.title) ? d.title.replace(/\bweek\s+\d+\b/i, 'week {week}') : d.title } });
              await save(o);
              api.close();
              location.hash = stepHref(o.id, steps(meetingById(o.id))[0]?.key || 's:afsluiting');
            }
          } catch (e) {
            if (e instanceof ops.MeetingOpenError) { api.close(); toast(e.message, 'info'); location.hash = `#/overleg/${e.meeting.id}`; return; }
            showFormError(form, e.message);
          }
        });
      });
    },
  });
}

function openAgendaModal(a) {
  if (!guardWrite()) return;
  const projs = state.db.projects.filter((p) => !p.archived).sort((x, y) => x.name.localeCompare(y.name, 'nl'));
  openModal({
    title: 'Agendapunt aanpassen',
    body: `<form class="form" id="agenda-form" novalidate>
      <label class="field"><span>Onderwerp</span><input type="text" name="title" maxlength="200" value="${esc(a.title)}"></label>
      <label class="field"><span>Toelichting</span><textarea name="detail" rows="4" maxlength="4000" placeholder="Achtergrond, vraag aan het team, links…">${esc(a.detail || '')}</textarea></label>
      <label class="field"><span>Project</span><select name="projectId"><option value="">— Geen project —</option>${projs.map((p) => `<option value="${esc(p.id)}"${p.id === a.projectId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    </form>`,
    footer: '<span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>Opslaan</button>',
    onMount: (el, api) => {
      const form = el.querySelector('#agenda-form');
      el.querySelector('[data-save]').addEventListener('click', async (ev) => {
        const d = formData(form);
        if (!d.title) return showFormError(form, 'Vul een onderwerp in.');
        await busy(ev.currentTarget, async () => {
          try { await save(ops.updateAgendaItem(a.id, { title: d.title, detail: d.detail || '', projectId: d.projectId || null })); api.close(); } catch (e) { showFormError(form, e.message); }
        });
      });
    },
  });
}

/** "#esg Licenties verlengen" → { title, projectId } */
function parseAgenda(raw) {
  let projectId = null;
  const title = raw.replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (all, sp, tag) => { const p = matchProject(tag); if (p && !projectId) { projectId = p.id; return sp; } return all; }).replace(/\s+/g, ' ').trim();
  return { title: title || raw.trim(), projectId };
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* */ } ta.remove(); return ok;
  }
}

/* =========================================================
   Weergave
   ========================================================= */
export default {
  title: (id) => {
    if (!id) return 'Overleg';
    const m = meetingById(id);
    return m ? (m.status === 'done' ? `Notulen · ${m.title}` : 'Overleg') : 'Overleg';
  },
  inMeeting: (id) => { const m = id ? meetingById(id) : null; return !!m && m.status === 'open'; },
  render(id, step) {
    if (!id) { cur = null; return overviewHtml(); }
    const m = meetingById(id);
    if (!m) { cur = null; return `<div class="empty"><h3>Overleg niet gevonden</h3><p>Het is mogelijk verwijderd.</p><a class="btn btn-primary" href="#/overleg">Naar Overleg</a></div>`; }
    if (m.status === 'done') { cur = null; return minutesPageHtml(m); }
    let key = step;
    if (!key) { try { key = sessionStorage.getItem(`pp:mstep:${m.id}`); } catch { /* */ } }
    return meetingModeHtml(m, key);
  },
  mount(root, id) {
    const m = id ? meetingById(id) : null;
    if (m && m.status === 'open') {
      setPollFast(true);
      root.querySelector('.meet-rail [aria-current="step"]')?.scrollIntoView({ block: 'nearest' });
    }
  },
  actions: {
    'meeting:new': () => openSetupModal(),
    'meeting:setup': (el) => openSetupModal(meetingById(el.dataset.meeting)),
    'meeting:goto': (el, ev) => { ev?.preventDefault?.(); if (el.dataset.step) gotoStep(el.dataset.meeting, el.dataset.step); },
    'meeting:notes': (el) => onNotesInput(el),
    'meeting:decision': async (form) => {
      const input = form.elements.text;
      const text = input.value.trim();
      if (!text || !guardWrite()) return;
      const { meeting: mid, key, project } = form.dataset;
      input.disabled = true;
      try { await save(ops.addDecision(mid, { text, ref: key, projectId: project || null })); input.value = ''; toast('Besluit vastgelegd', 'success', { timeout: 2500 }); } catch (e) { toast(e.message, 'error'); }
      input.disabled = false;
      rerender();
      document.querySelector('.discuss .decision-add input')?.focus();
    },
    'meeting:decision-del': async (el) => {
      if (!guardWrite()) return;
      const ok = await confirmDialog({ title: 'Besluit verwijderen?', message: 'Het besluit verdwijnt uit de notulen en de besluitenlijst.', confirmLabel: 'Verwijderen', danger: true });
      if (!ok) return;
      try { await save(ops.removeDecision(el.dataset.meeting, el.dataset.id)); } catch (e) { toast(e.message, 'error'); }
    },
    'meeting:done': async (el) => {
      if (!guardWrite()) return;
      const { meeting: mid, key, next } = el.dataset;
      const m = meetingById(mid);
      const now = !itemOf(m, key).discussed;
      await flush(mid, key);
      try { await save(ops.setDiscussed(mid, key, now)); } catch (e) { toast(e.message, 'error'); return; }
      if (now && next) gotoStep(mid, next); else rerender();
    },
    'meeting:status': async (el) => {
      if (!guardWrite()) return;
      const p = projectById(el.dataset.project);
      if (!p || p.status === el.dataset.status) return;
      const from = p.status;
      try {
        await save(ops.moveProject(p.id, el.dataset.status, {}));
        toast(`${p.name} → ${statusLabel(el.dataset.status)}`, 'success', { action: { label: 'Ongedaan maken', run: () => save(ops.moveProject(p.id, from, {})).catch((e) => toast(e.message, 'error')) } });
      } catch (e) { toast(e.message, 'error'); }
    },
    'meeting:present': () => setPresenting(!document.body.classList.contains('presenting')),
    'meeting:preview': async (el) => {
      await flushAll();
      const m = meetingById(el.dataset.meeting);
      openModal({ title: `Voorbeeld notulen · ${m.title}`, size: 'lg', body: minutesHtml(m), footer: `<span class="grow"></span><button class="btn btn-ghost" data-close>Sluiten</button><button class="btn btn-primary" data-copy>${icon('copy')}Kopiëren als tekst</button>`, onMount: (box) => { box.querySelector('[data-copy]').addEventListener('click', async () => { toast(await copyText(minutesText(meetingById(m.id))) ? 'Notulen gekopieerd' : 'Kopiëren lukte niet', 'success'); }); } });
    },
    'meeting:finish': async (el) => {
      if (!guardWrite()) return;
      await flushAll();
      const m = meetingById(el.dataset.meeting);
      const list = steps(m).filter((st) => st.key !== 's:afsluiting');
      const notDone = list.filter((st) => !hasContent(m, st.key)).length;
      const acts = meetingTasks(m.id).length;
      const ok = await confirmDialog({
        title: 'Overleg afronden?',
        message: `${plural((m.decisions || []).length, 'besluit', 'besluiten')} en ${plural(acts, 'actiepunt', 'actiepunten')} gaan in de notulen.${notDone ? ` <b>${plural(notDone, 'onderdeel is', 'onderdelen zijn')} nog niet besproken</b>; niet-besproken agendapunten schuiven door naar volgende keer.` : ''}`,
        confirmLabel: 'Afronden en notulen maken',
      });
      if (!ok) return;
      try {
        await save(ops.finishMeeting(m.id));
        setPresenting(false);
        try { localStorage.removeItem(timeKeyOf(m.id)); sessionStorage.removeItem(`pp:mstep:${m.id}`); } catch { /* */ }
        toast('Overleg afgerond. De notulen staan klaar.', 'success');
        location.hash = `#/overleg/${m.id}`;
      } catch (e) { toast(e.message, 'error'); }
    },
    'meeting:reopen': async (el) => {
      if (!guardWrite()) return;
      try { await save(ops.reopenMeeting(el.dataset.meeting)); location.hash = stepHref(el.dataset.meeting, 's:afsluiting'); } catch (e) {
        if (e instanceof ops.MeetingOpenError) { toast(`${e.message} Rond dat eerst af.`, 'info'); return; }
        toast(e.message, 'error');
      }
    },
    'meeting:print': (el) => {
      const m = meetingById(el.dataset.meeting);
      printReport({ title: `Notulen ${m.title}`, subtitle: esc(`${fmtDayLong(m.date)}${m.startedAt ? ` · ${fmtRange(m)}` : ''}`), bodyHtml: minutesHtml(m) });
    },
    'meeting:copy': async (el) => { toast(await copyText(minutesText(meetingById(el.dataset.meeting))) ? 'Notulen gekopieerd. Plak ze in Teams of Outlook.' : 'Kopiëren lukte niet', 'success'); },
    'meeting:download': (el) => { const m = meetingById(el.dataset.meeting); download(`notulen-${m.date}.txt`, minutesText(m)); },
    'agenda:add': async (form) => {
      const input = form.elements.title;
      const raw = input.value.trim();
      if (!raw || !guardWrite()) return;
      const { title, projectId } = parseAgenda(raw);
      input.disabled = true;
      try { await save(ops.addAgendaItem({ title, projectId })); input.value = ''; toast(form.dataset.inMeeting ? 'Punt toegevoegd aan de agenda' : 'Agendapunt toegevoegd voor het volgende overleg', 'success', { timeout: 3000 }); } catch (e) { toast(e.message, 'error'); }
      input.disabled = false;
      rerender();
    },
    'agenda:edit': (el) => { const a = state.db.agenda.find((x) => x.id === el.dataset.id); if (a) openAgendaModal(a); },
    'agenda:del': async (el) => {
      if (!guardWrite()) return;
      const a = state.db.agenda.find((x) => x.id === el.dataset.id);
      if (!a) return;
      const ok = await confirmDialog({ title: 'Agendapunt verwijderen?', message: `“${esc(a.title)}”${a.createdBy !== me() ? ` is aangedragen door ${esc(personName(a.createdBy))}.` : ''}`, confirmLabel: 'Verwijderen', danger: true });
      if (!ok) return;
      try { await save(ops.deleteAgendaItem(a.id)); } catch (e) { toast(e.message, 'error'); }
    },
    'decisions:search': (el) => { dview.q = el.value; const box = document.getElementById('decision-log'); if (box) box.innerHTML = decisionLogHtml(); },
    'decisions:project': (el) => { dview.project = el.value; const box = document.getElementById('decision-log'); if (box) box.innerHTML = decisionLogHtml(); },
    'decisions:all': () => { dview.all = true; const box = document.getElementById('decision-log'); if (box) box.innerHTML = decisionLogHtml(); },
  },
};

/** Voor de projectpagina: wat er in overleggen over dit project is besproken en besloten. */
export function projectMeetingCard(p) {
  const rows = [];
  for (const m of state.db.meetings) {
    const key = `p:${p.id}`;
    const it = itemOf(m, key);
    const decs = (m.decisions || []).filter((d) => d.projectId === p.id);
    const acts = meetingTasks(m.id).filter((t) => t.projectId === p.id);
    if ((it.notes || '').trim() || decs.length || acts.length) rows.push({ m, it, decs, acts });
  }
  if (!rows.length) return '';
  return `<section class="card">
    ${cardHead('Uit het overleg', `<a class="btn btn-ghost btn-sm" href="#/overleg">${icon('users')}Overleg</a>`, 'Wat er in het weekoverleg over dit project is besproken en besloten')}
    <ul class="meeting-notes">${rows.slice(0, 4).map(({ m, it, decs, acts }) => `<li>
      <div class="mn-head"><a href="#/overleg/${esc(m.id)}"><b>${esc(fmtDayLong(m.date))}</b></a>${m.status === 'open' ? ' <span class="pill live">nu bezig</span>' : ''}</div>
      ${(it.notes || '').trim() ? `<div class="rich small">${richText(it.notes)}</div>` : ''}
      ${decs.length ? `<ul class="decisions">${decs.map((d) => `<li class="decision"><span class="decision-ic">${icon('check')}</span><div class="decision-text">${esc(d.text)}</div></li>`).join('')}</ul>` : ''}
      ${acts.length ? `<p class="muted small">${plural(acts.length, 'actiepunt', 'actiepunten')}: ${acts.map((t) => `${esc(t.title)} (${esc(personName(t.assignee))}${t.done ? ', afgerond' : ''})`).join('; ')}</p>` : ''}
    </li>`).join('')}</ul>
  </section>`;
}

/** Live-indicator voor het menu. */
export const meetingLive = () => !!openMeeting();
