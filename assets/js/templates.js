// Voorbeeldaanpak per soort project: fasen, stappen, mijlpalen en aandachtspunten.
// Dit is de "projectmanager" in de app. Pas teksten en uren hier gerust aan jullie eigen werkwijze aan.
//
// share   = deel van de uren dat naar de fase gaat (samen 100)
// steps   = [titel, gewicht binnen de fase, 'leider' als dit bij de projectleider hoort]
// hours   = eerste schatting (uren totaal, inclusief speling) voor een klein, middelgroot en groot project

const L = 'leider';

export const TEMPLATES = [
  {
    key: 'software', name: 'App, portaal of koppeling', icon: 'dashboard', example: 'bijv. huurdersportaal, koppeling met ERP',
    words: ['app', 'portaal', 'portal', 'website', 'koppeling', 'api', 'software', 'module', 'intranet', 'platform', 'tool', 'formulier', 'chatbot'],
    hours: { klein: 80, middel: 240, groot: 480 },
    phases: [
      {
        kind: 'voorbereiden', name: 'Voorbereiden', share: 12, milestone: 'Akkoord op doel en wensen',
        why: 'Zorgen dat iedereen hetzelfde bedoelt, vóórdat er gebouwd wordt.',
        done: 'De opdrachtgever is akkoord met het doel, de wensenlijst en de planning.',
        steps: [
          ['Doel en gewenst resultaat op één A4 zetten', 2, L],
          ['Lijst maken van gebruikers en betrokkenen', 1, L],
          ['Met 3 tot 5 gebruikers praten over wat zij nodig hebben', 4],
          ['Wensen indelen: moet erin, mag later, doen we niet', 2],
          ['Privacy en beveiliging laten checken (AVG)', 1, L],
          ['Doel, wensen en planning laten goedkeuren', 1, L],
        ],
      },
      {
        kind: 'ontwerp', name: 'Ontwerpen', share: 17, milestone: 'Ontwerp goedgekeurd',
        why: 'Fouten zijn op papier veel goedkoper dan in een gebouwd systeem.',
        done: 'Gebruikers snappen de schetsen en de opdrachtgever heeft het ontwerp goedgekeurd.',
        steps: [
          ['Schermen en stappen schetsen', 4],
          ['Schetsen voorleggen aan 2 of 3 gebruikers', 2],
          ['Technische opzet en koppelingen uitwerken', 3],
          ['Ontwerp laten goedkeuren door de opdrachtgever', 1, L],
        ],
      },
      {
        kind: 'bouwen', name: 'Bouwen', share: 45, milestone: 'Werkende versie klaar',
        why: 'In kleine stukken bouwen en vaak laten zien, zodat je op tijd kunt bijsturen.',
        done: 'Alles van de lijst “moet erin” werkt op de testomgeving.',
        steps: [
          ['Testomgeving, toegang en accounts regelen', 1],
          ['Belangrijkste onderdeel als eerste werkende versie bouwen', 5],
          ['Tussenstand laten zien aan de opdrachtgever', 1, L],
          ['Overige onderdelen bouwen', 5],
          ['Koppelingen met andere systemen aansluiten', 3],
          ['Feedback op de tussenstand verwerken', 2],
        ],
      },
      {
        kind: 'testen', name: 'Testen', share: 14, milestone: 'Akkoord om live te gaan',
        why: 'Problemen zelf vinden, voordat gebruikers ze vinden.',
        done: 'De testlijst is doorlopen en er staan geen grote fouten meer open.',
        steps: [
          ['Testlijst maken: wat moet er allemaal werken?', 1],
          ['Zelf testen en fouten oplossen', 3],
          ['3 tot 5 echte gebruikers laten testen', 2],
          ['Laatste fouten oplossen', 2],
          ['Besluit nemen: gaan we live?', 0.5, L],
        ],
      },
      {
        kind: 'live', name: 'Live en overdragen', share: 12, milestone: 'Live',
        why: 'Een goede start voor gebruikers, en duidelijk wie het daarna beheert.',
        done: 'Gebruikers kunnen ermee werken en het beheer is overgedragen.',
        steps: [
          ['Livegang plannen en aankondigen', 1, L],
          ['Korte handleiding of instructievideo maken', 2],
          ['Live zetten', 1],
          ['Vragen en fouten opvangen in de eerste twee weken', 3],
          ['Beheer overdragen: wie doet wat na de livegang?', 1, L],
          ['Terugblik houden: wat ging goed, wat kan beter?', 0.5, L],
        ],
      },
    ],
    risks: [
      'Wachten op anderen (leverancier, IT, toegang) kost vaak de meeste tijd. Vraag dit in de eerste week al aan.',
      'Er komen onderweg altijd wensen bij. Zet ze op een lijst “later” in plaats van ze er direct bij te doen.',
      'Laat minstens elke twee weken iets zien aan de opdrachtgever.',
    ],
  },
  {
    key: 'dashboard', name: 'Dashboard of rapportage', icon: 'chart', example: 'bijv. ESG-rapportage, stuurinformatie',
    words: ['dashboard', 'rapportage', 'rapport', 'power bi', 'bi', 'esg', 'kpi', 'cijfers', 'stuurinformatie', 'analyse', 'datawarehouse'],
    hours: { klein: 40, middel: 120, groot: 240 },
    phases: [
      {
        kind: 'voorbereiden', name: 'Vragen ophalen', share: 15, milestone: 'Akkoord op vragen en cijfers',
        why: 'Eerst weten welke beslissing iemand met de cijfers moet nemen.',
        done: 'Er is een lijst met maximaal tien vragen die het dashboard moet beantwoorden.',
        steps: [
          ['Doel en gebruikers van het dashboard vastleggen', 1, L],
          ['Vragen ophalen: welke beslissing neem je hiermee?', 3],
          ['Per cijfer vastleggen wat het precies betekent', 2],
          ['Lijst met cijfers laten goedkeuren', 1, L],
        ],
      },
      {
        kind: 'ontwerp', name: 'Data verzamelen', share: 27, milestone: 'Data compleet en gecontroleerd',
        why: 'De meeste tijd zit bijna altijd in de data, niet in de grafieken.',
        done: 'Alle data is binnen, opgeschoond en klopt met een steekproef.',
        steps: [
          ['Lijst van databronnen maken en toegang aanvragen', 2, L],
          ['Data ophalen en samenvoegen', 4],
          ['Fouten en gaten in de data opsporen', 2],
          ['Data opschonen en afspraken vastleggen', 3],
        ],
      },
      {
        kind: 'bouwen', name: 'Dashboard bouwen', share: 33, milestone: 'Eerste versie klaar',
        why: 'Snel een eerste versie laten zien geeft betere feedback dan een lange wensenlijst.',
        done: 'Het dashboard beantwoordt de afgesproken vragen.',
        steps: [
          ['Schets maken van de indeling', 1],
          ['Eerste versie bouwen', 5],
          ['Eerste versie laten zien en feedback ophalen', 1, L],
          ['Feedback verwerken', 3],
        ],
      },
      {
        kind: 'testen', name: 'Cijfers controleren', share: 13, milestone: 'Cijfers akkoord',
        why: 'Eén fout cijfer en niemand vertrouwt het dashboard meer.',
        done: 'Een inhoudelijk collega heeft de cijfers nagerekend en akkoord gegeven.',
        steps: [
          ['Cijfers vergelijken met de bron', 3],
          ['Een inhoudelijk collega laten narekenen', 2],
          ['Verschillen oplossen', 2],
        ],
      },
      {
        kind: 'live', name: 'In gebruik nemen', share: 12, milestone: 'Dashboard in gebruik',
        why: 'Zorgen dat het echt gebruikt wordt en actueel blijft.',
        done: 'De gebruikers hebben toegang en het is duidelijk wie de data ververst.',
        steps: [
          ['Toegang regelen voor alle gebruikers', 1],
          ['Korte uitleg geven', 1, L],
          ['Afspreken wie de data ververst en hoe vaak', 1, L],
          ['Na een maand checken of het gebruikt wordt', 1, L],
        ],
      },
    ],
    risks: [
      'Toegang tot data duurt vaak langer dan gedacht. Vraag het in de eerste week aan.',
      'Leg vast wat elk cijfer betekent. Anders krijg je later discussie over “het juiste getal”.',
    ],
  },
  {
    key: 'proces', name: 'Werkwijze verbeteren of automatiseren', icon: 'refresh', example: 'bijv. servicekosten, facturen, aanvragen',
    words: ['proces', 'automatisering', 'automatiseren', 'workflow', 'werkwijze', 'verbeteren', 'afrekening', 'efficient', 'robot', 'digitaliseren', 'optimalisatie'],
    hours: { klein: 60, middel: 160, groot: 300 },
    phases: [
      {
        kind: 'voorbereiden', name: 'Huidige werkwijze bekijken', share: 18, milestone: 'Huidige werkwijze akkoord',
        why: 'Je kunt pas verbeteren als je weet hoe het nu écht gaat, inclusief de uitzonderingen.',
        done: 'De mensen die het werk doen herkennen de beschrijving en de grootste knelpunten.',
        steps: [
          ['Doel bepalen: wat moet er sneller, beter of goedkoper?', 1, L],
          ['Meekijken met 2 of 3 collega’s die dit werk doen', 3],
          ['Stappen en uitzonderingen uittekenen', 3],
          ['Meten hoeveel tijd het nu kost', 1],
          ['Knelpunten laten bevestigen door het team', 1, L],
        ],
      },
      {
        kind: 'ontwerp', name: 'Nieuwe werkwijze bedenken', share: 18, milestone: 'Nieuwe werkwijze goedgekeurd',
        why: 'Eerst vereenvoudigen, dan pas automatiseren.',
        done: 'De nieuwe stappen staan op papier en de afdeling is akkoord.',
        steps: [
          ['Bedenken welke stappen kunnen vervallen', 2],
          ['Nieuwe werkwijze uittekenen', 3],
          ['Regels en uitzonderingen vastleggen', 3],
          ['Laten goedkeuren door de afdeling', 1, L],
        ],
      },
      {
        kind: 'bouwen', name: 'Inrichten en bouwen', share: 38, milestone: 'Klaar om proef te draaien',
        why: 'Begin met de gevallen die het vaakst voorkomen. Uitzonderingen komen later.',
        done: 'De meest voorkomende gevallen lopen van begin tot eind goed.',
        steps: [
          ['Meest voorkomende geval als eerste inrichten', 5],
          ['Tussenstand laten zien aan de afdeling', 1, L],
          ['Overige gevallen toevoegen', 4],
          ['Controles inbouwen voor afwijkingen', 2],
        ],
      },
      {
        kind: 'testen', name: 'Proefdraaien', share: 14, milestone: 'Proef geslaagd',
        why: 'Oud en nieuw naast elkaar laten lopen, zodat verschillen opvallen.',
        done: 'De uitkomst is gelijk aan de oude werkwijze, of het verschil is verklaard.',
        steps: [
          ['Proef kiezen: welke groep, welke periode?', 1, L],
          ['Oude en nieuwe werkwijze naast elkaar draaien', 4],
          ['Verschillen uitzoeken en oplossen', 3],
        ],
      },
      {
        kind: 'live', name: 'Invoeren', share: 12, milestone: 'Nieuwe werkwijze in gebruik',
        why: 'Iedereen weet wat er verandert en bij wie ze terechtkunnen.',
        done: 'De oude werkwijze wordt niet meer gebruikt.',
        steps: [
          ['Uitleg geven aan iedereen die ermee werkt', 2, L],
          ['Werkinstructie schrijven', 2],
          ['Eerste weken vragen opvangen', 2],
          ['Opnieuw meten hoeveel tijd het kost', 1],
          ['Terugblik houden: wat ging goed, wat kan beter?', 0.5, L],
        ],
      },
    ],
    risks: [
      'De uitzonderingen kosten de meeste tijd. Vraag er in het begin expliciet naar.',
      'Betrek de mensen die het werk doen vanaf dag één. Zonder hen landt de nieuwe werkwijze niet.',
    ],
  },
  {
    key: 'leverancier', name: 'Systeem of leverancier kiezen', icon: 'users', example: 'bijv. nieuw pakket, contract, licenties',
    words: ['leverancier', 'aanbesteding', 'selectie', 'licentie', 'licenties', 'pakket', 'implementatie', 'aanschaf', 'inkoop', 'contract', 'offerte'],
    hours: { klein: 80, middel: 200, groot: 400 },
    phases: [
      {
        kind: 'voorbereiden', name: 'Eisen bepalen', share: 15, milestone: 'Eisen en budget akkoord',
        why: 'Zonder eigen eisenlijst bepaalt de leverancier wat je krijgt.',
        done: 'Er is een korte lijst met harde eisen en een budget.',
        steps: [
          ['Doel en budget afspreken met de opdrachtgever', 1, L],
          ['Eisen ophalen bij gebruikers, IT en privacy', 4],
          ['Eisen indelen: hard of liever wel', 2],
          ['Eisenlijst laten goedkeuren', 1, L],
        ],
      },
      {
        kind: 'ontwerp', name: 'Vergelijken en kiezen', share: 23, milestone: 'Leverancier gekozen',
        why: 'Met dezelfde punten vergelijken, zodat je de keuze kunt uitleggen.',
        done: 'Er is een onderbouwde keuze en de opdrachtgever is akkoord.',
        steps: [
          ['3 tot 5 leveranciers op een rij zetten', 2],
          ['Demo’s inplannen met steeds dezelfde vragen', 3],
          ['Referenties bellen', 1],
          ['Scores en kosten naast elkaar zetten', 2],
          ['Keuze voorleggen en besluit nemen', 1, L],
        ],
      },
      {
        kind: 'contract', name: 'Contract regelen', share: 12, milestone: 'Contract getekend',
        why: 'Afspraken over kosten, service en opzeggen vóór de start vastleggen.',
        done: 'Het contract en de verwerkersovereenkomst zijn getekend.',
        steps: [
          ['Offerte en voorwaarden laten controleren', 2, L],
          ['Verwerkersovereenkomst regelen (AVG)', 1, L],
          ['Contract laten tekenen', 1, L],
        ],
      },
      {
        kind: 'bouwen', name: 'Inrichten', share: 30, milestone: 'Systeem ingericht en getest',
        why: 'Zo dicht mogelijk bij de standaard blijven scheelt tijd en geld.',
        done: 'Het systeem werkt met jullie eigen gegevens.',
        steps: [
          ['Startoverleg met de leverancier', 1, L],
          ['Systeem inrichten', 4],
          ['Gegevens overzetten', 3],
          ['Testen met een kleine groep', 2],
        ],
      },
      {
        kind: 'live', name: 'Invoeren en opleiden', share: 20, milestone: 'In gebruik',
        why: 'Een systeem levert pas iets op als mensen ermee werken.',
        done: 'Iedereen heeft uitleg gehad en het oude systeem is uit.',
        steps: [
          ['Uitleg en training plannen', 1, L],
          ['Trainingen geven', 3],
          ['Overstappen op het nieuwe systeem', 1],
          ['Eerste weken vragen opvangen', 2],
          ['Oude systeem en licenties opzeggen', 1, L],
        ],
      },
    ],
    risks: [
      'Contracten en goedkeuringen liggen vaak weken stil. Plan akkoordmomenten vooraf in agenda’s.',
      'Let op de opzegtermijn van het huidige systeem.',
    ],
  },
  {
    key: 'overname', name: 'Overname of verhuizing van gegevens', icon: 'archive', example: 'bijv. nieuwe portefeuille, VvE’s, migratie',
    words: ['onboarding', 'portefeuille', 'migratie', 'overname', 'overdracht', 'verhuizing', 'vve', 'complex', 'dossiers', 'overzetten', 'opschonen', 'datakwaliteit', 'register'],
    hours: { klein: 60, middel: 120, groot: 280 },
    phases: [
      {
        kind: 'voorbereiden', name: 'In kaart brengen', share: 20, milestone: 'Overzicht compleet',
        why: 'Weten wat je krijgt, en vooral wat er ontbreekt.',
        done: 'Er is een complete lijst van alles wat overkomt, met een contactpersoon.',
        steps: [
          ['Afspraken met de overdragende partij vastleggen', 1, L],
          ['Lijst maken van alles wat overkomt', 3],
          ['Ontbrekende gegevens opvragen', 2],
          ['Volgorde en planning afspreken', 1, L],
        ],
      },
      {
        kind: 'ontwerp', name: 'Overzetten voorbereiden', share: 18, milestone: 'Proef met klein deel gelukt',
        why: 'Eerst oefenen met een klein deel, dan pas alles.',
        done: 'Een kleine groep is als proef goed overgezet.',
        steps: [
          ['Bepalen welk gegeven waar terechtkomt', 3],
          ['Gegevens opschonen', 3],
          ['Proef doen met een klein deel', 2],
        ],
      },
      {
        kind: 'bouwen', name: 'Overzetten', share: 35, milestone: 'Alles overgezet',
        why: 'In groepen werken, zodat een fout klein blijft.',
        done: 'Alles staat in het nieuwe systeem.',
        steps: [
          ['Eerste groep overzetten en controleren', 3],
          ['Overige groepen overzetten', 5],
          ['Documenten overzetten', 3],
        ],
      },
      {
        kind: 'testen', name: 'Controleren en informeren', share: 15, milestone: 'Betrokkenen geïnformeerd',
        why: 'Aantonen dat er niets kwijt is, en iedereen weet waar hij terechtkan.',
        done: 'De aantallen kloppen en alle betrokkenen hebben bericht gehad.',
        steps: [
          ['Aantallen en bedragen vergelijken met de bron', 3],
          ['Steekproef nemen van de inhoud', 2],
          ['Betrokkenen informeren', 2, L],
        ],
      },
      {
        kind: 'nazorg', name: 'Nazorg', share: 12, milestone: 'Overdracht afgerond',
        why: 'De eerste weken komen altijd nog losse eindjes boven.',
        done: 'Er zijn geen open vragen meer en het gewone team neemt het over.',
        steps: [
          ['Vragen en losse eindjes oplossen', 3],
          ['Overdragen aan het gewone team', 1, L],
          ['Terugblik houden: wat ging goed, wat kan beter?', 0.5, L],
        ],
      },
    ],
    risks: [
      'Gegevens zijn zelden compleet. Plan tijd om na te bellen.',
      'Spreek af wie vragen beantwoordt in de periode tussen oud en nieuw.',
    ],
  },
  {
    key: 'verkenning', name: 'Onderzoek of proef', icon: 'search', example: 'bijv. AI testen, haalbaarheid uitzoeken',
    words: ['pilot', 'proef', 'verkenning', 'onderzoek', 'experiment', 'haalbaarheid', 'ai', 'idee', 'innovatie', 'test', 'proof'],
    hours: { klein: 30, middel: 60, groot: 120 },
    phases: [
      {
        kind: 'voorbereiden', name: 'Vraag scherp maken', share: 15, milestone: 'Vraag en meetpunten akkoord',
        why: 'Vooraf afspreken wanneer iets een succes is. Achteraf lukt dat niet eerlijk.',
        done: 'De vraag staat in één zin en het is duidelijk wanneer het geslaagd is.',
        steps: [
          ['De vraag in één zin opschrijven', 1, L],
          ['Afspreken wanneer het geslaagd is', 1, L],
          ['Maximale tijd en kosten afspreken', 0.5, L],
        ],
      },
      {
        kind: 'ontwerp', name: 'Uitzoeken', share: 30, milestone: 'Opties op een rij',
        why: 'Kijken wat er al is, voordat je zelf iets maakt.',
        done: 'Er liggen 2 of 3 opties met voor- en nadelen.',
        steps: [
          ['Kijken hoe anderen dit doen', 3],
          ['Met 2 of 3 gebruikers of experts praten', 2],
          ['Opties vergelijken en er één kiezen', 2],
        ],
      },
      {
        kind: 'bouwen', name: 'Proef doen', share: 38, milestone: 'Proef afgerond',
        why: 'Klein beginnen: snel leren is belangrijker dan mooi.',
        done: 'De proef heeft gedraaid met echte gebruikers.',
        steps: [
          ['Kleine proef opzetten', 4],
          ['Proef draaien met een paar gebruikers', 3],
          ['Ervaringen en cijfers verzamelen', 2],
        ],
      },
      {
        kind: 'live', name: 'Advies geven', share: 17, milestone: 'Besluit genomen',
        why: 'Een duidelijk ja, nee of “ja, mits”. Stoppen is ook een goede uitkomst.',
        done: 'De opdrachtgever heeft besloten: doorgaan, aanpassen of stoppen.',
        steps: [
          ['Uitkomst vergelijken met de afspraken vooraf', 2],
          ['Advies van één pagina schrijven', 2],
          ['Advies bespreken en besluit nemen', 1, L],
        ],
      },
    ],
    risks: [
      'Zet een harde einddatum. Onderzoek gaat anders altijd door.',
      'Gebruik in een proef geen echte persoonsgegevens zonder akkoord van privacy.',
    ],
  },
  {
    key: 'algemeen', name: 'Iets anders', icon: 'folder', example: 'een aanpak die altijd werkt',
    words: [],
    hours: { klein: 40, middel: 100, groot: 200 },
    phases: [
      {
        kind: 'voorbereiden', name: 'Voorbereiden', share: 18, milestone: 'Akkoord op doel en aanpak',
        why: 'Eerst scherp krijgen wat je wilt bereiken en met wie.',
        done: 'De opdrachtgever is akkoord met doel, aanpak en planning.',
        steps: [
          ['Doel en gewenst resultaat op één A4 zetten', 2, L],
          ['Lijst maken van iedereen die nodig is', 1, L],
          ['Startoverleg houden', 1, L],
        ],
      },
      {
        kind: 'ontwerp', name: 'Uitwerken', share: 25, milestone: 'Uitwerking goedgekeurd',
        why: 'Van idee naar een concreet voorstel.',
        done: 'Het voorstel is goedgekeurd.',
        steps: [
          ['Informatie en wensen verzamelen', 3],
          ['Voorstel uitwerken', 3],
          ['Voorstel laten goedkeuren', 1, L],
        ],
      },
      {
        kind: 'bouwen', name: 'Uitvoeren', share: 40, milestone: 'Uitvoering klaar',
        why: 'Het echte werk, in kleine stappen.',
        done: 'Het resultaat ligt er en is gecontroleerd.',
        steps: [
          ['Belangrijkste onderdeel als eerste uitvoeren', 4],
          ['Tussenstand bespreken met de opdrachtgever', 1, L],
          ['Overige onderdelen uitvoeren', 4],
          ['Resultaat controleren', 2],
        ],
      },
      {
        kind: 'live', name: 'Afronden', share: 17, milestone: 'Opgeleverd',
        why: 'Netjes overdragen, zodat er geen losse eindjes blijven.',
        done: 'De opdrachtgever heeft het resultaat geaccepteerd.',
        steps: [
          ['Resultaat opleveren aan de opdrachtgever', 2, L],
          ['Overdragen: wie doet wat hierna?', 1, L],
          ['Terugblik houden: wat ging goed, wat kan beter?', 1, L],
        ],
      },
    ],
    risks: [
      'Spreek vaste momenten af waarop de opdrachtgever meekijkt.',
      'Schrijf besluiten op. Dat voorkomt discussie achteraf.',
    ],
  },
];

