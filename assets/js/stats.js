// Berekeningen: projectvoortgang, prognoses en aggregaties voor grafieken en rapportages.

import { state, projectEntries, OTHER_COLOR } from './store.js';
import {
  sum, clamp, startOfDay, startOfWeek, addDays, daysBetween, parseDateKey, isoWeek, dateKey, fmtDateShort,
} from './util.js';

export const HEALTH = {
  ok: { label: 'Op schema', tone: 'good', icon: 'check', help: 'Uren en doorlooptijd lopen in de pas met de planning.' },
  slow: { label: 'Loopt uit', tone: 'warning', icon: 'alert', help: 'Bij het huidige tempo is het resterende urenbudget pas na de deadline opgemaakt.' },
  burn: { label: 'Budget raakt op', tone: 'warning', icon: 'alert', help: 'Er worden sneller uren gemaakt dan de doorlooptijd verstrijkt; het budget dreigt overschreden te worden.' },
  idle: { label: 'Geen voortgang', tone: 'warning', icon: 'alert', help: 'Al minstens twee weken geen uren geregistreerd op een actief project.' },
  over: { label: 'Over budget', tone: 'critical', icon: 'x', help: 'Er zijn meer uren gemaakt dan begroot.' },
  late: { label: 'Deadline verstreken', tone: 'critical', icon: 'x', help: 'De einddatum is verstreken terwijl het project niet is afgerond.' },
  planned: { label: 'Nog niet gestart', tone: 'neutral', icon: 'clock', help: 'Het project start in de toekomst.' },
  paused: { label: 'On hold', tone: 'neutral', icon: 'pause', help: 'Het project staat tijdelijk stil.' },
  done: { label: 'Afgerond', tone: 'done', icon: 'check', help: 'Het project is afgerond.' },
  none: { label: 'Geen planning', tone: 'neutral', icon: 'minus', help: 'Vul een urenbudget en een einddatum in om voortgang te kunnen bewaken.' },
};

export function projectBudgetMinutes(p) {
  const phaseBudget = sum(p.phases || [], (ph) => +ph.budgetHours || 0);
  return Math.round(((+p.budgetHours || 0) || phaseBudget) * 60);
}

export function projectStats(p, now = new Date()) {
  const es = projectEntries(p.id);
  const today = startOfDay(now);
  const spent = sum(es, (e) => e.minutes);
  const budget = projectBudgetMinutes(p);
  const firstEntry = es.length ? startOfDay(es[es.length - 1].start) : null;
  const start = parseDateKey(p.startDate) || firstEntry;
  const end = parseDateKey(p.endDate);
  const sinceStart = start ? daysBetween(start, today) + 1 : null;
  const windowDays = clamp(sinceStart ?? 28, 7, 28);
  const from = addDays(today, -(windowDays - 1));
  const recent = sum(es.filter((e) => new Date(e.start) >= from), (e) => e.minutes);
  const burnPerWeek = (recent / windowDays) * 7;
  const remaining = Math.max(0, budget - spent);
  let forecastEnd = null;
  if (budget && remaining === 0) forecastEnd = today;
  else if (budget && burnPerWeek > 0) forecastEnd = addDays(today, Math.ceil((remaining / burnPerWeek) * 7));
  const totalDays = start && end ? daysBetween(start, end) : null;
  const timePct = totalDays > 0 ? clamp(daysBetween(start, today) / totalDays, 0, 1) : null;
  const budgetPct = budget ? spent / budget : null;
  const daysLeft = end ? daysBetween(today, end) : null;
  const weeksLeft = daysLeft != null ? Math.max(0, daysLeft / 7) : null;
  const neededPerWeek = weeksLeft > 0 && budget ? remaining / weeksLeft : null;
  const projectedAtDeadline = weeksLeft != null ? spent + burnPerWeek * weeksLeft : null;
  const lastEntry = es.length ? new Date(es[0].start) : null;

  let health = 'ok';
  if (p.status === 'afgerond') health = 'done';
  else if (p.status === 'onhold') health = 'paused';
  else if (p.status === 'idee' || (!budget && !end)) health = 'none';
  else if (budgetPct != null && budgetPct > 1) health = 'over';
  else if (daysLeft != null && daysLeft < 0) health = 'late';
  else if (start && start > today) health = 'planned';
  else if (p.status === 'actief' && sinceStart > 14 && (!lastEntry || daysBetween(lastEntry, today) > 14)) health = 'idle';
  else if (budget && end && forecastEnd && forecastEnd > addDays(end, 7)) health = 'slow';
  else if (budget && timePct != null && budgetPct - timePct > 0.15 && projectedAtDeadline > budget * 1.05) health = 'burn';
  else if (!budget || !end) health = 'none';

  return {
    spent, budget, remaining, start, end, burnPerWeek, forecastEnd, timePct, budgetPct, daysLeft, weeksLeft,
    neededPerWeek, projectedAtDeadline, lastEntry, entries: es, health, healthInfo: HEALTH[health],
    people: new Set(es.map((e) => e.user)).size,
  };
}

