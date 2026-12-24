// Égaliseur et volume équilibré. __SOUND__ : réglages, remplacés par main.rs, puis mis à jour par __multiappSound.
// Tant que tout est à zéro, le son du site n'est pas touché. Les vidéos protégées (DRM) ne le sont jamais.
(() => {
  if (window.__multiappSound) return;
  let sound = __SOUND__;
  let context;
  const chains = new Map();
  const waiting = new Set();
  const flat = () => !sound.bass && !sound.voice && !sound.treble && !sound.level;
  // Une source d'un autre domaine sans CORS deviendrait muette.
  const usable = (media) =>
    !media.mediaKeys && (media.srcObject || media.currentSrc.startsWith("blob:") || media.crossOrigin !== null);

  function tune(chain) {
    const at = context.currentTime;
    for (const name of ["bass", "voice", "treble"]) chain[name].gain.setTargetAtTime(sound[name], at, 0.03);
    // Baisse l'ensemble de la moitié du renfort ; le limiteur retient les rares crêtes qui satureraient.
    const boost = Math.max(0, sound.bass, sound.voice, sound.treble);
    chain.room.gain.setTargetAtTime(10 ** (-boost / 40), at, 0.03);
    const route = flat() ? "direct" : sound.level ? "level" : "limit";
    if (chain.route === route) return;
    chain.route = route;
    chain.treble.disconnect();
    chain.treble.connect({ direct: context.destination, level: chain.leveler, limit: chain.limiter }[route]);
  }

  async function attach(media) {
    if (flat() || chains.has(media) || waiting.has(media) || !usable(media)) return;
    waiting.add(media);
    try {
      context ??= new AudioContext();
      // Contexte encore bloqué : brancher la vidéo la rendrait muette. On retente à la prochaine lecture.
      await Promise.race([context.resume(), new Promise((done) => setTimeout(done, 500))]);
      if (context.state !== "running" || !usable(media)) return;
      const source = context.createMediaElementSource(media);
      const filter = (type, frequency, Q) => new BiquadFilterNode(context, { type, frequency, Q });
      const chain = {
        room: new GainNode(context),
        bass: filter("lowshelf", 110),
        voice: filter("peaking", 2600, 0.7),
        treble: filter("highshelf", 8000),
        leveler: new DynamicsCompressorNode(context, { threshold: -30, knee: 24, ratio: 5, attack: 0.008, release: 0.3 }),
        limiter: new DynamicsCompressorNode(context, { threshold: -2, knee: 0, ratio: 20, attack: 0.002, release: 0.12 }),
      };
      source.connect(chain.room).connect(chain.bass).connect(chain.voice).connect(chain.treble);
      chain.leveler.connect(chain.limiter).connect(context.destination);
      chains.set(media, chain);
      tune(chain);
    } catch {
      // Le site traite déjà le son de cette vidéo : on la laisse telle quelle.
    } finally {
      waiting.delete(media);
    }
  }

  const isMedia = (target) => target instanceof HTMLMediaElement;
  document.addEventListener("playing", ({ target }) => {
    if (!isMedia(target)) return;
    if (chains.has(target)) context.resume();
    else attach(target);
  }, true);
  // Sans lecture en cours, le traitement s'arrête pour ne rien consommer.
  document.addEventListener("pause", () => {
    for (const media of chains.keys()) {
      if (!media.isConnected && media.paused) chains.delete(media);
      else if (!media.paused) return;
    }
    context?.suspend();
  }, true);

  window.__multiappSound = (next) => {
    sound = next;
    for (const chain of chains.values()) tune(chain);
    for (const media of document.querySelectorAll("video, audio")) if (!media.paused) attach(media);
  };
})();
