// Budgetmodule: het rekenwerk om uren (en euro's) in te schatten, met kansen in plaats van één getal.
// Alleen berekeningen. Het scherm staat in views/budget.js.
//
// Hoe het werkt, in het kort:
//  1. Startpunt: de uren uit het voorbeeldproject, per fase (templates.js).
//  2. Antwoorden op een paar vragen maken fasen groter of kleiner (QUESTIONS hieronder).
//  3. Jullie eigen ervaring: wat kostten afgeronde fasen echt? (experience in plan.js)
//  4. Per fase een laagste, waarschijnlijke en hoogste waarde (driepuntsschatting, PERT).
//  5. Alles bij elkaar geeft een kansverdeling. Het advies is het aantal uren waarmee je in 80% van de gevallen uitkomt.
//
// De factoren zijn vuistregels, geen wetenschap. Pas ze hier aan als jullie ervaring anders is.

import { state } from './store.js';
import { projectStats, phaseStats, phaseWork } from './stats.js';
import { experience, planSettings } from './plan.js';
import { templateByKey, phaseKind, guessTemplate } from './templates.js';
import { clamp, sum } from './util.js';

/* ---------- Vragen ---------- */
// kinds  = factor op de uren van dat soort fase; all = factor op alle fasen; spread = factor op de onzekerheid
export const QUESTIONS = [
  {
    key: 'partijen', q: 'Met hoeveel afdelingen of partijen moet je afstemmen?',
    options: ['Eén', '2 of 3', '4 of meer'], say: ['afstemmen met één partij', 'afstemmen met 2 of 3 partijen', 'afstemmen met 4 of meer partijen'],
    kinds: { voorbereiden: [0.85, 1, 1.3], ontwerp: [0.9, 1, 1.2], contract: [0.9, 1, 1.25], live: [0.85, 1, 1.3], nazorg: [0.9, 1, 1.2] }, spread: [0.95, 1, 1.15],
  },
  {
    key: 'koppelingen', q: 'Hoeveel systemen of databronnen zijn erbij betrokken?',
    options: ['0 of 1', '2 of 3', '4 of meer'], say: ['hooguit één systeem of databron', '2 of 3 systemen of databronnen', '4 of meer systemen of databronnen'],
    kinds: { ontwerp: [0.95, 1, 1.15], bouwen: [0.85, 1, 1.35], testen: [0.85, 1, 1.3] }, spread: [0.9, 1, 1.15],
  },
  {
    key: 'gebruikers', q: 'Hoeveel mensen gaan ermee werken?',
    options: ['Tot 25', '25 tot 250', 'Meer dan 250'], say: ['tot 25 gebruikers', '25 tot 250 gebruikers', 'meer dan 250 gebruikers'],
    kinds: { testen: [0.9, 1, 1.2], live: [0.8, 1, 1.35], nazorg: [0.8, 1, 1.35] }, spread: [1, 1, 1.05],
  },
  {
    key: 'ervaring', q: 'Heeft het team zoiets al eens gedaan?',
    options: ['Ja, vaker', 'Deels', 'Nee, dit is nieuw'], say: ['het team heeft dit vaker gedaan', 'het team heeft dit deels eerder gedaan', 'dit is nieuw voor het team'], all: [0.85, 1, 1.25], spread: [0.8, 1, 1.4], running: true,
  },
  {
    key: 'duidelijkheid', q: 'Hoe duidelijk is wat er moet komen?',
    options: ['Heel duidelijk', 'Grotendeels', 'Nog vaag'], say: ['het is heel duidelijk wat er moet komen', 'het is grotendeels duidelijk wat er moet komen', 'het is nog vaag wat er moet komen'], all: [0.95, 1, 1.15], spread: [0.75, 1, 1.5], running: true,
  },
];
export const DEFAULT_ANSWERS = Object.fromEntries(QUESTIONS.map((x) => [x.key, 1]));
export const CERTAINTY = { zeker: { label: 'Zeker', spread: 0.6 }, redelijk: { label: 'Redelijk', spread: 1 }, onzeker: { label: 'Onzeker', spread: 1.6 } };

const LOW = 0.15; // laagste waarde: 15% onder de waarschijnlijke
const HIGH = 0.6; // hoogste waarde: 60% erboven. Uitloop komt vaker voor dan meeval
const RHO = 0.5; // tegenvallers komen samen: loopt de ene fase uit, dan de andere vaak ook