export function phaseStats(p, ph, now = new Date()) {
  const es = projectEntries(p.id).filter((e) => e.phaseId === ph.id);
  const spent = sum(es, (e) => e.minutes);
  const budget = Math.round((+ph.budgetHours || 0) * 60);
  const start = parseDateKey(ph.start);
  const end = parseDateKey(ph.end);
  const today = startOfDay(now);
  const timePct = start && end && end > start ? clamp(daysBetween(start, today) / daysBetween(start, end), 0, 1) : null;
  return { spent, budget, pct: budget ? spent / budget : null, timePct, start, end };
}

/* ---------- Filters ---------- */
export function filterEntries({ from = null, to = null, projectIds = null, users = null, entries = state.db.entries } = {}) {
  const f = from ? startOfDay(from) : null;
  const t = to ? addDays(startOfDay(to), 1) : null;
  const ps = projectIds && projectIds.length ? new Set(projectIds) : null;
  const us = users && users.length ? new Set(users) : null;
  return entries.filter((e) => {
    const d = new Date(e.start);
    if (f && d < f) return false;
    if (t && d >= t) return false;
    if (ps && !ps.has(e.projectId)) return false;
    if (us && !us.has(e.user)) return false;
    return true;
  });
}

/* ---------- Aggregaties voor grafieken ---------- */
/** Uren per week, gestapeld per project (top N + Overig). Kleur volgt het project, nooit de rangorde. */
export function weeklyByProject(entries, { weeks = 12, now = new Date(), top = 6 } = {}) {
  const start = startOfWeek(addDays(now, -7 * (weeks - 1)));
  const weekStarts = Array.from({ length: weeks }, (_, i) => addDays(start, i * 7));
  const inRange = entries.filter((e) => new Date(e.start) >= start);
  const totals = new Map();
  for (const e of inRange) totals.set(e.projectId, (totals.get(e.projectId) || 0) + e.minutes);
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const keep = ranked.slice(0, ranked.length > top + 1 ? top : top + 1);
  const keepSet = new Set(keep);
  const series = keep.map((id) => {
    const p = state.db.projectById.get(id);
    return { key: id, name: p?.name || 'Onbekend project', color: p?.color || OTHER_COLOR, values: new Array(weeks).fill(0) };
  });
  const other = { key: '_other', name: 'Overige projecten', color: OTHER_COLOR, values: new Array(weeks).fill(0) };
  for (const e of inRange) {
    const idx = Math.floor(daysBetween(start, e.start) / 7);
    if (idx < 0 || idx >= weeks) continue;
    if (keepSet.has(e.projectId)) series[keep.indexOf(e.projectId)].values[idx] += e.minutes;
    else other.values[idx] += e.minutes;
  }
  if (other.values.some((v) => v > 0)) series.push(other);
  // Volgorde in de stapel: vaste volgorde van projecten (op naam), Overig altijd bovenaan
  const named = series.filter((s) => s.key !== '_other').sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  return {
    categories: weekStarts.map((d) => `wk ${isoWeek(d)}`),
    categoryTitles: weekStarts.map((d) => `Week ${isoWeek(d)} · ${fmtDateShort(d)} – ${fmtDateShort(addDays(d, 6))}`),
    weekStarts,
    series: [...named, ...series.filter((s) => s.key === '_other')],
  };
}

export function totalsBy(entries, keyFn) {
  const m = new Map();
  for (const e of entries) { const k = keyFn(e); m.set(k, (m.get(k) || 0) + e.minutes); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

/** Cumulatieve uren per dag (voor burn-up) */
export function burnup(p, now = new Date()) {
  const st = projectStats(p, now);
  const es = st.entries.slice().reverse();
  if (!st.start && !es.length) return null;
  const start = st.start || startOfDay(es[0].start);
  const lastDay = startOfDay(now);
  const days = Math.max(1, daysBetween(start, lastDay) + 1);
  const byDay = new Map();
  for (const e of es) { const k = dateKey(e.start); byDay.set(k, (byDay.get(k) || 0) + e.minutes); }
  const points = [];
  let acc = 0;
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i);
    acc += byDay.get(dateKey(d)) || 0;
    points.push({ date: d, value: acc });
  }
  return { stats: st, start, points };
}

/** Geplande uren per week (fasebudget gelijk verdeeld over de looptijd van de fase). */
export function plannedPerWeek(projects, weekStarts) {
  const out = weekStarts.map(() => 0);
  for (const p of projects) {
    if (p.archived || p.status === 'idee') continue;
    const blocks = (p.phases || []).filter((ph) => ph.start && ph.end && +ph.budgetHours > 0);
    const useBlocks = blocks.length ? blocks : (p.startDate && p.endDate && +p.budgetHours > 0 ? [{ start: p.startDate, end: p.endDate, budgetHours: p.budgetHours }] : []);
    for (const b of useBlocks) {
      const s = parseDateKey(b.start);
      const e = parseDateKey(b.end);
      const days = Math.max(1, daysBetween(s, e) + 1);
      const perDay = (+b.budgetHours * 60) / days;
      weekStarts.forEach((ws, i) => {
        const we = addDays(ws, 6);
        const overlap = Math.max(0, daysBetween(s > ws ? s : ws, e < we ? e : we) + 1);
        if (s <= we && e >= ws) out[i] += overlap * perDay;
      });
    }
  }
  return out;
}
