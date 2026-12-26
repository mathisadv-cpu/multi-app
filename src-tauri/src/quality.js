// Demande la meilleure définition sur les lecteurs qui le permettent.
// __LIMIT__ : hauteur maximale en pixels, remplacée par main.rs (Infinity : la plus haute disponible).
// __SOURCE__ : à définition égale, prendre la version la moins compressée.
// Netflix, Disney+, Prime Video et Crunchyroll la choisissent eux-mêmes.
(() => {
  const LIMIT = __LIMIT__;
  const SOURCE = __SOURCE__;
  const host = location.hostname;
  let apply;
  if (host === "www.youtube.com" || host === "m.youtube.com") {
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
    /** Version la moins compressée d'une définition : son numéro, ou undefined pour laisser YouTube choisir. */
    const richest = (player, quality) => {
      const open = player.getAvailableQualityData?.().filter((q) => q.quality === quality && q.isPlayable) ?? [];
      // « 1080p Premium », si l'abonnement y donne droit.
      const premium = open.find((q) => q.paygatedQualityDetails || /premium/i.test(q.qualityLabel));
      if (premium?.formatId) return premium.formatId;
      const labels = open.map((q) => q.qualityLabel);
      // À qualité égale, l'AV1 demande environ 30 % de débit en moins que le VP9.
      const worth = (f) => f.bitrate * (f.mimeType.includes("av01") ? 1.4 : 1);
      const formats = (player.getPlayerResponse?.()?.streamingData?.adaptiveFormats ?? []).filter((f) => f.quality === quality && labels.includes(f.qualityLabel) && /vp0?9|av01/.test(f.mimeType));
      const best = formats.sort((a, b) => worth(b) - worth(a))[0];
      return best && String(best.itag);
    };
    // Une seule fois par vidéo : un choix manuel dans le menu reste respecté.
    let done = null;
    // Téléphone : si plus d'une image sur cinq se perd pendant 4 s, on descend d'un cran, jusqu'à 720p.
    let start = null;
    const ease = (video, player) => {
      const { droppedVideoFrames: lost, totalVideoFrames: total } = video.getVideoPlaybackQuality();
      const now = performance.now();
      if (!start || video.paused || start.height !== video.videoHeight || total < start.total || now - start.now > 6000) {
        start = { now, lost, total, height: video.videoHeight };
      } else if (now - start.now > 4000) {
        const slow = total - start.total > 40 && (lost - start.lost) / (total - start.total) > 0.2;
        start = null;
        const lower = slow && player.getAvailableQualityLevels().find((level) => HEIGHTS[level] < video.videoHeight && HEIGHTS[level] >= 720);
        if (lower) player.setPlaybackQualityRange(lower, lower);
      }
    };
    apply = (event) => {
      const player = event.target.closest?.("#movie_player, #shorts-player");
      const id = player?.getVideoData?.()?.video_id;
      if (id && id === done && host === "m.youtube.com" && event.target.videoWidth > event.target.videoHeight) ease(event.target, player);
      if (!id || id === done || player.classList.contains("ad-showing")) return;
      // Du plus haut au plus bas.
      const best = player.getAvailableQualityLevels?.().find((level) => HEIGHTS[level] <= LIMIT);
      if (!best) return;
      done = id;
      player.setPlaybackQualityRange?.(best, best, SOURCE ? richest(player, best) : undefined);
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
