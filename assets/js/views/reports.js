// Rapportages: filter op periode, projecten en mensen; bekijk als tabel en exporteer (CSV, kopiëren, PDF).

import { state, personName, sortedProjects, projectById, rerender, PROJECT_STATUS } from '../store.js';
import {
  esc, sum, startOfWeek, addDays, startOfMonth, addMonths, dateKey, parseDateKey, fmtDate, fmtHours, fmtNum, isoWeek, daysBetween, fmtDateShort, fmtHours2,
} from '../util.js';
import { icon } from '../ui.js';
import { filterEntries, projectStats } from '../stats.js';
import { download, toCSV, copyTable, printReport, exportEntriesCSV } from '../export.js';
import { kpi } from './components.js';

const PERIODS = [
  ['week', 'Deze week'], ['lastweek', 'Vorige week'], ['month', 'Deze maand'], ['lastmonth', 'Vorige maand'],
  ['quarter', 'Dit kwartaal'], ['year', 'Dit jaar'], ['all', 'Alles'], ['custom', 'Aangepast'],
];
const REPORTS = [
  ['project', 'Per project', 'folder'], ['person', 'Medewerker × project', 'users'], ['week', 'Weekstaat', 'calendar'],
  ['worktype', 'Soort werk', 'chart'], ['status', 'Projectstatus', 'gantt'], ['detail', 'Alle registraties', 'table'],
];

const view = { period: 'month', from: '', to: '', projects: [], users: [], report: 'project', open: null };

export function periodRange(period, custom = {}) {
  const now = new Date();
  switch (period) {
    case 'week': return { from: startOfWeek(now), to: addDays(startOfWeek(now), 6) };
    case 'lastweek': return { from: addDays(startOfWeek(now), -7), to: addDays(startOfWeek(now), -1) };
    case 'month': return { from: startOfMonth(now), to: addDays(addMonths(startOfMonth(now), 1), -1) };
    case 'lastmonth': return { from: addMonths(startOfMonth(now), -1), to: addDays(startOfMonth(now), -1) };
    case 'quarter': { const q = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1); return { from: q, to: addDays(addMonths(q, 3), -1) }; }
    case 'year': return { from: new Date(now.getFullYear(), 0, 1), to: new Date(now.getFullYear(), 11, 31) };
    case 'custom': return { from: parseDateKey(custom.from) || startOfMonth(now), to: parseDateKey(custom.to) || now };
    default: return { from: null, to: null };
  }
}

const H = (m) => fmtHours(m);
const pct = (v) => (v == null || !Number.isFinite(v) ? '—' : `${fmtNum(Math.round(v * 100))}%`);

