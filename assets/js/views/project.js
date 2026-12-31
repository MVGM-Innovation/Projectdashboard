// Projectdetail: kerncijfers, prognose (burn-up), fasering, mijlpalen, uren en activiteit.

import {
  state, me, projectById, projectEntries, personName, save, rerender, PROJECT_STATUS,
} from '../store.js';
import * as ops from '../ops.js';
import {
  esc, fmtHours, fmtDate, fmtDateShort, fmtNum, sum, daysBetween, startOfDay, fmtDuration, addDays,
} from '../util.js';
import { icon, avatar, healthBadge, statusBadge, toast, emptyState, projectDot } from '../ui.js';
import { chart, hbars, progress } from '../charts.js';
import { projectStats, phaseStats, phaseWork, burnup, totalsBy, filterEntries } from '../stats.js';
import { projectMeetingCard } from './meeting.js';
import { myTimer } from '../timer.js';
import { exportEntriesCSV, printReport } from '../export.js';
import { entriesTable, activityList, cardHead, kpi } from './components.js';
import { openProjectModal } from './projects.js';
import { ganttHtml } from './planning.js';
import { guardWrite } from './diagnose.js';
import {
  notesTab, noteActions, chatTab, chatActions, mountChat, updateChat, unreadInfo, notesCount, richText,
} from './collab.js';
import { projectTasksTab } from './tasks.js';
import { stepsTab } from './steps.js';
import { estimateCard } from './budget.js';
import { projectTasks } from '../store.js';
import { setPollFast, projectNotes } from '../store.js';

const view = { tab: 'plan', user: '', range: 'alles' };
let lastId = null;

function rangeFrom(range) {
  const now = new Date();
  if (range === '7') return addDays(now, -6);
  if (range === '30') return addDays(now, -29);
  if (range === '90') return addDays(now, -89);
  return null;
}

function kpis(p, s) {
  const lateFc = s.forecastEnd && s.end && s.forecastEnd > s.end;
  const slow = s.health === 'slow';
  return `<section class="kpis kpis-6">
    ${kpi({ label: 'Geschreven', value: fmtHours(s.spent), unit: 'u', sub: s.budget ? `${fmtNum(Math.round(s.budgetPct * 100))}% van ${fmtHours(s.budget)} u budget` : 'geen budget ingesteld' })}
    ${kpi({ label: 'Resterend budget', value: s.budget ? fmtHours(s.budget - s.spent) : '—', unit: s.budget ? 'u' : '', tone: s.budget && s.spent > s.budget ? 'critical' : '', sub: s.budget && s.spent > s.budget ? 'budget overschreden' : 'nog in te plannen' })}
    ${kpi({ label: 'Tempo', value: fmtHours(s.burnPerWeek), unit: 'u/wk', sub: 'gemiddeld, laatste 4 weken' })}
    ${kpi({ label: 'Nodig per week', value: s.neededPerWeek != null ? fmtHours(s.neededPerWeek) : '—', unit: s.neededPerWeek != null ? 'u/wk' : '', sub: s.weeksLeft != null ? `${s.fc ? 'om op tijd klaar te zijn' : 'om budget te halen'} in ${fmtNum(Math.max(0, s.daysLeft))} dagen` : 'stel een deadline in' })}
    ${kpi({ label: 'Prognose klaar', value: s.forecastEnd && p.status !== 'afgerond' ? esc(fmtDateShort(s.forecastEnd)) : '—', tone: slow ? 'warning' : '', sub: s.forecastEnd && s.end && p.status !== 'afgerond' ? (lateFc ? `${fmtNum(daysBetween(s.end, s.forecastEnd))} dagen ná de deadline` : `${fmtNum(daysBetween(s.forecastEnd, s.end))} dagen vóór de deadline`) : 'bij huidig tempo' })}
    ${kpi({ label: 'Deadline', value: s.end ? esc(fmtDateShort(s.end)) : '—', tone: s.daysLeft != null && s.daysLeft < 0 && p.status !== 'afgerond' ? 'critical' : '', sub: s.end ? (s.daysLeft >= 0 ? `nog ${fmtNum(s.daysLeft)} dagen · ${fmtNum(Math.round((s.timePct || 0) * 100))}% verstreken` : `${fmtNum(-s.daysLeft)} dagen geleden`) : '' })}
  </section>`;
}

