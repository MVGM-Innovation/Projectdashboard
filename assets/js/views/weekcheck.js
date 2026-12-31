// Weekcheck: in een paar minuten alle projecten bijwerken, één project per scherm.
// Per project: wat is af, hoe loopt het, en moet het besproken worden? Alles in één commit per project.

import { save, projectById, projectTasks, personName, me, openAgenda } from '../store.js';
import * as ops from '../ops.js';
import { projectStats, phaseWork } from '../stats.js';
import {
  statusLine, myProjects, dueCheckins, MOODS, projectAdvice,
} from '../advice.js';
import { addWorkdays } from '../calendar.js';
import {
  esc, addDays, dateKey, fmtDateShort, plural, startOfWeek,
} from '../util.js';
import {
  icon, avatar, openModal, toast, busy, projectDot,
} from '../ui.js';
import { guardWrite } from './diagnose.js';
import { dueInfo } from './tasks.js';

/** Stappen die nu aandacht vragen: te laat of deze week, plus de eerstvolgende van de huidige fase. */
function stepsToCheck(p) {
  const until = dateKey(addDays(startOfWeek(new Date()), 6));
  const open = projectTasks(p.id).filter((t) => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const now = open.filter((t) => t.due && t.due <= until);
  const list = now.length >= 3 ? now : open.slice(0, Math.max(3, now.length));
  return list.slice(0, 12);
}

export function openWeekcheck(only = null) {
  if (!guardWrite()) return;
  const due = dueCheckins();
  const list = only ? [only] : due.length ? due : myProjects().filter((p) => p.status === 'actief');
  if (!list.length) { toast('Je hebt geen actieve projecten om bij te werken', 'info'); return; }
  let i = 0;
  let updated = 0;
  let checked = 0;

  openModal({
    title: 'Weekcheck', size: 'md', dismissable: false, body: '<div data-wc></div>', footer: '<div class="wiz-foot" data-foot></div>',
    onMount: (el, api) => {
      const body = el.querySelector('[data-wc]');
      const foot = el.querySelector('[data-foot]');
      const st = { choice: {}, mood: null };
      const nextMonday = dateKey(addWorkdays(addDays(startOfWeek(new Date()), 7), 0));

      const summary = () => {
        const todo = list.map((p) => projectById(p.id)).filter(Boolean).map((p) => projectAdvice(p)[0]).filter((a) => a && ['critical', 'warning', 'good'].includes(a.tone));
        body.innerHTML = `<div class="wc-done"><span class="empty-art">${icon('check')}</span><h3>Klaar voor deze week</h3><p>${plural(updated, 'project', 'projecten')} bijgewerkt${checked ? ` en ${plural(checked, 'stap', 'stappen')} afgevinkt` : ''}.</p>
          ${todo.length ? `<p class="muted">Er ${todo.length === 1 ? 'staat' : 'staan'} nog ${plural(todo.length, 'advies', 'adviezen')} voor je klaar op het dashboard.</p>` : ''}</div>`;
        foot.innerHTML = `<span class="grow"></span><button type="button" class="btn btn-primary" data-end>${icon('check')}Sluiten</button>`;
      };

      const draw = () => {
        if (i >= list.length) { if (only) { api.close(true); return; } summary(); return; }
        const p = projectById(list[i].id);
        if (!p) { i++; draw(); return; }
        st.choice = {}; st.mood = null;
        const line = statusLine(p, projectStats(p));
        const steps = stepsToCheck(p);
        body.innerHTML = `
          ${list.length > 1 ? `<div class="wc-count"><span class="muted small">Project ${i + 1} van ${list.length}</span><span class="wc-bar"><span style="width:${(i / list.length) * 100}%"></span></span></div>` : ''}
          <h3 class="wc-title">${projectDot(p.color)}${esc(p.name)}</h3>
          <div class="sl-box tone-${line.tone}"><b>${esc(line.title)}</b><span>${esc(line.text)}</span></div>
          <h4>1. Wat is er af?</h4>
          ${steps.length ? `<ul class="wc-steps">${steps.map((t) => { const di = dueInfo(t.due); return `<li data-id="${esc(t.id)}"><div class="wc-step"><b>${esc(t.title)}</b><span class="muted small">${avatar(t.assignee, { size: 16 })} ${esc(t.assignee === me() ? 'Jij' : personName(t.assignee))}${di ? ` · <span class="${di.tone === 'late' ? 'text-critical' : ''}">${esc(di.label.toLowerCase())}</span>` : ''}</span></div>
            <div class="seg small" role="group" aria-label="${esc(t.title)}"><button type="button" data-c="done" aria-pressed="false">${icon('check')}Af</button><button type="button" data-c="open" class="active" aria-pressed="true">Nog open</button><button type="button" data-c="move" aria-pressed="false" title="Nieuwe datum: ${esc(fmtDateShort(nextMonday))}">Volgende week</button></div></li>`; }).join('')}</ul>` : '<p class="muted small">Er staan geen open stappen in dit project.</p>'}
          <h4>2. Hoe loopt het?</h4>
          <div class="moods" role="radiogroup" aria-label="Hoe loopt het?">${Object.entries(MOODS).map(([k, m]) => `<button type="button" class="mood tone-${m.tone}" role="radio" aria-checked="false" data-mood="${k}">${icon(m.icon)}${esc(m.label)}</button>`).join('')}</div>
          <div class="wc-note" hidden><label class="field"><span>Wat speelt er?</span><textarea data-note rows="2" maxlength="500" placeholder="bijv. Wachten op toegang tot het testsysteem"></textarea></label>
            <label class="check"><input type="checkbox" data-agenda><span>Bespreken in het volgende overleg</span></label></div>`;
        foot.innerHTML = `${list.length > 1 ? '<button type="button" class="btn btn-ghost" data-skip>Overslaan</button>' : ''}<span class="grow"></span><button type="button" class="btn btn-ghost" data-close-wc>Stoppen</button><button type="button" class="btn btn-primary" data-save disabled>${icon('check')}${i + 1 < list.length ? 'Opslaan en volgende' : 'Opslaan'}</button>`;
        el.querySelector('.modal-body').scrollTop = 0;
      };

      const submit = async () => {
        const p = projectById(list[i].id);
        const done = Object.entries(st.choice).filter(([, v]) => v === 'done').map(([k]) => k);
        const move = Object.fromEntries(Object.entries(st.choice).filter(([, v]) => v === 'move').map(([k]) => [k, nextMonday]));
        const note = st.mood === 'goed' ? '' : body.querySelector('[data-note]').value.trim();
        // Fasen waarvan nu alle stappen af zijn, meteen afronden
        const phasesDone = (p.phases || []).filter((ph) => !ph.doneAt).filter((ph) => { const w = phaseWork(p, ph); return w.steps.length && w.open.every((t) => done.includes(t.id)) && w.open.length; }).map((ph) => ph.id);
        const title = st.mood === 'vast' ? `${p.name} loopt vast` : `${p.name}: let op`;
        const agenda = st.mood !== 'goed' && body.querySelector('[data-agenda]').checked && !openAgenda().some((a) => a.projectId === p.id && a.title === title) ? { title, detail: note } : null;
        await save(ops.saveCheckin(p.id, { mood: st.mood, note, done, move, phasesDone, agenda }));
        updated++;
        checked += done.length;
        const names = (p.phases || []).filter((ph) => phasesDone.includes(ph.id)).map((ph) => ph.name);
        if (names.length) toast(`Fase ${names.join(', ')} is afgerond`, 'success');
        else if (only) toast('Project bijgewerkt', 'success');
        i++;
        draw();
      };

      el.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const d = b.dataset;
        if (d.c) {
          const li = b.closest('li');
          st.choice[li.dataset.id] = d.c;
          li.querySelectorAll('[data-c]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
          li.classList.toggle('is-done', d.c === 'done');
        } else if (d.mood) {
          st.mood = d.mood;
          body.querySelectorAll('[data-mood]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
          body.querySelector('.wc-note').hidden = d.mood === 'goed';
          body.querySelector('[data-agenda]').checked = d.mood === 'vast';
          foot.querySelector('[data-save]').disabled = false;
          if (d.mood !== 'goed') body.querySelector('[data-note]').focus();
        } else if ('save' in d) busy(b, () => submit().catch((err) => toast(err.message, 'error')));
        else if ('skip' in d) { i++; draw(); } else if ('closeWc' in d || 'end' in d) api.close(null);
      });
      draw();
    },
  });
}

export const weekcheckActions = {
  'weekcheck:open': (el) => openWeekcheck(el.dataset.project ? projectById(el.dataset.project) : null),
};
