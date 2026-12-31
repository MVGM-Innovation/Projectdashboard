// Advies in beeld: de kaart "Wat moet er nu gebeuren?" en het advies per project. De oplossingen staan in solutions.js.

import {
  state, me, save, rerender, projectById, projectTasks,
} from '../store.js';
import * as ops from '../ops.js';
import {
  allAdvice, projectAdvice, isSnoozed, snooze, dueCheckins,
} from '../advice.js';
import { rescheduleTasks } from '../plan.js';
import { esc, dateKey, plural } from '../util.js';
import {
  icon, toast, busy, projectLabel,
} from '../ui.js';
import { guardWrite } from './diagnose.js';

/* ---------- Opslaan met "Ongedaan maken" ---------- */
export async function saveWithUndo(op, message) {
  await save(op);
  toast(message, 'success', {
    timeout: 8000,
    action: op.undo ? { label: 'Ongedaan maken', run: async () => { try { await save(op.undo()); toast('Teruggezet'); } catch (e) { toast(e.message, 'error'); } } } : null,
  });
}

/* ---------- Weergave ---------- */
const TONE_ICON = { critical: 'alert', warning: 'alert', good: 'check', info: 'info' };
const dataAttrs = (d = {}) => Object.entries(d).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');

export function adviceItem(a, { showProject = true, later = true } = {}) {
  const p = a.projectId ? projectById(a.projectId) : null;
  return `<li class="adv tone-${a.tone}">
    <span class="adv-ic">${icon(TONE_ICON[a.tone] || 'info')}</span>
    <div class="adv-body">
      ${showProject && p ? `<div class="adv-proj">${projectLabel(p)}${a.more ? `<span class="muted small">en nog ${plural(a.more, 'punt', 'punten')}</span>` : ''}</div>` : ''}
      <div class="adv-title">${esc(a.title)}</div>
      <p class="adv-why">${esc(a.why)}</p>
      <div class="adv-actions">
        ${a.actions.map((b) => (b.act
          ? `<button class="btn btn-sm ${b.primary ? 'btn-primary' : 'btn-ghost'}" data-action="${esc(b.act)}"${p ? ` data-project="${esc(p.id)}"` : ''}${dataAttrs(b.data)}>${icon(b.icon)}${esc(b.label)}</button>`
          : `<span class="adv-note">${icon(b.icon)}${esc(b.label)}</span>`)).join('')}
        ${later ? `<button class="adv-later" data-action="advice:later" data-key="${esc(a.key)}" title="Een week niet meer tonen, alleen voor jou">Niet nu</button>` : ''}
      </div>
    </div>
  </li>`;
}

const view = { mine: true, all: false };

/** Dashboardkaart: het belangrijkste per project, met een knop die het oplost. */
export function adviceCard() {
  const live = state.db.projects.some((p) => !p.archived && ['actief', 'gepland'].includes(p.status));
  const list = allAdvice({ mine: view.mine });
  const shown = view.all ? list : list.slice(0, 4);
  const due = dueCheckins();
  return `<div class="card adv-card">
    <div class="card-head"><div><h2>Wat moet er nu gebeuren?</h2><p class="card-sub">De app houdt je projecten in de gaten en zet het belangrijkste bovenaan.</p></div>
      <div class="card-tools"><div class="seg small" role="group" aria-label="Welke projecten"><button class="${view.mine ? 'active' : ''}" data-action="advice:scope" data-mine="1" aria-pressed="${view.mine}">Mijn projecten</button><button class="${view.mine ? '' : 'active'}" data-action="advice:scope" data-mine="0" aria-pressed="${!view.mine}">Alles</button></div></div></div>
    ${due.length ? `<div class="wc-strip">${icon('tasks')}<div><b>Weekcheck</b><span>${due.length === 1 ? `${esc(due[0].name)} is` : `${due.length} projecten zijn`} deze week nog niet bijgewerkt. Kost ± ${due.length} ${due.length === 1 ? 'minuut' : 'minuten'}.</span></div><button class="btn btn-gold btn-sm" data-action="weekcheck:open">${icon('play')}Start</button></div>` : ''}
    ${list.length ? `<ul class="adv-list">${shown.map((a) => adviceItem(a)).join('')}</ul>
      ${list.length > 4 ? `<button class="more-link as-btn" data-action="advice:all">${view.all ? 'Toon minder' : `Toon nog ${list.length - 4}`}</button>` : ''}`
      : live ? `<div class="tasks-empty">${icon('check')}<span>${view.mine ? 'Jouw projecten liggen op koers.' : 'Alle projecten liggen op koers.'} Je hoeft nu niets bij te sturen.</span></div>`
        : `<div class="adv-start"><p>Begin met een project. Je vertelt kort wat je gaat doen, en de app maakt de fasen, stappen, datums en uren.</p><button class="btn btn-primary" data-action="project:new">${icon('plus')}Nieuw project</button></div>`}
  </div>`;
}