function forecastText(p, s) {
  if (p.status === 'afgerond') return `Afgerond met <b>${fmtHours(s.spent)} u</b>${s.budget ? ` (${fmtNum(Math.round(s.budgetPct * 100))}% van het budget)` : ''}.`;
  if (!s.budget || !s.end) return 'Vul een urenbudget én een deadline in voor een prognose.';
  if (s.fc) {
    if (s.fc.early) return `Het project is net begonnen. Vanaf twee weken na de start voorspelt de app wanneer het klaar is. Nu is <b>${Math.round(s.work.pct * 100)}%</b> van het werk af.`;
    const tempo = s.fc.pace ? `Bij het tempo van de laatste weken (<b>± ${fmtHours(s.fc.pace)} u per week</b>) is het klaar rond <b>${esc(fmtDate(s.forecastEnd))}</b>.` : 'De laatste weken is er geen voortgang geweest, dus er is geen einddatum te voorspellen.';
    const kosten = s.fc.expectedTotal ? ` Verwacht totaal: <b>± ${fmtHours(s.fc.expectedTotal)} u</b>${s.budget ? ` (budget ${fmtHours(s.budget)} u)` : ''}.` : '';
    return `<b>${Math.round(s.work.pct * 100)}%</b> van het werk is af. Er is nog ± ${fmtHours(s.fc.workLeft)} u te doen. ${tempo}${kosten}`;
  }
  if (!s.burnPerWeek) return 'Nog geen uren in de afgelopen weken — er is (nog) geen tempo om een prognose op te baseren.';
  const parts = [`Bij het huidige tempo van <b>${fmtHours(s.burnPerWeek)} u per week</b>`];
  parts.push(s.projectedAtDeadline != null ? `staat het project op de deadline op ongeveer <b>${fmtHours(s.projectedAtDeadline)} u</b> (budget ${fmtHours(s.budget)} u)` : '');
  const fc = s.forecastEnd ? ` Het resterende budget is op rond <b>${esc(fmtDate(s.forecastEnd))}</b>.` : '';
  return `${parts.filter(Boolean).join(' ')}.${fc}`;
}

