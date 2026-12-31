// Taken: snel iets noteren als het je te binnen schiet, op je dashboard, per project en voor het team.

import {
  state, me, save, rerender, personName, projectById, sortedProjects, projectTasks,
} from '../store.js';
import * as ops from '../ops.js';
import {
  esc, dateKey, parseDateKey, startOfDay, startOfWeek, addDays, daysBetween, fmtDate, fmtDateShort, timeAgo,
} from '../util.js';
import { icon, avatar, openModal, toast, confirmDialog, busy, projectDot, emptyState } from '../ui.js';
import { guardWrite } from './diagnose.js';
import { startTimerFlow } from '../timer.js';
import { download, toCSV } from '../export.js';

/* =========================================================
   Slimme invoer: "Offerte nalopen vrijdag #portaal @lisa-bakker !"
   ========================================================= */
const WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const PRE = '(?:(?:op|voor|vóór|uiterlijk)\\s+)?';
const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');

export function matchProject(tag) {
  const t = String(tag).toLowerCase();
  const list = sortedProjects().filter((p) => p.status !== 'afgerond');
  const all = sortedProjects();
  let p = all.find((x) => (x.code || '').toLowerCase() === t);
  if (!p && /^\d+$/.test(t)) p = list.find((x) => (x.code || '').toLowerCase().endsWith(`-${t.padStart(3, '0')}`));
  if (!p && slug(t).length >= 3) {
    const s = slug(t);
    p = list.find((x) => slug(x.name).startsWith(s)) || list.find((x) => slug(x.name).includes(s)) || all.find((x) => slug(x.name).includes(s));
  }
  return p || null;
}

export function parseQuick(input, { now = new Date() } = {}) {
  const out = { title: '', due: null, projectId: null, assignee: null, priority: null, unknown: [] };
  const today = startOfDay(now);
  let text = ` ${String(input || '')} `;
  const take = (re, fn) => { text = text.replace(re, (...a) => { const r = fn(...a); return r === null ? a[0] : ' '; }); };

  take(/\s@([a-z0-9](?:[a-z0-9-]{0,38}))(?=\s)/gi, (m, login) => {
    const hit = [...state.db.people.keys()].find((k) => k.toLowerCase() === login.toLowerCase());
    if (!hit) { out.unknown.push(login); return null; }
    if (out.assignee) return null;
    out.assignee = hit;
    return '';
  });
  take(/\s#([\w.\-À-ž]{2,})(?=\s)/g, (m, tag) => {
    if (out.projectId) return null;
    const p = matchProject(tag);
    if (!p) return null;
    out.projectId = p.id;
    return '';
  });
  take(/\s(!{1,3}|!hoog|!belangrijk|!urgent|!prio)(?=\s)/gi, () => { out.priority = 'hoog'; return ''; });

  const setDue = (d) => { out.due = dateKey(d); return ''; };
  take(new RegExp(`\\s${PRE}(vandaag|morgen|overmorgen)(?=\\s)`, 'i'), (m, w) => (out.due ? null : setDue(addDays(today, { vandaag: 0, morgen: 1, overmorgen: 2 }[w.toLowerCase()]))));
  take(new RegExp(`\\s${PRE}volgende week(?=\\s)`, 'i'), () => (out.due ? null : setDue(addDays(startOfWeek(today), 7))));
  take(new RegExp(`\\s${PRE}(${WEEKDAYS.join('|')})(?=\\s)`, 'i'), (m, w) => {
    if (out.due) return null;
    let diff = (WEEKDAYS.indexOf(w.toLowerCase()) - today.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    return setDue(addDays(today, diff));
  });
  take(new RegExp(`\\s${PRE}(\\d{1,2})[-/](\\d{1,2})(?:[-/](\\d{2,4}))?(?=\\s)`), (m, d, mo, y) => {
    if (out.due) return null;
    const year = y ? (+y < 100 ? 2000 + +y : +y) : today.getFullYear();
    let dt = new Date(year, +mo - 1, +d);
    if (dt.getMonth() !== +mo - 1 || dt.getDate() !== +d) return null;
    if (!y && dt < today) dt = new Date(year + 1, +mo - 1, +d);
    return setDue(dt);
  });
  out.title = text.replace(/\s+/g, ' ').trim();
  return out;
}

