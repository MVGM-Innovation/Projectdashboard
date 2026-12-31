// Projectenoverzicht + formulier voor aanmaken/bewerken (incl. fasering en mijlpalen).

import {
  state, me, sortedProjects, save, rerender, projectById, PROJECT_COLORS, PROJECT_STATUS, nextProjectColor, nextProjectCode, personName,
} from '../store.js';
import * as ops from '../ops.js';
import {
  esc, uid, fmtHours, fmtDateShort, sum, dateKey, addDays, parseDateKey, fmtNum,
} from '../util.js';
import {
  icon, avatar, healthBadge, statusBadge, openModal, toast, formData, showFormError, busy, emptyState,
} from '../ui.js';
import { progress } from '../charts.js';
import { projectStats } from '../stats.js';
import { myTimer } from '../timer.js';
import { guardWrite } from './diagnose.js';
import { unreadInfo, notesCount } from './collab.js';
import { boardHtml, boardActions, printBoard } from './board.js';

const LAYOUT_KEY = 'pp:projects-layout';
const view = { q: '', status: 'open', layout: readLayout(), mine: false };

function readLayout() {
  try { const v = localStorage.getItem(LAYOUT_KEY); if (['cards', 'list', 'board'].includes(v)) return v; } catch { /* */ }
  return 'cards';
}

const STATUS_FILTERS = [
  ['open', 'Lopend'], ['actief', 'Actief'], ['gepland', 'Gepland'], ['onhold', 'On hold'], ['idee', 'Idee'], ['afgerond', 'Afgerond'], ['archief', 'Archief'], ['alle', 'Alle'],
];

function filtered() {
  const q = view.q.trim().toLowerCase();
  const board = view.layout === 'board';
  const login = me();
  return sortedProjects({ includeArchived: !board && (view.status === 'archief' || view.status === 'alle') }).filter((p) => {
    if (view.mine && p.owner !== login && !(p.members || []).includes(login)) return false;
    if (q && !`${p.name} ${p.code || ''} ${p.client || ''} ${p.description || ''}`.toLowerCase().includes(q)) return false;
    if (board) return true; // op het bord zijn de statussen de kolommen
    if (view.status === 'archief' && !p.archived) return false;
    if (view.status === 'open' && !['actief', 'gepland', 'onhold'].includes(p.status)) return false;
    if (!['open', 'archief', 'alle'].includes(view.status) && p.status !== view.status) return false;
    return true;
  });
}

function projectCard(p, now) {
  const s = projectStats(p, now);
  const timer = myTimer();
  const running = timer && timer.projectId === p.id;
  const team = [...new Set([p.owner, ...(p.members || [])].filter(Boolean))];
  return `<article class="pcard" style="--c:${esc(p.color)}">
    <a class="pcard-link" href="#/project/${esc(p.id)}" aria-label="${esc(p.name)} openen"></a>
    <div class="pcard-top">
      <div>${p.code ? `<span class="code">${esc(p.code)}</span>` : ''}${statusBadge(p.status)}${p.archived ? ' <span class="badge">Archief</span>' : ''}</div>
      ${healthBadge(s.health)}
    </div>
    <h3>${esc(p.name)}</h3>
    <p class="pcard-client">${esc(p.client || ' ')}</p>
    ${progress(s.budgetPct, s.timePct, { tone: s.healthInfo.tone, label: p.name })}
    <dl class="pcard-stats">
      <div><dt>Uren</dt><dd><b>${fmtHours(s.spent)}</b> / ${s.budget ? fmtHours(s.budget) : '—'}</dd></div>
      <div><dt>Deadline</dt><dd>${s.end ? esc(fmtDateShort(s.end)) : '—'}</dd></div>
      <div><dt>Prognose</dt><dd class="${s.health === 'slow' ? 'text-warning' : ''}">${s.forecastEnd && p.status !== 'afgerond' ? esc(fmtDateShort(s.forecastEnd)) : '—'}</dd></div>
    </dl>
    <div class="pcard-foot">
      <div class="avatars">${team.slice(0, 5).map((l) => avatar(l, { size: 26 })).join('')}${team.length > 5 ? `<span class="more">+${team.length - 5}</span>` : ''}</div>
      <div class="pcard-collab">${(() => { const u = unreadInfo(p.id); const n = notesCount(p.id); return `${n ? `<span title="${n} notities">${icon('note')}${n}</span>` : ''}${u.count ? `<span class="unread${u.mention ? ' mention' : ''}" title="${u.count} ongelezen berichten">${icon('chat')}${u.mention ? '@' : ''}${u.count}</span>` : ''}`; })()}</div>
      ${p.status !== 'afgerond' && !p.archived ? (running ? '<span class="badge tone-good"><span class="pulse"></span>Timer loopt</span>' : `<button class="btn btn-gold btn-sm" data-action="timer:start" data-project="${esc(p.id)}">${icon('play')}Start</button>`) : ''}
    </div>
  </article>`;
}

