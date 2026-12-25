// Applique aux pages les réglages envoyés par l'app (voir Engine.java).
const port = browser.runtime.connectNative("multiapp");
let last = Promise.resolve();
port.onMessage.addListener((settings) => {
  last = last.then(() => apply(settings)).catch((e) => console.error(e)).then(() => port.postMessage({ ready: true }));
});
async function apply({ quality, adblock }) {
  const script = (id, matches) => ({ id, matches, js: [id], runAt: "document_start", world: "MAIN", persistAcrossSessions: false });
  const scripts = [script("pip.js", ["https://*/*"]), script("twitch-mute.js", ["*://*.twitch.tv/*"])];
  if (quality !== "auto") scripts.push(script(`quality-${quality}.js`, ["*://*.youtube.com/*", "*://*.twitch.tv/*"]));
  if (adblock) scripts.push(script("vaft.user.js", ["*://*.twitch.tv/*"]));
  await browser.scripting.unregisterContentScripts();
  await browser.scripting.registerContentScripts(scripts);
}
