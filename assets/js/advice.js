// Advies: kijkt per project wat er speelt, legt het uit in gewone taal en geeft er een oplossing bij.
// De knoppen (act) worden afgehandeld in views/advice.js.

import {
  state, me, projectTasks, personName, openAgenda,
} from './store.js';
import { projectStats, phaseWork } from './stats.js';
import { workload } from './plan.js';
import {
  addDays, dateKey, daysBetween, fmtDateShort, fmtHours, fmtNum, isoWeek, plural, startOfDay,
} from './util.js';

export const span = (days) => { const d = Math.abs(Math.round(days)); return d < 11 ? plural(d, 'dag', 'dagen') : plural(Math.round(d / 7), 'week', 'weken'); };
export const hrs = (min) => `${fmtHours(Math.round(min / 60) * 60)} u`;
const pct = (x) => `${fmtNum(Math.round((x || 0) * 100))}%`;

/** Is er een bruikbaar stappenplan? */
export const hasSteps = (p) => projectTasks(p.id).some((t) => t.phaseId && (p.phases || []).some((ph) => ph.id === t.phaseId));

/** De fase waar nu aan gewerkt wordt: de eerste gestarte fase met open stappen, anders de fase volgens de datum. */
export function currentPhase(p) {
  const open = (p.phases || []).filter((ph) => !ph.doneAt).sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'));
  const today = dateKey(new Date());
  return open.find((ph) => (ph.start || '') <= today && phaseWork(p, ph).open.length)
    || open.find((ph) => ph.start <= today && ph.end >= today) || open[0] || null;
}

export const lastCheckin = (p) => (p.checkins || [])[(p.checkins || []).length - 1] || null;
export const MOODS = {
  goed: { label: 'Loopt goed', tone: 'good', icon: 'check' },
  letop: { label: 'Let op', tone: 'warning', icon: 'alert' },
  vast: { label: 'Loopt vast', tone: 'critical', icon: 'x' },
};