/* =========================================================
   Hulpfuncties
   ========================================================= */
export function dueInfo(due, now = new Date()) {
  if (!due) return null;
  const d = parseDateKey(due);
  const diff = daysBetween(startOfDay(now), d);
  let label;
  let tone = 'normal';
  if (diff < -1) { label = `${-diff} dagen te laat`; tone = 'late'; } else if (diff === -1) { label = 'Gisteren'; tone = 'late'; } else if (diff === 0) { label = 'Vandaag'; tone = 'today'; } else if (diff === 1) label = 'Morgen';
  else if (diff < 7) label = fmtDate(d, { weekday: 'long' }).replace(/^./, (c) => c.toUpperCase());
  else label = fmtDateShort(d);
  return { label, tone, diff, date: d };
}

const prioRank = (t) => (t.priority === 'hoog' ? 0 : 1);
export function sortTasks(list) {
  return list.slice().sort((a, b) => prioRank(a) - prioRank(b) || (a.due || '9999').localeCompare(b.due || '9999') || (a.createdAt < b.createdAt ? -1 : 1));
}

export function bucketOf(t, now = new Date()) {
  if (!t.due) return 'none';
  const diff = daysBetween(startOfDay(now), parseDateKey(t.due));
  if (diff < 0) return 'late';
  if (diff === 0) return 'today';
  if (diff <= 7) return 'soon';
  return 'later';
}
const BUCKETS = [['late', 'Te laat'], ['today', 'Vandaag'], ['soon', 'Komende 7 dagen'], ['later', 'Later'], ['none', 'Zonder datum']];

export const myOpenTasks = () => state.db.tasks.filter((t) => !t.done && t.assignee === me());
export const myUrgentCount = () => myOpenTasks().filter((t) => t.due && t.due <= dateKey(new Date())).length;

/* =========================================================
   Weergave
   ========================================================= */
export function taskRow(t, { showProject = true, showAssignee = true, showMine = false, showEstimate = false } = {}) {
  const p = t.projectId ? projectById(t.projectId) : null;
  const di = !t.done ? dueInfo(t.due) : null;
  const fromOther = t.assignee === me() && t.createdBy !== me();
  return `<li class="task${t.done ? ' done' : ''}${di?.tone === 'late' ? ' late' : ''}${t.priority === 'hoog' ? ' prio' : ''}" data-id="${esc(t.id)}">
    <button class="check-btn" data-action="task:toggle" data-id="${esc(t.id)}" aria-pressed="${!!t.done}" aria-label="${t.done ? 'Heropenen' : 'Afvinken'}" title="${t.done ? 'Heropenen' : 'Afvinken'}">${t.done ? icon('check') : ''}</button>
    <div class="task-main">
      <button class="task-title" data-action="task:edit" data-id="${esc(t.id)}">${esc(t.title)}</button>
      <div class="task-meta">
        ${t.priority === 'hoog' && !t.done ? `<span class="tchip prio">${icon('flag')}Hoog</span>` : ''}
        ${di ? `<span class="tchip due ${di.tone}">${icon('calendar')}${esc(di.label)}</span>` : ''}
        ${t.done && t.doneAt ? `<span class="tchip">${icon('check')}Afgerond ${esc(timeAgo(t.doneAt))}${t.doneBy && t.doneBy !== t.assignee ? ` door ${esc(personName(t.doneBy))}` : ''}</span>` : ''}
        ${showProject && p ? `<a class="tchip proj" href="#/project/${esc(p.id)}">${projectDot(p.color)}${esc(p.name)}</a>` : ''}
        ${showAssignee && (showMine || t.assignee !== me()) ? `<span class="tchip who">${avatar(t.assignee, { size: 16 })}${esc(t.assignee === me() ? 'Jij' : personName(t.assignee))}</span>` : ''}
        ${showEstimate && !t.done && +t.estimate > 0 ? `<span class="tchip" title="Geschatte tijd">${icon('clock')}± ${esc(String(t.estimate).replace('.', ','))} u</span>` : ''}
        ${fromOther && !showEstimate ? `<span class="tchip from">van ${esc(personName(t.createdBy))}</span>` : ''}
        ${t.notes ? `<span class="tchip" title="Heeft een toelichting">${icon('note')}</span>` : ''}
      </div>
    </div>
    ${p && !t.done && p.status !== 'afgerond' ? `<button class="icon-btn task-play" data-action="task:timer" data-id="${esc(t.id)}" title="Timer starten voor deze taak">${icon('play')}</button>` : ''}
  </li>`;
}

