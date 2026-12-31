// Kanbanbord voor projecten: kolommen per status, slepen (muis én aanraking) of verplaatsen via het menu.
// Werkt optimistisch: de kaart staat direct op de nieuwe plek, de opslag (één commit) volgt op de achtergrond.

import {
  state, save, rerender, projectById, projectTasks, PROJECT_STATUS, BOARD_COLUMNS, boardCompare, placeProject,
} from '../store.js';
import * as ops from '../ops.js';
import { esc, fmtHours, fmtDateShort, sum, startOfDay, daysBetween } from '../util.js';
import {
  icon, avatar, healthBadge, toast, openMenu, uiLock,
} from '../ui.js';
import { progress } from '../charts.js';
import { projectStats } from '../stats.js';
import { myTimer } from '../timer.js';
import { guardWrite } from './diagnose.js';
import { unreadInfo, notesCount } from './collab.js';
import { printReport } from '../export.js';

const COLLAPSE_KEY = 'pp:board-collapsed';
const COLUMN_HELP = {
  idee: 'Ideeën en aanvragen die nog niet zijn ingepland.',
  gepland: 'Goedgekeurd en ingepland, nog niet gestart.',
  actief: 'Hier wordt nu aan gewerkt.',
  onhold: 'Tijdelijk stilgezet.',
  afgerond: 'Opgeleverd en afgesloten.',
};

/** Verplaatsingen die nog worden opgeslagen: id → { status, beforeId, afterId, token } */
const pending = new Map();

function loadCollapsed() {
  try { const v = JSON.parse(localStorage.getItem(COLLAPSE_KEY)); if (Array.isArray(v)) return new Set(v); } catch { /* */ }
  return new Set(['afgerond']);
}
function saveCollapsed(set) { try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...set])); } catch { /* */ } }

const label = (k) => PROJECT_STATUS[k]?.label || k;

/** Projecten (al gefilterd op zoekterm/persoon) verdelen over de kolommen, inclusief lopende verplaatsingen. */
export function boardColumns(list) {
  const cols = new Map(BOARD_COLUMNS.map((k) => [k, []]));
  for (const p0 of list) {
    if (p0.archived) continue;
    const pm = pending.get(p0.id);
    const p = pm ? { ...p0, status: pm.status } : p0;
    (cols.get(p.status) || cols.get('idee')).push(p);
  }
  for (const arr of cols.values()) arr.sort(boardCompare);
  for (const [id, pm] of pending) {
    const arr = cols.get(pm.status);
    const item = arr?.find((x) => x.id === id);
    if (item) placeProject(arr, item, pm);
  }
  return cols;
}

function deadlineInfo(p, s, today) {
  if (!s.end) return null;
  const d = daysBetween(today, s.end);
  const open = p.status !== 'afgerond';
  const tone = open && d < 0 ? 'late' : open && d <= 7 ? 'soon' : '';
  const tip = !open ? 'Deadline' : d < 0 ? `Deadline ${-d} ${-d === 1 ? 'dag' : 'dagen'} geleden verstreken` : d === 0 ? 'Deadline is vandaag' : `Deadline over ${d} ${d === 1 ? 'dag' : 'dagen'}`;
  return { text: fmtDateShort(s.end), tone, tip };
}

