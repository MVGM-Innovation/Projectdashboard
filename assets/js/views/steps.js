// Projectpagina: "Hoe staan we ervoor?" en het stappenplan (fasen met stappen, uitleg en voortgang).

import { projectTasks, personName, me, rerender } from '../store.js';
import { projectStats, phaseWork } from '../stats.js';
import { statusLine, currentPhase, hasSteps, lastCheckin, MOODS, checkinDue, hrs } from '../advice.js';
import { phaseGuide, phaseKind, guessTemplate, templateByKey } from '../templates.js';
import {
  esc, fmtDateShort, fmtNum, dateKey, plural, timeAgo, daysBetween,
} from '../util.js';
import { icon, avatar } from '../ui.js';
import { cardHead } from './components.js';
import { taskRow, quickAdd, dueInfo } from './tasks.js';
import { projectAdviceCard } from './advice.js';
import { chanceLine } from './solutions.js';
import { dateChance, budgetChance } from '../estimate.js';
import { richText } from './collab.js';

const pct = (x) => Math.round((x || 0) * 100);

function meter(label, value, note, { tone = '', mark = null } = {}) {
  return `<div class="meter ${tone ? `tone-${tone}` : ''}">
    <div class="meter-top"><span>${esc(label)}</span><b>${value == null ? '—' : `${fmtNum(pct(value))}%`}</b></div>
    <div class="meter-bar" role="img" aria-label="${esc(label)}: ${value == null ? 'onbekend' : `${pct(value)}%`}"><span style="width:${Math.min(100, pct(value))}%"></span>${mark != null ? `<i style="left:${Math.min(100, pct(mark))}%"></i>` : ''}</div>
    <div class="meter-note">${note}</div>
  </div>`;
}

/** De eerstvolgende open stap: eerst uit de huidige fase, anders de vroegste taak. */
export function nextStep(p) {
  const cur = currentPhase(p);
  return (cur && phaseWork(p, cur).open[0]) || projectTasks(p.id).filter((t) => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))[0] || null;
}

/** Kaart bovenaan het project: één oordeel, drie balken, en wat er als eerste moet gebeuren. */
export function statusCard(p, s = projectStats(p)) {
  const line = statusLine(p, s);
  const live = !p.archived && ['actief', 'gepland'].includes(p.status);
  const next = live ? nextStep(p) : null;
  const di = next ? dueInfo(next.due) : null;
  const work = s.work.known;
  const showMeters = s.budget || s.end || work;
  const exp = s.fc && !s.fc.early && s.fc.expectedTotal ? s.fc.expectedTotal : null;
  return `<section class="card status-card tone-${line.tone}">
    <div class="sc-main">
      <span class="sc-ic">${icon({ good: 'check', warning: 'alert', critical: 'alert', done: 'check' }[line.tone] || 'info')}</span>
      <div><h2>${esc(line.title)}</h2><p>${esc(line.text)}</p>${p.status === 'actief' && s.fc && !s.fc.early && s.daysLeft >= 0 ? chanceLine({ s, onTime: dateChance(p, s.end, s.fc.pace, s), inBudget: budgetChance(p, null, s) }) : ''}</div>
    </div>
    ${showMeters ? `<div class="sc-meters">
      ${p.status === 'afgerond' ? meter('Werk af', 1, 'project is afgerond', { tone: 'work' }) : meter('Werk af', work ? s.work.pct : null, work ? `${plural(projectTasks(p.id).filter((t) => t.phaseId && t.done).length, 'stap', 'stappen')} afgevinkt` : hasSteps(p) ? 'een fase heeft nog geen stappen' : 'nog geen stappenplan', { tone: 'work' })}
      ${p.status === 'afgerond' ? '' : meter('Tijd voorbij', p.status === 'gepland' ? 0 : s.timePct, s.end ? (s.daysLeft >= 0 ? `nog ${plural(s.daysLeft, 'dag', 'dagen')}, tot ${esc(fmtDateShort(s.end))}` : `einddatum was ${esc(fmtDateShort(s.end))}`) : 'geen einddatum')}
      ${meter('Uren gebruikt', s.budgetPct, s.budget ? `${hrs(s.spent)} van ${hrs(s.budget)}${exp ? `, verwacht ± ${hrs(exp)}` : ''}` : 'geen urenbudget', { tone: s.budgetPct > 1 ? 'critical' : '' })}
    </div>` : ''}
    ${next ? `<div class="sc-next"><span class="eyebrow">${icon('chevronRight')}Eerstvolgende stap</span><button class="task-title" data-action="task:edit" data-id="${esc(next.id)}">${esc(next.title)}</button><span class="muted small">${avatar(next.assignee, { size: 20 })} ${esc(next.assignee === me() ? 'Jij' : personName(next.assignee))}${di ? ` · <span class="${di.tone === 'late' ? 'text-critical' : ''}">${esc(di.label.toLowerCase())}</span>` : ''}</span><button class="btn btn-ghost btn-sm" data-action="task:toggle" data-id="${esc(next.id)}">${icon('check')}Is klaar</button></div>` : ''}
  </section>`;
}