function projectRow(p, now) {
  const s = projectStats(p, now);
  return `<tr>
    <td><a class="plabel" href="#/project/${esc(p.id)}"><span class="dot" style="--c:${esc(p.color)}"></span><span>${esc(p.name)}</span></a><div class="muted small">${esc([p.code, p.client].filter(Boolean).join(' · '))}</div></td>
    <td>${statusBadge(p.status)}</td>
    <td>${healthBadge(s.health)}</td>
    <td class="w-progress">${progress(s.budgetPct, s.timePct, { tone: s.healthInfo.tone, label: p.name })}</td>
    <td class="num nowrap"><b>${fmtHours(s.spent)}</b> / ${s.budget ? fmtHours(s.budget) : '—'}</td>
    <td class="nowrap">${s.start ? esc(fmtDateShort(s.start)) : '—'}</td>
    <td class="nowrap">${s.end ? esc(fmtDateShort(s.end)) : '—'}</td>
    <td>${p.owner ? avatar(p.owner, { size: 24 }) : ''}</td>
  </tr>`;
}

const TABLE_HEAD = '<tr><th>Project</th><th>Fase</th><th>Status</th><th class="w-progress">Budget vs. tijd</th><th class="num">Uren</th><th>Start</th><th>Deadline</th><th>Leider</th></tr>';

function contentHtml() {
  const now = new Date();
  const list = filtered();
  if (!state.db.projects.length) return emptyState('Nog geen projecten', 'Vertel kort wat je gaat doen. De app maakt de fasen, stappen, datums en uren, en jij past aan wat niet klopt.', `<button class="btn btn-primary" data-action="project:new">${icon('plus')}Nieuw project</button>`);
  if (view.layout === 'board') return boardHtml(list);
  if (!list.length) return emptyState('Geen projecten gevonden', 'Pas je zoekterm of filter aan.');
  if (view.layout === 'cards') return `<section class="pgrid">${list.map((p) => projectCard(p, now)).join('')}</section>`;
  return `<section class="card"><div class="table-wrap"><table class="table">${TABLE_HEAD}${list.map((p) => projectRow(p, now)).join('')}</table></div></section>`;
}