/** Eén regel oordeel plus uitleg over hoe het project ervoor staat. */
export function statusLine(p, s = projectStats(p)) {
  const f = (d) => fmtDateShort(d);
  if (p.status === 'afgerond') return { tone: 'done', title: 'Afgerond', text: `${hrs(s.spent)} geschreven${s.budget ? ` van de ${hrs(s.budget)} die begroot waren` : ''}.` };
  if (p.status === 'idee') return { tone: 'neutral', title: 'Nog een idee', text: 'Wil je ermee aan de slag? Laat de app er een plan van maken.' };
  if (p.status === 'onhold') return { tone: 'neutral', title: 'Staat stil', text: 'Zet het project weer op actief als jullie verdergaan. Daarna kun je de planning in één keer opschuiven.' };
  const work = s.work.known;
  const time = s.timePct != null ? `${pct(s.timePct)} van de tijd is voorbij` : '';
  if (s.health === 'late') return { tone: 'critical', title: `Deadline is ${span(s.daysLeft)} geleden verstreken`, text: work ? `${pct(s.work.pct)} van het werk is af. Kies een nieuwe datum, of rond het project af.` : 'Is het klaar? Rond het dan af. Anders kies je een nieuwe datum.' };
  if (!s.end && !s.budget) return { tone: 'neutral', title: 'Nog geen planning', text: 'Zonder uren en einddatum kan de app niets uitrekenen.' };
  if (s.health === 'planned' || p.status === 'gepland') return { tone: 'neutral', title: s.start && s.start > startOfDay(new Date()) ? `Start op ${f(s.start)}` : 'Staat klaar om te starten', text: s.end ? `Klaar volgens plan op ${f(s.end)}.` : '' };
  if (s.health === 'slow') {
    const need = s.neededPerWeek != null && s.neededPerWeek > 0 ? `, nodig is ± ${hrs(s.neededPerWeek)}` : '';
    const left = s.fc ? s.fc.workLeft : s.remaining;
    return { tone: 'warning', title: `Loopt ± ${span(daysBetween(s.end, s.forecastEnd))} uit`, text: `Er is nog ± ${hrs(left)} werk. Het tempo is nu ± ${hrs(s.fc ? s.fc.pace : s.burnPerWeek)} per week${need}. Zo wordt het ${f(s.forecastEnd)} in plaats van ${f(s.end)}.` };
  }
  if (s.health === 'burn' || s.health === 'over') {
    const exp = s.fc?.expectedTotal ?? Math.max(s.projectedAtDeadline || 0, s.spent);
    const why = s.fc ? `${pct(s.work.pct)} van het werk is af, en ${pct(s.budgetPct)} van de uren is gebruikt.` : `${pct(s.budgetPct)} van de uren is gebruikt, terwijl ${s.timePct != null ? `${pct(s.timePct)} van de tijd voorbij is` : 'het werk nog niet af is'}.`;
    return { tone: s.health === 'over' ? 'critical' : 'warning', title: s.health === 'over' ? `${hrs(s.spent - s.budget)} over het budget` : 'Kost meer uren dan gepland', text: `${why}${exp > s.budget ? ` Verwacht totaal: ± ${hrs(exp)}, begroot is ${hrs(s.budget)}.` : ''}` };
  }
  if (s.health === 'idle') return { tone: 'warning', title: 'Ligt stil', text: `Al ${s.lastActivity ? span(daysBetween(s.lastActivity, new Date())) : 'een tijd'} geen uren geschreven en geen stap afgevinkt.` };
  if (s.fc?.early) return { tone: 'good', title: 'Net begonnen', text: `${pct(s.work.pct)} van het werk is af. Na twee weken kan de app voorspellen of jullie de deadline halen.` };
  if (work) {
    const slack = s.forecastEnd && s.end ? daysBetween(s.forecastEnd, s.end) : null;
    const end = s.forecastEnd ? ` Verwacht klaar rond ${f(s.forecastEnd)}${slack > 1 ? `, ${span(slack)} vóór de deadline` : slack < -1 ? `, ${span(slack)} na de deadline` : ', precies op tijd'}.` : '';
    return { tone: 'good', title: 'Op schema', text: `${pct(s.work.pct)} van het werk is af${time ? ` en ${time}` : ''}.${end}` };
  }
  if (s.health === 'none') return { tone: 'neutral', title: 'Planning is niet compleet', text: !s.end ? 'Er is nog geen einddatum.' : 'Er zijn nog geen uren begroot.' };
  return { tone: 'good', title: 'Uren liggen op schema', text: `${s.budgetPct != null ? `${pct(s.budgetPct)} van de uren is gebruikt` : ''}${time ? `${s.budgetPct != null ? ' en ' : ''}${time}` : ''}. Zonder stappenplan kan de app niet zien hoeveel werk er af is.` };
}

const onAgenda = (p, key) => openAgenda().some((a) => a.projectId === p.id && a.title === key);
const agendaBtn = (p, title, detail) => (onAgenda(p, title) ? { act: null, label: 'Staat op de agenda', icon: 'check' } : { act: 'advice:agenda', label: 'Op agenda overleg', icon: 'meeting', data: { title, detail } });