/* ---------- Kansrekening ---------- */
/** Kans dat een standaardnormale waarde onder z ligt. */
export function normCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804 * Math.exp((-z * z) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}
/** Omgekeerd: welke z hoort bij kans p? (halveren; ruim nauwkeurig genoeg) */
export function normInv(p) {
  let a = -6;
  let b = 6;
  for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (normCdf(m) < p) a = m; else b = m; }
  return (a + b) / 2;
}
/** Scheve verdeling (lognormaal): uren kunnen veel hoger uitvallen, maar nooit onder nul. */
export function logDist(median, cv) {
  const s = Math.sqrt(Math.log(1 + cv * cv)) || 1e-6;
  return {
    median, s,
    quantile: (p) => (median <= 0 ? 0 : median * Math.exp(s * normInv(clamp(p, 0.001, 0.999)))),
    cdf: (x) => (median <= 0 ? 1 : x <= 0 ? 0 : normCdf(Math.log(x / median) / s)),
    pdf: (x) => (x <= 0 ? 0 : Math.exp(-0.5 * (Math.log(x / median) / s) ** 2) / (x * s * Math.sqrt(2 * Math.PI))),
  };
}
/** Spreiding van een som van onderdelen die deels samen op en neer gaan. */
function combine(sds) {
  const sq = sum(sds, (x) => x * x);
  const all = sum(sds) ** 2;
  return Math.sqrt(sq + RHO * (all - sq));
}

/* =========================================================
   Schatting
   ========================================================= */
/**
 * parts = [{ name, kind, likely (uren), certainty, fixed (uren die al gemaakt zijn) }]
 * bias  = true voor een nieuw project: dan telt mee dat uitloop vaker voorkomt dan meeval.
 */
export function estimate(parts, { spread = 1, bias = true } = {}) {
  const rows = parts.map((p) => {
    const s = clamp(spread * (CERTAINTY[p.certainty]?.spread || 1), 0.2, 3.5);
    const likely = Math.max(0, +p.likely || 0);
    const low = likely * (1 - Math.min(0.6, LOW * s));
    const high = likely * (1 + HIGH * s);
    const mean = bias ? (low + 4 * likely + high) / 6 : likely;
    const sd = (high - low) / 6;
    const d = logDist(mean, mean ? sd / mean : 0);
    return { ...p, likely, low: d.quantile(0.1), high: d.quantile(0.9), mean, sd, fixed: +p.fixed || 0 };
  });
  const fixed = sum(rows, (r) => r.fixed);
  const mean = sum(rows, (r) => r.mean);
  const sd = combine(rows.map((r) => r.sd));
  const cv = mean ? sd / mean : 0;
  const d = logDist(bias ? mean / Math.sqrt(1 + cv * cv) : mean, cv);
  const v = rows.map((r) => r.sd * ((1 - RHO) * r.sd + RHO * sum(rows, (x) => x.sd))); // aandeel in de totale onzekerheid
  const vt = sum(v) || 1;
  rows.forEach((r, i) => { r.share = v[i] / vt; });
  return {
    rows, fixed, likely: sum(rows, (r) => r.likely) + fixed, mean: mean + fixed, sd, cv,
    quantile: (p) => fixed + d.quantile(p),
    chance: (hours) => (mean ? d.cdf(hours - fixed) : hours >= fixed ? 1 : 0),
    pdf: (x) => d.pdf(x - fixed),
  };
}

export const spreadOf = (answers, { running = false } = {}) => QUESTIONS.reduce((f, x) => (running && !x.running ? f : f * (x.spread?.[answers[x.key] ?? 1] ?? 1)), 1);
export const roundUp = (h, step = 5) => Math.ceil((h - 1e-6) / step) * step;

/**
 * Nieuw project: van soort project + antwoorden naar uren per fase, met de herkomst van elke stap.
 * overrides = uren die iemand zelf per fase heeft ingevuld (op volgorde).
 */
export function newProjectParts({ template, size = 'middel', answers = DEFAULT_ANSWERS, useExperience = true }) {
  const tpl = templateByKey(template) || templateByKey('algemeen');
  const base = tpl.hours[size] * (1 - planSettings().reserve);
  const all = sum(tpl.phases, (ph) => ph.share);
  let parts = tpl.phases.map((ph) => ({ kind: ph.kind, name: ph.name, likely: (base * ph.share) / all, certainty: 'redelijk' }));
  const trail = [{ label: `Voorbeeld: ${tpl.name.toLowerCase()}, ${{ klein: 'klein', middel: 'gemiddeld', groot: 'groot' }[size]}`, delta: base }];
  const step = (label, fn) => {
    const before = sum(parts, (p) => p.likely);
    parts = parts.map((p) => ({ ...p, likely: p.likely * fn(p) }));
    const delta = sum(parts, (p) => p.likely) - before;
    if (Math.abs(delta) >= 0.5) trail.push({ label, delta });
  };
  for (const x of QUESTIONS) {
    const a = answers[x.key] ?? 1;
    step(x.say[a].replace(/^./, (c) => c.toUpperCase()), (p) => (x.all?.[a] ?? 1) * (x.kinds?.[p.kind]?.[a] ?? 1));
  }
  const ex = experience();
  if (useExperience && ex.n) step(`Eigen ervaring (${ex.n} ${ex.n === 1 ? 'afgeronde fase' : 'afgeronde fasen'})`, (p) => ex.factor(p.kind));
  return { parts, trail, experience: ex };
}