function overview(p, s) {
  const b = burnup(p);
  const perPerson = totalsBy(s.entries, (e) => e.user).map(([login, v]) => ({ labelHtml: `${avatar(login, { size: 22 })}<span>${esc(personName(login))}</span>`, value: v, color: p.color }));
  const perType = totalsBy(s.entries, (e) => e.workType || 'Onbekend').map(([t, v]) => ({ label: t, value: v, color: '#015b75' }));
  const phases = p.phases || [];
  const today = startOfDay(new Date());
  const ms = (p.milestones || []).slice().sort((a, b2) => (a.date || '').localeCompare(b2.date || ''));
  return `
    <section class="grid grid-main">
      <div class="card">
        ${cardHead('Voortgang & prognose', '', 'Cumulatief geschreven uren tegenover budget en planning')}
        ${b && (b.points.length > 1 || s.budget) ? chart({
          type: 'burnup', height: 280, title: 'Burn-up', points: b.points, start: b.start, end: s.end, budget: s.budget, color: p.color,
          forecast: p.status !== 'afgerond' && s.end && s.projectedAtDeadline != null && s.end > today ? { date: s.end, value: s.projectedAtDeadline } : null,
          legendItems: [{ name: 'Geschreven', color: p.color, line: true }, { name: 'Prognose', color: p.color, dashed: true }, { name: 'Planning', color: '#9aabb8', line: true }, { name: 'Budget', color: '#002c54', line: true }],
        }) : '<p class="muted small empty-line">Nog geen gegevens voor een grafiek.</p>'}
        <p class="forecast">${icon('info')}<span>${forecastText(p, s)}</span></p>
      </div>
      <div class="card">
        ${cardHead('Wie werkte eraan', '', 'Totaal per persoon')}
        ${hbars(perPerson)}
        <h3 class="sub-h">Soort werk</h3>
        ${hbars(perType)}
      </div>
    </section>
    <section class="grid grid-main">
      <div class="card">
        ${cardHead('Fasering', `<button class="btn btn-ghost btn-sm" data-action="project:edit" data-id="${esc(p.id)}">${icon('edit')}Aanpassen</button>`)}
        ${phases.length ? `
          ${ganttHtml([p], { compact: true, showLabels: false })}
          <div class="phase-list">${phases.map((ph) => {
            const ps = phaseStats(p, ph);
            const tone = ps.pct > 1 ? 'critical' : ps.timePct != null && ps.pct != null && ps.pct - ps.timePct > 0.15 ? 'warning' : 'good';
            const state2 = ps.end && ps.end < today ? 'verleden' : ps.start && ps.start > today ? 'toekomst' : 'nu';
            return `<div class="phase ${state2}">
              <div class="phase-name"><b>${esc(ph.name)}</b>${state2 === 'nu' ? ' <span class="tag">nu</span>' : ''}<div class="muted small">${ps.start ? esc(fmtDateShort(ps.start)) : '?'} – ${ps.end ? esc(fmtDateShort(ps.end)) : '?'}</div></div>
              <div class="phase-bar">${progress(ps.pct, ps.timePct, { tone, label: ph.name })}</div>
              <div class="phase-num num"><b>${fmtHours(ps.spent)}</b> / ${ps.budget ? fmtHours(ps.budget) : '—'} u</div>
            </div>`;
          }).join('')}</div>` : `<p class="muted small empty-line">Nog geen fasen. Met fasen zie je per onderdeel of het project op koers ligt.</p><button class="btn btn-ghost btn-sm" data-action="project:edit" data-id="${esc(p.id)}">${icon('plus')}Fasen toevoegen</button>`}
      </div>
      <div class="card">
        ${cardHead('Mijlpalen')}
        ${ms.length ? `<ul class="milestones">${ms.map((m) => {
          const late = !m.done && m.date && new Date(m.date) < today;
          return `<li class="${m.done ? 'done' : ''}${late ? ' late' : ''}">
            <button class="check-btn" data-action="milestone:toggle" data-project="${esc(p.id)}" data-id="${esc(m.id)}" aria-pressed="${m.done}" aria-label="${m.done ? 'Markeer als open' : 'Markeer als behaald'}">${m.done ? icon('check') : ''}</button>
            <div><b>${esc(m.name)}</b><div class="muted small">${m.date ? esc(fmtDate(m.date)) : 'geen datum'}${late ? ' · <span class="text-critical">verlopen</span>' : ''}${m.done && m.doneAt ? ` · behaald ${esc(fmtDateShort(m.doneAt))}` : ''}</div></div>
          </li>`;
        }).join('')}</ul>` : '<p class="muted small empty-line">Nog geen mijlpalen.</p>'}
      </div>
    </section>
    ${projectMeetingCard(p)}`;
}

