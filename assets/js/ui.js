// UI-bouwstenen: iconen, avatars, badges, modals, meldingen en tooltip.

import { esc, initials, hashHue } from './util.js';
import { state, personName, PROJECT_STATUS } from './store.js';
import { HEALTH } from './stats.js';

/* ---------- Iconen (24×24, lijnstijl) ---------- */
const P = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  gantt: '<path d="M3 4v16h18"/><rect x="6" y="6" width="8" height="3" rx="1"/><rect x="9" y="11" width="9" height="3" rx="1"/><rect x="7" y="16" width="6" height="2.5" rx="1"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  report: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6M9 9h2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  play: '<path d="M7 4.5v15a.5.5 0 0 0 .8.4l11-7.5a.5.5 0 0 0 0-.8l-11-7.5a.5.5 0 0 0-.8.4z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14"/>',
  printer: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h11"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.2v.1"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  minus: '<path d="M6 12h12"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  github: '<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  flag: '<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
  upload: '<path d="M12 20V9m0 0 4 4m-4-4-4 4M5 4h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.1"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  diamond: '<path d="M12 3 21 12l-9 9-9-9z"/>',
  tasks: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/>',
  chat: '<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.5a8 8 0 1 1 15.1-4z"/>',
  note: '<path d="M5 4a1 1 0 0 1 1-1h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="M14 3v5h5M8.5 12.5h7M8.5 16.5h5"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
  meeting: '<rect x="3" y="3.5" width="18" height="12" rx="1.5"/><path d="M7 8h7M7 11.5h10"/><path d="m8.5 20.5 3.5-5 3.5 5"/>',
  kanban: '<rect x="3" y="4" width="5" height="15" rx="1.5"/><rect x="9.5" y="4" width="5" height="10" rx="1.5"/><rect x="16" y="4" width="5" height="13" rx="1.5"/>',
  grip: '<circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none"/>',
  more: '<circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 7.5h7M8.5 12h.1M12 12h.1M15.5 12h.1M8.5 16.5h.1M12 16.5h.1M15.5 16.5h.1"/>',
  arrowUp: '<path d="M12 19V5m0 0-6 6m6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14m0 0-6-6m6 6 6-6"/>',
};
export const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

/* ---------- Avatars ---------- */
export function avatar(login, { size = 28, title = true } = {}) {
  const name = personName(login);
  const hue = hashHue(login);
  const ini = esc(initials(name));
  const t = title ? ` title="${esc(name)} (@${esc(login)})"` : '';
  const useGh = state.backend?.kind === 'github' && login && /^[a-z0-9-]+$/i.test(login);
  const img = useGh ? `<img src="https://github.com/${esc(login)}.png?size=${size * 2}" alt="" loading="lazy">` : '';
  return `<span class="avatar" style="--s:${size}px;--h:${hue}"${t}><span class="avatar-ini">${ini}</span>${img}</span>`;
}

export function person(login, { size = 24, sub = '' } = {}) {
  return `<span class="person">${avatar(login, { size })}<span class="person-name">${esc(personName(login))}${sub ? `<small>${sub}</small>` : ''}</span></span>`;
}

// Avatar die niet laadt (offline, onbekend account): val terug op initialen. Geen inline handlers i.v.m. CSP.
document.addEventListener('error', (e) => { if (e.target?.tagName === 'IMG' && e.target.closest?.('.avatar')) e.target.remove(); }, true);

/* ---------- Badges ---------- */
export function healthBadge(key, { withHelp = true } = {}) {
  const h = HEALTH[key] || HEALTH.none;
  const tip = withHelp ? ` data-tip="${esc(`<strong>${esc(h.label)}</strong><br>${esc(h.help)}`)}"` : '';
  return `<span class="badge tone-${h.tone}"${tip}>${icon(h.icon)}${esc(h.label)}</span>`;
}

