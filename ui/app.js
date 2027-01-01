const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const appWindow = window.__TAURI__.window.getCurrentWindow();

// Même liste que SERVICES dans src-tauri/src/services.rs. search : le service a une page de recherche.
const SERVICES = [
  { id: "youtube", search: true, name: "YouTube", text: "Tes chaînes, tes playlists et les directs.", panel: "#f50031", ink: "#ffffff", logo: "#ffffff", brand: "#ff0033" },
  { id: "netflix", search: true, name: "Netflix", text: "Séries, films et documentaires.", panel: "#050505", ink: "#ffffff", logo: "#e50914", brand: "#e50914" },
  { id: "crunchyroll", search: true, name: "Crunchyroll", text: "Les animés, en simulcast ou en intégrale.", panel: "#ff6a13", ink: "#1c0a00", logo: "#1c0a00", brand: "#ff6a13" },
  { id: "disney", name: "Disney+", text: "Disney, Pixar, Marvel et Star Wars.", panel: "#0e2f7d", ink: "#ffffff", logo: "#ffffff", brand: "#5b86f0" },
  { id: "prime", search: true, name: "Prime Video", text: "Films, séries et sport en direct.", panel: "#36a9ff", ink: "#00182b", logo: "#00182b", brand: "#36a9ff" },
  { id: "tiktok", search: true, name: "TikTok", text: "Ton fil Pour toi, en grand.", panel: "#0a0a0c", ink: "#ffffff", logo: "#ffffff", brand: "#fe2c55" },
  { id: "twitch", search: true, name: "Twitch", text: "Les streams en direct et leur chat.", panel: "#8237f5", ink: "#ffffff", logo: "#ffffff", brand: "#a970ff" },
  { id: "adn", name: "ADN", text: "Animés et mangas en français.", panel: "#1257d6", ink: "#ffffff", logo: "#ffffff", brand: "#4d8dff" },
  { id: "arte", search: true, name: "Arte", text: "Documentaires, cinéma et concerts, gratuits.", panel: "#f4481e", ink: "#1f0700", logo: "#1f0700", brand: "#fa481c" },
  { id: "francetv", search: true, name: "France TV", text: "Le direct et le replay de France Télévisions.", panel: "#0f5c63", ink: "#ffffff", logo: "#ffffff", brand: "#2fa7b1" },
  { id: "hbomax", name: "HBO Max", text: "Séries HBO, films Warner et sport.", panel: "#24124d", ink: "#ffffff", logo: "#ffffff", brand: "#8f6bff" },
  { id: "canal", name: "Canal+", text: "Cinéma, séries et sport.", panel: "#0b0b0c", ink: "#ffffff", logo: "#ffffff", brand: "#9a9aa3" },
  { id: "spotify", search: true, name: "Spotify", text: "Ta musique et tes podcasts.", panel: "#1ed760", ink: "#00210c", logo: "#00210c", brand: "#1ed760" },
];

const $ = (id) => document.getElementById(id);
const logo = (id, cls = "") => `<svg class="${cls}" aria-hidden="true"><use href="#logo-${id}"/></svg>`;
const paint = (el, s) => ["panel", "ink", "logo", "brand"].forEach((k) => el.style.setProperty(`--${k}`, s[k]));

const updated = !!localStorage.getItem("prefs"); // déjà utilisée : ce n'est pas une première installation
const prefs = {
  theme: "dark", adblock: true, quality: true, highest: true, pause: true, sleep: true, saver: false, ontop: false,
  color: "violet", scene: "aurora", sound: { bass: 0, voice: 0, treble: 0, level: false },
  upscale: 1, method: "ai", power: 0, sharp: 0.7, clean: 0, shrink: false, smooth: "0",
  source: false, content: "off", memory: false, refine: false,
  start: "home", corner: "bottom-right", searchOn: "youtube",
  hidden: [], order: [], pages: {}, favorites: [], last: "youtube", ...readPrefs(), // readPrefs : theme.js
};
if (!prefs.version) {
  // Avant la 1.3 : les nouveaux services arrivent masqués, et « reprendre » devient un choix.
  prefs.hidden = [...new Set([...prefs.hidden, "adn", "arte", "francetv", "hbomax", "canal", "spotify"])];
  if (prefs.resume) prefs.start = "last";
  delete prefs.resume;
  prefs.version = 13;
}
const byId = (id) => SERVICES.find((s) => s.id === id);
prefs.order = [...new Set([...prefs.order.filter(byId), ...SERVICES.map((s) => s.id)])];
const savePrefs = () => localStorage.setItem("prefs", JSON.stringify(prefs));

