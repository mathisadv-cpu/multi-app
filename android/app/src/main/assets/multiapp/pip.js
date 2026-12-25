// Mini-lecteur : YouTube et d'autres quittent le plein écran quand la fenêtre rétrécit ou que le téléphone tourne.
// Tant que la vidéo est dans un coin, la page ne voit pas ces changements.
(() => {
  const tiny = () => document.fullscreenElement && Math.max(innerWidth, innerHeight) < 340;
  const hide = (event) => tiny() && event.stopImmediatePropagation();
  for (const name of ["resize", "orientationchange"]) addEventListener(name, hide, true);
  screen.orientation?.addEventListener("change", hide, true);
  window.visualViewport?.addEventListener("resize", hide, true);
  // La page garde donc la taille d'avant : la vidéo est ajustée ici.
  const style = new CSSStyleSheet();
  style.replaceSync(`@media (max-width: 340px) and (max-height: 340px) {
    :fullscreen video { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; transform: none !important; object-fit: contain !important; }
  }`);
  document.adoptedStyleSheets.push(style);
})();
