// Rekent keuzes door: wat kan er gebeuren, wat levert het op, en hoe groot is de kans dat het lukt?
// Gebruikt in het overleg en in het venster "Oplossingen". Alleen berekeningen; er wordt hier niets opgeslagen.

import { state, projectTasks, personName } from './store.js';
import { projectStats, stepHours, phaseWork } from './stats.js';
import {
  replan, freeHours, plannedWork, minutesWithin, workload, capacityOf, planSettings,
} from './plan.js';
import { projectAdvice, statusLine, hrs, span } from './advice.js';
import {
  remainingDist, dateChance, budgetChance, weeksFor, roundUp, newProjectParts, estimate, spreadOf, DEFAULT_ANSWERS,
} from './estimate.js';
import { guessTemplate, phaseKind } from './templates.js';
import {
  addWorkdays, fridayOnOrAfter, nextWorkday, workdaysBetween,
} from './calendar.js';
import {
  addDays, clamp, dateKey, daysBetween, fmtDateShort, parseDateKey, startOfDay, sum,
} from './util.js';

const WEEK = 7 * 86400000;
const TARGET = 0.8; // we mikken op 80% kans
const names = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} en ${l[l.length - 1]}`);
const teamOf = (p) => [...new Set([p.owner, ...(p.members || [])].filter(Boolean))];

/** Verdeelt minuten per week over mensen, naar rato van hun vrije tijd. */
function splitOver(minutes, free) {
  const all = sum([...free.values()]);
  if (!all) return [];
  return [...free].map(([login, h]) => ({ login, minutes: (minutes * h) / all })).filter((x) => x.minutes >= 30).sort((a, b) => b.minutes - a.minutes);
}

/* ---------- Welke stappen kunnen eruit? ---------- */
const ESSENTIAL = /goedkeur|akkoord|besluit|laten zien|test|live|privacy|avg|contract|overdrag/i;
export function optionalSteps(p) {
  const list = [];
  (p.phases || []).forEach((ph, i) => {
    if (ph.doneAt) return;
    const kind = ph.kind || phaseKind(ph.name, i, p.phases.length);
    const { steps, open, total } = phaseWork(p, ph);
    // Een stap telt mee voor zijn deel van de uren van de fase (meestal gelijk aan zijn eigen schatting)
    const scale = +ph.budgetHours && total ? +ph.budgetHours / total : 1;
    // Er moet minstens één stap in de fase overblijven, anders weet de app niet meer wat er te doen is
    const keep = steps.length === open.length ? open.slice().sort((a, b) => stepHours(a, steps) - stepHours(b, steps))[0] : null;
    for (const t of open) list.push({ t, ph, hours: stepHours(t, steps) * scale, optional: t !== keep && ['bouwen', 'ontwerp'].includes(kind) && t.priority !== 'hoog' && !ESSENTIAL.test(t.title) });
  });
  return list;
}
/** Kleinste combinatie van stappen die samen minstens `need` uur is. */
export function pickSteps(list, need) {
  const items = list.filter((x) => x.optional && x.hours > 0).sort((a, b) => b.hours - a.hours).slice(0, 24);
  const total = sum(items, (x) => x.hours);
  if (total < need) return { picked: items, hours: total, enough: false };
  const cap = Math.round(total * 2);
  const best = new Array(cap + 1).fill(null);
  best[0] = [];
  for (const it of items) {
    const w = Math.floor(it.hours * 2); // naar beneden, zodat de som nooit te hoog wordt ingeschat
    for (let k = cap; k >= w; k--) if (best[k - w] && (!best[k] || best[k].length > best[k - w].length + 1)) best[k] = [...best[k - w], it];
  }
  for (let k = Math.max(0, Math.ceil(need * 2)); k <= cap; k++) if (best[k]) return { picked: best[k], hours: sum(best[k], (x) => x.hours), enough: true };
  return { picked: items, hours: total, enough: true };
}

/** Hoeveel werk (minuten) blijft er over als `hours` uur aan open stappen vervalt? */
export function leftWithout(s, hours) {
  if (!s.fc) return Math.max(0, s.remaining - hours * 60);
  const planned = Math.max(s.work.doneMinutes, s.work.plannedMinutes - hours * 60);
  const pct = planned ? s.work.doneMinutes / planned : 1;
  return (planned - s.work.doneMinutes) * (1 + clamp(pct / 0.3, 0, 1) * (s.fc.raw - 1)); // zelfde kostenfactor als in stats.js
}

/* =========================================================
   Keuzes per project
   ========================================================= */
export function projectScenarios(p, now = new Date()) {
  const s = projectStats(p, now);
  const line = statusLine(p, s);
  const today = startOfDay(now);
  const r = remainingDist(p, s);
  const base = { p, s, line, options: [], pick: null, behind: false, overBudget: false, onTime: null, inBudget: null, rough: !s.fc };
  if (p.archived || p.status !== 'actief' || !s.end || !r || r.left <= 0) return base;
  if (s.start && s.start > today) return base;

  const team = teamOf(p);
  const weeksLeft = (s.end - today) / WEEK;
  const horizon = clamp(Math.round(weeksLeft) || 4, 2, 8);
  const free = freeHours(team, { from: now, weeks: horizon, exclude: p.id });
  const freeMin = sum([...free.values()]) * 60;
  const measured = s.fc ? s.fc.pace : s.burnPerWeek;
  // Nog geen tempo gemeten (stilgelegen of net begonnen): reken met wat er vrij is, maar niemand voor meer dan 40% van zijn projecttijd
  const assumed = sum([...free], ([l, h]) => Math.min(h, capacityOf(l) * 0.4)) * 60;
  const pace = measured > 0 && !s.fc?.early ? measured : Math.max(120, assumed);
  const total = (left) => s.spent + left;
  const onTime = s.fc?.early ? null : dateChance(p, s.end, pace, s);
  const inBudget = s.fc?.early ? null : budgetChance(p, null, s);
  const late = s.health === 'late';
  const phaseLate = (p.phases || []).some((ph) => !ph.doneAt && ph.end && ph.end < dateKey(today) && phaseWork(p, ph).open.length);
  const behind = late || s.health === 'slow' || s.health === 'idle' || (onTime != null && s.fc && onTime < 0.5 && s.forecastEnd > s.end);
  const overBudget = ['over', 'burn'].includes(s.health) || (inBudget != null && inBudget < 0.5);

  const endAfter = (weeks) => {
    const d = fridayOnOrAfter(new Date(Math.max(addDays(today, Math.ceil(weeks * 7)), addWorkdays(today, 3))));
    return d;
  };
  const options = [];
  const wk = (m) => `± ${hrs(m)} per week`;
  const horizonEnd = s.end > addWorkdays(today, 3);

  if (behind) {
    const later = endAfter(weeksFor(p, pace, TARGET, s));
    if (horizonEnd) {
      const need = weeksFor(p, 1, TARGET, s) / weeksLeft; // minuten per week voor 80% kans
      const fit = freeMin >= need ? 'past' : freeMin >= need * 0.85 ? 'krap' : 'niet';
      const split = splitOver(need, free);
      options.push({
        key: 'tempo', title: 'Meer uren per week', end: s.end, perWeek: need, total: total(r.left), fit, chance: fit === 'past' ? TARGET : dateChance(p, s.end, Math.min(need, Math.max(freeMin, pace)), s),
        text: fit === 'niet' ? `Nodig is ${wk(need)} en het team heeft ${wk(freeMin)} vrij. Dat past niet.` : `Het team heeft ${wk(freeMin)} vrij. Verdeling: ${names(split.slice(0, 4).map((x) => `${personName(x.login)} ± ${hrs(x.minutes)}`))}.`,
        decision: `${p.name}: we houden ${fmtDateShort(s.end)} aan en werken er ${wk(need)} aan${split.length ? ` (${split.slice(0, 4).map((x) => `${personName(x.login)} ± ${hrs(x.minutes)}`).join(', ')})` : ''}.`,
      });
    }
    // Iemand erbij: wie heeft buiten het projectteam de meeste ruimte?
    const others = [...state.db.people.keys()].filter((l) => !team.includes(l) && state.db.team[l]);
    if (others.length) {
      const room = [...freeHours(others, { from: now, weeks: horizon })].sort((a, b) => b[1] - a[1])[0];
      const h = Math.min(room[1] * 0.5, 16); // niet meer dan de helft van iemands vrije tijd
      if (h >= 3) {
        const np = pace + h * 60 * 0.8; // 20% gaat op aan inwerken en afstemmen
        const e = endAfter(weeksFor(p, np, TARGET, s));
        if (daysBetween(e, later) >= 7) {
          const keep = horizonEnd && e <= s.end;
          options.push({
            key: 'hulp', title: `${personName(room[0])} erbij`, end: keep ? s.end : e, perWeek: np, total: total(r.left), fit: 'past', chance: keep ? dateChance(p, s.end, np, s) : TARGET, helper: room[0], helperMinutes: h * 60, pace: np,
            text: `${personName(room[0])} heeft ± ${hrs(room[1] * 60)} per week vrij. Met ± ${hrs(h * 60)} per week erbij ${keep ? 'halen jullie de einddatum' : `scheelt dat ${span(daysBetween(e, later))}`}. Inwerken is meegerekend.`,
            decision: `${p.name}: ${personName(room[0])} helpt mee voor ± ${hrs(h * 60)} per week${keep ? `; we houden ${fmtDateShort(s.end)} aan` : `; nieuwe einddatum ${fmtDateShort(e)}`}.`,
          });
        }
      }
    }
    if (horizonEnd && s.fc) {
      const fitLeft = (r.left * pace * weeksLeft) / weeksFor(p, 1, TARGET, s);
      const cut = r.left - fitLeft;
      const list = optionalSteps(p);
      let need = cut / 60 / (s.fc.factor || 1);
      let pickd = pickSteps(list, need);
      // Met minder werk verandert ook de verwachting per uur; pak zo nodig iets meer
      for (let i = 0; i < 6 && pickd.enough && dateChance(p, s.end, pace, s, leftWithout(s, pickd.hours)) < TARGET - 0.02; i++) { need = Math.max(need * 1.15, pickd.hours + 0.5); pickd = pickSteps(list, need); }
      if (cut > 60 && pickd.enough && pickd.picked.length && cut < r.left * 0.7) {
        const leftAfter = leftWithout(s, pickd.hours);
        options.push({
          key: 'minder', title: 'Minder doen', end: s.end, perWeek: pace, total: total(leftAfter), fit: 'keuze', chance: dateChance(p, s.end, pace, s, leftAfter), steps: pickd.picked.map((x) => x.t.id),
          text: `Haal ± ${hrs(cut)} werk eruit. Bijvoorbeeld: ${names(pickd.picked.slice(0, 3).map((x) => `“${x.t.title}” (${Math.round(x.hours)} u)`))}${pickd.picked.length > 3 ? ` en nog ${pickd.picked.length - 3}` : ''}. Jullie kiezen zelf wat vervalt.`,
          decision: `${p.name}: we doen minder om ${fmtDateShort(s.end)} te halen. Vervalt: `,
        });
      }
    }
    const best = options.find((o) => o.key === 'tempo');
    if (freeMin > pace * 1.15 && (!best || best.fit === 'niet')) {
      const e = endAfter(weeksFor(p, freeMin, TARGET, s));
      if (daysBetween(e, later) >= 7) {
        const split = splitOver(freeMin, free);
        options.push({
          key: 'combi', title: 'Meer uren én later klaar', end: e, perWeek: freeMin, total: total(r.left), fit: 'past', chance: TARGET, pace: freeMin,
          text: `Gebruik alle vrije uren (${wk(freeMin)}). Dan ${s.end < e ? `loopt het ${span(daysBetween(s.end, e))} uit in plaats van ${span(daysBetween(s.end, later))}` : 'halen jullie de datum'}.`,
          decision: `${p.name}: nieuwe einddatum ${fmtDateShort(e)}, met ${wk(freeMin)} (${split.slice(0, 4).map((x) => `${personName(x.login)} ± ${hrs(x.minutes)}`).join(', ')}).`,
        });
      }
    }
    options.push({
      key: 'tijd', title: 'Later klaar', end: later, perWeek: pace, total: total(r.left), fit: 'past', chance: TARGET,
      text: `${span(daysBetween(s.end, later))} later dan gepland. Het tempo blijft hetzelfde.${s.forecastEnd && later > addDays(s.forecastEnd, 6) ? ` Verwacht klaar rond ${fmtDateShort(s.forecastEnd)}; er zit ruimte in voor tegenvallers.` : ''}`,
      decision: `${p.name}: nieuwe einddatum ${fmtDateShort(later)} (was ${fmtDateShort(s.end)}).`,
    });
  } else if (phaseLate && horizonEnd) {
    options.push({
      key: 'opnieuw', title: 'Open stappen opnieuw verdelen', end: s.end, perWeek: pace, total: total(r.left), fit: 'past', chance: onTime,
      text: 'De einddatum is nog haalbaar. Alleen de tussendatums kloppen niet meer.', decision: `${p.name}: tussendatums bijgewerkt, einddatum blijft ${fmtDateShort(s.end)}.`,
    });
  }
  if (overBudget && s.budget) {
    const advised = roundUp((s.spent + r.dist.quantile(TARGET)) / 60);
    if (advised * 60 > s.budget) {
      options.push({
        key: 'budget', title: `Budget naar ${advised} uur`, end: null, perWeek: pace, total: total(r.left), fit: 'keuze', chance: TARGET, budgetHours: advised,
        text: `${hrs(advised * 60 - s.budget)} meer dan nu (${Math.round((advised * 60 / s.budget - 1) * 100)}%). Verwacht is ± ${hrs(total(r.left))}; met deze ruimte lukt het in 8 van de 10 gevallen.`,
        decision: `${p.name}: urenbudget gaat van ${Math.round(s.budget / 60)} naar ${advised} uur.`,
      });
    }
  }

  // Voorstel: liefst iets waar de opdrachtgever niets van merkt, en alleen als het echt past
  const by = (k) => options.find((o) => o.key === k);
  let pick = null;
  let why = '';
  if (behind) {
    if (by('tempo')?.fit === 'past') { pick = by('tempo'); why = 'De einddatum blijft staan en het past in de vrije uren van het team.'; } else if (by('hulp') && s.end && +by('hulp').end === +s.end) { pick = by('hulp'); why = 'Het team redt het niet alleen, met hulp blijft de einddatum staan.'; } else if (by('combi')) { pick = by('combi'); why = 'De oude datum past niet. Zo is de vertraging het kleinst zonder extra mensen.'; } else { pick = by('hulp') || by('tijd'); why = by('hulp') ? 'Zonder extra tijd is de datum niet haalbaar. Met hulp is de vertraging kleiner.' : 'Er is geen ruimte om sneller te werken. Een eerlijke nieuwe datum is dan het best.'; }
  } else pick = by('opnieuw') || by('budget') || null;
  if (!why && pick?.key === 'budget') why = 'Het tempo is goed, alleen kost het werk meer uren dan begroot.';
  return {
    ...base, options, pick: pick?.key || null, why, behind, overBudget, onTime, inBudget, free: freeMin, pace, left: r.left, dist: r,
    baseline: { end: s.fc?.early ? s.end : s.forecastEnd || addDays(today, Math.ceil((r.left / pace) * 7)), perWeek: pace, total: total(r.left), chance: onTime },
  };
}

/** Zet een keuze om in een wijziging voor ops.adjustProject. `steps` = zelf gekozen stappen die vervallen. */
export function scenarioChange(p, o, { now = new Date(), end = null, steps = null } = {}) {
  if (o.key === 'budget') return { patch: { budgetHours: o.budgetHours } };
  const goal = end || o.end;
  const removed = o.key === 'minder' ? new Set(steps || o.steps) : new Set();
  const plan = replan(p, { end: goal, now });
  const change = {
    patch: { endDate: plan.endDate, ...(plan.startDate ? { startDate: plan.startDate } : {}) }, phases: plan.phases, milestones: plan.milestones,
    tasks: Object.fromEntries(Object.entries(plan.tasks).filter(([id]) => !removed.has(id))), removeTasks: [...removed], plan,
  };
  if (removed.size) { // het werk van de stap gaat ook uit de uren van de fase
    const less = new Map();
    for (const x of optionalSteps(p)) if (removed.has(x.t.id)) less.set(x.ph.id, (less.get(x.ph.id) || 0) + x.hours);
    for (const [id, h] of less) {
      const ph = p.phases.find((x) => x.id === id);
      if (+ph.budgetHours) change.phases[id] = { ...(change.phases[id] || {}), budgetHours: Math.max(1, Math.round((+ph.budgetHours - h) * 10) / 10) };
      // Alles uit deze fase vervalt en er was nog niets gedaan: de fase is daarmee klaar
      if (phaseWork(p, ph).steps.every((t) => removed.has(t.id))) change.phases[id] = { ...change.phases[id], doneAt: now.toISOString() };
    }
  }
  if (o.key === 'hulp') {
    change.patch.members = [...new Set([...(p.members || []), o.helper])];
    const share = (o.helperMinutes * 0.8) / o.pace;
    const open = optionalSteps(p).filter((x) => !ESSENTIAL.test(x.t.title) && !x.t.lead).sort((a, b) => (b.t.due || '').localeCompare(a.t.due || ''));
    let want = share * sum(optionalSteps(p), (x) => x.hours);
    change.moved = [];
    for (const x of open) {
      if (want <= 0.5) break;
      if (x.hours > want * 1.4) continue;
      change.tasks[x.t.id] = { ...(change.tasks[x.t.id] || {}), assignee: o.helper };
      change.moved.push(x.t);
      want -= x.hours;
    }
  }
  return change;
}

/* =========================================================
   Wat moet er af vóór het volgende overleg?
   ========================================================= */
export function untilNext(p, date, now = new Date()) {
  const today = startOfDay(now);
  const k = dateKey(date);
  const due = projectTasks(p.id).filter((t) => !t.done && t.due && t.due <= k).sort((a, b) => a.due.localeCompare(b.due));
  const work = plannedWork({ from: now });
  const days = workdaysBetween(today, date);
  const people = new Map();
  for (const w of work) {
    const m = minutesWithin(w, today, startOfDay(date));
    if (!m) continue;
    const r = people.get(w.login) || { login: w.login, here: 0, all: 0 };
    r.all += m;
    if (w.projectId === p.id) r.here += m;
    people.set(w.login, r);
  }
  const rows = [...people.values()].filter((r) => r.here >= 15).map((r) => { const cap = (capacityOf(r.login) * 60 * days) / 5; return { ...r, cap, fit: r.all <= cap * 1.05 ? 'past' : r.all <= cap * 1.2 ? 'krap' : 'niet' }; }).sort((a, b) => b.here - a.here);
  return { due, rows, days, hours: sum(rows, (r) => r.here) };
}

/* =========================================================
   Werk verdelen: wie heeft te veel, en wat kan er naar een ander?
   ========================================================= */
export function rebalance({ weeks = 4, now = new Date(), max = 5 } = {}) {
  let work = plannedWork({ from: now });
  const load = () => workload({ from: now, weeks, work });
  const over = (wl) => {
    const out = [];
    for (const [login] of wl.load) wl.capacity(login).forEach((cap, i) => { const x = wl.loadOf(login)[i] - cap; if (wl.workdays[i] >= 3 && cap > 0 && x > 120 && x > cap * 0.1) out.push({ login, i, excess: x }); });
    return out.sort((a, b) => b.excess - a.excess);
  };
  const people = [...state.db.people.keys()].filter((l) => state.db.team[l] && capacityOf(l) > 0);
  const first = load();
  const before = over(first);
  const suggestions = [];
  const skip = new Set();
  const moved = new Set();
  const tk = dateKey(now);
  for (let guard = 0; guard < 30 && suggestions.length < max; guard++) {
    const wl = load();
    const o = over(wl).find((x) => !skip.has(`${x.login}:${x.i}`));
    if (!o) break;
    const ws = wl.weekStarts[o.i];
    const we = addDays(ws, 6);
    let best = null;
    for (const w of work) {
      if (!w.task || w.login !== o.login || w.task.lead || moved.has(w.task.id)) continue;
      const part = minutesWithin(w, ws, we);
      if (part < 60) continue;
      const p = state.db.projectById.get(w.projectId);
      const gain = Math.min(o.excess, part) / o.excess;
      if (gain < 0.25) continue;
      const parts = wl.weekStarts.map((x) => minutesWithin(w, x, addDays(x, 6)));
      for (const q of people) {
        if (q === o.login) continue;
        const cap = wl.capacity(q);
        const l = wl.loadOf(q);
        if (parts.some((m, j) => m > 0 && l[j] + m > cap[j] * 1.02)) continue;
        const member = teamOf(p).includes(q);
        const score = gain - (member ? 0 : 0.35) - 0.1 * (w.minutes / 2400);
        if (!best || score > best.score) best = { score, kind: 'persoon', w, to: q, member, part };
      }
      // Of later: de eerste week waarin deze persoon zelf ruimte heeft, als dat vóór het einde van de fase kan
      const ph = p.phases?.find((x) => x.id === w.task.phaseId);
      const limit = ph?.end || p.endDate;
      if ((w.task.due || '') >= tk) {
        for (let j = o.i + 1; j < weeks; j++) {
          const fri = dateKey(fridayOnOrAfter(wl.weekStarts[j]));
          if (limit && fri > limit) break;
          if (wl.loadOf(o.login)[j] + w.minutes > wl.capacity(o.login)[j]) continue;
          const score = gain - 0.3 - 0.05 * (j - o.i);
          if (!best || score > best.score) best = { score, kind: 'later', w, week: j, due: fri, part };
          break;
        }
      }
    }
    if (!best) { skip.add(`${o.login}:${o.i}`); continue; }
    const { w } = best;
    moved.add(w.task.id);
    suggestions.push({
      kind: best.kind, taskId: w.task.id, title: w.task.title, projectId: w.projectId, hours: Math.round(w.minutes / 60), from: o.login, to: best.to || null, newInTeam: best.kind === 'persoon' && !best.member, due: best.due || null, weekStart: ws,
      patch: best.kind === 'persoon' ? { assignee: best.to } : { due: best.due },
    });
    work = work.map((x) => (x !== w ? x : best.kind === 'persoon' ? { ...x, login: best.to } : { ...x, from: wl.weekStarts[best.week], to: parseDateKey(best.due) }));
  }
  return { suggestions, before, after: over(load()) };
}

/* =========================================================
   Ideeën: hoeveel werk is het, en wanneer past het?
   ========================================================= */
export function ideaFit(p, now = new Date()) {
  const team = teamOf(p);
  if (!team.length) return null;
  let hours = +p.budgetHours || 0;
  let guessed = false;
  if (!hours) {
    guessed = true;
    const tpl = guessTemplate(p.name, p.description)?.key || 'algemeen';
    const answers = p.estimate?.answers || DEFAULT_ANSWERS;
    hours = roundUp(estimate(newProjectParts({ template: tpl, answers }).parts, { spread: spreadOf(answers) }).quantile(TARGET));
  }
  const weeks = 26;
  const wl = workload({ from: now, weeks });
  const want = team.map((l) => wl.capacity(l).map((c, i) => Math.min(c * 0.4, Math.max(0, c - wl.loadOf(l)[i]))));
  const full = team.map((l) => wl.capacity(l).map((c) => c * 0.4));
  const free = wl.weekStarts.map((_, i) => sum(want, (r) => r[i]));
  const ideal = wl.weekStarts.map((_, i) => sum(full, (r) => r[i]));
  // Eerste week waarin minstens de helft van de gewenste tijd echt vrij is, en de drie weken erna ook
  let start = -1;
  for (let i = 0; i < weeks - 4 && start < 0; i++) if ([0, 1, 2, 3].every((k) => free[i + k] >= ideal[i + k] * 0.5 && ideal[i + k] > 0)) start = i;
  if (start < 0) return { hours, guessed, start: null, end: null, team };
  let left = hours * 60 * (1 - planSettings().reserve);
  let end = start;
  while (end < weeks && left > 0) { left -= free[end]; end++; }
  const from = nextWorkday(start === 0 ? now : wl.weekStarts[start]);
  return { hours, guessed, now: start <= 1, start: from, end: left > 0 ? null : fridayOnOrAfter(wl.weekStarts[end - 1]), team };
}

/* =========================================================
   Projectenronde: waar moet de tijd naartoe?
   ========================================================= */
const WEIGHT = { critical: 3, warning: 2, good: 1, info: 1 };
export function roundPriorities(ids, minutes) {
  const rows = ids.map((id) => state.db.projectById.get(id)).filter(Boolean).map((p) => {
    const a = projectAdvice(p).filter((x) => x.tone === 'critical' || x.tone === 'warning');
    const top = a[0] || null;
    const line = statusLine(p);
    const s = projectStats(p);
    const late = s.end && s.forecastEnd ? Math.max(0, daysBetween(s.end, s.forecastEnd)) / 7 : 0; // weken uitloop
    const over = s.fc?.expectedTotal && s.budget ? Math.max(0, s.fc.expectedTotal / s.budget - 1) : 0;
    const size = Math.min(2, late / 6 + over * 4); // hoe groter de afwijking, hoe meer tijd
    return { p, top, line, weight: top ? WEIGHT[top.tone] + size + Math.min(1, (a.length - 1) * 0.5) : p.status === 'actief' ? 1 : 0.5 };
  });
  const all = sum(rows, (r) => r.weight) || 1;
  rows.forEach((r) => { r.minutes = Math.max(1, Math.round((minutes * r.weight) / all)); });
  return rows;
}