export function statusBadge(status) {
  const s = PROJECT_STATUS[status] || { label: status || '—' };
  return `<span class="badge status status-${esc(status)}">${esc(s.label)}</span>`;
}

export const projectDot = (color) => `<span class="dot" style="--c:${esc(color || '#9aabb8')}"></span>`;

export function projectLabel(p, { link = true, code = false } = {}) {
  if (!p) return '<span class="muted">Onbekend project</span>';
  const inner = `${projectDot(p.color)}<span>${esc(p.name)}</span>${code && p.code ? `<small class="code">${esc(p.code)}</small>` : ''}`;
  return link ? `<a class="plabel" href="#/project/${esc(p.id)}">${inner}</a>` : `<span class="plabel">${inner}</span>`;
}

/* ---------- Toasts ---------- */
export function toast(message, type = 'info', { timeout = 4200, action = null } = {}) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `${icon(type === 'error' ? 'alert' : type === 'success' ? 'check' : 'info')}<span>${esc(message)}</span>${action ? `<button class="btn btn-ghost btn-sm">${esc(action.label)}</button>` : ''}<button class="toast-x" aria-label="Sluiten">${icon('x')}</button>`;
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  el.querySelector('.toast-x').onclick = close;
  if (action) el.querySelector('.btn').onclick = () => { close(); action.run(); };
  root.appendChild(el);
  if (timeout) setTimeout(close, type === 'error' ? timeout * 2 : timeout);
  return close;
}