function cardHtml(p, now, today, writable) {
  const s = projectStats(p, now);
  const timer = myTimer();
  const running = timer && timer.projectId === p.id;
  const team = [...new Set([p.owner, ...(p.members || [])].filter(Boolean))];
  const openTasks = projectTasks(p.id).filter((t) => !t.done).length;
  const u = unreadInfo(p.id);
  const n = notesCount(p.id);
  const dl = deadlineInfo(p, s, today);
  const showHealth = ['warning', 'critical'].includes(s.healthInfo.tone);
  const canTimer = !p.archived && p.status !== 'afgerond' && p.status !== 'idee';
  const hours = s.budget ? `<span class="kcard-hours"><b>${fmtHours(s.spent)}</b> / ${fmtHours(s.budget)} u</span>`
    : s.spent ? `<span class="kcard-hours"><b>${fmtHours(s.spent)}</b> u · geen budget</span>` : '<span></span>';
  const foot = [
    dl ? `<span class="kmeta ${dl.tone}" title="${esc(dl.tip)}">${icon('calendar')}${esc(dl.text)}</span>` : '',
    openTasks ? `<span class="kmeta" title="${openTasks} open ${openTasks === 1 ? 'taak' : 'taken'}">${icon('tasks')}${openTasks}</span>` : '',
    n ? `<span class="kmeta" title="${n} notities">${icon('note')}${n}</span>` : '',
    u.count ? `<span class="kmeta unread${u.mention ? ' mention' : ''}" title="${u.count} ongelezen berichten${u.mention ? ', waarvan een vermelding van jou' : ''}">${icon('chat')}${u.mention ? '@' : ''}${u.count}</span>` : '',
  ].join('');
  return `<article class="kcard" data-id="${esc(p.id)}" style="--c:${esc(p.color)}">
    <div class="kcard-top">
      ${writable ? `<span class="kcard-grip" title="Slepen om te verplaatsen">${icon('grip')}</span>` : ''}
      ${p.code ? `<span class="code">${esc(p.code)}</span>` : ''}
      <span class="grow"></span>
      ${running ? '<span class="kmeta live" title="Jouw timer loopt op dit project"><span class="pulse"></span>Loopt</span>'
        : canTimer ? `<button type="button" class="icon-btn kcard-play" data-action="timer:start" data-project="${esc(p.id)}" aria-label="Timer starten op ${esc(p.name)}" title="Timer starten">${icon('play')}</button>` : ''}
      <button type="button" class="icon-btn kcard-more" data-action="board:menu" data-id="${esc(p.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Acties voor ${esc(p.name)}" title="Verplaatsen en meer">${icon('more')}</button>
    </div>
    <h3 class="kcard-title"><a href="#/project/${esc(p.id)}" draggable="false">${esc(p.name)}</a></h3>
    ${p.client ? `<p class="kcard-client">${esc(p.client)}</p>` : ''}
    ${showHealth ? `<div class="kcard-health">${healthBadge(s.health)}</div>` : ''}
    ${s.budget ? progress(s.budgetPct, p.status === 'actief' ? s.timePct : null, { tone: s.healthInfo.tone, label: p.name }) : ''}
    <div class="kcard-row">${hours}<span class="avatars">${team.slice(0, 3).map((l) => avatar(l, { size: 22 })).join('')}${team.length > 3 ? `<span class="more">+${team.length - 3}</span>` : ''}</span></div>
    ${foot ? `<div class="kcard-foot">${foot}</div>` : ''}
  </article>`;
}

export function boardHtml(list) {
  const now = new Date();
  const today = startOfDay(now);
  const writable = !state.readOnly;
  const collapsed = loadCollapsed();
  const cols = boardColumns(list);
  return `<div class="kboard-wrap"><section class="kboard${writable ? '' : ' readonly'}" aria-label="Kanbanbord projecten">${BOARD_COLUMNS.map((k) => {
    const items = cols.get(k);
    const budget = sum(items, (p) => projectStats(p, now).budget);
    if (collapsed.has(k)) {
      return `<section class="kcol collapsed kcol-${k}" data-status="${k}" aria-label="${esc(label(k))}">
        <button type="button" class="kcol-expand" data-action="board:collapse" data-status="${k}" aria-expanded="false" title="${esc(label(k))} uitklappen">
          ${icon('chevronRight')}<span class="kcol-vtitle">${esc(label(k))}</span><span class="kcount">${items.length}</span>
        </button>
      </section>`;
    }
    return `<section class="kcol kcol-${k}" data-status="${k}" aria-label="${esc(label(k))}">
      <header class="kcol-head">
        <h2 data-tip="${esc(COLUMN_HELP[k] || '')}">${esc(label(k))}</h2>
        <span class="kcount" title="${items.length} projecten">${items.length}</span>
        <span class="grow"></span>
        ${budget ? `<span class="kcol-sum" title="Totaal urenbudget in deze kolom">${fmtHours(budget)} u</span>` : ''}
        <button type="button" class="icon-btn kcol-fold" data-action="board:collapse" data-status="${k}" aria-expanded="true" aria-label="${esc(label(k))} inklappen" title="Inklappen">${icon('chevronLeft')}</button>
      </header>
      <div class="kcol-body">${items.map((p) => cardHtml(p, now, today, writable)).join('')}<p class="kcol-empty">${writable ? 'Sleep een project hierheen' : 'Geen projecten'}</p></div>
      ${writable ? `<button type="button" class="kcol-add" data-action="board:add" data-status="${k}">${icon('plus')}${k === 'idee' ? 'Idee toevoegen' : 'Project toevoegen'}</button>` : ''}
    </section>`;
  }).join('')}</section></div>
  <p class="kboard-hint muted small">${writable ? `${icon('info')}Sleep een kaart naar een andere kolom of plek, of gebruik <b>⋮</b> op de kaart. Elke verplaatsing staat in de activiteit.` : `${icon('lock')}Alleen-lezen: verplaatsen kan pas als je schrijfrechten hebt.`} Gearchiveerde projecten staan niet op het bord.</p>`;
}