/** Alle adviezen voor één project, belangrijkste eerst. */
export function projectAdvice(p, now = new Date()) {
  if (p.archived || !['actief', 'gepland'].includes(p.status)) return [];
  const s = projectStats(p, now);
  const today = startOfDay(now);
  const tk = dateKey(today);
  const out = [];
  const add = (rule, rank, tone, title, why, actions) => out.push({ key: `${p.id}:${rule}`, rule, rank, projectId: p.id, tone, title, why, actions });
  const phases = p.phases || [];
  const steps = hasSteps(p);
  const undone = phases.filter((ph) => !ph.doneAt).map((ph) => ({ ph, w: phaseWork(p, ph) }));
  const line = statusLine(p, s);

  // 1. Geen (compleet) plan
  if (!phases.length || !p.endDate) {
    add('plan', 1, 'warning', 'Er is nog geen planning', 'Laat de app fasen, stappen, datums en uren voorstellen. Jij hoeft het alleen na te kijken.', [{ act: 'plan:make', label: 'Maak planning', icon: 'gantt', primary: true }]);
    return out;
  }
  if (p.status === 'gepland') {
    if (s.start && s.start <= today) add('start', 1, 'warning', `Zou starten op ${fmtDateShort(s.start)}`, 'Is het team begonnen? Zet het project dan op actief. Anders schuif je de planning op.', [{ act: 'project:set-status', label: 'We zijn begonnen', icon: 'play', primary: true, data: { status: 'actief' } }, { act: 'replan:open', label: 'Opschuiven', icon: 'calendar' }]);
    if (!steps) add('steps', 4, 'info', 'Nog geen stappen per fase', 'De fasen staan klaar. De app kan er stappen met datums en namen bij zetten.', [{ act: 'plan:make', label: 'Maak stappenplan', icon: 'tasks', primary: true }]);
    return out;
  }

  // 2. Alles af?
  if (!undone.length) {
    add('finish', 0, 'good', 'Alle fasen zijn klaar', 'Zet het project op afgerond. De uren blijven bewaard en helpen bij de schatting van een volgend project.', [{ act: 'project:set-status', label: 'Project afronden', icon: 'check', primary: true, data: { status: 'afgerond' } }]);
    return out;
  }

  // 3. Fase klaar? (alle stappen af, of de datum is voorbij en er staan geen stappen in)
  const ready = undone.filter(({ w }) => w.steps.length && !w.open.length);
  const passed = undone.filter(({ ph, w }) => !w.steps.length && ph.end && ph.end < tk);
  if (ready.length) {
    const names = ready.map((x) => x.ph.name).join(', ');
    add('phase-ready', 1, 'good', `Fase ${names} lijkt klaar`, 'Alle stappen zijn afgevinkt. Rond de fase af, dan telt hij volledig mee.', [{ act: 'phase:done', label: 'Fase afronden', icon: 'check', primary: true, data: { phases: ready.map((x) => x.ph.id).join(',') } }]);
  } else if (passed.length && steps) {
    const names = passed.map((x) => x.ph.name).join(', ');
    add('phase-passed', 2, 'info', `${passed.length === 1 ? 'Is de fase' : 'Zijn de fasen'} ${names} klaar?`, 'De einddatum is voorbij.', [{ act: 'phase:done', label: 'Ja, afronden', icon: 'check', primary: true, data: { phases: passed.map((x) => x.ph.id).join(',') } }, { act: 'replan:open', label: 'Nee, herplannen', icon: 'calendar' }]);
  }

  if (!steps) add('steps', 3, 'info', 'Nog geen stappenplan', 'Met stappen rekent de app uit hoeveel werk er af is, en weet iedereen wat er moet gebeuren.', [{ act: 'plan:make', label: 'Maak stappenplan', icon: 'tasks', primary: true }]);

  // 4. Planning klopt niet meer → één advies: herplannen
  const overdue = undone.filter(({ ph, w }) => w.open.length && ph.end && ph.end < tk);
  const lateSteps = projectTasks(p.id).filter((t) => !t.done && t.due && t.due < tk);
  const lateMs = (p.milestones || []).filter((m) => !m.done && m.date && m.date < tk);
  let covered = false;
  const agendaDetail = `${line.title}. ${line.text}`;
  if (s.health === 'late') {
    covered = true;
    add('late', 0, 'critical', line.title, line.text, [{ act: 'replan:open', label: 'Nieuwe datum kiezen', icon: 'calendar', primary: true }, { act: 'project:set-status', label: 'Het is klaar', icon: 'check', data: { status: 'afgerond' } }]);
  } else if (s.health === 'slow') {
    covered = true;
    add('slow', 1, 'warning', line.title, line.text, [{ act: 'replan:open', label: 'Bekijk oplossingen', icon: 'calendar', primary: true }, agendaBtn(p, `${p.name} loopt uit: wat doen we?`, agendaDetail)]);
  } else if (overdue.length) {
    covered = true;
    const { ph, w } = overdue[0];
    add('phase-late', 1, 'warning', `Fase ${ph.name} had klaar moeten zijn`, `De datum was ${fmtDateShort(ph.end)} en er ${w.open.length === 1 ? 'staat nog 1 stap' : `staan nog ${w.open.length} stappen`} open. Schuif de rest van de planning mee, dan klopt alles weer.`, [{ act: 'replan:open', label: 'Planning bijwerken', icon: 'calendar', primary: true }, { act: 'weekcheck:open', label: 'Stappen afvinken', icon: 'tasks' }]);
  }

  // 5. Uren lopen uit de pas
  const overBudget = ['over', 'burn'].includes(s.health) || (s.fc?.expectedTotal && !s.fc.early && s.budget && s.fc.expectedTotal > s.budget * 1.1);
  if (overBudget) {
    const own = ['over', 'burn'].includes(s.health);
    const exp = s.fc?.expectedTotal;
    add('budget', own ? 1 : 3, s.health === 'over' ? 'critical' : 'warning', own ? line.title : 'Kost ook meer uren dan gepland', own ? line.text : `Verwacht totaal: ± ${hrs(exp)}, begroot is ${hrs(s.budget)}.`, [{ act: 'budget:open', label: 'Bekijk oplossingen', icon: 'clock', primary: true }, agendaBtn(p, `${p.name}: uren passen niet in het budget`, agendaDetail)]);
  }

  // 6. Vastgelopen volgens de weekcheck
  const c = lastCheckin(p);
  if (c && c.mood === 'vast' && daysBetween(c.at, today) <= 10) add('stuck', 1, 'critical', `${personName(c.by)} meldt: loopt vast`, c.note ? `“${c.note}”` : 'Vraag wat er nodig is om verder te kunnen.', [agendaBtn(p, `${p.name} loopt vast`, c.note || '')]);

  // 7. Losse dingen
  if (lateSteps.length && !covered) {
    const per = new Map();
    for (const t of lateSteps) per.set(t.assignee, (per.get(t.assignee) || 0) + 1);
    const who = [...per].map(([l, n]) => `${l === me() ? 'jij' : personName(l)} (${n})`).join(', ');
    add('tasks-late', 2, 'warning', `${plural(lateSteps.length, 'taak is', 'taken zijn')} te laat`, `Van: ${who}. Al gedaan? Vink ze af. Anders kiest de app nieuwe datums.`, [{ act: 'weekcheck:open', label: 'Langslopen', icon: 'tasks', primary: true }, { act: 'tasks:reschedule', label: 'Nieuwe datums', icon: 'calendar' }]);
  }
  if (lateMs.length && !covered) add('ms-late', 2, 'warning', `Mijlpaal “${lateMs[0].name}” is voorbij`, `De datum was ${fmtDateShort(lateMs[0].date)}. Is het gehaald?`, [{ act: 'milestone:toggle', label: 'Ja, gehaald', icon: 'check', primary: true, data: { id: lateMs[0].id } }, { act: 'replan:open', label: 'Nog niet, herplannen', icon: 'calendar' }]);
  if (s.health === 'idle') add('idle', 2, 'warning', line.title, `${line.text} Even niet mee bezig? Zet het op on hold, dan vraagt de app er niet meer om.`, [{ act: 'weekcheck:open', label: 'Bijwerken', icon: 'tasks', primary: true }, { act: 'project:set-status', label: 'On hold zetten', icon: 'pause', data: { status: 'onhold' } }]);
  const undated = projectTasks(p.id).filter((t) => !t.done && !t.due);
  if (undated.length) add('undated', 5, 'info', `${plural(undated.length, 'taak heeft', 'taken hebben')} geen datum`, 'Zonder datum komen ze bij niemand bovenaan te staan.', [{ act: 'tasks:date', label: 'Plan ze in', icon: 'calendar', primary: true }]);

  return out.sort((a, b) => a.rank - b.rank);
}