/* ---------- Stappenplan ---------- */
const openPhases = new Map(); // projectId → Set van opengeklapte fasen (alleen als je zelf klikt)

function phaseCard(p, ph, i, cur, tpl) {
  const w = phaseWork(p, ph);
  const today = dateKey(new Date());
  const isCur = cur?.id === ph.id;
  const chosen = openPhases.get(p.id)?.get(ph.id);
  const isOpen = chosen == null ? isCur : chosen;
  const late = !ph.doneAt && ph.end && ph.end < today;
  const guide = phaseGuide(tpl, ph.kind || phaseKind(ph.name, i, p.phases.length));
  const ready = !ph.doneAt && w.steps.length > 0 && !w.open.length;
  const doneSteps = w.steps.filter((t) => t.done);
  const meta = [
    ph.start && ph.end ? `${fmtDateShort(ph.start)} – ${fmtDateShort(ph.end)}` : null,
    +ph.budgetHours ? `${fmtNum(+ph.budgetHours)} u` : null,
    ph.doneAt ? `afgerond ${fmtDateShort(ph.doneAt)}` : w.steps.length ? `${doneSteps.length} van ${w.steps.length} stappen af` : 'nog geen stappen',
  ].filter(Boolean).join(' · ');
  return `<section class="sp-phase${ph.doneAt ? ' done' : ''}${isCur ? ' now' : ''}${isOpen ? ' open' : ''}">
    <span class="sp-dot">${ph.doneAt ? icon('check') : i + 1}</span>
    <div class="sp-card">
      <button class="sp-head" data-action="steps:toggle" data-project="${esc(p.id)}" data-phase="${esc(ph.id)}" aria-expanded="${isOpen}">
        <span class="sp-name"><b>${esc(ph.name)}</b>${isCur ? `<span class="tag">${ph.start && ph.start > today ? 'als eerste' : 'nu bezig'}</span>` : ''}${late ? '<span class="tchip due late">datum voorbij</span>' : ''}</span>
        <span class="sp-meta">${esc(meta)}</span>
        <span class="sp-mini">${w.pct != null ? `<span class="mini-progress"><span style="width:${pct(w.pct)}%"></span></span>` : ''}${icon(isOpen ? 'chevronDown' : 'chevronRight')}</span>
      </button>
      ${isOpen ? `<div class="sp-body">
        <dl class="sp-guide"><div><dt>Waarom</dt><dd>${esc(guide.why)}</dd></div><div><dt>Klaar als</dt><dd>${esc(guide.done)}</dd></div></dl>
        ${w.steps.length ? `<ul class="tasks">${[...w.open, ...doneSteps].map((t) => taskRow(t, { showProject: false, showMine: true, showEstimate: true })).join('')}</ul>` : '<p class="muted small empty-line">Nog geen stappen in deze fase.</p>'}
        ${ph.doneAt ? '' : quickAdd({ projectId: p.id, phaseId: ph.id, placeholder: 'Stap toevoegen… bijv. “Demo plannen vrijdag @collega”' })}
        <div class="sp-foot">
          ${ph.doneAt ? `<button class="btn btn-ghost btn-sm" data-action="phase:reopen" data-project="${esc(p.id)}" data-phases="${esc(ph.id)}">${icon('refresh')}Fase weer openen</button>`
            : `<button class="btn ${ready ? 'btn-primary' : 'btn-ghost'} btn-sm" data-action="phase:done" data-project="${esc(p.id)}" data-phases="${esc(ph.id)}">${icon('check')}Fase afronden</button>${w.open.length ? `<span class="hint">Er ${w.open.length === 1 ? 'staat' : 'staan'} nog ${plural(w.open.length, 'stap', 'stappen')} open.</span>` : ''}`}
        </div>
      </div>` : ''}
    </div>
  </section>`;
}

