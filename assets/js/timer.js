// Timer en urenformulieren (starten, stoppen, handmatig invoeren, bewerken).

import { state, save, notify, me, projectById, sortedProjects } from './store.js';
import * as ops from './ops.js';
import {
  esc, dateKey, timeKey, parseDuration, fmtDuration, fmtElapsed, parseDateKey,
} from './util.js';
import { openModal, toast, confirmDialog, formData, showFormError, busy, icon } from './ui.js';
import { guardWrite } from './views/diagnose.js';

const lkey = () => `pp:timer:${state.backend?.kind}:${me()}`;
const dkey = () => `pp:timerdraft:${state.backend?.kind}:${me()}`;
const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const writeJSON = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } };

/** De lopende timer van de ingelogde gebruiker (gedeeld via GitHub, of lokaal als opslaan nog niet lukte). */
export function myTimer() {
  if (!state.user) return null;
  const local = readJSON(lkey());
  if (local?.unsynced) return local;
  const live = state.db.live[me()];
  if (!live) return null;
  const draft = readJSON(dkey());
  return draft && draft.startedAt === live.startedAt ? { ...live, ...draft } : live;
}

export const elapsedMs = (t) => (t ? Date.now() - new Date(t.startedAt).getTime() : 0);

export function defaultPhaseId(projectId, date = new Date()) {
  const p = projectById(projectId);
  if (!p?.phases?.length) return null;
  const k = dateKey(date);
  const cur = p.phases.find((ph) => ph.start && ph.end && ph.start <= k && ph.end >= k);
  return (cur || null)?.id || null;
}

export async function startTimerFlow({ projectId, phaseId, workType = '', description = '' } = {}) {
  if (!guardWrite()) return false;
  if (!projectId) { toast('Kies eerst een project', 'error'); return false; }
  if (myTimer()) {
    const ok = await confirmDialog({ title: 'Er loopt al een timer', message: 'Wil je de huidige timer eerst stoppen en de tijd vastleggen?', confirmLabel: 'Stoppen en vastleggen' });
    if (!ok) return false;
    const saved = await stopTimerFlow();
    if (!saved) return false;
  }
  const t = { projectId, phaseId: phaseId === undefined ? defaultPhaseId(projectId) : phaseId || null, workType, description, startedAt: new Date().toISOString() };
  writeJSON(lkey(), { ...t, unsynced: true });
  writeJSON(dkey(), null);
  notify('timer');
  try {
    await save(ops.startTimer(t));
    writeJSON(lkey(), null);
    notify('timer');
    toast(`Timer gestart: ${projectById(projectId)?.name || ''}`, 'success', { timeout: 2500 });
  } catch (e) {
    toast(`Timer loopt, maar alleen op dit apparaat (${e.message}). Bij stoppen wordt de tijd gewoon opgeslagen.`, 'error');
  }
  return true;
}

/** Wijzigingen aan een lopende timer (omschrijving, project, fase). */
export async function updateRunningTimer(patch, { commit = false } = {}) {
  const t = myTimer();
  if (!t) return;
  const local = readJSON(lkey());
  if (local?.unsynced) { writeJSON(lkey(), { ...local, ...patch }); return; }
  writeJSON(dkey(), { ...(readJSON(dkey()) || {}), ...patch, startedAt: t.startedAt });
  if (commit) {
    try { await save(ops.updateLiveTimer(patch)); writeJSON(dkey(), null); } catch { /* concept blijft lokaal bewaard */ }
  }
}

const toLocalInput = (d) => `${dateKey(d)}T${timeKey(d)}`;

