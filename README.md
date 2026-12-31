# Projectplanner

Projectplanner en urenregistratie voor ons team, in MVGM-stijl. De app staat op **GitHub Pages** en alle data (projecten, uren, activiteit) wordt als JSON opgeslagen in een **GitHub-repository**. Er is geen database nodig.

Iedereen logt in met zijn **eigen GitHub-account** via *Inloggen met GitHub* (aanbevolen), of met een persoonlijk token. Alles wat iemand opslaat, staat op naam van dat account.

## Wat zit erin?

| Onderdeel | Wat je ermee doet |
|---|---|
| **Wat moet er nu gebeuren?** | Bovenaan het dashboard: per project het belangrijkste advies in gewone taal, met een knop die het oplost. Zie *Slim plannen* hieronder. |
| **Dashboard** | Uren deze week (jij en het team), projecten die aandacht nodig hebben, live overzicht van wie nu waaraan werkt, uren per week per project, recente activiteit. |
| **Timer** | Start/stop per project, met fase, soort werk en een korte beschrijving. De timer loopt door als je de pagina sluit en is zichtbaar voor collega's. Vergeten te starten? Pas de start- en eindtijd aan bij het stoppen, of voeg uren handmatig toe. |
| **Taken** | Schiet je iets te binnen? Klik bovenin op **Taak** of druk ergens in de app op **T**, of typ het direct in *Mijn taken* op je dashboard. In één regel herkent de app de datum (`vandaag`, `morgen`, `vrijdag`, `volgende week`, `20-12`), het project (`#huurdersportaal` of `#001`), voor wie (`@gebruikersnaam`) en prioriteit (`!`). Op het dashboard zie je wat te laat is, wat vandaag moet en wat er deze week aankomt. Taken kun je toewijzen aan collega's (zij krijgen een melding), per project bekijken, afvinken met *Ongedaan maken*, en vanuit een taak direct de timer starten. Export als CSV. |
| **Mijn uren** | Met *Week invullen* zet je alle uren van een week in één tabel. Verder een weekoverzicht per dag, registraties bewerken, weekstaat afdrukken. Je kunt ook de week van een collega bekijken (alleen-lezen). |
| **Projecten** | Drie weergaven: kaarten, lijst en **kanbanbord**. Elk project opent met het **stappenplan** en een kort oordeel over hoe het ervoor staat. Onder *Cijfers*: burn-up-grafiek, fasering, mijlpalen, uren per persoon en soort werk. Filter op *Mijn projecten*. |
| **Overleg** | De centrale plek voor het wekelijkse teamoverleg, zie hieronder. |
| **Kanbanbord** | Kolommen *Idee → Gepland → Actief → On hold → Afgerond*. Sleep een kaart naar een andere kolom of plek (op een telefoon via het ⠿-greepje), of gebruik **⋮** op de kaart (*Verplaatsen naar*, *Omhoog*, *Omlaag*), ook met het toetsenbord. Elke kaart toont uren t.o.v. budget, deadline (rood als die verstreken is), open taken, notities, ongelezen chat en het team. Een statuswijziging komt in de activiteit, met *Ongedaan maken*. Kolommen in- en uitklappen, per kolom een project of idee toevoegen, en het bord afdrukken als statusoverzicht. De app onthoudt welke weergave je gebruikt. |
| **Notities** | Gedeelde notities per project: besluiten, afspraken, contactpersonen, actielijsten. Met eenvoudige opmaak (`# kop`, `- lijst`, `- [ ] taak` om af te vinken, `**vet**`, links, `@gebruikersnaam`). Vastpinnen, zoeken en afdrukken; vastgepinde notities komen ook in het projectrapport. Bewerken twee mensen tegelijk dezelfde notitie, dan waarschuwt de app en kun je samenvoegen. |
| **Chat** | Een chat per project. Berichten verschijnen binnen ±5 seconden bij collega's die de chat open hebben, `@gebruikersnaam` markeert een bericht voor die persoon. Ongelezen-tellers op het project en in het menu, en een melding als er een nieuw bericht binnenkomt terwijl je ergens anders in de app bent. Eigen berichten bewerken/verwijderen; gesprek exporteren als tekstbestand. |
| **Planning** | Tijdlijn (Gantt) van alle projecten en fasen, **drukte per persoon** voor de komende acht weken, werklast *gepland vs. gerealiseerd* per week en een vooruitblik op de komende 12 weken. |
| **Budget** | Een paar vragen beantwoorden en de app rekent uit hoeveel uren (en euro's) verstandig zijn, met de kans dat het genoeg is. Zie *Budget inschatten* hieronder. |
| **Activiteit** | Wie heeft wanneer wat gelogd, te filteren per persoon/project. Plus de echte **Git-historie**: elke wijziging is een commit op naam van het GitHub-account dat hem deed. |
| **Rapportages** | Per project, medewerker × project, weekstaat, soort werk, projectstatus en alle registraties. Exporteren als CSV (opent direct goed in Nederlandse Excel), kopiëren naar het klembord, of afdrukken/opslaan als PDF. |

---

## Slim plannen

Je hoeft geen projectmanager te zijn. De app maakt het plan, houdt het in de gaten en zegt wat er moet gebeuren.

**1. Nieuw project in drie stappen.** Klik op **Nieuw project**.
1. *Wat ga je doen?* Typ de naam. De app herkent het soort project (app, dashboard, werkwijze verbeteren, leverancier kiezen, overname, onderzoek) en kiest een aanpak die daarbij past. Je kunt ook een eerder project als voorbeeld nemen, met de uren die het echt kostte.
2. *Hoe groot en wanneer?* Kies klein, gemiddeld of groot, en wie er meewerken. De app rekent direct uit wanneer het klaar is. Heb je een harde einddatum die niet past, dan krijg je oplossingen die wel passen.
3. *Klopt het plan?* Fasen, stappen, datums, uren en namen staan al ingevuld. Haal weg wat niet past.

Zelf alles invullen kan nog steeds, met *Liever zelf invullen*.

**2. Bestaande projecten.** Open het project en klik op **Maak stappenplan**. Je eigen fasen, datums en uren blijven staan; er komen alleen stappen bij. Fasen die al voorbij zijn, staan alvast op *Is al klaar*.

**3. Bijhouden.** Vink stappen af zodra ze klaar zijn. Eén keer per week doe je de **Weekcheck** (dashboard): per project klik je aan wat af is en hoe het loopt. Dat kost ongeveer een minuut per project. Loopt iets vast, dan staat het meteen op de agenda van het overleg.

**4. Bijsturen.** Bij een advies staat altijd een knop. *Bekijk oplossingen* laat doorgerekende keuzes zien: meer uren per week, iemand erbij, minder doen, later klaar of meer budget. Bij elke keuze staat wanneer het klaar is, hoeveel uur per week het vraagt en hoe groot de kans is dat het lukt. De app markeert één voorstel en legt uit waarom. De app verschuift daarna alle open fasen, stappen en mijlpalen. Bedenk je je, klik dan direct daarna op *Ongedaan maken* in de melding. Met *Niet nu* verberg je een advies een week, alleen voor jezelf.

### Zo rekent de app

| Wat | Hoe |
|---|---|
| **Werk af** | Elke fase telt mee naar rato van zijn uren, en elke stap naar rato van zijn geschatte uren. Een afgeronde fase telt voor 100%. |
| **Verwacht totaal aan uren** | Kostte het werk dat af is meer uren dan gepland, dan geldt dat ook voor de rest. In het begin telt dit nog licht mee, vanaf 30% werk af volledig. |
| **Verwacht klaar** | Vandaag + werk dat nog open staat ÷ tempo van de laatste 4 weken. Schrijven jullie (bijna) geen uren, dan is het tempo gebaseerd op afgevinkte stappen. In de eerste twee weken doet de app nog geen voorspelling. |
| **Zonder stappenplan** | Dan kan de app alleen naar uren kijken: vandaag + resterend budget ÷ tempo. |
| **Nieuwe planning** | Uren ÷ uren per week van het team, plus één dag per fase voor akkoord, plus speling. Weekenden en feestdagen tellen niet mee. |
| **Vrije uren per persoon** | Uren per week × deel voor projecten (standaard 80%), min het werk dat al gepland staat. |
| **Leren van eerdere projecten** | Van elke afgeronde fase vergelijkt de app de geschreven uren met het budget, per soort fase. Dat telt eerst licht mee: vier fasen voor de helft, twaalf voor driekwart. Fasen waar bijna geen uren op staan tellen niet mee. |
| **Kans dat het lukt** | Het resterende werk is een kansverdeling, geen vast getal. Het tempo per week schommelt ook. Samen geeft dat de kans op een datum of budget. Voorstellen mikken op 80%. |
| **Iemand erbij** | De collega met de meeste vrije uren, voor hooguit de helft van die tijd (maximaal 16 uur per week). 20% gaat af voor inwerken. |

De uren per week, het deel voor projecten en de speling (standaard 15%) pas je aan onder *Instellingen*. De uren voor klein, gemiddeld en groot en alle voorbeeldstappen staan in `assets/js/templates.js`. Het zijn startwaarden, geen normen: pas ze aan jullie eigen ervaring aan.

## Budget inschatten

Onder **Budget** in het menu, of via *Reken het preciezer uit* bij een nieuw project.

1. Kies het soort project en hoe groot het is, en beantwoord vijf korte vragen: hoeveel partijen, hoeveel systemen, hoeveel gebruikers, hoe ervaren is het team, en hoe duidelijk is de vraag.
2. De app rekent de uren per fase uit. Weet je het beter, pas dan een fase aan of zet hem op *Zeker* of *Onzeker*.
3. Rechts staat het advies met drie niveaus: *Krap* (50% kans dat het genoeg is), *Veilig* (80%) en *Extra veilig* (90%). Onder *Zo komt de app hieraan* zie je elke stap van de berekening.
4. Staat het budget al vast? Vul het in en je ziet hoe groot de kans is dat het genoeg is.
5. Met een uurtarief en andere kosten (licenties, inhuur) krijg je ook een bedrag in euro's, excl. btw.

Daarna maak je er direct een project van, zet je het als budget bij een bestaand project, of kopieer je een kant-en-klaar voorstel voor de opdrachtgever. Bij een lopend project liggen de gemaakte uren vast en schat de app alleen wat er nog moet gebeuren.

**De rekenmethode.** Per fase een laagste, waarschijnlijke en hoogste waarde (driepuntsschatting, 15% eronder tot 60% erboven, breder als het werk nieuw of vaag is). Tegenvallers komen vaak samen, daarom rekent de app met samenhang tussen fasen (50%). De som is een scheve kansverdeling: uitloop komt vaker voor dan meeval. De factoren bij de vragen staan in `assets/js/estimate.js`. Het zijn vuistregels, pas ze aan als jullie ervaring anders is.

### Wat betekent de status?

**Status**: *Op schema*, *Loopt uit* (verwacht klaar meer dan een week na de deadline), *Budget raakt op* (verwacht totaal meer dan 10% boven het budget; zonder stappenplan: verbruik loopt >15 %-punt voor op de verstreken tijd), *Over budget*, *Deadline verstreken*, *Geen voortgang* (2 weken geen uren en geen stap afgevinkt).

---

## Het weekoverleg

Onder **Overleg** in het menu. Het idee: tijdens het overleg hoef je niet meer tussen pagina's te wisselen. Eén scherm leidt het team door de agenda, met alle informatie uit de planner erbij, en de notulen maakt de app zelf.

**Tijdens de week.** Iedereen kan agendapunten aandragen (met `#project` koppel je een punt aan een project). Actiepunten uit eerdere overleggen staan op het dashboard van de eigenaar, zoals gewone taken.

**Het overleg starten.** Klik op **Overleg starten**. Kies de voorzitter, de notulist en wie er aanwezig is. De projecten voor de ronde staan al aangevinkt, die aandacht nodig hebben bovenaan. De agenda-onderdelen en hun tijd pas je aan of laat je zoals ze staan; de app onthoudt ze voor volgende keer.

**De agenda** (links in beeld, met tijdbewaking per onderdeel):

| Onderdeel | Wat je ziet |
|---|---|
| Actiepunten vorige keer | Wat er is afgesproken en of het gedaan is. Afvinken kan direct. |
| Sinds vorig overleg | *Waar moeten we het over hebben?*: de app verdeelt de tijd van de projectenronde naar urgentie. Verder geschreven uren per project en per persoon, afgeronde taken, behaalde mijlpalen en wat er veranderd is. |
| Projectenronde | *Wat kunnen we doen?*: doorgerekende keuzes met einddatum, uren per week en kans dat het lukt. Kies er één, en de planning past zich aan, het besluit staat in de notulen en er komt een actiepunt om de opdrachtgever te informeren. *Vóór het volgende overleg*: wat moet er af, en past dat bij wie het doet? Verder per project: status en gezondheid, *wat er sinds vorige keer veranderd is* (bijv. "Op schema → Loopt uit"), uren, prognose, burn-up, fasen, open taken, aangedragen punten, en wat er vorige keer is besproken en besloten. De status wijzig je met één klik. |
| Vooruitblik | *Past het werk?*: heeft iemand te veel, dan stelt de app voor welke stap naar een collega of naar later kan. Verder deadlines, mijlpalen en nieuwe fasen van de komende vier weken, geplande uren per week tegenover de beschikbare tijd, per idee hoeveel werk het is en wanneer het past, en ideeën die op een besluit wachten (inplannen of parkeren). |
| Agendapunten & rondvraag | Elk aangedragen punt op een eigen scherm. Tijdens het overleg kun je nog punten toevoegen. |
| Afronden | Projecten waar iets speelt maar niets is afgesproken. Alle besluiten en actiepunten op een rij, wat nog niet besproken is, en de knop om af te ronden. |

Bij elk onderdeel staat rechts een vak voor **aantekeningen** (wordt automatisch opgeslagen), **besluiten** en **actiepunten** (in één regel: `Offerte opvragen @collega vrijdag`). Actiepunten worden gewone taken voor die collega. Typt iemand anders tegelijk in dezelfde aantekeningen, dan blijven beide aanvullingen bewaard. Wie de planner open heeft, ziet de aantekeningen binnen een paar seconden verschijnen.

**Sneltoetsen:** `←` en `→` vorige/volgende, `N` aantekening, `B` besluit, `A` actiepunt, `P` presentatiemodus (volledig scherm, groter lettertype, handig bij scherm delen in Teams), `Esc` terug.

**Afronden.** De notulen staan direct klaar: aanwezigen, per project de stand van zaken (vastgelegd bij de start, zodat ze later niet veranderen), aantekeningen, alle besluiten en de actielijst. Afdrukken, bewaren als pdf, of **kopiëren als tekst** om in Teams of Outlook te plakken. Niet-besproken agendapunten schuiven door naar volgende keer. Iets vergeten? Heropen het overleg, pas het aan en rond opnieuw af.

**Later terugvinden.** De **besluitenlijst** op de overlegpagina is doorzoekbaar en te filteren per project. Op elke projectpagina staat *Uit het overleg*, met wat er over dat project is besproken en besloten.

---

## Inloggen met GitHub instellen (eenmalig, ± 20 minuten, door een beheerder)

Hiermee klikt iedereen gewoon op **Inloggen met GitHub** en is hij automatisch zichzelf. Geen tokens maken, geen tokens delen, geen goedkeuring per persoon.

**Waarom één klein onderdeel buiten GitHub?** GitHub geeft een toegangstoken alleen af in ruil voor een geheim (*client secret*), en die ruil kan niet vanuit de browser. Daarom is er een minimaal *uitwisselpunt* nodig (`tools/oauth-worker.js`, ±80 regels). Het doet alleen die ruil, bewaart niets en accepteert alleen verzoeken vanaf jullie eigen app-adres. Het draait gratis op Cloudflare Workers.

### A. GitHub App aanmaken (eigenaar van de organisatie)
1. Ga naar **Organization settings → Developer settings → GitHub Apps → New GitHub App** (in MVGM-Innovation).
2. **GitHub App name**: bijv. *MVGM Projectplanner*. **Homepage URL**: het adres van de app.
3. **Callback URL**: exact het adres van de app, met `/` aan het eind, bijv. `https://mvgm-innovation.github.io/Projectdashboard/`.
4. Laat **Expire user authorization tokens** aan. Zet *Request user authorization during installation* en *Enable Device Flow* uit.
5. **Webhook**: vink *Active* uit.
6. **Permissions → Repository permissions → Contents: Read and write**. Verder niets.
7. **Where can this GitHub App be installed?** → *Only on this account*. Klik **Create GitHub App**.
8. Noteer de **Client ID**. Klik **Generate a new client secret** en kopieer het (wordt maar één keer getoond).
9. Klik links op **Install App** → MVGM-Innovation → **Only select repositories** → kies de repository met de data (bijv. *Projectdashboard*).

### B. Uitwisselpunt plaatsen (Cloudflare Worker, gratis)
1. Log in op <https://dash.cloudflare.com> (bij voorkeur met een account van IT).
2. **Workers & Pages → Create → Worker**, naam bijv. `projectplanner-login`, **Deploy**.
3. **Edit code**: vervang alles door de inhoud van `tools/oauth-worker.js` en klik **Deploy**.
4. **Settings → Variables and Secrets**, voeg toe:
   - `GITHUB_CLIENT_ID` = de Client ID (type *Text*)
   - `GITHUB_CLIENT_SECRET` = het client secret (type **Secret**)
   - `ALLOWED_ORIGIN` = `https://mvgm-innovation.github.io` (alleen het domein, zonder pad)
5. Noteer het adres van de worker, bijv. `https://projectplanner-login.<account>.workers.dev`.

> Liever Azure (Functions) of een ander platform? De logica in `tools/oauth-worker.js` is standaard JavaScript en makkelijk over te zetten. Voeg dan het adres toe aan `connect-src` in de beveiligingsregels bovenin `index.html`.

### C. App koppelen
Vul in `config.js` in:
```js
oauth: {
  clientId: 'Iv23li…',                                              // stap A8
  exchangeUrl: 'https://projectplanner-login.<account>.workers.dev', // stap B5
},
```
Klaar. Op het inlogscherm staat nu **Inloggen met GitHub**. De eerste keer vraagt GitHub iedereen één keer om de app toestemming te geven.

**Wat krijgt de app dan precies?** Een toegangstoken van jouw eigen account dat alleen werkt voor de repositories waar de GitHub App op staat, met alleen de rechten die zowel jij als de app hebben. Het verloopt na 8 uur en wordt dan automatisch (onzichtbaar) vernieuwd.

---

## Installatie (± 10 minuten, eenmalig)

1. **Bestanden in de repository zetten.** Upload de inhoud van deze map naar de hoofdmap (root) van de repository, branch `main`. Via de website: *Add file → Upload files*, sleep alle bestanden en mappen erin, *Commit changes*.
2. **GitHub Pages aanzetten.** Ga naar *Settings → Pages*. Kies bij *Source* **Deploy from a branch**, branch **main**, map **/ (root)**, en klik *Save*. Na ongeveer een minuut staat de app op `https://<organisatie>.github.io/<repository>/`.
3. **Inloggen met GitHub instellen** (aanbevolen, zie hierboven), **of** laat ieder teamlid een **persoonlijk token** maken:
   1. Open <https://github.com/settings/personal-access-tokens/new> (*Fine-grained token*).
   2. Naam: *Projectplanner*, kies een vervaldatum.
   3. **Resource owner**: de organisatie of het account waar de repository onder valt.
   4. **Repository access**: *Only select repositories* → kies de repository.
   5. **Permissions → Repository permissions → Contents**: **Read and write**.
   6. *Generate token* en kopieer het.
   > Staat je organisatie fine-grained tokens niet toe? Gebruik dan een *classic* token met de scope `repo`, of vraag een beheerder om fine-grained tokens toe te staan (*Organization settings → Personal access tokens*).
4. **Inloggen.** Open de app, plak je token en klik *Inloggen*. De repository wordt automatisch herkend uit het adres.
5. **Opslag aanmaken.** De eerste keer vraagt de app om de opslag aan te maken. Dit maakt een aparte branch `planner-data` aan. Dit hoeft maar één keer, door één persoon.

### Bijwerken naar een nieuwe versie
Upload alle bestanden opnieuw naar de hoofdmap van de repository (*Add file → Upload files*). Heb je `config.js` aangepast? Sla dat bestand dan over. Je projecten, uren en taken staan op een aparte branch en veranderen niet. Ververs daarna de pagina met Ctrl+F5.

### Lukt inloggen of opslaan niet?
Klik op het inlogscherm op **Eerst testen wat dit token mag**, of in de app op *Instellingen → Verbinding & rechten controleren*. De app controleert stap voor stap: token, toegang tot de repository, je eigen rechten, de data-branch en of het token mag schrijven (met een test die niets zichtbaars wijzigt). Je ziet direct **wat je nu kunt** (bekijken, opslaan, opslag aanmaken) en per probleem wat je moet doen. Moet een beheerder iets regelen, dan kun je een kant-en-klaar bericht voor die beheerder kopiëren.

Heeft je token (nog) geen schrijfrechten, dan werkt de app in **alleen-lezen**: je kunt alles bekijken, en een balk bovenin legt uit hoe je verder komt.

### Teamleden toevoegen
Geef collega's **Write**-toegang tot de repository (*Settings → Collaborators and teams*). Daarna loggen ze in met *Inloggen met GitHub* (of maken ze hun eigen token, stap 3).

### Mijn collega is ingelogd als mij — hoe kan dat?
De app weet wie je bent aan de hand van het GitHub-account achter de inlog. Iemand werkt dus onder jouw naam als hij **jouw token** gebruikt, of als hij op een computer/browser werkt waar **jij nog ingelogd** bent. Oplossing:
- Gebruik *Inloggen met GitHub*: iedereen logt in met zijn eigen account en er zijn geen tokens om te delen.
- Deel nooit je token. Heb je dat wel gedaan? Trek het in via <https://github.com/settings/personal-access-tokens> en maak een nieuw.
- Op een gedeelde computer: klik rechtsboven op je naam → **Wissel van account** (GitHub laat dan de accountkiezer zien), of **Uitloggen**. Log ook uit op github.com als iemand anders de computer gaat gebruiken.
- Rechtsboven staat altijd wie er is ingelogd, en na het inloggen toont de app *Ingelogd als …*. Hun naam en avatar komen automatisch van GitHub; de weergavenaam kun je aanpassen onder *Instellingen → Teamleden*.

### Eerst rondkijken?
Klik op het inlogscherm op **Bekijk de demo**. Je krijgt dan fictieve voorbeelddata die alleen in je eigen browser staat. Niets gaat naar GitHub.

---

## Privé data (aanbevolen)

Uren en beschrijvingen zijn interne informatie. Twee manieren om ze privé te houden:

- **Privé-repository met Pages** (vereist GitHub Team/Enterprise voor organisaties). Zet alles in één privé-repository. Let op: de Pages-site zelf is dan meestal wel openbaar, maar daar staat alleen de app. De data is alleen bereikbaar met een token dat toegang heeft.
- **App openbaar, data privé** (werkt ook gratis). Zet de app in een openbare repository met Pages, en maak een tweede, **privé**-repository voor de data (mag leeg zijn, met alleen een README). Vul in `config.js` in:
  ```js
  dataRepo: 'organisatie/projectplanner-data',
  ```
  De tokens van teamleden krijgen dan toegang tot de privé-repository.

De app waarschuwt als de data in een openbare repository staat.

---

## Hoe werkt de opslag?

```
branch planner-data
├── data/projects.json            projecten, fasen, mijlpalen, budgetten, budgetschattingen, weekchecks, volgorde op het bord
├── data/settings.json            teamnaam, soorten werk, uren per week
├── data/team.json                teamleden en weergavenamen
├── data/live.json                lopende timers (wie werkt nu waaraan)
├── data/tasks.json               taken en stappen van het stappenplan (actiepunten uit het overleg zijn taken met een verwijzing naar het overleg)
├── data/agenda.json              aangedragen agendapunten voor het overleg
├── data/meetings/<overleg>.json  per overleg: aanwezigen, momentopname, aantekeningen, besluiten
├── data/notes/<project>.json     notities per project
├── data/chat/<project>/2026-12.json   chatberichten per project, één bestand per maand
├── data/entries/2026-12.json     urenregistraties, één bestand per maand
└── data/activity/2026-12.json    activiteitenlog, één bestand per maand
```

- Elke wijziging in de app is **precies één commit**, op naam van wie hem deed, met een leesbare boodschap (bijv. `⏱️ 1u 30m op Huurdersportaal: Koppeling met ERP getest`). De historie van de branch is je audit-trail.
- De data staat op een **aparte branch**, dus GitHub Pages wordt niet opnieuw gebouwd bij elke urenregistratie.
- **Tegelijk werken**: slaan twee mensen tegelijk iets op, dan voegt de app de wijzigingen automatisch samen (de tweede wijziging wordt opnieuw toegepast op de nieuwste versie). Er gaat niets verloren.
- De app haalt elke 30 seconden wijzigingen van collega's op (instelbaar), en direct als je terugkeert naar het tabblad. Staat een projectchat open, dan elke 5 seconden; een controle zonder wijzigingen kost geen API-tegoed. Alleen veranderde bestanden worden gedownload.
- Ook chatberichten en notities zijn commits. De chat is daarmee bedoeld voor overleg binnen het project, niet als vervanging van Teams voor snelle één-op-één-gesprekken.
- Een volledige back-up (JSON) download je via *Instellingen*. Herstellen kan altijd via de Git-historie.

## Veiligheid

In de app staat onder *Instellingen → Beveiliging* een actueel overzicht van wat afgeschermd is en waar je op moet letten.

**Wat kunnen mensen van buitenaf?**
- De app-pagina openen: ze zien het inlogscherm en kunnen de demo met fictieve data bekijken. In de app-bestanden zelf staat geen echte data.
- Zonder token met toegang tot de repository kunnen ze **niets lezen en niets wijzigen** in de planner, mits de data in een **privé**-repository staat. Staat de data in een openbare repository, dan kan iedereen de data-branch lezen via github.com (maar niet wijzigen).
- Wijzigen kan alleen met een persoonlijk token van een GitHub-account met schrijfrechten. Elke wijziging is een commit op naam.

**Ingebouwde beveiliging**
- Strikte *Content Security Policy*: de app laadt alleen eigen scripts, voert ingevoerde tekst nooit als code uit, en kan uitsluitend met `api.github.com` communiceren.
- Kan niet in een frame van een andere site worden geladen; vraagt zoekmachines de pagina niet te indexeren; stuurt geen referrer mee.
- Lettertypes en alle code staan lokaal: er worden geen externe diensten aangeroepen.

**Aandachtspunten**
- Je token wordt alleen in je eigen browser bewaard en gaat uitsluitend naar `api.github.com`.
- Gebruik een **fine-grained token** met alleen toegang tot deze ene repository en alleen *Contents: Read and write*. Zet een vervaldatum.
- Alle GitHub Pages-sites van dezelfde organisatie delen hetzelfde domein (`organisatie.github.io`) en daarmee de browseropslag. Laat alleen vertrouwde collega's Pages-sites publiceren in de organisatie, of geef de app een eigen (sub)domein.
- Op een gedeelde computer: zet *Ingelogd blijven* uit (of kies in *Instellingen → Beveiliging* "Alleen voor dit tabblad bewaren"). Dan verdwijnen het token en de lokale kopie van de data zodra je het tabblad sluit.
- Met GitHub Enterprise Cloud kun je de Pages-site privé publiceren, zodat alleen mensen met toegang tot de repository de app-pagina kunnen openen.
- *Uitloggen* wist het token en de lokale kopie van de data uit de browser.
- Je kunt alleen je eigen uren aanpassen of verwijderen; projecten kan iedereen met schrijfrechten beheren.

## Aanpassen

- **`config.js`**: naam van de app, organisatie, data-repository, branch, logo en ververstijd.
- **Logo**: zet het officiële logo (bij voorkeur de witte variant, SVG of PNG) in `assets/img/` en vul `logo: 'assets/img/jouw-logo.svg'` in. Zonder logo toont de app een tekstlogo.
- **Kleuren en lettertypes**: bovenaan `assets/css/app.css` (CSS-variabelen). De lettertypes (Open Sans en Roboto Slab, SIL Open Font License) staan lokaal in `assets/fonts/`, dus er worden geen externe lettertype-diensten aangeroepen.
- **Soorten werk, teamnaam, uren per week**: in de app onder *Instellingen*.

## Problemen oplossen

| Melding | Oplossing |
|---|---|
| *Token ongeldig of verlopen* | Maak een nieuw token (stap 3) en log opnieuw in. |
| *Repository niet gevonden* | Controleer de schrijfwijze `organisatie/repository` en of het token toegang heeft tot die repository. |
| *Geen schrijfrechten* | Het token moet *Contents: Read and write* hebben, en jij Write-toegang tot de repository. |
| *De repository is nog leeg* | Zet eerst de app-bestanden in de repository (stap 1). |
| *GitHub-limiet bereikt* | Wacht een paar minuten; de limiet is 5.000 verzoeken per uur per persoon en wordt normaal nooit gehaald. |
| Wijzigingen van collega's komen niet door | Klik rechtsboven op de synchronisatie-indicator om direct te verversen. |

## Techniek

Pure HTML, CSS en JavaScript (ES-modules), zonder build-stap en zonder externe afhankelijkheden. Grafieken zijn eigen SVG. Werkt in alle moderne browsers (Edge, Chrome, Firefox, Safari).

```
index.html              app-shell
config.js               instellingen voor beheerders
assets/css/app.css      opmaak (huisstijl, responsief, print)
assets/js/main.js       opstarten, routering, layout
assets/js/store.js      staat en synchronisatie
assets/js/backend-github.js   opslag via GitHub API (commits, conflicten)
assets/js/backend-local.js    demo-opslag in de browser
assets/js/ops.js        alle wijzigingen (één commit per actie)
assets/js/stats.js      voortgang, prognoses en aggregaties
assets/js/templates.js  voorbeeldaanpak per soort project (fasen, stappen, uren)
assets/js/plan.js       rekenwerk: planning maken, herplannen, drukte per persoon
assets/js/estimate.js   budgetmodule: kansrekening, vragen en factoren
assets/js/scenarios.js  keuzes doorrekenen, werk verdelen, tijdverdeling in het overleg
assets/js/calendar.js   werkdagen en Nederlandse feestdagen
assets/js/advice.js     de regels achter het advies
assets/js/timer.js      timer en urenformulieren
assets/js/charts.js     grafieken
assets/js/export.js     CSV, kopiëren, afdrukken/PDF, back-up
assets/js/views/*.js    de schermen (o.a. tasks.js voor taken, collab.js voor notities en chat, board.js voor het kanbanbord, meeting.js voor het overleg, wizard.js voor een nieuw project, steps.js voor het stappenplan, advice.js voor adviezen, solutions.js voor de doorgerekende keuzes, budget.js voor de budgetmodule, weekcheck.js, weekgrid.js)
assets/js/auth-oauth.js "Inloggen met GitHub" (state + PKCE, token verversen)
tools/oauth-worker.js   uitwisselpunt voor Inloggen met GitHub (Cloudflare Worker)
```

Lokaal testen: `python3 -m http.server` in deze map en open <http://localhost:8000> (de demo werkt direct; inloggen met een token ook).