/** Projecten waar ik voor verantwoordelijk ben; ben ik nergens projectleider, dan die waar ik in zit. */
export function myProjects() {
  const live = state.db.projects.filter((p) => !p.archived && ['actief', 'gepland'].includes(p.status));
  const own = live.filter((p) => p.owner === me());
  return own.length ? own : live.filter((p) => (p.members || []).includes(me()));
}

/** Wie heeft de komende twee weken te veel werk? */
export function teamAdvice(now = new Date()) {
  const wl = workload({ from: now, weeks: 3 });
  const out = [];
  for (const [login] of wl.load) {
    const cap = wl.capacity(login);
    const load = wl.loadOf(login);
    for (let i = wl.workdays[0] >= 3 ? 0 : 1; i < 3; i++) {
      if (cap[i] > 0 && load[i] > cap[i] * 1.1 && load[i] - cap[i] > 120) {
        out.push({ key: `team:${login}:${dateKey(wl.weekStarts[i])}`, rule: 'overload', rank: 2, projectId: null, tone: 'warning', title: `${login === me() ? 'Jij hebt' : `${personName(login)} heeft`} te veel werk in week ${isoWeek(wl.weekStarts[i])}`, why: `Er staat ± ${hrs(load[i])} gepland en er is ± ${hrs(cap[i])} beschikbaar. Verdeel taken of schuif iets op.`, actions: [{ act: 'planning:open', label: 'Bekijk drukte', icon: 'users', primary: true }] });
        break;
      }
    }
  }
  return out;
}