let toastTimer;
function notify(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 6000);
}
async function run(command, args) {
  try {
    await invoke(command, args);
  } catch (error) {
    console.error(command, error);
    notify(`L'action n'a pas abouti : ${error}`);
  }
}
// Aucun service ne s'ouvre avant que le bloqueur soit prêt (ou ait échoué).
let adblockReady = Promise.resolve();
const open = async (id) => {
  await adblockReady;
  await run("open_service", { id });
};

/* Construction : un panneau et un bouton de barre par service */
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
prefs.order.map(byId).forEach((s, i) => {
  const panel = document.createElement("button");
  panel.className = `panel ${s.id}`;
  panel.dataset.id = s.id;
  panel.style.setProperty("--i", i);
  panel.setAttribute("aria-label", `Ouvrir ${s.name}`);
  panel.innerHTML = `${logo(s.id, "ghost")}${logo(s.id, "mark")}<span class="name">${s.name}</span>
    <span class="details"><b>${s.name}</b><span>${s.text}</span><i>Ouvrir</i></span><span class="state">Ouvert</span>`;
  paint(panel, s);
  panel.onclick = () => open(s.id);
  panel.onmouseenter = panel.onfocus = () => widen(s.id);
  $("wall").append(panel);

  const item = document.createElement("div");
  item.className = "rail-item";
  item.dataset.id = s.id;
  item.innerHTML = `<button class="rail-button" aria-label="${s.name}">${logo(s.id)}</button>
    <button class="rail-close" title="Fermer ${s.name}" aria-label="Fermer ${s.name}"><svg><use href="#i-close"/></svg></button>`;
  paint(item, s);
  item.children[0].onclick = () => open(s.id);
  item.children[0].onauxclick = (e) => e.button === 1 && run("close_service", { id: s.id });
  item.children[1].onclick = () => run("close_service", { id: s.id });
  $("rail").append(item);

  const row = document.createElement("div");
  row.className = "service";
  row.dataset.id = s.id;
  row.innerHTML = `<span class="tile">${logo(s.id)}</span><b>${s.name}</b>
    <button class="icon" data-act="up" aria-label="Monter ${s.name}" title="Monter">${icon("up")}</button>
    <button class="icon" data-act="down" aria-label="Descendre ${s.name}" title="Descendre">${icon("down")}</button>
    <button class="icon" data-act="mute" aria-label="Couper le son de ${s.name}" title="Couper le son">${icon("sound")}</button>
    <select aria-label="Zoom de ${s.name}" title="Zoom">${[80, 90, 100, 110, 125, 150].map((z) => `<option value="${z}">${z} %</option>`).join("")}</select>
    <input type="checkbox" role="switch" aria-label="Afficher ${s.name}" title="Afficher">`;
  paint(row, s);
  row.onclick = (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "mute") setPage(s.id, { muted: !page(s.id).muted });
    else if (act) move(s.id, act === "up" ? -1 : 1);
  };
  row.querySelector("select").onchange = (e) => setPage(s.id, { zoom: e.target.value / 100 });
  row.querySelector("input").onchange = () => toggleService(s.id);
  $("services").append(row);
});

const shown = () => prefs.order.map(byId).filter((s) => !prefs.hidden.includes(s.id));
/* Le dernier service utilisé reste en avant, sauf s'il est masqué */
const featured = () => (shown().find((s) => s.id === prefs.last) ?? shown()[0]).id;

const glows = document.querySelectorAll(".glow");
let widened, lit = 0;
function widen(id) {
  if (id === widened) return;
  widened = id;
  for (const panel of $("wall").children) panel.classList.toggle("wide", panel.dataset.id === id);
  // Deux lueurs en fondu enchaîné : seule leur opacité change.
  glows[lit].classList.remove("on");
  lit ^= 1;
  glows[lit].style.setProperty("--lamp", byId(id).brand);
  glows[lit].classList.add("on");
}
$("wall").onmouseleave = () => widen(featured());

function toggleService(id) {
  const hidden = prefs.hidden.includes(id);
  if (!hidden && shown().length === 1) notify("Garde au moins un service affiché.");
  else prefs.hidden = hidden ? prefs.hidden.filter((h) => h !== id) : [...prefs.hidden, id];
  servicesChanged();
}

function move(id, step) {
  const from = prefs.order.indexOf(id);
  const to = from + step;
  if (to < 0 || to >= prefs.order.length) return;
  prefs.order.splice(to, 0, ...prefs.order.splice(from, 1));
  servicesChanged();
}