export function taskGroups(tasks, opts = {}) {
  const groups = new Map(BUCKETS.map(([k]) => [k, []]));
  for (const t of tasks) groups.get(bucketOf(t)).push(t);
  return BUCKETS.filter(([k]) => groups.get(k).length).map(([k, label]) => `
    <div class="task-group tg-${k}">
      <h3 class="task-group-h">${esc(label)}<span class="count">${groups.get(k).length}</span></h3>
      <ul class="tasks">${sortTasks(groups.get(k)).map((t) => taskRow(t, opts)).join('')}</ul>
    </div>`).join('');
}

let qtSeq = 0;
export function quickAdd({ projectId = '', phaseId = '', placeholder = '', meetingId = '', meetingRef = '', button = 'Toevoegen' } = {}) {
  const key = `qt${++qtSeq}`;
  return `<form class="quick-task" data-on-submit="task:quick" data-project="${esc(projectId || '')}"${phaseId ? ` data-phase="${esc(phaseId)}"` : ''} data-qt="${key}"${meetingId ? ` data-meeting="${esc(meetingId)}" data-meeting-ref="${esc(meetingRef)}"` : ''}>
    <span class="qt-icon">${icon('plus')}</span>
    <input type="text" name="q" autocomplete="off" maxlength="300" placeholder="${esc(placeholder || 'Nieuwe taak… bijv. “Offerte nalopen vrijdag #project @collega !”')}" data-on-input="task:preview" data-soft-focus aria-label="Nieuwe taak">
    <button class="btn btn-primary btn-sm" type="submit">${esc(button)}</button>
    <div class="qt-preview" aria-live="polite"></div>
  </form>`;
}

function previewChips(parsed, fallbackProject) {
  const chips = [];
  if (parsed.due) chips.push(`<span class="tchip due">${icon('calendar')}${esc(dueInfo(parsed.due).label)} · ${esc(fmtDateShort(parsed.due))}</span>`);
  const pid = parsed.projectId || fallbackProject;
  if (pid && projectById(pid)) chips.push(`<span class="tchip proj">${projectDot(projectById(pid).color)}${esc(projectById(pid).name)}</span>`);
  if (parsed.assignee) chips.push(`<span class="tchip who">${avatar(parsed.assignee, { size: 16 })}${esc(personName(parsed.assignee))}</span>`);
  if (parsed.priority) chips.push(`<span class="tchip prio">${icon('flag')}Hoog</span>`);
  for (const u of parsed.unknown || []) chips.push(`<span class="tchip due late" title="Deze collega heeft de planner nog niet gebruikt. Voeg hem toe als teamlid bij een project, of laat hem eerst inloggen.">@${esc(u)} is (nog) onbekend</span>`);
  return chips.join('');
}

/* =========================================================
   Taakvenster (nieuw via + Taak / T, of bewerken)
   ========================================================= */
