// Samenwerken per project: gedeelde notities en een projectchat.

import {
  state, me, save, rerender, personName, projectById, projectNotes, projectChat, isDemo,
} from '../store.js';
import * as ops from '../ops.js';
import {
  esc, uid, timeAgo, timeKey, dateKey, fmtDayLong, startOfDay, addDays, fmtDateTime,
} from '../util.js';
import { icon, avatar, openModal, toast, confirmDialog, busy, emptyState } from '../ui.js';
import { guardWrite } from './diagnose.js';
import { download, printReport } from '../export.js';

/* =========================================================
   Eenvoudige, veilige opmaak (alles wordt eerst ge-escaped)
   # kop · - lijst · - [ ] taak · **vet** · _schuin_ · links · @naam
   ========================================================= */
function inline(s) {
  let x = esc(s);
  x = x.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  x = x.replace(/(^|[\s(])_([^_]+?)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
  x = x.replace(/(^|[\s(])@([a-z0-9](?:[a-z0-9-]{0,38}))(?![\w-])/gi, (m, pre, login) => (state.db.people.has(login)
    ? `${pre}<span class="mention${login === me() ? ' me' : ''}" title="@${esc(login)}">@${esc(personName(login))}</span>`
    : m));
  x = x.replace(/https?:\/\/(?:(?!&quot;|&#39;|&lt;|&gt;)[^\s<])+/g, (raw) => {
    const [, url, tail] = raw.match(/^(.*?)([.,;:!?)\]]*)$/);
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${tail}`;
  });
  return x;
}

export function richText(text, { checkable = false } = {}) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let html = '';
  let list = null;
  let para = [];
  const flushPara = () => { if (para.length) { html += `<p>${para.join('<br>')}</p>`; para = []; } };
  const closeList = () => { if (list) { html += '</ul>'; list = null; } };
  lines.forEach((line, i) => {
    let m;
    if (!line.trim()) { flushPara(); closeList(); return; }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { flushPara(); closeList(); html += `<h${m[1].length + 3}>${inline(m[2])}</h${m[1].length + 3}>`; return; }
    if ((m = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
      flushPara();
      if (list !== 'check') { closeList(); html += '<ul class="checks">'; list = 'check'; }
      const done = m[1] !== ' ';
      html += `<li class="${done ? 'done' : ''}">${checkable ? `<button type="button" class="check-btn sm" data-action="note:check" data-line="${i}" aria-pressed="${done}" aria-label="${done ? 'Markeer als open' : 'Afvinken'}">${done ? icon('check') : ''}</button>` : `<span class="check-btn sm ${done ? 'on' : ''}">${done ? icon('check') : ''}</span>`}<span>${inline(m[2])}</span></li>`;
      return;
    }
    if ((m = line.match(/^\s*[-*]\s+(.*)$/))) {
      flushPara();
      if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; }
      html += `<li>${inline(m[1])}</li>`;
      return;
    }
    closeList();
    para.push(inline(line));
  });
  flushPara();
  closeList();
  return html || '<p class="muted">Leeg</p>';
}

const plain = (text, n = 120) => {
  const s = String(text || '').replace(/^#+\s+/gm, '').replace(/^\s*[-*]\s+(\[[ xX]\]\s+)?/gm, '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/* =========================================================
   NOTITIES
   ========================================================= */
const nv = { projectId: null, selected: null, editing: null, q: '' };

function resetNotes(pid) {
  if (nv.projectId !== pid) { nv.projectId = pid; nv.selected = null; nv.editing = null; nv.q = ''; }
}

export function notesCount(pid) { return projectNotes(pid).length; }

export function notesTab(p) {
  resetNotes(p.id);
  const all = projectNotes(p.id);
  const q = nv.q.trim().toLowerCase();
  const list = q ? all.filter((n) => `${n.title} ${n.body}`.toLowerCase().includes(q)) : all;
  if (!nv.editing && (!nv.selected || !all.some((n) => n.id === nv.selected))) nv.selected = all[0]?.id || null;
  const sel = all.find((n) => n.id === nv.selected);
  const listHtml = list.length ? `<ul class="note-list">${list.map((n) => `
    <li><button class="note-item${n.id === nv.selected && !nv.editing?.isNew ? ' active' : ''}" data-action="note:select" data-id="${esc(n.id)}">
      <span class="note-item-title">${n.pinned ? `<span class="pin" title="Vastgepind">${icon('flag')}</span>` : ''}${esc(n.title || 'Zonder titel')}</span>
      <span class="note-item-ex">${esc(plain(n.body, 90)) || '<i>Leeg</i>'}</span>
      <span class="note-item-meta">${avatar(n.updatedBy, { size: 18 })}${esc(personName(n.updatedBy))} · ${esc(timeAgo(n.updatedAt))}</span>
    </button></li>`).join('')}</ul>`
    : `<p class="muted small empty-line">${q ? 'Geen notities gevonden.' : 'Nog geen notities voor dit project.'}</p>`;

  let right;
  if (nv.editing) {
    const e = nv.editing;
    right = `<form class="form note-edit" data-on-submit="note:save">
      <input type="text" name="title" class="note-title-input" maxlength="140" placeholder="Titel, bijv. Besluitenlijst stuurgroep" value="${esc(e.title)}" data-on-input="note:draft" required>
      <textarea name="body" rows="16" maxlength="20000" placeholder="Schrijf hier je notitie…" data-on-input="note:draft">${esc(e.body)}</textarea>
      <p class="hint">Opmaak: <code># kop</code> · <code>- lijst</code> · <code>- [ ] taak</code> · <code>**vet**</code> · <code>_schuin_</code> · links · <code>@gebruikersnaam</code> om iemand te noemen</p>
      <div class="row gap-s"><button class="btn btn-primary" type="submit">${icon('check')}${e.isNew ? 'Notitie opslaan' : 'Wijzigingen opslaan'}</button><button class="btn btn-ghost" type="button" data-action="note:cancel">Annuleren</button>${e.base ? `<span class="muted small">Je bewerkt de versie van ${esc(timeAgo(e.base))}</span>` : ''}</div>
    </form>`;
  } else if (sel) {
    right = `<article class="note-view">
      <div class="note-head">
        <div><h2>${sel.pinned ? `<span class="pin">${icon('flag')}</span>` : ''}${esc(sel.title || 'Zonder titel')}</h2>
        <div class="muted small">Gemaakt door ${esc(personName(sel.createdBy))} · ${esc(fmtDateTime(sel.createdAt))}${sel.updatedAt !== sel.createdAt ? ` · laatst bewerkt door <b>${esc(personName(sel.updatedBy))}</b> ${esc(timeAgo(sel.updatedAt))}` : ''}</div></div>
        <div class="row gap-xs wrap">
          <button class="btn btn-ghost btn-sm" data-action="note:edit">${icon('edit')}Bewerken</button>
          <button class="btn btn-ghost btn-sm" data-action="note:pin">${icon('flag')}${sel.pinned ? 'Losmaken' : 'Vastpinnen'}</button>
          <button class="icon-btn" data-action="note:print" title="Afdrukken / PDF">${icon('printer')}</button>
          <button class="icon-btn" data-action="note:delete" title="Verwijderen">${icon('trash')}</button>
        </div>
      </div>
      <div class="rich">${richText(sel.body, { checkable: true })}</div>
    </article>`;
  } else {
    right = emptyState('Nog geen notities', 'Leg besluiten, afspraken, actiepunten of contactpersonen vast. Iedereen in het team kan ze lezen en aanvullen.', `<button class="btn btn-primary" data-action="note:new">${icon('plus')}Eerste notitie maken</button>`);
  }
  return `<section class="notes-grid">
    <div class="card notes-side">
      <div class="row gap-s"><div class="search grow">${icon('search')}<input type="search" placeholder="Zoek in notities…" value="${esc(nv.q)}" data-on-input="note:search" aria-label="Zoek in notities"></div><button class="btn btn-primary btn-sm" data-action="note:new" title="Nieuwe notitie">${icon('plus')}Nieuw</button></div>
      ${listHtml}
    </div>
    <div class="card note-main">${right}</div>
  </section>`;
}

async function saveNote(force = false) {
  const e = nv.editing;
  const pid = nv.projectId;
  if (!e) return;
  if (!e.title.trim()) { toast('Geef de notitie een titel', 'error'); document.querySelector('.note-title-input')?.focus(); return; }
  const btn = document.querySelector('.note-edit button[type=submit]');
  await busy(btn, async () => {
    try {
      if (e.isNew) {
        const o = ops.createNote(pid, { title: e.title.trim(), body: e.body });
        await save(o);
        nv.selected = o.id;
      } else {
        await save(ops.updateNote(pid, e.id, { title: e.title.trim(), body: e.body }, { baseUpdatedAt: e.base, force }));
        nv.selected = e.id;
      }
      nv.editing = null;
      toast('Notitie opgeslagen', 'success', { timeout: 2000 });
      rerender();
    } catch (err) {
      if (err.code === 'note-conflict') return conflictDialog(err.note);
      toast(err.message, 'error');
    }
  });
}

function conflictDialog(theirs) {
  openModal({
    title: 'Notitie is intussen gewijzigd',
    size: 'md',
    body: `<p><b>${esc(personName(theirs.updatedBy))}</b> heeft deze notitie ${esc(timeAgo(theirs.updatedAt))} ook aangepast, terwijl jij aan het bewerken was.</p>
      <p>Wat wil je doen?</p>
      <ul class="checklist"><li>${icon('info')}<span><b>Mijn versie opslaan</b> overschrijft hun wijzigingen (die blijven terug te vinden in de Git-historie).</span></li>
      <li>${icon('info')}<span><b>Samenvoegen</b> kopieert jouw tekst naar het klembord en opent hun versie, zodat je jouw aanvullingen erin kunt plakken.</span></li></ul>`,
    footer: '<button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-ghost" data-merge>Samenvoegen</button><button class="btn btn-primary" data-force>Mijn versie opslaan</button>',
    onMount: (el, api) => {
      el.querySelector('[data-force]').onclick = () => { api.close(); saveNote(true); };
      el.querySelector('[data-merge]').onclick = async () => {
        try { await navigator.clipboard.writeText(nv.editing?.body || ''); toast('Jouw tekst staat op het klembord', 'success'); } catch { /* */ }
        api.close();
        nv.editing = { id: theirs.id, title: theirs.title, body: theirs.body, base: theirs.updatedAt, isNew: false };
        rerender();
      };
    },
  });
}

export const noteActions = {
  'note:search': (el) => {
    nv.q = el.value;
    clearTimeout(noteSearchT);
    noteSearchT = setTimeout(() => { const pos = el.selectionStart; rerender(); const i = document.querySelector('.notes-side input[type=search]'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 150);
  },
  'note:select': (el) => {
    if (nv.editing && !confirm('Je bent een notitie aan het bewerken. Wijzigingen weggooien?')) return;
    nv.editing = null;
    nv.selected = el.dataset.id;
    rerender();
  },
  'note:new': () => {
    if (!guardWrite()) return;
    nv.editing = { id: null, title: '', body: '', base: null, isNew: true };
    rerender();
    setTimeout(() => document.querySelector('.note-title-input')?.focus(), 30);
  },
  'note:edit': () => {
    if (!guardWrite()) return;
    const n = projectNotes(nv.projectId).find((x) => x.id === nv.selected);
    if (!n) return;
    nv.editing = { id: n.id, title: n.title, body: n.body, base: n.updatedAt, isNew: false };
    rerender();
    setTimeout(() => { const t = document.querySelector('.note-edit textarea'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 30);
  },
  'note:draft': (el) => { if (nv.editing) nv.editing[el.name] = el.value; },
  'note:cancel': () => {
    const e = nv.editing;
    const orig = e && !e.isNew ? projectNotes(nv.projectId).find((x) => x.id === e.id) : null;
    const dirty = e && (e.isNew ? (e.title || e.body) : (orig && (orig.title !== e.title || orig.body !== e.body)));
    if (dirty && !confirm('Wijzigingen weggooien?')) return;
    nv.editing = null;
    rerender();
  },
  'note:save': () => saveNote(false),
  'note:pin': async (el) => {
    if (!guardWrite()) return;
    const n = projectNotes(nv.projectId).find((x) => x.id === nv.selected);
    if (!n) return;
    await busy(el, async () => {
      try { await save(ops.updateNote(nv.projectId, n.id, { pinned: !n.pinned }, { force: true, quiet: true })); } catch (e) { toast(e.message, 'error'); }
    });
  },
  'note:check': async (el) => {
    if (!guardWrite()) return;
    const n = projectNotes(nv.projectId).find((x) => x.id === nv.selected);
    if (!n) return;
    const lines = n.body.split('\n');
    const i = +el.dataset.line;
    if (!/^\s*[-*]\s+\[( |x|X)\]/.test(lines[i] || '')) return;
    lines[i] = lines[i].replace(/\[( |x|X)\]/, (m, c) => (c === ' ' ? '[x]' : '[ ]'));
    el.disabled = true;
    try {
      await save(ops.updateNote(nv.projectId, n.id, { body: lines.join('\n') }, { baseUpdatedAt: n.updatedAt, quiet: true }));
    } catch (e) {
      toast(e.code === 'note-conflict' ? 'De notitie is net door iemand anders aangepast; probeer het nog eens.' : e.message, 'error');
      el.disabled = false;
    }
  },
  'note:delete': async () => {
    if (!guardWrite()) return;
    const n = projectNotes(nv.projectId).find((x) => x.id === nv.selected);
    if (!n) return;
    if (!(await confirmDialog({ title: 'Notitie verwijderen?', message: `“${esc(n.title)}” wordt voor iedereen verwijderd. In de Git-historie blijft hij terug te vinden.`, confirmLabel: 'Verwijderen', danger: true }))) return;
    try { await save(ops.deleteNote(nv.projectId, n.id)); nv.selected = null; toast('Notitie verwijderd'); } catch (e) { toast(e.message, 'error'); }
  },
  'note:print': () => {
    const n = projectNotes(nv.projectId).find((x) => x.id === nv.selected);
    const p = projectById(nv.projectId);
    if (!n) return;
    printReport({ title: n.title || 'Notitie', subtitle: `${esc(p?.name || '')} · laatst bewerkt door ${esc(personName(n.updatedBy))}, ${esc(fmtDateTime(n.updatedAt))}`, bodyHtml: `<div class="rich">${richText(n.body)}</div>` });
  },
};
let noteSearchT;

/* =========================================================
   CHAT
   ========================================================= */
const cv = { projectId: null, drafts: {}, pending: new Map(), stick: true, scrollTop: null };

// Gelezen-tot per project (per gebruiker, in deze browser)
const readKey = () => `pp:read:${state.backend?.kind}:${me()}`;
function readState() {
  let r;
  try { r = JSON.parse(localStorage.getItem(readKey()) || 'null'); } catch { r = null; }
  // Demo: berichten van de afgelopen dag tonen als ongelezen, zodat je ziet hoe het werkt
  if (!r) { r = { _init: new Date(Date.now() - (isDemo() ? 20 * 3600000 : 0)).toISOString() }; try { localStorage.setItem(readKey(), JSON.stringify(r)); } catch { /* */ } }
  return r;
}
export function markRead(pid) {
  const list = projectChat(pid);
  if (!list.length) return;
  const r = readState();
  const last = list[list.length - 1].ts;
  if (r[pid] === last) return;
  r[pid] = last;
  try { localStorage.setItem(readKey(), JSON.stringify(r)); } catch { /* */ }
  window.dispatchEvent(new CustomEvent('pp:read', { detail: { pid } }));
}
export function unreadInfo(pid) {
  if (!state.user) return { count: 0, mention: false };
  const r = readState();
  const since = r[pid] || r._init;
  let count = 0;
  let mention = false;
  const tag = new RegExp(`(^|[\\s(])@${me()}(?![\\w-])`, 'i');
  for (const m of projectChat(pid)) {
    if (m.user === me() || m.deleted || m.ts <= since) continue;
    count++;
    if (tag.test(m.text)) mention = true;
  }
  return { count, mention };
}
export function totalUnread() {
  let n = 0;
  for (const pid of state.db.chatByProject.keys()) if (projectById(pid) && !projectById(pid).archived) n += unreadInfo(pid).count;
  return n;
}

function dayLabel(ts) {
  const d = startOfDay(ts);
  const today = startOfDay(new Date());
  if (+d === +today) return 'Vandaag';
  if (+d === +addDays(today, -1)) return 'Gisteren';
  return fmtDayLong(ts);
}

export function messagesHtml(pid) {
  const msgs = [...projectChat(pid), ...[...cv.pending.values()].filter((m) => m.projectId === pid && !projectChat(pid).some((x) => x.id === m.id))];
  if (!msgs.length) return `<div class="chat-empty">${icon('chat')}<p><b>Nog geen berichten.</b><br>Stel een vraag, deel een update of noem een collega met <code>@gebruikersnaam</code>.</p></div>`;
  const r = readState();
  const readUntil = r[pid] || r._init;
  let html = '';
  let lastDay = null;
  let prev = null;
  let unreadMarked = false;
  for (const m of msgs) {
    const day = dateKey(m.ts);
    if (day !== lastDay) { html += `<div class="chat-day"><span>${esc(dayLabel(m.ts))}</span></div>`; lastDay = day; prev = null; }
    if (!unreadMarked && m.user !== me() && m.ts > readUntil && !m.pending) { html += '<div class="chat-unread"><span>Nieuwe berichten</span></div>'; unreadMarked = true; prev = null; }
    const grouped = prev && prev.user === m.user && (new Date(m.ts) - new Date(prev.ts)) < 5 * 60000;
    const mine = m.user === me();
    const mentionMe = !mine && new RegExp(`(^|[\\s(])@${me()}(?![\\w-])`, 'i').test(m.text || '');
    html += `<div class="msg${mine ? ' mine' : ''}${grouped ? ' grouped' : ''}${m.pending ? ' pending' : ''}${m.failed ? ' failed' : ''}${mentionMe ? ' mention-me' : ''}" data-id="${esc(m.id)}">
      ${grouped ? '<span class="msg-av"></span>' : `<span class="msg-av">${avatar(m.user, { size: 32 })}</span>`}
      <div class="msg-body">
        ${grouped ? '' : `<div class="msg-meta"><b>${esc(personName(m.user))}</b><span>${esc(timeKey(m.ts))}</span></div>`}
        <div class="msg-bubble" title="${esc(fmtDateTime(m.ts))}">${m.deleted ? '<i class="muted">Bericht verwijderd</i>' : richText(m.text)}${m.editedAt && !m.deleted ? '<span class="msg-edited">(bewerkt)</span>' : ''}</div>
        ${m.pending && !m.failed ? `<div class="msg-status">${icon('clock')}Versturen…</div>` : ''}
        ${m.failed ? `<div class="msg-status err">${icon('alert')}Niet verstuurd: ${esc(m.failed)} <button class="btn btn-ghost btn-sm" data-action="chat:retry" data-id="${esc(m.id)}">Opnieuw</button><button class="btn btn-ghost btn-sm" data-action="chat:discard" data-id="${esc(m.id)}">Weggooien</button></div>` : ''}
      </div>
      ${mine && !m.pending && !m.deleted ? `<div class="msg-actions"><button class="icon-btn" data-action="chat:edit" data-id="${esc(m.id)}" title="Bewerken">${icon('edit')}</button><button class="icon-btn" data-action="chat:delete" data-id="${esc(m.id)}" title="Verwijderen">${icon('trash')}</button></div>` : ''}
    </div>`;
    prev = m;
  }
  return html;
}

export function chatTab(p) {
  if (cv.projectId !== p.id) { cv.projectId = p.id; cv.stick = true; cv.scrollTop = null; }
  const people = [...new Set([p.owner, ...(p.members || []), ...projectChat(p.id).map((m) => m.user)].filter(Boolean))];
  return `<section class="card chat">
    <div class="chat-head">
      <div><h2>Projectchat</h2><p class="card-sub">Alleen zichtbaar voor mensen met toegang tot de planner. Berichten worden ${isDemo() ? 'in deze browser' : 'in GitHub'} bewaard.</p></div>
      <div class="row gap-s"><span class="avatars">${people.slice(0, 8).map((l) => avatar(l, { size: 26 })).join('')}</span><button class="btn btn-ghost btn-sm" data-action="chat:export" title="Download het gesprek als tekstbestand">${icon('download')}Exporteren</button></div>
    </div>
    <div class="chat-messages" id="chat-messages" aria-live="polite">${messagesHtml(p.id)}</div>
    <form class="chat-compose" data-on-submit="chat:send">
      <textarea name="text" rows="1" maxlength="4000" placeholder="Bericht aan het projectteam…  (@gebruikersnaam om iemand te noemen)" data-on-input="chat:draft" aria-label="Bericht">${esc(cv.drafts[p.id] || '')}</textarea>
      <button class="btn btn-primary" type="submit" aria-label="Versturen">${icon('send')}Verstuur</button>
    </form>
    <p class="hint chat-hint">Enter = versturen · Shift+Enter = nieuwe regel · opmaak: **vet**, - lijst, links</p>
  </section>`;
}

function autoSize(t) { t.style.height = 'auto'; t.style.height = `${Math.min(180, t.scrollHeight + 2)}px`; }

/** Na het tekenen: scrollpositie, invoerveld en gelezen-status. */
export function mountChat(root, pid) {
  const box = root.querySelector('#chat-messages');
  if (!box) return;
  if (cv.stick || cv.scrollTop == null) box.scrollTop = box.scrollHeight; else box.scrollTop = cv.scrollTop;
  box.addEventListener('scroll', () => {
    cv.stick = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    cv.scrollTop = box.scrollTop;
    if (cv.stick && document.visibilityState === 'visible') markRead(pid);
  });
  const ta = root.querySelector('.chat-compose textarea');
  if (ta) {
    autoSize(ta);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ta.form.requestSubmit(); }
    });
  }
  if (document.visibilityState === 'visible' && cv.stick) markRead(pid);
}

/** Alleen de berichtenlijst bijwerken (terwijl iemand typt). */
export function updateChat(root, pid) {
  const box = root.querySelector('#chat-messages');
  if (!box) return false;
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.innerHTML = messagesHtml(pid);
  if (near) { box.scrollTop = box.scrollHeight; if (document.visibilityState === 'visible') markRead(pid); }
  return true;
}

async function sendPending(m) {
  try {
    await save(ops.sendMessage(m.projectId, { id: m.id, text: m.text, ts: m.ts }));
    cv.pending.delete(m.id);
    markRead(m.projectId);
  } catch (e) {
    m.failed = e.message;
  }
  const root = document.getElementById('main');
  if (root) updateChat(root, m.projectId);
}

export const chatActions = {
  'chat:draft': (el) => { cv.drafts[cv.projectId] = el.value; autoSize(el); },
  'chat:send': (form) => {
    const ta = form.elements.text;
    const text = ta.value.trim();
    if (!text) return;
    if (!guardWrite()) return;
    const m = { id: uid('m_'), projectId: cv.projectId, user: me(), text, ts: new Date().toISOString(), pending: true };
    cv.pending.set(m.id, m);
    cv.drafts[cv.projectId] = '';
    ta.value = '';
    autoSize(ta);
    cv.stick = true;
    updateChat(document.getElementById('main'), cv.projectId);
    sendPending(m);
  },
  'chat:retry': (el) => {
    const m = cv.pending.get(el.dataset.id);
    if (!m) return;
    m.failed = null;
    updateChat(document.getElementById('main'), m.projectId);
    sendPending(m);
  },
  'chat:discard': (el) => { const m = cv.pending.get(el.dataset.id); cv.pending.delete(el.dataset.id); if (m) updateChat(document.getElementById('main'), m.projectId); },
  'chat:edit': (el) => {
    if (!guardWrite()) return;
    const m = projectChat(cv.projectId).find((x) => x.id === el.dataset.id);
    if (!m) return;
    const pid = cv.projectId;
    openModal({
      title: 'Bericht bewerken',
      body: `<form class="form" id="msg-edit"><textarea name="text" rows="5" maxlength="4000">${esc(m.text)}</textarea></form>`,
      footer: `<button class="btn btn-ghost" data-close>Annuleren</button><button class="btn btn-primary" data-save>${icon('check')}Opslaan</button>`,
      onMount: (wrap, api) => {
        const submit = async () => {
          const text = wrap.querySelector('textarea').value.trim();
          if (!text) return;
          await busy(wrap.querySelector('[data-save]'), async () => {
            try { await save(ops.editMessage(pid, m.id, text)); api.close(); } catch (e) { toast(e.message, 'error'); }
          });
        };
        wrap.querySelector('[data-save]').onclick = submit;
      },
    });
  },
  'chat:delete': async (el) => {
    if (!guardWrite()) return;
    if (!(await confirmDialog({ title: 'Bericht verwijderen?', message: 'Het bericht wordt voor iedereen vervangen door “Bericht verwijderd”.', confirmLabel: 'Verwijderen', danger: true }))) return;
    try { await save(ops.deleteMessage(cv.projectId, el.dataset.id)); } catch (e) { toast(e.message, 'error'); }
  },
  'chat:export': () => {
    const p = projectById(cv.projectId);
    const lines = projectChat(cv.projectId).map((m) => `[${dateKey(m.ts)} ${timeKey(m.ts)}] ${personName(m.user)} (@${m.user}): ${m.deleted ? '(verwijderd)' : m.text}${m.editedAt && !m.deleted ? ' (bewerkt)' : ''}`);
    download(`chat-${(p?.code || p?.name || 'project').replace(/[^\w-]+/g, '-').toLowerCase()}-${dateKey(new Date())}.txt`, `Projectchat: ${p?.name || ''}\nGeëxporteerd: ${fmtDateTime(new Date())}\n\n${lines.join('\n')}\n`);
  },
};

/* ---------- Meldingen bij nieuwe berichten ---------- */
let known = null;
/** Toont een melding bij nieuwe berichten van anderen, behalve in de chat die je net open hebt. */
export function checkNewMessages({ viewingPid = null } = {}) {
  if (!state.user) { known = null; return; }
  const all = [];
  for (const list of state.db.chatByProject.values()) all.push(...list);
  if (!known) { known = new Set(all.map((m) => m.id)); return; }
  const fresh = all.filter((m) => !known.has(m.id));
  for (const m of all) known.add(m.id);
  const others = fresh.filter((m) => m.user !== me() && !m.deleted && m.projectId !== viewingPid);
  for (const m of others.slice(-3)) {
    const p = projectById(m.projectId);
    const tagged = new RegExp(`(^|[\\s(])@${me()}(?![\\w-])`, 'i').test(m.text);
    toast(`${tagged ? '@ ' : '💬 '}${personName(m.user)}${tagged ? ' noemde je' : ''} in ${p?.name || 'project'}: ${plain(m.text, 80)}`, 'info', {
      timeout: 7000,
      action: { label: 'Openen', run: () => { openChatTab(m.projectId); } },
    });
  }
}

let openChatHook = null;
export const setOpenChatHook = (fn) => { openChatHook = fn; };
function openChatTab(pid) { if (openChatHook) openChatHook(pid); }
