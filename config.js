/*
 * Configuratie van de Projectplanner.
 * Pas dit bestand aan in GitHub (potloodje rechtsboven) — de wijziging staat na ±1 minuut live.
 */
window.PLANNER_CONFIG = {
  // Naam bovenaan de app en op rapportages
  appName: 'Projectplanner',
  orgName: 'MVGM',

  // Waar de data staat. Leeg laten = dezelfde repository als deze GitHub Pages-site
  // (wordt automatisch afgeleid uit het adres, bijv. https://jouw-org.github.io/projectplanner/).
  // Tip: wil je de app openbaar hosten maar de uren privé houden? Zet hier een privé-repository,
  // bijvoorbeeld: dataRepo: 'mvgm-team/projectplanner-data'
  dataRepo: '',

  // Branch waarin de data wordt opgeslagen (wordt automatisch aangemaakt)
  dataBranch: 'planner-data',

  // Optioneel: pad naar het officiële logo (SVG of PNG, liefst witte variant voor de donkere zijbalk).
  // Leeg = tekstlogo.
  logo: '',

  // Hoe vaak (seconden) de app controleert op wijzigingen van collega's
  pollSeconds: 30,

  // "Inloggen met GitHub" (aanbevolen): iedereen logt in met zijn eigen GitHub-account, zonder tokens te maken.
  // Eenmalig instellen door een beheerder — zie README, kopje "Inloggen met GitHub instellen".
  // Leeg laten = inloggen met een persoonlijk token.
  oauth: {
    clientId: '',      // Client ID van de GitHub App, bijv. 'Iv23liAbCdEf123456'
    exchangeUrl: '',   // Adres van het uitwisselpunt, bijv. 'https://projectplanner-login.mvgm.workers.dev'
  },
};