export function stepsTab(p) {
  const phases = p.phases || [];
  const guess = templateByKey(p.plan?.template) || guessTemplate(p.name, p.description);
  const cur = currentPhase(p);
  const known = new Set(phases.map((ph) => ph.id));
  const loose = projectTasks(p.id).filter((t) => !t.done && !known.has(t.phaseId));
  const risks = (guess || templateByKey('algemeen')).risks;
  const c = lastCheckin(p);
  const history = (p.checkins || []).slice(-4).reverse();
  const live = !p.archived && !['afgerond'].includes(p.status);
  const makeBtn = `<button class="btn btn-primary" data-action="plan:make" data-project="${esc(p.id)}">${icon('gantt')}${phases.length ? 'Maak stappenplan' : 'Maak planning'}</button>`;

  return `${statusCard(p)}
  <section class="grid grid-main">
    <div class="card">
      ${cardHead('Stappenplan', live && phases.length ? `${hasSteps(p) ? '' : makeBtn.replace('btn-primary', 'btn-primary btn-sm')}<button class="btn btn-ghost btn-sm" data-action="replan:open" data-project="${esc(p.id)}">${icon('calendar')}Planning verschuiven</button><button class="btn btn-ghost btn-sm" data-action="project:edit" data-id="${esc(p.id)}">${icon('edit')}Fasen aanpassen</button>` : '', phases.length ? 'Vink af wat klaar is. De app rekent de rest uit.' : '')}
      ${phases.length ? `<div class="sp">${phases.map((ph, i) => phaseCard(p, ph, i, cur, guess)).join('')}</div>`
        : `<div class="empty flat"><div class="empty-art">${icon('gantt')}</div><h3>Nog geen planning</h3><p>Kies het soort project en de app maakt de fasen, stappen, datums en uren. Je past daarna aan wat niet klopt.</p>${live ? makeBtn : ''}</div>`}
      ${loose.length ? `<h3 class="sub-h">Overige taken</h3><ul class="tasks">${loose.map((t) => taskRow(t, { showProject: false, showMine: true })).join('')}</ul>` : ''}
    </div>
    <div class="stack-col">
      ${projectAdviceCard(p)}
      ${p.status === 'actief' ? `<div class="card">
        ${cardHead('Weekcheck', `<button class="btn ${checkinDue(p) ? 'btn-gold' : 'btn-ghost'} btn-sm" data-action="weekcheck:open" data-project="${esc(p.id)}">${icon('tasks')}Bijwerken</button>`, c ? `Laatste keer ${esc(timeAgo(c.at))}` : 'Een minuut per week: wat is af, en hoe loopt het?')}
        ${history.length ? `<ul class="wc-history">${history.map((x) => `<li><span class="badge tone-${MOODS[x.mood]?.tone || 'neutral'}">${icon(MOODS[x.mood]?.icon || 'minus')}${esc(MOODS[x.mood]?.label || '')}</span><div>${x.note ? `<div class="rich small">${richText(x.note)}</div>` : ''}<span class="muted small">${esc(personName(x.by))} · ${esc(daysBetween(x.at, new Date()) < 7 ? timeAgo(x.at) : fmtDateShort(x.at))}</span></div></li>`).join('')}</ul>` : ''}
      </div>` : ''}
      ${live ? `<div class="card">${cardHead('Let hierop', '', 'Valkuilen die vaak voorkomen bij dit soort projecten')}<ul class="tips">${risks.map((r) => `<li>${icon('info')}<span>${esc(r)}</span></li>`).join('')}</ul></div>` : ''}
    </div>
  </section>`;
}

export const stepActions = {
  'steps:toggle': (el) => {
    const { project, phase } = el.dataset;
    if (!openPhases.has(project)) openPhases.set(project, new Map());
    openPhases.get(project).set(phase, el.getAttribute('aria-expanded') !== 'true');
    rerender();
  },
};
