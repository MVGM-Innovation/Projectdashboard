// Instellingen: team, soorten werk, teamleden, verbinding met GitHub en back-ups.

import {
  state, save, rerender, isDemo, personName, CONFIG, syncNow, disconnect, resetDemo, connect, notify,
} from '../store.js';
import * as ops from '../ops.js';
import { esc, sum, fmtHours, fmtDateTime, timeAgo, fmtNum } from '../util.js';
import { icon, avatar, toast, busy, confirmDialog } from '../ui.js';
import { exportBackup, exportEntriesCSV } from '../export.js';
import { cardHead } from './components.js';

export default {
  title: 'Instellingen',
  render() {
    const s = state.db.settings;
    const be = state.backend;
    const people = [...state.db.people.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
    const hoursBy = new Map();
    const lastBy = new Map();
    for (const e of state.db.entries) { hoursBy.set(e.user, (hoursBy.get(e.user) || 0) + e.minutes); if (!lastBy.has(e.user)) lastBy.set(e.user, e.start); }
    const rate = be?.rate;
    return `
      <section class="grid grid-2col">
        <form class="card form" data-on-submit="settings:save">
          ${cardHead('Team & registratie')}
          <label class="field"><span>Teamnaam</span><input type="text" name="teamName" maxlength="80" value="${esc(s.teamName || '')}"><small class="hint">Staat in de zijbalk en op rapportages.</small></label>
          <label class="field"><span>Uren per week (doel per persoon)</span><input type="number" name="weekHours" min="0" max="60" step="1" value="${esc(s.weekHours ?? '')}"><small class="hint">Gebruikt voor de voortgangsbalk bij ‘Mijn uren deze week’.</small></label>
          <label class="field"><span>Soorten werk (één per regel)</span><textarea name="workTypes" rows="8">${esc((s.workTypes || []).join('\n'))}</textarea><small class="hint">Keuzelijst bij het registreren; handig voor rapportages per soort werk.</small></label>
          <div class="row"><button class="btn btn-primary" type="submit">${icon('check')}Opslaan</button></div>
        </form>

        <div class="card">
          ${cardHead('Verbinding', isDemo() ? '<span class="badge tone-warning">Demo</span>' : '<span class="badge tone-good">GitHub</span>')}
          <dl class="kv-list">
            <div><dt>Ingelogd als</dt><dd><span class="person">${avatar(state.user.login, { size: 26 })}<span>${esc(personName(state.user.login))} <span class="muted">@${esc(state.user.login)}</span></span></span></dd></div>
            ${isDemo() ? `<div><dt>Opslag</dt><dd>Alleen in deze browser (localStorage)</dd></div>` : `
            <div><dt>Repository</dt><dd><a href="${esc(be.repoUrl)}" target="_blank" rel="noopener">${esc(be.owner)}/${esc(be.repo)} ${icon('external')}</a>${state.repoInfo ? ` <span class="badge ${state.repoInfo.private ? 'tone-good' : 'tone-warning'}">${state.repoInfo.private ? 'privé' : 'openbaar'}</span>` : ''}</dd></div>
            <div><dt>Data-branch</dt><dd><a href="${esc(be.historyUrl)}" target="_blank" rel="noopener">${esc(be.branch)} ${icon('external')}</a></dd></div>
            <div><dt>Laatste versie</dt><dd><code>${esc((be.head || '').slice(0, 7))}</code></dd></div>
            ${rate ? `<div><dt>API-tegoed</dt><dd>${fmtNum(rate.remaining)} / ${fmtNum(rate.limit)} verzoeken dit uur</dd></div>` : ''}`}
            <div><dt>Laatst gesynchroniseerd</dt><dd>${state.sync.last ? esc(timeAgo(state.sync.last)) : '—'}</dd></div>
          </dl>
          ${state.repoInfo && !state.repoInfo.private ? `<div class="notice warning">${icon('alert')}<span>Deze repository is openbaar: iedereen kan de uren en beschrijvingen inzien. Zet de data liever in een privé-repository (zie README → ‘Privé data’).</span></div>` : ''}
          <div class="row gap-s wrap">
            ${!isDemo() ? `<button class="btn btn-ghost" data-action="settings:sync">${icon('refresh')}Nu synchroniseren</button>` : ''}
            <button class="btn btn-ghost" data-action="app:logout">${icon('logout')}${isDemo() ? 'Demo verlaten' : 'Uitloggen'}</button>
          </div>
        </div>
      </section>

      <section class="card">
        ${cardHead('Teamleden', '', 'Iedereen die met een GitHub-account in de planner werkt. Een naam aanpassen? Klik op het potlood.')}
        <div class="table-wrap"><table class="table">
          <tr><th>Naam</th><th>GitHub</th><th class="num">Uren totaal</th><th>Laatste registratie</th><th></th></tr>
          ${people.map((p) => `<tr>
            <td><span class="person">${avatar(p.login, { size: 28 })}<span>${esc(p.name)}</span></span></td>
            <td>${isDemo() ? `@${esc(p.login)}` : `<a href="https://github.com/${esc(p.login)}" target="_blank" rel="noopener">@${esc(p.login)}</a>`}</td>
            <td class="num">${fmtHours(hoursBy.get(p.login) || 0)}</td>
            <td>${lastBy.get(p.login) ? esc(timeAgo(lastBy.get(p.login))) : '—'}</td>
            <td class="actions"><button class="icon-btn" data-action="settings:rename" data-login="${esc(p.login)}" title="Naam aanpassen">${icon('edit')}</button></td>
          </tr>`).join('')}
        </table></div>
      </section>

      <section class="grid grid-2col">
        <div class="card">
          ${cardHead('Gegevens & back-up')}
          <p class="muted">Alle data staat ${isDemo() ? 'in deze browser' : 'als JSON in GitHub, met volledige historie'}. Een extra kopie maken kan altijd.</p>
          <div class="row gap-s wrap">
            <button class="btn btn-ghost" data-action="settings:backup">${icon('download')}Volledige back-up (JSON)</button>
            <button class="btn btn-ghost" data-action="settings:csv">${icon('download')}Alle uren (CSV)</button>
          </div>
          ${isDemo() ? `<hr><p class="muted small">De demo gebruikt fictieve data. Klaar om echt te beginnen? Verlaat de demo en log in met je GitHub-token.</p><button class="btn btn-ghost btn-danger-text" data-action="settings:reset-demo">${icon('refresh')}Demodata opnieuw genereren</button>` : ''}
        </div>
        <div class="card">
          ${cardHead('Hoe werkt het?')}
          <ul class="checklist">
            <li>${icon('check')}<span>De app draait volledig op GitHub Pages; er is geen eigen server.</span></li>
            <li>${icon('check')}<span>Elke wijziging is één commit op de branch <code>${esc(isDemo() ? CONFIG.dataBranch : be.branch)}</code>, op naam van wie hem deed.</span></li>
            <li>${icon('check')}<span>Werken twee mensen tegelijk? De app voegt wijzigingen automatisch samen.</span></li>
            <li>${icon('check')}<span>Elke ${fmtNum(CONFIG.pollSeconds)} seconden worden wijzigingen van collega’s opgehaald.</span></li>
            <li>${icon('check')}<span>Je token blijft in je eigen browser en gaat alleen naar api.github.com.</span></li>
          </ul>
        </div>
      </section>`;
  },
  actions: {
    'settings:save': async (form) => {
      const btn = form.querySelector('button[type=submit]');
      const workTypes = form.elements.workTypes.value.split('\n').map((x) => x.trim()).filter(Boolean);
      await busy(btn, async () => {
        try {
          await save(ops.saveSettings({ teamName: form.elements.teamName.value.trim(), weekHours: form.elements.weekHours.value === '' ? null : +form.elements.weekHours.value, workTypes: [...new Set(workTypes)] }));
          toast('Instellingen opgeslagen', 'success');
        } catch (e) { toast(e.message, 'error'); }
      });
    },
    'settings:sync': async (el) => { await busy(el, () => syncNow({ quiet: false })); rerender(); toast('Gesynchroniseerd', 'success', { timeout: 1600 }); },
    'settings:rename': async (el) => {
      const login = el.dataset.login;
      const name = prompt(`Weergavenaam voor @${login}:`, personName(login));
      if (name == null || !name.trim()) return;
      try { await save(ops.renameMember(login, name.trim())); toast('Naam bijgewerkt', 'success'); } catch (e) { toast(e.message, 'error'); }
    },
    'settings:backup': () => exportBackup(),
    'settings:csv': () => exportEntriesCSV(state.db.entries, 'alle-uren'),
    'settings:reset-demo': async () => {
      if (!(await confirmDialog({ title: 'Demodata opnieuw genereren?', message: 'Alles wat je in de demo hebt aangepast gaat verloren.', confirmLabel: 'Opnieuw genereren', danger: true }))) return;
      resetDemo();
      await connect({ mode: 'demo', remember: true });
      notify('data');
      toast('Nieuwe demodata gegenereerd', 'success');
    },
  },
};

export { sum, fmtDateTime, disconnect };
