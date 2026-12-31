// Advies in beeld: de kaart "Wat moet er nu gebeuren?", advies per project, en de vensters met oplossingen.

import {
  state, me, save, rerender, projectById, projectTasks, personName,
} from '../store.js';
import * as ops from '../ops.js';
import {
  allAdvice, projectAdvice, isSnoozed, snooze, statusLine, dueCheckins, hrs, span,
} from '../advice.js';
import { projectStats } from '../stats.js';
import { replan, rescheduleTasks, freeHours } from '../plan.js';
import { addWorkdays, fridayOnOrAfter, workdaysBetween } from '../calendar.js';
import {
  esc, dateKey, daysBetween, fmtDate, fmtDateShort, parseDateKey, plural, sum, addDays,
} from '../util.js';
import {
  icon, openModal, toast, busy, projectLabel,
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

export function adviceItem(a, { showProject = true } = {}) {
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
        <button class="adv-later" data-action="advice:later" data-key="${esc(a.key)}" title="Een week niet meer tonen, alleen voor jou">Niet nu</button>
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

/* =========================================================
   Venster: planning bijwerken
   ========================================================= */
export function openReplanModal(p) {
  if (!guardWrite()) return;
  const now = new Date();
  const s = projectStats(p, now);
  const line = statusLine(p, s);
  const today = parseDateKey(dateKey(now));
  const natural = replan(p, { now });
  const naturalEnd = parseDateKey(natural.endDate);
  const left = s.fc ? s.fc.workLeft : s.remaining;
  const suggested = fridayOnOrAfter(new Date(Math.max(naturalEnd, s.forecastEnd || 0, addDays(today, 5))));
  const canKeep = s.end && workdaysBetween(today, s.end) >= Math.max(3, (p.phases || []).filter((x) => !x.doneAt).length * 2);
  const fits = canKeep && suggested <= addDays(s.end, 3);
  const weeks = canKeep ? Math.max(0.6, daysBetween(today, s.end) / 7) : 0;
  const need = canKeep ? left / weeks : 0;
  const members = [...new Set([p.owner, ...(p.members || [])].filter(Boolean))];
  const free = canKeep ? sum([...freeHours(members, { from: now, weeks: Math.max(1, Math.min(8, Math.round(weeks))), exclude: p.id }).values()]) * 60 : 0;
  const roomy = free >= need * 0.95;
  const started = p.status !== 'gepland';

  const opts = [];
  if (!fits) opts.push({ k: 'tijd', t: `Meer tijd nemen: klaar op ${fmtDate(suggested)}`, d: `${s.end ? `${span(daysBetween(s.end, suggested))} later dan nu gepland. ` : ''}Het werk en het tempo blijven hetzelfde.`, end: dateKey(suggested) });
  if (canKeep) {
    opts.push({
      k: 'houden', t: `${fits ? 'Zelfde einddatum' : 'Einddatum houden'}: ${fmtDate(s.end)}`, end: p.endDate,
      d: left > 0 && !fits ? `Dan is er ± ${hrs(need)} per week nodig${s.fc || s.burnPerWeek ? ` (nu ± ${hrs(s.fc ? s.fc.pace : s.burnPerWeek)})` : ''}. ${roomy ? `Dat past: het team heeft ± ${hrs(free)} per week.` : `Dat past waarschijnlijk niet: het team heeft ± ${hrs(free)} per week voor dit project.`}` : 'De open stappen worden opnieuw verdeeld tot die datum.',
      warn: left > 0 && !fits && !roomy,
    });
  }
  opts.push({ k: 'zelf', t: 'Zelf een datum kiezen', d: '', end: dateKey(suggested) });
  let choice = opts[0].k;
  const doable = canKeep ? s.fc ? s.fc.pace * weeks : s.burnPerWeek * weeks : 0;
  const cut = Math.max(0, left - doable);

  openModal({
    title: `Planning bijwerken: ${p.name}`,
    size: 'lg',
    body: `<form class="form" id="replan-form" novalidate>
      <div class="sl-box tone-${line.tone}"><b>${esc(line.title)}</b><span>${esc(line.text)}</span></div>
      <fieldset class="choice-list"><legend>Wat wil je doen?</legend>
        ${opts.map((o, i) => `<label class="choice${o.warn ? ' warn' : ''}"><input type="radio" name="opt" value="${o.k}"${i === 0 ? ' checked' : ''}><span><b>${esc(o.t)}</b>${o.d ? `<small>${esc(o.d)}</small>` : ''}${o.k === 'zelf' ? `<input type="date" name="custom" value="${esc(o.end)}" min="${dateKey(addDays(today, 1))}" aria-label="Nieuwe einddatum">` : ''}</span></label>`).join('')}
        ${!fits && cut > 60 && started ? `<p class="hint">Kan de datum niet schuiven en is er geen extra tijd? Dan moet er ± ${hrs(cut)} aan werk uit. Bespreek met de opdrachtgever wat kan vervallen. Verwijder die stappen in het stappenplan en open dit venster opnieuw.</p>` : ''}
      </fieldset>
      <div data-preview></div>
      <label class="check" data-tell><input type="checkbox" name="tell" checked><span>Maak een taak voor ${esc(p.owner === me() ? 'mij' : personName(p.owner))}: opdrachtgever informeren over de nieuwe datum</span></label>
    </form>`,
    footer: `<span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>${icon('check')}Planning aanpassen</button>`,
    onMount: (el, api) => {
      const form = el.querySelector('#replan-form');
      const box = form.querySelector('[data-preview]');
      const tell = form.querySelector('[data-tell]');
      let result = null;
      const refresh = () => {
        choice = form.elements.opt.value;
        const end = choice === 'zelf' ? form.elements.custom.value : opts.find((o) => o.k === choice).end;
        const btn = el.querySelector('[data-save]');
        if (!end || parseDateKey(end) <= today) { result = null; btn.disabled = true; box.innerHTML = '<p class="hint">Kies een datum in de toekomst.</p>'; return; }
        btn.disabled = false;
        result = replan(p, { end: parseDateKey(end), now });
        const nTasks = Object.keys(result.tasks).length;
        tell.hidden = result.endDate === p.endDate;
        box.innerHTML = `<div class="table-wrap"><table class="table compact"><tr><th>Fase</th><th>Klaar volgens oude planning</th><th>Wordt</th></tr>
          ${result.rows.map((r) => `<tr><td><b>${esc(r.ph.name)}</b></td><td class="muted">${r.oldEnd ? esc(fmtDateShort(r.oldEnd)) : '—'}</td><td>${r.oldEnd === r.newEnd ? '<span class="muted">blijft gelijk</span>' : `<b>${esc(fmtDateShort(r.newEnd))}</b>`}</td></tr>`).join('')}
          <tr class="total"><td>Einddatum project</td><td>${p.endDate ? esc(fmtDateShort(p.endDate)) : '—'}</td><td>${esc(fmtDateShort(result.endDate))}</td></tr></table></div>
          <p class="hint">${nTasks ? `${plural(nTasks, 'open stap krijgt', 'open stappen krijgen')} automatisch een nieuwe datum.` : 'De datums van de stappen blijven gelijk.'} Wat al af is, verandert niet.</p>`;
      };
      form.addEventListener('change', refresh);
      form.elements.custom.addEventListener('input', () => { form.querySelector('[value=zelf]').checked = true; refresh(); });
      refresh();
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        if (!result) return;
        const changed = result.endDate !== p.endDate;
        const patch = { endDate: result.endDate, ...(result.startDate ? { startDate: result.startDate } : {}) };
        const addTasks = changed && form.elements.tell.checked ? [{ title: `Opdrachtgever informeren: ${p.name} is klaar op ${fmtDateShort(result.endDate)}`, assignee: p.owner || me(), due: dateKey(addWorkdays(addDays(now, 1), 0)) }] : [];
        try {
          await saveWithUndo(ops.adjustProject(p.id, { patch, phases: result.phases, milestones: result.milestones, tasks: result.tasks, addTasks }, {
            message: `🗓️ Planning bijgewerkt: ${p.name}${changed ? ` (klaar ${fmtDateShort(result.endDate)})` : ''}`,
            event: { type: 'project.replan', from: p.endDate || null, to: result.endDate },
          }), changed ? `Planning aangepast. Nieuwe einddatum: ${fmtDateShort(result.endDate)}` : 'Planning aangepast');
          api.close(true);
        } catch (err) { toast(err.message, 'error'); }
      });
    },
  });
}