/* Répercute l'ordre et la sélection partout : accueil, barre, raccourcis, listes de choix */
function servicesChanged() {
  savePrefs();
  const focused = document.activeElement;
  for (const parent of [$("wall"), $("rail"), $("services")]) {
    const items = Object.fromEntries([...parent.children].map((el) => [el.dataset.id, el]));
    prefs.order.forEach((id, i) => parent.children[i] !== items[id] && parent.insertBefore(items[id], parent.children[i]));
  }
  focused?.focus();
  const options = (list) => list.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");
  const searchable = shown().filter((s) => s.search);
  $("search").hidden = !searchable.length;
  $("search-on").innerHTML = options(searchable);
  $("search-on").value = searchable.some((s) => s.id === prefs.searchOn) ? prefs.searchOn : searchable[0]?.id;
  $("start").replaceChildren(...[...$("start").children].slice(0, 2));
  $("start").insertAdjacentHTML("beforeend", options(shown()));
  if (![...$("start").options].some((o) => o.value === prefs.start)) prefs.start = "home";
  $("start").value = prefs.start;
  $("wall").classList.toggle("dense", shown().length > 8);
  shown().forEach((s, i) => {
    const button = $("rail").querySelector(`[data-id=${s.id}] .rail-button`);
    button.title = i < 9 ? `${s.name} (Ctrl+${i + 1})` : s.name;
  });
  widen(featured());
  render(state);
  run("set_order", { ids: shown().map((s) => s.id) });
}

/* Zoom et son propres à chaque service */
const page = (id) => ({ zoom: 1, muted: false, ...prefs.pages[id] });
function setPage(id, change) {
  prefs.pages[id] = { ...page(id), ...change };
  savePrefs();
  render(state);
  return run("set_page_options", { id, ...page(id) });
}

/* Ma liste : des pages gardées sur ce PC, rouvertes d'un clic */
async function refreshStar() {
  const url = active && (await invoke("current_page").catch(() => null));
  $("star").disabled = !url;
  $("star").ariaPressed = prefs.favorites.some((f) => f.url === url);
  $("star").title = $("star").ariaPressed === "true" ? "Retirer de ma liste" : "Ajouter à ma liste";
}
$("star").onclick = async () => {
  const id = active;
  const url = await invoke("current_page").catch(() => null);
  if (!url || id !== active) return;
  const known = prefs.favorites.some((f) => f.url === url);
  const title = (state.open[id]?.title ?? "").replace(/^\(\d+\)\s*/, "").replace(/\s*[-|–]\s*(YouTube|Twitch|Netflix|TikTok|Crunchyroll|ARTE.*)$/i, "");
  prefs.favorites = known
    ? prefs.favorites.filter((f) => f.url !== url)
    : [{ id, url, title: title || byId(id).name }, ...prefs.favorites].slice(0, 40);
  savePrefs();
  renderFavorites();
  refreshStar();
};
function renderFavorites() {
  $("favorites").hidden = !prefs.favorites.length;
  $("favorites").replaceChildren(...prefs.favorites.filter((f) => byId(f.id)).map((f) => {
    const item = document.createElement("div");
    item.className = "favorite";
    item.innerHTML = `<button>${logo(f.id)}<span></span></button><button aria-label="Retirer de ma liste" title="Retirer de ma liste">${icon("close")}</button>`;
    item.querySelector("span").textContent = f.title; // texte venu d'un site : jamais en HTML
    item.children[0].title = `${f.title} (${byId(f.id).name})`;
    paint(item, byId(f.id));
    item.children[0].onclick = async () => {
      await adblockReady;
      run("open_page", { id: f.id, url: f.url });
    };
    item.children[1].onclick = () => {
      prefs.favorites = prefs.favorites.filter((other) => other !== f);
      savePrefs();
      renderFavorites();
    };
    return item;
  }));
}

$("search").onsubmit = async (e) => {
  e.preventDefault();
  const query = $("query").value.trim();
  if (!query) return $("query").focus();
  await adblockReady;
  await run("search_service", { id: $("search-on").value, query });
  $("query").value = "";
};
$("search-on").onchange = (e) => {
  prefs.searchOn = e.target.value;
  savePrefs();
};
async function focusSearch() {
  await show("home");
  $("query").focus();
}

/* Mini-lecteur et minuteur */
const toggleMini = () =>
  active ? run("set_mini", { enabled: !state.mini, corner: prefs.corner }) : notify("Ouvre d'abord un service.");
$("mini").onclick = toggleMini;
$("mute").onclick = () => active && setPage(active, { muted: !page(active).muted });
$("timer").onchange = (e) => run("set_timer", { minutes: +e.target.value });
function renderTimer() {
  const left = state.timer_end ? Math.max(1, Math.ceil((state.timer_end - Date.now()) / 60000)) : 0;
  $("timer-box").classList.toggle("on", !!left);
  $("timer-left").textContent = left ? `${left} min` : "";
  if (!left) $("timer").value = "0";
}

$("wall").onkeydown = (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  const panels = [...$("wall").children].filter((p) => !p.hidden);
  if (step) panels.at((panels.indexOf(document.activeElement) + step) % panels.length).focus();
};

