// Genereert realistische (fictieve) voorbeelddata voor de demomodus.

import { uid, addDays, dateKey, startOfDay, monthKey, fmtDuration, isoWeek } from './util.js';
import { phaseKind } from './templates.js';

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEAM = [
  { login: 'lisa-bakker', name: 'Lisa Bakker' },
  { login: 'tom-visser', name: 'Tom Visser' },
  { login: 'noor-elamrani', name: 'Noor El Amrani' },
  { login: 'daan-smit', name: 'Daan Smit' },
];

export function generateDemo(now, me) {
  const rand = rng(20261215);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const today = startOfDay(now);
  const d = (n) => dateKey(addDays(today, n));
  const people = [me, ...TEAM];
  const L = { me: me.login, lisa: 'lisa-bakker', tom: 'tom-visser', noor: 'noor-elamrani', daan: 'daan-smit' };

  const ph = (name, s, e, h, desc, done = null) => ({ id: uid('ph_'), name, kind: phaseKind(name), start: d(s), end: d(e), budgetHours: h, descriptions: desc, ...(done != null ? { doneAt: addDays(today, done).toISOString() } : {}) });
  const ms = (name, n, done) => ({ id: uid('m_'), name, date: d(n), done: !!done, doneAt: done ? addDays(today, n).toISOString() : null });

  const defs = [
    {
      code: 'P-2026-001', name: 'Nieuw huurdersportaal', client: 'Residentieel vastgoed NL', color: '#0a8fb3', status: 'actief',
      description: 'Vervanging van het huidige huurdersportaal: storingen melden, documenten inzien en betalingen in één omgeving.',
      startDate: d(-70), endDate: d(50), budgetHours: 420, owner: L.lisa, members: [L.me, L.lisa, L.tom, L.noor],
      phases: [
        ph('Discovery', -70, -50, 75, ['Interviews met huurders gepland en uitgewerkt', 'Huidige klantreis in kaart gebracht', 'Requirements-workshop met beheer'], -50),
        ph('Ontwerp', -49, -28, 80, ['Wireframes storingsflow', 'Ontwerp dashboard huurder', 'Feedback huisstijl verwerkt', 'Klikbaar prototype bijgewerkt'], -28),
        ph('Bouw', -27, 30, 200, ['Koppeling met ERP voor contractgegevens', 'Storingsformulier met foto-upload', 'Inlog via e-mail magic link', 'Betaalmodule integreren', 'Code review en refactoring', 'Notificaties per e-mail']),
        ph('Test & livegang', 31, 50, 65, ['Testscenario’s opgesteld']),
      ],
      milestones: [ms('Ontwerp goedgekeurd', -28, true), ms('Pilot met 3 complexen', 20), ms('Livegang', 50)],
      target: 252, window: [-70, 0],
    },
    {
      code: 'P-2026-002', name: 'ESG-rapportage dashboard', client: 'Duurzaamheid / ESG', color: '#e07b39', status: 'actief',
      description: 'Dashboard met energielabels, verbruik en CO₂-uitstoot per portefeuille voor de GRESB-rapportage.',
      startDate: d(-45), endDate: d(20), budgetHours: 160, owner: L.noor, members: [L.noor, L.daan, L.me],
      phases: [
        ph('Data-inventarisatie', -45, -32, 45, ['Bronnen energiedata geïnventariseerd', 'Afspraken met energieleveranciers over export'], -31),
        ph('Datamodel', -31, -14, 60, ['Datamodel verbruik per object', 'Koppeling EP-online energielabels', 'Opschonen meterdata'], -13),
        ph('Dashboard', -13, 12, 45, ['Visualisaties CO₂ per m²', 'Filters per fonds en regio', 'Review met asset managers']),
        ph('Oplevering', 13, 20, 10, []),
      ],
      milestones: [ms('Datamodel gereed', -14, true), ms('Oplevering GRESB-cijfers', 20)],
      target: 151, window: [-45, 0],
    },
    {
      code: 'P-2026-003', name: 'Automatisering servicekosten', client: 'Property management', color: '#7a5aa6', status: 'actief',
      description: 'Jaarlijkse servicekostenafrekening grotendeels automatiseren, inclusief controle op afwijkingen.',
      startDate: d(-30), endDate: d(90), budgetHours: 300, owner: L.tom, members: [L.tom, L.daan],
      phases: [
        ph('Analyse huidige proces', -30, -10, 50, ['Procesanalyse met afdeling servicekosten', 'Uitzonderingen en randgevallen verzameld']),
        ph('Rekenregels bouwen', -9, 50, 180, ['Verdeelsleutels geïmplementeerd', 'Unittests voor rekenregels']),
        ph('Validatie & uitrol', 51, 90, 70, []),
      ],
      milestones: [ms('Proces goedgekeurd', -10, true), ms('Eerste proefafrekening', 50)],
      target: 41, window: [-30, 0],
    },
    {
      code: 'P-2026-004', name: 'Onboarding nieuwe VvE-portefeuille', client: 'VvE Beheer', color: '#2e8b57', status: 'gepland',
      description: 'Overname van 48 VvE’s: data migreren, documenten digitaliseren en bestuurders informeren.',
      startDate: d(14), endDate: d(75), budgetHours: 120, owner: L.daan, members: [L.daan, L.lisa],
      phases: [ph('Datamigratie', 14, 40, 60, []), ph('Communicatie bestuurders', 30, 60, 30, []), ph('Nazorg', 61, 75, 30, [])],
      milestones: [ms('Overdracht dossiers', 14), ms('Alle VvE’s live', 75)],
      target: 0, window: null,
    },
    {
      code: 'P-2026-005', name: 'Datakwaliteit vastgoedregister', client: 'Property Data Analytics', color: '#3b6fc4', status: 'afgerond',
      description: 'Opschonen en verrijken van objectgegevens (m², bouwjaar, labels) in het centrale register.',
      startDate: d(-130), endDate: d(-40), budgetHours: 200, owner: L.me, members: [L.me, L.noor],
      phases: [ph('Analyse datakwaliteit', -130, -100, 50, ['Kwaliteitsrapport per veld opgesteld', 'Steekproef objectgegevens']), ph('Opschonen', -99, -40, 150, ['Dubbele objecten samengevoegd', 'Bouwjaren aangevuld uit BAG', 'Validatieregels toegevoegd'])],
      milestones: [ms('Register opgeschoond', -40, true)],
      target: 186, window: [-130, -41],
    },
    {
      code: 'P-2026-006', name: 'Intranet vernieuwing', client: 'Interne communicatie', color: '#b5443a', status: 'onhold',
      description: 'Nieuw intranet met nieuws, kennisbank en smoelenboek. On hold in afwachting van budget 2027.',
      startDate: d(-90), endDate: d(30), budgetHours: 140, owner: L.lisa, members: [L.lisa, L.tom],
      phases: [ph('Inventarisatie', -90, -60, 30, ['Wensen per afdeling opgehaald', 'Vergelijking platforms']), ph('Ontwerp', -59, -36, 40, ['Informatiearchitectuur kennisbank']), ph('Bouw', -35, 30, 70, [])],
      milestones: [],
      target: 61, window: [-90, -36],
    },
    {
      code: 'P-2027-001', name: 'AI-hulp bij huurdersvragen', client: 'Klantcontact', color: '#c99a2e', status: 'idee',
      description: 'Verkennen of een AI-assistent veelgestelde huurdersvragen kan voorbereiden voor het klantcontactcentrum.',
      startDate: null, endDate: null, budgetHours: 60, owner: L.noor, members: [L.noor, L.me],
      phases: [],
      milestones: [],
      target: 0, window: null,
    },
  ];

  const projects = [];
  const entries = [];
  const events = [];
  const clocks = new Map();
  const workTypeFor = (phaseName) => {
    if (/discovery|analyse|inventaris/i.test(phaseName)) return pick(['Analyse', 'Overleg', 'Analyse']);
    if (/ontwerp/i.test(phaseName)) return pick(['Ontwerp', 'Ontwerp', 'Overleg']);
    if (/test|validatie/i.test(phaseName)) return 'Testen';
    if (/oplevering|uitrol|livegang/i.test(phaseName)) return 'Projectmanagement';
    return pick(['Ontwikkeling', 'Ontwikkeling', 'Ontwikkeling', 'Overleg', 'Documentatie', 'Testen']);
  };

  for (const def of defs) {
    const { target, window: win, ...p } = def;
    const id = uid('p_');
    const project = {
      id, ...p,
      phases: p.phases.map(({ descriptions, ...x }) => x),
      createdAt: addDays(today, (win ? win[0] : -10) - 7).toISOString(), createdBy: p.owner, updatedAt: today.toISOString(), archived: false,
    };
    projects.push(project);
    events.push({ id: uid('ev_'), ts: addDays(today, (win ? win[0] : -10) - 7).toISOString(), user: p.owner, type: 'project.create', projectId: id, name: p.name });
    if (!win || !target) continue;
    const days = [];
    for (let i = win[0]; i <= win[1]; i++) {
      const day = addDays(today, i);
      if (day.getDay() === 0 || day.getDay() === 6) continue;
      days.push(day);
    }
    let remaining = target * 60;
    days.forEach((day, di) => {
      const perDay = remaining / (days.length - di);
      let todayBudget = Math.max(30, Math.round((perDay * (0.6 + rand() * 0.8)) / 15) * 15);
      if (di === days.length - 1) todayBudget = Math.max(15, Math.round(remaining / 15) * 15);
      todayBudget = Math.min(todayBudget, remaining);
      const isToday = dateKey(day) === dateKey(now);
      while (todayBudget > 0 && remaining > 0) {
        const chunk = Math.min(todayBudget, pick([45, 60, 90, 120, 150, 180]));
        const user = pick(p.members);
        const key = `${user}|${dateKey(day)}`;
        const startMin = clocks.get(key) ?? (8 * 60 + 30 + Math.floor(rand() * 4) * 15);
        if (startMin + chunk > 18 * 60) break;
        if (isToday && new Date(day.getTime() + (startMin + chunk + 10) * 60000) > now) break;
        clocks.set(key, startMin + chunk + pick([0, 0, 15, 30, 60]));
        const start = new Date(day); start.setMinutes(startMin);
        const end = new Date(start.getTime() + chunk * 60000);
        const phaseDef = def.phases.find((x) => x.start <= dateKey(day) && x.end >= dateKey(day)) || def.phases[0];
        const phase = project.phases.find((x) => x.name === phaseDef.name);
        const description = phaseDef.descriptions.length ? pick(phaseDef.descriptions) : 'Werkzaamheden project';
        const e = {
          id: uid('e_'), projectId: id, phaseId: phase?.id || null, workType: workTypeFor(phaseDef.name), user,
          start: start.toISOString(), end: end.toISOString(), minutes: chunk, description,
          source: rand() < 0.75 ? 'timer' : 'handmatig', createdAt: new Date(end.getTime() + 5 * 60000).toISOString(),
        };
        entries.push(e);
        events.push({ id: uid('ev_'), ts: e.createdAt, user, type: 'entry.add', projectId: id, entryId: e.id, minutes: chunk, description, source: e.source });
        remaining -= chunk;
        todayBudget -= chunk;
      }
    });
  }

  // Wat extra activiteit
  const pById = (code) => projects.find((x) => x.code === code);
  events.push({ id: uid('ev_'), ts: addDays(today, -40).toISOString(), user: me.login, type: 'project.status', projectId: pById('P-2026-005').id, name: pById('P-2026-005').name, from: 'actief', to: 'afgerond' });
  events.push({ id: uid('ev_'), ts: addDays(today, -35).toISOString(), user: L.lisa, type: 'project.status', projectId: pById('P-2026-006').id, name: pById('P-2026-006').name, from: 'actief', to: 'onhold' });
  events.push({ id: uid('ev_'), ts: addDays(today, -28).toISOString(), user: L.lisa, type: 'milestone.done', projectId: pById('P-2026-001').id, name: pById('P-2026-001').name, milestone: 'Ontwerp goedgekeurd' });
  events.push({ id: uid('ev_'), ts: addDays(today, -3).toISOString(), user: L.noor, type: 'project.update', projectId: pById('P-2026-002').id, name: pById('P-2026-002').name, fields: ['fasering', 'urenbudget'] });

  // Notities en chat
  const at = (days, h, m) => { const x = addDays(today, days); x.setHours(h, m, 0, 0); return x.toISOString(); };
  const ago = (min) => new Date(now.getTime() - min * 60000).toISOString();
  const p1 = pById('P-2026-001');
  const p2 = pById('P-2026-002');
  const p3 = pById('P-2026-003');
  const notes = {
    [p1.id]: [
      { id: uid('n_'), title: 'Besluitenlijst stuurgroep', pinned: true, createdBy: L.lisa, createdAt: at(-42, 11, 0), updatedBy: L.lisa, updatedAt: at(-3, 16, 20),
        body: `# Besluiten
- **Inloggen** gaat via een magic link per e-mail; geen wachtwoorden.
- Pilot met 3 complexen in Utrecht, Amersfoort en Zwolle.
- Betalingen lopen via de bestaande betaalprovider.

# Actiepunten
- [x] Huisstijl laten goedkeuren door marketing
- [x] Privacytoets (DPIA) aanvragen
- [ ] Sandbox-gegevens betaalprovider opvragen bij finance
- [ ] Pilotcomplexen bevestigen met regiomanagers @${me.login}

Volgende stuurgroep: donderdag 10:00.` },
      { id: uid('n_'), title: 'Contactpersonen', pinned: false, createdBy: L.noor, createdAt: at(-30, 9, 15), updatedBy: L.noor, updatedAt: at(-30, 9, 15),
        body: `- Product owner: @${L.lisa}
- Techniek / ERP-koppeling: @${L.tom}
- Huurderscommissie: via het servicepunt
- Finance (betaalprovider): via de financiële administratie` },
      { id: uid('n_'), title: 'Testscenario’s pilot', pinned: false, createdBy: L.tom, createdAt: at(-6, 14, 0), updatedBy: L.tom, updatedAt: at(-1, 11, 5),
        body: `# Storing melden
- [x] Melding met foto vanaf mobiel
- [ ] Melding zonder foto
- [ ] Status-updates per e-mail

# Betalen
- [ ] Openstaande huur betalen
- [ ] Mislukte betaling netjes afhandelen` },
    ],
    [p2.id]: [
      { id: uid('n_'), title: 'Databronnen ESG', pinned: true, createdBy: L.noor, createdAt: at(-40, 10, 0), updatedBy: L.daan, updatedAt: at(-8, 15, 40),
        body: `- Energielabels: EP-online (wekelijks bijwerken)
- Verbruik: exports van de energieleveranciers (maandelijks)
- Oppervlaktes: vastgoedregister

_Let op:_ meterdata van 4 objecten ontbreekt nog over Q3.` },
    ],
  };
  const chat = {
    [p1.id]: [
      [L.lisa, at(-2, 9, 12), 'Goedemorgen! De ERP-koppeling staat op test. Kunnen jullie vandaag de contractgegevens controleren?'],
      [L.tom, at(-2, 9, 20), 'Doe ik vanmiddag 👍'],
      [L.noor, at(-2, 14, 3), 'Wireframe van de storingsflow is bijgewerkt na de feedback van de huurderscommissie. Zie de notitie “Testscenario’s pilot” voor wat we gaan testen.'],
      [L.lisa, at(-1, 10, 30), `@${L.tom} lukt het om de betaalmodule vóór vrijdag op test te zetten?`],
      [L.tom, at(-1, 10, 41), 'Ja, staat donderdag klaar. Ik heb nog wel de sandbox-gegevens van de betaalprovider nodig.'],
      [L.lisa, at(-1, 10, 44), 'Vraag ik na bij finance.'],
      [L.noor, ago(95), `@${me.login} kun jij de pilotcomplexen bevestigen? Dan kunnen we de livegang definitief inplannen.`],
      [L.tom, ago(40), 'Koppeling met de betaalprovider draait nu op test. Eerste testbetaling is gelukt!'],
    ],
    [p2.id]: [
      [L.noor, at(-3, 15, 2), 'Het dashboard met CO₂ per m² staat klaar voor review.'],
      [L.daan, at(-3, 15, 30), 'Ziet er goed uit. Kunnen we ook filteren per fonds?'],
      [L.noor, ago(180), 'Filter per fonds en regio is toegevoegd. Review met de asset managers is nu bezig.'],
    ],
    [p3.id]: [
      [L.tom, at(-5, 13, 10), 'Verdeelsleutels voor de eerste 5 complexen zijn geïmplementeerd, unittests draaien groen.'],
    ],
  };
  // Taken
  const task = (title, { project = null, assignee = me.login, by = assignee, due = null, prio = false, done = null, created = -3, notes: tn = '' } = {}) => ({
    id: uid('t_'), title, notes: tn, projectId: project?.id || null, assignee, due: due == null ? null : d(due), priority: prio ? 'hoog' : 'normaal',
    done: done != null, doneAt: done != null ? at(done, 15, 10) : null, doneBy: done != null ? assignee : null,
    createdBy: by, createdAt: at(created, 9, 30), updatedAt: at(done != null ? done : created, 9, 30),
  });
  const tasks = [
    task('Pilotcomplexen bevestigen met regiomanagers', { project: p1, by: L.lisa, due: -1, prio: true, created: -6, tn: 'Utrecht, Amersfoort en Zwolle. Graag ook de planning van de livegang meenemen.' }),
    task('Urenoverzicht november controleren', { due: 0, created: -2 }),
    task('Feedback geven op ESG-dashboard', { project: p2, by: L.noor, due: 2, created: -1 }),
    task('Offerte nieuwe datakoppeling opvragen', { due: 10, created: -4 }),
    task('Idee: storingsmeldingen koppelen aan onderhoudsplanning', { created: -1 }),
    task('Kick-off ESG voorbereiden', { project: p2, done: -40, created: -47 }),
    task('Sandbox-gegevens betaalprovider opvragen bij finance', { project: p1, assignee: L.lisa, due: 1, created: -1 }),
    task('Betaalmodule op test zetten', { project: p1, assignee: L.tom, by: L.lisa, due: 2, prio: true, created: -1 }),
    task('Meterdata Q3 aanvullen', { project: p2, assignee: L.noor, due: -2, created: -9 }),
    task('Verdeelsleutels complex 6 t/m 10', { project: p3, assignee: L.daan, by: L.tom, due: 6, created: -5 }),
    task('ERP-koppeling op test zetten', { project: p1, assignee: L.tom, by: L.lisa, done: -2, created: -12 }),
  ];
  // Stappenplan voor twee projecten: [titel, fase (index), uren, wie, datum, afgerond op]
  const steps = (p, list) => list.forEach(([title, pi, estimate, assignee, due, done], order) => tasks.push({
    ...task(title, { project: p, assignee, by: p.owner, due, done: done ?? null, created: -14 }), phaseId: p.phases[pi].id, estimate, order,
  }));
  steps(p1, [
    ['Testomgeving, toegang en accounts regelen', 2, 12, L.tom, -22, -22],
    ['Storingsformulier met foto als eerste versie bouwen', 2, 55, L.tom, -9, -10],
    ['Tussenstand laten zien aan de opdrachtgever', 2, 6, L.lisa, -7, -7],
    ['Koppeling met ERP aansluiten', 2, 37, L.tom, -2, -2],
    ['Betaalmodule bouwen', 2, 45, L.me, 11],
    ['Documenten inzien bouwen', 2, 30, L.noor, 22],
    ['Feedback op de tussenstand verwerken', 2, 15, L.tom, 29],
    ['Testlijst maken: wat moet er allemaal werken?', 3, 6, L.noor, 32],
    ['Pilot met 3 tot 5 echte gebruikers', 3, 24, L.me, 39],
    ['Laatste fouten oplossen', 3, 20, L.tom, 45],
    ['Livegang plannen en aankondigen', 3, 5, L.lisa, 46],
    ['Live zetten en vragen opvangen', 3, 10, L.lisa, 50],
  ]);
  steps(p2, [
    ['Visualisaties CO₂ per m² bouwen', 2, 16, L.noor, -5, -5],
    ['Filters per fonds en regio', 2, 10, L.daan, -2, -3],
    ['Review met asset managers', 2, 7, L.noor, 1],
    ['Feedback verwerken', 2, 12, L.daan, 8],
    ['Cijfers laten narekenen door een collega', 3, 6, L.me, 15],
    ['Dashboard opleveren en uitleg geven', 3, 4, L.noor, 20],
  ]);
  p1.checkins = [
    { id: uid('c_'), at: at(-14, 9, 5), by: L.lisa, mood: 'goed', note: '' },
    { id: uid('c_'), at: at(-7, 9, 12), by: L.lisa, mood: 'letop', note: 'De sandbox van de betaalprovider is er nog niet.' },
  ];
  p2.checkins = [{ id: uid('c_'), at: at(-3, 14, 40), by: L.noor, mood: 'letop', note: 'Meterdata van twee complexen kost extra tijd.' }];

  for (const t of tasks) {
    if (!t.phaseId && (t.projectId || t.assignee !== t.createdBy)) events.push({ id: uid('ev_'), ts: t.createdAt, user: t.createdBy, type: 'task.create', projectId: t.projectId, taskId: t.id, title: t.title, assignee: t.assignee });
    if (t.done && t.projectId) events.push({ id: uid('ev_'), ts: t.doneAt, user: t.doneBy, type: 'task.done', projectId: t.projectId, taskId: t.id, title: t.title });
  }

  for (const [pid, list] of Object.entries(notes)) for (const n of list) events.push({ id: uid('ev_'), ts: n.createdAt, user: n.createdBy, type: 'note.create', projectId: pid, noteId: n.id, title: n.title });

  // Overleg van vorige week (afgerond) + agendapunten voor het volgende overleg
  const back = ((today.getDay() - 1 + 7) % 7) || 7; // laatste maandag vóór vandaag
  const mid = 'm_demo1';
  const mDate = addDays(today, -back);
  const mStart = at(-back, 10, 2);
  const mSince = at(-back - 7, 10, 0);
  const p4 = pById('P-2026-004');
  const p6 = pById('P-2026-006');
  const budgetMin = (p) => ((p.phases || []).length ? p.phases.reduce((a, ph) => a + (+ph.budgetHours || 0), 0) : +p.budgetHours || 0) * 60;
  const snapshot = {};
  for (const p of projects) {
    if (p.archived) continue;
    const before = entries.filter((e) => e.projectId === p.id && e.start < mStart);
    const spent = before.reduce((a, e) => a + e.minutes, 0);
    const since = before.filter((e) => e.start >= mSince).reduce((a, e) => a + e.minutes, 0);
    const budget = budgetMin(p);
    const health = p.status === 'onhold' ? 'paused' : p.status === 'gepland' ? 'planned' : p.status === 'afgerond' ? 'done' : p.status === 'idee' ? 'none' : 'ok';
    snapshot[p.id] = { name: p.name, status: p.status, health, spent, budget, budgetPct: budget ? spent / budget : null, timePct: null, end: p.endDate || null, forecastEnd: null, openTasks: 0, sinceMinutes: since };
  }
  // actiepunten uit dat overleg (deels bestaande taken)
  const linkTask = (title, ref) => { const t = tasks.find((x) => x.title === title); if (t) Object.assign(t, { meetingId: mid, meetingRef: ref }); };
  linkTask('Pilotcomplexen bevestigen met regiomanagers', `p:${p1.id}`);
  linkTask('ERP-koppeling op test zetten', `p:${p1.id}`);
  linkTask('Meterdata Q3 aanvullen', `p:${p2.id}`);
  tasks.push(
    { ...task('Demo ESG-dashboard plannen met directie', { project: p2, assignee: L.noor, by: me.login, due: -3, done: -4, created: -back }), meetingId: mid, meetingRef: `p:${p2.id}` },
    { ...task('Huisstijlbesluit navragen bij Communicatie', { project: p6, assignee: L.daan, by: me.login, due: 3, created: -back }), meetingId: mid, meetingRef: `p:${p6.id}` },
  );
  const handledAgenda = { id: 'a_demo0', title: 'Datastandaard vastgoedregister vastleggen', detail: '', projectId: null, createdBy: L.noor, createdAt: at(-back - 3, 14, 20), meetingId: mid, handledAt: at(-back, 10, 56) };
  const agenda = [
    handledAgenda,
    { id: uid('a_'), title: 'Licenties Power BI verlengen of overstappen?', detail: 'Onze licenties lopen eind januari af. Microsoft Fabric is mogelijk goedkoper voor wat wij doen. Graag een besluit, dan kan ik de aanvraag doen.', projectId: p2.id, createdBy: L.lisa, createdAt: at(-3, 11, 5), meetingId: null, handledAt: null },
    { id: uid('a_'), title: 'Vertraging betaalprovider: plan B?', detail: 'De sandbox is nog steeds niet beschikbaar. Als dat na deze week zo blijft, schuift de livegang van de pilot op.', projectId: p1.id, createdBy: L.tom, createdAt: at(-1, 16, 40), meetingId: null, handledAt: null },
    { id: uid('a_'), title: 'Bezetting tussen kerst en oud en nieuw', detail: '', projectId: null, createdBy: L.daan, createdAt: at(-2, 9, 15), meetingId: null, handledAt: null },
  ];
  const dec = (text, ref, projectId, mins) => ({ id: uid('d_'), text, ref, projectId, by: me.login, at: at(-back, 10, mins) });
  const meeting = {
    id: mid, title: `Innovatieteamoverleg week ${isoWeek(mDate)}`, date: dateKey(mDate), status: 'done',
    chair: L.lisa, scribe: me.login, attendees: [me.login, L.lisa, L.tom, L.noor, L.daan], absent: [], guests: '',
    sections: [['terugblik', 5], ['cijfers', 5], ['projecten', 30], ['vooruit', 5], ['agendapunten', 10], ['afsluiting', 5]].map(([key, minutes]) => ({ key, minutes })),
    projectIds: [p1.id, p2.id, p3.id, p6.id], prevMeetingId: null, since: mSince, snapshot,
    createdBy: L.lisa, createdAt: mStart, startedAt: mStart, endedAt: at(-back, 10, 56), endedBy: me.login,
    items: {
      [`p:${p1.id}`]: { notes: 'Livegang van de pilot staat voor eind januari. De ERP-koppeling is bijna klaar; de betaalprovider is het grootste risico.\n- Tom zet de ERP-koppeling deze week op test\n- Lisa stemt de pilotcomplexen af met de regiomanagers', discussed: true, updatedBy: me.login, updatedAt: at(-back, 10, 18) },
      [`p:${p2.id}`]: { notes: 'Eerste versie van het dashboard laten zien aan de asset managers: enthousiast. Voor twee complexen ontbreekt de meterdata van Q3 nog.', discussed: true, updatedBy: me.login, updatedAt: at(-back, 10, 27) },
      [`p:${p3.id}`]: { notes: 'Verdeelsleutels voor de eerste vijf complexen werken. Tempo ligt iets lager dan gepland door de feestdagen.', discussed: true, updatedBy: me.login, updatedAt: at(-back, 10, 34) },
      [`p:${p6.id}`]: { notes: 'Wacht op de nieuwe huisstijl van Communicatie.', discussed: true, updatedBy: me.login, updatedAt: at(-back, 10, 38) },
      [`a:${handledAgenda.id}`]: { notes: 'Noor heeft een voorstel gemaakt op basis van het afgeronde datakwaliteitsproject. Akkoord van het team.', discussed: true, updatedBy: me.login, updatedAt: at(-back, 10, 48) },
    },
    decisions: [
      dec('De pilot van het huurdersportaal start met drie complexen: Utrecht, Amersfoort en Zwolle.', `p:${p1.id}`, p1.id, 16),
      dec('Het ESG-dashboard komt eerst intern beschikbaar; externe rapportage pas in Q2.', `p:${p2.id}`, p2.id, 26),
      dec('Intranet blijft on hold tot de nieuwe huisstijl is vastgesteld.', `p:${p6.id}`, p6.id, 38),
      dec('De datastandaard van Noor wordt de standaard voor nieuwe koppelingen.', `a:${handledAgenda.id}`, null, 49),
    ],
  };
  events.push({ id: uid('ev_'), ts: mStart, user: L.lisa, type: 'meeting.start', meetingId: mid, title: meeting.title });
  for (const x of meeting.decisions) events.push({ id: uid('ev_'), ts: x.at, user: x.by, type: 'meeting.decision', meetingId: mid, projectId: x.projectId, decisionId: x.id, title: meeting.title, text: x.text });
  events.push({ id: uid('ev_'), ts: meeting.endedAt, user: me.login, type: 'meeting.finish', meetingId: mid, title: meeting.title, decisions: meeting.decisions.length, actions: 5 });
  for (const a of agenda.slice(1)) events.push({ id: uid('ev_'), ts: a.createdAt, user: a.createdBy, type: 'meeting.agenda', projectId: a.projectId, agendaId: a.id, title: a.title });
  void p4;

  const files = {
    'data/projects.json': { schema: 1, projects },
    'data/settings.json': { schema: 1, teamName: 'Team Digitale Innovatie', workTypes: ['Ontwikkeling', 'Analyse', 'Ontwerp', 'Overleg', 'Testen', 'Documentatie', 'Projectmanagement', 'Support'], weekHours: 32, meeting: { weekday: 1, time: '10:00', title: 'Innovatieteamoverleg week {week}' } },
    'data/agenda.json': { schema: 1, items: agenda },
    [`data/meetings/${mid}.json`]: { schema: 1, meeting },
    'data/tasks.json': { schema: 1, tasks },
    'data/team.json': { schema: 1, members: Object.fromEntries(people.map((x) => [x.login, { name: x.name, since: addDays(today, -140).toISOString() }])) },
    'data/live.json': {
      schema: 1,
      timers: {
        [L.tom]: { projectId: pById('P-2026-001').id, phaseId: pById('P-2026-001').phases[2].id, workType: 'Ontwikkeling', description: 'Koppeling met betaalprovider testen', startedAt: new Date(now.getTime() - 47 * 60000).toISOString(), name: 'Tom Visser' },
        [L.noor]: { projectId: pById('P-2026-002').id, phaseId: pById('P-2026-002').phases[2].id, workType: 'Overleg', description: 'Review dashboard met asset managers', startedAt: new Date(now.getTime() - 12 * 60000).toISOString(), name: 'Noor El Amrani' },
      },
    },
  };
  for (const e of entries) {
    const path = `data/entries/${monthKey(e.start)}.json`;
    (files[path] ||= { schema: 1, entries: [] }).entries.push(e);
  }
  for (const [pid, list] of Object.entries(notes)) files[`data/notes/${pid}.json`] = { schema: 1, notes: list };
  for (const [pid, list] of Object.entries(chat)) {
    for (const [user, ts, text] of list) {
      const path = `data/chat/${pid}/${monthKey(ts)}.json`;
      (files[path] ||= { schema: 1, messages: [] }).messages.push({ id: uid('m_'), user, text, ts });
    }
  }
  for (const ev of events) {
    const path = `data/activity/${monthKey(ev.ts)}.json`;
    (files[path] ||= { schema: 1, events: [] }).events.push(ev);
  }
  const commits = events
    .slice()
    .sort((a, b) => (a.ts < b.ts ? 1 : -1))
    .slice(0, 120)
    .map((ev) => {
      const p = projects.find((x) => x.id === ev.projectId);
      const message = ev.type === 'entry.add' ? `⏱️ ${fmtDuration(ev.minutes)} op ${p?.name}: ${ev.description}` : ev.type === 'project.create' ? `📁 Project aangemaakt: ${p?.name}` : `✏️ Project bijgewerkt: ${p?.name}`;
      return { sha: uid('c'), message, date: ev.ts, login: ev.user, avatarUrl: null, url: null };
    });
  return { files, commits };
}