/** Advies op de projectpagina. */
export function projectAdviceCard(p) {
  const all = projectAdvice(p);
  const list = all.filter((a) => !isSnoozed(a.key));
  if (!all.length) return '';
  return `<div class="card adv-card">
    <div class="card-head"><div><h2>Advies</h2></div></div>
    ${list.length ? `<ul class="adv-list">${list.map((a) => adviceItem(a, { showProject: false })).join('')}</ul>` : '<p class="muted small empty-line">Je hebt de adviezen voor deze week verborgen.</p>'}
    ${all.length > list.length ? `<button class="more-link as-btn" data-action="advice:unhide" data-project="${esc(p.id)}">Toon ${plural(all.length - list.length, 'verborgen advies', 'verborgen adviezen')}</button>` : ''}
  </div>`;
}

/* ---------- Fase afronden ---------- */
export async function finishPhases(p, ids) {
  const now = new Date().toISOString();
  const phases = Object.fromEntries(ids.map((id) => [id, { doneAt: now, doneBy: me() }]));
  const milestones = Object.fromEntries((p.milestones || []).filter((m) => ids.includes(m.phaseId) && !m.done).map((m) => [m.id, { done: true, doneAt: now }]));
  const names = (p.phases || []).filter((ph) => ids.includes(ph.id)).map((ph) => ph.name);
  await saveWithUndo(ops.adjustProject(p.id, { phases, milestones }, {
    message: `🏁 Fase afgerond: ${names.join(', ')} (${p.name})`, event: { type: 'milestone.phase', phase: names.join(', ') },
  }), `${names.length === 1 ? 'Fase' : 'Fasen'} ${names.join(', ')} afgerond`);
}

/* ---------- Acties ---------- */
const proj = (el) => projectById(el.dataset.project);
const guarded = (fn) => async (el) => { if (guardWrite()) await busy(el, () => fn(el)); };

export const adviceActions = {
  'advice:scope': (el) => { view.mine = el.dataset.mine === '1'; view.all = false; rerender(); },
  'advice:all': () => { view.all = !view.all; rerender(); },
  'advice:later': (el) => {
    const { key } = el.dataset;
    snooze(key);
    rerender();
    toast('Een week verborgen', 'info', { timeout: 4000, action: { label: 'Ongedaan maken', run: () => { snooze(key, 0); rerender(); } } });
  },
  'advice:unhide': (el) => { projectAdvice(proj(el)).forEach((a) => snooze(a.key, 0)); rerender(); },
  'advice:agenda': guarded(async (el) => {
    await save(ops.addAgendaItem({ title: el.dataset.title, detail: el.dataset.detail || '', projectId: el.dataset.project || null }));
    toast('Staat op de agenda van het volgende overleg', 'success');
  }),
  'phase:done': guarded((el) => finishPhases(proj(el), el.dataset.phases.split(','))),
  'phase:reopen': guarded(async (el) => {
    const p = proj(el);
    const ph = p.phases.find((x) => x.id === el.dataset.phases);
    await saveWithUndo(ops.adjustProject(p.id, { phases: { [ph.id]: { doneAt: null, doneBy: null } } }, { message: `↩️ Fase heropend: ${ph.name} (${p.name})` }), `Fase ${ph.name} staat weer open`);
  }),
  'project:set-status': guarded(async (el) => {
    const p = proj(el);
    const { status } = el.dataset;
    const text = { actief: 'Project staat op actief', onhold: 'Project staat on hold', afgerond: 'Project afgerond. Goed gedaan!' }[status] || 'Status aangepast';
    await saveWithUndo(ops.adjustProject(p.id, { patch: { status } }, { message: `🗂️ ${p.name}: ${text}` }), text);
  }),
  'tasks:reschedule': guarded(async (el) => {
    const p = proj(el);
    const tasks = rescheduleTasks(projectTasks(p.id).filter((t) => !t.done && t.due && t.due < dateKey(new Date())));
    await saveWithUndo(ops.adjustProject(p.id, { tasks }, { message: `🗓️ Taken opnieuw ingepland: ${p.name}` }), `${plural(Object.keys(tasks).length, 'taak heeft', 'taken hebben')} een nieuwe datum`);
  }),
  'tasks:date': guarded(async (el) => {
    const p = proj(el);
    const tasks = rescheduleTasks(projectTasks(p.id).filter((t) => !t.done && !t.due));
    await saveWithUndo(ops.adjustProject(p.id, { tasks }, { message: `🗓️ Taken ingepland: ${p.name}` }), `${plural(Object.keys(tasks).length, 'taak is', 'taken zijn')} ingepland`);
  }),
  'planning:open': () => { location.hash = '#/planning'; },
};
