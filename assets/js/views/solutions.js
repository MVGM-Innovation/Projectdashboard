// Oplossingen in beeld: doorgerekende keuzes per project, het venster om te kiezen, en de rekenhulp in het overleg.

import {
  state, me, projectById, personName,
} from '../store.js';
import * as ops from '../ops.js';
import {
  projectScenarios, scenarioChange, leftWithout, optionalSteps, untilNext, rebalance, ideaFit, roundPriorities,
} from '../scenarios.js';
import { projectAdvice, hrs } from '../advice.js';
import { dateChance, chanceText } from '../estimate.js';
import { replan } from '../plan.js';
import { addWorkdays, fridayOnOrAfter } from '../calendar.js';
import {
  esc, addDays, dateKey, fmtDate, fmtDateShort, isoWeek, parseDateKey, plural, startOfDay, sum,
} from '../util.js';
import {
  icon, avatar, openModal, toast, busy, projectLabel, projectDot,
} from '../ui.js';
import { guardWrite } from './diagnose.js';
import { saveWithUndo, adviceItem } from './advice.js';
import { cardHead } from './components.js';
import { taskRow } from './tasks.js';

const FIT = { past: ['good', 'past'], krap: ['warning', 'krap'], niet: ['critical', 'past niet'], keuze: ['neutral', 'keuze'] };
const chanceTone = (c) => (c == null ? 'neutral' : c >= 0.7 ? 'good' : c >= 0.4 ? 'warning' : 'critical');
const chanceBadge = (c) => (c == null ? '<span class="muted">—</span>' : `<span class="badge tone-${chanceTone(c)}">${esc(chanceText(c))}</span>`);

/** Twee kansen in één regel: op tijd klaar, en binnen het budget. */
export function chanceLine(r) {
  const out = [];
  if (r.onTime != null && r.s.end) out.push(`Kans op klaar vóór ${esc(fmtDateShort(r.s.end))}: ${chanceBadge(r.onTime)}`);
  if (r.inBudget != null) out.push(`Kans op binnen budget: ${chanceBadge(r.inBudget)}`);
  return out.length ? `<p class="chances">${out.map((x) => `<span>${x}</span>`).join('')}</p>` : '';
}

/* =========================================================
   Venster: kies een oplossing
   ========================================================= */
/**
 * pick    = welke keuze vooraf is aangevinkt
 * meeting = { id, ref }: leg de keuze ook vast als besluit van dat overleg
 */