export function openTaskModal(task = null, defaults = {}) {
  if (!guardWrite()) return;
  const editing = !!task;
  const t = task || { title: '', notes: '', projectId: defaults.projectId || '', assignee: me(), due: '', priority: 'normaal' };
  const people = [...state.db.people.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  const projs = sortedProjects().filter((p) => p.status !== 'afgerond' || p.id === t.projectId);
  const today = new Date();
  const quickDates = [['Vandaag', dateKey(today)], ['Morgen', dateKey(addDays(today, 1))], ['Volgende week', dateKey(addDays(startOfWeek(today), 7))], ['Geen', '']];
  openModal({
    title: editing ? 'Taak bewerken' : 'Nieuwe taak',
    size: 'md',
    body: `<form class="form" id="task-form" novalidate>
      <label class="field"><span>Wat moet er gebeuren? <i class="req">*</i></span>
        <input type="text" name="title" maxlength="300" value="${esc(t.title)}" placeholder="bijv. Offerte nalopen vrijdag #project @collega !" autofocus>
        ${editing ? '' : '<small class="hint">Tip: typ <code>morgen</code>, <code>vrijdag</code> of <code>18-12</code>, <code>#project</code>, <code>@collega</code> en <code>!</code> voor hoge prioriteit — de velden hieronder vullen zich vanzelf.</small>'}
        <div class="qt-preview" data-modal-preview></div>
      </label>
      <div class="grid-2">
        <label class="field"><span>Project</span><select name="projectId"><option value="">— Geen project —</option>${projs.map((p) => `<option value="${esc(p.id)}"${p.id === t.projectId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Voor wie</span><select name="assignee">${people.map((x) => `<option value="${esc(x.login)}"${x.login === t.assignee ? ' selected' : ''}>${esc(x.name)}${x.login === me() ? ' (ik)' : ''}</option>`).join('')}</select></label>
      </div>
      <div class="grid-2" data-phase-fields>
        <label class="field"><span>Fase</span><select name="phaseId"></select></label>
        <label class="field"><span>Geschatte uren</span><input type="number" name="estimate" min="0" step="0.5" value="${esc(t.estimate ?? '')}" placeholder="bijv. 4"></label>
      </div>
      <div class="grid-2">
        <label class="field"><span>Deadline</span><input type="date" name="due" value="${esc(t.due || '')}">
          <span class="quick-dates">${quickDates.map(([l, v]) => `<button type="button" class="btn btn-ghost btn-sm" data-qd="${v}">${l}</button>`).join('')}</span></label>
        <label class="field"><span>Prioriteit</span><label class="check"><input type="checkbox" name="prio"${t.priority === 'hoog' ? ' checked' : ''}><span>${icon('flag')} Hoge prioriteit</span></label></label>
      </div>
      <label class="field"><span>Toelichting</span><textarea name="notes" rows="3" maxlength="4000" placeholder="Optioneel: details, links, context">${esc(t.notes || '')}</textarea></label>
      <p class="hint">${icon('users')} Taken zijn zichtbaar voor je team. Wijs je een taak toe aan een collega, dan ziet die hem op zijn dashboard.</p>
      ${editing ? `<p class="muted small">Aangemaakt door ${esc(personName(t.createdBy))} · ${esc(timeAgo(t.createdAt))}</p>` : ''}
    </form>`,
    footer: `${editing ? `<button class="btn btn-ghost btn-danger-text" data-delete>${icon('trash')}Verwijderen</button>` : ''}<span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>${icon('check')}${editing ? 'Opslaan' : 'Taak toevoegen'}</button>`,
    onMount: (el, api) => {
      const form = el.querySelector('#task-form');
      const touched = new Set();
      const syncPhases = (selected) => {
        const phases = projectById(form.elements.projectId.value)?.phases || [];
        form.querySelector('[data-phase-fields]').hidden = !phases.length;
        form.elements.phaseId.innerHTML = `<option value="">— Geen fase —</option>${phases.map((ph) => `<option value="${esc(ph.id)}"${ph.id === selected ? ' selected' : ''}>${esc(ph.name)}</option>`).join('')}`;
      };
      syncPhases(t.phaseId);
      form.elements.projectId.addEventListener('change', () => syncPhases(form.elements.phaseId.value));
      ['projectId', 'assignee', 'due', 'prio'].forEach((n) => form.elements[n].addEventListener('change', () => touched.add(n)));
      el.querySelectorAll('[data-qd]').forEach((b) => b.addEventListener('click', () => { form.elements.due.value = b.dataset.qd; touched.add('due'); }));
      const prev = form.querySelector('[data-modal-preview]');
      if (!editing) {
        form.elements.title.addEventListener('input', () => {
          const pq = parseQuick(form.elements.title.value);
          if (pq.projectId && !touched.has('projectId') && form.elements.projectId.value !== pq.projectId) { form.elements.projectId.value = pq.projectId; syncPhases(form.elements.phaseId.value); }
          if (pq.assignee && !touched.has('assignee')) form.elements.assignee.value = pq.assignee;
          if (pq.due && !touched.has('due')) form.elements.due.value = pq.due;
          if (pq.priority && !touched.has('prio')) form.elements.prio.checked = true;
          prev.innerHTML = (pq.due || pq.projectId || pq.assignee || pq.priority || pq.unknown.length) ? `<span class="muted small">Herkend:</span> ${previewChips(pq)}` : '';
        });
      }
      const submit = async () => {
        let title = form.elements.title.value.trim();
        if (!editing) { const pq = parseQuick(title); if (pq.title) title = pq.title; }
        if (!title) { form.elements.title.focus(); form.elements.title.classList.add('invalid'); return; }
        const data = { title, notes: form.elements.notes.value.trim(), projectId: form.elements.projectId.value || null, assignee: form.elements.assignee.value || me(), due: form.elements.due.value || null, priority: form.elements.prio.checked ? 'hoog' : 'normaal', phaseId: form.elements.phaseId.value || null, estimate: +form.elements.estimate.value > 0 ? +form.elements.estimate.value : null };
        await busy(el.querySelector('[data-save]'), async () => {
          try {
            if (editing) { await save(ops.updateTask(task.id, data)); toast('Taak bijgewerkt', 'success', { timeout: 2000 }); } else {
              const o = ops.createTask(data);
              await save(o);
              toastCreated(o.id, data);
            }
            api.close(true);
          } catch (e) { toast(e.message, 'error'); }
        });
      };
      el.querySelector('[data-save]').onclick = submit;
      form.elements.title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      el.querySelector('[data-delete]')?.addEventListener('click', async () => {
        if (!(await confirmDialog({ title: 'Taak verwijderen?', message: `“${esc(task.title)}” wordt verwijderd.`, confirmLabel: 'Verwijderen', danger: true }))) return;
        try { await save(ops.deleteTask(task.id)); toast('Taak verwijderd'); api.close(true); } catch (e) { toast(e.message, 'error'); }
      });
    },
  });
}

function toastCreated(id, data) {
  const who = data.assignee && data.assignee !== me() ? ` voor ${personName(data.assignee)}` : '';
  const when = data.due ? ` · ${dueInfo(data.due).label.toLowerCase()}` : '';
  toast(`Taak toegevoegd${who}${when}`, 'success', {
    timeout: 5000,
    action: { label: 'Ongedaan maken', run: async () => { try { await save(ops.deleteTask(id)); toast('Taak verwijderd'); } catch (e) { toast(e.message, 'error'); } } },
  });
}

/* =========================================================
   Dashboardkaart en projecttabblad
   ========================================================= */
export function myTasksCard() {
  const open = myOpenTasks();
  const urgentSoon = open.filter((t) => ['late', 'today', 'soon'].includes(bucketOf(t)));
  const rest = open.length - urgentSoon.length;
  const late = open.filter((t) => bucketOf(t) === 'late').length;
  const shown = urgentSoon.length ? urgentSoon : sortTasks(open).slice(0, 6);
  return `<div class="card my-tasks">
    <div class="card-head"><div><h2>Mijn taken</h2><p class="card-sub">${open.length ? `${open.length} open${late ? ` · <span class="text-critical">${late} te laat</span>` : ''}` : 'Alles is af'}</p></div>
      <div class="card-tools"><a class="btn btn-ghost btn-sm" href="#/taken">Alle taken</a></div></div>
    ${quickAdd({ placeholder: 'Schiet je iets te binnen? Typ het hier…' })}
    ${open.length ? (urgentSoon.length ? taskGroups(shown.slice(0, 12)) : `<ul class="tasks">${shown.map((t) => taskRow(t)).join('')}</ul>`) : `<div class="tasks-empty">${icon('check')}<span>Geen open taken. Lekker bezig!</span></div>`}
    ${urgentSoon.length && rest ? `<a class="more-link" href="#/taken">+ ${rest} ${rest === 1 ? 'taak' : 'taken'} voor later of zonder datum</a>` : ''}
  </div>`;
}

const pv = { projectId: null, showDone: false };
export function projectTasksTab(p) {
  if (pv.projectId !== p.id) { pv.projectId = p.id; pv.showDone = false; }
  const all = projectTasks(p.id);
  const open = all.filter((t) => !t.done);
  const done = all.filter((t) => t.done).sort((a, b) => (a.doneAt < b.doneAt ? 1 : -1));
  return `<section class="card">
    <div class="card-head"><div><h2>Taken</h2><p class="card-sub">${open.length} open · ${done.length} afgerond — van het hele team</p></div>
      <div class="card-tools"><button class="btn btn-ghost btn-sm" data-action="task:new" data-project="${esc(p.id)}">${icon('plus')}Taak met details</button></div></div>
    ${quickAdd({ projectId: p.id, placeholder: `Nieuwe taak voor ${p.name}… (bijv. “Testplan schrijven vrijdag @collega”)` })}
    ${open.length ? taskGroups(open) : '<p class="muted small empty-line">Geen open taken voor dit project.</p>'}
    ${done.length ? `<button class="btn btn-ghost btn-sm done-toggle" data-action="task:toggle-done">${icon(pv.showDone ? 'chevronDown' : 'chevronRight')}Afgerond (${done.length})</button>${pv.showDone ? `<ul class="tasks done-list">${done.slice(0, 100).map((t) => taskRow(t)).join('')}</ul>` : ''}` : ''}
  </section>`;
}

/* =========================================================
   Pagina "Taken"
   ========================================================= */
const view = { scope: 'mine', status: 'open', project: '', q: '' };

function filtered() {
  const q = view.q.trim().toLowerCase();
  return state.db.tasks.filter((t) => {
    if (view.scope === 'mine' && t.assignee !== me()) return false;
    if (view.scope === 'delegated' && !(t.createdBy === me() && t.assignee !== me())) return false;
    if (view.status === 'open' ? t.done : !t.done) return false;
    if (view.project === '_none' ? !!t.projectId : view.project && t.projectId !== view.project) return false;
    if (q && !`${t.title} ${t.notes || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export default {
  title: 'Taken',
  render() {
    const list = filtered();
    const count = (scope) => state.db.tasks.filter((t) => !t.done && (scope === 'mine' ? t.assignee === me() : scope === 'delegated' ? t.createdBy === me() && t.assignee !== me() : true)).length;
    const scopes = [['mine', 'Mijn taken'], ['delegated', 'Uitgezet bij anderen'], ['team', 'Hele team']];
    const done = list.slice().sort((a, b) => (a.doneAt < b.doneAt ? 1 : -1));
    return `
      <section class="toolbar">
        <div class="seg">${scopes.map(([k, l]) => `<button class="${view.scope === k ? 'active' : ''}" data-action="tasks:scope" data-scope="${k}">${l}<span class="count">${count(k)}</span></button>`).join('')}</div>
        <div class="seg small">${[['open', 'Open'], ['done', 'Afgerond']].map(([k, l]) => `<button class="${view.status === k ? 'active' : ''}" data-action="tasks:status" data-status="${k}">${l}</button>`).join('')}</div>
        <select data-on-change="tasks:project" aria-label="Project" class="w-auto"><option value="">Alle projecten</option><option value="_none"${view.project === '_none' ? ' selected' : ''}>Zonder project</option>${sortedProjects().map((p) => `<option value="${esc(p.id)}"${view.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <div class="search">${icon('search')}<input type="search" placeholder="Zoek in taken…" value="${esc(view.q)}" data-on-input="tasks:search" aria-label="Zoek in taken"></div>
        <span class="grow"></span>
        <button class="btn btn-ghost btn-sm" data-action="tasks:csv">${icon('download')}CSV</button>
        <button class="btn btn-primary" data-action="task:new">${icon('plus')}Nieuwe taak</button>
      </section>
      <section class="card">
        ${quickAdd({ projectId: view.project && view.project !== '_none' ? view.project : '' })}
        ${!list.length ? (state.db.tasks.length ? '<p class="muted small empty-line">Geen taken voor deze selectie.</p>' : emptyState('Nog geen taken', 'Typ hierboven wat er moet gebeuren, of druk ergens in de app op <b>T</b> om snel een taak toe te voegen.')) : view.status === 'open'
          ? taskGroups(list, { showAssignee: view.scope !== 'mine' })
          : `<ul class="tasks">${done.slice(0, 300).map((t) => taskRow(t, { showAssignee: view.scope !== 'mine' })).join('')}</ul>`}
      </section>`;
  },
  mount(root) {
    const s = root.querySelector('.toolbar .search input');
    if (s && view.q && view.refocus) { view.refocus = false; s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  },
  actions: {
    'tasks:scope': (el) => { view.scope = el.dataset.scope; rerender(); },
    'tasks:status': (el) => { view.status = el.dataset.status; rerender(); },
    'tasks:project': (el) => { view.project = el.value; rerender(); },
    'tasks:search': (el) => { view.q = el.value; clearTimeout(searchT); searchT = setTimeout(() => { view.refocus = true; rerender(); }, 200); },
    'tasks:csv': () => {
      const cols = [
        { label: 'Taak', value: (t) => t.title },
        { label: 'Status', value: (t) => (t.done ? 'Afgerond' : 'Open') },
        { label: 'Deadline', value: (t) => t.due || '' },
        { label: 'Prioriteit', value: (t) => t.priority || 'normaal' },
        { label: 'Project', value: (t) => projectById(t.projectId)?.name || '' },
        { label: 'Fase', value: (t) => projectById(t.projectId)?.phases?.find((ph) => ph.id === t.phaseId)?.name || '' },
        { label: 'Geschatte uren', value: (t) => (t.estimate ? String(t.estimate).replace('.', ',') : '') },
        { label: 'Voor', value: (t) => personName(t.assignee) },
        { label: 'Aangemaakt door', value: (t) => personName(t.createdBy) },
        { label: 'Aangemaakt op', value: (t) => (t.createdAt || '').slice(0, 10) },
        { label: 'Afgerond op', value: (t) => (t.doneAt || '').slice(0, 10) },
        { label: 'Toelichting', value: (t) => t.notes || '' },
      ];
      download(`taken-${dateKey(new Date())}.csv`, toCSV(cols, sortTasks(filtered())), 'text/csv;charset=utf-8');
    },
  },
};
let searchT;

/* =========================================================
   Acties die overal werken (dashboard, project, takenpagina)
   ========================================================= */
export const taskActions = {
  'task:new': (el) => openTaskModal(null, { projectId: el?.dataset?.project || '' }),
  'task:edit': (el) => { const t = state.db.tasks.find((x) => x.id === el.dataset.id); if (t) openTaskModal(t); },
  'task:toggle': async (el) => {
    if (!guardWrite()) return;
    const t = state.db.tasks.find((x) => x.id === el.dataset.id);
    if (!t) return;
    const done = !t.done;
    el.closest('.task')?.classList.toggle('done', done);
    el.innerHTML = done ? icon('check') : '';
    el.disabled = true;
    try {
      await save(ops.setTaskDone(t.id, done));
      if (done) toast(`Afgerond: ${t.title}`, 'success', { timeout: 4000, action: { label: 'Ongedaan maken', run: () => save(ops.setTaskDone(t.id, false)).catch((e) => toast(e.message, 'error')) } });
    } catch (e) {
      toast(e.message, 'error');
      rerender();
    }
  },
  'task:timer': (el) => {
    const t = state.db.tasks.find((x) => x.id === el.dataset.id);
    if (t?.projectId) startTimerFlow({ projectId: t.projectId, description: t.title });
  },
  'task:toggle-done': () => { pv.showDone = !pv.showDone; rerender(); },
  'task:preview': (el) => {
    const form = el.form;
    const pq = parseQuick(el.value);
    const box = form.querySelector('.qt-preview');
    const chips = previewChips(pq, null);
    box.innerHTML = chips ? `<span class="muted small">Herkend:</span> ${chips}` : '';
  },
  'task:quick': async (form) => {
    const input = form.elements.q;
    const raw = input.value.trim();
    if (!raw) return;
    if (!guardWrite()) return;
    const pq = parseQuick(raw);
    const title = pq.title || raw;
    const data = { title, projectId: pq.projectId || form.dataset.project || null, assignee: pq.assignee || me(), due: pq.due, priority: pq.priority || 'normaal' };
    if (form.dataset.phase && data.projectId === form.dataset.project) {
      data.phaseId = form.dataset.phase;
      // Geen datum getypt? Dan het einde van de fase, zodat de stap niet uit beeld raakt.
      const ph = projectById(data.projectId)?.phases?.find((x) => x.id === data.phaseId);
      if (!data.due && ph?.end) data.due = ph.end >= dateKey(new Date()) ? ph.end : dateKey(new Date());
    }
    if (form.dataset.meeting) Object.assign(data, { meetingId: form.dataset.meeting, meetingRef: form.dataset.meetingRef || null });
    const key = form.dataset.qt;
    const btn = form.querySelector('button[type=submit]');
    input.disabled = true;
    await busy(btn, async () => {
      try {
        const o = ops.createTask(data);
        await save(o);
        input.value = '';
        toastCreated(o.id, data);
      } catch (e) { toast(e.message, 'error'); }
    });
    input.disabled = false;
    rerender();
    // focus terug in hetzelfde invoerveld, zodat je meteen de volgende kunt typen
    const idx = [...document.querySelectorAll('form.quick-task')].findIndex((f) => f.dataset.qt === key);
    const forms = document.querySelectorAll('form.quick-task');
    (forms[idx] || forms[0])?.elements.q.focus();
  },
};

/* =========================================================
   Melding als iemand anders je een taak geeft
   ========================================================= */
let knownTasks = null;
export function checkNewTasks() {
  if (!state.user) { knownTasks = null; return; }
  const keyOf = (t) => `${t.id}:${t.assignee}`;
  if (!knownTasks) { knownTasks = new Set(state.db.tasks.map(keyOf)); return; }
  const fresh = state.db.tasks.filter((t) => !knownTasks.has(keyOf(t)));
  for (const t of state.db.tasks) knownTasks.add(keyOf(t));
  const forMe = fresh.filter((t) => !t.done && t.assignee === me() && (t.updatedBy || t.createdBy) !== me());
  if (forMe.length > 3) { // bijvoorbeeld een nieuw stappenplan: één melding in plaats van een hele stapel
    const names = [...new Set(forMe.map((t) => projectById(t.projectId)?.name).filter(Boolean))];
    toast(`☑️ Je hebt ${forMe.length} nieuwe taken${names.length === 1 ? ` in ${names[0]}` : ''}`, 'info', { timeout: 8000, action: { label: 'Bekijken', run: () => { location.hash = '#/taken'; } } });
    return;
  }
  for (const t of forMe) {
    const by = personName(t.updatedBy || t.createdBy);
    toast(`☑️ ${by} gaf je een taak: ${t.title}${t.due ? ` (${dueInfo(t.due).label.toLowerCase()})` : ''}`, 'info', { timeout: 8000, action: { label: 'Bekijken', run: () => { location.hash = '#/taken'; } } });
  }
}