/* =========================================================
   Venster: uren passen niet in het budget
   ========================================================= */
export function openBudgetModal(p) {
  if (!guardWrite()) return;
  const s = projectStats(p);
  const line = statusLine(p, s);
  const exp = Math.max(s.fc?.expectedTotal ?? s.projectedAtDeadline ?? 0, s.spent);
  const advised = Math.ceil(Math.max(exp, s.budget * 1.05) / 60 / 5) * 5;
  const over = Math.max(0, exp - s.budget);
  openModal({
    title: `Uren van ${p.name}`,
    size: 'md',
    body: `<form class="form" id="budget-form" novalidate>
      <div class="sl-box tone-${line.tone}"><b>${esc(['burn', 'over'].includes(s.health) ? line.title : 'Kost meer uren dan gepland')}</b><span>Begroot ${hrs(s.budget)}, geschreven ${hrs(s.spent)}, verwacht totaal ± ${hrs(exp)}.</span></div>
      <p>Je hebt twee mogelijkheden:</p>
      <label class="field"><span>1. Meer uren afspreken met de opdrachtgever</span><div class="row gap-s"><input type="number" name="hours" min="1" step="5" value="${advised}" class="w-num" aria-label="Nieuw urenbudget"><span class="muted">uur in totaal</span></div><small class="hint">Dit is de verwachting, naar boven afgerond op 5 uur.</small></label>
      ${over > 60 ? `<div class="field"><span>2. Minder doen</span><p class="hint">Er moet dan ± ${hrs(over)} aan werk uit. Kies samen met de opdrachtgever wat kan vervallen en verwijder die stappen uit het stappenplan.</p></div>` : ''}
    </form>`,
    footer: `<span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>${icon('check')}Budget aanpassen</button>`,
    onMount: (el, api) => {
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        const h = +el.querySelector('[name=hours]').value;
        if (!(h > 0)) return;
        try {
          await saveWithUndo(ops.adjustProject(p.id, { patch: { budgetHours: h } }, { message: `✏️ Urenbudget ${p.name}: ${h} u`, event: { type: 'project.update', fields: ['urenbudget'] } }), `Budget is nu ${h} uur`);
          api.close(true);
        } catch (err) { toast(err.message, 'error'); }
      });
    },
  });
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
  'replan:open': (el) => openReplanModal(proj(el)),
  'budget:open': (el) => openBudgetModal(proj(el)),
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