export function openSolutions(p, { pick = null, meeting = null } = {}) {
  if (!guardWrite()) return;
  const now = new Date();
  const today = startOfDay(now);
  const r = projectScenarios(p, now);
  const { s, line } = r;
  const opts = r.options.slice();
  if (p.status === 'gepland') {
    const natural = replan(p, { now });
    if (natural.endDate !== p.endDate) opts.push({ key: 'opschuiven', title: 'Hele planning opschuiven', end: parseDateKey(natural.endDate), text: 'Alles begint op de eerstvolgende werkdag, met dezelfde doorlooptijden.', decision: `${p.name}: planning opgeschoven, klaar op ${fmtDateShort(natural.endDate)}.` });
  }
  if (!opts.some((o) => s.end && +o.end === +s.end && o.key !== 'budget') && s.end && s.end > addWorkdays(today, 3)) {
    opts.push({ key: 'houden', title: 'Einddatum houden', end: s.end, text: 'De open stappen worden opnieuw verdeeld tot die datum.', chance: r.onTime, decision: `${p.name}: einddatum blijft ${fmtDateShort(s.end)}, stappen opnieuw verdeeld.` });
  }
  const start = opts.find((o) => o.key === 'tijd')?.end || s.end || addDays(today, 28);
  opts.push({ key: 'zelf', title: 'Zelf een datum kiezen', end: start > today ? start : fridayOnOrAfter(addDays(today, 7)), text: '' });
  const first = opts.find((o) => o.key === pick) || opts.find((o) => o.key === r.pick) || opts[0];
  const steps = optionalSteps(p);
  const drop = new Set(opts.find((o) => o.key === 'minder')?.steps || []);
  const meta = (o) => [o.end && o.key !== 'zelf' && o.key !== 'budget' ? `klaar ${fmtDateShort(o.end)}` : '', o.perWeek && ['tempo', 'hulp', 'combi', 'tijd'].includes(o.key) ? `± ${hrs(o.perWeek)} per week` : '', o.total && ['minder', 'budget'].includes(o.key) ? `± ${hrs(o.total)} in totaal` : ''].filter(Boolean).join(' · ');

  openModal({
    title: `${r.behind || r.overBudget ? 'Oplossingen voor' : 'Planning aanpassen:'} ${p.name}`, size: 'lg',
    body: `<form class="form" id="sol-form" novalidate>
      <div class="sl-box tone-${line.tone}"><b>${esc(line.title)}</b><span>${esc(line.text)}</span>${chanceLine(r)}</div>
      <fieldset class="choice-list"><legend>Wat wil je doen?</legend>
        ${opts.map((o) => `<label class="choice${o.fit === 'niet' ? ' warn' : ''}"><input type="radio" name="opt" value="${o.key}"${o === first ? ' checked' : ''}><span><b>${esc(o.title)}${o.key === r.pick ? ' <span class="tag">voorstel</span>' : ''}</b>${meta(o) ? `<small class="choice-meta">${esc(meta(o))}${o.chance != null ? ` · ${esc(chanceText(o.chance))} kans` : ''}</small>` : ''}${o.text ? `<small>${esc(o.text)}</small>` : ''}${o.key === r.pick && r.why ? `<small><b class="why">Waarom dit voorstel?</b> ${esc(r.why)}</small>` : ''}
          ${o.key === 'zelf' ? `<input type="date" name="custom" value="${dateKey(o.end)}" min="${dateKey(addDays(today, 1))}" aria-label="Nieuwe einddatum"><small data-custom-chance></small>` : ''}
          ${o.key === 'budget' ? `<span class="row gap-s choice-budget"><input type="number" class="w-num" name="budget" min="1" step="5" value="${o.budgetHours}" aria-label="Nieuw urenbudget"><span class="muted">uur in totaal</span></span>` : ''}</span></label>
          ${o.key === 'minder' ? `<div class="drop-list" data-drop hidden><p class="hint">Vink aan wat vervalt. De app rekent mee.</p>${steps.slice().sort((a, b) => b.optional - a.optional || b.hours - a.hours).map((x) => `<label class="check"><input type="checkbox" name="drop" value="${esc(x.t.id)}"${drop.has(x.t.id) ? ' checked' : ''}><span>${esc(x.t.title)} <span class="muted small">${esc(x.ph.name)} · ${Math.round(x.hours)} u${x.optional ? '' : ' · liever niet'}</span></span></label>`).join('')}<p data-drop-out></p></div>` : ''}`).join('')}
      </fieldset>
      <div data-preview></div>
      <label class="check" data-tell><input type="checkbox" name="tell" checked><span data-tell-text></span></label>
      ${meeting ? '<label class="field"><span>Besluit voor de notulen</span><textarea name="decision" rows="2" maxlength="500"></textarea></label>' : ''}
    </form>`,
    footer: `<span class="grow"></span><button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>${icon('check')}${meeting ? 'Vastleggen als besluit' : 'Aanpassen'}</button>`,
    onMount: (el, api) => {
      const form = el.querySelector('#sol-form');
      const box = form.querySelector('[data-preview]');
      const btn = el.querySelector('[data-save]');
      let cur = null; // { o, change, end }
      let typed = false;
      const text = (o, end) => {
        if (o.key === 'zelf') return `${p.name}: nieuwe einddatum ${fmtDateShort(end)}${p.endDate ? ` (was ${fmtDateShort(p.endDate)})` : ''}.`;
        if (o.key === 'budget') return `${p.name}: urenbudget gaat van ${Math.round(s.budget / 60)} naar ${+form.elements.budget.value} uur.`;
        if (o.key === 'minder') return `${o.decision}${[...drop].map((id) => steps.find((x) => x.t.id === id)?.t.title).filter(Boolean).join('; ') || 'nog te kiezen'}.`;
        return o.decision;
      };
      const refresh = () => {
        const o = opts.find((x) => x.key === form.elements.opt.value);
        const end = o.key === 'zelf' ? parseDateKey(form.elements.custom.value) : o.end;
        form.querySelector('[data-drop]')?.toggleAttribute('hidden', o.key !== 'minder');
        btn.disabled = false;
        box.innerHTML = '';
        if (o.key === 'zelf') {
          const c = end > today ? dateChance(p, end, r.pace || s.fc?.pace || s.burnPerWeek, s) : null;
          form.querySelector('[data-custom-chance]').innerHTML = c == null ? '' : `Kans dat dit lukt bij het huidige tempo: <b>${esc(chanceText(c))}</b>`;
        }
        if (o.key === 'budget') {
          const h = +form.elements.budget.value;
          btn.disabled = !(h > 0);
          cur = { o, end: null, change: { patch: { budgetHours: h } } };
        } else {
          if (!end || end <= today) { btn.disabled = true; cur = null; box.innerHTML = '<p class="hint">Kies een datum in de toekomst.</p>'; return; }
          if (o.key === 'minder') {
            const hours = sum(steps.filter((x) => drop.has(x.t.id)), (x) => x.hours);
            const c = dateChance(p, end, r.pace, s, leftWithout(s, hours));
            form.querySelector('[data-drop-out]').innerHTML = `Samen ± ${Math.round(hours)} u eruit. Kans op ${esc(fmtDateShort(end))}: ${chanceBadge(c)}`;
            btn.disabled = !drop.size;
          }
          const change = scenarioChange(p, o, { now, end, steps: [...drop] });
          const { plan } = change;
          const n = Object.keys(change.tasks).length;
          cur = { o, end, change };
          box.innerHTML = `${plan.rows.length ? `<div class="table-wrap"><table class="table compact"><tr><th>Fase</th><th>Klaar volgens oude planning</th><th>Wordt</th></tr>
            ${plan.rows.map((x) => `<tr><td><b>${esc(x.ph.name)}</b></td><td class="muted">${x.oldEnd ? esc(fmtDateShort(x.oldEnd)) : '—'}</td><td>${x.oldEnd === x.newEnd ? '<span class="muted">blijft gelijk</span>' : `<b>${esc(fmtDateShort(x.newEnd))}</b>`}</td></tr>`).join('')}
            <tr class="total"><td>Einddatum project</td><td>${p.endDate ? esc(fmtDateShort(p.endDate)) : '—'}</td><td>${esc(fmtDateShort(plan.endDate))}</td></tr></table></div>` : ''}
            <p class="hint">${n ? `${plural(n, 'open stap krijgt', 'open stappen krijgen')} automatisch een nieuwe datum${change.moved?.length ? ` en ${plural(change.moved.length, 'stap gaat', 'stappen gaan')} naar ${esc(personName(o.helper))}` : ''}.` : steps.length ? 'De datums van de stappen blijven gelijk.' : ''} Wat al af is, verandert niet.</p>`;
        }
        const shifts = o.key === 'budget' || o.key === 'minder' || (cur && cur.change.plan && cur.change.plan.endDate !== p.endDate);
        form.querySelector('[data-tell]').hidden = !shifts;
        form.querySelector('[data-tell-text]').textContent = `Maak een taak voor ${p.owner === me() ? 'mij' : personName(p.owner)}: ${o.key === 'budget' ? 'nieuw budget laten goedkeuren door de opdrachtgever' : o.key === 'minder' ? 'met de opdrachtgever afstemmen wat vervalt' : 'opdrachtgever informeren over de nieuwe datum'}`;
        if (meeting && !typed) form.elements.decision.value = text(o, end);
      };
      form.addEventListener('change', (e) => { if (e.target.name === 'drop') { if (e.target.checked) drop.add(e.target.value); else drop.delete(e.target.value); } refresh(); });
      form.addEventListener('input', (e) => {
        if (e.target.name === 'decision') { typed = true; return; }
        const sel = { custom: 'zelf', budget: 'budget' }[e.target.name];
        if (sel) { form.querySelector(`[name=opt][value=${sel}]`).checked = true; refresh(); }
      });
      refresh();
      btn.onclick = () => busy(btn, async () => {
        if (!cur) return;
        const { o, change } = cur;
        const { plan, moved, ...clean } = change;
        void moved;
        const endChanged = plan && plan.endDate !== p.endDate;
        if (!form.querySelector('[data-tell]').hidden && form.elements.tell.checked) {
          const title = o.key === 'budget' ? `Budget van ${change.patch.budgetHours} uur laten goedkeuren: ${p.name}` : o.key === 'minder' ? `Met opdrachtgever afstemmen wat vervalt: ${p.name}` : `Opdrachtgever informeren: ${p.name} is klaar op ${fmtDateShort(plan.endDate)}`;
          clean.addTasks = [{ title, assignee: p.owner || me(), due: dateKey(addWorkdays(addDays(now, 1), 0)), ...(meeting ? { meetingId: meeting.id, meetingRef: meeting.ref } : {}) }];
        }
        const decision = meeting ? { meetingId: meeting.id, ref: meeting.ref, text: form.elements.decision.value.trim() || text(o, cur.end) } : null;
        const event = o.key === 'budget' ? { type: 'project.update', fields: ['urenbudget'] } : { type: 'project.replan', from: p.endDate || null, to: plan.endDate };
        const msg = o.key === 'budget' ? `Budget is nu ${change.patch.budgetHours} uur` : endChanged ? `Planning aangepast. Nieuwe einddatum: ${fmtDateShort(plan.endDate)}` : 'Planning aangepast';
        try {
          await saveWithUndo(ops.adjustProject(p.id, clean, { message: decision ? `⚖️ Besluit: ${decision.text}`.slice(0, 160) : `🗓️ ${p.name}: ${msg}`, event, decision }), decision ? 'Besluit vastgelegd en planning aangepast' : msg);
          api.close(true);
        } catch (err) { toast(err.message, 'error'); }
      });
    },
  });
}