/* ---------- Verplaatsen (gedeeld door slepen, menu en ongedaan maken) ---------- */
function visibleColumnIds(status) {
  return [...document.querySelectorAll(`.kcol[data-status="${status}"] .kcard[data-id]`)].map((c) => c.dataset.id);
}

async function commitMove(id, status, pos, from, { undoable = true } = {}) {
  if (!guardWrite()) { rerender(); return; }
  const p = projectById(id);
  if (!p) return;
  const token = {};
  pending.set(id, { status, beforeId: pos.beforeId || null, afterId: pos.afterId || null, token });
  rerender();
  try {
    await save(ops.moveProject(id, status, pos));
    if (from && from.status !== status && undoable) {
      toast(`${p.name} → ${label(status)}`, 'success', {
        timeout: 6000,
        action: { label: 'Ongedaan maken', run: () => commitMove(id, from.status, { beforeId: from.beforeId, afterId: from.afterId }, { status }, { undoable: false }) },
      });
    }
  } catch (e) {
    toast(`Verplaatsen mislukt: ${e.message}`, 'error');
  } finally {
    if (pending.get(id)?.token === token) pending.delete(id);
    // niet her-renderen terwijl iemand intussen typt (bijv. in het zoekveld)
    if (!document.activeElement?.matches?.('input, textarea, select')) rerender();
  }
}

function currentPosition(id) {
  const card = document.querySelector(`.kcard[data-id="${CSS.escape(id)}"]`);
  const p = projectById(id);
  return {
    status: card?.closest('.kcol')?.dataset.status || p?.status,
    beforeId: card ? nextCard(card)?.dataset.id || null : null,
    afterId: card ? prevCard(card)?.dataset.id || null : null,
  };
}

function nextCard(el) { let n = el.nextElementSibling; while (n && !n.matches('.kcard')) n = n.nextElementSibling; return n; }
function prevCard(el) { let n = el.previousElementSibling; while (n && !n.matches('.kcard')) n = n.previousElementSibling; return n; }

/* ---------- Slepen met pointer events (muis overal op de kaart, aanraking via de greep) ---------- */
let drag = null;
const THRESHOLD = 5;

function onPointerDown(e) {
  if (state.readOnly || drag) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const card = e.target.closest?.('.kboard .kcard[data-id]');
  if (!card) return;
  const onGrip = !!e.target.closest('.kcard-grip');
  if (e.pointerType !== 'mouse' && !onGrip) return; // op touch blijft scrollen werken buiten de greep
  if (!onGrip && e.target.closest('button, input, select, textarea')) return;
  drag = { id: card.dataset.id, card, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, started: false, pointerId: e.pointerId };
  if (onGrip) e.preventDefault();
}

function startDrag() {
  const { card } = drag;
  const r = card.getBoundingClientRect();
  drag.dx = drag.x0 - r.left;
  drag.dy = drag.y0 - r.top;
  drag.from = { status: card.closest('.kcol').dataset.status, beforeId: nextCard(card)?.dataset.id || null, afterId: prevCard(card)?.dataset.id || null };
  const ghost = card.cloneNode(true);
  ghost.classList.add('kcard-ghost');
  ghost.removeAttribute('data-id');
  ghost.style.width = `${r.width}px`;
  ghost.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ghost);
  drag.ghost = ghost;
  card.style.height = `${r.height}px`;
  card.classList.add('is-placeholder');
  document.body.classList.add('kb-dragging');
  uiLock.dragging = true;
  drag.started = true;
  drag.scroller = card.closest('.kboard');
  tick();
}