export function stopTimerFlow() {
  const t = myTimer();
  if (!t) return Promise.resolve(false);
  const now = new Date();
  return new Promise((resolve) => {
    let saved = false;
    openModal({
      title: 'Tijd vastleggen',
      size: 'md',
      body: `<form class="form" id="stop-form" novalidate>
        <div class="stop-summary"><div class="stop-elapsed" data-tick-elapsed>${fmtElapsed(elapsedMs(t))}</div><div class="muted small">gestart om ${esc(timeKey(t.startedAt))}${dateKey(t.startedAt) !== dateKey(now) ? ` op ${esc(dateKey(t.startedAt))}` : ''}</div></div>
        ${entryFieldsHtml({ ...t, start: t.startedAt, end: now.toISOString() }, { mode: 'stop' })}
      </form>`,
      footer: `<button class="btn btn-ghost btn-danger-text" data-discard>${icon('trash')}Verwerpen</button><span class="grow"></span><button class="btn btn-ghost" data-close>Laat doorlopen</button><button class="btn btn-primary" data-save>${icon('check')}Opslaan</button>`,
      onMount: (el, api) => {
        const form = el.querySelector('#stop-form');
        bindEntryFields(form);
        const submit = async () => {
          const v = readEntryForm(form);
          if (v.error) return showFormError(form, v.error);
          await busy(el.querySelector('[data-save]'), async () => {
            try {
              const local = readJSON(lkey());
              await save(ops.stopTimer(v.entry, { expectLiveStartedAt: local?.unsynced ? null : t.startedAt }));
              writeJSON(lkey(), null);
              writeJSON(dkey(), null);
              saved = true;
              toast(`${fmtDuration(v.entry.minutes)} vastgelegd op ${projectById(v.entry.projectId)?.name || 'project'}`, 'success');
              api.close(true);
            } catch (e) { showFormError(form, e.message); }
          });
        };
        el.querySelector('[data-save]').onclick = submit;
        form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
        el.querySelector('[data-discard]').onclick = async () => {
          const ok = await confirmDialog({ title: 'Timer verwerpen?', message: 'De gemeten tijd wordt niet opgeslagen.', confirmLabel: 'Verwerpen', danger: true });
          if (!ok) return;
          try {
            const local = readJSON(lkey());
            if (!local?.unsynced) await save(ops.discardTimer());
            writeJSON(lkey(), null);
            writeJSON(dkey(), null);
            notify('timer');
            api.close(false);
            toast('Timer verworpen');
          } catch (e) { showFormError(form, e.message); }
        };
      },
      onClose: () => { notify('timer'); resolve(saved); },
    });
  });
}

/* ---------- Gedeelde velden voor uren ---------- */
function projectOptions(selected) {
  const list = sortedProjects().filter((p) => p.status !== 'afgerond' || p.id === selected);
  const groups = { actief: [], gepland: [], onhold: [], idee: [], afgerond: [] };
  for (const p of list) (groups[p.status] || groups.actief).push(p);
  const label = { actief: 'Actief', gepland: 'Gepland', onhold: 'On hold', idee: 'Idee', afgerond: 'Afgerond' };
  return `<option value="">— Kies een project —</option>${Object.entries(groups).filter(([, a]) => a.length).map(([k, a]) => `<optgroup label="${label[k]}">${a.map((p) => `<option value="${esc(p.id)}"${p.id === selected ? ' selected' : ''}>${esc(p.code ? `${p.code} · ` : '')}${esc(p.name)}</option>`).join('')}</optgroup>`).join('')}`;
}

export function phaseOptions(projectId, selected) {
  const p = projectById(projectId);
  const phases = p?.phases || [];
  const empty = !projectId ? '— Kies eerst een project —' : phases.length ? '— Geen specifieke fase —' : '— Project heeft geen fasen —';
  return `<option value="">${empty}</option>${phases.map((ph) => `<option value="${esc(ph.id)}"${ph.id === selected ? ' selected' : ''}>${esc(ph.name)}</option>`).join('')}`;
}

export function workTypeOptions(selected) {
  const types = state.db.settings.workTypes || [];
  const all = selected && !types.includes(selected) ? [...types, selected] : types;
  return `<option value="">— Soort werk —</option>${all.map((w) => `<option${w === selected ? ' selected' : ''}>${esc(w)}</option>`).join('')}`;
}

