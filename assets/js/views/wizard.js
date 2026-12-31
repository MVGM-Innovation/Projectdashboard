// Slimme projectstart: in drie stappen van idee naar een compleet plan (fasen, stappen, datums, uren, verdeling).
// Werkt voor een nieuw project én om een bestaand project alsnog een planning of stappenplan te geven.

import {
  state, me, save, projectById, sortedProjects, nextProjectCode, nextProjectColor, personName,
} from '../store.js';
import * as ops from '../ops.js';
import {
  TEMPLATES, templateByKey, guessTemplate, phaseGuide, phaseKind,
} from '../templates.js';
import {
  calcSchedule, spreadSteps, assignSteps, distribute, freeHours, capacityOf, planSettings, templateFromProject, experience, newPhaseId,
} from '../plan.js';
import { nextWorkday, workdaysBetween } from '../calendar.js';
import { projectStats } from '../stats.js';
import {
  esc, addDays, dateKey, daysBetween, fmtDate, fmtDateShort, fmtNum, parseDateKey, plural, sum, uid, startOfDay,
} from '../util.js';
import {
  icon, avatar, openModal, toast, busy,
} from '../ui.js';
import { guardWrite } from './diagnose.js';
import { saveWithUndo } from './advice.js';
import { openEstimator } from './budget.js';
import { chanceText } from '../estimate.js';

const SIZES = [['klein', 'Klein'], ['middel', 'Gemiddeld'], ['groot', 'Groot']];
const nice = (n) => fmtNum(Math.round(n));
const weeksText = (days) => (days < 10 ? plural(days, 'werkdag', 'werkdagen') : `± ${plural(Math.round(days / 5), 'week', 'weken')}`);

/* =========================================================
   Staat
   ========================================================= */
function initial(project, { status = null, estimate = null } = {}) {
  const phases = project?.phases || [];
  const datedPhases = phases.length > 0 && phases.every((ph) => ph.start && ph.end);
  const today = startOfDay(new Date());
  const s = project ? projectStats(project) : null;
  return {
    mode: !project ? 'nieuw' : datedPhases ? 'stappen' : 'plan',
    step: 1,
    status,
    project,
    name: project?.name || '', client: project?.client || '', description: project?.description || '',
    tpl: project?.plan?.template || null, tplChosen: !!project?.plan?.template,
    size: 'middel', hours: s?.budget ? Math.round(s.budget / 60) : null, hoursTouched: !!s?.budget,
    start: project?.startDate && parseDateKey(project.startDate) > today ? project.startDate : dateKey(nextWorkday(addDays(today, project ? 0 : 1))),
    deadlineOn: !!project?.endDate && parseDateKey(project.endDate) > today, deadline: project?.endDate || '',
    weekly: null, weeklyTouched: false,
    owner: project?.owner || me(), members: [...new Set([...(project?.members || []), project?.owner || me()])],
    phases: [], built: '', est: null,
    ...(estimate ? { name: estimate.name, tpl: estimate.template, tplChosen: true, size: estimate.info.size, hours: estimate.hours, hoursTouched: true, est: estimate, step: estimate.name ? 2 : 1 } : {}),
  };
}

const source = (w) => {
  if (String(w.tpl).startsWith('project:')) { const p = projectById(w.tpl.slice(8)); if (p) return templateFromProject(p); }
  return templateByKey(w.tpl) || templateByKey('algemeen');
};

function suggestHours(w) {
  const src = source(w);
  if (src.fromProject) return src.totalHours;
  const base = src.hours[w.size];
  const all = sum(src.phases, (ph) => ph.share);
  const ex = experience();
  return Math.round((base * sum(src.phases, (ph) => (ph.share / all) * ex.factor(ph.kind))) / 5) * 5;
}

function teamFree(w) {
  const logins = w.members.length ? w.members : [w.owner];
  const free = freeHours(logins, { from: parseDateKey(w.start) || new Date(), weeks: 8, exclude: w.project?.id || null });
  return { free, total: sum([...free.values()]), logins };
}

/** Voorstel: wat er vrij is, maar niemand voor meer dan 40% van zijn projecttijd. */
function suggestWeekly(w) {
  const { free, logins } = teamFree(w);
  return Math.max(4, Math.round(sum(logins, (l) => Math.min(free.get(l) || 0, capacityOf(l) * 0.4))));
}