/**
 * Bestaand project: wat al gemaakt is ligt vast, alleen het resterende werk is onzeker.
 * Kostte het werk tot nu toe meer dan gepland, dan rekent de app dat door in de rest.
 */
export function runningParts(p) {
  const s = projectStats(p);
  const factor = s.fc?.factor ?? 1;
  const tagged = sum(p.phases || [], (ph) => phaseStats(p, ph).spent);
  const parts = (p.phases || []).map((ph, i) => {
    const st = phaseStats(p, ph);
    const w = phaseWork(p, ph);
    const kind = ph.kind || phaseKind(ph.name, i, p.phases.length);
    if (ph.doneAt) return { id: ph.id, kind, name: ph.name, fixed: st.spent / 60, likely: 0, certainty: 'zeker', done: true };
    const budget = st.budget / 60 || w.total || 0;
    const left = w.pct != null ? budget * (1 - w.pct) * factor : Math.max(budget - st.spent / 60, st.spent ? budget * 0.1 : budget);
    return { id: ph.id, kind, name: ph.name, fixed: st.spent / 60, likely: left, certainty: 'redelijk', done: false };
  });
  const loose = (s.spent - tagged) / 60; // uren zonder fase
  if (loose > 0.05) parts.push({ kind: null, name: 'Uren zonder fase', fixed: loose, likely: 0, certainty: 'zeker', done: true });
  return parts;
}

/** Resterend werk van een lopend project als kansverdeling (minuten). Zonder stappenplan is de onzekerheid groter. */
export function remainingDist(p, s = projectStats(p)) {
  const answers = p.estimate?.answers || DEFAULT_ANSWERS;
  const left = s.fc ? s.fc.workLeft : s.budget ? s.remaining : null;
  if (left == null) return null;
  let cv = 0.3;
  if (s.fc) {
    const e = estimate(runningParts(p), { spread: spreadOf(answers, { running: true }), bias: false });
    cv = clamp(e.cv || 0, 0.1, 0.6);
  }
  return { left, cv, dist: logDist(left, cv) };
}

const PACE_CV = 0.15; // het tempo per week schommelt ook

/** Kans dat het werk af is op `end` bij een tempo van `pace` minuten per week. */
export function dateChance(p, end, pace, s = projectStats(p), left = null) {
  const r = remainingDist(p, s);
  if (!r || !(pace > 0) || !end) return null;
  const weeks = (end - new Date(new Date().setHours(0, 0, 0, 0))) / (7 * 86400000);
  if (weeks <= 0) return (left ?? r.left) <= 0 ? 1 : 0;
  return logDist(left ?? r.left, Math.hypot(r.cv, PACE_CV)).cdf(pace * weeks);
}
/** Hoeveel weken zijn er nodig om met kans `p` klaar te zijn? */
export function weeksFor(p, pace, chance = 0.8, s = projectStats(p), left = null) {
  const r = remainingDist(p, s);
  if (!r || !(pace > 0)) return null;
  return logDist(left ?? r.left, Math.hypot(r.cv, PACE_CV)).quantile(chance) / pace;
}
/** Kans dat het totaal binnen het urenbudget blijft. */
export function budgetChance(p, budgetMinutes = null, s = projectStats(p)) {
  const b = budgetMinutes ?? s.budget;
  const r = remainingDist(p, s);
  if (!r || !b || !s.fc?.useHours) return null;
  return r.dist.cdf(b - s.spent);
}
/** Kans netjes afronden: op 5%, en nooit doen alsof iets helemaal zeker is. */
export const chanceText = (c) => (c == null ? '' : c >= 0.95 ? 'meer dan 95%' : c <= 0.05 ? 'minder dan 5%' : `± ${Math.round(c * 20) * 5}%`);

/* ---------- Geld ---------- */
/** extras = [{ name, amount, per: 'eenmalig' | 'maand', months }] */
export function moneyTotal({ hours, rate = 0, extras = [] }) {
  const labour = hours * (+rate || 0);
  const other = sum(extras, (x) => (+x.amount || 0) * (x.per === 'maand' ? Math.max(1, +x.months || 1) : 1));
  return { labour, other, total: labour + other };
}
export const fmtEuro = (n) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Math.round(n || 0));
export const defaultRate = () => +state.db.settings.hourlyRate || 0;

/** Ter vergelijking: afgeronde projecten van hetzelfde soort, met wat ze echt kostten. */
export function comparable(template) {
  return state.db.projects.filter((p) => p.status === 'afgerond').map((p) => ({ p, s: projectStats(p), t: p.plan?.template || guessTemplate(p.name, p.description)?.key }))
    .filter((x) => x.t === template && x.s.spent > 0).map((x) => ({ project: x.p, hours: x.s.spent / 60, budget: x.s.budget / 60 }));
}