function hoursTab(p, s) {
  const people = [...new Set(s.entries.map((e) => e.user))];
  const list = filterEntries({ entries: s.entries, users: view.user ? [view.user] : null, from: rangeFrom(view.range) });
  return `<section class="card">
    <div class="card-head">
      <div><h2>Urenregistraties</h2><p class="card-sub">${fmtNum(list.length)} registraties · <b>${fmtHours(sum(list, (e) => e.minutes))} u</b></p></div>
      <div class="card-tools wrap">
        <select data-on-change="project:filter-user" aria-label="Medewerker"><option value="">Iedereen</option>${people.map((l) => `<option value="${esc(l)}"${view.user === l ? ' selected' : ''}>${esc(personName(l))}</option>`).join('')}</select>
        <select data-on-change="project:filter-range" aria-label="Periode">${[['alles', 'Hele looptijd'], ['7', 'Laatste 7 dagen'], ['30', 'Laatste 30 dagen'], ['90', 'Laatste 90 dagen']].map(([k, l]) => `<option value="${k}"${view.range === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn btn-ghost btn-sm" data-action="project:csv" data-id="${esc(p.id)}">${icon('download')}CSV</button>
        <button class="btn btn-primary btn-sm" data-action="entry:new" data-project="${esc(p.id)}">${icon('plus')}Uren toevoegen</button>
      </div>
    </div>
    ${entriesTable(list, { showProject: false })}
  </section>`;
}

export default {
  title: (id) => projectById(id)?.name || 'Project',
  render(id) {
    const p = projectById(id);
    if (!p) return emptyState('Project niet gevonden', 'Het project bestaat niet (meer) of de data wordt nog geladen.', '<a class="btn btn-primary" href="#/projecten">Naar projecten</a>');
    if (lastId !== id) { view.tab = 'plan'; view.user = ''; view.range = 'alles'; lastId = id; }
    const s = projectStats(p);
    const t = myTimer();
    const running = t && t.projectId === p.id;
    const team = [...new Set([p.owner, ...(p.members || [])].filter(Boolean))];
    const events = state.db.events.filter((e) => e.projectId === p.id);
    const unread = unreadInfo(p.id);
    const nNotes = notesCount(p.id);
    const tabs = [
      ['plan', 'Stappenplan'],
      ['overzicht', 'Cijfers'],
      ['uren', `Uren <span class="count">${s.entries.length}</span>`],
      ['taken', `Taken${(() => { const n = projectTasks(p.id).filter((t) => !t.done).length; return n ? ` <span class="count">${n}</span>` : ''; })()}`],
      ['notities', `Notities${nNotes ? ` <span class="count">${nNotes}</span>` : ''}`],
      ['chat', `Chat${unread.count ? ` <span class="count unread${unread.mention ? ' mention' : ''}" title="${unread.count} ongelezen">${unread.mention ? '@ ' : ''}${unread.count}</span>` : ''}`],
      ['activiteit', 'Activiteit'],
    ];
    return `
      <section class="card project-head" style="--c:${esc(p.color)}">
        <div class="ph-main">
          <div class="ph-meta">${p.code ? `<span class="code">${esc(p.code)}</span>` : ''}${statusBadge(p.status)}${healthBadge(s.health)}${p.archived ? '<span class="badge">Archief</span>' : ''}</div>
          <h2 class="ph-title">${projectDot(p.color)}${esc(p.name)}</h2>
          ${p.client ? `<div class="ph-client">${esc(p.client)}</div>` : ''}
          ${p.description ? `<p class="ph-desc">${esc(p.description)}</p>` : ''}
          <div class="ph-team"><span class="muted small">Projectleider</span>${p.owner ? `<span class="person">${avatar(p.owner, { size: 24 })}<span>${esc(personName(p.owner))}</span></span>` : '—'}<span class="muted small">Team</span><span class="avatars">${team.map((l) => avatar(l, { size: 26 })).join('')}</span></div>
        </div>
        <div class="ph-actions">
          ${p.status !== 'afgerond' && !p.archived ? (running ? `<button class="btn btn-stop" data-action="timer:stop">${icon('stop')}Stop timer</button>` : `<button class="btn btn-gold" data-action="timer:start" data-project="${esc(p.id)}">${icon('play')}Start timer</button>`) : ''}
          <button class="btn btn-ghost" data-action="entry:new" data-project="${esc(p.id)}">${icon('plus')}Uren toevoegen</button>
          <div class="row gap-s">
            <button class="btn btn-ghost btn-sm" data-action="project:edit" data-id="${esc(p.id)}">${icon('edit')}Bewerken</button>
            <button class="btn btn-ghost btn-sm" data-action="project:print" data-id="${esc(p.id)}">${icon('printer')}Rapport</button>
          </div>
        </div>
      </section>
      <nav class="tabs">${tabs.map(([k, l]) => `<button class="${view.tab === k ? 'active' : ''}" data-action="project:tab" data-tab="${k}">${l}</button>`).join('')}</nav>
      ${view.tab === 'plan' ? stepsTab(p) : view.tab === 'overzicht' ? kpis(p, s) + (p.archived || p.status === 'afgerond' && !p.estimate ? '' : estimateCard(p)) + overview(p, s) : view.tab === 'uren' ? hoursTab(p, s) : view.tab === 'taken' ? projectTasksTab(p) : view.tab === 'notities' ? notesTab(p) : view.tab === 'chat' ? chatTab(p) : `<section class="card">${cardHead('Activiteit op dit project')}${activityList(events.slice(0, 200))}</section>`}`;
  },
  mount(root, id) {
    setPollFast(view.tab === 'chat' && !!projectById(id));
    if (view.scrollToTabs) {
      view.scrollToTabs = false;
      const tabs = root.querySelector('nav.tabs');
      if (tabs) window.scrollTo({ top: Math.max(0, tabs.getBoundingClientRect().top + window.scrollY - 80) });
    }
    if (view.tab === 'chat') mountChat(root, id);
  },
  /** Gedeeltelijk bijwerken als iemand aan het typen is (alleen de chat), zodat de invoer niet verdwijnt. */
  update(root, id) {
    if (view.tab !== 'chat') return false;
    const ok = updateChat(root, id);
    refreshChatTab(id);
    return ok;
  },
  openTab(id, tab) { lastId = id; view.tab = tab; view.scrollToTabs = true; },
  currentChat() { return view.tab === 'chat' ? lastId : null; },
  actions: {
    'project:tab': (el) => { view.tab = el.dataset.tab; view.scrollToTabs = true; rerender(); },
    ...noteActions,
    ...chatActions,
    'project:edit': (el) => openProjectModal(projectById(el.dataset.id)),
    'project:filter-user': (el) => { view.user = el.value; rerender(); },
    'project:filter-range': (el) => { view.range = el.value; rerender(); },
    'project:csv': (el) => {
      const p = projectById(el.dataset.id);
      const list = filterEntries({ entries: projectEntries(p.id), users: view.user ? [view.user] : null, from: rangeFrom(view.range) });
      exportEntriesCSV(list, `uren-${(p.code || p.name).replace(/[^\w-]+/g, '-').toLowerCase()}`);
    },
    'milestone:toggle': async (el) => {
      if (!guardWrite()) return;
      try { await save(ops.toggleMilestone(el.dataset.project, el.dataset.id)); } catch (e) { toast(e.message, 'error'); }
    },
    'project:print': (el) => printProject(projectById(el.dataset.id)),
  },
};

/** Ongelezen-teller op het tabblad Chat bijwerken (zonder alles opnieuw te tekenen). */
function refreshChatTab(id) {
  const tab = document.querySelector('#main .tabs [data-tab="chat"]');
  if (!tab) return;
  const u = unreadInfo(id);
  tab.innerHTML = `Chat${u.count ? ` <span class="count unread${u.mention ? ' mention' : ''}" title="${u.count} ongelezen">${u.mention ? '@ ' : ''}${u.count}</span>` : ''}`;
}
window.addEventListener('pp:read', (e) => { if (lastId === e.detail?.pid) refreshChatTab(lastId); });

export function printProject(p) {
  const s = projectStats(p);
  const perPerson = totalsBy(s.entries, (e) => e.user);
  const perPhase = (p.phases || []).map((ph) => ({ ph, st: phaseStats(p, ph) }));
  const perMonth = totalsBy(s.entries, (e) => e.start.slice(0, 7)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const body = `
    <table class="ptable kv">
      <tr><th>Opdrachtgever</th><td>${esc(p.client || '—')}</td><th>Status</th><td>${esc(PROJECT_STATUS[p.status]?.label || p.status)} · ${esc(s.healthInfo.label)}</td></tr>
      <tr><th>Projectleider</th><td>${esc(personName(p.owner))}</td><th>Looptijd</th><td>${s.start ? esc(fmtDate(s.start)) : '?'} – ${s.end ? esc(fmtDate(s.end)) : '?'}</td></tr>
      <tr><th>Urenbudget</th><td>${s.budget ? `${fmtHours(s.budget)} u` : '—'}</td><th>Geschreven</th><td>${fmtHours(s.spent)} u${s.budget ? ` (${fmtNum(Math.round(s.budgetPct * 100))}%)` : ''}</td></tr>
      <tr><th>Tempo (4 wkn)</th><td>${fmtHours(s.burnPerWeek)} u/week</td><th>Prognose klaar</th><td>${s.forecastEnd ? esc(fmtDate(s.forecastEnd)) : '—'}</td></tr>
    </table>
    ${p.description ? `<p>${esc(p.description)}</p>` : ''}
    <p class="note">${forecastText(p, s)}</p>
    ${perPhase.length ? `<h2>Fasering</h2><table class="ptable"><tr><th>Fase</th><th>Periode</th><th class="num">Budget</th><th class="num">Geschreven</th><th class="num">%</th><th class="num">Stappen af</th></tr>${perPhase.map(({ ph, st }) => `<tr><td>${esc(ph.name)}</td><td>${st.start ? esc(fmtDateShort(st.start)) : '?'} – ${st.end ? esc(fmtDateShort(st.end)) : '?'}</td><td class="num">${st.budget ? fmtHours(st.budget) : '—'}</td><td class="num">${fmtHours(st.spent)}</td><td class="num">${st.pct != null ? `${fmtNum(Math.round(st.pct * 100))}%` : '—'}</td><td class="num">${(() => { const w = phaseWork(p, ph); return ph.doneAt ? 'fase afgerond' : w.steps.length ? `${w.steps.length - w.open.length} van ${w.steps.length}` : '—'; })()}</td></tr>`).join('')}</table>` : ''}
    ${(p.milestones || []).length ? `<h2>Mijlpalen</h2><table class="ptable"><tr><th>Mijlpaal</th><th>Datum</th><th>Status</th></tr>${p.milestones.map((m) => `<tr><td>${esc(m.name)}</td><td>${m.date ? esc(fmtDate(m.date)) : '—'}</td><td>${m.done ? '✓ behaald' : 'open'}</td></tr>`).join('')}</table>` : ''}
    <div class="pcols">
      <div><h2>Uren per persoon</h2><table class="ptable"><tr><th>Medewerker</th><th class="num">Uren</th></tr>${perPerson.map(([l, v]) => `<tr><td>${esc(personName(l))} <span class="muted">@${esc(l)}</span></td><td class="num">${fmtHours(v)}</td></tr>`).join('')}<tr class="total"><td>Totaal</td><td class="num">${fmtHours(s.spent)}</td></tr></table></div>
      <div><h2>Uren per maand</h2><table class="ptable"><tr><th>Maand</th><th class="num">Uren</th></tr>${perMonth.map(([m, v]) => `<tr><td>${esc(fmtDate(`${m}-01T00:00:00`, { month: 'long', year: 'numeric' }))}</td><td class="num">${fmtHours(v)}</td></tr>`).join('')}</table></div>
    </div>
    ${projectNotes(p.id).filter((n) => n.pinned).map((n) => `<h2>Notitie: ${esc(n.title)}</h2><div class="rich">${richText(n.body)}</div>`).join('')}
    <h2>Laatste registraties</h2>
    <table class="ptable"><tr><th>Datum</th><th>Wie</th><th class="num">Duur</th><th>Omschrijving</th></tr>${s.entries.slice(0, 40).map((e) => `<tr><td>${esc(fmtDate(e.start, { day: 'numeric', month: 'short' }))}</td><td>${esc(personName(e.user))}</td><td class="num">${esc(fmtDuration(e.minutes))}</td><td>${esc(e.description)}</td></tr>`).join('')}</table>`;
  printReport({ title: `Projectrapport: ${p.name}`, subtitle: esc([p.code, p.client].filter(Boolean).join(' · ')), bodyHtml: body });
}
