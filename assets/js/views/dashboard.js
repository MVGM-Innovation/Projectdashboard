// Dashboard: totaaloverzicht van uren, projecten, wie waaraan werkt en recente activiteit.

import { state, me, personName, sortedProjects, openMeeting } from '../store.js';
import { esc, sum, startOfWeek, addDays, fmtHours, fmtNum, startOfMonth, fmtMonth, fmtTime } from '../util.js';
import { icon, avatar } from '../ui.js';
import { chart, hbars } from '../charts.js';
import { filterEntries, weeklyByProject, projectStats, totalsBy } from '../stats.js';
import {
  timerCard, timerCardActions, liveList, activityList, projectHealthTable, kpi, cardHead, tableToggleBtn, weeklyTable,
} from './components.js';
import { myTasksCard } from './tasks.js';
import { adviceCard } from './advice.js';

export default {
  title: 'Dashboard',
  render() {
    const now = new Date();
    const wk = startOfWeek(now);
    const thisWeek = filterEntries({ from: wk, to: now });
    const lastWeek = filterEntries({ from: addDays(wk, -7), to: addDays(wk, -1) });
    const myWeek = thisWeek.filter((e) => e.user === me());
    const teamMin = sum(thisWeek, (e) => e.minutes);
    const lastMin = sum(lastWeek, (e) => e.minutes);
    // eerlijk vergelijken: vorige week t/m dezelfde weekdag
    const weekAgo = new Date(now.getTime() - 7 * 86400000);
    const lastSamePeriod = sum(lastWeek.filter((e) => new Date(e.start) <= weekAgo), (e) => e.minutes);
    const delta = lastSamePeriod ? (teamMin - lastSamePeriod) / lastSamePeriod : null;
    const active = sortedProjects().filter((p) => p.status === 'actief');
    const stats = active.map((p) => ({ p, s: projectStats(p, now) }));
    const attention = stats.filter((x) => ['warning', 'critical'].includes(x.s.healthInfo.tone));
    const weekHours = +state.db.settings.weekHours || 0;
    const myMin = sum(myWeek, (e) => e.minutes);

    const weekly = weeklyByProject(state.db.entries, { weeks: 12, now });
    const monthStart = startOfMonth(now);
    const monthEntries = filterEntries({ from: monthStart, to: now });
    const perPerson = totalsBy(monthEntries, (e) => e.user).map(([login, v]) => ({
      labelHtml: `${avatar(login, { size: 22 })}<span>${esc(personName(login))}</span>`, value: v, color: '#015b75',
      tip: `<b>${esc(personName(login))}</b><br>${fmtHours(v)} uur in ${esc(fmtMonth(now))}`,
    }));
    const healthList = sortedProjects().filter((p) => p.status === 'actief' || p.status === 'gepland' || p.status === 'onhold');

    const om = openMeeting();
    return `
      ${om ? `<a class="live-strip" href="#/overleg/${esc(om.id)}"><span class="live-dot"></span><span><b>${esc(om.title)}</b> is bezig · gestart om ${esc(fmtTime(om.startedAt))} door ${esc(personName(om.createdBy))}</span><span class="btn btn-gold btn-sm">${icon('play')}Deelnemen</span></a>` : ''}
      <section class="grid grid-main">
        ${adviceCard()}
        ${myTasksCard()}
      </section>

      <section class="kpis">
        ${kpi({ label: 'Mijn uren deze week', value: fmtHours(myMin), unit: 'u', icon: 'clock', sub: weekHours ? `<div class="mini-progress"><span style="width:${Math.min(100, (myMin / 60 / weekHours) * 100)}%"></span></div><span>${fmtNum(Math.round((myMin / 60 / weekHours) * 100))}% van ${weekHours} u</span>` : '' })}
        ${kpi({ label: 'Team deze week', value: fmtHours(teamMin), unit: 'u', icon: 'users', sub: delta == null ? `vorige week ${fmtHours(lastMin)} u` : `<span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '▲' : '▼'} ${fmtNum(Math.abs(Math.round(delta * 100)))}%</span> t.o.v. zelfde moment vorige week` })}
        ${kpi({ label: 'Actieve projecten', value: fmtNum(active.length), icon: 'folder', sub: `${fmtNum(sortedProjects().filter((p) => p.status === 'gepland').length)} gepland · ${fmtNum(sortedProjects().filter((p) => p.status === 'onhold').length)} on hold` })}
        ${kpi({ label: 'Aandacht nodig', value: fmtNum(attention.length), icon: 'alert', tone: attention.length ? 'warning' : '', sub: attention.length ? attention.slice(0, 3).map((x) => esc(x.p.name)).join(', ') + (attention.length > 3 ? '…' : '') : 'Alle actieve projecten op schema' })}
      </section>

      <section class="grid grid-main">
        ${timerCard()}
        <div class="card">
          ${cardHead('Nu bezig', `<span class="count">${Object.keys(state.db.live).length}</span>`, 'Live timers van het team')}
          ${liveList()}
        </div>
      </section>

      <section class="grid grid-main">
        <div class="card">
          ${cardHead('Uren per week', tableToggleBtn(), 'Hele team, laatste 12 weken, per project')}
          ${chart({ type: 'stacked', height: 260, title: 'Uren per week per project', categories: weekly.categories, categoryTitles: weekly.categoryTitles, series: weekly.series, table: () => weeklyTable(weekly) })}
        </div>
        <div class="card">
          ${cardHead('Uren per persoon', `<a class="btn btn-ghost btn-sm" href="#/rapportages">${icon('report')}Rapport</a>`, esc(fmtMonth(now)))}
          ${hbars(perPerson)}
        </div>
      </section>

      <section class="grid grid-main">
        <div class="card">
          ${cardHead('Projectstatus', `<a class="btn btn-ghost btn-sm" href="#/planning">${icon('gantt')}Planning</a>`, 'Balk = verbruikt budget · streepje = verstreken doorlooptijd')}
          ${projectHealthTable(healthList, { now })}
        </div>
        <div class="card">
          ${cardHead('Recente activiteit', `<a class="btn btn-ghost btn-sm" href="#/activiteit">Alles</a>`)}
          ${activityList(state.db.events.slice(0, 7))}
        </div>
      </section>`;
  },
  actions: { ...timerCardActions },
};
