// Het rekenwerk achter de planning: uren en dagen verdelen, haalbaarheid, herplannen en drukte per persoon.
// Alleen berekeningen; dit bestand tekent niets en slaat niets op.

import { state, projectTasks } from './store.js';
import { projectStats, phaseSteps, phaseWork, phaseStats, stepHours } from './stats.js';
import { guessTemplate, phaseGuide, phaseKind } from './templates.js';
import {
  addWorkdays, fridayOnOrAfter, nextWorkday, workdaysBetween,
} from './calendar.js';
import {
  addDays, clamp, dateKey, parseDateKey, startOfDay, startOfWeek, sum, uid,
} from './util.js';

/* ---------- Rekenregels (aan te passen onder Instellingen) ---------- */
const num = (v, def) => (v !== '' && v != null && Number.isFinite(+v) ? +v : def);
export function planSettings() {
  const s = state.db.settings;
  return {
    weekHours: num(s.weekHours, 32) || 32,
    share: clamp(num(s.projectShare, 80), 10, 100) / 100, // deel van de week dat echt naar projecten kan
    reserve: clamp(num(s.reserve, 15), 0, 50) / 100, // speling op uren en tijd
  };
}
export const weekHoursOf = (login) => num(state.db.team[login]?.weekHours, planSettings().weekHours);
/** Uren per week die iemand echt aan projecten kan besteden. */
export const capacityOf = (login) => weekHoursOf(login) * planSettings().share;

/** Verdeelt een heel getal over gewichten, zodat de som precies klopt en elk deel minimaal `min` is. */
export function distribute(total, weights, { step = 1, min = step } = {}) {
  const n = weights.length;
  if (!n) return [];
  const units = Math.max(Math.round(total / step), Math.round(min / step) * n);
  const base = Math.round(min / step);
  const w = weights.map((x) => Math.max(0, +x || 0));
  const all = sum(w) || n;
  const raw = w.map((x) => Math.max(base, (units * (sum(w) ? x : 1)) / all));
  const scale = (units - base * n) / Math.max(1e-9, sum(raw) - base * n);
  const exact = raw.map((r) => base + (r - base) * (sum(raw) > base * n ? scale : 0));
  const out = exact.map(Math.floor);
  let left = units - sum(out);
  const order = exact.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k++, left--) out[order[k % n][1]]++;
  return out.map((x) => x * step);
}

/* =========================================================
   Nieuw plan: van uren, tempo en (eventueel) een deadline naar datums
   ========================================================= */

/**
 * hours = uren totaal inclusief speling · net = uren zonder speling (standaard: hours min het speling-percentage) · weekly = uren per week die het team hieraan werkt
 * Per fase komt er één dag bij voor akkoord en overdracht.
 */
export function calcSchedule({ hours, weekly, start, deadline = null, weights, net: given = null }) {
  const { reserve } = planSettings();
  const n = Math.max(1, weights.length);
  const from = nextWorkday(start);
  const net = Math.max(1, given ? Math.min(given, hours) : hours * (1 - reserve)); // given: de verwachting uit de budgetmodule
  const daysFor = (netHours, perWeek) => Math.max(n, Math.ceil((netHours / Math.max(0.5, perWeek)) * 5)) + n;
  const need = daysFor(net, weekly);
  const wantBuffer = Math.ceil(need * reserve);
  let planDays;
  let end;
  let verdict = 'goed';
  const options = {};
  if (!deadline) {
    planDays = need;
    end = fridayOnOrAfter(addWorkdays(from, planDays - 1 + Math.max(1, wantBuffer)));
  } else {
    end = startOfDay(deadline);
    const avail = Math.max(1, workdaysBetween(from, end));
    if (need + wantBuffer <= avail) planDays = Math.max(need, avail - Math.ceil((avail * reserve) / (1 + reserve)));
    else if (need <= avail) { verdict = 'krap'; planDays = need; } else {
      verdict = 'niet';
      planDays = Math.max(n, avail);
    }
    if (verdict !== 'goed') {
      options.deadline = fridayOnOrAfter(addWorkdays(from, need - 1 + Math.max(1, wantBuffer)));
      const workable = avail - n - Math.ceil((avail * reserve) / (1 + reserve));
      if (workable > 0) {
        const perWeek = Math.ceil((net / workable) * 5);
        const netShare = net / Math.max(1, hours);
        const smaller = Math.floor(((workable / 5) * weekly) / netShare);
        // Alleen voorstellen wat ook echt past (bij heel weinig dagen helpt harder werken niet)
        if (daysFor(net, perWeek) <= avail) options.weekly = perWeek;
        if (smaller > 0 && daysFor(smaller * netShare, weekly) <= avail) options.hours = smaller;
      }
    }
  }
  const days = distribute(planDays, weights, { min: planDays >= n * 2 ? 2 : 1 });
  let i = 0;
  const phases = days.map((d) => { const s = addWorkdays(from, i); i += d; return { start: s, end: addWorkdays(from, i - 1), days: d }; });
  const planEnd = phases[phases.length - 1].end;
  return {
    start: from, end, planEnd, phases, verdict, options,
    planDays: i, need, net, reserveHours: hours - net,
    spareDays: Math.max(0, workdaysBetween(planEnd, end) - 1),
    perWeek: net / (i / 5),
  };
}

