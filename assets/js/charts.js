// Lichtgewicht SVG-grafieken zonder externe bibliotheken.
// Grafieken worden pas getekend als de container op het scherm staat (breedte bekend),
// en opnieuw bij het wijzigen van de schermgrootte.

import { esc, fmtHours, fmtDateShort, fmtDate, addDays, daysBetween, startOfDay } from './util.js';

const registry = new Map();
let seq = 0;

const C = {
  grid: '#e3ecef',
  axis: '#b8c9d0',
  ink: '#5b7083',
  navy: '#002c54',
  surface: '#ffffff',
};

export function chart(spec) {
  const id = `ch${++seq}`;
  registry.set(id, spec);
  const legend = spec.legend === false ? '' : legendHtml(spec);
  return `<div class="chart-wrap" data-chart-wrap="${id}">
    ${legend}
    <div class="chart" data-chart="${id}" style="height:${spec.height || 240}px" role="img" aria-label="${esc(spec.title || 'Grafiek')}"></div>
    <div class="chart-table" hidden>${spec.table ? spec.table() : ''}</div>
  </div>`;
}

function legendHtml(spec) {
  const items = spec.legendItems || (spec.series || []).filter((s) => s.values?.some((v) => v > 0) || s.legend);
  if (!items || items.length < 2) return '';
  return `<div class="legend">${items.map((s) => `<span class="legend-item">${s.dashed ? `<span class="lg-line dashed" style="--c:${esc(s.color)}"></span>` : s.line ? `<span class="lg-line" style="--c:${esc(s.color)}"></span>` : `<span class="lg-sw" style="--c:${esc(s.color)}"></span>`}${esc(s.name)}</span>`).join('')}</div>`;
}

export function mountCharts(root = document) {
  root.querySelectorAll('[data-chart]').forEach((el) => draw(el));
  // opruimen van specs die niet meer op het scherm staan
  for (const id of registry.keys()) if (!document.querySelector(`[data-chart="${id}"]`)) registry.delete(id);
}

let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => mountCharts(), 150); });

function draw(el) {
  const spec = registry.get(el.dataset.chart);
  if (!spec) return;
  const w = Math.max(260, el.clientWidth);
  const h = spec.height || 240;
  if (spec.type === 'stacked') el.innerHTML = stacked(spec, w, h);
  else if (spec.type === 'burnup') { el.innerHTML = burnupSvg(spec, w, h); attachCrosshair(el, spec); }
}