/** Zet het voorbeeld om in fasen met stappen (alleen opnieuw als het soort project verandert). */
function buildPhases(w) {
  if (w.est && w.est.template !== w.tpl) w.est = null; // ander soort project: de schatting past niet meer
  const key = `${w.mode}|${w.tpl}|${w.est?.info.at || ''}`;
  if (w.built === key) return;
  w.built = key;
  if (w.mode === 'stappen') {
    const tpl = templateByKey(w.tpl);
    const today = dateKey(new Date());
    const used = new Set(state.db.tasks.filter((t) => t.projectId === w.project.id).map((t) => t.title.toLowerCase()));
    const list = w.project.phases;
    const kinds = list.map((ph, i) => ph.kind || phaseKind(ph.name, i, list.length));
    w.phases = list.map((ph, i) => {
      const has = state.db.tasks.some((t) => t.phaseId === ph.id);
      const guide = phaseGuide(tpl, kinds[i]);
      // Heeft het project een aparte nazorg-fase, dan horen die stappen daar en niet dubbel bij de livegang
      const later = kinds[i] === 'live' && kinds.includes('nazorg') ? new Set(phaseGuide(tpl, 'nazorg').steps.map((x) => x[0].toLowerCase())) : new Set();
      const steps = has ? [] : guide.steps.filter(([t]) => !used.has(t.toLowerCase()) && !later.has(t.toLowerCase()) && !(later.size && /opvangen|overdragen|terugblik/i.test(t)));
      steps.forEach(([t]) => used.add(t.toLowerCase()));
      return {
        id: ph.id, name: ph.name, kind: kinds[i], hours: +ph.budgetHours || 0, start: ph.start, end: ph.end, milestone: '',
        done: !!ph.doneAt || (!has && ph.end < today), locked: !!ph.doneAt, has,
        steps: steps.map(([title, weight, role]) => ({ id: uid('s'), title, weight, role: role || null, on: true, assignee: null })),
      };
    });
    // Geen aparte fase voor de livegang? Dan horen die stappen bij de laatste fase.
    const last = w.phases[w.phases.length - 1];
    if (!kinds.includes('live') && !kinds.includes('nazorg') && !last.done && !last.has) {
      for (const [title, weight, role] of phaseGuide(tpl, 'live').steps) {
        if (!used.has(title.toLowerCase())) last.steps.push({ id: uid('s'), title, weight, role: role || null, on: true, assignee: null });
      }
    }
    return;
  }
  const own = w.mode === 'plan' && w.project.phases.length ? w.project.phases : null; // eigen fasen zonder datums
  const src = source(w);
  const base = own ? own.map((ph, i) => { const kind = ph.kind || phaseKind(ph.name, i, own.length); const g = phaseGuide(src, kind); return { ...g, id: ph.id, kind, name: ph.name, share: +ph.budgetHours || g.share || 15 }; }) : src.phases;
  const used = new Set();
  w.phases = base.map((ph, i) => ({
    id: ph.id || newPhaseId(), name: ph.name, kind: ph.kind, share: (!own && w.est?.shares[i]) || ph.share, milestone: ph.milestone || '', done: false,
    steps: (ph.steps || []).filter(([t]) => { const k = t.toLowerCase(); if (used.has(k)) return false; used.add(k); return true; })
      .map(([title, weight, role]) => ({ id: uid('s'), title, weight, role: role || null, on: true, assignee: null })),
  }));
}

/** Rekent alles door: uren per fase en stap, datums en wie wat doet. */
function compute(w) {
  if (w.hours == null || !w.hoursTouched) w.hours = suggestHours(w);
  if (!w.weeklyTouched) w.weekly = suggestWeekly(w);
  buildPhases(w);
  let plan = null;
  if (w.mode !== 'stappen') {
    const weights = w.phases.map((ph) => ph.share);
    plan = calcSchedule({ hours: w.hours, weekly: w.weekly, start: parseDateKey(w.start), deadline: w.deadlineOn && w.deadline ? parseDateKey(w.deadline) : null, weights, net: w.est && w.est.hours === w.hours ? w.est.net : null });
    const hrs = distribute(plan.net, weights);
    w.phases.forEach((ph, i) => { ph.hours = hrs[i]; ph.start = dateKey(plan.phases[i].start); ph.end = dateKey(plan.phases[i].end); });
  }
  const today = new Date();
  const flat = [];
  for (const ph of w.phases) {
    const on = ph.done ? [] : ph.steps.filter((x) => x.on && x.title.trim());
    if (!on.length) continue;
    const est = distribute(ph.hours || on.length * 4, on.map((x) => x.weight || 2), { step: ph.hours && ph.hours < on.length * 1.5 ? 0.5 : 1 });
    const from = parseDateKey(ph.start) > today ? parseDateKey(ph.start) : today;
    const end = parseDateKey(ph.end) > from ? parseDateKey(ph.end) : addDays(from, 7);
    const dues = spreadSteps(est, w.mode === 'stappen' ? from : parseDateKey(ph.start), end);
    on.forEach((x, i) => { x.estimate = est[i]; x.due = dateKey(dues[i]); x.phaseId = ph.id; flat.push(x); });
  }
  const who = assignSteps(flat, { owner: w.owner, members: w.members });
  flat.forEach((x, i) => { x.who = x.assignee && (w.members.includes(x.assignee) || x.assignee === w.owner) ? x.assignee : who[i]; });
  return { plan, steps: flat };
}