export const templateByKey = (key) => TEMPLATES.find((t) => t.key === key) || null;

const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Raadt het soort project op basis van naam en omschrijving. Geeft null als er niets herkend wordt. */
export function guessTemplate(name, description = '') {
  const score = (text, weight) => {
    const t = plain(text);
    const tokens = new Set(t.split(/[^a-z0-9]+/).filter(Boolean));
    return TEMPLATES.map((tpl) => tpl.words.reduce((n, w) => {
      if (tokens.has(w)) return n + 3 * weight; // heel woord
      if (w.length >= 3 && [...tokens].some((x) => x.endsWith(w))) return n + 2 * weight; // bewonersapp, beheertool
      return w.length >= 5 && t.includes(w) ? n + 2 * weight : n; // deel van een samengesteld woord, zoals huurdersportaal
    }, 0));
  };
  const a = score(name, 3);
  const b = score(description, 1);
  let best = null;
  let bestScore = 0;
  TEMPLATES.forEach((t, i) => { const s = a[i] + b[i]; if (s > bestScore) { best = t; bestScore = s; } });
  return best;
}

/** Soort fase herkennen aan de naam (voor projecten waarvan de fasen zelf zijn bedacht). */
export function phaseKind(name, index = 0, count = 1) {
  const n = plain(name);
  if (/nazorg|evaluat|terugblik/.test(n)) return 'nazorg';
  if (/contract/.test(n)) return 'contract';
  if (/test|validat|control|acceptat|proefdraai/.test(n)) return 'testen';
  if (/live|oplever|uitrol|invoer|implementat|overdra|gebruik|communicat|lancer|afrond/.test(n)) return 'live';
  if (/voorbereid|discovery|analyse|inventaris|start|verken|onderzoek|eisen|wensen|vragen/.test(n)) return 'voorbereiden';
  if (/ontwerp|design|model|uitwerk|concept|vergelijk|voorstel/.test(n)) return 'ontwerp';
  if (/bouw|ontwikkel|inricht|realis|uitvoer|migrat|opschon|maken|dashboard/.test(n)) return 'bouwen';
  if (index === 0) return 'voorbereiden';
  if (index === count - 1 && count > 1) return 'live';
  return 'bouwen';
}

const NAZORG = {
  kind: 'nazorg', why: 'De eerste weken komen altijd nog losse eindjes boven.', done: 'Er zijn geen open vragen meer en het beheer is overgedragen.',
  steps: [['Vragen en fouten opvangen', 3], ['Beheer overdragen: wie doet wat hierna?', 1, L], ['Terugblik houden: wat ging goed, wat kan beter?', 0.5, L]],
};

/** Voorbeeld-inhoud (uitleg, klaar-als, stappen) voor een fase van dit soort. */
export function phaseGuide(tpl, kind) {
  const find = (t) => t?.phases.find((ph) => ph.kind === kind);
  return find(tpl) || (kind === 'nazorg' ? NAZORG : null) || find(templateByKey('software')) || find(templateByKey('leverancier')) || find(templateByKey('algemeen'));
}