/** Stappen gelijkmatig over een periode verdelen, naar rato van hun uren. Geeft per stap een einddatum. */
export function spreadSteps(hoursList, start, end) {
  const from = nextWorkday(start);
  const days = Math.max(1, workdaysBetween(from, end));
  const all = sum(hoursList) || 1;
  let acc = 0;
  return hoursList.map((h) => { acc += h; return addWorkdays(from, clamp(Math.ceil((acc / all) * days), 1, days) - 1); });
}

/** Stappen verdelen: 'leider' gaat naar de projectleider, de rest naar wie er relatief het minst heeft. */
export function assignSteps(steps, { owner, members }) {
  const team = [...new Set((members || []).filter(Boolean))];
  if (!team.length) team.push(owner);
  const load = new Map(team.map((l) => [l, 0]));
  const lead = owner || team[0];
  if (!load.has(lead)) load.set(lead, 0);
  for (const s of steps) if (s.role === 'leider') load.set(lead, load.get(lead) + (s.estimate || 0));
  return steps.map((s) => {
    if (s.role === 'leider') return lead;
    const pick = team.slice().sort((a, b) => load.get(a) / Math.max(1, capacityOf(a)) - load.get(b) / Math.max(1, capacityOf(b)))[0];
    load.set(pick, load.get(pick) + (s.estimate || 0));
    return pick;
  });
}

/* =========================================================
   Leren van eerdere projecten
   ========================================================= */

/**
 * Eigen ervaring: hoeveel uren kostten afgeronde fasen in werkelijkheid, vergeleken met wat begroot was?
 * Per soort fase (voorbereiden, bouwen, testen…) en in totaal. Weinig gegevens tellen licht mee:
 * vier fasen tellen voor de helft, twaalf voor driekwart. Zo stuurt één uitschieter niet meteen alles bij.
 */
const EXPERIENCE_WEIGHT = 4;
export function experience() {
  const samples = [];
  for (const p of state.db.projects) {
    const phases = p.phases || [];
    phases.forEach((ph, i) => {
      if (!ph.doneAt && p.status !== 'afgerond') return;
      const st = phaseStats(p, ph);
      if (!(st.budget > 0) || st.spent < st.budget * 0.2) return; // geen (bijna) geen uren geschreven: zegt niets
      samples.push({ kind: ph.kind || phaseKind(ph.name, i, phases.length), spent: st.spent, budget: st.budget, project: p.id });
    });
  }
  const shrink = (list, towards) => {
    if (!list.length) return towards;
    const ratio = clamp(sum(list, (x) => x.spent) / sum(list, (x) => x.budget), 0.5, 2.5);
    return (list.length * ratio + EXPERIENCE_WEIGHT * towards) / (list.length + EXPERIENCE_WEIGHT);
  };
  const overall = shrink(samples, 1);
  const byKind = new Map();
  for (const k of new Set(samples.map((x) => x.kind))) byKind.set(k, shrink(samples.filter((x) => x.kind === k), overall));
  return {
    n: samples.length, projects: new Set(samples.map((x) => x.project)).size, overall,
    factor: (kind) => byKind.get(kind) ?? overall,
  };
}

