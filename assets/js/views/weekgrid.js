// Weekstaat invullen: alle uren van een week in één tabel, in plaats van registratie voor registratie.

import { me, save, projectTasks, sortedProjects, projectById } from '../store.js';
import * as ops from '../ops.js';
import { filterEntries } from '../stats.js';
import { currentPhase } from '../advice.js';
import { holidayName } from '../calendar.js';
import { defaultPhaseId } from '../timer.js';
import {
  esc, addDays, dateKey, fmtDate, fmtDateShort, fmtDuration, fmtHM, fmtHours, isoWeek, parseDuration, startOfDay, sum,
} from '../util.js';
import {
  icon, openModal, toast, busy, projectDot,
} from '../ui.js';
import { guardWrite } from './diagnose.js';

const toField = (min) => (!min ? '' : min % 30 === 0 ? fmtHours(min) : fmtHM(min)); // 1,5 of 2:15

/** Voorstel voor de omschrijving: een stap die ik deze week afvinkte of nu open heb, anders de fase. */
function suggestText(p, ws) {
  const mine = projectTasks(p.id).filter((t) => t.assignee === me());
  const until = dateKey(addDays(ws, 6));
  const done = mine.filter((t) => t.done && t.doneAt && t.doneAt.slice(0, 10) >= dateKey(ws) && t.doneAt.slice(0, 10) <= until);
  const open = mine.filter((t) => !t.done && t.due).sort((a, b) => a.due.localeCompare(b.due));
  return (done[0] || open[0])?.title || (currentPhase(p) ? `Werk aan fase ${currentPhase(p).name}` : '');
}

