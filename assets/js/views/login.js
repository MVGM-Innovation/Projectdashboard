// Inlogscherm (GitHub-token of demo) en het eenmalig aanmaken van de opslag.

import { state, CONFIG, detectRepo, initializeStorage, disconnect } from '../store.js';
import { esc } from '../util.js';
import { icon, busy, toast } from '../ui.js';
import { boot, render } from '../main.js';
import { openDiagnostics } from './diagnose.js';
import { oauthEnabled, startOAuth } from '../auth-oauth.js';

export function renderLogin() {
  const det = detectRepo();
  const repoVal = det ? `${det.owner}/${det.repo}` : '';
  const tokenUrl = 'https://github.com/settings/personal-access-tokens/new';
  const oauth = oauthEnabled();
  const repoField = `<label class="field"><span>Repository met de data</span>
          <input type="text" name="repo" value="${esc(repoVal)}" placeholder="organisatie/repository" spellcheck="false" required>
          ${det && !det.fromConfig ? '<small class="hint">Automatisch herkend uit het adres van deze pagina.</small>' : ''}
        </label>`;
  const branchField = `<label class="field"><span>Data-branch</span><input type="text" name="branch" value="${esc(CONFIG.dataBranch)}" spellcheck="false"></label>`;
  const tokenInputs = `
        <label class="field"><span>Persoonlijk GitHub-token</span>
          <input type="password" name="token" autocomplete="off" spellcheck="false" placeholder="github_pat_…"${oauth ? '' : ' required autofocus'}>
        </label>
        <button class="btn ${oauth ? 'btn-ghost' : 'btn-primary btn-lg'} btn-block" type="submit">${icon('github')}Inloggen${oauth ? ' met token' : ''}</button>
        <button class="btn btn-ghost btn-sm link-btn" type="button" data-action="login:test">${icon('check')}Eerst testen wat dit token mag</button>`;
  const howto = `
        <details class="howto">
          <summary>${icon('info')}Hoe maak ik een token? (2 minuten)</summary>
          <ol>
            <li>Open <a href="${tokenUrl}" target="_blank" rel="noopener">GitHub → Fine-grained token aanmaken ${icon('external')}</a>.</li>
            <li>Geef het token een naam (bijv. <i>Projectplanner</i>) en een vervaldatum.</li>
            <li>Kies bij <b>Resource owner</b> de organisatie of het account van de repository.</li>
            <li>Kies bij <b>Repository access</b> → <i>Only select repositories</i> → ${repoVal ? `<code>${esc(repoVal)}</code>` : 'de data-repository'}.</li>
            <li>Zet bij <b>Permissions → Repository permissions → Contents</b> op <b>Read and write</b>.</li>
            <li>Klik <b>Generate token</b>, kopieer het en plak het hierboven.</li>
          </ol>
          <p class="hint">Een token is persoonlijk: deel het nooit. Wie jouw token gebruikt, werkt in de planner onder jouw naam.</p>
        </details>`;
  return `<div class="login">
    <section class="login-hero">
      <div class="login-brand"><span class="brand-org">${esc(CONFIG.orgName)}</span><span class="brand-sep"></span><span class="brand-app">${esc(CONFIG.appName)}</span></div>
      <h1>Grip op projecten, uren en planning.</h1>
      <ul class="login-points">
        <li>${icon('clock')}<span><b>Timer per project</b> — zie wie wanneer waaraan werkte, met een korte beschrijving.</span></li>
        <li>${icon('gantt')}<span><b>Globale planning</b> — fasen, mijlpalen en een prognose van de einddatum.</span></li>
        <li>${icon('activity')}<span><b>Activiteit</b> — een overzicht zoals de GitHub-historie: wie logde wat en wanneer.</span></li>
        <li>${icon('report')}<span><b>Rapportages</b> — exporteer naar Excel (CSV) of PDF.</span></li>
      </ul>
      <p class="login-foot">${icon('lock')}<span>Je gegevens blijven in jullie eigen GitHub-repository.</span></p>
    </section>
    <section class="login-panel">
      <form class="card login-card form" data-on-submit="login:submit" novalidate>
        <h2>Inloggen</h2>
        ${oauth ? `
        <p class="muted">Log in met je <b>eigen</b> GitHub-account. Je naam en avatar komen automatisch van GitHub, en alles wat je opslaat staat op jouw naam.</p>
        <button class="btn btn-primary btn-lg btn-block" type="button" data-action="login:github">${icon('github')}Inloggen met GitHub</button>
        <button class="btn btn-ghost btn-sm link-btn" type="button" data-action="login:github-switch">${icon('users')}Met een ander GitHub-account inloggen</button>
        <label class="check"><input type="checkbox" name="remember"><span>Ingelogd blijven op deze computer <small class="muted">(alleen op je eigen laptop)</small></span></label>
        <details class="advanced"><summary>Geavanceerd</summary>${repoField}${branchField}</details>
        <div class="or"><span>of</span></div>
        <button class="btn btn-ghost btn-block" type="button" data-action="login:demo">${icon('play')}Bekijk de demo met voorbeelddata</button>
        <details class="advanced token-alt"><summary>Inloggen met een persoonlijk token (alternatief)</summary><div class="form">${tokenInputs}${howto}</div></details>
        ` : `
        <p class="muted">Gebruik je <b>eigen</b> persoonlijke GitHub-token. Je naam en avatar komen automatisch uit je GitHub-account.</p>
        ${tokenInputs}
        ${repoField}
        <details class="advanced"><summary>Geavanceerd</summary>${branchField}</details>
        <label class="check"><input type="checkbox" name="remember" checked><span>Ingelogd blijven op deze computer <small class="muted">(alleen op je eigen laptop)</small></span></label>
        <div class="or"><span>of</span></div>
        <button class="btn btn-ghost btn-block" type="button" data-action="login:demo">${icon('play')}Bekijk de demo met voorbeelddata</button>
        ${howto}
        `}
      </form>
    </section>
  </div>`;
}

