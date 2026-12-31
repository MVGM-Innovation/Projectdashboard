// Mijn uren: timer, weekoverzicht en registraties (ook van collega's te bekijken).

import { state, me, personName, projectById, rerender } from '../store.js';
import {
  esc, sum, startOfWeek, addDays, fmtHours, fmtDuration, fmtDateShort, isoWeek, dateKey, fmtDate,
} from '../util.js';
import { icon } from '../ui.js';
import { filterEntries } from '../stats.js';
import { exportEntriesCSV, printReport } from '../export.js';
import { openWeekGrid } from './weekgrid.js';
import { timerCard, timerCardActions, entriesTable, cardHead } from './components.js';

const view = { weekOffset: 0, user: null };

function weekData() {
  const user = view.user || me();
  const ws = addDays(startOfWeek(new Date()), view.weekOffset * 7);
  const we = addDays(ws, 6);
  const entries = filterEntries({ from: ws, to: we, users: [user] });
  return { user, ws, we, entries };
}

export default {
  title: 'Mijn uren',
  render() {
    const { user, ws, we, entries } = weekData();
    const isMe = user === me();
    const total = sum(entries, (e) => e.minutes);
    const target = +state.db.settings.weekHours || 0;
    const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
    const perDay = days.map((d) => sum(entries.filter((e) => dateKey(e.start) === dateKey(d)), (e) => e.minutes));
    const maxDay = Math.max(8 * 60, ...perDay);
    const todayKey = dateKey(new Date());
    const people = [...state.db.people.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
    const byProject = new Map();
    for (const e of entries) byProject.set(e.projectId, (byProject.get(e.projectId) || 0) + e.minutes);

    return `
      ${isMe ? timerCard() : ''}
      <section class="card">
        <div class="week-nav">
          <div class="row gap-s">
            <button class="icon-btn" data-action="hours:week" data-delta="-1" aria-label="Vorige week">${icon('chevronLeft')}</button>
            <div class="week-title"><b>Week ${isoWeek(ws)}</b><span class="muted">${esc(fmtDateShort(ws))} – ${esc(fmtDate(we))}</span></div>
            <button class="icon-btn" data-action="hours:week" data-delta="1" aria-label="Volgende week">${icon('chevronRight')}</button>
            ${view.weekOffset !== 0 ? '<button class="btn btn-ghost btn-sm" data-action="hours:week" data-delta="0">Deze week</button>' : ''}
          </div>
          <div class="row gap-s wrap">
            <label class="inline-field">${icon('users')}<select data-on-change="hours:user" aria-label="Medewerker">${people.map((p) => `<option value="${esc(p.login)}"${p.login === user ? ' selected' : ''}>${esc(p.name)}${p.login === me() ? ' (ik)' : ''}</option>`).join('')}</select></label>
            <button class="btn btn-ghost btn-sm" data-action="hours:csv">${icon('download')}CSV</button>
            <button class="btn btn-ghost btn-sm" data-action="hours:print">${icon('printer')}Weekstaat</button>
            ${isMe ? `<button class="btn btn-ghost btn-sm" data-action="entry:new">${icon('plus')}Uren toevoegen</button>${ws <= new Date() ? `<button class="btn btn-primary btn-sm" data-action="hours:grid">${icon('table')}Week invullen</button>` : ''}` : ''}
          </div>
        </div>
        <div class="week-strip">
          ${days.map((d, i) => `<${isMe ? 'button' : 'div'} class="day${dateKey(d) === todayKey ? ' today' : ''}${d.getDay() % 6 === 0 ? ' weekend' : ''}" ${isMe ? `data-action="entry:new" data-date="${dateKey(d)}" title="Uren toevoegen op ${esc(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }))}"` : ''}>
            <span class="day-name">${esc(fmtDate(d, { weekday: 'short' }))} ${d.getDate()}</span>
            <span class="day-bar"><span style="height:${(perDay[i] / maxDay) * 100}%"></span></span>
            <span class="day-total">${perDay[i] ? esc(fmtDuration(perDay[i])) : '—'}</span>
          </${isMe ? 'button' : 'div'}>`).join('')}
          <div class="day week-total">
            <span class="day-name">Totaal</span>
            <span class="big">${fmtHours(total)}<small> u</small></span>
            ${target ? `<span class="muted small">doel ${target} u</span><span class="mini-progress"><span style="width:${Math.min(100, (total / 60 / target) * 100)}%"></span></span>` : ''}
          </div>
        </div>
        ${byProject.size ? `<div class="chips">${[...byProject.entries()].sort((a, b) => b[1] - a[1]).map(([pid, m]) => { const p = projectById(pid); return `<span class="chip"><span class="dot" style="--c:${esc(p?.color || '#9aabb8')}"></span>${esc(p?.name || 'Onbekend')} <b>${esc(fmtDuration(m))}</b></span>`; }).join('')}</div>` : ''}
      </section>
      <section class="card">
        ${cardHead(isMe ? 'Registraties deze week' : `Registraties van ${personName(user)}`, '', isMe ? 'Klik op het potlood om een registratie aan te passen.' : 'Alleen-lezen: je kunt alleen je eigen uren aanpassen.')}
        ${entriesTable(entries, { showUser: false, groupByDay: true })}
      </section>`;
  },
  actions: {
    ...timerCardActions,
    'hours:week': (el) => { const d = +el.dataset.delta; view.weekOffset = d === 0 ? 0 : view.weekOffset + d; rerender(); },
    'hours:grid': () => openWeekGrid(weekData().ws),
    'hours:user': (el) => { view.user = el.value; rerender(); },
    'hours:csv': () => { const { user, ws, entries } = weekData(); exportEntriesCSV(entries, `uren-${user}-week${isoWeek(ws)}`); },
    'hours:print': () => {
      const { user, ws, we, entries } = weekData();
      const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
      const sorted = entries.slice().sort((a, b) => (a.start < b.start ? -1 : 1));
      const body = `
        <table class="ptable"><tr><th>Dag</th><th class="num">Uren</th></tr>
        ${days.map((d) => `<tr><td>${esc(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }))}</td><td class="num">${fmtHours(sum(entries.filter((e) => dateKey(e.start) === dateKey(d)), (e) => e.minutes))}</td></tr>`).join('')}
        <tr class="total"><td>Totaal</td><td class="num">${fmtHours(sum(entries, (e) => e.minutes))}</td></tr></table>
        <h2>Specificatie</h2>
        <table class="ptable"><tr><th>Datum</th><th>Tijd</th><th class="num">Uren</th><th>Project</th><th>Omschrijving</th></tr>
        ${sorted.map((e) => `<tr><td>${esc(fmtDate(e.start, { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${esc(new Date(e.start).toTimeString().slice(0, 5))}–${esc(new Date(e.end).toTimeString().slice(0, 5))}</td><td class="num">${fmtHours(e.minutes)}</td><td>${esc(projectById(e.projectId)?.name || '')}</td><td>${esc(e.description)}</td></tr>`).join('')}</table>
        <div class="sign"><div>Paraaf medewerker</div><div>Paraaf leidinggevende</div></div>`;
      printReport({ title: `Weekstaat week ${isoWeek(ws)} — ${personName(user)}`, subtitle: `${esc(fmtDate(ws))} t/m ${esc(fmtDate(we))} · GitHub-account @${esc(user)}`, bodyHtml: body });
    },
  },
};