/** Bouwt het tabelmodel van het gekozen rapport. Getallen in minuten; opmaak in fmt. */
function buildReport(entries, range) {
  const total = sum(entries, (e) => e.minutes);
  const projIds = [...new Set(entries.map((e) => e.projectId))];
  const projs = projIds.map((id) => projectById(id) || { id, name: 'Onbekend project' }).sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  const users = [...new Set(entries.map((e) => e.user))].sort((a, b) => personName(a).localeCompare(personName(b), 'nl'));
  const minutesBy = (fn) => { const m = new Map(); for (const e of entries) { const k = fn(e); m.set(k, (m.get(k) || 0) + e.minutes); } return m; };

  if (view.report === 'project') {
    const byP = minutesBy((e) => e.projectId);
    const rows = projs.map((p) => { const st = p.id && projectById(p.id) ? projectStats(p) : null; return { p, m: byP.get(p.id) || 0, st }; }).sort((a, b) => b.m - a.m);
    return {
      title: 'Uren per project',
      columns: [
        { label: 'Code', value: (r) => r.p.code || '' },
        { label: 'Project', value: (r) => r.p.name, html: (r) => `<a class="plabel" href="#/project/${esc(r.p.id)}"><span class="dot" style="--c:${esc(r.p.color || '#9aabb8')}"></span><span>${esc(r.p.name)}</span></a>` },
        { label: 'Opdrachtgever', value: (r) => r.p.client || '' },
        { label: 'Uren in periode', num: true, value: (r) => fmtHours2(r.m), html: (r) => `<b>${H(r.m)}</b>` },
        { label: '% van totaal', num: true, value: (r) => pct(total ? r.m / total : null) },
        { label: 'Budget (u)', num: true, value: (r) => (r.st?.budget ? fmtHours2(r.st.budget) : ''), html: (r) => (r.st?.budget ? H(r.st.budget) : '—') },
        { label: 'Totaal geschreven (u)', num: true, value: (r) => (r.st ? fmtHours2(r.st.spent) : ''), html: (r) => (r.st ? H(r.st.spent) : '—') },
        { label: '% budget', num: true, value: (r) => pct(r.st?.budgetPct) },
      ],
      rows,
      total: ['', 'Totaal', '', H(total), total ? '100%' : '', '', '', ''],
    };
  }
  if (view.report === 'person') {
    const cell = minutesBy((e) => `${e.user}|${e.projectId}`);
    const byU = minutesBy((e) => e.user);
    const byP = minutesBy((e) => e.projectId);
    return {
      title: 'Uren per medewerker per project',
      columns: [
        { label: 'Medewerker', value: (u) => personName(u), html: (u) => `<b>${esc(personName(u))}</b> <span class="muted small">@${esc(u)}</span>` },
        ...projs.map((p) => ({ label: p.name, num: true, value: (u) => (cell.get(`${u}|${p.id}`) ? fmtHours2(cell.get(`${u}|${p.id}`)) : ''), html: (u) => (cell.get(`${u}|${p.id}`) ? H(cell.get(`${u}|${p.id}`)) : '<span class="muted">·</span>'), headHtml: `<span class="dot" style="--c:${esc(p.color || '#9aabb8')}"></span>${esc(p.name)}` })),
        { label: 'Totaal', num: true, value: (u) => fmtHours2(byU.get(u) || 0), html: (u) => `<b>${H(byU.get(u) || 0)}</b>` },
      ],
      rows: users,
      total: ['Totaal', ...projs.map((p) => H(byP.get(p.id) || 0)), H(total)],
    };
  }
  if (view.report === 'week') {
    const from = range.from || (entries.length ? parseDateKey(dateKey(entries[entries.length - 1].start)) : new Date());
    const to = range.to || new Date();
    const days = daysBetween(from, to) + 1;
    const byDay = days <= 14;
    const buckets = [];
    if (byDay) for (let i = 0; i < days; i++) { const d = addDays(from, i); buckets.push({ key: dateKey(d), label: fmtDate(d, { weekday: 'short', day: 'numeric' }), title: fmtDate(d) }); } else {
      for (let w = startOfWeek(from); w <= to; w = addDays(w, 7)) buckets.push({ key: dateKey(w), label: `wk ${isoWeek(w)}`, title: `Week ${isoWeek(w)} (${fmtDateShort(w)})` });
    }
    const keyOf = (e) => (byDay ? dateKey(e.start) : dateKey(startOfWeek(e.start)));
    const cell = minutesBy((e) => `${e.user}|${keyOf(e)}`);
    const byB = minutesBy(keyOf);
    const byU = minutesBy((e) => e.user);
    return {
      title: byDay ? 'Weekstaat per dag' : 'Uren per week',
      columns: [
        { label: 'Medewerker', value: (u) => personName(u), html: (u) => `<b>${esc(personName(u))}</b>` },
        ...buckets.map((b) => ({ label: b.label, num: true, value: (u) => (cell.get(`${u}|${b.key}`) ? fmtHours2(cell.get(`${u}|${b.key}`)) : ''), html: (u) => (cell.get(`${u}|${b.key}`) ? H(cell.get(`${u}|${b.key}`)) : '<span class="muted">·</span>') })),
        { label: 'Totaal', num: true, value: (u) => fmtHours2(byU.get(u) || 0), html: (u) => `<b>${H(byU.get(u) || 0)}</b>` },
      ],
      rows: users,
      total: ['Totaal', ...buckets.map((b) => H(byB.get(b.key) || 0)), H(total)],
    };
  }
  if (view.report === 'worktype') {
    const byT = [...minutesBy((e) => e.workType || 'Onbekend').entries()].sort((a, b) => b[1] - a[1]);
    return {
      title: 'Uren per soort werk',
      columns: [
        { label: 'Soort werk', value: (r) => r[0] },
        { label: 'Uren', num: true, value: (r) => fmtHours2(r[1]), html: (r) => `<b>${H(r[1])}</b>` },
        { label: '% van totaal', num: true, value: (r) => pct(total ? r[1] / total : null), html: (r) => `<span class="inline-bar"><span style="width:${total ? (r[1] / total) * 100 : 0}%"></span></span>${pct(total ? r[1] / total : null)}` },
      ],
      rows: byT,
      total: ['Totaal', H(total), '100%'],
    };
  }
  if (view.report === 'status') {
    const list = (view.projects.length ? view.projects.map(projectById).filter(Boolean) : sortedProjects()).map((p) => ({ p, s: projectStats(p) }));
    return {
      title: 'Projectstatus',
      columns: [
        { label: 'Project', value: (r) => r.p.name, html: (r) => `<a class="plabel" href="#/project/${esc(r.p.id)}"><span class="dot" style="--c:${esc(r.p.color)}"></span><span>${esc(r.p.name)}</span></a>` },
        { label: 'Fase', value: (r) => PROJECT_STATUS[r.p.status]?.label || r.p.status },
        { label: 'Status', value: (r) => r.s.healthInfo.label, html: (r) => `<span class="badge tone-${r.s.healthInfo.tone}">${esc(r.s.healthInfo.label)}</span>` },
        { label: 'Start', value: (r) => (r.s.start ? dateKey(r.s.start) : ''), html: (r) => (r.s.start ? esc(fmtDateShort(r.s.start)) : '—') },
        { label: 'Deadline', value: (r) => (r.s.end ? dateKey(r.s.end) : ''), html: (r) => (r.s.end ? esc(fmtDateShort(r.s.end)) : '—') },
        { label: 'Budget (u)', num: true, value: (r) => (r.s.budget ? fmtHours2(r.s.budget) : ''), html: (r) => (r.s.budget ? H(r.s.budget) : '—') },
        { label: 'Geschreven (u)', num: true, value: (r) => fmtHours2(r.s.spent), html: (r) => `<b>${H(r.s.spent)}</b>` },
        { label: '% budget', num: true, value: (r) => pct(r.s.budgetPct) },
        { label: '% tijd', num: true, value: (r) => pct(r.s.timePct) },
        { label: 'Tempo (u/wk)', num: true, value: (r) => fmtHours2(r.s.burnPerWeek), html: (r) => H(r.s.burnPerWeek) },
        { label: 'Prognose klaar', value: (r) => (r.s.forecastEnd && r.p.status !== 'afgerond' ? dateKey(r.s.forecastEnd) : ''), html: (r) => (r.s.forecastEnd && r.p.status !== 'afgerond' ? esc(fmtDateShort(r.s.forecastEnd)) : '—') },
      ],
      rows: list,
      note: 'Projectstatus kijkt naar de hele looptijd (niet alleen de gekozen periode).',
    };
  }
  // detail
  const sorted = entries.slice().sort((a, b) => (a.start < b.start ? -1 : 1));
  return {
    title: 'Alle registraties',
    columns: [
      { label: 'Datum', value: (e) => dateKey(e.start), html: (e) => esc(fmtDate(e.start, { weekday: 'short', day: 'numeric', month: 'short' })) },
      { label: 'Tijd', value: (e) => `${new Date(e.start).toTimeString().slice(0, 5)}-${new Date(e.end).toTimeString().slice(0, 5)}` },
      { label: 'Uren', num: true, value: (e) => fmtHours2(e.minutes), html: (e) => `<b>${H(e.minutes)}</b>` },
      { label: 'Project', value: (e) => projectById(e.projectId)?.name || '', html: (e) => { const p = projectById(e.projectId); return p ? `<span class="plabel"><span class="dot" style="--c:${esc(p.color)}"></span><span>${esc(p.name)}</span></span>` : '—'; } },
      { label: 'Fase', value: (e) => projectById(e.projectId)?.phases?.find((x) => x.id === e.phaseId)?.name || '' },
      { label: 'Soort werk', value: (e) => e.workType || '' },
      { label: 'Medewerker', value: (e) => personName(e.user) },
      { label: 'Omschrijving', value: (e) => e.description, cls: 'desc' },
    ],
    rows: sorted,
    total: ['Totaal', '', H(total), '', '', '', '', ''],
    limit: 500,
  };
}

