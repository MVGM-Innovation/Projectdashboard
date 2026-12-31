// Globale planning: tijdlijn (Gantt) van alle projecten, werklast gepland vs. gerealiseerd en prognoses.

import {
  state, sortedProjects, rerender, personName, projectById, OTHER_COLOR,
} from '../store.js';
import {
  esc, addDays, addMonths, startOfMonth, startOfWeek, daysBetween, parseDateKey, fmtDate, fmtDateShort, fmtHours, isoWeek, startOfDay, sum, plural,
} from '../util.js';
import { icon, avatar, healthBadge } from '../ui.js';
import { chart } from '../charts.js';
import { projectStats, phaseStats, plannedPerWeek } from '../stats.js';
import { printReport } from '../export.js';
import { workload } from '../plan.js';
import { isWorkday } from '../calendar.js';
import { projectHealthTable, cardHead, tableToggleBtn } from './components.js';

const view = { months: 6, offset: 0, scope: 'open', phases: true };

function range() {
  const base = addMonths(startOfMonth(new Date()), -1 + view.offset);
  return { from: base, to: addDays(addMonths(base, view.months), -1) };
}

function scopeProjects() {
  return sortedProjects().filter((p) => (view.scope === 'alle' ? true : ['actief', 'gepland', 'onhold'].includes(p.status)));
}

