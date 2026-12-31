// Instellingen: team, soorten werk, teamleden, verbinding met GitHub en back-ups.

import {
  state, save, rerender, isDemo, personName, CONFIG, syncNow, disconnect, resetDemo, connect, notify,
} from '../store.js';
import * as ops from '../ops.js';
import { esc, sum, fmtHours, fmtDateTime, timeAgo, fmtNum } from '../util.js';
import { icon, avatar, toast, busy, confirmDialog } from '../ui.js';
import { exportBackup, exportEntriesCSV } from '../export.js';
import { cardHead } from './components.js';
import { guardWrite, openDiagnostics } from './diagnose.js';
import { saveSession } from '../store.js';

/** Beveiligingsoverzicht: wat is afgeschermd, en waar moet je op letten. */
function securityItems() {
  const gh = state.backend?.kind === 'github';
  const items = [];
  if (gh) {
    const priv = state.repoInfo?.private;
    const full = `${state.backend.owner}/${state.backend.repo}`;
    items.push(priv == null
      ? { s: 'skip', t: 'Zichtbaarheid van de data onbekend', d: 'Klik op “Verbinding & rechten controleren”.' }
      : priv
        ? { s: 'ok', t: 'De data staat in een privé-repository', d: `Alleen mensen met toegang tot ${esc(full)} kunnen de uren, beschrijvingen en namen lezen.` }
        : { s: 'warn', t: 'De data staat in een openbare repository', d: `Iedereen op internet kan de uren, beschrijvingen en namen lezen via github.com (niet wijzigen). Maak ${esc(full)} privé, of zet de data in een aparte privé-repository via <code>dataRepo</code> in <code>config.js</code>.` });
    items.push({ s: 'ok', t: 'Alleen teamleden kunnen iets wijzigen', d: `Opslaan kan alleen met een persoonlijk token van een GitHub-account met schrijfrechten op ${esc(full)}. Elke wijziging is een commit op naam — terug te zien en terug te draaien.` });
    const type = state.backend.tokenType;
    items.push(type === 'github-app'
      ? { s: 'ok', t: 'Je bent ingelogd via “Inloggen met GitHub”', d: 'Er is geen persoonlijk token nodig. De toegang is van jouw eigen account, verloopt automatisch (na 8 uur, stil vernieuwd) en werkt alleen voor repositories waar de Projectplanner-app op staat.' }
      : type === 'classic'
      ? { s: 'warn', t: 'Je gebruikt een classic token', d: 'Een classic token met scope “repo” geeft toegang tot al jouw repositories. Gebruik liever een fine-grained token met alleen deze repository en een vervaldatum.' }
      : { s: 'ok', t: 'Je gebruikt een fine-grained token', d: 'Het token kan alleen bij de repositories en rechten die je bij het aanmaken hebt gekozen.' });
    const remember = !!state.session?.remember;
    items.push(remember
      ? { s: 'info', t: 'Je token blijft bewaard op deze computer', d: 'Handig op je eigen laptop. Op een gedeelde computer: kies “alleen dit tabblad” of log uit na gebruik.', btn: `<button class="btn btn-ghost btn-sm" data-action="security:remember" data-remember="0">Alleen voor dit tabblad bewaren</button>` }
      : { s: 'ok', t: 'Je token wordt vergeten als je dit tabblad sluit', d: 'Veilig op gedeelde computers; je moet wel elke keer opnieuw inloggen.', btn: `<button class="btn btn-ghost btn-sm" data-action="security:remember" data-remember="1">Onthouden op deze computer</button>` });
  }
  items.push({ s: 'info', t: 'De app-pagina zelf is openbaar', d: 'Wie de link heeft, ziet alleen het inlogscherm en kan de demo met fictieve data openen. In de app-bestanden staat geen echte data. Met GitHub Enterprise Cloud kun je de Pages-site ook privé publiceren.' });
  if (/\.github\.io$/i.test(location.hostname)) {
    items.push({ s: 'info', t: `Gedeeld domein ${esc(location.hostname)}`, d: 'Alle Pages-sites van deze organisatie delen dit domein, en daarmee de browseropslag waarin je token staat. Laat alleen vertrouwde collega’s Pages-sites publiceren in deze organisatie, of geef de app een eigen (sub)domein.' });
  } else {
    items.push({ s: 'ok', t: `Eigen domein ${esc(location.hostname)}`, d: 'De browseropslag van de app wordt met geen enkele andere site gedeeld.' });
  }
  const csp = !!document.querySelector('meta[http-equiv="Content-Security-Policy"]');
  items.push(csp
    ? { s: 'ok', t: 'Strikte beveiligingsregels (CSP) actief', d: 'De app laadt geen scripts van andere sites en kan alleen met api.github.com praten. Ingevoerde tekst wordt nooit als code uitgevoerd.' }
    : { s: 'warn', t: 'Beveiligingsregels (CSP) ontbreken', d: 'Zet de meta-tag Content-Security-Policy terug in index.html.' });
  items.push({ s: 'ok', t: 'Niet vindbaar in zoekmachines', d: 'De app vraagt zoekmachines de pagina niet te indexeren.' });
  return items;
}

