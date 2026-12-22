// Demande la meilleure définition disponible sur les lecteurs qui le permettent.
// Netflix, Disney+, Prime Video et Crunchyroll la choisissent eux-mêmes.
(() => {
  const host = location.hostname;
  if (host === "www.youtube.com") {
    // Une seule fois par vidéo : un choix manuel dans le menu reste respecté.
    let done = null;
    const apply = () => {
      const player = document.getElementById("movie_player");
      const id = player?.getVideoData?.()?.video_id;
      const best = player?.getAvailableQualityLevels?.()[0];
      if (!id || id === done || !best || best === "auto") return;
      if (player.classList.contains("ad-showing")) return;
      done = id;
      player.setPlaybackQualityRange?.(best, best);
    };
    // Les événements média ne remontent pas : on les écoute en phase de capture.
    for (const event of ["loadeddata", "playing", "timeupdate"]) {
      document.addEventListener(event, apply, true);
    }
  } else if (host === "www.twitch.tv") {
    try {
      localStorage.setItem("video-quality", JSON.stringify({ default: "chunked" }));
    } catch {}
  }
})();