function niceMax(v) {
  if (v <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * exp;
}

function ticks(max, n = 4) {
  const step = niceMax(max / n);
  const out = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(v);
  if (out[out.length - 1] < max - 1e-9) out.push(out[out.length - 1] + step); // hoogste waarde past altijd binnen de as
  return { ticks: out, max: out[out.length - 1] };
}

/* ---------- Gestapelde staafgrafiek (uren per week) ---------- */
function stacked(spec, W, H) {
  const { categories, categoryTitles = categories, series, overlay } = spec;
  const m = { l: 40, r: 10, t: 10, b: 26 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const n = categories.length;
  const totals = categories.map((_, i) => series.reduce((a, s) => a + (s.values[i] || 0), 0) / 60);
  const ovMax = overlay ? Math.max(...overlay.values.map((v) => v / 60)) : 0;
  const { ticks: tk, max } = ticks(Math.max(1, ...totals, ovMax));
  const y = (v) => m.t + ih - (v / max) * ih;
  const band = iw / n;
  const bw = Math.min(46, band * 0.62);
  let out = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  for (const t of tk) {
    out += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}" stroke="${t === 0 ? C.axis : C.grid}" stroke-width="1"/>`;
    out += `<text x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end" class="tick">${esc(fmtHours(t * 60))}</text>`;
  }
  const every = Math.ceil(n / Math.max(1, Math.floor(iw / 52)));
  categories.forEach((c, i) => {
    const cx = m.l + band * i + band / 2;
    let acc = 0;
    const segs = series.map((s) => ({ s, v: (s.values[i] || 0) / 60 })).filter((x) => x.v > 0);
    segs.forEach((seg, si) => {
      const y0 = y(acc);
      const y1 = y(acc + seg.v);
      acc += seg.v;
      const gap = si > 0 ? 2 : 0;
      const hgt = Math.max(0, y0 - y1 - gap);
      if (hgt <= 0) return;
      const x0 = cx - bw / 2;
      const top = si === segs.length - 1;
      if (top) {
        const r = Math.min(4, hgt, bw / 2);
        out += `<path d="M${x0},${y0 - gap} V${y1 + r} Q${x0},${y1} ${x0 + r},${y1} H${x0 + bw - r} Q${x0 + bw},${y1} ${x0 + bw},${y1 + r} V${y0 - gap} Z" fill="${seg.s.color}"/>`;
      } else {
        out += `<rect x="${x0}" y="${y1}" width="${bw}" height="${hgt}" fill="${seg.s.color}"/>`;
      }
    });
    if (i % every === 0 || i === n - 1) out += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="tick">${esc(c)}</text>`;
    const rows = series.filter((s) => s.values[i] > 0).map((s) => `<div class="tt-row"><span class="lg-sw" style="--c:${s.color}"></span><span>${esc(s.name)}</span><b>${fmtHours(s.values[i])} u</b></div>`).join('');
    const ov = overlay ? `<div class="tt-row"><span class="lg-line" style="--c:${overlay.color}"></span><span>${esc(overlay.name)}</span><b>${fmtHours(overlay.values[i])} u</b></div>` : '';
    const tip = `<div class="tt-title">${esc(categoryTitles[i])}</div>${rows || '<div class="tt-row muted">Geen uren</div>'}${ov}<div class="tt-total">Totaal <b>${fmtHours(totals[i] * 60)} u</b></div>`;
    out += `<rect x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ih}" fill="transparent" class="hit" data-tip="${esc(tip)}"/>`;
  });
  if (overlay) {
    let d = '';
    overlay.values.forEach((v, i) => {
      const x0 = m.l + band * i + band * 0.12;
      const x1 = m.l + band * (i + 1) - band * 0.12;
      const yy = y(v / 60);
      d += `${i === 0 ? 'M' : 'L'}${x0},${yy} L${x1},${yy} `;
    });
    out += `<path d="${d}" fill="none" stroke="${overlay.color}" stroke-width="2" stroke-linejoin="round" pointer-events="none"/>`;
  }
  if (spec.todayIndex != null) {
    const x = m.l + band * spec.todayIndex;
    out += `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${m.t + ih}" stroke="${C.navy}" stroke-width="1" opacity=".35" pointer-events="none"/><text x="${x + 4}" y="${m.t + 10}" class="tick">vandaag</text>`;
  }
  return `${out}</svg>`;
}