function securityHtml() {
  const ic = { ok: 'check', warn: 'alert', info: 'info', skip: 'minus' };
  return `<ul class="sec-list">${securityItems().map((x) => `<li class="s-${x.s}"><span class="diag-ic">${icon(ic[x.s])}</span><div><div class="diag-title">${x.t}</div><div class="diag-detail">${x.d}</div>${x.btn ? `<div class="sec-btn">${x.btn}</div>` : ''}</div></li>`).join('')}</ul>`;
}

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
          <label class="field"><span>Uren per week (doel per persoon)</span><input type="number" name="weekHours" min="0" max="60" step="1" value="${esc(s.weekHours ?? '')}"><small class="hint">Voor de voortgangsbalk op het dashboard en voor de drukte per persoon. Werkt iemand meer of minder? Pas dat hieronder bij Teamleden aan.</small></label>
          <div class="grid-2">
            <label class="field"><span>Deel van de week voor projecten (%)</span><input type="number" name="projectShare" min="10" max="100" step="5" value="${esc(s.projectShare ?? 80)}"><small class="hint">De rest gaat naar mail, overleg en verlof.</small></label>
            <label class="field"><span>Speling in een nieuwe planning (%)</span><input type="number" name="reserve" min="0" max="50" step="5" value="${esc(s.reserve ?? 15)}"><small class="hint">Extra uren en dagen voor tegenvallers.</small></label>
          </div>
          <label class="field"><span>Uurtarief in euro’s (niet verplicht)</span><input type="number" name="hourlyRate" min="0" step="5" value="${esc(s.hourlyRate || '')}" placeholder="bijv. 95"><small class="hint">Startwaarde in de budgetmodule. Excl. btw.</small></label>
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
            ${!isDemo() ? `<button class="btn btn-primary" data-action="diag:open">${icon('check')}Verbinding &amp; rechten controleren</button><button class="btn btn-ghost" data-action="settings:sync">${icon('refresh')}Nu synchroniseren</button>` : ''}
            <button class="btn btn-ghost" data-action="app:logout">${icon('logout')}${isDemo() ? 'Demo verlaten' : 'Uitloggen'}</button>
          </div>
        </div>
      </section>

      <section class="card">
        ${cardHead('Beveiliging', '', 'Wie kan wat zien en doen? Groen = in orde, oranje = aandachtspunt.')}
        ${securityHtml()}
      </section>

      <section class="card">
        ${cardHead('Teamleden', '', 'Iedereen die met een GitHub-account in de planner werkt. Een naam aanpassen? Klik op het potlood. Uren per week alleen invullen als iemand afwijkt van de standaard.')}
        <div class="table-wrap"><table class="table">
          <tr><th>Naam</th><th>GitHub</th><th>Uren per week</th><th class="num">Uren totaal</th><th>Laatste registratie</th><th></th></tr>
          ${people.map((p) => `<tr>
            <td><span class="person">${avatar(p.login, { size: 28 })}<span>${esc(p.name)}</span></span></td>
            <td>${isDemo() ? `@${esc(p.login)}` : `<a href="https://github.com/${esc(p.login)}" target="_blank" rel="noopener">@${esc(p.login)}</a>`}</td>
            <td><input type="number" class="w-num" min="0" max="60" step="1" data-on-change="settings:member-hours" data-login="${esc(p.login)}" value="${esc(state.db.team[p.login]?.weekHours ?? '')}" placeholder="${esc(s.weekHours ?? 32)}" aria-label="Uren per week van ${esc(p.name)}"></td>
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
      if (!guardWrite()) return;
      const btn = form.querySelector('button[type=submit]');
      const workTypes = form.elements.workTypes.value.split('\n').map((x) => x.trim()).filter(Boolean);
      await busy(btn, async () => {
        try {
          await save(ops.saveSettings({ teamName: form.elements.teamName.value.trim(), weekHours: form.elements.weekHours.value === '' ? null : +form.elements.weekHours.value, projectShare: form.elements.projectShare.value === '' ? 80 : Math.min(100, Math.max(10, +form.elements.projectShare.value)), hourlyRate: +form.elements.hourlyRate.value || null, reserve: form.elements.reserve.value === '' ? 15 : Math.min(50, Math.max(0, +form.elements.reserve.value)), workTypes: [...new Set(workTypes)] }));
          toast('Instellingen opgeslagen', 'success');
        } catch (e) { toast(e.message, 'error'); }
      });
    },
    'settings:sync': async (el) => { await busy(el, () => syncNow({ quiet: false })); rerender(); toast('Gesynchroniseerd', 'success', { timeout: 1600 }); },
    'settings:rename': async (el) => {
      if (!guardWrite()) return;
      const login = el.dataset.login;
      const name = prompt(`Weergavenaam voor @${login}:`, personName(login));
      if (name == null || !name.trim()) return;
      try { await save(ops.renameMember(login, name.trim())); toast('Naam bijgewerkt', 'success'); } catch (e) { toast(e.message, 'error'); }
    },
    'settings:member-hours': async (el) => {
      if (!guardWrite()) return;
      const hours = el.value === '' ? null : Math.min(60, Math.max(0, +el.value));
      try { await save(ops.setMemberHours(el.dataset.login, hours)); toast('Uren per week bijgewerkt', 'success', { timeout: 2000 }); } catch (e) { toast(e.message, 'error'); }
    },
    'settings:backup': () => exportBackup(),
    'security:remember': (el) => {
      const remember = el.dataset.remember === '1';
      state.session = { ...state.session, remember };
      saveSession(state.session);
      if (state.backend?.kind === 'github') { state.backend.persistCache = remember; if (remember) state.backend.persist(); else state.backend.clearCache(); }
      toast(remember ? 'Je blijft ingelogd op deze computer' : 'Je token wordt vergeten als je dit tabblad sluit', 'success');
      rerender();
    },
    'diag:settings': () => openDiagnostics(),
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