/* ---------- "Niet nu": een week verbergen, alleen in deze browser ---------- */
const LATER_KEY = 'pp:advice-later';
function later() { try { return JSON.parse(localStorage.getItem(LATER_KEY)) || {}; } catch { return {}; } }
export const isSnoozed = (key) => (later()[key] || '') > dateKey(new Date());
export function snooze(key, days = 7) {
  const tk = dateKey(new Date());
  const all = Object.fromEntries(Object.entries(later()).filter(([, v]) => v > tk));
  if (days) all[key] = dateKey(addDays(new Date(), days)); else delete all[key];
  try { localStorage.setItem(LATER_KEY, JSON.stringify(all)); } catch { /* */ }
}

/** Advies over meerdere projecten: per project het belangrijkste, plus hoeveel er nog achter zit. */
export function allAdvice({ mine = true, now = new Date() } = {}) {
  const list = mine ? myProjects() : state.db.projects.filter((p) => !p.archived && ['actief', 'gepland'].includes(p.status));
  const out = [];
  for (const p of list) {
    const items = projectAdvice(p, now).filter((a) => !isSnoozed(a.key));
    if (items.length) out.push({ ...items[0], more: items.length - 1 });
  }
  const toneRank = { critical: 0, warning: 1, good: 2, info: 3 };
  out.push(...teamAdvice(now).filter((a) => !isSnoozed(a.key) && (!mine || a.key.startsWith(`team:${me()}:`) || list.some((p) => (p.members || []).includes(a.key.split(':')[1])))));
  return out.sort((a, b) => toneRank[a.tone] - toneRank[b.tone] || a.rank - b.rank);
}

/* ---------- Weekcheck: wanneer weer? ---------- */
export function checkinDue(p, now = new Date()) {
  if (p.status !== 'actief' || p.archived) return false;
  const c = lastCheckin(p);
  if (c) return daysBetween(c.at, now) >= 6;
  const begin = p.startDate || (p.createdAt || '').slice(0, 10); // net begonnen: nog niets te melden
  return !begin || daysBetween(begin, now) >= 4;
}
export const dueCheckins = () => myProjects().filter((p) => checkinDue(p));