export default {
  title: 'Projecten',
  render() {
    const counts = Object.fromEntries(STATUS_FILTERS.map(([k]) => [k, 0]));
    for (const p of state.db.projects) {
      counts.alle++;
      if (p.archived) { counts.archief++; continue; }
      counts[p.status] = (counts[p.status] || 0) + 1;
      if (['actief', 'gepland', 'onhold'].includes(p.status)) counts.open++;
    }
    const board = view.layout === 'board';
    const layoutBtn = (k, ic, title) => `<button class="${view.layout === k ? 'active' : ''}" data-action="projects:layout" data-layout="${k}" title="${title}" aria-label="${title}" aria-pressed="${view.layout === k}">${icon(ic)}</button>`;
    return `
      <section class="toolbar">
        <div class="search">${icon('search')}<input type="search" placeholder="Zoek op naam, code of opdrachtgever…" value="${esc(view.q)}" data-on-input="projects:search" aria-label="Zoeken"></div>
        ${board ? '' : `<div class="seg" role="tablist">${STATUS_FILTERS.map(([k, l]) => `<button class="${view.status === k ? 'active' : ''}" data-action="projects:status" data-status="${k}">${l}<span class="count">${counts[k] || 0}</span></button>`).join('')}</div>`}
        <div class="seg small" role="group" aria-label="Wiens projecten"><button class="${view.mine ? '' : 'active'}" data-action="projects:mine" data-mine="0" aria-pressed="${!view.mine}">Iedereen</button><button class="${view.mine ? 'active' : ''}" data-action="projects:mine" data-mine="1" aria-pressed="${view.mine}">Mijn projecten</button></div>
        <div class="row gap-s toolbar-end">
          ${board ? `<button class="btn btn-ghost" data-action="projects:print" title="Statusoverzicht per kolom afdrukken of als pdf bewaren" aria-label="Afdrukken">${icon('printer')}<span class="btn-label">Afdrukken</span></button>` : ''}
          <div class="seg small" role="group" aria-label="Weergave">${layoutBtn('cards', 'dashboard', 'Kaarten')}${layoutBtn('list', 'table', 'Lijst')}${layoutBtn('board', 'kanban', 'Kanbanbord')}</div>
          <button class="btn btn-primary" data-action="project:new" aria-label="Nieuw project">${icon('plus')}<span class="btn-label">Nieuw project</span></button>
        </div>
      </section>
      <div id="projects-content">${contentHtml()}</div>`;
  },
  mount(root) {
    const s = root.querySelector('.search input');
    if (s && view.q) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  },
  actions: {
    'projects:search': (el) => { view.q = el.value; rerenderKeepFocus(); },
    'projects:status': (el) => { view.status = el.dataset.status; rerender(); },
    'projects:layout': (el) => {
      view.layout = el.dataset.layout;
      try { localStorage.setItem(LAYOUT_KEY, view.layout); } catch { /* */ }
      rerender();
    },
    'projects:mine': (el) => { view.mine = el.dataset.mine === '1'; rerender(); },
    'projects:print': () => printBoard(filtered(), { subtitle: [view.mine ? 'Alleen mijn projecten' : '', view.q ? `Zoekterm “${esc(view.q)}”` : ''].filter(Boolean).join(' · ') }),
    
    ...boardActions,
  },
};

let searchT;
function rerenderKeepFocus() {
  clearTimeout(searchT);
  searchT = setTimeout(() => {
    const box = document.getElementById('projects-content');
    if (!box) return rerender();
    box.innerHTML = contentHtml();
  }, 120);
}

/* ---------- Projectformulier ---------- */
function phaseRow(ph = {}) {
  return `<div class="rep-row" data-phase-row>
    <input type="hidden" name="ph_id" value="${esc(ph.id || uid('ph_'))}">
    <input type="text" name="ph_name" placeholder="Naam fase, bijv. Ontwerp" value="${esc(ph.name || '')}" aria-label="Naam fase">
    <input type="date" name="ph_start" value="${esc(ph.start || '')}" aria-label="Start fase">
    <input type="date" name="ph_end" value="${esc(ph.end || '')}" aria-label="Einde fase">
    <input type="number" name="ph_budget" min="0" step="1" placeholder="uren" value="${esc(ph.budgetHours ?? '')}" aria-label="Budget fase (uren)">
    <button type="button" class="icon-btn" data-remove-row aria-label="Fase verwijderen">${icon('x')}</button>
  </div>`;
}