/** Gantt in HTML; gebruikt percentages zodat hij ook goed afdrukt. */
export function ganttHtml(projects, { from = null, to = null, compact = false, showLabels = true, showPhases = true } = {}) {
  const today = startOfDay(new Date());
  if (!from || !to) {
    const starts = [];
    const ends = [];
    for (const p of projects) {
      const s = projectStats(p);
      if (s.start) starts.push(s.start);
      if (s.end) ends.push(s.end);
      if (s.forecastEnd && s.end && s.forecastEnd > s.end) ends.push(s.forecastEnd);
      for (const ph of p.phases || []) { if (ph.start) starts.push(parseDateKey(ph.start)); if (ph.end) ends.push(parseDateKey(ph.end)); }
    }
    from = from || addDays(new Date(Math.min(...starts, today)), -7);
    to = to || addDays(new Date(Math.max(...ends, today)), 10);
  }
  const total = Math.max(1, daysBetween(from, to) + 1);
  const pos = (d) => (daysBetween(from, d) / total) * 100;
  const span = (s, e) => {
    const a = Math.max(0, pos(s));
    const b = Math.min(100, pos(addDays(e, 1)));
    return b <= 0 || a >= 100 || b <= a ? null : { left: a, width: b - a, clipL: pos(s) < 0, clipR: pos(addDays(e, 1)) > 100 };
  };
  // maanden-kop
  const months = [];
  for (let m = startOfMonth(from); m <= to; m = addMonths(m, 1)) {
    const s = m < from ? from : m;
    const e0 = addDays(addMonths(m, 1), -1);
    const e = e0 > to ? to : e0;
    const sp = span(s, e);
    if (sp) months.push({ ...sp, label: fmtDate(m, { month: total > 400 || compact ? 'short' : 'long', ...(!compact && (m.getMonth() === 0 || months.length === 0) ? { year: 'numeric' } : {}) }) });
  }
  const weeks = [];
  if (total <= 200) for (let w = startOfWeek(from); w <= to; w = addDays(w, 7)) { const p = pos(w); if (p >= 0 && p < 100) weeks.push({ left: p, n: isoWeek(w) }); }
  const todayPos = pos(today);
  const grid = `${months.map((m) => `<span class="g-mline" style="left:${m.left}%"></span>`).join('')}${todayPos >= 0 && todayPos <= 100 ? `<span class="g-today" style="left:${todayPos}%"></span>` : ''}`;

  const rows = [];
  for (const p of projects) {
    const s = projectStats(p);
    const pSpan = s.start && s.end ? span(s.start, s.end) : null;
    const lateSpan = p.status !== 'afgerond' && s.forecastEnd && s.end && s.forecastEnd > s.end ? span(addDays(s.end, 1), s.forecastEnd) : null;
    const ms = (p.milestones || []).filter((m) => m.date).map((m) => {
      const d = parseDateKey(m.date);
      const x = pos(d);
      if (x < 0 || x > 100) return '';
      const late = !m.done && d < today;
      return `<span class="g-ms${m.done ? ' done' : ''}${late ? ' late' : ''}" style="left:${x}%" data-tip="${esc(`<div class="tt-title">${esc(m.name)}</div>${esc(fmtDate(d))}<br>${m.done ? '✓ behaald' : late ? 'verlopen' : 'open'}`)}"></span>`;
    }).join('');
    const tip = `<div class="tt-title">${esc(p.name)}</div>${s.start ? esc(fmtDate(s.start)) : '?'} – ${s.end ? esc(fmtDate(s.end)) : '?'}<br>${fmtHours(s.spent)} / ${s.budget ? fmtHours(s.budget) : '—'} u · ${esc(s.healthInfo.label)}${lateSpan ? `<br>Prognose klaar: ${esc(fmtDate(s.forecastEnd))}` : ''}`;
    const fillPct = s.budgetPct != null ? Math.min(1, s.budgetPct) * 100 : 0;
    rows.push(`<div class="g-row g-project">
      ${showLabels ? `<div class="g-label"><a href="#/project/${esc(p.id)}" class="plabel"><span class="dot" style="--c:${esc(p.color)}"></span><span>${esc(p.name)}</span></a>${!compact ? healthBadge(s.health) : ''}</div>` : ''}
      <div class="g-track">${grid}
        ${pSpan ? `<a href="#/project/${esc(p.id)}" class="g-bar project${pSpan.clipL ? ' clip-l' : ''}${pSpan.clipR ? ' clip-r' : ''}" style="left:${pSpan.left}%;width:${pSpan.width}%;--c:${esc(p.color)}" data-tip="${esc(tip)}"><span class="g-fill" style="width:${fillPct}%"></span>${pSpan.width > 8 && !compact ? `<span class="g-txt">${esc(p.name)}</span>` : ''}</a>` : '<span class="g-none muted small">geen start- of einddatum</span>'}
        ${lateSpan ? `<span class="g-late" style="left:${lateSpan.left}%;width:${lateSpan.width}%" data-tip="${esc(`<div class="tt-title">Prognose loopt uit</div>Bij huidig tempo klaar rond ${esc(fmtDate(s.forecastEnd))}`)}"></span>` : ''}
        ${ms}
      </div>
    </div>`);
    if (showPhases) {
      for (const ph of p.phases || []) {
        if (!ph.start || !ph.end) continue;
        const ps = phaseStats(p, ph);
        const sp = span(ps.start, ps.end);
        const phTip = `<div class="tt-title">${esc(p.name)} · ${esc(ph.name)}</div>${esc(fmtDate(ps.start))} – ${esc(fmtDate(ps.end))}<br>${fmtHours(ps.spent)} / ${ps.budget ? fmtHours(ps.budget) : '—'} u${ps.pct != null ? ` (${Math.round(ps.pct * 100)}%)` : ''}`;
        rows.push(`<div class="g-row g-phase">
          ${showLabels ? `<div class="g-label"><span class="g-ph-name">${esc(ph.name)}</span></div>` : ''}
          <div class="g-track">${grid}
            ${sp ? `<span class="g-bar phase${ps.pct > 1 ? ' over' : ''}" style="left:${sp.left}%;width:${sp.width}%;--c:${esc(p.color)}" data-tip="${esc(phTip)}"><span class="g-fill" style="width:${Math.min(1, ps.pct || 0) * 100}%"></span>${sp.width > 7 ? `<span class="g-txt">${esc(ph.name)}</span>` : ''}</span>` : ''}
          </div>
        </div>`);
      }
    }
  }
  return `<div class="gantt-scroll"><div class="gantt${compact ? ' compact' : ''}${showLabels ? '' : ' no-labels'}">
    <div class="g-row g-head">
      ${showLabels ? '<div class="g-label"></div>' : ''}
      <div class="g-track">
        ${months.map((m) => `<span class="g-month" style="left:${m.left}%;width:${m.width}%">${m.width >= 7 ? esc(m.label) : ''}</span>`).join('')}
        ${weeks.map((w) => `<span class="g-week" style="left:${w.left}%">${w.n}</span>`).join('')}
        ${todayPos >= 0 && todayPos <= 100 ? `<span class="g-today-label" style="left:${todayPos}%">vandaag</span>` : ''}
      </div>
    </div>
    ${rows.join('') || '<p class="muted small pad-s">Geen projecten met planning.</p>'}
  </div></div>`;
}