/** Een bestaand project als voorbeeld gebruiken, met de uren die het écht kostte. */
export function templateFromProject(src) {
  const s = projectStats(src);
  const useActual = src.status === 'afgerond' && s.spent > 0;
  const perPhase = (src.phases || []).map((ph) => {
    const st = phaseStats(src, ph);
    return Math.max(1, Math.round((useActual && st.spent ? st.spent : st.budget || 60) / 60));
  });
  return {
    key: `project:${src.id}`, name: src.name, fromProject: true, useActual,
    totalHours: Math.round((useActual ? s.spent : s.budget || sum(perPhase) * 60) / 60) || 40,
    phases: (src.phases || []).map((ph, i) => ({
      kind: ph.kind || phaseKind(ph.name, i, src.phases.length), name: ph.name, share: perPhase[i],
      milestone: (src.milestones || []).find((m) => m.phaseId === ph.id || (m.date && m.date === ph.end))?.name || '',
      // Had het project nog geen stappen? Dan de voorbeeldstappen voor dit soort fase.
      steps: phaseSteps(src, ph.id).length
        ? phaseSteps(src, ph.id).map((t) => [t.title, stepHours(t, phaseSteps(src, ph.id)), t.assignee === src.owner ? 'leider' : null])
        : phaseGuide(guessTemplate(src.name, src.description), ph.kind || phaseKind(ph.name, i, src.phases.length)).steps,
    })),
    risks: [],
  };
}

/* =========================================================
   Drukte: hoeveel werk heeft iedereen per week, en past dat?
   ========================================================= */
const liveProject = (p) => !p.archived && ['actief', 'gepland'].includes(p.status);

/**
 * Al het geplande werk als losse blokken: wie, welk project, hoeveel minuten, van wanneer tot wanneer.
 * Stappen tellen voor wie ze doet. Fasen zonder stappen worden gelijk verdeeld over het projectteam.
 */
export function plannedWork({ from = new Date(), exclude = null } = {}) {
  const today = startOfDay(from);
  const out = [];
  const put = (login, p, minutes, a, b, task = null) => { if (login && minutes > 0) out.push({ login, projectId: p.id, task, minutes, from: a, to: b }); };
  for (const p of state.db.projects) {
    if (!liveProject(p) || p.id === exclude) continue;
    const members = [...new Set([...(p.members || []), p.owner].filter(Boolean))];
    for (const ph of (p.phases || []).filter((x) => !x.doneAt)) {
      const s = ph.start ? parseDateKey(ph.start) : today;
      const a = s > today ? s : today;
      const e = ph.end ? parseDateKey(ph.end) : addDays(a, 28);
      const b = e >= a ? e : addWorkdays(a, 4); // al verstreken: moet zo snel mogelijk gebeuren
      const { steps, open } = phaseWork(p, ph);
      if (steps.length) {
        let cursor = a;
        const sorted = open.slice().sort((x, y) => (x.due || '9999').localeCompare(y.due || '9999'));
        for (const t of sorted) {
          const due = t.due ? parseDateKey(t.due) : b;
          const to = due >= cursor ? due : cursor;
          put(t.assignee, p, stepHours(t, steps) * 60, cursor, to, t);
          if (due > cursor) cursor = nextWorkday(due);
        }
      } else {
        const st = phaseStats(p, ph);
        const left = Math.max(0, st.budget - st.spent);
        for (const m of members) put(m, p, left / members.length, a, b);
      }
    }
    if (!(p.phases || []).length && +p.budgetHours > 0 && p.endDate) {
      const st = projectStats(p);
      const a = st.start && st.start > today ? st.start : today;
      const b = st.end >= a ? st.end : addWorkdays(a, 4);
      for (const m of members) put(m, p, st.remaining / members.length, a, b);
    }
  }
  return out;
}

/** Hoeveel minuten van een werkblok vallen tussen twee datums (gelijk verdeeld over de werkdagen)? */
export function minutesWithin(w, a, b) {
  const all = workdaysBetween(w.from, w.to);
  if (!all) { const d = nextWorkday(w.from); return d >= startOfDay(a) && d <= b ? w.minutes : 0; }
  const s = w.from > a ? w.from : a;
  const e = w.to < b ? w.to : b;
  return s > e ? 0 : (w.minutes * workdaysBetween(s, e)) / all;
}

