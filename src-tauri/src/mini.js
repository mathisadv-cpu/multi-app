// Mini-lecteur : sur YouTube et Twitch, le lecteur remplit la petite fenêtre au lieu de la page.
// Les autres services ont déjà un lecteur plein cadre. MINI est remplacé par true ou false.
(() => {
  const players = {
    "www.youtube.com": "#movie_player",
    "www.twitch.tv": ".persistent-player",
  };
  const player = players[location.hostname];
  if (!player) return;
  const fill = "position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;transform:none!important;z-index:2147483000!important;background:#000!important;";
  const only = `html:has(${player} video)`;
  window.__multiappMini ??= new CSSStyleSheet();
  const sheet = window.__multiappMini;
  sheet.replaceSync(`
    ${only} { overflow: hidden !important; }
    ${only} ${player} { ${fill} }
    ${only} ${player} video { left: 0 !important; top: 0 !important; width: 100vw !important; height: 100vh !important; object-fit: contain !important; }
    ${only} :is(#masthead-container, #guide, tp-yt-app-drawer) { display: none !important; }`);
  const others = document.adoptedStyleSheets.filter((s) => s !== sheet);
  document.adoptedStyleSheets = MINI ? [...others, sheet] : others;
  dispatchEvent(new Event("resize"));
})();