/* =========================================================
   Overleg: wat kunnen we doen? (per project)
   ========================================================= */
const COVERED = new Set(['slow', 'late', 'budget', 'phase-late', 'idle']);

export function scenarioCard(m, p, ref) {
  const r = projectScenarios(p);
  const attrs = `data-project="${esc(p.id)}" data-meeting="${esc(m.id)}" data-ref="${esc(ref)}"`;
  const btn = (key, label, primary) => (state.readOnly ? '' : `<button class="btn ${primary ? 'btn-primary' : 'btn-ghost'} btn-sm" data-action="solution:open" data-pick="${key}" ${attrs}>${label}</button>`);
  const other = projectAdvice(p).filter((a) => !COVERED.has(a.rule)).map((a) => ({ ...a, actions: a.actions.filter((b) => b.act && b.act !== 'advice:agenda') }));
  const fact = (l, v) => `<span><small>${l}</small><b>${v}</b></span>`;
  const facts = ({ end, perWeek, total, chance }) => `<div class="opt-facts">${fact('Klaar', end ? esc(fmtDateShort(end)) : '—')}${fact('Per week', perWeek ? `± ${hrs(perWeek)}` : '—')}${fact('Uren totaal', `± ${hrs(total)}`)}<span><small>Kans</small>${chance}</span></div>`;
  const row = (o) => `<li class="${o.key === r.pick ? 'is-pick' : ''}"><div class="opt-main"><b class="opt-title">${esc(o.title)}${o.key === r.pick ? ' <span class="tag">voorstel</span>' : ''}</b><p>${esc(o.text)}${o.key === r.pick && r.why ? ` <b>Waarom dit voorstel?</b> ${esc(r.why)}` : ''}</p>
      ${facts({ end: o.key === 'budget' ? null : o.end, perWeek: o.key === 'budget' ? null : o.perWeek, total: o.total, chance: o.fit === 'niet' || o.fit === 'krap' ? `<span class="badge tone-${FIT[o.fit][0]}">${FIT[o.fit][1]}</span>` : chanceBadge(o.chance) })}</div>${btn(o.key, 'Kies', o.key === r.pick)}</li>`;
  const b = r.baseline;
  const table = r.options.length ? `<ul class="opt-list"><li class="is-base"><div class="opt-main"><b class="opt-title">Niets veranderen</b>${facts({ end: b.end, perWeek: b.perWeek, total: b.total, chance: chanceBadge(r.behind ? b.chance : r.overBudget ? r.inBudget : b.chance) })}</div></li>
      ${r.options.map(row).join('')}</ul>
      <p class="hint">Kans = hoe groot de kans is dat het zo lukt, gerekend met jullie tempo van de laatste vier weken.${r.rough ? ' Dit project heeft nog geen stappenplan, dus het is een ruwe schatting.' : ''}</p>` : '';
  const calm = !r.options.length && !other.length;
  return `<section class="card">
    ${cardHead('Wat kunnen we doen?', r.options.length ? btn('zelf', `${icon('calendar')}Andere datum`) : '', r.options.length ? 'Doorgerekend door de app. Een keuze past meteen de planning aan en komt als besluit in de notulen.' : '')}
    ${calm ? `<div class="tasks-empty">${icon('check')}<span>${p.status === 'actief' ? 'Volgens de berekening hoeft er niets te veranderen.' : p.status === 'onhold' ? 'Het project staat stil. Weer beginnen? Zet de status op Actief.' : 'Er hoeft nu niets besloten te worden.'}</span></div>${chanceLine(r)}` : ''}
    ${table}
    ${other.length ? `<ul class="adv-list${r.options.length ? ' with-line' : ''}">${other.map((a) => adviceItem(a, { showProject: false, later: false })).join('')}</ul>` : ''}
  </section>`;
}

