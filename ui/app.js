const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const appWindow = window.__TAURI__.window.getCurrentWindow();

// Même ordre que SERVICES dans src-tauri/src/services.rs (raccourcis Ctrl+1 à 7).
const SERVICES = [
  { id: "youtube", name: "YouTube", text: "Tes chaînes, tes playlists et les directs.", panel: "#f50031", ink: "#ffffff", logo: "#ffffff", brand: "#ff0033" },
  { id: "netflix", name: "Netflix", text: "Séries, films et documentaires.", panel: "#050505", ink: "#ffffff", logo: "#e50914", brand: "#e50914" },
  { id: "crunchyroll", name: "Crunchyroll", text: "Les animés, en simulcast ou en intégrale.", panel: "#ff6a13", ink: "#1c0a00", logo: "#1c0a00", brand: "#ff6a13" },
  { id: "disney", name: "Disney+", text: "Disney, Pixar, Marvel et Star Wars.", panel: "#0e2f7d", ink: "#ffffff", logo: "#ffffff", brand: "#5b86f0" },
  { id: "prime", name: "Prime Video", text: "Films, séries et sport en direct.", panel: "#36a9ff", ink: "#00182b", logo: "#00182b", brand: "#36a9ff" },
  { id: "tiktok", name: "TikTok", text: "Ton fil Pour toi, en grand.", panel: "#f1f1f2", ink: "#0a0a0a", logo: "#0a0a0a", brand: "#25f4ee" },
  { id: "twitch", name: "Twitch", text: "Les streams en direct et leur chat.", panel: "#8237f5", ink: "#ffffff", logo: "#ffffff", brand: "#a970ff" },
];

const $ = (id) => document.getElementById(id);
const logo = (id, cls = "") => `<svg class="${cls}" aria-hidden="true"><use href="#logo-${id}"/></svg>`;
const paint = (el, s) => ["panel", "ink", "logo", "brand"].forEach((k) => el.style.setProperty(`--${k}`, s[k]));

const prefs = {
  theme: "dark", adblock: true, quality: true, pause: true, resume: false, ontop: false,
  hidden: [], last: "youtube", ...readPrefs(), // readPrefs : theme.js
};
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
SERVICES.forEach((s, i) => {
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
  item.innerHTML = `<button class="rail-button" title="${s.name} (Ctrl+${i + 1})" aria-label="${s.name}">${logo(s.id)}</button>
    <button class="rail-close" title="Fermer ${s.name}" aria-label="Fermer ${s.name}"><svg><use href="#i-close"/></svg></button>`;
  paint(item, s);
  item.children[0].onclick = () => open(s.id);
  item.children[0].onauxclick = (e) => e.button === 1 && run("close_service", { id: s.id });
  item.children[1].onclick = () => run("close_service", { id: s.id });
  $("rail").append(item);

  const chip = document.createElement("button");
  chip.className = "chip";
  chip.dataset.id = s.id;
  chip.innerHTML = `${logo(s.id)}${s.name}`;
  paint(chip, s);
  chip.onclick = () => toggleService(s.id);
  $("chips").append(chip);
});

const shown = () => SERVICES.filter((s) => !prefs.hidden.includes(s.id));
/* Le dernier service utilisé reste en avant, sauf s'il est masqué */
const featured = () => (shown().find((s) => s.id === prefs.last) ?? shown()[0]).id;

function widen(id) {
  for (const panel of $("wall").children) panel.classList.toggle("wide", panel.dataset.id === id);
  $("glow").style.setProperty("--lamp", SERVICES.find((s) => s.id === id).brand);
}
$("wall").onmouseleave = () => widen(featured());

function toggleService(id) {
  const hidden = prefs.hidden.includes(id);
  if (!hidden && shown().length === 1) return notify("Garde au moins un service affiché.");
  prefs.hidden = hidden ? prefs.hidden.filter((h) => h !== id) : [...prefs.hidden, id];
  savePrefs();
  render(state);
  widen(featured());
}
$("wall").onkeydown = (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  const panels = [...$("wall").children].filter((p) => !p.hidden);
  if (step) panels.at((panels.indexOf(document.activeElement) + step) % panels.length).focus();
};