function entryFieldsHtml(v, { mode = 'entry' } = {}) {
  const start = v.start ? new Date(v.start) : null;
  const end = v.end ? new Date(v.end) : null;
  const minutes = start && end ? Math.round((end - start) / 60000) : v.minutes || '';
  const timeFields = mode === 'stop'
    ? `<div class="grid-2">
        <label class="field"><span>Start</span><input type="datetime-local" name="start" value="${esc(toLocalInput(start))}" required></label>
        <label class="field"><span>Einde</span><input type="datetime-local" name="end" value="${esc(toLocalInput(end))}" required></label>
      </div>
      <p class="hint" data-duration-preview>Duur: <b>${esc(fmtDuration(minutes))}</b></p>`
    : `<div class="grid-4">
        <label class="field"><span>Datum</span><input type="date" name="date" value="${esc(start ? dateKey(start) : dateKey(new Date()))}" required></label>
        <label class="field"><span>Van</span><input type="time" name="from" value="${esc(start ? timeKey(start) : '')}"></label>
        <label class="field"><span>Tot</span><input type="time" name="to" value="${esc(end ? timeKey(end) : '')}"></label>
        <label class="field"><span>Duur</span><input type="text" name="duration" inputmode="decimal" placeholder="bijv. 1:30" value="${esc(minutes ? fmtDuration(minutes).replace(/\s/g, '') : '')}"></label>
      </div>
      <p class="hint">Vul <b>van</b> en <b>tot</b> in, óf alleen een <b>duur</b> (zoals 1:30, 1,5 of 90m).</p>`;
  return `
    <label class="field"><span>Project <i class="req">*</i></span><select name="projectId" required>${projectOptions(v.projectId)}</select></label>
    <div class="grid-2">
      <label class="field"><span>Fase</span><select name="phaseId">${phaseOptions(v.projectId, v.phaseId)}</select></label>
      <label class="field"><span>Soort werk</span><select name="workType">${workTypeOptions(v.workType)}</select></label>
    </div>
    <label class="field"><span>Wat heb je gedaan? <i class="req">*</i></span><textarea name="description" rows="2" maxlength="500" placeholder="Korte beschrijving, bijv. ‘Koppeling met ERP getest’" required>${esc(v.description || '')}</textarea></label>
    ${timeFields}`;
}

function bindEntryFields(form) {
  const proj = form.elements.projectId;
  proj.addEventListener('change', () => {
    form.elements.phaseId.innerHTML = phaseOptions(proj.value, defaultPhaseId(proj.value));
  });
  const preview = form.querySelector('[data-duration-preview]');
  if (preview) {
    const upd = () => {
      const s = new Date(form.elements.start.value);
      const e = new Date(form.elements.end.value);
      const m = Math.round((e - s) / 60000);
      preview.innerHTML = Number.isFinite(m) && m > 0 ? `Duur: <b>${esc(fmtDuration(m))}</b>` : '<span class="text-critical">Einde ligt vóór de start</span>';
    };
    form.elements.start.addEventListener('input', upd);
    form.elements.end.addEventListener('input', upd);
  } else {
    const { from, to, duration } = form.elements;
    const sync = () => {
      if (from.value && to.value) {
        let m = (parseInt(to.value.slice(0, 2), 10) * 60 + parseInt(to.value.slice(3), 10)) - (parseInt(from.value.slice(0, 2), 10) * 60 + parseInt(from.value.slice(3), 10));
        if (m < 0) m += 1440;
        duration.value = fmtDuration(m).replace(/\s/g, '');
      }
    };
    from.addEventListener('change', sync);
    to.addEventListener('change', sync);
    duration.addEventListener('change', () => {
      const m = parseDuration(duration.value);
      if (m && from.value) {
        const total = parseInt(from.value.slice(0, 2), 10) * 60 + parseInt(from.value.slice(3), 10) + m;
        to.value = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
      }
    });
  }
}