function capacity() {
  const now = new Date();
  const first = addDays(startOfWeek(now), -7 * 8);
  const weekStarts = Array.from({ length: 21 }, (_, i) => addDays(first, i * 7));
  const planned = plannedPerWeek(state.db.projects, weekStarts);
  const realized = weekStarts.map((ws) => sum(state.db.entries.filter((e) => { const d = new Date(e.start); return d >= ws && d < addDays(ws, 7); }), (e) => e.minutes));
  return {
    weekStarts, planned, realized,
    spec: {
      type: 'stacked', height: 240, title: 'Werklast per week',
      categories: weekStarts.map((d) => `wk ${isoWeek(d)}`),
      categoryTitles: weekStarts.map((d) => `Week ${isoWeek(d)} · ${fmtDateShort(d)}`),
      series: [{ key: 'real', name: 'Gerealiseerd', color: '#015b75', values: realized }],
      overlay: { name: 'Gepland (fasebudgetten)', color: '#e07b39', values: planned },
      legendItems: [{ name: 'Gerealiseerd', color: '#015b75' }, { name: 'Gepland (fasebudgetten)', color: '#e07b39', line: true }],
      todayIndex: 8,
    },
  };
}

/** Drukte: per persoon per week het geplande werk tegenover de beschikbare tijd. */
function loadCard() {
  const wl = workload({ weeks: 8 });
  const members = new Set();
  for (const p of state.db.projects) if (!p.archived && ['actief', 'gepland'].includes(p.status)) [p.owner, ...(p.members || [])].forEach((l) => l && members.add(l));
  for (const l of wl.load.keys()) members.add(l);
  const people = [...members].sort((a, b) => personName(a).localeCompare(personName(b), 'nl'));
  if (!people.length) return '';
  const u = (m) => Math.round(m / 60);
  const row = (login) => {
    const cap = wl.capacity(login);
    const load = wl.loadOf(login);
    return `<tr><td><span class="person">${avatar(login, { size: 26 })}<span>${esc(personName(login))}</span></span></td>${wl.weekStarts.map((w, i) => {
      const r = cap[i] ? load[i] / cap[i] : load[i] ? 2 : 0;
      const tone = !u(load[i]) ? 'leeg' : r > 1.1 && load[i] - cap[i] > 120 ? 'vol' : r > 0.85 ? 'krap' : 'ok';
      const word = { leeg: 'niets gepland', vol: 'te veel', krap: 'goed gevuld', ok: 'ruimte over' }[tone];
      const parts = [...(wl.items.get(login) || new Map())].filter(([, v]) => u(v[i])).sort((a, b) => b[1][i] - a[1][i])
        .map(([pid, v]) => `<div class="tt-row"><span class="lg-sw" style="--c:${esc(projectById(pid)?.color || OTHER_COLOR)}"></span><span>${esc(projectById(pid)?.name || '')}</span><b>${u(v[i])} u</b></div>`).join('');
      const tip = `<div class="tt-title">${esc(personName(login))} · week ${isoWeek(w)}</div>${parts}<div class="tt-total">${u(load[i])} u gepland, ${u(cap[i])} u beschikbaar: ${word}</div>`;
      return `<td class="heat heat-${tone}" data-tip="${esc(tip)}"><b>${u(load[i])}</b><small>/ ${u(cap[i])}</small></td>`;
    }).join('')}</tr>`;
  };
  return `<section class="card">
    ${cardHead('Drukte per persoon', '<div class="heat-legend"><span class="heat-ok">ruimte over</span><span class="heat-krap">goed gevuld</span><span class="heat-vol">te veel</span></div>', 'Gepland werk en beschikbare projecturen per week. Stappen tellen bij wie ze doet; fasen zonder stappen zijn verdeeld over het team.')}
    <div class="table-wrap"><table class="table heat-table"><tr><th>Wie</th>${wl.weekStarts.map((w, i) => { const vrij = [0, 1, 2, 3, 4].filter((d) => !isWorkday(addDays(w, d))).length; return `<th>wk ${isoWeek(w)}<small>${i === 0 ? 'rest deze week' : vrij ? plural(vrij, 'feestdag', 'feestdagen') : esc(fmtDateShort(w))}</small></th>`; }).join('')}</tr>${people.map(row).join('')}</table></div>
    <p class="muted small">Klopt de beschikbare tijd niet? Pas onder Instellingen de uren per week per persoon aan.</p>
  </section>`;
}