/* Affichage de l'état envoyé par Rust */
let active = null;
let view = "home"; // ou "settings", quand aucun service n'est affiché
let state = { active: null, open: {}, mini: false, timer_end: null };
let starKey;
function render(next) {
  state = next;
  const service = byId(state.active);
  const tab = state.open[state.active];
  if (service && service.id !== prefs.last) {
    prefs.last = service.id;
    savePrefs();
  }
  if (active !== state.active) {
    active = state.active;
    widen(featured());
    if (service) {
      view = "home";
      $("splash").dataset.id = service.id;
      paint($("splash"), service);
      $("splash").innerHTML = `${logo(service.id)}<p>Ouverture de ${service.name}…</p>`;
      $("nav-start").innerHTML = logo(service.id);
      document.documentElement.style.setProperty("--accent", service.brand);
    }
  }
  $("splash").classList.toggle("opening", !!tab?.loading);
  document.body.classList.toggle("mini", state.mini);
  $("mini").hidden = $("mute").hidden = !service;
  $("mini").title = state.mini ? "Revenir à la grande fenêtre (Ctrl+M)" : "Mini-lecteur (Ctrl+M)";
  if (service) {
    const { muted } = page(service.id);
    $("mute").ariaPressed = muted;
    $("mute").title = muted ? "Remettre le son de ce service" : "Couper le son de ce service";
    $("mute").querySelector("use").setAttribute("href", muted ? "#i-muted" : "#i-sound");
  }
  renderTimer();
  const key = `${state.active} ${tab?.title} ${tab?.loading}`;
  if (key !== starKey) {
    starKey = key;
    refreshStar();
  }
  $("backdrop").hidden = !!service;
  $("home-view").hidden = !!service || view !== "home";
  $("settings").hidden = !!service || view !== "settings";
  $("splash").hidden = !service;
  $("nav").hidden = !service;
  $("progress").hidden = !tab?.loading;
  $("title").textContent = service ? tab?.title || service.name : "Rust Multi App";
  $("home").classList.toggle("active", !service && view === "home");
  $("open-settings").classList.toggle("active", !service && view === "settings");
  for (const item of $("rail").children) {
    item.classList.toggle("running", item.dataset.id in state.open);
    item.classList.toggle("active", item.dataset.id === state.active);
    item.classList.toggle("audible", !!state.open[item.dataset.id]?.audible);
    item.hidden = prefs.hidden.includes(item.dataset.id) && !(item.dataset.id in state.open);
  }
  for (const panel of $("wall").children) {
    const running = panel.dataset.id in state.open;
    panel.querySelector("i").textContent = running ? "Reprendre" : "Ouvrir";
    panel.classList.toggle("running", running);
    panel.hidden = prefs.hidden.includes(panel.dataset.id);
  }
  if (view !== "settings") return;
  for (const row of $("services").children) {
    const { zoom, muted } = page(row.dataset.id);
    const visible = !prefs.hidden.includes(row.dataset.id);
    row.classList.toggle("off", !visible);
    row.querySelector("input").checked = visible;
    row.querySelector("select").value = Math.round(zoom * 100);
    const mute = row.querySelector("[data-act=mute]");
    mute.ariaPressed = muted;
    mute.querySelector("use").setAttribute("href", muted ? "#i-muted" : "#i-sound");
  }
}

/* Commandes */
async function show(name) {
  view = name;
  if (name === "settings") {
    checkProtection();
    describeOutput();
  }
  if (active) await run("go_home");
  else render(state);
}
$("home").onclick = () => show("home");
$("open-settings").onclick = () => show("settings");
$("nav").onclick = (e) => {
  const action = e.target.closest("button")?.dataset.nav;
  if (action) run("navigate", { action });
};
$("fullscreen").onclick = () => run("toggle_fullscreen");
$("minimize").onclick = () => appWindow.minimize();
$("maximize").onclick = () => appWindow.toggleMaximize();
$("close").onclick = () => appWindow.close();