function milestoneRow(m = {}) {
  return `<div class="rep-row ms" data-ms-row>
    <input type="hidden" name="ms_id" value="${esc(m.id || uid('m_'))}">
    <input type="hidden" name="ms_done" value="${m.done ? '1' : ''}">
    <input type="text" name="ms_name" placeholder="Mijlpaal, bijv. Livegang" value="${esc(m.name || '')}" aria-label="Naam mijlpaal">
    <input type="date" name="ms_date" value="${esc(m.date || '')}" aria-label="Datum mijlpaal">
    <button type="button" class="icon-btn" data-remove-row aria-label="Mijlpaal verwijderen">${icon('x')}</button>
  </div>`;
}

export function openProjectModal(project = null, { status = 'actief', name = '' } = {}) {
  if (!guardWrite()) return;
  const editing = !!project;
  const p = project || {
    name, code: nextProjectCode(), client: '', description: '', status: PROJECT_STATUS[status] ? status : 'actief', color: nextProjectColor(),
    owner: me(), members: [me()], startDate: dateKey(new Date()), endDate: dateKey(addDays(new Date(), 56)), budgetHours: '', phases: [], milestones: [],
  };
  const people = [...state.db.people.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  const memberSet = new Set(p.members || []);
  openModal({
    title: editing ? `Project bewerken` : 'Nieuw project',
    size: 'lg',
    body: `<form class="form" id="project-form" novalidate>
      <div class="grid-3">
        <label class="field span-2"><span>Projectnaam <i class="req">*</i></span><input type="text" name="name" maxlength="120" value="${esc(p.name)}" required placeholder="bijv. Nieuw huurdersportaal"></label>
        <label class="field"><span>Projectcode</span><input type="text" name="code" maxlength="30" value="${esc(p.code || '')}"></label>
      </div>
      <div class="grid-3">
        <label class="field span-2"><span>Opdrachtgever / afdeling</span><input type="text" name="client" maxlength="120" value="${esc(p.client || '')}" placeholder="bijv. Property management"></label>
        <label class="field"><span>Status</span><select name="status">${Object.entries(PROJECT_STATUS).map(([k, s]) => `<option value="${k}"${p.status === k ? ' selected' : ''}>${s.label}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span>Omschrijving</span><textarea name="description" rows="2" maxlength="1000" placeholder="Doel en scope in een paar zinnen">${esc(p.description || '')}</textarea></label>
      <fieldset class="fieldset"><legend>Planning</legend>
        <div class="grid-3">
          <label class="field"><span>Startdatum</span><input type="date" name="startDate" value="${esc(p.startDate || '')}"></label>
          <label class="field"><span>Deadline</span><input type="date" name="endDate" value="${esc(p.endDate || '')}"></label>
          <label class="field"><span>Urenbudget (totaal)</span><input type="number" name="budgetHours" min="0" step="1" value="${esc(p.budgetHours ?? '')}" placeholder="bijv. 240"><small class="hint" data-phase-sum></small></label>
        </div>
        <div class="rep">
          <div class="rep-head"><span>Fasen</span><span>Start</span><span>Einde</span><span>Uren</span><span></span></div>
          <div data-phases>${(p.phases || []).map(phaseRow).join('')}</div>
          <button type="button" class="btn btn-ghost btn-sm" data-add-phase>${icon('plus')}Fase toevoegen</button>
        </div>
        <div class="rep">
          <div class="rep-head ms"><span>Mijlpalen</span><span>Datum</span><span></span></div>
          <div data-milestones>${(p.milestones || []).map(milestoneRow).join('')}</div>
          <button type="button" class="btn btn-ghost btn-sm" data-add-ms>${icon('flag')}Mijlpaal toevoegen</button>
        </div>
      </fieldset>
      <fieldset class="fieldset"><legend>Team</legend>
        <div class="grid-2">
          <label class="field"><span>Projectleider</span><select name="owner">${people.map((x) => `<option value="${esc(x.login)}"${x.login === p.owner ? ' selected' : ''}>${esc(x.name)} (@${esc(x.login)})</option>`).join('')}</select></label>
          <label class="field"><span>Teamlid toevoegen (GitHub-gebruikersnaam)</span><div class="row gap-s"><input type="text" data-new-member placeholder="bijv. jdevries" spellcheck="false"><button type="button" class="btn btn-ghost" data-add-member>${icon('plus')}</button></div></label>
        </div>
        <div class="member-list" data-members>${people.map((x) => `<label class="member"><input type="checkbox" name="members" data-multi="1" value="${esc(x.login)}"${memberSet.has(x.login) ? ' checked' : ''}>${avatar(x.login, { size: 24 })}<span>${esc(x.name)}</span></label>`).join('')}</div>
      </fieldset>
      <fieldset class="fieldset"><legend>Kleur</legend>
        <div class="swatches">${PROJECT_COLORS.map((c) => `<label class="swatch" title="${c.name}"><input type="radio" name="color" value="${c.hex}"${p.color === c.hex ? ' checked' : ''}><span style="--c:${c.hex}"></span></label>`).join('')}</div>
      </fieldset>
    </form>`,
    footer: `${editing ? `<div class="row gap-s"><button class="btn btn-ghost" data-archive>${icon('archive')}${p.archived ? 'Uit archief halen' : 'Archiveren'}</button>${!(state.db.entriesByProject.get(p.id) || []).length ? `<button class="btn btn-ghost btn-danger-text" data-delete>${icon('trash')}Verwijderen</button>` : ''}</div>` : ''}<span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>${icon('check')}${editing ? 'Opslaan' : 'Project aanmaken'}</button>`,
    onMount: (el, api) => {
      const form = el.querySelector('#project-form');
      const phases = form.querySelector('[data-phases]');
      const mss = form.querySelector('[data-milestones]');
      const sumHint = form.querySelector('[data-phase-sum]');
      const updSum = () => {
        const s = sum([...form.querySelectorAll('[name=ph_budget]')], (i) => +i.value || 0);
        sumHint.textContent = s ? `Som van fasen: ${fmtNum(s)} u${!form.elements.budgetHours.value ? ' (wordt gebruikt als budget)' : ''}` : '';
      };
      updSum();
      form.addEventListener('input', (e) => { if (e.target.name === 'ph_budget' || e.target.name === 'budgetHours') updSum(); });
      form.querySelector('[data-add-phase]').onclick = () => {
        const rows = phases.querySelectorAll('[data-phase-row]');
        const last = rows[rows.length - 1];
        const startVal = last?.querySelector('[name=ph_end]').value ? dateKey(addDays(parseDateKey(last.querySelector('[name=ph_end]').value), 1)) : form.elements.startDate.value;
        phases.insertAdjacentHTML('beforeend', phaseRow({ start: startVal }));
        phases.lastElementChild.querySelector('[name=ph_name]').focus();
      };
      form.querySelector('[data-add-ms]').onclick = () => { mss.insertAdjacentHTML('beforeend', milestoneRow({ date: form.elements.endDate.value })); mss.lastElementChild.querySelector('[name=ms_name]').focus(); };
      form.addEventListener('click', (e) => { const b = e.target.closest('[data-remove-row]'); if (b) { b.closest('.rep-row').remove(); updSum(); } });
      const addMember = () => {
        const inp = form.querySelector('[data-new-member]');
        const login = inp.value.trim().replace(/^@/, '');
        if (!/^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(login)) { toast('Ongeldige GitHub-gebruikersnaam', 'error'); return; }
        if (form.querySelector(`[name=members][value="${CSS.escape(login)}"]`)) { form.querySelector(`[name=members][value="${CSS.escape(login)}"]`).checked = true; inp.value = ''; return; }
        form.querySelector('[data-members]').insertAdjacentHTML('beforeend', `<label class="member"><input type="checkbox" name="members" data-multi="1" value="${esc(login)}" checked>${avatar(login, { size: 24 })}<span>${esc(login)}</span></label>`);
        form.elements.owner.insertAdjacentHTML('beforeend', `<option value="${esc(login)}">${esc(login)} (@${esc(login)})</option>`);
        inp.value = '';
      };
      form.querySelector('[data-add-member]').onclick = addMember;
      form.querySelector('[data-new-member]').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addMember(); } });

      const submit = async () => {
        const d = formData(form);
        if (!d.name) return showFormError(form, 'Geef het project een naam.');
        if (d.startDate && d.endDate && d.endDate < d.startDate) return showFormError(form, 'De deadline ligt vóór de startdatum.');
        const phaseList = [...phases.querySelectorAll('[data-phase-row]')].map((r) => ({
          ...(p.phases || []).find((x) => x.id === r.querySelector('[name=ph_id]').value), // o.a. of de fase al is afgerond
          id: r.querySelector('[name=ph_id]').value,
          name: r.querySelector('[name=ph_name]').value.trim(),
          start: r.querySelector('[name=ph_start]').value,
          end: r.querySelector('[name=ph_end]').value,
          budgetHours: r.querySelector('[name=ph_budget]').value === '' ? null : +r.querySelector('[name=ph_budget]').value,
        })).filter((x) => x.name);
        for (const ph of phaseList) if (ph.start && ph.end && ph.end < ph.start) return showFormError(form, `Fase “${ph.name}”: einde ligt vóór de start.`);
        const msList = [...mss.querySelectorAll('[data-ms-row]')].map((r) => {
          const old = (p.milestones || []).find((m) => m.id === r.querySelector('[name=ms_id]').value);
          return { ...old, id: r.querySelector('[name=ms_id]').value, name: r.querySelector('[name=ms_name]').value.trim(), date: r.querySelector('[name=ms_date]').value, done: !!old?.done, doneAt: old?.doneAt || null };
        }).filter((x) => x.name);
        const data = {
          name: d.name, code: d.code, client: d.client, description: d.description, status: d.status, color: d.color || nextProjectColor(),
          owner: d.owner, members: [...new Set([...(d.members || []), d.owner].filter(Boolean))],
          startDate: d.startDate || null, endDate: d.endDate || null, budgetHours: d.budgetHours === '' ? null : +d.budgetHours,
          phases: phaseList, milestones: msList,
        };
        await busy(el.querySelector('[data-save]'), async () => {
          try {
            if (editing) { await save(ops.updateProject(p.id, data)); toast('Project opgeslagen', 'success'); api.close(true); } else {
              const op = ops.createProject({ ...data, archived: false });
              await save(op);
              const created = projectById(op.id);
              toast('Project aangemaakt', 'success');
              api.close(true);
              if (created) location.hash = `#/project/${created.id}`;
            }
          } catch (e) { showFormError(form, e.message); }
        });
      };
      el.querySelector('[data-save]').onclick = submit;
      el.querySelector('[data-archive]')?.addEventListener('click', async (e) => {
        await busy(e.currentTarget, async () => {
          try { await save(ops.setArchived(p.id, !p.archived)); toast(p.archived ? 'Project teruggezet' : 'Project gearchiveerd'); api.close(true); } catch (er) { showFormError(form, er.message); }
        });
      });
      el.querySelector('[data-delete]')?.addEventListener('click', async () => {
        const { confirmDialog } = await import('../ui.js');
        if (!(await confirmDialog({ title: 'Project verwijderen?', message: `<b>${esc(p.name)}</b> wordt verwijderd${(state.db.tasksByProject.get(p.id) || []).length ? `, samen met de ${(state.db.tasksByProject.get(p.id) || []).length} taken van dit project` : ''}. Dit kan alleen omdat er nog geen uren op staan.`, confirmLabel: 'Verwijderen', danger: true }))) return;
        try { await save(ops.deleteProject(p.id)); toast('Project verwijderd'); api.close(true); location.hash = '#/projecten'; } catch (er) { showFormError(form, er.message); }
      });
    },
  });
}

export { personName, projectById };