/* ---------- Burn-up (cumulatieve uren vs. budget & planning) ---------- */
function burnupGeom(spec, W, H) {
  const { points, start, end, budget, forecast } = spec;
  const today = startOfDay(new Date());
  let last = points.length ? points[points.length - 1].date : today;
  if (end && end > last) last = end;
  if (forecast?.date && forecast.date > last && daysBetween(last, forecast.date) < 400) last = forecast.date;
  const days = Math.max(1, daysBetween(start, last));
  const maxV = Math.max(budget || 0, ...(points.map((p) => p.value)), forecast?.value || 0) / 60;
  const { ticks: tk, max } = ticks(Math.max(1, maxV * 1.05));
  const m = { l: 44, r: 16, t: 14, b: 26 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const x = (d) => m.l + (daysBetween(start, d) / days) * iw;
  const y = (min) => m.t + ih - (min / 60 / max) * ih;
  return { m, iw, ih, x, y, tk, max, days, last };
}

function burnupSvg(spec, W, H) {
  const g = burnupGeom(spec, W, H);
  const { m, ih, x, y, tk } = g;
  const { points, start, end, budget, forecast } = spec;
  let out = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  for (const t of tk) {
    out += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(t * 60)}" y2="${y(t * 60)}" stroke="${t === 0 ? C.axis : C.grid}"/>`;
    out += `<text x="${m.l - 8}" y="${y(t * 60) + 4}" text-anchor="end" class="tick">${esc(fmtHours(t * 60))}</text>`;
  }
  // x-labels: maandelijks of ~5 labels
  const nLabels = Math.max(2, Math.floor((W - m.l - m.r) / 90));
  for (let i = 0; i <= nLabels; i++) {
    const d = addDays(start, Math.round((g.days * i) / nLabels));
    out += `<text x="${x(d)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === nLabels ? 'end' : 'middle'}" class="tick">${esc(fmtDateShort(d))}</text>`;
  }
  if (budget) {
    out += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(budget)}" y2="${y(budget)}" stroke="${C.navy}" stroke-width="1.5"/>`;
    out += `<text x="${W - m.r}" y="${y(budget) - 6}" text-anchor="end" class="tick strong">Budget ${esc(fmtHours(budget))} u</text>`;
    if (end) out += `<line x1="${x(start)}" y1="${y(0)}" x2="${x(end)}" y2="${y(budget)}" stroke="#9aabb8" stroke-width="1.5"/>`;
  }
  if (end) {
    out += `<line x1="${x(end)}" x2="${x(end)}" y1="${m.t}" y2="${m.t + ih}" stroke="${C.axis}"/>`;
    out += `<text x="${x(end) - 5}" y="${m.t + ih - 6}" text-anchor="end" class="tick">deadline</text>`;
  }
  if (points.length) {
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
    out += `<path d="M${x(points[0].date)},${y(0)} ${d.slice(1).replace(/^/, 'L')} L${x(points[points.length - 1].date)},${y(0)} Z" fill="${spec.color}" opacity=".08"/>`;
    out += `<path d="${d}" fill="none" stroke="${spec.color}" stroke-width="2" stroke-linejoin="round"/>`;
    const lp = points[points.length - 1];
    if (forecast && forecast.date) out += `<path d="M${x(lp.date)},${y(lp.value)} L${x(forecast.date)},${y(forecast.value)}" stroke="${spec.color}" stroke-width="2" stroke-dasharray="5 5" fill="none"/>`;
    out += `<circle cx="${x(lp.date)}" cy="${y(lp.value)}" r="4.5" fill="${spec.color}" stroke="#fff" stroke-width="2"/>`;
  }
  out += `<line class="xh" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" stroke="${C.navy}" opacity="0" />`;
  out += `<circle class="xh-dot" r="4" fill="${spec.color}" stroke="#fff" stroke-width="2" opacity="0"/>`;
  out += `<rect class="xh-hit" x="${m.l}" y="${m.t}" width="${g.iw}" height="${ih}" fill="transparent"/>`;
  return `${out}</svg>`;
}