export default {
  title: 'Planning',
  render() {
    const { from, to } = range();
    const projects = scopeProjects();
    const cap = capacity();
    const futurePlanned = sum(cap.planned.slice(9, 21));
    const team = state.db.people.size;
    return `
      <section class="card">
        <div class="card-head">
          <div><h2>Tijdlijn</h2><p class="card-sub">Balk = looptijd · donker deel = verbruikt budget · ◆ = mijlpaal · gestreept = prognose loopt uit</p></div>
          <div class="card-tools wrap">
            <div class="seg small">${[['open', 'Lopend'], ['alle', 'Alle']].map(([k, l]) => `<button class="${view.scope === k ? 'active' : ''}" data-action="planning:scope" data-scope="${k}">${l}</button>`).join('')}</div>
            <label class="check small"><input type="checkbox" data-on-change="planning:phases"${view.phases ? ' checked' : ''}><span>Fasen</span></label>
            <div class="seg small">${[[3, '3 mnd'], [6, '6 mnd'], [12, '12 mnd']].map(([k, l]) => `<button class="${view.months === k ? 'active' : ''}" data-action="planning:zoom" data-months="${k}">${l}</button>`).join('')}</div>
            <div class="row gap-xs"><button class="icon-btn" data-action="planning:shift" data-d="-1" aria-label="Eerder">${icon('chevronLeft')}</button><button class="btn btn-ghost btn-sm" data-action="planning:shift" data-d="0">Vandaag</button><button class="icon-btn" data-action="planning:shift" data-d="1" aria-label="Later">${icon('chevronRight')}</button></div>
            <button class="btn btn-ghost btn-sm" data-action="planning:print">${icon('printer')}Afdrukken</button>
          </div>
        </div>
        ${ganttHtml(projects, { from, to, showPhases: view.phases })}
      </section>
      ${loadCard()}
      <section class="grid grid-main">
        <div class="card">
          ${cardHead('Werklast: gepland vs. gerealiseerd', tableToggleBtn(), 'Uren per week voor het hele team. Gepland = fasebudget gelijk verdeeld over de looptijd van elke fase.')}
          ${chart({ ...cap.spec, table: () => `<div class="table-wrap"><table class="table compact"><tr><th>Week</th><th class="num">Gepland</th><th class="num">Gerealiseerd</th></tr>${cap.weekStarts.map((w, i) => `<tr><td>Week ${isoWeek(w)} (${esc(fmtDateShort(w))})</td><td class="num">${fmtHours(cap.planned[i])}</td><td class="num">${i <= 8 ? fmtHours(cap.realized[i]) : '—'}</td></tr>`).join('')}</table></div>` })}
        </div>
        <div class="card">
          ${cardHead('Vooruitblik', '', 'Komende 12 weken')}
          <div class="stack">
            <div class="big-stat"><span class="big">${fmtHours(futurePlanned)}</span><span class="muted"> uur ingepland</span></div>
            <div class="big-stat"><span class="big">${fmtHours(futurePlanned / 12)}</span><span class="muted"> uur per week gemiddeld</span></div>
            ${team ? `<div class="big-stat"><span class="big">${fmtHours(futurePlanned / 12 / team)}</span><span class="muted"> uur per persoon per week (${team} personen)</span></div>` : ''}
            <p class="muted small">Tip: geef fasen een urenbudget en start-/einddatum, dan wordt deze vooruitblik steeds nauwkeuriger.</p>
          </div>
        </div>
      </section>
      <section class="card">
        ${cardHead('Prognoses per project', '', 'Prognose = wanneer het klaar is bij het tempo van de laatste 4 weken. Met een stappenplan telt het werk dat nog open staat, anders het urenbudget dat over is.')}
        ${projectHealthTable(projects)}
      </section>`;
  },
  actions: {
    'planning:scope': (el) => { view.scope = el.dataset.scope; rerender(); },
    'planning:phases': (el) => { view.phases = el.checked; rerender(); },
    'planning:zoom': (el) => { view.months = +el.dataset.months; rerender(); },
    'planning:shift': (el) => { const d = +el.dataset.d; view.offset = d === 0 ? 0 : view.offset + d * Math.max(1, Math.round(view.months / 3)); rerender(); },
    'planning:print': () => {
      const { from, to } = range();
      printReport({
        title: 'Projectplanning',
        subtitle: `${esc(fmtDate(from))} t/m ${esc(fmtDate(to))}`,
        bodyHtml: `${ganttHtml(scopeProjects(), { from, to, showPhases: view.phases })}<h2>Prognoses</h2>${projectHealthTable(scopeProjects())}`,
        landscape: true,
      });
    },
  },
};

export { OTHER_COLOR };
