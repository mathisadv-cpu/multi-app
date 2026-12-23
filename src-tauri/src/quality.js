// Demande la meilleure définition sur les lecteurs qui le permettent.
// __LIMIT__ : hauteur maximale en pixels, remplacée par main.rs (Infinity : la plus haute disponible).
// Netflix, Disney+, Prime Video et Crunchyroll la choisissent eux-mêmes.
(() => {
  const LIMIT = __LIMIT__;
  const host = location.hostname;
  let apply;
  if (host === "www.youtube.com") {
    const HEIGHTS = { highres: 4320, hd2880: 2880, hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720, large: 480, medium: 360, small: 240, tiny: 144 };
    // YouTube ne propose la 8K qu'en AV1, et seulement si ce réglage du site l'autorise.
    // On ne le change que si la carte graphique décode l'AV1 en 8K.
    if (LIMIT > 2160) {
      const video = { contentType: 'video/mp4; codecs="av01.0.17M.08"', width: 7680, height: 4320, bitrate: 6e7, framerate: 60 };
      navigator.mediaCapabilities?.decodingInfo({ type: "media-source", video }).then((info) => {
        if (!info.supported || !info.smooth || !info.powerEfficient) return;
        const creation = Date.now();
        localStorage.setItem("yt-player-av1-pref", JSON.stringify({ data: "8192", expiration: creation + 2592e6, creation }));
      }).catch(() => {});
    }
    // Une seule fois par vidéo : un choix manuel dans le menu reste respecté.
    let done = null;
    apply = (event) => {
      const player = event.target.closest?.("#movie_player, #shorts-player");
      const id = player?.getVideoData?.()?.video_id;
      if (!id || id === done || player.classList.contains("ad-showing")) return;
      // Du plus haut au plus bas.
      const best = player.getAvailableQualityLevels?.().find((level) => HEIGHTS[level] <= LIMIT);
      if (!best) return;
      done = id;
      player.setPlaybackQualityRange?.(best, best);
    };
  } else if (host === "www.twitch.tv") {
    try {
      localStorage.setItem("video-quality", JSON.stringify({ default: "chunked" }));
    } catch {}
    // Le lecteur n'est accessible que par les composants React qui entourent la vidéo.
    const findPlayer = (video) => {
      for (let el = video; el; el = el.parentElement) {
        const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
        for (let node = el[key]; node; node = node.return) {
          const player = node.memoizedProps?.mediaPlayerInstance;
          if (player?.getQualities) return player;
        }
        if (key) return null;
      }
    };
    // Une seule fois par page, pour la même raison.
    let done = null;
    let last = 0;
    apply = (event) => {
      if (location.pathname === done || event.timeStamp - last < 1000) return;
      last = event.timeStamp;
      const player = findPlayer(event.target);
      const best = player?.getQualities()
        .filter((q) => q.height > 0 && q.height <= LIMIT)
        .sort((a, b) => b.height - a.height || b.framerate - a.framerate || b.bitrate - a.bitrate)[0];
      if (!best) return;
      done = location.pathname;
      if (player.getQuality?.()?.group !== best.group) player.setQuality(best);
    };
  }
  if (!apply) return;
  // Les événements média ne remontent pas : on les écoute en phase de capture.
  for (const event of ["loadeddata", "playing", "timeupdate"]) {
    document.addEventListener(event, apply, true);
  }
})();