/** Overleg: wat moet er af vóór de volgende keer, en past dat? */
export function nextUpCard(p, date) {
  if (p.status !== 'actief') return '';
  const n = untilNext(p, date);
  if (!n.due.length && !n.rows.length) return '';
  const word = { past: 'past', krap: 'krap', niet: 'te veel' };
  return `<section class="card">
    ${cardHead('Vóór het volgende overleg', '', `Tot en met ${esc(fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' }))}: ${plural(n.days, 'werkdag', 'werkdagen')}`)}
    ${n.due.length ? `<ul class="tasks">${n.due.slice(0, 7).map((t) => taskRow(t, { showProject: false, showMine: true, showEstimate: true })).join('')}</ul>${n.due.length > 7 ? `<p class="muted small">En nog ${n.due.length - 7}.</p>` : ''}` : '<p class="muted small empty-line">Er hoeft geen stap af te zijn. Er wordt wel doorgewerkt aan de lopende stappen.</p>'}
    ${n.rows.length ? `<ul class="who-load">${n.rows.map((x) => `<li>${avatar(x.login, { size: 22 })}<span><b>${esc(personName(x.login))}</b> ± ${hrs(x.here)} voor dit project</span><span class="muted small">${x.all - x.here > 30 ? `${hrs(x.all)} in totaal, ` : ''}${hrs(x.cap)} beschikbaar</span><span class="badge tone-${FIT[x.fit][0]}">${word[x.fit]}</span></li>`).join('')}</ul>` : ''}
  </section>`;
}

/* =========================================================
   Overleg: het hele team
   ========================================================= */
export function rebalanceCard(m) {
  const r = rebalance({ weeks: 4 });
  const who = (l) => (l.length ? [...new Set(l.map((x) => personName(x.login)))].join(' en ') : '');
  const head = !r.before.length ? 'Iedereen heeft de komende vier weken genoeg tijd voor wat er gepland staat.'
    : `${esc(who(r.before))} ${new Set(r.before.map((x) => x.login)).size === 1 ? 'heeft' : 'hebben'} te veel werk.${r.suggestions.length ? r.after.length ? ' Dit helpt, maar lost niet alles op.' : ' Zo past het wel.' : ''}`;
  return `<section class="card">
    ${cardHead('Past het werk?', r.suggestions.length > 1 && !state.readOnly ? `<button class="btn btn-primary btn-sm" data-action="solution:rebalance" data-meeting="${esc(m.id)}" data-all="1">${icon('check')}Neem alles over</button>` : '', head)}
    ${!r.before.length ? `<div class="tasks-empty">${icon('check')}<span>Geen herverdeling nodig.</span></div>` : ''}
    ${r.suggestions.length ? `<ul class="reb-list">${r.suggestions.map((x) => { const p = projectById(x.projectId); return `<li><div><b>${esc(x.title)}</b> <span class="muted small">${x.hours} u · ${projectLabel(p)}</span>
      <div>${x.kind === 'persoon' ? `Van <b>${esc(personName(x.from))}</b> naar <b>${esc(personName(x.to))}</b>${x.newInTeam ? ' <span class="muted small">(zit nog niet in dit project)</span>' : ''}` : `<b>${esc(personName(x.from))}</b> doet dit later: klaar op <b>${esc(fmtDateShort(x.due))}</b>`} <span class="muted small">· ontlast week ${isoWeek(x.weekStart)}</span></div></div>
      ${state.readOnly ? '' : `<button class="btn btn-ghost btn-sm" data-action="solution:rebalance" data-meeting="${esc(m.id)}" data-task="${esc(x.taskId)}">${icon('check')}Doe dit</button>`}</li>`; }).join('')}</ul>` : ''}
    ${r.before.length && r.after.length ? `<p class="hint">Voor ${esc(who(r.after))} blijft het te druk in ${[...new Set(r.after.map((x) => `week ${isoWeek(addDays(new Date(), x.i * 7))}`))].join(' en ')}. Geen enkele stap past bij een ander. Deel een grote stap op, of verschuif een einddatum in de projectenronde.</p>` : ''}
  </section>`;
}

/** Bij een idee: hoeveel werk is het ongeveer, en wanneer past het? */
export function ideaLine(p) {
  const f = ideaFit(p);
  if (!f) return '';
  const work = `± ${Math.round(f.hours)} u${f.guessed ? ' (schatting)' : ''}`;
  if (!f.start) return `${work}. De komende maanden is er geen ruimte bij ${f.team.map(personName).join(' en ')}.`;
  return `${work}. ${f.now ? 'Past nu al' : `Past vanaf week ${isoWeek(f.start)}`}${f.end ? `, dan klaar rond ${fmtDateShort(f.end)}` : ''}.`;
}

/** Bij "Sinds vorig overleg": waar moet de tijd in de projectenronde naartoe? */
export function prioritiesCard(m, minutes, href) {
  const rows = roundPriorities(m.projectIds || [], minutes);
  if (!rows.length) return '';
  const max = Math.max(...rows.map((r) => r.minutes));
  return `<section class="card">
    ${cardHead('Waar moeten we het over hebben?', '', `Voorstel voor de verdeling van ${minutes} minuten projectenronde. Hoe dringender, hoe meer tijd.`)}
    <ul class="prio-list">${rows.slice().sort((a, b) => b.weight - a.weight).map((r) => `<li><a href="${href(r.p.id)}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="p:${esc(r.p.id)}"><b>${projectDot(r.p.color)}${esc(r.p.name)}</b><span class="${r.top ? 'text-warning' : 'muted'}">${esc(r.top ? r.top.title : r.line.title)}</span></a><span class="prio-bar"><span style="width:${(r.minutes / max) * 100}%"></span></span><span class="num nowrap">${r.minutes} min</span></li>`).join('')}</ul>
  </section>`;
}

/** Bij het afronden: welke problemen zijn besproken maar niet beslist? */
export function undecidedCard(m, href) {
  const rows = roundPriorities(m.projectIds || [], 30).filter((r) => r.top)
    .filter((r) => !(m.decisions || []).some((d) => d.projectId === r.p.id) && !state.db.tasks.some((t) => t.meetingId === m.id && t.projectId === r.p.id));
  if (!rows.length) return '';
  return `<section class="card undecided">
    ${cardHead('Nog niets afgesproken', `<span class="pill">${rows.length}</span>`, 'Hier speelt iets, maar er is geen besluit of actiepunt vastgelegd')}
    <ul class="prio-list">${rows.map((r) => `<li><a href="${href(r.p.id)}" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="p:${esc(r.p.id)}"><b>${projectDot(r.p.color)}${esc(r.p.name)}</b><span class="text-warning">${esc(r.top.title)}</span></a><span class="btn btn-ghost btn-sm" data-action="meeting:goto" data-meeting="${esc(m.id)}" data-step="p:${esc(r.p.id)}" role="button" tabindex="0">Terug naar dit project</span></li>`).join('')}</ul>
  </section>`;
}

/* ---------- Acties ---------- */
export const solutionActions = {
  'replan:open': (el) => openSolutions(projectById(el.dataset.project)),
  'budget:open': (el) => openSolutions(projectById(el.dataset.project), { pick: 'budget' }),
  'solution:open': (el) => openSolutions(projectById(el.dataset.project), { pick: el.dataset.pick, meeting: el.dataset.meeting ? { id: el.dataset.meeting, ref: el.dataset.ref } : null }),
  'solution:rebalance': async (el) => {
    if (!guardWrite()) return;
    const list = rebalance({ weeks: 4 }).suggestions.filter((x) => el.dataset.all || x.taskId === el.dataset.task);
    if (!list.length) { toast('Dit voorstel is niet meer nodig', 'info'); return; }
    const text = `Werk verdeeld: ${list.map((x) => (x.kind === 'persoon' ? `“${x.title}” gaat van ${personName(x.from)} naar ${personName(x.to)}` : `“${x.title}” schuift naar ${fmtDateShort(x.due)}`)).join('; ')}.`.slice(0, 500);
    await busy(el, () => saveWithUndo(ops.adjustTasks(Object.fromEntries(list.map((x) => [x.taskId, x.patch])), {
      message: `🔀 Werk herverdeeld (${plural(list.length, 'stap', 'stappen')})`, decision: el.dataset.meeting ? { meetingId: el.dataset.meeting, ref: 's:vooruit', text, projectId: list.length === 1 ? list[0].projectId : null } : null,
    }), el.dataset.meeting ? 'Vastgelegd als besluit en aangepast' : 'Werk herverdeeld'));
  },
};
