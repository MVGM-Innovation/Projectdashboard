// Exports: CSV (Excel-vriendelijk, Nederlandse notatie), JSON-back-up, kopiëren en afdrukken/PDF.

import { state, CONFIG, personName, projectById } from './store.js';
import { esc, fmtDateTime, dateKey, timeKey, fmtHours2, fmtHM } from './util.js';
import { toast } from './ui.js';

export function download(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV met puntkomma en BOM: opent direct goed in Nederlandse Excel */
export function toCSV(columns, rows) {
  const head = columns.map((c) => csvCell(c.label)).join(';');
  const body = rows.map((r) => columns.map((c) => csvCell(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(';'));
  return `﻿${[head, ...body].join('\r\n')}`;
}

export function toTSV(columns, rows) {
  const clean = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  return [columns.map((c) => clean(c.label)).join('\t'), ...rows.map((r) => columns.map((c) => clean(typeof c.value === 'function' ? c.value(r) : r[c.key])).join('\t'))].join('\n');
}

export const ENTRY_COLUMNS = [
  { label: 'Datum', value: (e) => dateKey(e.start) },
  { label: 'Start', value: (e) => timeKey(e.start) },
  { label: 'Eind', value: (e) => timeKey(e.end) },
  { label: 'Uren', value: (e) => fmtHours2(e.minutes) },
  { label: 'Duur (u:mm)', value: (e) => fmtHM(e.minutes) },
  { label: 'Projectcode', value: (e) => projectById(e.projectId)?.code || '' },
  { label: 'Project', value: (e) => projectById(e.projectId)?.name || 'Onbekend' },
  { label: 'Opdrachtgever', value: (e) => projectById(e.projectId)?.client || '' },
  { label: 'Fase', value: (e) => projectById(e.projectId)?.phases?.find((p) => p.id === e.phaseId)?.name || '' },
  { label: 'Soort werk', value: (e) => e.workType || '' },
  { label: 'Medewerker', value: (e) => personName(e.user) },
  { label: 'GitHub-account', value: (e) => e.user },
  { label: 'Omschrijving', value: (e) => e.description || '' },
  { label: 'Bron', value: (e) => e.source || '' },
];

export function exportEntriesCSV(entries, name = 'uren') {
  const sorted = entries.slice().sort((a, b) => (a.start < b.start ? -1 : 1));
  download(`${name}-${dateKey(new Date())}.csv`, toCSV(ENTRY_COLUMNS, sorted), 'text/csv;charset=utf-8');
  toast(`${sorted.length} registraties geëxporteerd naar CSV`, 'success');
}

export async function copyTable(columns, rows) {
  try {
    await navigator.clipboard.writeText(toTSV(columns, rows));
    toast('Tabel gekopieerd — plak hem in Excel, Teams of e-mail', 'success');
  } catch {
    toast('Kopiëren lukte niet in deze browser', 'error');
  }
}

export function exportBackup() {
  const payload = {
    app: 'projectplanner',
    exportedAt: new Date().toISOString(),
    exportedBy: state.user?.login,
    source: state.backend?.kind === 'github' ? `${state.backend.owner}/${state.backend.repo}@${state.backend.branch}` : 'demo',
    files: state.files,
  };
  download(`projectplanner-backup-${dateKey(new Date())}.json`, JSON.stringify(payload, null, 1), 'application/json');
  toast('Volledige back-up gedownload', 'success');
}

/**
 * Drukt een rapport af (of "Opslaan als PDF" in het printvenster).
 * bodyHtml wordt in een opgemaakte printpagina met kop en voettekst gezet.
 */
export function printReport({ title, subtitle = '', bodyHtml, landscape = false }) {
  const root = document.getElementById('print-root');
  const who = state.user ? `${personName(state.user.login)} (@${state.user.login})` : '';
  root.innerHTML = `
    <div class="print-page">
      <header class="print-head">
        <div class="print-brand"><span class="print-org">${esc(CONFIG.orgName)}</span><span class="print-app">${esc(CONFIG.appName)} · ${esc(state.db.settings.teamName || '')}</span></div>
        <div class="print-meta">Gegenereerd ${esc(fmtDateTime(new Date()))}<br>door ${esc(who)}</div>
      </header>
      <h1 class="print-title">${esc(title)}</h1>
      ${subtitle ? `<p class="print-sub">${subtitle}</p>` : ''}
      <div class="print-body">${bodyHtml}</div>
      <footer class="print-foot">${esc(CONFIG.orgName)} · ${esc(CONFIG.appName)} — gegevens uit ${state.backend?.kind === 'github' ? esc(`${state.backend.owner}/${state.backend.repo}`) : 'demomodus'}</footer>
    </div>`;
  let style = document.getElementById('print-page-size');
  if (!style) { style = document.createElement('style'); style.id = 'print-page-size'; document.head.appendChild(style); }
  style.textContent = `@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 14mm 12mm; }`;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); root.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 60);
}
