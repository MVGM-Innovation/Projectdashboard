// "Verbinding & rechten": laat stap voor stap zien wat je met je token kunt, en wat je moet doen als iets niet lukt.

import { state, CONFIG, isDemo } from '../store.js';
import { GitHubBackend } from '../backend-github.js';
import { esc } from '../util.js';
import { icon, openModal, toast } from '../ui.js';

const TOKEN_NEW = 'https://github.com/settings/personal-access-tokens/new';
const TOKEN_LIST = 'https://github.com/settings/personal-access-tokens';
const CLASSIC_LIST = 'https://github.com/settings/tokens';

const ROLE_NL = { admin: 'beheerders', maintain: 'maintain-', write: 'schrijf', triage: 'triage', read: 'lees' };

const link = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)} ${icon('external')}</a>`;

/** Tekst en oplossing per controle. Geeft { title, detail, fix } terug. */
function describe(c, r) {
  const owner = esc(r.owner);
  const full = `${owner}/${esc(r.repo)}`;
  const orgSettings = 'https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/managing-requests-for-personal-access-tokens-in-your-organization';
  const fine = r.tokenType === 'fine-grained';
  const app = r.tokenType === 'github-app';
  const appFix = `<li>Is de GitHub App van de Projectplanner geïnstalleerd op <b>${esc(r.repo)}</b>? Een beheerder van ${owner} controleert dit via <i>Organization settings → GitHub Apps → Configure → Repository access</i>.</li>`;
  const ssoFix = (url) => (url
    ? `<p>Klik op ${link(url, 'Token autoriseren voor ' + r.owner)} en log in via jullie single sign-on. Probeer daarna opnieuw.</p>`
    : `<ol><li>Ga naar ${link(r.tokenType === 'classic' ? CLASSIC_LIST : TOKEN_LIST, 'je tokens op GitHub')}.</li><li>Kies bij je token <b>Configure SSO</b> → <b>${owner}</b> → <b>Authorize</b>.</li><li>Probeer daarna opnieuw.</li></ol>`);
  switch (c.key) {
    case 'token':
      if (c.status === 'ok') return { title: `Ingelogd als @${esc(c.login)}`, detail: app ? 'Via “Inloggen met GitHub”: het token is van jouw eigen account, verloopt automatisch en kan alleen bij repositories waar de Projectplanner-app op staat.' : fine ? 'Fine-grained token (aanbevolen: alleen toegang tot wat je hebt geselecteerd).' : r.tokenType === 'classic' ? `Classic token${r.scopes != null ? ` met scopes: ${esc(r.scopes || 'geen')}` : ''}.` : '' };
      if (c.code === 'offline') return { title: 'Geen verbinding met GitHub', detail: 'Controleer je internetverbinding (of een bedrijfsfirewall die api.github.com blokkeert).', fix: '' };
      return { title: 'Token wordt niet geaccepteerd', detail: `GitHub: “${esc(c.message)}”`, fix: `<p>Het token is verkeerd gekopieerd, verlopen of ingetrokken. ${link(TOKEN_NEW, 'Maak een nieuw token')} en log opnieuw in.</p>` };
    case 'scope':
      return { title: 'Classic token mist de scope “repo”', detail: `Huidige scopes: ${esc(c.scopes || 'geen')}`, fix: `<p>Open ${link(CLASSIC_LIST, 'je classic tokens')}, bewerk het token en vink <b>repo</b> aan. Of maak een fine-grained token (aanbevolen).</p>` };
    case 'repo':
      if (c.status === 'ok') return { title: `Repository ${esc(c.fullName)} is bereikbaar` };
      if (c.code === 'sso') return { title: 'Single sign-on: je token is nog niet geautoriseerd', detail: `${owner} vraagt om in te loggen via jullie identity provider voordat een token werkt.`, fix: ssoFix(c.ssoUrl) };
      return {
        title: `Repository ${full} is niet bereikbaar met dit token`,
        detail: c.message ? `GitHub: “${esc(c.message)}”` : '',
        fix: `<ol>
          <li>Klopt de naam? Open ${link(`https://github.com/${r.owner}/${r.repo}`, `${r.owner}/${r.repo}`)} — zie je de repository zelf wel?</li>
          ${app ? `${appFix}<li>Gebruikt ${owner} single sign-on? Log eerst in via jullie SSO en log daarna opnieuw in bij de planner.</li>` : fine ? `<li>Bij je token: <b>Resource owner</b> moet <b>${owner}</b> zijn, en bij <b>Repository access</b> moet <b>${esc(r.repo)}</b> geselecteerd zijn (${link(TOKEN_LIST, 'tokens bekijken')}).</li>
          <li>Wacht je token nog op goedkeuring? Tot een beheerder van ${owner} het goedkeurt, kan het geen privé-repositories openen. Beheerders vinden het onder <i>Organization settings → Personal access tokens → Pending requests</i> (${link(orgSettings, 'uitleg')}).</li>` : '<li>Heeft het token de scope <b>repo</b>?</li>'}
        </ol>`,
      };
    case 'visibility':
      if (c.status === 'ok') return { title: 'Repository is privé', detail: 'Alleen mensen met toegang tot de repository kunnen de data lezen.' };
      return { title: 'Repository is openbaar', detail: 'Iedereen op internet kan de data (uren, beschrijvingen, namen) lezen via github.com. Wijzigen kan niemand van buitenaf.', fix: `<p>Maak de repository privé (<i>Settings → General → Danger zone → Change visibility</i>), of zet de data in een aparte privé-repository via <code>dataRepo</code> in <code>config.js</code>. Zie de README, kopje “Privé data”.</p>` };
    case 'role':
      if (c.status === 'ok') return { title: `Je account heeft ${ROLE_NL[c.role] || c.role}rechten`, detail: 'Genoeg om uren en projecten op te slaan.' };
      return { title: `Je account heeft alleen ${ROLE_NL[c.role] || c.role}rechten`, detail: 'Een token kan nooit meer dan je account zelf mag.', fix: `<p>Vraag een beheerder van ${owner} om je <b>Write</b>-toegang te geven: ${link(`https://github.com/${r.owner}/${r.repo}/settings/access`, 'Repository → Settings → Collaborators and teams')}.</p>` };
    case 'branch':
      if (c.status === 'ok') return { title: `Data-branch “${esc(r.branch)}” gevonden`, detail: 'De planner is ingericht.' };
      if (c.status === 'warn') return { title: `Data-branch “${esc(r.branch)}” bestaat nog niet`, detail: 'Iemand met schrijfrechten maakt deze eenmalig aan via “Opslag aanmaken”.' };
      return { title: 'Data-branch kon niet worden gecontroleerd', detail: esc(c.message || '') };
    case 'write':
      if (c.status === 'ok') return { title: 'Je token mag schrijven', detail: 'Getest zonder iets zichtbaars te wijzigen.' };
      if (c.code === 'empty') return { title: 'De repository is nog leeg', detail: 'GitHub kan pas opslaan als er minstens één bestand in de repository staat.', fix: '<p>Upload eerst de app-bestanden (zie README, stap 1).</p>' };
      if (c.code === 'sso') return { title: 'Single sign-on: je token is nog niet geautoriseerd', fix: ssoFix(c.ssoUrl) };
      return {
        title: 'Je token mag niet schrijven',
        detail: c.message ? `GitHub: “${esc(c.message)}”` : '',
        fix: app
          ? `<ol>
              <li>Heeft je eigen account schrijfrechten? (zie de stap “rechten van je account” hierboven)</li>
              <li>Heeft de GitHub App van de Projectplanner bij <b>Repository permissions → Contents</b> de waarde <b>Read and write</b>? Na het wijzigen van rechten moet een beheerder van ${owner} de nieuwe rechten goedkeuren bij de installatie.</li>
              ${appFix}
            </ol>`
          : fine
          ? `<ol>
              <li>Controleer bij ${link(TOKEN_LIST, 'je token')}: <b>Repository permissions → Contents</b> moet <b>Read and write</b> zijn (niet alleen Read).</li>
              <li>Staat dat goed? Dan wacht je token waarschijnlijk op <b>goedkeuring</b> door een beheerder van ${owner}: <i>Organization settings → Personal access tokens → Pending requests</i> (${link(orgSettings, 'uitleg')}). Je krijgt een e-mail zodra het is goedgekeurd.</li>
              <li>Snelle uitweg: een <i>classic</i> token met scope <b>repo</b> hoeft niet goedgekeurd te worden (tenzij de organisatie classic tokens blokkeert). Nadeel: het geeft toegang tot al je repositories — zet een korte vervaldatum.</li>
            </ol>`
          : `<p>Geef het token de scope <b>repo</b> via ${link(CLASSIC_LIST, 'je classic tokens')}, of controleer of ${owner} classic tokens toestaat.</p>`,
      };
    default:
      return { title: c.key };
  }
}

const STATUS_ICON = { ok: 'check', warn: 'alert', fail: 'x', skip: 'minus' };
const ORDER = ['token', 'scope', 'repo', 'visibility', 'role', 'branch', 'write'];

function resultHtml(r) {
  const present = new Set(r.checks.map((c) => c.key));
  const rows = ORDER.filter((k) => k !== 'scope' || present.has('scope')).map((k) => r.checks.find((c) => c.key === k) || { key: k, status: 'skip' });
  const cap = (ok, label, note = '') => `<div class="cap ${ok ? 'yes' : 'no'}">${icon(ok ? 'check' : 'x')}<span>${label}${note ? `<small>${note}</small>` : ''}</span></div>`;
  const branchMissing = r.checks.find((c) => c.key === 'branch')?.status === 'warn';
  const needsAdmin = r.checks.some((c) => c.key === 'role' && c.status === 'fail')
    || ((r.tokenType === 'fine-grained' || r.tokenType === 'github-app') && r.checks.some((c) => (c.key === 'write' || c.key === 'repo') && c.status === 'fail' && c.code !== 'sso' && c.code !== 'empty' && c.code !== 'offline' && c.code !== 'auth'));
  return `
    <div class="caps">
      <h3>Wat kun je nu?</h3>
      <div class="cap-grid">
        ${cap(r.can.login, 'Token geldig')}
        ${cap(r.can.read, 'Planner bekijken', branchMissing && r.can.login ? 'nog geen opslag aangemaakt' : '')}
        ${cap(r.can.write, 'Uren en projecten opslaan')}
        ${branchMissing ? cap(r.can.init, 'Opslag aanmaken') : ''}
      </div>
    </div>
    <ul class="diag">${rows.map((c) => {
      const d = c.status === 'skip' ? { title: `${{ token: 'Token', repo: 'Repository', visibility: 'Zichtbaarheid', role: 'Rechten van je account', branch: 'Data-branch', write: 'Schrijfrechten token' }[c.key] || c.key}`, detail: 'Niet gecontroleerd — los eerst de stap hierboven op.' } : describe(c, r);
      return `<li class="diag-item s-${c.status}">
        <span class="diag-ic">${icon(STATUS_ICON[c.status])}</span>
        <div><div class="diag-title">${d.title}</div>${d.detail ? `<div class="diag-detail">${d.detail}</div>` : ''}${d.fix && c.status !== 'ok' ? `<div class="diag-fix"><b>Wat kun je doen?</b>${d.fix}</div>` : ''}</div>
      </li>`;
    }).join('')}</ul>
    ${needsAdmin ? `<div class="notice">${icon('users')}<span>Sommige stappen kan alleen een beheerder van <b>${esc(r.owner)}</b> oplossen. <button class="btn btn-ghost btn-sm" data-copy-admin>${icon('copy')}Kopieer bericht voor beheerder</button></span></div>` : ''}`;
}

function adminMessage(r) {
  const login = r.user?.login || state.user?.login || 'mijn-account';
  const asks = [];
  if (r.checks.some((c) => c.key === 'role' && c.status === 'fail')) asks.push(`mijn GitHub-account @${login} Write-toegang geven tot de repository ${r.owner}/${r.repo} (Settings → Collaborators and teams)`);
  if (r.tokenType === 'fine-grained') asks.push(`mijn fine-grained token voor de Projectplanner goedkeuren (Organization settings → Personal access tokens → Pending requests)`);
  if (r.tokenType === 'github-app') asks.push(`controleren of de GitHub App van de Projectplanner op de repository ${r.repo} is geïnstalleerd met de rechten Contents: Read and write (Organization settings → GitHub Apps → Configure)`);
  return `Hoi,\n\nIk wil de Projectplanner gebruiken in ${r.owner}/${r.repo}. Zou je ${asks.map((a, i) => `${asks.length > 1 ? `(${i + 1}) ` : ''}${a}`).join(' en ')}?\n\nDank je!\n${state.user?.name || login}`;
}

/** Opent het diagnosevenster. Zonder sessie wordt de huidige verbinding gecontroleerd. */
export function openDiagnostics({ session = null } = {}) {
  if (!session && isDemo()) {
    openModal({ title: 'Verbinding & rechten', size: 'sm', body: `<p>Je werkt in de <b>demomodus</b>: alles staat alleen in deze browser en er is geen verbinding met GitHub. Log uit en log in met je GitHub-token om de echte verbinding te controleren.</p>`, footer: '<button class="btn btn-primary" data-close>Sluiten</button>' });
    return;
  }
  const be = session ? new GitHubBackend({ token: session.token, owner: session.owner, repo: session.repo, branch: session.branch || CONFIG.dataBranch }) : state.backend;
  let last = null;
  openModal({
    title: 'Verbinding & rechten',
    size: 'lg',
    body: `<p class="muted">We controleren stap voor stap wat jouw token met <b>${esc(be.owner)}/${esc(be.repo)}</b> kan. Er wordt niets gewijzigd.</p><div data-diag><div class="loading-line"><div class="boot-spinner small"></div>Controleren…</div></div>`,
    footer: `<span class="grow"></span><button class="btn btn-ghost" data-rerun>${icon('refresh')}Opnieuw controleren</button><button class="btn btn-primary" data-close>Sluiten</button>`,
    onMount: (el) => {
      const box = el.querySelector('[data-diag]');
      const run = async () => {
        box.innerHTML = '<div class="loading-line"><div class="boot-spinner small"></div>Controleren…</div>';
        try {
          last = await be.diagnose();
          box.innerHTML = resultHtml(last);
          if (!session && last.can.write && state.readOnly) { state.readOnly = null; }
          if (!session && last.repoInfo) state.repoInfo = { ...(state.repoInfo || {}), ...last.repoInfo };
        } catch (e) {
          box.innerHTML = `<div class="notice error">${icon('alert')}<span>${esc(e.message)}</span></div>`;
        }
      };
      el.querySelector('[data-rerun]').onclick = run;
      box.addEventListener('click', async (e) => {
        if (!e.target.closest('[data-copy-admin]') || !last) return;
        try { await navigator.clipboard.writeText(adminMessage(last)); toast('Bericht gekopieerd — plak het in Teams of e-mail', 'success'); } catch { toast('Kopiëren lukte niet', 'error'); }
      });
      run();
    },
  });
}

/** Voorkomt dat iemand zonder schrijfrechten werk invoert dat niet opgeslagen kan worden. */
export function guardWrite() {
  if (!state.readOnly) return true;
  openModal({
    title: 'Opslaan lukt nu niet',
    size: 'sm',
    body: `<p>Je kunt de planner bekijken, maar GitHub staat nog niet toe dat jouw token wijzigingen opslaat.</p>${state.readOnly.message ? `<p class="muted small">${esc(state.readOnly.message)}</p>` : ''}`,
    footer: `<button class="btn btn-ghost" data-close>Sluiten</button><button class="btn btn-primary" data-diag-open>${icon('info')}Wat kan ik doen?</button>`,
    onMount: (el, api) => { el.querySelector('[data-diag-open]').onclick = () => { api.close(); openDiagnostics(); }; },
  });
  return false;
}