/** Per persoon per week: gepland werk en beschikbare tijd (minuten). */
export function workload({ from = new Date(), weeks = 8, exclude = null, work = null } = {}) {
  const today = startOfDay(from);
  const w0 = startOfWeek(today);
  const weekStarts = Array.from({ length: weeks }, (_, i) => addDays(w0, i * 7));
  const load = new Map();
  const items = new Map();
  const last = addDays(weekStarts[weeks - 1], 6);
  for (const w of work || plannedWork({ from, exclude })) {
    if (!load.has(w.login)) { load.set(w.login, new Array(weeks).fill(0)); items.set(w.login, new Map()); }
    if (w.from > last) continue;
    const row = load.get(w.login);
    const per = items.get(w.login);
    if (!per.has(w.projectId)) per.set(w.projectId, new Array(weeks).fill(0));
    weekStarts.forEach((ws, i) => {
      const m = minutesWithin(w, ws, addDays(ws, 6));
      if (m) { row[i] += m; per.get(w.projectId)[i] += m; }
    });
  }
  // Beschikbaar: alleen de werkdagen die nog komen (feestdagen en verstreken dagen tellen niet mee)
  const workdays = weekStarts.map((w) => { const a = w > today ? w : today; return workdaysBetween(a, addDays(w, 6)); });
  const capacity = (login) => workdays.map((d) => (capacityOf(login) * 60 * d) / 5);
  return { weekStarts, workdays, load, items, capacity, loadOf: (login) => load.get(login) || new Array(weeks).fill(0) };
}

/** Gemiddeld vrije projecturen per week, per persoon, in de komende weken. */
export function freeHours(logins, { from = new Date(), weeks = 8, exclude = null } = {}) {
  const start = startOfWeek(from) < startOfDay(new Date()) ? addDays(startOfWeek(from), 7) : startOfWeek(from);
  // werklast rekent vanaf nu; daarna kijken we alleen naar de gevraagde weken
  const skip = Math.max(0, Math.round((start - startOfWeek(new Date())) / (7 * 86400000)));
  const wl = workload({ weeks: skip + weeks, exclude });
  return new Map(logins.map((l) => {
    const cap = wl.capacity(l);
    const load = wl.loadOf(l);
    let free = 0;
    for (let i = skip; i < skip + weeks; i++) free += Math.max(0, cap[i] - load[i]);
    return [l, free / 60 / weeks];
  }));
}

/* =========================================================
   Herplannen: alles wat nog niet af is opnieuw in de tijd zetten
   ========================================================= */

/**
 * Zonder `end`: het open werk vanaf vandaag op volgorde afmaken; de einddatum volgt daaruit.
 * Met `end`: het open werk zo verdelen dat het vóór die datum klaar is.
 * Overlap en pauzes tussen fasen blijven behouden. Afgeronde fasen veranderen niet.
 */