/* =========================================================
   Stap 1: wat ga je doen?
   ========================================================= */
function typeCards(w) {
  const guess = guessTemplate(w.name, w.description);
  if (!w.tplChosen) w.tpl = guess?.key || w.tpl;
  const examples = sortedProjects({ includeArchived: true }).filter((p) => (p.phases || []).length > 1 && p.id !== w.project?.id);
  const fromProject = String(w.tpl || '').startsWith('project:');
  return `<div class="type-grid" role="radiogroup" aria-label="Soort project">${TEMPLATES.map((t) => `<button type="button" class="type${w.tpl === t.key ? ' on' : ''}" role="radio" aria-checked="${w.tpl === t.key}" data-tpl="${t.key}"><span class="type-ic">${icon(t.icon)}</span><span><b>${esc(t.name)}</b><small>${esc(t.example)}</small></span>${w.tpl === t.key && !w.tplChosen && guess ? '<span class="tag">herkend</span>' : ''}</button>`).join('')}</div>
    ${examples.length ? `<label class="field like-field"><span>Of maak het net als een eerder project</span><select data-like><option value="">— Kies een project —</option>${examples.map((p) => `<option value="project:${esc(p.id)}"${w.tpl === `project:${p.id}` ? ' selected' : ''}>${esc(p.name)}${p.status === 'afgerond' ? ' (met de werkelijke uren)' : ''}</option>`).join('')}</select>${fromProject ? '<small class="hint">De fasen en stappen van dat project worden overgenomen.</small>' : ''}</label>` : ''}`;
}

function step1(w) {
  return `<div class="form">
    ${w.mode === 'nieuw' ? `<label class="field"><span>Hoe heet het project? <i class="req">*</i></span><input type="text" data-f="name" maxlength="120" value="${esc(w.name)}" placeholder="bijv. Nieuw huurdersportaal" autofocus></label>
    <div class="grid-2">
      <label class="field"><span>Voor wie doe je het?</span><input type="text" data-f="client" maxlength="120" value="${esc(w.client)}" placeholder="bijv. Property management"></label>
      <label class="field"><span>Wat is er straks beter?</span><input type="text" data-f="description" maxlength="1000" value="${esc(w.description)}" placeholder="bijv. Huurders regelen meer zelf"></label>
    </div>` : ''}
    <div class="field"><span>Wat voor soort project is het?</span><div data-types>${typeCards(w)}</div></div>
  </div>`;
}

/* =========================================================
   Stap 2: hoe groot en wanneer?
   ========================================================= */
