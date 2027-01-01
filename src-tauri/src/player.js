// Regarder à plusieurs : dit à l'app où en est la vidéo de la page, et la cale sur celle des autres.
// L'app interroge __multiappPlayer (voir player.rs) ; la page, elle, ne peut rien demander à l'app.
// Installé dans tous les cadres : certains lecteurs sont dans une iframe, qui passe par la page principale.
(() => {
  if (window.__multiappPlayer) return;
  const top = window === window.top;
  let input = -1e9; // dernier geste de la personne dans la page
  let told = -1e9; // dernier ordre venu de l'app
  let acts = 0; // gestes qui ont changé la lecture
  let steady = 0; // depuis quand la vidéo joue sans accroc
  let frame; // ce qu'a dit le cadre qui contient le lecteur

  const area = (v) => v.offsetWidth * v.offsetHeight;
  const find = () => [...document.querySelectorAll("video")].filter((v) => v.readyState && v.offsetWidth > 200).sort((a, b) => area(b) - area(a))[0];
  const attempt = (action) => {
    try {
      return action();
    } catch {}
  };
  // Netflix plante si on déplace la vidéo sans passer par son lecteur.
  const netflix = () => attempt(() => {
    const player = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
    const id = player.getAllPlayerSessionIds().find((name) => name.includes("watch"));
    return player.getVideoPlayerBySessionId(id);
  });
  const disney = () => attempt(() => {
    const player = document.querySelector("disney-web-player")?.mediaPlayer;
    return typeof player?.seek === "function" ? player : null;
  });
  function seek(video, time) {
    if (/(^|\.)netflix\.com$/.test(location.hostname)) return netflix()?.seek(Math.round(time * 1000));
    const player = /(^|\.)disneyplus\.com$/.test(location.hostname) && disney();
    if (player) return player.seek(Math.round((player.timeline?.info?.playheadPositionMs ?? video.currentTime * 1000) + (time - video.currentTime) * 1000));
    video.currentTime = time;
  }
  function look() {
    const video = find();
    if (!video) return null;
    return {
      time: video.currentTime,
      paused: video.paused,
      rate: video.defaultPlaybackRate === 1 && Math.abs(video.playbackRate - 1) < 0.06 ? 1 : video.playbackRate,
      live: !isFinite(video.duration),
      ready: video.readyState > 2 && !video.seeking,
      ended: video.ended,
      ad: !!document.querySelector(".ad-showing"),
      size: area(video),
    };
  }
  function apply(order) {
    const video = find();
    if (!video) return;
    told = performance.now();
    if (order.time != null) seek(video, order.time);
    if (order.rate && video.playbackRate !== order.rate) video.playbackRate = order.rate;
    if (order.paused && !video.paused) video.pause();
    if (order.paused === false && video.paused) video.play().catch(() => {});
  }

  const gesture = ({ isTrusted }) => isTrusted && (input = performance.now());
  for (const event of ["pointerdown", "pointerup", "keydown"]) addEventListener(event, gesture, true);
  const report = () => !top && window.top.postMessage({ multiapp: "player", video: look(), acts }, "*");
  function changed({ type, target }) {
    if (!(target instanceof HTMLVideoElement) || target !== find()) return;
    const now = performance.now();
    const calm = steady && now - steady > 3000; // une pause en pleine lecture, sans geste vu : touche du clavier multimédia
    if (type === "pause" || type === "waiting" || type === "seeking") steady = 0;
    if (type === "playing") steady = now;
    if (!target.ended && type !== "waiting" && type !== "playing") {
      // Un geste compte même juste après un ordre de l'app ; sans geste, c'est l'ordre qui a agi.
      const asked = now - input < 2000 && input > told;
      if (asked || (now - told > 1500 && type === "pause" && calm && document.visibilityState === "visible")) acts++;
    }
    report();
  }
  for (const event of ["play", "pause", "seeking", "ratechange", "playing", "waiting"]) document.addEventListener(event, changed, true);

  if (!top) {
    addEventListener("message", ({ source, data }) => source === window.top && data?.multiapp === "order" && apply(data.order));
    setInterval(() => find() && report(), 1000);
    Object.defineProperty(window, "__multiappPlayer", { value: true });
    return;
  }
  addEventListener("message", ({ source, data }) => {
    if (data?.multiapp !== "player" || source === window) return;
    if (frame && frame.source === source && data.acts > frame.acts) acts++;
    if (data.video || frame?.source === source) frame = { source, video: data.video, acts: data.acts, at: performance.now() };
  });
  Object.defineProperty(window, "__multiappPlayer", {
    value: {
      state() {
        const own = look();
        const other = frame && performance.now() - frame.at < 2500 ? frame.video : null;
        const inside = !!other && (!own || other.size > own.size);
        // Ce que le cadre a dit date un peu : la vidéo a avancé depuis.
        const video = inside ? { ...other, time: other.time + (other.paused || !other.ready ? 0 : ((performance.now() - frame.at) / 1000) * other.rate) } : own;
        return { acts, inside, video };
      },
      apply(order) {
        if (this.state().inside) frame.source.postMessage({ multiapp: "order", order }, "*");
        else apply(order);
      },
    },
  });
})();