function attachCrosshair(el, spec) {
  const svg = el.querySelector('svg');
  const hit = svg.querySelector('.xh-hit');
  const line = svg.querySelector('.xh');
  const dot = svg.querySelector('.xh-dot');
  const tip = document.getElementById('tooltip');
  const W = +svg.getAttribute('width');
  const H = +svg.getAttribute('height');
  const g = burnupGeom(spec, W, H);
  const byKey = new Map(spec.points.map((p) => [p.date.getTime(), p]));
  const move = (e) => {
    const rect = svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const dayIdx = Math.round(((px - g.m.l) / g.iw) * g.days);
    const d = addDays(spec.start, Math.max(0, Math.min(g.days, dayIdx)));
    const xx = g.x(d);
    line.setAttribute('x1', xx); line.setAttribute('x2', xx); line.setAttribute('opacity', '.35');
    const p = byKey.get(startOfDay(d).getTime());
    let html = `<div class="tt-title">${esc(fmtDate(d))}</div>`;
    if (p) {
      dot.setAttribute('cx', xx); dot.setAttribute('cy', g.y(p.value)); dot.setAttribute('opacity', '1');
      html += `<div class="tt-row"><span class="lg-line" style="--c:${spec.color}"></span><span>Geschreven (cumulatief)</span><b>${fmtHours(p.value)} u</b></div>`;
    } else dot.setAttribute('opacity', '0');
    if (spec.budget && spec.end) {
      const total = daysBetween(spec.start, spec.end);
      const planned = total > 0 ? Math.min(1, Math.max(0, daysBetween(spec.start, d) / total)) * spec.budget : 0;
      html += `<div class="tt-row"><span class="lg-line" style="--c:#9aabb8"></span><span>Volgens planning</span><b>${fmtHours(planned)} u</b></div>`;
    }
    if (spec.budget) html += `<div class="tt-row"><span class="lg-line" style="--c:${C.navy}"></span><span>Budget</span><b>${fmtHours(spec.budget)} u</b></div>`;
    tip.innerHTML = html;
    tip.hidden = false;
    const tr = tip.getBoundingClientRect();
    let left = e.clientX + 14;
    if (left + tr.width > window.innerWidth - 8) left = e.clientX - tr.width - 14;
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.min(window.innerHeight - tr.height - 8, e.clientY + 14)}px`;
  };
  hit.addEventListener('mousemove', move);
  hit.addEventListener('mouseleave', () => { tip.hidden = true; line.setAttribute('opacity', '0'); dot.setAttribute('opacity', '0'); });
}

/* ---------- Eenvoudige HTML-balken ---------- */
export function hbars(rows, { unit = 'u', max = null, format = (v) => fmtHours(v) } = {}) {
  if (!rows.length) return '<p class="muted small">Nog geen uren in deze periode.</p>';
  const mx = max ?? Math.max(...rows.map((r) => r.value), 1);
  return `<div class="hbars">${rows.map((r) => `
    <div class="hbar-row"${r.tip ? ` data-tip="${esc(r.tip)}"` : ''}>
      <div class="hbar-label">${r.labelHtml || esc(r.label)}</div>
      <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(1.5, (r.value / mx) * 100)}%;--c:${esc(r.color || '#0a8fb3')}"></div></div>
      <div class="hbar-val">${format(r.value)}${unit ? ` ${unit}` : ''}</div>
    </div>`).join('')}</div>`;
}

/** Voortgangsbalk: gevuld = budgetverbruik, streepje = verstreken tijd */
export function progress(budgetPct, timePct, { tone = 'neutral', label = '' } = {}) {
  const b = budgetPct == null ? 0 : Math.min(1, budgetPct);
  const over = budgetPct != null && budgetPct > 1;
  const tip = `<div class="tt-title">${esc(label || 'Voortgang')}</div>${budgetPct != null ? `<div class="tt-row"><span class="lg-sw" style="--c:var(--petrol)"></span><span>Budget verbruikt</span><b>${Math.round(budgetPct * 100)}%</b></div>` : ''}${timePct != null ? `<div class="tt-row"><span class="lg-line" style="--c:var(--navy)"></span><span>Doorlooptijd verstreken</span><b>${Math.round(timePct * 100)}%</b></div>` : ''}`;
  return `<div class="progress tone-${tone}${over ? ' over' : ''}" data-tip="${esc(tip)}">
    <div class="progress-fill" style="width:${b * 100}%"></div>
    ${timePct != null ? `<div class="progress-time" style="left:${timePct * 100}%"></div>` : ''}
  </div>`;
}

export function tableToggleHandler(btn) {
  const wrap = btn.closest('.card').querySelector('[data-chart-wrap]');
  if (!wrap) return;
  const tbl = wrap.querySelector('.chart-table');
  const ch = wrap.querySelector('.chart');
  const showTable = tbl.hidden;
  tbl.hidden = !showTable;
  ch.hidden = showTable;
  btn.classList.toggle('active', showTable);
  btn.setAttribute('aria-pressed', String(showTable));
  if (!showTable) mountCharts(wrap);
}