export function openWeekGrid(ws) {
  if (!guardWrite()) return;
  const today = startOfDay(new Date());
  const entries = filterEntries({ from: ws, to: addDays(ws, 6), users: [me()] });
  const prev = filterEntries({ from: addDays(ws, -7), to: addDays(ws, -1), users: [me()] });
  const weekend = entries.some((e) => [0, 6].includes(new Date(e.start).getDay()));
  const days = Array.from({ length: weekend ? 7 : 5 }, (_, i) => addDays(ws, i));
  const cell = (list, pid, d) => sum(list.filter((e) => e.projectId === pid && dateKey(e.start) === dateKey(d)), (e) => e.minutes);
  const involved = sortedProjects().filter((p) => (p.status === 'actief' && (p.owner === me() || (p.members || []).includes(me()))) || entries.some((e) => e.projectId === p.id) || prev.some((e) => e.projectId === p.id && p.status !== 'afgerond'));
  const rows = involved.map((p) => p.id);
  const others = () => sortedProjects().filter((p) => !rows.includes(p.id) && p.status !== 'afgerond');

  const rowHtml = (pid) => {
    const p = projectById(pid);
    return `<tr data-pid="${esc(pid)}"><td class="wg-proj"><b>${projectDot(p.color)}${esc(p.name)}</b><input type="text" data-text maxlength="500" value="${esc(suggestText(p, ws))}" placeholder="Wat heb je gedaan?" aria-label="Wat heb je gedaan op ${esc(p.name)}?"></td>
      ${days.map((d) => { const have = cell(entries, pid, d); const future = d > today; return `<td><input type="text" inputmode="decimal" data-day="${dateKey(d)}" data-have="${have}" value="${toField(have)}"${future ? ' disabled title="Uren in de toekomst kun je nog niet invullen"' : ''} aria-label="${esc(p.name)}, ${esc(fmtDate(d, { weekday: 'long' }))}"></td>`; }).join('')}
      <td class="num" data-row-total></td></tr>`;
  };

  openModal({
    title: `Uren van week ${isoWeek(ws)}`,
    size: 'xl',
    body: `<p class="muted">Vul per dag het totaal aantal uren in, bijvoorbeeld <b>3</b>, <b>1,5</b> of <b>2:15</b>. Wat er al staat, is al geregistreerd.</p>
      <div class="table-wrap"><table class="table wg"><thead><tr><th>Project en werk</th>${days.map((d) => `<th class="num">${esc(fmtDate(d, { weekday: 'short' }))} ${d.getDate()}${holidayName(d) ? `<small title="${esc(holidayName(d))}">vrij</small>` : ''}</th>`).join('')}<th class="num">Totaal</th></tr></thead>
      <tbody>${rows.map(rowHtml).join('')}</tbody>
      <tfoot><tr class="total"><td>Totaal</td>${days.map((d) => `<td class="num" data-day-total="${dateKey(d)}"></td>`).join('')}<td class="num" data-total></td></tr></tfoot></table></div>
      <div class="row gap-s wrap"><select data-add-project class="w-auto" aria-label="Project toevoegen"></select>${prev.length ? `<button type="button" class="btn btn-ghost btn-sm" data-copy>${icon('copy')}Zelfde uren als vorige week</button>` : ''}</div>
      <div class="form-error" data-err hidden></div>`,
    footer: `<span class="muted small">${esc(fmtDateShort(ws))} – ${esc(fmtDateShort(addDays(ws, days.length - 1)))}</span><span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>${icon('check')}Opslaan</button>`,
    onMount: (el, api) => {
      const tbody = el.querySelector('tbody');
      const err = el.querySelector('[data-err]');
      const sel = el.querySelector('[data-add-project]');
      const parse = (inp) => { const v = inp.value.trim(); return v === '' ? 0 : parseDuration(v); };
      const fail = (msg, inp) => { err.hidden = false; err.innerHTML = `${icon('alert')}<span>${esc(msg)}</span>`; inp?.classList.add('invalid'); inp?.focus(); };
      const totals = () => {
        let all = 0;
        const per = new Map(days.map((d) => [dateKey(d), 0]));
        tbody.querySelectorAll('tr').forEach((tr) => {
          let row = 0;
          tr.querySelectorAll('[data-day]').forEach((x) => { const m = parse(x); x.classList.toggle('invalid', m == null); row += m || 0; per.set(x.dataset.day, per.get(x.dataset.day) + (m || 0)); });
          tr.querySelector('[data-row-total]').textContent = row ? `${fmtHours(row)} u` : '';
          all += row;
        });
        per.forEach((v, k) => { el.querySelector(`[data-day-total="${k}"]`).textContent = v ? fmtHours(v) : ''; });
        el.querySelector('[data-total]').textContent = `${fmtHours(all)} u`;
      };
      const fillSelect = () => { sel.innerHTML = `<option value="">+ Ander project</option>${others().map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}`; sel.hidden = !others().length; };
      const addRow = (pid) => { rows.push(pid); tbody.insertAdjacentHTML('beforeend', rowHtml(pid)); fillSelect(); totals(); };
      fillSelect();
      totals();
      if (!rows.length) tbody.innerHTML = '';
      el.addEventListener('input', (e) => { if (e.target.dataset.day) { err.hidden = true; totals(); } });
      sel.addEventListener('change', () => { if (sel.value) addRow(sel.value); });
      el.querySelector('[data-copy]')?.addEventListener('click', () => {
        tbody.querySelectorAll('tr').forEach((tr) => tr.querySelectorAll('[data-day]').forEach((x) => {
          if (x.disabled || +x.dataset.have || x.value) return;
          x.value = toField(cell(prev, tr.dataset.pid, addDays(new Date(`${x.dataset.day}T00:00:00`), -7)));
        }));
        totals();
      });
      el.querySelector('[data-save]').onclick = (ev) => {
        const list = [];
        const clock = new Map(); // per dag: waar de volgende registratie begint
        for (const tr of tbody.querySelectorAll('tr')) {
          const p = projectById(tr.dataset.pid);
          const text = tr.querySelector('[data-text]');
          for (const x of tr.querySelectorAll('[data-day]')) {
            if (x.disabled) continue;
            const m = parse(x);
            if (m == null) return fail('Dit is geen geldige tijd. Gebruik bijvoorbeeld 3, 1,5 of 2:15.', x);
            // Het veld toont afgeronde uren; alleen rekenen als er echt iets is veranderd
            const have = +x.dataset.have;
            if (x.value.trim() === toField(have)) continue;
            if (m < have) return fail(`Op ${p.name} staat al ${fmtDuration(have)}. Verlagen doe je bij de registratie zelf, onder Mijn uren.`, x);
            if (m === have) continue;
            if (text.value.trim().length < 3) return fail(`Vul kort in wat je op ${p.name} hebt gedaan.`, text);
            const k = x.dataset.day;
            if (!clock.has(k)) {
              const last = entries.filter((en) => dateKey(en.start) === k).map((en) => +new Date(en.end)).sort((a, b) => b - a)[0];
              clock.set(k, last || +new Date(`${k}T09:00:00`));
            }
            const start = clock.get(k);
            const end = start + (m - have) * 60000;
            if (dateKey(new Date(end)) !== k || m > 16 * 60) return fail('Dat zijn te veel uren voor één dag.', x);
            clock.set(k, end);
            list.push({ projectId: p.id, phaseId: defaultPhaseId(p.id, new Date(start)), workType: '', description: text.value.trim(), start: new Date(start).toISOString(), end: new Date(end).toISOString(), minutes: m - have });
          }
        }
        if (!list.length) return fail('Er is niets veranderd.');
        return busy(ev.currentTarget, async () => {
          try {
            await save(ops.addEntries(list));
            toast(`${fmtDuration(sum(list, (x) => x.minutes))} toegevoegd aan week ${isoWeek(ws)}`, 'success');
            api.close(true);
          } catch (e) { fail(e.message); }
        });
      };
    },
  });
}