function step2(w) {
  const people = [...state.db.people.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  const src = source(w);
  return `<div class="wiz-2"><div class="form">
    <div class="field"><span>Hoeveel werk is het?</span>
      <div class="row gap-s wrap">${src.fromProject ? '' : `<div class="seg">${SIZES.map(([k, l]) => `<button type="button" class="${!w.hoursTouched && w.size === k ? 'active' : ''}" data-size="${k}">${l}</button>`).join('')}</div>`}
      <span class="row gap-s"><input type="number" class="w-num" data-f="hours" min="4" step="5" value="${esc(w.hours)}" aria-label="Uren in totaal"><span class="muted">uur in totaal</span></span></div>
      <small class="hint">${src.fromProject ? `Zoveel uur ${src.useActual ? 'kostte' : 'is begroot voor'} ${esc(src.name)}.` : w.est && w.est.hours === w.hours ? `Uit de budgetmodule. Kans dat dit genoeg is: ${chanceText(w.est.info.level)}.` : 'Weet je het niet? Kies een grootte, of laat het uitrekenen met een paar vragen.'}</small>
      ${src.fromProject ? '' : `<div><button type="button" class="btn btn-ghost btn-sm" data-estimate>${icon('calculator')}Reken het preciezer uit</button></div>`}
    </div>
    <div class="grid-2">
      <label class="field"><span>Wanneer start je?</span><input type="date" data-f="start" value="${esc(w.start)}"></label>
      <div class="field"><span>Is er een harde einddatum?</span><div class="row gap-s"><div class="seg small"><button type="button" class="${w.deadlineOn ? '' : 'active'}" data-dl="0">Nee, reken uit</button><button type="button" class="${w.deadlineOn ? 'active' : ''}" data-dl="1">Ja</button></div></div>
        ${w.deadlineOn ? `<input type="date" data-f="deadline" value="${esc(w.deadline)}" aria-label="Einddatum">` : ''}</div>
    </div>
    <div class="field"><span>Wie werken eraan mee?</span>
      <div class="member-list">${people.map((x) => `<label class="member"><input type="checkbox" data-member value="${esc(x.login)}"${w.members.includes(x.login) ? ' checked' : ''}>${avatar(x.login, { size: 24 })}<span>${esc(x.name)}</span></label>`).join('')}</div>
      <div class="row gap-s add-member"><input type="text" data-new-login placeholder="Collega toevoegen: GitHub-gebruikersnaam" spellcheck="false" aria-label="Collega toevoegen"><button type="button" class="btn btn-ghost" data-add-login aria-label="Toevoegen">${icon('plus')}</button></div>
    </div>
    <div class="grid-2">
      <label class="field"><span>Projectleider</span><select data-f="owner">${people.map((x) => `<option value="${esc(x.login)}"${x.login === w.owner ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Uren per week, samen</span><input type="number" data-f="weekly" min="1" step="1" value="${esc(w.weekly)}"></label>
    </div>
  </div>
  <aside class="calc" data-calc aria-live="polite"></aside></div>`;
}

function calcPanel(w, { plan }) {
  const { total } = teamFree(w);
  const n = Math.max(1, w.members.length);
  const ex = experience();
  const learned = !source(w).fromProject && !w.hoursTouched && Math.abs(suggestHours(w) / source(w).hours[w.size] - 1) >= 0.03 ? suggestHours(w) / source(w).hours[w.size] : null;
  const o = plan.options;
  const late = w.deadlineOn && parseDateKey(w.deadline) <= parseDateKey(w.start);
  const fixes = [
    o.deadline ? `<button type="button" class="btn btn-ghost btn-sm" data-fix="deadline" data-v="${dateKey(o.deadline)}">Einddatum naar ${esc(fmtDateShort(o.deadline))}</button>` : '',
    o.weekly && o.weekly > w.weekly && o.weekly <= Math.max(total, w.weekly) * 1.6 ? `<button type="button" class="btn btn-ghost btn-sm" data-fix="weekly" data-v="${o.weekly}">${o.weekly} u per week eraan werken${o.weekly > total * 1.05 ? ` (er is ± ${nice(total)} u vrij)` : ''}</button>` : '',
    o.hours && o.hours < w.hours && o.hours >= 8 ? `<button type="button" class="btn btn-ghost btn-sm" data-fix="hours" data-v="${o.hours}">Kleiner maken: ${o.hours} u</button>` : '',
  ].filter(Boolean).join('');
  const verdict = late ? { tone: 'critical', t: 'Einddatum klopt niet', d: 'De einddatum moet na de start liggen.' }
    : !w.deadlineOn ? { tone: 'good', t: `Klaar rond ${fmtDate(plan.end, { day: 'numeric', month: 'long', year: 'numeric' })}`, d: '' }
      : plan.verdict === 'goed' ? { tone: 'good', t: `${fmtDate(plan.end, { day: 'numeric', month: 'long' })} is haalbaar`, d: '' }
        : plan.verdict === 'krap' ? { tone: 'warning', t: `${fmtDate(plan.end, { day: 'numeric', month: 'long' })} is krap`, d: 'Het past net, maar bij één tegenvaller haal je het niet.' }
          : { tone: 'critical', t: `${fmtDate(plan.end, { day: 'numeric', month: 'long' })} is niet haalbaar`, d: `Er is ± ${weeksText(plan.need).replace('± ', '')} werk en er zijn ${weeksText(Math.max(0, workdaysBetween(plan.start, plan.end))).replace('± ', '')} tijd.` };
  const tight = w.weekly > total * 1.05;
  const colors = ['#015b75', '#0a8fb3', '#7fb8c8', '#dfb15c', '#cf9d42', '#9aabb8'];
  return `<h3>De app rekent uit</h3>
    <div class="calc-verdict tone-${verdict.tone}"><b>${esc(verdict.t)}</b>${verdict.d ? `<span>${esc(verdict.d)}</span>` : ''}${fixes && !late ? `<div class="calc-fix"><span>Zo past het wel:</span>${fixes}</div>` : ''}</div>
    ${late ? '' : `<div class="calc-strip" aria-hidden="true">${w.phases.map((ph, i) => `<span style="flex:${Math.max(1, plan.phases[i].days)};background:${colors[i % colors.length]}"></span>`).join('')}${plan.spareDays ? `<span class="spare" style="flex:${plan.spareDays}"></span>` : ''}</div>
    <ul class="calc-phases">${w.phases.map((ph, i) => `<li><i style="background:${colors[i % colors.length]}"></i><span>${esc(ph.name)}</span><b>${nice(ph.hours)} u</b><span class="muted">tot ${esc(fmtDateShort(ph.end))}</span></li>`).join('')}${plan.spareDays ? `<li class="muted"><i class="spare"></i><span>Speling</span><b>${nice(plan.reserveHours)} u</b><span class="muted">${plural(plan.spareDays, 'dag', 'dagen')}</span></li>` : ''}</ul>`}
    <dl class="calc-rows">
      <div><dt>Doorlooptijd</dt><dd>${esc(weeksText(plan.planDays))} werk</dd></div>
      <div><dt>Per persoon</dt><dd>± ${nice(plan.perWeek / n)} u per week</dd></div>
      <div class="${tight ? 'text-warning' : ''}"><dt>Vrij in het team</dt><dd>± ${nice(total)} u per week</dd></div>
    </dl>
    ${tight ? `<p class="hint text-warning">Je rekent met ${nice(w.weekly)} u per week. Dat is meer dan er vrij is naast de andere projecten.</p>` : ''}
    <p class="hint">Weekenden en feestdagen zijn overgeslagen. ${plan.spareDays && plan.verdict === 'goed' ? `Er zit ${w.est && w.est.hours === w.hours ? '' : `${Math.round(planSettings().reserve * 100)}% `}speling in voor tegenvallers.` : 'Er zijn te weinig dagen over voor tegenvallers.'}${learned ? ` Jullie afgeronde fasen kostten ${learned > 1 ? 'meer' : 'minder'} uren dan begroot. Daarom is de schatting ${Math.round(Math.abs(learned - 1) * 100)}% ${learned > 1 ? 'hoger' : 'lager'}.` : ''}</p>`;
}

/* =========================================================
   Stap 3: klopt het plan?
   ========================================================= */
function step3(w, { steps }) {
  const people = [...new Set([w.owner, ...w.members])];
  const opts = (sel) => people.map((l) => `<option value="${esc(l)}"${l === sel ? ' selected' : ''}>${esc(personName(l))}</option>`).join('');
  return `<div class="wiz-3">
    <p class="wiz-sum" data-sum></p>
    ${w.mode === 'stappen' ? `<div class="field"><span>Welk voorbeeld past het best?</span><select data-tpl-select class="w-auto">${TEMPLATES.map((t) => `<option value="${t.key}"${w.tpl === t.key ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>` : ''}
    ${w.phases.map((ph, i) => `<section class="wp${ph.done ? ' done' : ''}" data-ph="${i}">
      <header>
        <span class="sp-dot">${ph.done ? icon('check') : i + 1}</span>
        ${w.mode === 'stappen' ? `<b class="wp-name">${esc(ph.name)}</b>` : `<input type="text" class="wp-name" data-ph-name value="${esc(ph.name)}" maxlength="80" aria-label="Naam van fase ${i + 1}">`}
        <span class="wp-meta" data-ph-meta></span>
        ${w.mode === 'stappen' ? (ph.locked ? '<span class="tag">afgerond</span>' : `<label class="check small"><input type="checkbox" data-ph-done${ph.done ? ' checked' : ''}><span>Is al klaar</span></label>`)
          : `<button type="button" class="icon-btn" data-ph-del aria-label="Fase ${esc(ph.name)} verwijderen" title="Fase weglaten"${w.phases.length < 2 ? ' disabled' : ''}>${icon('x')}</button>`}
      </header>
      ${ph.done ? '' : `<ul class="wp-steps">${ph.steps.map((x, j) => `<li data-st="${j}" class="${x.on ? '' : 'off'}">
        <input type="checkbox" data-st-on${x.on ? ' checked' : ''} aria-label="Stap meenemen">
        <input type="text" data-st-title value="${esc(x.title)}" maxlength="300" aria-label="Stap">
        <select data-st-who aria-label="Voor wie">${opts(x.who || x.assignee || w.owner)}</select>
        <span class="wp-due" data-st-due></span>
      </li>`).join('')}</ul>
      ${ph.has ? '<p class="hint">Deze fase heeft al stappen. Die blijven zoals ze zijn.</p>' : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-st-add>${icon('plus')}Stap toevoegen</button>`}
    </section>`).join('')}
    ${steps.length ? '' : '<p class="notice warning">Er zijn geen stappen gekozen.</p>'}
  </div>`;
}

function refreshStep3(el, w, r) {
  const sumEl = el.querySelector('[data-sum]');
  if (!sumEl) return;
  const end = r.plan ? r.plan.end : w.project?.endDate;
  const per = new Map();
  for (const x of r.steps) per.set(x.who, (per.get(x.who) || 0) + x.estimate);
  sumEl.innerHTML = `<b>${plural(w.phases.filter((p) => !p.done).length, 'fase', 'fasen')} en ${plural(r.steps.length, 'stap', 'stappen')}</b>${end ? `, klaar op <b>${esc(fmtDate(end))}</b>` : ''}. Haal weg wat niet past en verander wat anders is.<span class="wiz-who">${[...per].map(([l, h]) => `<span class="chip">${avatar(l, { size: 20 })}${esc(personName(l))} <b>${nice(h)} u</b></span>`).join('')}</span>`;
  el.querySelectorAll('[data-ph]').forEach((sec) => {
    const ph = w.phases[+sec.dataset.ph];
    sec.querySelector('[data-ph-meta]').textContent = `${fmtDateShort(ph.start)} – ${fmtDateShort(ph.end)}${ph.hours ? ` · ${nice(ph.hours)} u` : ''}`;
    sec.querySelectorAll('[data-st]').forEach((li) => {
      const x = ph.steps[+li.dataset.st];
      li.classList.toggle('off', !x.on);
      li.querySelector('[data-st-due]').textContent = x.on && x.due ? `${fmtDateShort(x.due)} · ${String(x.estimate).replace('.', ',')} u` : '';
      if (x.who && !x.assignee) li.querySelector('[data-st-who]').value = x.who;
    });
  });
}

/* =========================================================
   Venster
   ========================================================= */
export function openWizard(project = null, { status = null, estimate = null } = {}) {
  if (!guardWrite()) return;
  const w = initial(project, { status, estimate });
  if (w.mode === 'stappen') { w.step = 3; if (!w.tpl || String(w.tpl).startsWith('project:')) w.tpl = (guessTemplate(w.name, w.description) || templateByKey('algemeen')).key; }
  const title = { nieuw: 'Nieuw project', plan: `Planning voor ${w.name}`, stappen: `Stappenplan voor ${w.name}` }[w.mode];
  const labels = ['Wat ga je doen?', 'Hoe groot en wanneer?', 'Klopt het plan?'];

  openModal({
    title, size: 'xl', dismissable: false, body: '<div data-wiz></div>', footer: '<div class="wiz-foot" data-foot></div>',
    onMount: (el, api) => {
      const body = el.querySelector('[data-wiz]');
      const foot = el.querySelector('[data-foot]');
      let result = null;

      const recalc = () => {
        result = compute(w);
        const panel = body.querySelector('[data-calc]');
        if (panel) panel.innerHTML = calcPanel(w, result);
        const wk = body.querySelector('[data-f=weekly]');
        if (wk && !w.weeklyTouched && document.activeElement !== wk) wk.value = w.weekly;
        const hr = body.querySelector('[data-f=hours]');
        if (hr && !w.hoursTouched && document.activeElement !== hr) hr.value = w.hours;
        refreshStep3(body, w, result);
      };
      const draw = () => {
        if (w.step > 1) result = compute(w);
        const dots = w.mode === 'stappen' ? '' : `<ol class="wiz-steps">${labels.map((l, i) => `<li class="${w.step === i + 1 ? 'on' : w.step > i + 1 ? 'done' : ''}"${w.step === i + 1 ? ' aria-current="step"' : ''}><span>${w.step > i + 1 ? icon('check') : i + 1}</span>${l}</li>`).join('')}</ol>`;
        body.innerHTML = dots + (w.step === 1 ? step1(w) : w.step === 2 ? step2(w) : step3(w, result));
        const last = w.step === 3;
        foot.innerHTML = `${w.step === 1 && w.mode === 'nieuw' ? '<button type="button" class="btn btn-ghost" data-manual>Liever zelf invullen</button>' : ''}${w.step > 1 && w.mode !== 'stappen' ? `<button type="button" class="btn btn-ghost" data-back>${icon('chevronLeft')}Terug</button>` : ''}<span class="grow"></span><button type="button" class="btn btn-ghost" data-cancel>Annuleren</button><button type="button" class="btn btn-primary" data-next>${last ? `${icon('check')}${w.mode === 'nieuw' ? 'Project aanmaken' : 'Opslaan'}` : `Volgende${icon('chevronRight')}`}</button>`;
        if (w.step > 1) recalc();
        el.querySelector('.modal-body').scrollTop = 0;
        body.querySelector('[autofocus]')?.focus();
      };

      const next = async (btn) => {
        if (w.step === 1) {
          if (!w.name.trim()) { const i = body.querySelector('[data-f=name]'); i.classList.add('invalid'); i.focus(); return; }
          if (!w.tpl) { toast('Kies nog het soort project. Twijfel je? Kies dan “Iets anders”.', 'info'); body.querySelector('[data-types]').scrollIntoView({ block: 'nearest' }); return; }
          w.step = 2; draw(); return;
        }
        if (w.step === 2) {
          if (!w.members.length) { toast('Kies minstens één persoon', 'error'); return; }
          if (!(w.hours > 0) || !(w.weekly > 0)) { toast('Vul het aantal uren in', 'error'); return; }
          if (!w.start) { toast('Kies een startdatum', 'error'); return; }
          if (w.deadlineOn && (!w.deadline || w.deadline <= w.start)) { toast('De einddatum moet na de start liggen', 'error'); return; }
          w.step = 3; draw(); return;
        }
        await busy(btn, () => finish(w, compute(w), api));
      };

      el.addEventListener('click', (e) => {
        const t = e.target.closest('button');
        if (!t) return;
        const d = t.dataset;
        if ('next' in d) next(t);
        else if ('back' in d) { w.step -= 1; draw(); } else if ('cancel' in d) api.close(null);
        else if ('manual' in d) { api.close(null); import('./projects.js').then((m) => m.openProjectModal(null, { status: w.status || 'actief', name: w.name })); } else if (d.tpl) { w.tpl = d.tpl; w.tplChosen = true; if (!w.project) w.hoursTouched = false; body.querySelector('[data-types]').innerHTML = typeCards(w); } else if (d.size) {
          w.size = d.size; w.hoursTouched = false; w.hours = null; w.est = null;
          body.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('active', b === t));
          recalc();
        } else if (d.dl) {
          w.deadlineOn = d.dl === '1';
          if (w.deadlineOn && !w.deadline) w.deadline = dateKey(result.plan.end);
          draw();
        } else if (d.fix) {
          if (d.fix === 'deadline') w.deadline = d.v;
          if (d.fix === 'weekly') { w.weekly = +d.v; w.weeklyTouched = true; }
          if (d.fix === 'hours') { w.hours = +d.v; w.hoursTouched = true; }
          draw();
        } else if ('estimate' in d) {
          openEstimator({ template: templateByKey(w.tpl)?.key || 'algemeen', name: w.name, size: w.size, onUse: (r) => { Object.assign(w, { est: r, tpl: r.template, tplChosen: true, size: r.info.size, hours: r.hours, hoursTouched: true }); draw(); } });
        } else if ('addLogin' in d) addLogin();
        else if ('phDel' in d) { w.phases.splice(+t.closest('[data-ph]').dataset.ph, 1); draw(); } else if ('stAdd' in d) {
          const i = +t.closest('[data-ph]').dataset.ph;
          w.phases[i].steps.push({ id: uid('s'), title: '', weight: 2, role: null, on: true, assignee: null });
          draw();
          const rows = body.querySelectorAll(`[data-ph="${i}"] [data-st-title]`);
          rows[rows.length - 1].scrollIntoView({ block: 'center' });
          rows[rows.length - 1].focus();
        }
      });

      const addLogin = () => {
        const inp = body.querySelector('[data-new-login]');
        const login = inp.value.trim().replace(/^@/, '');
        if (!/^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(login)) { toast('Ongeldige GitHub-gebruikersnaam', 'error'); return; }
        if (!state.db.people.has(login)) state.db.people.set(login, { login, name: login });
        if (!w.members.includes(login)) w.members.push(login);
        draw();
      };

      el.addEventListener('input', (e) => {
        const t = e.target;
        const f = t.dataset.f;
        if (f === 'name' || f === 'description' || f === 'client') {
          w[f] = t.value;
          if (f === 'name') t.classList.remove('invalid');
          if (f !== 'client' && !w.tplChosen) body.querySelector('[data-types]').innerHTML = typeCards(w);
          return;
        }
        if (f === 'hours') { w.hours = +t.value || null; w.hoursTouched = true; body.querySelectorAll('[data-size]').forEach((b) => b.classList.remove('active')); if (w.hours) recalc(); return; }
        if (f === 'weekly') { w.weekly = +t.value || null; w.weeklyTouched = true; if (w.weekly) recalc(); return; }
        const li = t.closest('[data-st]');
        if (li && 'stTitle' in t.dataset) { w.phases[+li.closest('[data-ph]').dataset.ph].steps[+li.dataset.st].title = t.value; recalc(); }
        if ('phName' in t.dataset) w.phases[+t.closest('[data-ph]').dataset.ph].name = t.value;
      });

      el.addEventListener('change', (e) => {
        const t = e.target;
        const f = t.dataset.f;
        if ('like' in t.dataset) { w.tpl = t.value || null; w.tplChosen = !!t.value; if (!w.project) w.hoursTouched = false; body.querySelector('[data-types]').innerHTML = typeCards(w); return; }
        if ('tplSelect' in t.dataset) { w.tpl = t.value; draw(); return; }
        if (f === 'start' || f === 'deadline') { if (t.value) { w[f] = t.value; recalc(); } return; }
        if (f === 'owner') { w.owner = t.value; if (!w.members.includes(w.owner)) { w.members.push(w.owner); draw(); } else recalc(); return; }
        if ('member' in t.dataset) {
          w.members = [...body.querySelectorAll('[data-member]:checked')].map((x) => x.value);
          recalc();
          return;
        }
        if ('phDone' in t.dataset) { w.phases[+t.closest('[data-ph]').dataset.ph].done = t.checked; draw(); return; }
        const li = t.closest('[data-st]');
        if (!li) return;
        const x = w.phases[+li.closest('[data-ph]').dataset.ph].steps[+li.dataset.st];
        if ('stOn' in t.dataset) { x.on = t.checked; recalc(); }
        if ('stWho' in t.dataset) { x.assignee = t.value; recalc(); }
      });
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
        e.preventDefault();
        if ('newLogin' in e.target.dataset) addLogin();
        else if (w.step === 1) next(foot.querySelector('[data-next]'));
      });
      draw();
    },
  });
}

/* ---------- Opslaan ---------- */
async function finish(w, { plan, steps }, api) {
  const now = new Date().toISOString();
  const stepData = steps.map((x) => ({ title: x.title.trim(), phaseId: x.phaseId, estimate: x.estimate, due: x.due, assignee: x.who, lead: x.role === 'leider' }));
  const members = [...new Set([...w.members, w.owner].filter(Boolean))];
  const planInfo = { template: w.tpl, createdAt: now, by: me() };
  try {
    if (w.mode === 'stappen') {
      const phases = {};
      for (const ph of w.phases) phases[ph.id] = { kind: ph.kind, ...(ph.done && !ph.locked ? { doneAt: now, doneBy: me() } : {}) };
      const lastEnd = w.phases.map((ph) => ph.end).sort().pop();
      await saveWithUndo(ops.adjustProject(w.project.id, {
        patch: { plan: planInfo, ...(w.project.endDate ? {} : { endDate: lastEnd }) }, phases, addTasks: stepData,
      }, { message: `🗺️ Stappenplan gemaakt: ${w.name} (${stepData.length} stappen)`, event: { type: 'project.plan', steps: stepData.length } }), `Stappenplan staat klaar: ${plural(stepData.length, 'stap', 'stappen')}`);
      api.close(true);
      location.hash = `#/project/${w.project.id}`;
      return;
    }
    const phases = w.phases.map((ph) => ({ id: ph.id, name: ph.name.trim() || 'Fase', kind: ph.kind, start: ph.start, end: ph.end, budgetHours: ph.hours }));
    const milestones = w.phases.filter((ph) => ph.milestone).map((ph) => ({ id: uid('m_'), name: ph.milestone, date: ph.end, done: false, doneAt: null, phaseId: ph.id }));
    const soon = daysBetween(new Date(), parseDateKey(w.start)) <= 7;
    const common = { startDate: dateKey(plan.start), endDate: dateKey(plan.end), budgetHours: Math.round(w.hours), phases, milestones, owner: w.owner, members, plan: planInfo, ...(w.est && w.est.hours === Math.round(w.hours) ? { estimate: w.est.info } : {}) };
    if (w.mode === 'plan') {
      const old = w.project;
      const keepMs = (old.milestones || []).filter((m) => m.done);
      await saveWithUndo(ops.adjustProject(old.id, {
        patch: { ...common, ...(old.startDate && parseDateKey(old.startDate) < plan.start ? { startDate: old.startDate } : {}), milestones: [...keepMs, ...milestones], ...(old.status === 'idee' ? { status: soon ? 'actief' : 'gepland' } : {}) }, addTasks: stepData,
      }, { message: `🗺️ Planning gemaakt: ${w.name} (${stepData.length} stappen)`, event: { type: 'project.plan', steps: stepData.length } }), `Planning staat klaar: ${plural(stepData.length, 'stap', 'stappen')}`);
      api.close(true);
      location.hash = `#/project/${old.id}`;
      return;
    }
    const o = ops.createProject({
      name: w.name.trim(), code: nextProjectCode(), client: w.client.trim(), description: w.description.trim(),
      status: w.status || (soon ? 'actief' : 'gepland'), color: nextProjectColor(), archived: false, ...common,
    }, stepData);
    await save(o);
    api.close(true);
    toast(`Project aangemaakt met ${plural(stepData.length, 'stap', 'stappen')}`, 'success');
    location.hash = `#/project/${o.id}`;
  } catch (e) { toast(e.message, 'error'); }
}

export const wizardActions = {
  'project:new': () => openWizard(),
  'plan:make': (el) => { const p = projectById(el.dataset.project); if (p) openWizard(p); },
};
