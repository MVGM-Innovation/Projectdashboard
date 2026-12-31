// Budgetmodule: een paar vragen beantwoorden, en de app rekent uit hoeveel uren (en euro's) je moet vragen.
// Als pagina (#/budget), als venster in "Nieuw project", en om een lopend project opnieuw in te schatten.

import {
  me, projectById, sortedProjects, personName, PROJECT_STATUS,
} from '../store.js';
import * as ops from '../ops.js';
import {
  QUESTIONS, DEFAULT_ANSWERS, CERTAINTY, newProjectParts, runningParts, estimate, spreadOf, roundUp, chanceText, moneyTotal, fmtEuro, defaultRate, comparable,
} from '../estimate.js';
import { experience } from '../plan.js';
import { TEMPLATES, templateByKey, guessTemplate } from '../templates.js';
import { projectStats } from '../stats.js';
import { esc, fmtNum, sum, uid } from '../util.js';
import {
  icon, openModal, toast, busy,
} from '../ui.js';
import { guardWrite } from './diagnose.js';
import { saveWithUndo } from './advice.js';

const SIZES = [['klein', 'Klein'], ['middel', 'Gemiddeld'], ['groot', 'Groot']];
const LEVELS = [
  { p: 0.5, name: 'Krap', text: 'Je komt net zo vaak tekort als uit.' },
  { p: 0.8, name: 'Veilig', text: 'In 8 van de 10 gevallen kom je hiermee uit.' },
  { p: 0.9, name: 'Extra veilig', text: 'In 9 van de 10 gevallen kom je hiermee uit.' },
];
const u = (h) => `${fmtNum(Math.round(h))} u`;
const signed = (h) => `${h >= 0 ? '+' : '−'} ${fmtNum(Math.abs(Math.round(h)))} u`;

const fresh = (o = {}) => ({
  projectId: '', name: '', template: 'algemeen', chosen: false, size: 'middel', answers: { ...DEFAULT_ANSWERS }, edits: {}, level: 0.8, rate: null, extras: [], given: '', ...o,
});
let pageState = null;

/* ---------- Rekenen ---------- */
function model(st) {
  const p = st.projectId ? projectById(st.projectId) : null;
  const s = p ? projectStats(p) : null;
  const own = !!p && (p.phases || []).length > 0;
  const running = own && (s.spent > 0 || p.phases.some((ph) => ph.doneAt));
  let parts;
  let trail;
  if (own) {
    const ex = experience();
    const raw = runningParts(p);
    if (running) {
      parts = raw;
      const factor = s.fc?.factor ?? 1;
      const left = sum(raw, (x) => x.likely);
      trail = [{ label: 'Al gemaakte uren', delta: sum(raw, (x) => x.fixed) }, { label: 'Nog te doen volgens de planning', delta: left / factor }];
      if (Math.abs(left - left / factor) >= 0.5) trail.push({ label: `Het werk kost tot nu toe ${factor > 1 ? 'meer' : 'minder'} dan gepland`, delta: left - left / factor });
    } else {
      parts = raw.map((x) => ({ ...x, likely: x.likely * (ex.n ? ex.factor(x.kind) : 1) }));
      const base = sum(raw, (x) => x.likely);
      trail = [{ label: 'Uren in je planning', delta: base }];
      if (Math.abs(sum(parts, (x) => x.likely) - base) >= 0.5) trail.push({ label: `Eigen ervaring (${ex.n} ${ex.n === 1 ? 'afgeronde fase' : 'afgeronde fasen'})`, delta: sum(parts, (x) => x.likely) - base });
    }
  } else ({ parts, trail } = newProjectParts({ template: st.template, size: st.size, answers: st.answers }));
  const calc = sum(parts, (x) => x.likely);
  parts = parts.map((x, i) => ({ ...x, ...(st.edits[x.id || i] || {}) }));
  const changed = sum(parts, (x) => x.likely) - calc;
  if (Math.abs(changed) >= 0.5) trail.push({ label: 'Door jou aangepast', delta: changed });
  const e = estimate(parts, { spread: spreadOf(st.answers, { running }), bias: !running });
  const hours = roundUp(e.quantile(st.level));
  const rate = st.rate ?? defaultRate();
  const money = moneyTotal({ hours, rate, extras: st.extras });
  return { p, s, own, running, e, trail, hours, rate, money, hasMoney: money.total > 0 };
}

