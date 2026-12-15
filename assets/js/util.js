// Algemene hulpfuncties: escaping, datums, duur-notatie.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = (prefix = '') => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export const sum = (arr, fn = (x) => x) => arr.reduce((a, x) => a + (fn(x) || 0), 0);

export const groupBy = (arr, fn) => {
  const m = new Map();
  for (const x of arr) {
    const k = fn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Datums (altijd lokale tijd) ---------- */
export const pad = (n) => String(n).padStart(2, '0');
export const DAY = 86400000;

export const toDate = (d) => (d instanceof Date ? d : new Date(d));
export const dateKey = (d) => { d = toDate(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const timeKey = (d) => { d = toDate(d); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const monthKey = (d) => { d = toDate(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const parseDateKey = (k) => (k ? new Date(`${k}T00:00:00`) : null);
export const startOfDay = (d) => { d = new Date(toDate(d)); d.setHours(0, 0, 0, 0); return d; };
export const addDays = (d, n) => { d = new Date(toDate(d)); d.setDate(d.getDate() + n); return d; };
export const startOfWeek = (d) => { d = startOfDay(d); const wd = (d.getDay() + 6) % 7; return addDays(d, -wd); };
export const startOfMonth = (d) => { d = startOfDay(d); d.setDate(1); return d; };
export const addMonths = (d, n) => { d = new Date(toDate(d)); d.setMonth(d.getMonth() + n); return d; };
export const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);

export function isoWeek(d) {
  d = startOfDay(d);
  const t = new Date(d);
  t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7));
  const w1 = new Date(t.getFullYear(), 0, 4);
  return 1 + Math.round(((t - w1) / DAY - 3 + ((w1.getDay() + 6) % 7)) / 7);
}

const fmtCache = new Map();
const fmt = (opts) => {
  const k = JSON.stringify(opts);
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat('nl-NL', opts));
  return fmtCache.get(k);
};
export const fmtDate = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => (d ? fmt(opts).format(toDate(d)) : '—');
export const fmtDateShort = (d) => fmtDate(d, { day: 'numeric', month: 'short' });
export const fmtDayLong = (d) => fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtDateTime = (d) => fmtDate(d, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fmtTime = (d) => (d ? timeKey(d) : '');
export const fmtMonth = (d) => fmtDate(d, { month: 'long', year: 'numeric' });

export function timeAgo(iso, now = Date.now()) {
  const t = toDate(iso).getTime();
  const s = Math.round((now - t) / 1000);
  if (s < 45) return 'zojuist';
  if (s < 3600) return `${Math.round(s / 60)} min geleden`;
  const d = toDate(iso);
  const today = startOfDay(now);
  if (d >= today) return `vandaag ${timeKey(d)}`;
  if (d >= addDays(today, -1)) return `gisteren ${timeKey(d)}`;
  if (d >= addDays(today, -6)) return `${fmtDate(d, { weekday: 'long' })} ${timeKey(d)}`;
  return fmtDateTime(d);
}

/* ---------- Duur ---------- */
const nf1 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1, minimumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 });

export const fmtNum = (n, digits = 0) => (digits === 0 ? nf0 : new Intl.NumberFormat('nl-NL', { maximumFractionDigits: digits })).format(n);

/** 90 → "1u 30m" */
export function fmtDuration(min) {
  min = Math.round(min || 0);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m}m`;
  if (!m) return `${h}u`;
  return `${h}u ${m}m`;
}
/** 90 → "1,5" (uren, 1 decimaal) */
export const fmtHours = (min) => nf1.format((min || 0) / 60);
/** 90 → "1,50" (voor export) */
export const fmtHours2 = (min) => nf2.format((min || 0) / 60);
/** 90 → "1:30" */
export const fmtHM = (min) => { min = Math.round(min || 0); return `${Math.floor(min / 60)}:${pad(min % 60)}`; };
/** ms → "01:02:03" */
export function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/**
 * Flexibele invoer van duur → minuten.
 * "1:30", "1,5", "1.5", "90m", "1u30", "1u 30m", "1h30", "2u", "45" (= minuten als > 12, anders uren)
 */
export function parseDuration(str) {
  if (str == null) return null;
  const s = String(str).trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return +m[1] * 60 + +m[2];
  if ((m = s.match(/^(\d+)(?:u|h|uur)(?:(\d+)(?:m|min)?)?$/))) return +m[1] * 60 + (m[2] ? +m[2] : 0);
  if ((m = s.match(/^(\d+)(?:m|min)$/))) return +m[1];
  if ((m = s.match(/^(\d+)[.,](\d+)(?:u|h|uur)?$/))) return Math.round(parseFloat(`${m[1]}.${m[2]}`) * 60);
  if ((m = s.match(/^(\d+)$/))) { const n = +m[1]; return n <= 12 ? n * 60 : n; }
  return null;
}

/* ---------- Diversen ---------- */
export function initials(name = '') {
  const parts = String(name).replace(/[-_.]/g, ' ').trim().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function hashHue(str = '') {
  let h = 0;
  for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Simpele pool voor parallelle requests */
export async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

export const plural = (n, one, many) => `${fmtNum(n)} ${n === 1 ? one : many}`;