function moveGhost() {
  if (drag?.ghost) drag.ghost.style.transform = `translate(${drag.x - drag.dx}px, ${drag.y - drag.dy}px) rotate(2deg)`;
}

function updateTarget() {
  const { x, y, card } = drag;
  const el = document.elementFromPoint(x, y);
  const col = el?.closest?.('.kcol');
  document.querySelectorAll('.kcol.drop-target').forEach((c) => { if (c !== col) c.classList.remove('drop-target'); });
  if (!col) return;
  col.classList.add('drop-target');
  if (col.classList.contains('collapsed')) { drag.collapsedTarget = col.dataset.status; card.classList.add('is-away'); return; }
  drag.collapsedTarget = null;
  card.classList.remove('is-away');
  const body = col.querySelector('.kcol-body');
  const cards = [...body.querySelectorAll('.kcard:not(.is-placeholder)')];
  let before = null;
  for (const c of cards) { const r = c.getBoundingClientRect(); if (y < r.top + r.height / 2) { before = c; break; } }
  const ref = before || body.querySelector('.kcol-empty');
  if (card.parentElement !== body || card.nextElementSibling !== ref) body.insertBefore(card, ref);
}

/** Automatisch scrollen bij de randen van het bord en het venster. */
function tick() {
  if (!drag?.started) return;
  const edge = 56;
  const sc = drag.scroller;
  if (sc) {
    const r = sc.getBoundingClientRect();
    if (drag.x < r.left + edge) sc.scrollLeft -= Math.ceil((r.left + edge - drag.x) / 4);
    else if (drag.x > r.right - edge) sc.scrollLeft += Math.ceil((drag.x - (r.right - edge)) / 4);
  }
  if (drag.y < edge + 64) window.scrollBy(0, -Math.ceil((edge + 64 - drag.y) / 4));
  else if (drag.y > window.innerHeight - edge) window.scrollBy(0, Math.ceil((drag.y - (window.innerHeight - edge)) / 4));
  updateTarget();
  drag.raf = requestAnimationFrame(tick);
}

function onPointerMove(e) {
  if (!drag || (drag.pointerId != null && e.pointerId !== drag.pointerId)) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (!drag.started) {
    if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) < THRESHOLD) return;
    startDrag();
  }
  e.preventDefault();
  moveGhost();
}

function endDrag(cancelled) {
  const d = drag;
  drag = null;
  if (!d?.started) return;
  cancelAnimationFrame(d.raf);
  d.ghost?.remove();
  document.querySelectorAll('.kcol.drop-target').forEach((c) => c.classList.remove('drop-target'));
  document.body.classList.remove('kb-dragging');
  uiLock.dragging = false;
  // de klik die direct op het loslaten volgt mag de kaart niet openen
  const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
  let status;
  let pos;
  if (cancelled) {
    status = d.from.status;
  } else if (d.collapsedTarget) {
    status = d.collapsedTarget;
    const first = boardColumns(state.db.projects).get(status).find((x) => x.id !== d.id);
    pos = { beforeId: first?.id || null, afterId: null };
  } else {
    status = d.card.closest('.kcol')?.dataset.status || d.from.status;
    pos = { beforeId: nextCard(d.card)?.dataset.id || null, afterId: prevCard(d.card)?.dataset.id || null };
  }
  const unchanged = cancelled || (status === d.from.status && pos.beforeId === d.from.beforeId && pos.afterId === d.from.afterId);
  if (unchanged) { rerender(); return; }
  commitMove(d.id, status, pos, d.from);
}

document.addEventListener('pointerdown', onPointerDown);
document.addEventListener('pointermove', onPointerMove, { passive: false });
document.addEventListener('pointerup', (e) => { if (drag && (drag.pointerId == null || e.pointerId === drag.pointerId)) endDrag(false); });
document.addEventListener('pointercancel', () => { if (drag) endDrag(true); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag?.started) { e.preventDefault(); endDrag(true); } }, true);
document.addEventListener('dragstart', (e) => { if (e.target.closest?.('.kboard')) e.preventDefault(); });
// Klik ergens op de kaart (niet op een knop) opent het project; de titel is de echte link voor toetsenbord en nieuw tabblad.
document.addEventListener('click', (e) => {
  const card = e.target.closest?.('.kboard .kcard[data-id]');
  if (!card || e.defaultPrevented || e.target.closest('a, button, input, select, textarea')) return;
  location.hash = `#/project/${card.dataset.id}`;
});