/* ---------- Modals ---------- */
let modalStack = [];
export function openModal({ title, body, footer = '', size = 'md', onMount = null, onClose = null, dismissable = true }) {
  const root = document.getElementById('modal-root');
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal modal-${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Sluiten">${icon('x')}</button></header>
    <div class="modal-body">${body}</div>
    ${footer ? `<footer class="modal-foot">${footer}</footer>` : ''}
  </div>`;
  const prevFocus = document.activeElement;
  const close = (result) => {
    wrap.classList.add('out');
    setTimeout(() => wrap.remove(), 160);
    modalStack = modalStack.filter((m) => m !== api);
    document.removeEventListener('keydown', onKey);
    if (prevFocus && prevFocus.focus) prevFocus.focus();
    if (onClose) onClose(result);
  };
  const onKey = (e) => { if (e.key === 'Escape' && dismissable && modalStack[modalStack.length - 1] === api) close(null); };
  const api = { el: wrap, close };
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap && dismissable) close(null); });
  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => close(null)));
  document.addEventListener('keydown', onKey);
  root.appendChild(wrap);
  modalStack.push(api);
  if (onMount) onMount(wrap, api);
  const first = wrap.querySelector('[autofocus], input:not([type=hidden]):not([disabled]), select, textarea, button.btn-primary');
  if (first) setTimeout(() => first.focus(), 30);
  return api;
}
export const anyModalOpen = () => modalStack.length > 0;

export function confirmDialog({ title, message, confirmLabel = 'Bevestigen', danger = false }) {
  return new Promise((resolve) => {
    openModal({
      title,
      size: 'sm',
      body: `<p>${message}</p>`,
      footer: `<button class="btn btn-ghost" data-close>Annuleren</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmLabel)}</button>`,
      onMount: (el, api) => { el.querySelector('[data-ok]').onclick = () => api.close(true); },
      onClose: (r) => resolve(!!r),
    });
  });
}

/** Zet knop in laadstand tijdens een async-actie */
export async function busy(btn, fn) {
  if (!btn) return fn();
  const html = btn.innerHTML;
  btn.disabled = true;
  btn.classList.add('is-busy');
  try { return await fn(); } finally { btn.disabled = false; btn.classList.remove('is-busy'); btn.innerHTML = html; }
}

export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') {
      if (el.dataset.multi) { (out[el.name] ||= []); if (el.checked) out[el.name].push(el.value); } else out[el.name] = el.checked;
    } else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; } else out[el.name] = el.value.trim();
  }
  return out;
}

export function showFormError(form, message) {
  let box = form.querySelector('.form-error');
  if (!box) { box = document.createElement('div'); box.className = 'form-error'; form.prepend(box); }
  box.innerHTML = `${icon('alert')}<span>${esc(message)}</span>`;
  box.scrollIntoView({ block: 'nearest' });
}

/* ---------- Tooltip ---------- */
export function initTooltip() {
  const tip = document.getElementById('tooltip');
  let current = null;
  const place = (x, y) => {
    const r = tip.getBoundingClientRect();
    let left = x + 14;
    let top = y + 14;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  };
  const show = (el, x, y) => {
    current = el;
    tip.innerHTML = el.getAttribute('data-tip');
    tip.hidden = false;
    place(x, y);
  };
  const hide = () => { current = null; tip.hidden = true; };
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el && el !== current) show(el, e.clientX, e.clientY);
    else if (!el && current) hide();
  });
  document.addEventListener('mousemove', (e) => { if (current) place(e.clientX, e.clientY); });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) { const r = el.getBoundingClientRect(); show(el, r.left + r.width / 2, r.bottom); }
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('scroll', hide, true);
}

export function emptyState(title, text = '', action = '') {
  return `<div class="empty"><div class="empty-art">${icon('folder')}</div><h3>${esc(title)}</h3>${text ? `<p>${text}</p>` : ''}${action}</div>`;
}

/* ---------- Slot tegen verversen (bijv. tijdens slepen op het kanbanbord) ---------- */
export const uiLock = { dragging: false };

/* ---------- Klein actiemenu (popover) ---------- */
let menuState = null;
export function closeMenu({ restoreFocus = false } = {}) {
  if (!menuState) return;
  const { el, anchor, cleanup } = menuState;
  menuState = null;
  cleanup();
  el.remove();
  anchor.setAttribute('aria-expanded', 'false');
  if (restoreFocus && anchor.isConnected) anchor.focus();
}

/**
 * items: [{ heading }] | [{ sep: true }] | [{ label, icon, run, disabled, current, hint }]
 * Werkt met muis, toetsenbord (pijltjes, Enter, Esc) en aanraking.
 */
export function openMenu(anchor, items, { label = 'Acties' } = {}) {
  if (menuState?.anchor === anchor) { closeMenu({ restoreFocus: true }); return; }
  closeMenu();
  const el = document.createElement('div');
  el.className = 'popmenu';
  el.setAttribute('role', 'menu');
  el.setAttribute('aria-label', label);
  el.innerHTML = items.map((it, i) => {
    if (it.heading) return `<div class="popmenu-h" role="presentation">${esc(it.heading)}</div>`;
    if (it.sep) return '<hr role="separator">';
    return `<button type="button" role="menuitem" data-i="${i}"${it.disabled ? ' disabled' : ''}${it.current ? ' aria-current="true" class="current"' : ''}>${it.icon ? icon(it.icon) : '<span class="icon"></span>'}<span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</button>`;
  }).join('');
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  let left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
  el.style.left = `${left}px`;
  el.style.top = `${Math.max(8, top)}px`;
  anchor.setAttribute('aria-expanded', 'true');
  const buttons = () => [...el.querySelectorAll('button:not([disabled])')];
  const onClick = (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b || b.disabled) return;
    const it = items[+b.dataset.i];
    closeMenu({ restoreFocus: true });
    Promise.resolve(it.run?.()).catch((er) => toast(er.message || String(er), 'error'));
  };
  const onKey = (e) => {
    const list = buttons();
    const i = list.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu({ restoreFocus: true }); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
    else if (e.key === 'Tab') closeMenu();
  };
  const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closeMenu(); };
  const onScroll = (e) => { if (!el.contains(e.target)) closeMenu(); };
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', onDown, true);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);
  menuState = {
    el, anchor,
    cleanup: () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    },
  };
  (el.querySelector('button.current:not([disabled])') || buttons()[0])?.focus({ preventScroll: true });
}
