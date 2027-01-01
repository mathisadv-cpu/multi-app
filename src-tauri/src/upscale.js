// Dessine la vidéo améliorée (voir ui/upscaler.js) par-dessus l'originale, qui reste intacte dessous.
// __UPSCALE__ : réglages, remplacés par main.rs, puis mis à jour par __multiappUpscale :
//   factor : agrandissement maximal (1 : aucun) ; ai : millions de pixels que chaque taille de réseau, de la petite à la grande, peut traiter par seconde (0 : écartée) ;
//   content : pour quel genre de vidéo, "drawn" (dessin animé), "filmed" ou "auto" ; memory : s'aider des images précédentes ;
//   recall : ce que coûte cette mémoire, par rapport au réseau seul ;
//   sharp, clean : de 0 à 1 ; shrink : soigner la réduction des vidéos plus grandes que l'écran ;
//   fps : images par seconde visées ; times : ou multiplicateur (0 : pas d'images générées) ;
//   compact : calculer par petits morceaux, pour prendre moins de mémoire ;
//   refine : images générées par seconde que le réseau peut composer (0 : aucune).
// Les vidéos protégées (DRM) sont illisibles pour la page : elles ne sont jamais traitées.
if (!window.__multiappUpscale) {
  let settings = __UPSCALE__;
  let canvas, upscaler, video, pixels, request, ticking;
  let failed = false;
  let relief = 0; // la carte peine : 1, petit réseau, sans mémoire ni réseau pour les images générées ; 2, sans réseau ; 3, sans images générées
  let slow = 0;
  let late = 0;
  let seen = 0;
  let last;
  let gap = 0; // durée d'une image de la vidéo, en secondes
  let odd = 0;
  let stride; // durée entre les deux dernières images reçues
  let hdr = false;
  let clock; // heure à laquelle la vidéo serait à 0 s
  let drawn;
  let refresh = 0; // images par seconde de l'écran

  let moving = false; // les images intermédiaires de l'image actuelle sont prêtes

  const wantsMore = () => settings.fps > 0 || settings.times > 1;
  const active = () => settings.factor > 1 || settings.clean > 0 || settings.shrink || wantsMore();
  const hide = () => {
    if (canvas) canvas.style.display = "none";
    drawn = null;
    moving = false;
  };
  function giveUp(reason) {
    console.warn("upscaler arrêté :", reason);
    failed = true;
    release();
    dismiss();
  }
  /** Rend toute la mémoire de la carte. Vider les zones ne suffit pas : Windows en garde une partie tant que le moteur existe. */
  function dismiss() {
    hide();
    const old = upscaler;
    canvas?.remove();
    canvas = upscaler = null;
    old?.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  function launch() {
    if (upscaler) return true;
    const mine = (canvas = document.createElement("canvas"));
    canvas.style.cssText = "position:absolute;display:none;margin:0;padding:0;border:0;max-width:none;max-height:none;pointer-events:none;background:none";
    canvas.addEventListener("webglcontextlost", () => mine === canvas && giveUp("carte graphique réinitialisée"));
    try {
      upscaler = createUpscaler(canvas);
      if (!upscaler) giveUp("WebGL 2 absent");
    } catch (error) {
      giveUp(error);
    }
    return !failed;
  }
  function release() {
    if (video) {
      video.cancelVideoFrameCallback(request);
      sizes.unobserve(video);
    }
    cancelAnimationFrame(ticking);
    ticking = null;
    video = null;
    hide();
  }

  // Vraie taille à l'écran, en pixels physiques (devicePixelRatio peut être simulé, voir screen.js).
  const sizes = new ResizeObserver(([entry]) => {
    const box = entry.devicePixelContentBoxSize[0];
    pixels = [box.inlineSize, box.blockSize];
    render(false);
  });

  /** Images par seconde à afficher, ou 0 si la vidéo en a déjà assez. */
  function goal() {
    if (!gap || relief > 2) return 0;
    const wanted = Math.min(settings.times > 1 ? settings.times / gap : settings.fps, refresh || Infinity);
    return wanted * gap > 1.15 ? wanted : 0;
  }
  function scaleFor(from, fit) {
    // Au-delà des pixels de l'écran, rien ne se verrait : le facteur choisi est un maximum.
    if (fit > 1.05 && settings.factor > 1) return Math.min(settings.factor, fit);
    if (fit < 0.95 && settings.shrink) return fit;
    return settings.clean || goal() ? Math.min(fit, 1) : 0;
  }
  /** Plus grand réseau (1 à 3) qui tient dans le temps d'une image, ou 0. Au-delà du double, le petit prend la suite (voir prepare). */
  function strongest(from, scale, memory) {
    if (relief > 1) return 0;
    const first = (from[0] * from[1]) / 1e6;
    let more = memory ? first * (settings.recall - 1) : 0;
    for (let size = 2; scale / size > 1.15; size *= 2) more += first * size * size;
    // La carte peine : le petit réseau d'abord, avant de s'en passer.
    const speeds = relief ? settings.ai.slice(0, 1) : settings.ai;
    return speeds.findLastIndex((speed) => speed && first / speed + more / settings.ai[0] <= (gap || 1 / 30)) + 1;
  }

  /* Dessin animé ou vidéo filmée ? L'image seule trompe trop souvent : on lit le titre, la chaîne et les mots-clés. */
  const DRAWN = /(^|[^\p{L}])(anim[eé]s?|manga|amv|cartoons?|crunchyroll|creditless|vostfr|toonami|sh[oō]u?nen|isekai|looney tunes|simpsons?|naruto|one piece|dragon ball)(?!\p{L})|アニメ|ノンクレジット|애니/iu;
  let guess = "filmed";
  let looked = 0;
  function look(now) {
    if (settings.content !== "auto" || (looked && now - looked < 1000)) return;
    looked = now;
    let about;
    try {
      about = document.getElementById("movie_player")?.getPlayerResponse?.()?.videoDetails;
    } catch {}
    const tags = (about?.keywords ?? []).filter((word) => DRAWN.test(word)).length;
    guess = DRAWN.test(about ? `${about.title} ${about.author}` : document.title) || tags > 1 ? "drawn" : "filmed";
  }
  const kind = () => (settings.content === "auto" ? guess : settings.content);

  function render(fresh) {
    if (!video || !pixels || !upscaler) return;
    const from = [video.videoWidth, video.videoHeight];
    const fit = Math.min(pixels[0] / from[0], pixels[1] / from[1]);
    const scale = scaleFor(from, fit);
    if (!from[0] || !pixels[0] || hdr || video.mediaKeys || !scale || document.fullscreenElement === video) return hide();
    const to = from.map((side) => Math.round(side * scale));
    if (Math.max(...from, ...to) > upscaler.gl.getParameter(upscaler.gl.MAX_TEXTURE_SIZE)) return hide();
    const smooth = !video.paused && goal() > 0;
    const memory = settings.memory && relief < 1 && strongest(from, scale, true) > 0;
    const power = strongest(from, scale, memory);
    try {
      if (fresh || canvas.style.display === "none") upscaler.load(video);
      upscaler.prepare(from, to, {
        ai: power ? kind() : null,
        power,
        memory,
        sharp: settings.sharp,
        clean: settings.clean,
        compact: settings.compact,
        // Une vidéo déjà rapide bouge peu d'une image à l'autre : un suivi plus léger suffit.
        motion: !smooth ? 0 : gap > 0.025 ? 2 : 1,
      });
      drawn = null;
      moving = smooth;
      if (!smooth) upscaler.show();
    } catch (error) {
      return giveUp(error);
    }
    if (canvas.previousSibling !== video) video.after(canvas);
    const css = video.offsetWidth / pixels[0];
    const [w, h] = from.map((side) => side * fit * css);
    const place = {
      display: "block",
      left: `${video.offsetLeft + (video.offsetWidth - w) / 2}px`,
      top: `${video.offsetTop + (video.offsetHeight - h) / 2}px`,
      width: `${w}px`,
      height: `${h}px`,
    };
    for (const key in place) if (canvas.style[key] !== place[key]) canvas.style[key] = place[key];
  }

  /* Images générées : l'écran avance entre l'image précédente et l'actuelle, avec une image de retard */
  let ticked;
  const waits = []; // durées des derniers rafraîchissements de l'écran
  /** La médiane ignore les à-coups. La mesure ne s'arrête jamais : une page lente au chargement ferait croire à un écran lent. */
  function measure(now) {
    const wait = now - ticked;
    ticked = now;
    if (wait > 1 && wait < 50) waits.push(wait);
    if (waits.length < 30) return;
    refresh = 1000 / waits.sort((a, b) => a - b)[15];
    waits.length = 0;
  }
  function tick(now) {
    ticking = null;
    if (!video || !wantsMore()) return;
    measure(now);
    if (video.paused) return moving ? upscaler.show() : undefined;
    ticking = requestAnimationFrame(tick);
    if (!moving || !goal()) return;
    let time = ((now - clock) * video.playbackRate) / 1000;
    const wanted = goal();
    const free = wanted > refresh * 0.95; // l'écran est la limite : une image à chaque rafraîchissement
    if (!free && settings.times < 2) time = Math.floor(time * wanted) / wanted;
    let moment = Math.min(Math.max((time - last.mediaTime) / stride, 0), 1);
    if (!free && settings.times > 1) moment = Math.floor(moment * settings.times + 1e-6) / settings.times;
    if (moment === drawn) return;
    drawn = moment;
    upscaler.show(moment, relief < 1 && wanted <= settings.refine);
  }

  function frame(now, data) {
    const step = last ? data.mediaTime - last.mediaTime : 0;
    // Trop d'images sautées pendant plusieurs secondes : la carte ne suit pas, on l'allège.
    if (last) late += data.presentedFrames - last.presentedFrames - 1;
    if (++seen >= 120) {
      slow = late > 40 && document.visibilityState === "visible" ? slow + 1 : 0;
      seen = late = 0;
      if (slow >= 2) {
        slow = 0;
        console.warn("upscaler allégé :", ++relief);
        if (relief > 3) return giveUp("carte graphique trop lente");
      }
    }
    if (!last || last.width !== data.width) {
      const picture = new VideoFrame(video);
      hdr = ["pq", "hlg"].includes(picture.colorSpace.transfer);
      picture.close();
    }
    // Un saut dans la vidéo : les deux images n'ont plus rien à voir.
    if (step <= 0 || step > 0.25) upscaler?.reset();
    // Un écart isolé est une image sautée ; répété, c'est que la vidéo a changé de cadence.
    else if (!gap || Math.abs(step / gap - 1) < 0.4 || ++odd > 3) {
      gap = gap && !odd ? gap + (step - gap) * 0.1 : step;
      odd = 0;
    }
    // Les images arrivent un peu en avance ou en retard : une horloge lissée évite les à-coups.
    const start = now - (data.mediaTime * 1000) / video.playbackRate;
    clock = Math.abs(start - clock) < 80 ? clock + (start - clock) * 0.05 : start;
    last = data;
    stride = step > 0 ? step : gap;
    look(now);
    render(true);
    if (video && !ticking && wantsMore()) ticking = requestAnimationFrame(tick);
    if (video) request = video.requestVideoFrameCallback(frame);
  }

  const area = (v) => v.offsetWidth * v.offsetHeight;
  function follow(next) {
    if (failed || !active() || next === video || !(next instanceof HTMLVideoElement)) return;
    if (next.mediaKeys || next.offsetWidth < 240) return;
    // Un aperçu au survol ne prend pas la place de la vidéo regardée.
    if (video?.isConnected && !video.paused && area(video) >= area(next)) return;
    if (document.visibilityState !== "visible" || !launch()) return;
    release();
    video = next;
    pixels = last = null;
    // Un chargement difficile ne doit pas priver les vidéos suivantes.
    seen = late = slow = gap = odd = relief = looked = 0;
    sizes.observe(video, { box: "device-pixel-content-box" });
    request = video.requestVideoFrameCallback(frame);
  }

  for (const event of ["playing", "timeupdate"]) document.addEventListener(event, ({ target }) => follow(target), true);
  // Page masquée ou fenêtre réduite : rien à dessiner, la mémoire de la carte est rendue.
  document.addEventListener("visibilitychange", () => {
    if (!video) return;
    if (document.visibilityState === "visible") return launch() && render(true);
    dismiss();
  });
  document.addEventListener("pause", ({ target }) => target === video && render(true), true);
  window.__multiappUpscale = (next) => {
    settings = next;
    relief = 0;
    if (!active()) {
      release();
      return dismiss();
    }
    render(true);
    // La plus grande vidéo prête, même en pause : l'effet se voit tout de suite.
    const ready = [...document.querySelectorAll("video")].filter((v) => v.readyState >= 2);
    follow(ready.sort((a, b) => area(b) - area(a))[0]);
  };
}