/* Affichage de l'état envoyé par Rust */
let active = null;
let view = "home"; // ou "settings", quand aucun service n'est affiché
let state = { active: null, open: {} };
function render(next) {
  state = next;
  const service = SERVICES.find((s) => s.id === state.active);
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
  $("home-view").hidden = !!service || view !== "home";
  $("settings").hidden = !!service || view !== "settings";
  $("splash").hidden = !service;
  $("nav").hidden = !service;
  $("progress").hidden = !tab?.loading;
  $("title").textContent = service ? tab?.title || service.name : "Multi App";
  $("home").classList.toggle("active", !service && view === "home");
  $("open-settings").classList.toggle("active", !service && view === "settings");
  for (const item of $("rail").children) {
    item.classList.toggle("running", item.dataset.id in state.open);
    item.classList.toggle("active", item.dataset.id === state.active);
    item.hidden = prefs.hidden.includes(item.dataset.id) && !(item.dataset.id in state.open);
  }
  for (const panel of $("wall").children) {
    const running = panel.dataset.id in state.open;
    panel.querySelector("i").textContent = running ? "Reprendre" : "Ouvrir";
    panel.classList.toggle("running", running);
    panel.hidden = prefs.hidden.includes(panel.dataset.id);
  }
  for (const chip of $("chips").children) chip.ariaPressed = !prefs.hidden.includes(chip.dataset.id);
}

/* Commandes */
async function show(name) {
  view = name;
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
async function applyTheme() {
  const light = paintTheme(prefs.theme);
  await run("set_theme", { theme: prefs.theme, light });
}
// En mode « Comme Windows », suit le changement de thème du système.
systemLight.onchange = () => prefs.theme === "auto" && applyTheme();
for (const radio of document.getElementsByName("theme")) {
  radio.checked = radio.value === prefs.theme;
  radio.onchange = () => {
    prefs.theme = radio.value;
    savePrefs();
    applyTheme();
  };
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
const applyQuality = () => run("set_max_quality", { enabled: prefs.quality });
const applyPause = () => run("set_pause_on_switch", { enabled: prefs.pause });
const applyOnTop = () => run("set_always_on_top", { enabled: prefs.ontop });
bindSwitch("adblock", applyAdblock);
bindSwitch("quality", applyQuality);
bindSwitch("pause", applyPause);
bindSwitch("ontop", applyOnTop);
bindSwitch("resume");

// Windows garde ce réglage : on relit toujours son état réel.
const readAutostart = async () => ($("autostart").checked = await invoke("get_autostart").catch(() => false));
$("autostart").onchange = async (e) => {
  await run("set_autostart", { enabled: e.target.checked });
  readAutostart();
};

// Ces raccourcis valent quand l'interface a le focus ; shortcuts.rs couvre les services.
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && view === "settings") show("home");
  if (e.key === "F11") {
    e.preventDefault();
    if (!e.repeat) run("toggle_fullscreen");
  } else if (e.ctrlKey && !e.altKey && !e.shiftKey) {
    const service = SERVICES[/^Digit([1-9])$/.exec(e.code)?.[1] - 1];
    const key = e.key.toLowerCase();
    if (!service && !["h", "w", "r"].includes(key)) return;
    e.preventDefault();
    if (service) open(service.id);
    else if (key === "h") show("home");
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
setInterval(tick, 5000);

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
  $("update-text").textContent = `La version ${version} de Multi App est disponible.`;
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
  widen(featured());
  render(state);
  applyAdblock(); // avant tout : open() attend le bloqueur
  await applyTheme();
  await invoke("ui_ready");
  await Promise.all([applyQuality(), applyPause(), applyOnTop(), readAutostart()]);
  await listen("state", (e) => render(e.payload));
  render(await invoke("get_state"));
  $("version").textContent = `Version ${await window.__TAURI__.app.getVersion()}`;
  if (prefs.resume && !active) open(prefs.last);
  checkUpdate();
})();
