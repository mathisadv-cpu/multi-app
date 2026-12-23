// Annonce un écran 8K aux services qui limitent la définition à la taille de l'écran ou du lecteur.
// Ne touche ni à la protection des vidéos (DRM, HDCP) ni aux codecs : ils gardent leurs vraies limites.
(() => {
  // __DOMAINS__ : domaines du service, remplacés par main.rs. Les cadres tiers (captchas, connexion) voient le vrai écran.
  const DOMAINS = __DOMAINS__;
  if (!DOMAINS.some((d) => location.hostname === d || location.hostname.endsWith(`.${d}`))) return;
  const WIDTH = 7680;
  const HEIGHT = 4320;
  if (screen.width >= WIDTH) return;
  // Un lecteur en plein écran compte alors 7680 pixels de large.
  const ratio = WIDTH / screen.width;
  const fake = (target, name, value) =>
    Object.defineProperty(target, name, { get: () => value, configurable: true, enumerable: true });
  for (const name of ["width", "availWidth"]) fake(Screen.prototype, name, WIDTH);
  for (const name of ["height", "availHeight"]) fake(Screen.prototype, name, HEIGHT);
  fake(window, "devicePixelRatio", Math.max(devicePixelRatio, ratio));
})();