/* Réglages */
// Les services payants baissent la définition si un écran ne prend pas en charge la protection HDCP.
async function checkProtection() {
  const test = async (keySystem) => {
    try {
      const access = await navigator.requestMediaKeySystemAccess(keySystem, [
        { initDataTypes: ["cenc"], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.640028"' }] },
      ]);
      const keys = await access.createMediaKeys();
      const usable = async (version) => (await keys.getStatusForPolicy({ minHdcpVersion: version })) === "usable";
      return await Promise.all([usable("1.4"), usable("2.2")]);
    } catch {
      return null; // inconnu
    }
  };
  $("hdcp").hidden = false;
  $("hdcp").textContent = "Vérification de tes écrans…";
  const results = (await Promise.all(["com.microsoft.playready.recommendation", "com.widevine.alpha"].map(test))).filter(Boolean);
  const [full, ultra] = [0, 1].map((i) => results.some((r) => r[i]));
  $("hdcp").hidden = !results.length;
  $("hdcp").textContent = ultra
    ? "Tes écrans sont protégés (HDCP 2.2) : la 4K est possible sur les services payants."
    : full
      ? "Tes écrans ont une protection ancienne (HDCP 1.4) : la 4K sera sans doute refusée par les services payants."
      : "Windows ne peut pas protéger l'image (HDCP) sur tes écrans : Netflix, Disney+ et Prime Video peuvent baisser la qualité. Débranche les écrans secondaires ou virtuels, puis rouvre cette page.";
}
async function applyTheme() {
  paintTheme(prefs.theme, prefs.color);
  paintHalos();
  // Couleur du fond en RVB, pour la fenêtre et les pages en cours d'ouverture.
  const pixel = new OffscreenCanvas(1, 1).getContext("2d");
  pixel.fillStyle = getComputedStyle(document.body).backgroundColor;
  pixel.fillRect(0, 0, 1, 1);
  await run("set_theme", { theme: prefs.theme, backdrop: [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3) });
}
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function fadeTheme() {
  if (calm.matches) return applyTheme();
  // Un nouveau choix pendant le fondu interrompt le précédent : rien à signaler.
  document.startViewTransition(applyTheme).ready.catch(() => {});
}
// En mode « Comme Windows », suit le changement de thème du système.
systemLight.onchange = () => prefs.theme === "auto" && applyTheme();
for (const name of ["theme", "color"]) {
  for (const radio of document.getElementsByName(name)) {
    radio.checked = radio.value === prefs[name];
    radio.onchange = () => {
      prefs[name] = radio.value;
      savePrefs();
      fadeTheme();
    };
  }
}
// En CSS, chaque halo serait dessiné à sa taille finale : 200 Mo de mémoire graphique pour trois taches floues.
function paintHalos() {
  for (const halo of $("backdrop").querySelectorAll("canvas")) {
    const paper = halo.getContext("2d");
    const { color } = getComputedStyle(halo);
    const light = paper.createRadialGradient(128, 128, 0, 128, 128, 128);
    light.addColorStop(0, color);
    light.addColorStop(1, `oklch(from ${color} l c h / 0)`);
    paper.clearRect(0, 0, 256, 256);
    paper.fillStyle = light;
    paper.fillRect(0, 0, 256, 256);
  }
}
// Sans carte graphique, le fond animé occuperait un cœur entier du processeur.
const applyScene = () => ($("backdrop").dataset.scene = gpu.active ? prefs.scene : "still");
// Le fond bouge lentement : 30 images par seconde suffisent, même sur un écran à 240 Hz.
// Il attend quand un service est affiché ou que la fenêtre passe en arrière-plan.
let drift = 0;
setInterval(() => {
  if ($("backdrop").hidden || $("backdrop").dataset.scene === "still" || !document.hasFocus()) return;
  drift += 33;
  for (const animation of $("backdrop").getAnimations({ subtree: true })) animation.currentTime = drift;
}, 33);

/* Son : décibels par bande, et volume équilibré */
const PRESETS = {
  original: { bass: 0, voice: 0, treble: 0, level: false },
  cinema: { bass: 4, voice: 2, treble: 2, level: false },
  music: { bass: 3, voice: -1, treble: 3, level: false },
  voices: { bass: -3, voice: 5, treble: 1, level: true },
  bass: { bass: 7, voice: 0, treble: 0, level: false },
  night: { bass: -5, voice: 3, treble: 0, level: true },
};
let soundSent = Promise.resolve();
const BANDS = ["bass", "voice", "treble"];
function applySound() {
  const same = (preset) => Object.keys(preset).every((key) => preset[key] === prefs.sound[key]);
  $("preset").value = Object.keys(PRESETS).find((name) => same(PRESETS[name])) ?? "custom";
  for (const band of BANDS) {
    const gain = prefs.sound[band];
    $(band).value = gain;
    $(band).nextElementSibling.value = gain ? `${gain > 0 ? "+" : "−"}${Math.abs(gain)} dB` : "0 dB";
  }
  $("level").checked = prefs.sound.level;
  // Un curseur envoie beaucoup de valeurs : chacune attend la précédente, la dernière gagne.
  return (soundSent = soundSent.then(() => run("set_sound", { sound: prefs.sound })));
}
function changeSound(change) {
  prefs.sound = { ...prefs.sound, ...change };
  savePrefs();
  applySound();
}
$("preset").onchange = (e) => changeSound(PRESETS[e.target.value]);
for (const band of BANDS) $(band).oninput = (e) => changeSound({ [band]: +e.target.value });
$("level").onchange = (e) => changeSound({ level: e.target.checked });

/* Accélération matérielle : le choix est lu au démarrage de l'app, avant l'interface */
let gpu = { active: true, wanted: true };
async function readGpu() {
  gpu = await invoke("get_gpu").catch(() => gpu);
  $("gpu").checked = gpu.wanted;
  $("gpu-restart").hidden = gpu.wanted === gpu.active;
  $("scene").disabled = !gpu.active;
  applyScene();
}
const gpuRead = readGpu();
$("gpu").onchange = async (e) => {
  await run("set_gpu", { enabled: e.target.checked });
  readGpu();
};
$("gpu-apply").onclick = () => run("restart");

/* Image : la carte graphique est testée avant toute activation */
let gpuTest;
const addScript = (src) => new Promise((resolve, reject) => document.head.append(Object.assign(document.createElement("script"), { src, onload: resolve, onerror: reject })));
async function testGpu() {
  // Chargés ici seulement : sans ces options, ils ne prennent pas de mémoire.
  await Promise.all(["networks.js", "upscaler.js"].map(addScript));
  const canvas = new OffscreenCanvas(1, 1);
  const upscaler = createUpscaler(canvas);
  if (!upscaler) return null;
  const { gl } = upscaler;
  const from = [1280, 720];
  const image = new OffscreenCanvas(...from);
  const paper = image.getContext("2d");
  for (let i = 0; i < 400; i++) {
    paper.fillStyle = `hsl(${i * 47} 80% ${20 + (i % 60)}%)`;
    paper.fillRect((i * 97) % 1280, (i * 53) % 720, 80, 52);
  }
  upscaler.load(image);
  const width = Math.max(1920, Math.round(screen.width * devicePixelRatio));
  const to = [width, Math.round((width * 9) / 16)];
  const pixel = new Uint8Array(4);
  const work = (count, options) => {
    const start = performance.now();
    for (let i = 0; i < count; i++) {
      upscaler.prepare(from, to, { sharp: 1, ...options });
      upscaler.show(options.motion ? 0.5 : 1);
    }
    // Lire un pixel oblige la carte à finir son travail : le temps mesuré est le vrai.
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return (performance.now() - start) / count;
  };
  const time = async (options) => {
    work(3, options); // la carte prépare ses programmes et monte en fréquence
    await new Promise((done) => setTimeout(done, 30));
    return Math.min(work(8, options), work(8, options)); // un autre programme peut fausser une mesure
  };
  const base = await time({});
  const result = { base, ai: [], memory: await time({ ai: "drawn", memory: true }), motion: (await time({ motion: 2 })) - base };
  for (const power of [1, 2, 3]) result.ai.push(await time({ ai: "filmed", power }));
  // Une image générée par le réseau : il travaille à chaque image affichée.
  const compose = (count) => {
    const start = performance.now();
    for (let i = 0; i < count; i++) upscaler.show(0.5, true);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return (performance.now() - start) / count;
  };
  compose(5);
  result.compose = compose(30);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return result;
}
async function applyUpscale() {
  for (const id of ["upscale", "method", "power", "sharp", "clean", "smooth", "content"]) $(id).value = prefs[id];
  for (const id of ["shrink", "memory", "refine"]) $(id).checked = prefs[id];
  // Économie d'énergie : une image plus simple, sans toucher aux choix, qui reviennent ensuite.
  const { memory, power, refine: finer, smooth: pace } = prefs.saver ? { memory: false, power: 1, refine: false, smooth: "0" } : prefs;
  $("method").disabled = prefs.upscale === 1;
  $("content").disabled = prefs.upscale === 1 || prefs.method !== "ai";
  $("power").disabled = $("memory").disabled = $("content").disabled || prefs.saver;
  $("smooth").disabled = prefs.saver;
  $("refine").disabled = pace === "0";
  const wanted = prefs.upscale > 1 || prefs.clean > 0 || prefs.shrink || pace !== "0";
  $("sharp").disabled = !wanted;
  $("upscale-info").hidden = !wanted;
  const off = { factor: 1, ai: [0, 0, 0], content: "drawn", memory: false, recall: 1, compact: false, sharp: 0, clean: 0, shrink: false, fps: 0, times: 0, refine: 0 };
  if (!wanted) return run("set_upscale", { upscale: off });
  await gpuRead;
  if (!gpu.active) {
    $("upscale-info").textContent = "Ces options demandent l'accélération matérielle, coupée dans la partie Lecture.";
    return run("set_upscale", { upscale: off });
  }
  $("upscale-info").textContent = "Test de ta carte graphique…";
  const cost = await (gpuTest ??= testGpu().catch(() => null));
  // Une vidéo à 60 images par seconde laisse 16 ms par image, à partager avec le reste.
  if (!cost || cost.base > 8) {
    $("upscale-info").textContent = "Ta carte graphique est trop lente pour améliorer les vidéos : ces options restent coupées pour éviter les saccades.";
    return run("set_upscale", { upscale: off });
  }
  // Le réseau a droit à 45 % du temps de la carte. Les plus gros : 60 % s'ils sont choisis, 25 % en automatique.
  // upscale.js prend, pour chaque vidéo, le plus gros qui tient dedans.
  const work = cost.ai.map((time) => Math.max(time - cost.base, 0.05));
  const ai = work.map((time, i) => (power && i >= power ? 0 : ((!i ? 450 : power ? 600 : 250) / time) * 0.92));
  const recall = Math.max(1, (cost.memory - cost.base) / work[0]);
  const smooth = cost.motion < 14;
  // Et les images composées par le réseau, à un tiers.
  const refine = Math.round(330 / Math.max(cost.compose, 0.05));
  const ms = (n) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  const notes = prefs.saver ? ["Économie d'énergie : IA légère, sans détails sur plusieurs images ni images générées."] : [];
  notes.push(`Ta carte graphique suit : ${ms(cost.base + (prefs.upscale > 1 && prefs.method === "ai" ? (memory ? cost.memory : cost.ai[0]) - cost.base : 0) + (pace !== "0" ? cost.motion : 0))} ms de travail par image d'une vidéo 720p.`);
  if (prefs.upscale > 1 && prefs.method === "ai") {
    const pick = (fps) => ["aucune", "légère", "équilibrée", "maximale"][ai.findLastIndex((speed) => speed >= 2.07 * fps) + 1];
    notes.push(`IA pour une vidéo 1080p : ${pick(30)} à 30 images/s, ${pick(60)} à 60.`);
  }
  if (prefs.upscale > 1) notes.push("L'agrandissement s'arrête à la taille de ton écran.");
  if (pace !== "0") notes.push(smooth ? "Les images générées ne dépassent jamais la fréquence de ton écran." : "Elle est trop lente pour générer des images : cette option reste coupée.");
  if (smooth && pace !== "0" && finer && refine < 240) notes.push(refine < 48 ? "Elle est trop lente pour les générer par IA : la méthode simple prend le relais." : `Au-delà de ${refine} images/s, la méthode simple remplace l'IA.`);
  $("upscale-info").textContent = notes.join(" ");
  const times = smooth && pace[0] === "x" ? +pace.slice(1) : 0;
  const upscale = { factor: prefs.upscale, ai: prefs.method === "ai" ? ai : [0, 0, 0], content: prefs.content === "off" ? "drawn" : prefs.content, memory, recall, sharp: prefs.sharp, clean: prefs.clean, shrink: prefs.shrink, fps: smooth && !times ? +pace : 0, times, refine: finer ? refine : 0, compact: prefs.saver };
  await run("set_upscale", { upscale });
}
for (const id of ["upscale", "method", "power", "sharp", "clean", "smooth", "shrink", "content", "memory", "refine"]) {
  $(id).onchange = (e) => {
    const { value, checked } = e.target;
    prefs[id] = typeof prefs[id] === "boolean" ? checked : typeof prefs[id] === "number" ? +value : value;
    savePrefs();
    applyUpscale();
  };
}

/* Nouveautés : montrées une fois après une mise à jour, avant d'ouvrir le moindre service */
const NEWS = 22;
function showNews() {
  const known = prefs.news;
  prefs.news = NEWS;
  savePrefs();
  if (!updated || known === NEWS) return Promise.resolve();
  return new Promise((done) => {
    $("news").onclose = () => done($("news").returnValue === "settings" && show("settings").then(() => $("saver").closest("fieldset").scrollIntoView()));
    $("news").showModal();
    $("news").scrollTop = 0;
  });
}

/* Ce que Windows envoie vraiment aux enceintes ou au casque */
async function describeOutput() {
  const context = new AudioContext();
  const { sampleRate, destination } = context;
  const layout = { 1: "mono", 2: "stéréo", 6: "5.1", 8: "7.1" }[destination.maxChannelCount] ?? `${destination.maxChannelCount} canaux`;
  const dolby = MediaSource.isTypeSupported('audio/mp4; codecs="ec-3"');
  context.close();
  $("audio-info").hidden = false;
  $("audio-info").textContent = `Ta sortie audio : ${(sampleRate / 1000).toLocaleString("fr-FR")} kHz, ${layout}. Dolby Digital Plus : ${dolby ? "pris en charge" : "non pris en charge"}. Le débit du son dépend du service et de ton abonnement.`;
}

function bindSwitch(id, apply) {
  $(id).checked = prefs[id];
  $(id).onchange = async (e) => {
    prefs[id] = e.target.checked;
    savePrefs();
    e.target.disabled = true;
    await apply?.();
    e.target.disabled = false;
  };
}
const applyAdblock = () => (adblockReady = run("set_adblock", { enabled: prefs.adblock }));
const applyQuality = () => {
  $("highest").disabled = $("source").disabled = !prefs.quality;
  return run("set_quality", { quality: !prefs.quality ? "auto" : prefs.highest ? "highest" : "high", bestSource: prefs.source });
};
const applyPause = () => run("set_pause_on_switch", { enabled: prefs.pause });
const applyOnTop = () => run("set_always_on_top", { enabled: prefs.ontop });
bindSwitch("adblock", applyAdblock);
bindSwitch("quality", applyQuality);
bindSwitch("highest", applyQuality);
bindSwitch("source", applyQuality);
bindSwitch("pause", applyPause);
bindSwitch("ontop", applyOnTop);
const applySaver = () => Promise.all([run("set_saver", { enabled: prefs.saver }), applyUpscale()]);
bindSwitch("saver", applySaver);
bindSwitch("sleep", () => run("set_sleep", { enabled: prefs.sleep }));
for (const id of ["start", "corner", "scene"]) {
  $(id).onchange = (e) => {
    prefs[id] = e.target.value;
    savePrefs();
    applyScene();
  };
}
$("scene").value = prefs.scene;
$("corner").value = prefs.corner;

// Windows garde ce réglage : on relit toujours son état réel.
const readAutostart = async () => ($("autostart").checked = await invoke("get_autostart").catch(() => false));
$("autostart").onchange = async (e) => {
  await run("set_autostart", { enabled: e.target.checked });
  readAutostart();
};

// Ces raccourcis valent quand l'interface a le focus ; shortcuts.rs couvre les services.
addEventListener("keydown", (e) => {
  if ($("news").open) return;
  if (e.key === "Escape" && view === "settings") show("home");
  if (e.key === "F11") {
    e.preventDefault();
    if (!e.repeat) run("toggle_fullscreen");
  } else if (e.ctrlKey && !e.altKey && !e.shiftKey) {
    const service = shown()[/^Digit([1-9])$/.exec(e.code)?.[1] - 1];
    const key = e.key.toLowerCase();
    if (!service && !["h", "w", "r", "k", "m"].includes(key)) return;
    e.preventDefault();
    if (service) open(service.id);
    else if (key === "h") show("home");
    else if (key === "k") focusSearch();
    else if (key === "m") toggleMini();
    else if (key === "w" && active) run("close_service", { id: active });
  }
});
addEventListener("contextmenu", (e) => e.preventDefault());

function tick() {
  const now = new Date();
  const day = now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const hour = now.getHours();
  $("greeting").textContent = `${hour >= 5 && hour < 18 ? "Bonjour" : "Bonsoir"}, on regarde quoi ?`;
  $("clock").textContent = `${day}, ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}
tick();
setInterval(() => {
  tick();
  renderTimer();
}, 5000);

async function checkUpdate() {
  let version;
  try {
    version = await invoke("check_update");
  } catch (error) {
    console.warn("check_update", error);
    $("update-status").textContent = "Impossible de vérifier. Regarde ta connexion internet.";
    return;
  }
  $("update-status").textContent = version ? `La version ${version} est disponible sur l'accueil.` : "Tu as la dernière version.";
  if (!version) return;
  $("update-text").textContent = `La version ${version} de Rust Multi App est disponible.`;
  $("update").hidden = false;
}
$("update-check").onclick = async (e) => {
  e.target.disabled = true;
  $("update-status").textContent = "Recherche en cours…";
  await checkUpdate();
  e.target.disabled = false;
};
$("update-install").onclick = async () => {
  $("update-install").disabled = true;
  $("update-text").textContent = "Téléchargement de la mise à jour. L'app va redémarrer toute seule.";
  await run("install_update");
  $("update-install").disabled = false;
};

(async () => {
  document.body.classList.add("opening");
  renderFavorites();
  applyScene();
  applyAdblock(); // avant tout : open() attend le bloqueur
  servicesChanged();
  const ready = Promise.all([
    applyQuality(),
    applyPause(),
    applySound(),
    applySaver(),
    run("set_sleep", { enabled: prefs.sleep }),
    ...Object.keys(prefs.pages).filter(byId).map((id) => run("set_page_options", { id, ...page(id) })),
    listen("state", (e) => render(e.payload)),
    listen("shortcut", (e) => (e.payload === "mini" ? toggleMini() : focusSearch())),
  ]);
  await applyTheme();
  await invoke("ui_ready");
  setTimeout(() => document.body.classList.remove("opening"), 1200);
  await ready;
  render(await invoke("get_state"));
  await showNews();
  if (prefs.start !== "home" && !active && view === "home") open(prefs.start === "last" ? featured() : prefs.start);
  applyOnTop();
  readAutostart();
  $("version").textContent = `Version ${await window.__TAURI__.app.getVersion()}`;
  setTimeout(checkUpdate, 2500);
})();