export function replan(p, { end = null, now = new Date() } = {}) {
  const today = nextWorkday(now);
  const tk = dateKey(today);
  const oldEnd = parseDateKey(p.endDate);
  const open = (p.phases || []).filter((ph) => !ph.doneAt)
    .sort((a, b) => (a.start || a.end || '9999').localeCompare(b.start || b.end || '9999'));
  const { reserve } = planSettings();
  const begun = p.status !== 'gepland' && p.status !== 'idee'; // nog niet begonnen: het hele plan schuift op

  let prevEnd = null;
  const rows = open.map((ph) => {
    const os = ph.start ? parseDateKey(ph.start) : prevEnd ? addWorkdays(addDays(prevEnd, 1), 0) : today;
    const oe0 = ph.end ? parseDateKey(ph.end) : addWorkdays(os, 9);
    const oe = oe0 < os ? os : oe0;
    const w = phaseWork(p, ph);
    const full = Math.max(1, workdaysBetween(os, oe));
    const left = 1 - (w.pct ?? 0);
    let len;
    if (!begun) len = full;
    else if (oe > today) len = Math.max(1, workdaysBetween(os > today ? os : today, oe));
    else len = Math.max(2, Math.round(full * (w.pct == null ? 0.25 : left)));
    let gap = 0;
    if (prevEnd) gap = os > prevEnd ? Math.max(0, workdaysBetween(addDays(prevEnd, 1), os) - 1) : -workdaysBetween(os, prevEnd);
    const r = { ph, os, oe, len, gap, started: begun && os <= today };
    prevEnd = oe;
    return r;
  });

  // Plaats in werkdagen vanaf vandaag (0 = vandaag)
  rows.forEach((r, i) => {
    if (i === 0) r.s = r.started ? 0 : Math.max(0, workdaysBetween(today, r.os) - 1);
    else r.s = Math.max(0, rows[i - 1].e + 1 + r.gap);
    if (r.started) r.s = 0;
    r.e = r.s + r.len - 1;
  });
  const natural = rows.length ? Math.max(...rows.map((r) => r.e)) + 1 : 1;
  const lastOld = rows.length ? new Date(Math.max(...rows.map((r) => r.oe))) : null;
  const oldSpare = oldEnd && lastOld && oldEnd > lastOld ? workdaysBetween(lastOld, oldEnd) - 1 : 0;

  let newEnd;
  if (end) {
    newEnd = startOfDay(end);
    const avail = Math.max(1, workdaysBetween(today, newEnd));
    const spare = Math.min(Math.max(0, oldSpare), Math.floor(avail * reserve));
    const days = Math.max(1, avail - spare);
    const f = days / natural;
    for (const r of rows) { const s = Math.min(days - 1, Math.round(r.s * f)); r.e = clamp(Math.round((r.e + 1) * f) - 1, s, days - 1); r.s = s; }
  } else {
    newEnd = addWorkdays(today, natural - 1 + Math.max(0, oldSpare));
  }
  for (const r of rows) {
    r.ns = r.started ? r.os : addWorkdays(today, r.s);
    r.ne = addWorkdays(today, r.e);
  }

  const phases = {};
  for (const r of rows) phases[r.ph.id] = { start: dateKey(r.ns), end: dateKey(r.ne) };

  const milestones = {};
  for (const m of p.milestones || []) {
    if (m.done || !m.date) continue;
    const d = parseDateKey(m.date);
    let nd = null;
    if (oldEnd && d >= oldEnd) nd = newEnd;
    else {
      const r = rows.find((x) => x.ph.id === m.phaseId) || rows.find((x) => d >= x.os && d <= x.oe)
        || rows.slice().sort((a, b) => Math.abs(a.oe - d) - Math.abs(b.oe - d))[0];
      if (r) {
        const frac = r.oe > r.os ? clamp((d - r.os) / (r.oe - r.os), 0, 1) : 1;
        const base = r.started ? r.os : r.ns;
        nd = frac >= 0.98 ? r.ne : nextWorkday(new Date(+base + frac * (r.ne - base)));
      }
    }
    if (nd && nd < today) nd = today;
    if (nd && dateKey(nd) !== m.date) milestones[m.id] = { date: dateKey(nd) };
  }

  const tasks = {};
  for (const r of rows) {
    const { steps, open: left } = phaseWork(p, r.ph);
    if (!left.length) continue;
    const from = r.ns > today ? r.ns : today;
    const moved = r.ph.start !== phases[r.ph.id].start || r.ph.end !== phases[r.ph.id].end;
    if (!moved && left.every((t) => t.due && t.due >= tk)) continue;
    const dues = spreadSteps(left.map((t) => stepHours(t, steps)), from, r.ne);
    left.forEach((t, i) => { const k = dateKey(dues[i]); if (k !== t.due) tasks[t.id] = { due: k }; });
  }
  // Losse taken die te laat zijn: rustig over de komende dagen verdelen
  const known = new Set((p.phases || []).map((ph) => ph.id));
  projectTasks(p.id).filter((t) => !t.done && !known.has(t.phaseId) && t.due && t.due < tk).forEach((t, i) => { const d = addWorkdays(today, 1 + i); tasks[t.id] = { due: dateKey(d > newEnd && newEnd >= today ? newEnd : d) }; });

  return {
    endDate: dateKey(newEnd), phases, milestones, tasks,
    rows: rows.map((r) => ({ ph: r.ph, oldEnd: r.ph.end || null, newStart: phases[r.ph.id].start, newEnd: phases[r.ph.id].end })),
    startDate: !begun && rows.length ? phases[rows[0].ph.id].start : null,
    workdays: workdaysBetween(today, newEnd),
  };
}

/** Te late (of ongedateerde) taken een nieuwe datum geven: per persoon twee per werkdag, vanaf de eerstvolgende werkdag. */
export function rescheduleTasks(tasks, now = new Date()) {
  const first = addWorkdays(addDays(now, 1), 0);
  const count = new Map();
  const out = {};
  const sorted = tasks.slice().sort((a, b) => (a.priority === 'hoog' ? 0 : 1) - (b.priority === 'hoog' ? 0 : 1) || (a.due || '9999').localeCompare(b.due || '9999'));
  for (const t of sorted) {
    const n = count.get(t.assignee) || 0;
    count.set(t.assignee, n + 1);
    out[t.id] = { due: dateKey(addWorkdays(first, Math.floor(n / 2))) };
  }
  return out;
}

export const newPhaseId = () => uid('ph_');