function readEntryForm(form) {
  const d = formData(form);
  if (!d.projectId) return { error: 'Kies een project.' };
  if (!d.description || d.description.length < 3) return { error: 'Geef een korte beschrijving van wat je hebt gedaan (minimaal 3 tekens).' };
  let start;
  let end;
  if (form.elements.start) {
    start = new Date(d.start);
    end = new Date(d.end);
  } else {
    if (!d.date) return { error: 'Kies een datum.' };
    const day = parseDateKey(d.date);
    const dur = parseDuration(d.duration);
    if (d.from && d.to) {
      start = new Date(`${d.date}T${d.from}:00`);
      end = new Date(`${d.date}T${d.to}:00`);
      if (end <= start) end = new Date(end.getTime() + 86400000);
    } else if (dur) {
      start = d.from ? new Date(`${d.date}T${d.from}:00`) : new Date(day.getTime() + 9 * 3600000);
      end = new Date(start.getTime() + dur * 60000);
    } else return { error: 'Vul van/tot in of een duur (bijv. 1:30).' };
  }
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return { error: 'Ongeldige tijd.' };
  const minutes = Math.round((end - start) / 60000);
  if (minutes <= 0) return { error: 'De eindtijd moet na de starttijd liggen.' };
  if (minutes > 16 * 60) return { error: 'Eén registratie kan maximaal 16 uur zijn. Splits langere periodes op.' };
  if (start > new Date(Date.now() + 5 * 60000)) return { error: 'Je kunt geen uren in de toekomst registreren.' };
  return {
    entry: {
      projectId: d.projectId, phaseId: d.phaseId || null, workType: d.workType || '', description: d.description,
      start: start.toISOString(), end: end.toISOString(), minutes,
    },
  };
}

/** Handmatig uren toevoegen of een registratie bewerken */
export function openEntryModal(entry = null, defaults = {}) {
  if (!guardWrite()) return;
  const editing = !!entry;
  const v = entry || { projectId: defaults.projectId || '', phaseId: defaults.projectId ? defaultPhaseId(defaults.projectId) : null, start: defaults.date ? `${defaults.date}T09:00:00` : null };
  if (!editing && defaults.date) { v.start = null; v.date = defaults.date; }
  openModal({
    title: editing ? 'Registratie bewerken' : 'Uren toevoegen',
    body: `<form class="form" id="entry-form" novalidate>${entryFieldsHtml(v)}</form>`,
    footer: `${editing ? `<button class="btn btn-ghost btn-danger-text" data-delete>${icon('trash')}Verwijderen</button>` : ''}<span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>${icon('check')}${editing ? 'Wijzigingen opslaan' : 'Toevoegen'}</button>`,
    onMount: (el, api) => {
      const form = el.querySelector('#entry-form');
      if (!editing && defaults.date) form.elements.date.value = defaults.date;
      bindEntryFields(form);
      const submit = async () => {
        const r = readEntryForm(form);
        if (r.error) return showFormError(form, r.error);
        await busy(el.querySelector('[data-save]'), async () => {
          try {
            await save(editing ? ops.updateEntry(entry.id, r.entry) : ops.addEntry(r.entry));
            toast(editing ? 'Registratie bijgewerkt' : `${fmtDuration(r.entry.minutes)} toegevoegd`, 'success');
            api.close(true);
          } catch (e) { showFormError(form, e.message); }
        });
      };
      el.querySelector('[data-save]').onclick = submit;
      form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
      el.querySelector('[data-delete]')?.addEventListener('click', async () => {
        if (!(await confirmDialog({ title: 'Registratie verwijderen?', message: `${esc(fmtDuration(entry.minutes))} op ${esc(projectById(entry.projectId)?.name || 'project')} wordt verwijderd. In de historie blijft zichtbaar dat dit is gebeurd.`, confirmLabel: 'Verwijderen', danger: true }))) return;
        try { await save(ops.deleteEntry(entry.id)); toast('Registratie verwijderd'); api.close(true); } catch (e) { showFormError(form, e.message); }
      });
    },
  });
}

export async function deleteEntryFlow(entry) {
  if (!(await confirmDialog({ title: 'Registratie verwijderen?', message: `${esc(fmtDuration(entry.minutes))} op ${esc(projectById(entry.projectId)?.name || 'project')} wordt verwijderd.`, confirmLabel: 'Verwijderen', danger: true }))) return;
  try { await save(ops.deleteEntry(entry.id)); toast('Registratie verwijderd'); } catch (e) { toast(e.message, 'error'); }
}
