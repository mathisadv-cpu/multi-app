// Upscaler : dessine la vidéo agrandie et affinée par-dessus l'originale, qui reste intacte dessous.
// __UPSCALE__ : réglages, remplacés par main.rs, puis mis à jour par __multiappUpscale.
// Les vidéos protégées (DRM) sont illisibles pour la page : elles ne sont jamais traitées.
if (!window.__multiappUpscale) {
  let settings = __UPSCALE__;
  let canvas, upscaler, video, pixels, request;
  let failed = false;
  let slow = 0;
  let late = 0;
  let seen = 0;
  let last;

  const hide = () => canvas && (canvas.style.display = "none");
  function giveUp(reason) {
    console.warn("upscaler arrêté :", reason);
    failed = true;
    release();
  }
  function release() {
    if (video) {
      video.cancelVideoFrameCallback(request);
      sizes.unobserve(video);
    }
    video = null;
    hide();
  }

  // Vraie taille à l'écran, en pixels physiques (devicePixelRatio peut être simulé, voir screen.js).
  const sizes = new ResizeObserver(([entry]) => {
    const box = entry.devicePixelContentBoxSize[0];
    pixels = [box.inlineSize, box.blockSize];
    render(false);
  });

  function render(fresh) {
    if (!video || !pixels) return;
    const from = [video.videoWidth, video.videoHeight];
    const fit = Math.min(pixels[0] / from[0], pixels[1] / from[1]);
    // Au-delà des pixels de l'écran, rien ne se verrait : le facteur choisi est un maximum.
    const scale = Math.min(settings.factor, fit);
    if (!from[0] || video.mediaKeys || !(scale > 1.05) || document.fullscreenElement === video) return hide();
    const to = from.map((side) => Math.round(side * scale));
    if (Math.max(...to) > upscaler.gl.getParameter(upscaler.gl.MAX_TEXTURE_SIZE)) return hide();
    try {
      if (fresh || canvas.style.display === "none") upscaler.load(video);
      upscaler.draw(from, to, settings.sharp);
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

  function frame(now, { presentedFrames }) {
    // Trop d'images sautées pendant plusieurs secondes : la carte ne suit pas, on rend la main.
    if (last) late += presentedFrames - last - 1;
    last = presentedFrames;
    if (++seen >= 120) {
      slow = late > 40 && document.visibilityState === "visible" ? slow + 1 : 0;
      seen = late = 0;
      if (slow >= 3) return giveUp("carte graphique trop lente");
    }
    render(true);
    if (video) request = video.requestVideoFrameCallback(frame);
  }

  const area = (v) => v.offsetWidth * v.offsetHeight;
  function follow(next) {
    if (failed || settings.factor <= 1 || next === video || !(next instanceof HTMLVideoElement)) return;
    if (next.mediaKeys || next.offsetWidth < 240) return;
    // Un aperçu au survol ne prend pas la place de la vidéo regardée.
    if (video?.isConnected && !video.paused && area(video) >= area(next)) return;
    try {
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.style.cssText = "position:absolute;display:none;margin:0;padding:0;border:0;max-width:none;max-height:none;pointer-events:none;background:none";
        canvas.addEventListener("webglcontextlost", () => giveUp("carte graphique réinitialisée"));
        upscaler = createUpscaler(canvas);
        if (!upscaler) return giveUp("WebGL 2 absent");
      }
    } catch (error) {
      return giveUp(error);
    }
    release();
    video = next;
    pixels = last = null;
    seen = late = slow = 0;
    sizes.observe(video, { box: "device-pixel-content-box" });
    request = video.requestVideoFrameCallback(frame);
  }

  for (const event of ["playing", "timeupdate"]) document.addEventListener(event, ({ target }) => follow(target), true);
  window.__multiappUpscale = (next) => {
    settings = next;
    if (settings.factor <= 1) return release();
    render(true);
    // La plus grande vidéo prête, même en pause : l'effet se voit tout de suite.
    const ready = [...document.querySelectorAll("video")].filter((v) => v.readyState >= 2);
    follow(ready.sort((a, b) => area(b) - area(a))[0]);
  };
}