function tableHtml(model, { forPrint = false } = {}) {
  const rows = forPrint ? model.rows : model.rows.slice(0, model.limit || 1000);
  if (!model.rows.length) return '<p class="muted small empty-line">Geen gegevens voor deze selectie.</p>';
  const cls = forPrint ? 'ptable' : 'table report-table';
  return `<div class="table-wrap"><table class="${cls}">
    <tr>${model.columns.map((c) => `<th class="${c.num ? 'num' : ''}">${c.headHtml || esc(c.label)}</th>`).join('')}</tr>
    ${rows.map((r) => `<tr>${model.columns.map((c) => `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${c.html ? c.html(r) : esc(c.value(r))}</td>`).join('')}</tr>`).join('')}
    ${model.total ? `<tr class="total">${model.total.map((v, i) => `<td class="${model.columns[i]?.num ? 'num' : ''}">${esc(v)}</td>`).join('')}</tr>` : ''}
  </table></div>${!forPrint && model.limit && model.rows.length > model.limit ? `<p class="muted small pad-s">Eerste ${model.limit} van ${model.rows.length} rijen getoond — de export bevat alles.</p>` : ''}`;
}

function multiSelect(key, label, options) {
  const sel = new Set(view[key]);
  const summary = sel.size === 0 ? `Alle ${label.toLowerCase()}` : sel.size === 1 ? options.find((o) => sel.has(o.value))?.label || '1 geselecteerd' : `${sel.size} ${label.toLowerCase()}`;
  return `<details class="ms-dd" data-dd="${key}"${view.open === key ? ' open' : ''}>
    <summary data-action="reports:dd" data-key="${key}">${icon(key === 'projects' ? 'folder' : 'users')}<span>${esc(summary)}</span>${icon('chevronDown')}</summary>
    <div class="ms-panel">
      <div class="ms-actions"><button class="btn btn-ghost btn-sm" data-action="reports:all" data-key="${key}">Alle</button></div>
      ${options.map((o) => `<label class="check"><input type="checkbox" value="${esc(o.value)}" data-on-change="reports:toggle" data-key="${key}"${sel.has(o.value) ? ' checked' : ''}>${o.html || esc(o.label)}</label>`).join('')}
    </div>
  </details>`;
}