/* ---------- Menu op de kaart (toetsenbord, aanraking en wie niet wil slepen) ---------- */
function cardMenu(btn) {
  const id = btn.dataset.id;
  const p = projectById(id);
  if (!p) return;
  const cur = currentPosition(id);
  const ids = visibleColumnIds(cur.status);
  const i = ids.indexOf(id);
  const items = [{ heading: 'Verplaatsen naar' }];
  for (const k of BOARD_COLUMNS) {
    items.push({
      label: label(k),
      icon: k === cur.status ? 'check' : null,
      current: k === cur.status,
      disabled: k === cur.status || !!state.readOnly,
      run: () => {
        const first = boardColumns(state.db.projects).get(k).find((x) => x.id !== id);
        return commitMove(id, k, { beforeId: first?.id || null }, cur);
      },
    });
  }
  items.push({ sep: true });
  items.push({ label: 'Omhoog', icon: 'arrowUp', disabled: i <= 0 || !!state.readOnly, run: () => commitMove(id, cur.status, { beforeId: ids[i - 1] }, cur) });
  items.push({ label: 'Omlaag', icon: 'arrowDown', disabled: i < 0 || i >= ids.length - 1 || !!state.readOnly, run: () => commitMove(id, cur.status, { afterId: ids[i + 1] }, cur) });
  items.push({ sep: true });
  items.push({ label: 'Project openen', icon: 'external', run: () => { location.hash = `#/project/${id}`; } });
  items.push({ label: 'Bewerken', icon: 'edit', run: async () => { const { openProjectModal } = await import('./projects.js'); openProjectModal(projectById(id)); } });
  openMenu(btn, items, { label: `Acties voor ${p.name}` });
}

export const boardActions = {
  'board:menu': (el) => cardMenu(el),
  'board:collapse': (el) => {
    const set = loadCollapsed();
    const k = el.dataset.status;
    if (set.has(k)) set.delete(k); else set.add(k);
    saveCollapsed(set);
    rerender();
    document.querySelector(`.kcol[data-status="${k}"] [data-action="board:collapse"]`)?.focus({ preventScroll: true });
  },
  'board:add': async (el) => {
    const { status } = el.dataset;
    if (['actief', 'gepland'].includes(status)) { const { openWizard } = await import('./wizard.js'); openWizard(null, { status }); return; }
    const { openProjectModal } = await import('./projects.js');
    openProjectModal(null, { status });
  },
};

/* ---------- Afdrukken: statusoverzicht per kolom ---------- */
export function printBoard(list, { subtitle = '' } = {}) {
  const now = new Date();
  const today = startOfDay(now);
  const cols = boardColumns(list);
  const body = BOARD_COLUMNS.map((k) => {
    const items = cols.get(k);
    if (!items.length) return '';
    return `<h2>${esc(label(k))} <span class="muted">(${items.length})</span></h2>
      <table class="ptable"><tr><th>Project</th><th>Opdrachtgever</th><th>Leider</th><th class="num">Uren / budget</th><th>Deadline</th><th>Gezondheid</th><th class="num">Open taken</th></tr>
      ${items.map((p) => {
        const s = projectStats(p, now);
        const dl = deadlineInfo(p, s, today);
        return `<tr><td><span class="dot" style="--c:${esc(p.color)}"></span> <b>${esc(p.name)}</b>${p.code ? ` <span class="muted">${esc(p.code)}</span>` : ''}</td>
          <td>${esc(p.client || '')}</td><td>${esc(state.db.people.get(p.owner)?.name || p.owner || '')}</td>
          <td class="num">${fmtHours(s.spent)} / ${s.budget ? fmtHours(s.budget) : '—'}</td>
          <td>${dl ? `${esc(dl.text)}${dl.tone === 'late' ? ' (verstreken)' : ''}` : '—'}</td>
          <td>${esc(s.healthInfo.label)}</td><td class="num">${projectTasks(p.id).filter((t) => !t.done).length || ''}</td></tr>`;
      }).join('')}</table>`;
  }).join('');
  printReport({ title: 'Projectbord', subtitle: subtitle || `Stand per ${esc(fmtDateShort(now))} · ${list.filter((p) => !p.archived).length} projecten`, bodyHtml: body || '<p>Geen projecten.</p>', landscape: true });
}