export function renderInit() {
  const be = state.backend;
  return `<div class="login">
    <section class="login-hero">
      <div class="login-brand"><span class="brand-org">${esc(CONFIG.orgName)}</span><span class="brand-sep"></span><span class="brand-app">${esc(CONFIG.appName)}</span></div>
      <h1>Bijna klaar.</h1>
      <p class="login-lead">De verbinding met GitHub werkt. Er is alleen nog geen opslag voor de planner in deze repository.</p>
    </section>
    <section class="login-panel">
      <div class="card login-card">
        <h2>Opslag aanmaken</h2>
        <p>Ingelogd als <b>@${esc(state.user?.login)}</b>. De planner maakt in <code>${esc(be.owner)}/${esc(be.repo)}</code> een aparte branch <code>${esc(be.branch)}</code> aan. Daarin komen de projecten, uren en activiteit als JSON-bestanden.</p>
        <ul class="checklist">
          <li>${icon('check')}Los van de code: GitHub Pages wordt niet opnieuw gebouwd bij elke registratie.</li>
          <li>${icon('check')}Elke wijziging is een commit op naam van wie hem deed — een volledige audit-trail.</li>
          <li>${icon('check')}Dit hoeft maar één keer, door één teamlid.</li>
        </ul>
        ${state.repoInfo && !state.repoInfo.private ? `<div class="notice warning">${icon('alert')}<span>Let op: deze repository is <b>openbaar</b>. Iedereen kan de uren dan inzien. Overweeg een privé-repository voor de data (zie README).</span></div>` : ''}
        <div class="row gap">
          <button class="btn btn-primary btn-lg" data-action="init:create">${icon('plus')}Opslag aanmaken</button>
          <button class="btn btn-ghost" data-action="diag:open">${icon('info')}Rechten controleren</button>
          <button class="btn btn-ghost" data-action="app:logout">Andere repository</button>
        </div>
      </div>
    </section>
  </div>`;
}

function readRepo(form) {
  const repo = form.elements.repo.value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
  const branch = (form.elements.branch?.value || CONFIG.dataBranch).trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    form.querySelector('details.advanced')?.setAttribute('open', '');
    toast('Vul de repository in als organisatie/repository', 'error');
    form.elements.repo.focus();
    return null;
  }
  const [owner, name] = repo.split('/');
  return { owner, repo: name, branch, remember: form.elements.remember.checked };
}

function readLoginForm(form) {
  const token = form.elements.token.value.trim();
  if (!token) {
    form.querySelector('details.token-alt')?.setAttribute('open', '');
    toast('Plak eerst je GitHub-token', 'error');
    form.elements.token.focus();
    return null;
  }
  const r = readRepo(form);
  return r ? { mode: 'github', auth: 'token', token, ...r } : null;
}

async function githubLogin(btn, switchAccount) {
  const form = btn.closest('form');
  const r = readRepo(form);
  if (!r) return;
  await busy(btn, () => startOAuth({ ...r, switchAccount, returnHash: location.hash || '' }));
}

export const loginActions = {
  'login:submit': async (form) => {
    const v = readLoginForm(form);
    if (!v) return;
    const btn = form.querySelector('button[type=submit]');
    await busy(btn, () => boot(v, { fresh: true }));
  },
  'login:github': (btn) => githubLogin(btn, false),
  'login:github-switch': (btn) => githubLogin(btn, true),
  'login:demo': () => boot({ mode: 'demo', remember: true }),
  'login:test': (btn) => {
    const form = btn.closest('form');
    const v = readLoginForm(form);
    if (v) openDiagnostics({ session: v });
  },
  'init:create': async (btn) => {
    await busy(btn, async () => {
      try {
        await initializeStorage();
        toast('Opslag aangemaakt — maak je eerste project aan!', 'success');
        location.hash = '#/projecten';
        render();
      } catch (e) {
        if (e.code === 'auth') { disconnect(); render(); toast(e.message, 'error'); return; }
        if (['forbidden', 'sso', 'empty', 'notfound'].includes(e.code)) openDiagnostics();
        else toast(e.message, 'error');
      }
    });
  },
};