function current() {
  const range = periodRange(view.period, { from: view.from, to: view.to });
  const entries = filterEntries({ from: range.from, to: range.to, projectIds: view.projects, users: view.users });
  return { range, entries, model: buildReport(entries, range) };
}

function periodLabel(range) {
  if (!range.from) return 'Alle registraties';
  return `${fmtDate(range.from)} t/m ${fmtDate(range.to)}`;
}

function filterSummary() {
  const parts = [];
  if (view.projects.length) parts.push(`Projecten: ${view.projects.map((id) => projectById(id)?.name).filter(Boolean).join(', ')}`);
  if (view.users.length) parts.push(`Medewerkers: ${view.users.map(personName).join(', ')}`);
  return parts.join(' · ');
}

export default {
  title: 'Rapportages',
  render() {
    const { range, entries, model } = current();
    const total = sum(entries, (e) => e.minutes);
    const people = new Set(entries.map((e) => e.user)).size;
    const projs = new Set(entries.map((e) => e.projectId)).size;
    const days = new Set(entries.map((e) => `${e.user}|${dateKey(e.start)}`)).size;
    return `
      <section class="card filters">
        <div class="filter-row">
          <div class="seg wrap">${PERIODS.map(([k, l]) => `<button class="${view.period === k ? 'active' : ''}" data-action="reports:period" data-period="${k}">${l}</button>`).join('')}</div>
          ${view.period === 'custom' ? `<div class="row gap-s"><input type="date" value="${esc(view.from || dateKey(range.from))}" data-on-change="reports:date" data-key="from" aria-label="Vanaf"><span class="muted">t/m</span><input type="date" value="${esc(view.to || dateKey(range.to))}" data-on-change="reports:date" data-key="to" aria-label="Tot en met"></div>` : ''}
        </div>
        <div class="filter-row">
          ${multiSelect('projects', 'Projecten', sortedProjects({ includeArchived: true }).map((p) => ({ value: p.id, label: p.name, html: `<span class="dot" style="--c:${esc(p.color)}"></span>${esc(p.name)}` })))}
          ${multiSelect('users', 'Medewerkers', [...state.db.people.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl')).map((p) => ({ value: p.login, label: p.name })))}
          ${view.projects.length || view.users.length ? '<button class="btn btn-ghost btn-sm" data-action="reports:reset">Filters wissen</button>' : ''}
          <span class="grow"></span>
          <span class="muted small">${esc(periodLabel(range))}</span>
        </div>
      </section>
      <section class="kpis">
        ${kpi({ label: 'Totaal uren', value: fmtHours(total), unit: 'u', icon: 'clock' })}
        ${kpi({ label: 'Registraties', value: fmtNum(entries.length), icon: 'table' })}
        ${kpi({ label: 'Projecten', value: fmtNum(projs), icon: 'folder' })}
        ${kpi({ label: 'Gem. per gewerkte dag', value: days ? fmtHours(total / days) : '—', unit: days ? 'u' : '', icon: 'users', sub: `${fmtNum(people)} ${people === 1 ? 'persoon' : 'personen'}` })}
      </section>
      <section class="card">
        <nav class="tabs inner">${REPORTS.map(([k, l, ic]) => `<button class="${view.report === k ? 'active' : ''}" data-action="reports:type" data-type="${k}">${icon(ic)}${l}</button>`).join('')}</nav>
        <div class="card-head">
          <div><h2>${esc(model.title)}</h2>${model.note ? `<p class="card-sub">${esc(model.note)}</p>` : ''}</div>
          <div class="card-tools wrap">
            <button class="btn btn-ghost btn-sm" data-action="reports:copy">${icon('copy')}Kopiëren</button>
            <button class="btn btn-ghost btn-sm" data-action="reports:csv">${icon('download')}Deze tabel (CSV)</button>
            <button class="btn btn-ghost btn-sm" data-action="reports:csv-detail">${icon('download')}Alle registraties (CSV)</button>
            <button class="btn btn-primary btn-sm" data-action="reports:print">${icon('printer')}Afdrukken / PDF</button>
          </div>
        </div>
        ${tableHtml(model)}
      </section>`;
  },
  actions: {
    'reports:period': (el) => { view.period = el.dataset.period; rerender(); },
    'reports:date': (el) => { view[el.dataset.key] = el.value; rerender(); },
    'reports:type': (el) => { view.report = el.dataset.type; rerender(); },
    'reports:dd': (el, ev) => { ev.preventDefault(); view.open = view.open === el.dataset.key ? null : el.dataset.key; el.parentElement.toggleAttribute('open', view.open === el.dataset.key); },
    'reports:toggle': (el) => { const s = new Set(view[el.dataset.key]); if (el.checked) s.add(el.value); else s.delete(el.value); view[el.dataset.key] = [...s]; rerender(); },
    'reports:all': (el) => { view[el.dataset.key] = []; rerender(); },
    'reports:reset': () => { view.projects = []; view.users = []; view.open = null; rerender(); },
    'reports:copy': () => { const { model } = current(); copyTable(model.columns, model.rows); },
    'reports:csv': () => { const { model } = current(); download(`rapport-${view.report}-${dateKey(new Date())}.csv`, toCSV(model.columns, model.rows), 'text/csv;charset=utf-8'); },
    'reports:csv-detail': () => { const { entries } = current(); exportEntriesCSV(entries, 'uren'); },
    'reports:print': () => {
      const { range, entries, model } = current();
      const total = sum(entries, (e) => e.minutes);
      const wide = model.columns.length > 8;
      printReport({
        title: model.title,
        subtitle: `${esc(periodLabel(range))}${filterSummary() ? ` · ${esc(filterSummary())}` : ''} · Totaal ${fmtHours(total)} uur in ${entries.length} registraties`,
        bodyHtml: tableHtml(model, { forPrint: true }),
        landscape: wide,
      });
    },
  },
};

document.addEventListener('click', (e) => {
  if (view.open && !e.target.closest('.ms-dd')) { view.open = null; document.querySelectorAll('.ms-dd[open]').forEach((d) => d.removeAttribute('open')); }
});
