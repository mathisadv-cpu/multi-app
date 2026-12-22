// Coupe le son pendant les publicités Twitch, puis le remet comme avant.
// Les pubs font partie du flux vidéo : uBlock ne peut pas les retirer.
(() => {
  if (location.hostname !== "www.twitch.tv") return;
  let muted = null; // lecteur coupé par nous, jamais par l'utilisateur
  setInterval(() => {
    const ad = document.querySelector('[data-a-target="video-ad-label"]');
    if (ad && !muted) {
      const video = document.querySelector("video");
      if (video && !video.muted) {
        video.muted = true;
        muted = video;
      }
    } else if (!ad && muted) {
      muted.muted = false;
      muted = null;
    }
  }, 300);
})();