/** Bewaarde samenvatting bij het project. */
const snapshot = (st, m) => ({
  at: new Date().toISOString(), by: me(), template: m.own ? null : st.template, size: m.own ? null : st.size, answers: { ...st.answers }, level: st.level,
  hours: m.hours, expected: Math.round(m.e.mean), low: Math.round(m.e.quantile(0.1)), high: Math.round(m.e.quantile(0.9)),
  ...(m.hasMoney ? { rate: +m.rate || 0, extras: st.extras.filter((x) => +x.amount > 0).map(({ name, amount, per, months }) => ({ name, amount: +amount, per, months: +months || 1 })), total: Math.round(m.money.total) } : {}),
});

/* ---------- Kansgrafiek ---------- */
const CW = 340;
const CH = 132;
function curve(m) {
  const lo = m.e.quantile(0.002);
  const hi = m.e.quantile(0.996);
  if (!(hi - lo > 1)) return '<p class="hint">Er is niets meer onzeker aan dit project.</p>';
  const pad = 14;
  const base = CH - 24;
  const x = (h) => pad + ((h - lo) / (hi - lo)) * (CW - 2 * pad);
  const pts = Array.from({ length: 81 }, (_, i) => { const h = lo + ((hi - lo) * i) / 80; return [h, m.e.pdf(h)]; });
  const top = Math.max(...pts.map((q) => q[1]));
  const y = (v) => base - (v / top) * (base - 26);
  const path = (list) => list.map(([h, v], i) => `${i ? 'L' : 'M'}${x(h).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const inside = [...pts.filter(([h]) => h < m.hours), [Math.min(m.hours, hi), m.e.pdf(Math.min(m.hours, hi))]];
  const mid = m.e.quantile(0.5);
  const xh = x(Math.min(m.hours, hi));
  const close = Math.abs(xh - x(mid)) < 66;
  const anchor = xh > CW - 60 ? 'end' : 'middle';
  return `<svg class="curve" data-curve data-lo="${lo}" data-hi="${hi}" viewBox="0 0 ${CW} ${CH}" role="img" aria-label="Kansverdeling: ${u(m.hours)} is genoeg in ${Math.round(m.e.chance(m.hours) * 100)}% van de gevallen">
    <path d="${path(inside)} L${x(inside[inside.length - 1][0]).toFixed(1)},${base} L${x(lo)},${base} Z" class="cv-in"/>
    <path d="${path(pts)}" class="cv-line"/>
    <line x1="${pad}" x2="${CW - pad}" y1="${base}" y2="${base}" class="cv-axis"/>
    <line x1="${xh}" x2="${xh}" y1="18" y2="${base}" class="cv-mark"/>
    <text x="${anchor === 'end' ? CW - pad : xh}" y="12" text-anchor="${anchor}" class="cv-strong">${u(m.hours)}</text>
    <text x="${pad}" y="${CH - 8}" class="cv-t">${u(lo)}</text>
    ${close ? '' : `<text x="${x(mid)}" y="${CH - 8}" text-anchor="middle" class="cv-t">${u(mid)}</text>`}
    <text x="${CW - pad}" y="${CH - 8}" text-anchor="end" class="cv-t">${u(hi)}</text>
    <line class="cv-x" y1="18" y2="${base}" hidden/>
  </svg>`;
}

/* ---------- Schermdelen ---------- */
function questionsHtml(st, m, { lockProject }) {
  const list = sortedProjects().filter((p) => p.status !== 'afgerond');
  const qs = QUESTIONS.filter((q) => !m.running || q.running);
  return `
    ${lockProject ? '' : `<label class="field"><span>Waarvoor wil je een budget?</span><select data-e="projectId"><option value="">Een nieuw project of idee</option>${Object.keys(PROJECT_STATUS).filter((k) => list.some((p) => p.status === k)).map((k) => `<optgroup label="${PROJECT_STATUS[k].label}">${list.filter((p) => p.status === k).map((p) => `<option value="${esc(p.id)}"${p.id === st.projectId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
    ${m.p ? '' : `<label class="field"><span>Hoe heet het?</span><input type="text" data-e="name" maxlength="120" value="${esc(st.name)}" placeholder="bijv. Nieuw huurdersportaal"></label>`}`}
    ${m.own ? `<p class="notice">${icon('info')}<span>${m.running ? 'De uren die al gemaakt zijn liggen vast. De app schat alleen het werk dat nog open staat.' : 'De app gebruikt de fasen en uren uit je eigen planning.'}</span></p>` : `<div class="grid-2">
      <label class="field"><span>Wat voor soort project is het?</span><select data-e="template">${TEMPLATES.map((t) => `<option value="${t.key}"${t.key === st.template ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
      <div class="field"><span>Hoe groot is het?</span><div class="seg" role="group" aria-label="Grootte">${SIZES.map(([k, l]) => `<button type="button" data-size="${k}" class="${st.size === k ? 'active' : ''}" aria-pressed="${st.size === k}">${l}</button>`).join('')}</div></div>
    </div>`}
    <div class="est-qs">${qs.map((q) => `<div class="est-q" role="group" aria-label="${esc(q.q)}"><span>${esc(q.q)}</span><div class="seg">${q.options.map((o, i) => `<button type="button" data-q="${q.key}" data-v="${i}" class="${st.answers[q.key] === i ? 'active' : ''}" aria-pressed="${st.answers[q.key] === i}">${esc(o)}</button>`).join('')}</div></div>`).join('')}</div>`;
}

function phasesHtml(st, m) {
  return `<div class="table-wrap"><table class="table compact est-table"><tr><th>Fase</th>${m.running ? '<th class="num">Al gemaakt</th>' : ''}<th>${m.running ? 'Nog nodig' : 'Waarschijnlijk'}</th><th>Hoe zeker?</th><th class="num">Meestal tussen</th></tr>
    ${m.e.rows.map((r, i) => { const k = r.id || i; return `<tr data-row="${esc(String(k))}"${r.done ? ' class="is-fixed"' : ''}><td><b>${esc(r.name)}</b></td>${m.running ? `<td class="num">${u(r.fixed)}</td>` : ''}
      ${r.done ? '<td class="muted" colspan="3">klaar</td>' : `<td><span class="row gap-s"><input type="number" class="w-num" min="0" step="1" data-likely value="${Math.round(r.likely)}" aria-label="Uren voor ${esc(r.name)}"><span class="muted">u</span></span></td>
      <td><select data-certainty aria-label="Zekerheid van ${esc(r.name)}">${Object.entries(CERTAINTY).map(([c, x]) => `<option value="${c}"${r.certainty === c ? ' selected' : ''}>${x.label}</option>`).join('')}</select></td>
      <td class="num nowrap" data-range></td>`}</tr>`; }).join('')}
  </table></div>`;
}

const extraRow = (x) => `<div class="est-extra" data-extra="${esc(x.id)}"><input type="text" data-x="name" maxlength="80" value="${esc(x.name)}" placeholder="bijv. Licentie" aria-label="Omschrijving">
  <span class="row gap-s"><span class="muted">€</span><input type="number" min="0" step="50" data-x="amount" value="${esc(x.amount)}" aria-label="Bedrag"></span>
  <select data-x="per" aria-label="Hoe vaak"><option value="eenmalig"${x.per === 'eenmalig' ? ' selected' : ''}>eenmalig</option><option value="maand"${x.per === 'maand' ? ' selected' : ''}>per maand</option></select>
  <span class="row gap-s" data-months${x.per === 'maand' ? '' : ' hidden'}><input type="number" min="1" max="60" step="1" data-x="months" value="${esc(x.months)}" aria-label="Aantal maanden"><span class="muted">mnd</span></span>
  <button type="button" class="icon-btn" data-extra-del aria-label="Verwijderen">${icon('x')}</button></div>`;

function resultHtml(st, m, { onUse }) {
  const { e } = m;
  const lvl = LEVELS.find((l) => l.p === st.level) || LEVELS[1];
  const biggest = e.rows.filter((r) => !r.done && r.likely > 0).sort((a, b) => b.share - a.share)[0];
  const bias = e.mean - e.likely;
  const extra = m.hours - e.mean;
  const comp = m.own ? [] : comparable(st.template).slice(0, 3);
  const given = +st.given || 0;
  const now = m.s?.budget ? m.s.budget / 60 : 0;
  return `<div class="est-ask"><span class="eyebrow">${icon('calculator')}Advies</span>
      <div class="est-big">${fmtNum(m.hours)} <small>uur</small></div>
      ${m.hasMoney ? `<div class="est-money">${fmtEuro(m.money.total)} <small>excl. btw</small></div>` : ''}
      <p>${esc(lvl.text)} Verwacht: ± ${u(e.mean)}.</p></div>
    <div class="est-levels" role="radiogroup" aria-label="Hoeveel zekerheid wil je?">${LEVELS.map((l) => `<button type="button" role="radio" aria-checked="${l.p === st.level}" class="${l.p === st.level ? 'on' : ''}" data-level="${l.p}"><b>${l.name}</b><span>${u(e.quantile(l.p))}</span><small>${Math.round(l.p * 100)}% kans</small></button>`).join('')}</div>
    <figure class="est-curve">${curve(m)}<figcaption>Hoe hoger de lijn, hoe waarschijnlijker dat aantal uren. Het gekleurde deel past binnen het budget.</figcaption></figure>
    ${now ? `<p class="est-now tone-${e.chance(now) >= 0.7 ? 'good' : e.chance(now) >= 0.4 ? 'warning' : 'critical'}">Nu begroot: <b>${u(now)}</b>. Kans dat dat genoeg is: <b>${chanceText(e.chance(now))}</b>.</p>` : ''}
    <details class="est-why" open><summary>Zo komt de app hieraan</summary><ul>
      ${m.trail.map((t, i) => `<li><span>${esc(t.label)}</span><b>${i ? signed(t.delta) : u(t.delta)}</b></li>`).join('')}
      ${bias >= 0.5 ? `<li><span>Gemiddelde tegenvaller</span><b>${signed(bias)}</b></li>` : ''}
      <li><span>${extra >= 0 ? `Ruimte voor ${Math.round(st.level * 100)}% zekerheid` : 'Krap gerekend'}</span><b>${signed(extra)}</b></li>
      <li class="total"><span>Advies, afgerond op 5 uur</span><b>${u(m.hours)}</b></li></ul></details>
    ${biggest && biggest.share > 0.25 && e.sd > 1 ? `<p class="est-tip">${icon('info')}<span>De meeste onzekerheid zit in <b>${esc(biggest.name)}</b> (${Math.round(biggest.share * 100)}%). Zoek dat eerst beter uit, dan kan het budget omlaag.</span></p>` : ''}
    <div class="est-given"><label for="est-given">Staat het budget al vast?</label><span class="row gap-s"><input type="number" id="est-given" class="w-num" min="0" step="5" data-e="given" value="${esc(st.given)}" placeholder="uren"><span data-given-out>${given ? givenText(e, given) : 'Vul het in en zie je kans.'}</span></span></div>
    ${comp.length ? `<p class="hint">Ter vergelijking: ${comp.map((c) => `${esc(c.project.name)} kostte ${u(c.hours)}`).join(', ')}.</p>` : ''}
    <div class="est-actions">
      ${onUse ? `<button type="button" class="btn btn-primary btn-block" data-use>${icon('check')}Gebruik ${u(m.hours)}</button>`
        : m.p ? `<button type="button" class="btn btn-primary btn-block" data-save-project>${icon('check')}${now ? 'Zet als budget van dit project' : 'Bewaar bij dit project'}</button>`
          : `<button type="button" class="btn btn-primary btn-block" data-make>${icon('plus')}Maak hier een project van</button>`}
      <button type="button" class="btn btn-ghost btn-block" data-copy-proposal>${icon('copy')}Kopieer voorstel voor opdrachtgever</button>
    </div>`;
}
const givenText = (e, h) => `Kans dat ${u(h)} genoeg is: <b>${chanceText(e.chance(h))}</b>`;

function moneyHtml(st, m) {
  if (!m.hasMoney) return '<p class="hint">Vul een uurtarief of andere kosten in, dan rekent de app het budget ook in euro’s uit.</p>';
  return `<p class="est-sum">${m.money.labour ? `${fmtNum(m.hours)} uur × ${fmtEuro(m.rate)} = <b>${fmtEuro(m.money.labour)}</b>` : ''}${m.money.labour && m.money.other ? ' + ' : ''}${m.money.other ? `andere kosten <b>${fmtEuro(m.money.other)}</b>` : ''}</p>`;
}

/** Voorstel in gewone taal, om in een mail of Teams-bericht te plakken. */
function proposalText(st, m) {
  const { e } = m;
  const name = m.p?.name || st.name || 'project';
  const lines = [`Budgetvoorstel: ${name}`, '', `Gevraagd budget: ${fmtNum(m.hours)} uur${m.hasMoney ? ` (${fmtEuro(m.money.total)} excl. btw)` : ''}`,
    `Verwachting: ${fmtNum(Math.round(e.mean))} uur. De kans dat het binnen het gevraagde budget lukt is ${chanceText(e.chance(m.hours))}.`, '', 'Verwachte uren per fase:'];
  for (const r of e.rows) lines.push(`- ${r.name}: ${fmtNum(Math.round(r.fixed + r.mean))} uur${r.done ? ' (gemaakt)' : ''}`);
  if (m.hours - e.mean >= 1) lines.push(`- Ruimte voor tegenvallers: ${fmtNum(Math.round(m.hours - e.mean))} uur`);
  const extras = st.extras.filter((x) => +x.amount > 0);
  if (extras.length) lines.push('', 'Andere kosten:', ...extras.map((x) => `- ${x.name || 'Overig'}: ${fmtEuro(+x.amount)}${x.per === 'maand' ? ` per maand, ${x.months} maanden` : ''}`));
  if (!m.own) lines.push('', 'Uitgangspunten:', ...QUESTIONS.map((q) => `- ${q.say[st.answers[q.key]].replace(/^./, (c) => c.toUpperCase())}`));
  const big = e.rows.filter((r) => !r.done).sort((a, b) => b.share - a.share)[0];
  if (big?.likely > 0) lines.push('', `Grootste onzekerheid: ${big.name.toLowerCase()}. Als de scope verandert, verandert het budget mee.`);
  return lines.join('\n');
}

/* =========================================================
   Het rekenscherm (los te gebruiken op een pagina of in een venster)
   ========================================================= */
export function mountEstimator(root, st, { onUse = null, onMake = null, lockProject = false } = {}) {
  let m = null;
  const refresh = () => {
    m = model(st);
    root.querySelector('[data-result]').innerHTML = resultHtml(st, m, { onUse });
    root.querySelector('[data-money]').innerHTML = moneyHtml(st, m);
    m.e.rows.forEach((r, i) => {
      const tr = root.querySelector(`[data-row="${CSS.escape(String(r.id || i))}"]`);
      if (!tr || r.done) return;
      tr.querySelector('[data-range]').textContent = r.likely ? `${fmtNum(Math.round(r.low))} – ${fmtNum(Math.round(r.high))} u` : '';
      const inp = tr.querySelector('[data-likely]');
      if (document.activeElement !== inp) inp.value = Math.round(r.likely);
    });
  };
  const draw = () => {
    m = model(st);
    root.innerHTML = `<div class="est">
      <div class="est-left">
        <section class="card form">${questionsHtml(st, m, { lockProject })}</section>
        <section class="card"><div class="card-head"><div><h2>Uren per fase</h2><p class="card-sub">Uitgerekend uit je antwoorden. Weet je het beter? Pas het aan.</p></div><div class="card-tools">${Object.keys(st.edits).length ? `<button type="button" class="btn btn-ghost btn-sm" data-reset>${icon('refresh')}Terug naar berekening</button>` : ''}</div></div>${phasesHtml(st, m)}</section>
        <section class="card form"><div class="card-head"><div><h2>In euro’s</h2><p class="card-sub">Niet verplicht. Alleen nodig als je een bedrag moet aanvragen.</p></div></div>
          <label class="field est-rate"><span>Uurtarief</span><span class="row gap-s"><span class="muted">€</span><input type="number" class="w-num" min="0" step="5" data-e="rate" value="${esc(m.rate || '')}" placeholder="bijv. 95"><span class="muted">per uur, excl. btw</span></span></label>
          <div class="field"><span>Andere kosten, zoals licenties of inhuur</span><div data-extras>${st.extras.map(extraRow).join('')}</div><div><button type="button" class="btn btn-ghost btn-sm" data-extra-add>${icon('plus')}Kosten toevoegen</button></div></div>
          <div data-money></div></section>
      </div>
      <aside class="card est-right" data-result aria-live="polite"></aside></div>`;
    refresh();
  };

  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !root.contains(b)) return;
    const d = b.dataset;
    if (d.size) { st.size = d.size; st.edits = {}; draw(); } else if (d.q) { st.answers = { ...st.answers, [d.q]: +d.v }; b.parentElement.querySelectorAll('button').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); refresh(); } else if (d.level) { st.level = +d.level; refresh(); root.querySelector(`[data-level="${d.level}"]`)?.focus(); } else if ('reset' in d) { st.edits = {}; draw(); } else if ('extraAdd' in d) {
      st.extras.push({ id: uid('x'), name: '', amount: '', per: 'eenmalig', months: 12 }); draw(); const rows = root.querySelectorAll('[data-x=name]'); rows[rows.length - 1].focus();
    } else if ('extraDel' in d) { const { extra } = b.closest('[data-extra]').dataset; st.extras = st.extras.filter((x) => x.id !== extra); draw(); } else if ('use' in d) onUse(result());
    else if ('make' in d) onMake?.(result());
    else if ('saveProject' in d) busy(b, () => saveToProject(st, m));
    else if ('copyProposal' in d) copy(proposalText(st, m));
  });
  root.addEventListener('input', (ev) => {
    const t = ev.target;
    const d = t.dataset;
    const row = t.closest('[data-row]');
    if (row && 'likely' in d) { edit(row, { likely: Math.max(0, +t.value || 0) }); return; }
    const x = t.closest('[data-extra]');
    if (x) { const it = st.extras.find((q) => q.id === x.dataset.extra); it[d.x] = t.value; if (d.x === 'per') x.querySelector('[data-months]').hidden = t.value !== 'maand'; refresh(); return; }
    if (d.e === 'name') { st.name = t.value; if (!st.chosen) { const g = guessTemplate(st.name)?.key; if (g && g !== st.template) { st.template = g; st.edits = {}; const pos = t.selectionStart; draw(); const n = root.querySelector('[data-e=name]'); n.focus(); n.setSelectionRange(pos, pos); } } } else if (d.e === 'rate') { st.rate = t.value === '' ? 0 : +t.value; refresh(); } else if (d.e === 'given') { st.given = t.value; root.querySelector('[data-given-out]').innerHTML = +t.value ? givenText(m.e, +t.value) : 'Vul het in en zie je kans.'; }
  });
  root.addEventListener('change', (ev) => {
    const t = ev.target;
    const d = t.dataset;
    const row = t.closest('[data-row]');
    if (row && 'certainty' in d) { edit(row, { certainty: t.value }); return; }
    if (d.e === 'template') { st.template = t.value; st.chosen = true; st.edits = {}; draw(); } else if (d.e === 'projectId') { selectProject(st, t.value); draw(); } else if ('likely' in d) draw();
  });
  const edit = (row, patch) => { const k = row.dataset.row; st.edits = { ...st.edits, [k]: { ...(st.edits[k] || {}), ...patch } }; refresh(); };
  const result = () => ({
    hours: m.hours, net: Math.max(1, Math.round(Math.min(m.hours, m.e.mean))), template: st.template, name: st.name, shares: m.e.rows.map((r) => r.mean), info: snapshot(st, m),
  });

  // Meekijken op de grafiek: met zoveel uur is de kans zo groot
  const tip = document.getElementById('tooltip');
  root.addEventListener('pointermove', (ev) => {
    const svg = ev.target.closest?.('[data-curve]');
    const line = root.querySelector('.cv-x');
    if (!svg) { if (line && !line.hasAttribute('hidden')) { line.setAttribute('hidden', ''); tip.hidden = true; } return; }
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * CW;
    const f = Math.min(1, Math.max(0, (px - 14) / (CW - 28)));
    const h = +svg.dataset.lo + f * (svg.dataset.hi - svg.dataset.lo);
    const xx = 14 + f * (CW - 28);
    line.setAttribute('x1', xx); line.setAttribute('x2', xx); line.removeAttribute('hidden');
    tip.innerHTML = `<div class="tt-title">${u(h)}</div>Kans dat dit genoeg is: <b>${chanceText(m.e.chance(h))}</b>`;
    tip.hidden = false;
    const w = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(window.innerWidth - w.width - 8, ev.clientX + 14)}px`;
    tip.style.top = `${ev.clientY + 14}px`;
  });
  root.addEventListener('pointerleave', () => { root.querySelector('.cv-x')?.setAttribute('hidden', ''); tip.hidden = true; });
  draw();
}

function selectProject(st, id) {
  const p = id ? projectById(id) : null;
  st.projectId = p ? id : '';
  st.edits = {};
  st.given = '';
  if (!p) return;
  const e = p.estimate;
  st.template = e?.template || templateByKey(p.plan?.template)?.key || guessTemplate(p.name, p.description)?.key || 'algemeen';
  st.chosen = true;
  st.size = e?.size || 'middel';
  st.answers = { ...DEFAULT_ANSWERS, ...(e?.answers || {}) };
  st.level = LEVELS.some((l) => l.p === e?.level) ? e.level : 0.8;
  st.rate = e?.rate ?? null;
  st.extras = (e?.extras || []).map((x) => ({ id: uid('x'), ...x }));
}

async function saveToProject(st, m) {
  if (!guardWrite()) return;
  const phases = {};
  for (const r of m.e.rows) if (r.id && st.edits[r.id]?.likely != null) phases[r.id] = { budgetHours: Math.round(r.fixed + r.likely) };
  try {
    await saveWithUndo(ops.adjustProject(m.p.id, { patch: { budgetHours: m.hours, estimate: snapshot(st, m) }, phases }, {
      message: `🧮 Budget ingeschat: ${m.p.name} (${m.hours} u)`, event: { type: 'project.update', fields: ['urenbudget'] },
    }), `Budget van ${m.p.name} is nu ${m.hours} uur`);
    st.edits = {};
  } catch (e) { toast(e.message, 'error'); }
}

async function copy(text) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch { /* */ }
    ta.remove();
  }
  toast(ok ? 'Voorstel gekopieerd. Plak het in je mail of in Teams.' : 'Kopiëren lukte niet', ok ? 'success' : 'error');
}

/** Als venster, bijvoorbeeld vanuit "Nieuw project". */
export function openEstimator({ template = 'algemeen', name = '', size = 'middel', onUse }) {
  openModal({
    title: `Budget inschatten${name ? `: ${name}` : ''}`, size: 'xl', body: '<div data-est></div>', footer: `<span class="muted small">De schatting is een hulpmiddel. Jij beslist.</span><span class="grow"></span><button class="btn btn-ghost" data-close>Sluiten</button>`,
    onMount: (el, api) => mountEstimator(el.querySelector('[data-est]'), fresh({ template, name, size, chosen: true }), { lockProject: true, onUse: (r) => { api.close(true); onUse(r); } }),
  });
}

/** Kaartje op de projectpagina (Cijfers): wat was de schatting, en waar staan we nu? */
export function estimateCard(p) {
  const e = p.estimate;
  const s = projectStats(p);
  const link = `<a class="btn btn-ghost btn-sm" href="#/budget/${esc(p.id)}">${icon('calculator')}${e ? 'Opnieuw inschatten' : 'Budget inschatten'}</a>`;
  if (!e) return `<section class="card est-card"><div class="card-head"><div><h2>Budgetschatting</h2><p class="card-sub">Nog niet gemaakt. De app rekent uit hoeveel uren verstandig zijn en hoe groot de kans is dat het genoeg is.</p></div><div class="card-tools">${link}</div></div></section>`;
  const labour = e.rate ? (s.spent / 60) * e.rate : 0;
  return `<section class="card est-card"><div class="card-head"><div><h2>Budgetschatting</h2><p class="card-sub">Gemaakt door ${esc(personName(e.by))} op ${esc(new Date(e.at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }))}</p></div><div class="card-tools">${link}</div></div>
    <dl class="kv-list"><div><dt>Advies</dt><dd><b>${u(e.hours)}</b> (${Math.round(e.level * 100)}% zekerheid)</dd></div><div><dt>Verwacht</dt><dd>± ${u(e.expected)}, meestal tussen ${u(e.low)} en ${u(e.high)}</dd></div>
    ${e.total ? `<div><dt>In euro’s</dt><dd><b>${fmtEuro(e.total)}</b> excl. btw${labour ? `, waarvan ${fmtEuro(labour)} aan geschreven uren` : ''}</dd></div>` : ''}</dl></section>`;
}

export default {
  title: 'Budget inschatten',
  render() { return '<div data-est></div>'; },
  mount(root, id) {
    if (!pageState) pageState = fresh();
    if (id && pageState.projectId !== id && pageState.from !== id) { selectProject(pageState, id); pageState.from = id; }
    if (!id) pageState.from = null;
    if (pageState.projectId && !projectById(pageState.projectId)) pageState = fresh();
    mountEstimator(root.querySelector('[data-est]'), pageState, {
      onMake: async (r) => { const { openWizard } = await import('./wizard.js'); openWizard(null, { estimate: r }); },
    });
  },
};
