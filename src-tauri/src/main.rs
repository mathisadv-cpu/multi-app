#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod adblock;
mod services;
#[cfg(windows)]
mod shortcuts;
#[cfg(windows)]
mod sleep;
#[cfg(windows)]
mod sound;
mod link;
mod mini;
mod player;
mod timer;
#[cfg(windows)]
mod theme;

use std::collections::BTreeMap;
use std::sync::Mutex;

use player::Panel;
use serde::Serialize;
use services::{NewWindow, Service};
use tauri::{
    webview::{Color, NewWindowResponse, PageLoadEvent, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Rect, State,
    Url, WebviewUrl, Window, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;
use tauri_plugin_window_state::StateFlags;

// Dimensions logiques, à garder identiques aux variables de ui/style.css.
const RAIL: f64 = 76.0;
const TITLEBAR: f64 = 44.0;
const INSET: f64 = 8.0;
/// Volet du salon.
const PANEL: f64 = 330.0;

const PAUSE_JS: &str = "(function walk(root){root.querySelectorAll('*').forEach(e=>{\
if(e instanceof HTMLMediaElement)e.pause();if(e.shadowRoot)walk(e.shadowRoot)})})(document)";

type Result<T = ()> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Clone, Default, PartialEq, Serialize)]
struct Tab {
    loading: bool,
    title: String,
    audible: bool,
}

#[derive(Clone, Copy, PartialEq)]
struct PageOptions {
    zoom: f64,
    muted: bool,
}

/// Définition demandée aux lecteurs qui laissent le choix.
#[derive(Clone, Copy, Default, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Quality {
    /// Le site décide.
    #[default]
    Auto,
    /// Jusqu'à 1080p.
    High,
    /// La plus haute disponible, jusqu'à la 8K.
    Highest,
}

/// Rendu sonore, en décibels par bande (voir audio.js).
#[derive(Clone, Copy, Default, PartialEq, Serialize, serde::Deserialize)]
struct Sound {
    bass: f64,
    voice: f64,
    treble: f64,
    /// Rapproche les passages forts et faibles.
    level: bool,
}

impl Sound {
    fn json(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    fn apply(&self, webview: &tauri::Webview) {
        let _ = webview.eval(format!("window.__multiappSound?.({})", self.json()));
    }
}

/// Genre de vidéo pour lequel le réseau de l'upscaler est entraîné.
#[derive(Clone, Copy, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Content {
    Auto,
    Drawn,
    Filmed,
}

/// Amélioration des vidéos par la carte graphique ; chaque réglage est décrit dans upscale.js.
#[derive(Clone, Copy, PartialEq, Serialize, serde::Deserialize)]
struct Upscale {
    factor: f64,
    ai: [f64; 3],
    content: Content,
    memory: bool,
    recall: f64,
    sharp: f64,
    clean: f64,
    shrink: bool,
    fps: u32,
    times: u32,
    refine: f64,
    compact: bool,
}

impl Default for Upscale {
    fn default() -> Self {
        Self {
            factor: 1.0,
            ai: [0.0; 3],
            content: Content::Drawn,
            memory: false,
            recall: 1.0,
            sharp: 0.0,
            clean: 0.0,
            shrink: false,
            fps: 0,
            times: 0,
            refine: 0.0,
            compact: false,
        }
    }
}

impl Upscale {
    fn json(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    /// Le moteur et ses réseaux de neurones, prêts à être injectés dans une page.
    fn engine(&self) -> String {
        let page = include_str!("upscale.js").replacen("= __UPSCALE__", &format!("= {}", self.json()), 1);
        format!("(() => {{\n{}\n{}\n{page}\n}})();", include_str!("../../ui/networks.js"), include_str!("../../ui/upscaler.js"))
    }

    fn apply(&self, webview: &tauri::Webview) {
        let _ = webview.eval(format!("window.__multiappUpscale?.({})", self.json()));
    }

    /// Page chargée sans le moteur, car les options étaient coupées : on l'ajoute au premier besoin.
    fn install(&self, webview: &tauri::Webview) {
        if *self != Self::default() {
            let _ = webview.eval(format!("if (!window.__multiappUpscale) {}", self.engine()));
        }
        self.apply(webview);
    }
}

#[derive(Clone, Default, PartialEq, Serialize)]
struct Snapshot {
    active: Option<String>,
    open: BTreeMap<String, Tab>,
    #[serde(skip)]
    pause_on_switch: bool,
    #[serde(skip)]
    adblock: bool,
    #[serde(skip)]
    quality: Quality,
    /// À définition égale, prendre la version la moins compressée.
    #[serde(skip)]
    best_source: bool,
    #[serde(skip)]
    sound: Sound,
    #[serde(skip)]
    upscale: Upscale,
    /// Couleur affichée avant qu'une page ne se dessine (--bg dans ui/style.css).
    #[serde(skip)]
    backdrop: (u8, u8, u8),
    #[serde(skip)]
    theme: String,
    #[serde(skip)]
    sleep: bool,
    /// Économie d'énergie : ferme les services restés masqués (voir sleep.rs).
    #[serde(skip)]
    saver: bool,
    /// Où reprendre un service fermé par l'économie d'énergie.
    #[serde(skip)]
    resume: BTreeMap<String, Url>,
    #[serde(skip)]
    on_top: bool,
    /// Services affichés, dans l'ordre choisi : Ctrl+1 ouvre le premier.
    #[serde(skip)]
    order: Vec<&'static str>,
    #[serde(skip)]
    pages: BTreeMap<String, PageOptions>,
    mini: bool,
    panel: Panel,
    /// Fin du minuteur de veille, en millisecondes depuis 1970.
    timer_end: Option<u64>,
    /// Nombre de fois où chaque service a été quitté : annule les mises en veille périmées.
    #[serde(skip)]
    departures: BTreeMap<String, u64>,
}

#[derive(Default)]
struct Shell {
    state: Mutex<Snapshot>,
    /// Sérialise ouvertures et fermetures. Ne jamais le prendre depuis le thread principal.
    switching: Mutex<()>,
    before_mini: Mutex<Option<mini::Geometry>>,
}

impl Shell {
    fn snapshot(&self) -> Snapshot {
        self.state.lock().unwrap().clone()
    }
}

fn color((r, g, b): (u8, u8, u8)) -> Color {
    Color(r, g, b, 255)
}

/// Modifie l'état puis prévient l'interface (hors verrou).
fn update(app: &AppHandle, change: impl FnOnce(&mut Snapshot)) {
    let shell = app.state::<Shell>();
    let snapshot = {
        let mut state = shell.state.lock().unwrap();
        let before = state.clone();
        change(&mut state);
        if *state == before {
            return;
        }
        state.clone()
    };
    let _ = app.emit_to("main", "state", snapshot);
}

fn main_window(app: &AppHandle) -> Result<Window> {
    app.get_window("main").ok_or_else(|| "fenêtre introuvable".into())
}

/// Zone occupée par un service : toute la fenêtre en plein écran, sinon le cadre.
fn service_bounds(window: &Window) -> Result<Rect> {
    let size = window.inner_size().map_err(err)?;
    let scale = window.scale_factor().map_err(err)?;
    let Snapshot { mini, panel, .. } = window.state::<Shell>().snapshot();
    let (left, top, mut right, bottom) = if window.is_fullscreen().map_err(err)? {
        (0.0, 0.0, 0.0, 0.0)
    } else if mini {
        (mini::BORDER, mini::BAR, mini::BORDER, mini::BORDER)
    } else {
        let inset = if window.is_maximized().map_err(err)? { 0.0 } else { INSET };
        (RAIL, TITLEBAR, inset, inset)
    };
    let full = top == 0.0;
    if !mini && (panel == Panel::Pinned || (panel == Panel::Open && !full)) {
        right = PANEL;
    }
    let origin: PhysicalPosition<i32> = LogicalPosition::new(left, top).to_physical(scale);
    let margin: PhysicalSize<u32> = LogicalSize::new(left + right, top + bottom).to_physical(scale);
    let size = PhysicalSize::new(
        size.width.saturating_sub(margin.width).max(1),
        size.height.saturating_sub(margin.height).max(1),
    );
    Ok(Rect { position: origin.into(), size: size.into() })
}

fn layout(app: &AppHandle) {
    let Some(id) = app.state::<Shell>().snapshot().active else { return };
    if let (Ok(window), Some(webview)) = (main_window(app), app.get_webview(&id)) {
        if let Ok(bounds) = service_bounds(&window) {
            let _ = webview.set_bounds(bounds);
        }
    }
}

fn create_service(app: &AppHandle, service: &'static Service, url: Url) -> Result {
    let window = main_window(app)?;
    let popup_app = app.clone();
    let options = app.state::<Shell>().snapshot();

    let mut builder = WebviewBuilder::new(service.id, WebviewUrl::External(url))
        .background_color(color(options.backdrop))
        .zoom_hotkeys_enabled(true)
        // Doit être identique sur toutes les webviews, qui partagent le même profil.
        .browser_extensions_enabled(true)
        .initialization_script(include_str!("twitch-mute.js"))
        .initialization_script_for_all_frames(player::SCRIPT)
        .on_page_load(move |webview, payload| {
            let loading = matches!(payload.event(), PageLoadEvent::Started);
            update(webview.app_handle(), |s| {
                if let Some(tab) = s.open.get_mut(service.id) {
                    tab.loading = loading;
                }
            });
            if loading {
                return;
            }
            let state = webview.state::<Shell>().snapshot();
            if state.mini {
                mini::frame_player(webview.app_handle(), service.id, true);
            }
            // Les scripts datent de la création de la vue : les réglages ont pu changer depuis.
            if service.sound() {
                state.sound.apply(&webview);
            }
            if service.upscale() {
                state.upscale.install(&webview);
            }
        })
        .on_document_title_changed(move |webview, title| {
            update(webview.app_handle(), |s| {
                if let Some(tab) = s.open.get_mut(service.id) {
                    tab.title = title;
                }
            });
        })
        .on_new_window(move |url, features| {
            match services::route_new_window(service, &url, features.size().is_some()) {
                NewWindow::Popup => return NewWindowResponse::Allow,
                NewWindow::SameView => {
                    if let Some(webview) = popup_app.get_webview(service.id) {
                        let _ = webview.navigate(url);
                    }
                }
                NewWindow::SystemBrowser => {
                    let _ = popup_app.opener().open_url(url.as_str(), None::<&str>);
                }
                NewWindow::Block => {}
            }
            NewWindowResponse::Deny
        });

    let limit = match options.quality {
        Quality::Auto => None,
        Quality::High => Some("1080"),
        Quality::Highest => Some("Infinity"),
    };
    if let Some(limit) = limit {
        let script = include_str!("quality.js").replacen("= __LIMIT__", &format!("= {limit}"), 1);
        builder = builder.initialization_script(script.replacen("= __SOURCE__", &format!("= {}", options.best_source), 1));
    }
    if options.quality == Quality::Highest && service.fake_screen() {
        let domains = serde_json::to_string(service.domains).map_err(err)?;
        // Tous les cadres : certains lecteurs sont dans une iframe.
        builder = builder.initialization_script_for_all_frames(
            include_str!("screen.js").replacen("= __DOMAINS__", &format!("= {domains}"), 1),
        );
    }
    // Le moteur pèse lourd : une page n'en reçoit une copie que si une option s'en sert.
    if service.upscale() && options.upscale != Upscale::default() {
        builder = builder.initialization_script(options.upscale.engine());
    }
    if service.sound() {
        builder = builder.initialization_script(
            include_str!("audio.js").replacen("= __SOUND__", &format!("= {}", options.sound.json()), 1),
        );
    }
    // Twitch colle ses pubs dans le flux vidéo : uBlock ne peut pas les retirer.
    // Script MIT figé, https://github.com/pixeltris/TwitchAdSolutions (commit c51ef2fe8f).
    if service.id == "twitch" && options.adblock {
        builder = builder.initialization_script(include_str!("../vendor/twitch-ad-solutions/vaft.user.js"));
    }

    let bounds = service_bounds(&window)?;
    let webview = window.add_child(builder, bounds.position, bounds.size).map_err(err)?;

    #[cfg(windows)]
    {
        shortcuts::attach(&webview);
        sound::attach(&webview, service.id);
        // Créer une vue remet le profil sur le thème de la fenêtre.
        theme::apply(app, &options.theme)?;
        apply_page_options(app, service.id);
    }
    #[cfg(not(windows))]
    let _ = webview;
    Ok(())
}

fn apply_page_options(app: &AppHandle, id: &str) {
    let options = app.state::<Shell>().snapshot().pages.get(id).copied();
    if let (Some(webview), Some(options)) = (app.get_webview(id), options) {
        let _ = webview.set_zoom(options.zoom);
        #[cfg(windows)]
        sound::set_muted(&webview, options.muted);
    }
}

/// Masque un service, met ses vidéos en pause si demandé, puis prévoit sa mise en veille.
fn leave(app: &AppHandle, id: &str) {
    let Some(webview) = app.get_webview(id) else { return };
    if app.state::<Shell>().snapshot().pause_on_switch {
        let _ = webview.eval(PAUSE_JS);
    }
    let departure = {
        let shell = app.state::<Shell>();
        let mut state = shell.state.lock().unwrap();
        let count = state.departures.entry(id.into()).or_default();
        *count += 1;
        *count
    };
    let _ = webview.hide();
    #[cfg(windows)]
    sleep::schedule(app, id, departure);
}

fn do_open(app: &AppHandle, id: &str) -> Result {
    do_open_page(app, id, None)
}

/// Affiche un service, sur la page demandée ou là où il en était.
fn do_open_page(app: &AppHandle, id: &str, page: Option<Url>) -> Result {
    let service = services::find(id).ok_or("service inconnu")?;
    let shell = app.state::<Shell>();
    let _guard = shell.switching.lock().unwrap();

    let previous = shell.snapshot().active;
    if previous.as_deref() != Some(service.id) {
        update(app, |s| {
            s.active = Some(service.id.into());
            s.open.entry(service.id.into()).or_insert(Tab { loading: true, ..Default::default() });
        });
    }
    match (app.get_webview(service.id), page) {
        (Some(webview), Some(page)) => webview.navigate(page).map_err(err)?,
        (Some(_), None) => {}
        (None, page) => {
            let resume = shell.state.lock().unwrap().resume.remove(service.id);
            let url = page.or(resume).map_or_else(|| Url::parse(service.url).map_err(err), Ok)?;
            if let Err(e) = create_service(app, service, url) {
                update(app, |s| {
                    s.active = previous;
                    s.open.remove(service.id);
                });
                return Err(e);
            }
        }
    }
    // D'un bloc sur le thread principal, le nouveau service d'abord : l'accueil n'apparaît pas entre les deux.
    let handle = app.clone();
    app.run_on_main_thread(move || {
        layout(&handle);
        if let Some(webview) = handle.get_webview(service.id) {
            let _ = webview.show();
            #[cfg(windows)]
            sleep::lighten(&webview, false);
            let _ = webview.set_focus();
            mini::frame_player(&handle, service.id, handle.state::<Shell>().snapshot().mini);
        }
        if let Some(id) = previous.filter(|id| id != service.id) {
            leave(&handle, &id);
        }
    })
    .map_err(err)
}

fn do_home(app: &AppHandle) -> Result {
    let shell = app.state::<Shell>();
    let _guard = shell.switching.lock().unwrap();
    show_home(app)
}

fn show_home(app: &AppHandle) -> Result {
    let window = main_window(app)?;
    if window.is_fullscreen().map_err(err)? {
        window.set_fullscreen(false).map_err(err)?;
    }
    mini::leave(app)?;
    if let Some(id) = app.state::<Shell>().snapshot().active {
        leave(app, &id);
    }
    update(app, |s| s.active = None);
    app.get_webview("main").ok_or("interface introuvable")?.set_focus().map_err(err)
}

fn do_close(app: &AppHandle, id: &str) -> Result {
    let service = services::find(id).ok_or("service inconnu")?;
    let shell = app.state::<Shell>();
    let _guard = shell.switching.lock().unwrap();
    if shell.snapshot().active.as_deref() == Some(service.id) {
        show_home(app)?;
    }
    if let Some(webview) = app.get_webview(service.id) {
        webview.close().map_err(err)?;
    }
    update(app, |s| {
        s.open.remove(service.id);
    });
    Ok(())
}

/// Ferme un service resté masqué, en retenant sa page. Renvoie faux s'il faut réessayer plus tard.
fn close_idle(app: &AppHandle, id: &str, departure: u64) -> bool {
    let Some(service) = services::find(id) else { return true };
    let shell = app.state::<Shell>();
    let _guard = shell.switching.lock().unwrap();
    let state = shell.snapshot();
    let Some(webview) = app.get_webview(id) else { return true };
    // Revenu à l'écran entre-temps : le prochain départ lancera un nouveau décompte.
    if state.active.as_deref() == Some(id) || state.departures.get(id) != Some(&departure) {
        return true;
    }
    if !state.saver || state.open.get(id).is_some_and(|tab| tab.audible) {
        return false;
    }
    let page = webview.url().ok().and_then(|url| services::own_page(service, url.as_str()));
    if webview.close().is_err() {
        return false;
    }
    update(app, |s| {
        s.open.remove(id);
        s.resume.extend(page.map(|page| (id.to_owned(), page)));
    });
    true
}

fn do_fullscreen(app: &AppHandle) -> Result {
    let window = main_window(app)?;
    let fullscreen = window.is_fullscreen().map_err(err)?;
    window.set_fullscreen(!fullscreen).map_err(err)
}

// Commandes asynchrones : créer une webview depuis le thread principal bloquerait WebView2.

#[tauri::command]
fn get_state(shell: State<'_, Shell>) -> Snapshot {
    shell.snapshot()
}

#[tauri::command]
async fn open_service(app: AppHandle, id: String) -> Result {
    do_open(&app, &id)
}

#[tauri::command]
async fn go_home(app: AppHandle) -> Result {
    do_home(&app)
}

#[tauri::command]
async fn close_service(app: AppHandle, id: String) -> Result {
    do_close(&app, &id)
}

#[tauri::command]
async fn navigate(app: AppHandle, action: String) -> Result {
    let Some(id) = app.state::<Shell>().snapshot().active else { return Ok(()) };
    let webview = app.get_webview(&id).ok_or("service fermé")?;
    match action.as_str() {
        "back" => webview.eval("history.back()"),
        "forward" => webview.eval("history.forward()"),
        "reload" => webview.reload(),
        "start" => {
            let service = services::find(&id).ok_or("service inconnu")?;
            webview.navigate(Url::parse(service.url).map_err(err)?)
        }
        _ => return Err("action inconnue".into()),
    }
    .map_err(err)
}

#[tauri::command]
async fn toggle_fullscreen(app: AppHandle) -> Result {
    do_fullscreen(&app)
}

#[tauri::command]
async fn search_service(app: AppHandle, id: String, query: String) -> Result {
    let service = services::find(&id).ok_or("service inconnu")?;
    let url = services::search_url(service, &query).ok_or("recherche impossible sur ce service")?;
    do_open_page(&app, &id, Some(url))
}

#[tauri::command]
async fn open_page(app: AppHandle, id: String, url: String) -> Result {
    let service = services::find(&id).ok_or("service inconnu")?;
    let url = services::own_page(service, &url).ok_or("adresse refusée")?;
    do_open_page(&app, &id, Some(url))
}

/// Adresse de la page affichée, si elle peut devenir un favori.
#[tauri::command]
async fn current_page(app: AppHandle) -> Result<Option<String>> {
    let Some(id) = app.state::<Shell>().snapshot().active else { return Ok(None) };
    let service = services::find(&id).ok_or("service inconnu")?;
    let url = app.get_webview(&id).ok_or("service fermé")?.url().map_err(err)?;
    Ok(services::own_page(service, url.as_str()).map(String::from))
}

#[tauri::command]
async fn set_page_options(app: AppHandle, id: String, zoom: f64, muted: bool) -> Result {
    let service = services::find(&id).ok_or("service inconnu")?;
    let options = PageOptions { zoom: zoom.clamp(0.5, 2.0), muted };
    app.state::<Shell>().state.lock().unwrap().pages.insert(id, options);
    apply_page_options(&app, service.id);
    Ok(())
}

#[tauri::command]
fn set_order(shell: State<'_, Shell>, ids: Vec<String>) {
    let order = ids.iter().filter_map(|id| services::find(id)).map(|s| s.id).collect();
    shell.state.lock().unwrap().order = order;
}

#[tauri::command]
async fn set_mini(app: AppHandle, enabled: bool, corner: String) -> Result {
    if enabled { mini::enter(&app, &corner) } else { mini::leave(&app) }
}

/// Zéro minute annule le minuteur.
#[tauri::command]
fn set_timer(app: AppHandle, minutes: u64) {
    timer::set(&app, minutes);
}

#[tauri::command]
fn set_sleep(shell: State<'_, Shell>, enabled: bool) {
    shell.state.lock().unwrap().sleep = enabled;
}

#[tauri::command]
fn set_saver(shell: State<'_, Shell>, enabled: bool) {
    shell.state.lock().unwrap().saver = enabled;
}

#[tauri::command]
fn set_pause_on_switch(shell: State<'_, Shell>, enabled: bool) {
    shell.state.lock().unwrap().pause_on_switch = enabled;
}

/// Active ou coupe le bloqueur, puis recharge les services ouverts pour l'appliquer.
#[tauri::command]
async fn set_adblock(app: AppHandle, enabled: bool) -> Result {
    #[cfg(windows)]
    adblock::apply(&app, enabled)?;
    let changed = {
        let shell = app.state::<Shell>();
        let mut state = shell.state.lock().unwrap();
        std::mem::replace(&mut state.adblock, enabled) != enabled
    };
    // Le script de Twitch est fixé à la création de sa vue : il faut la recréer.
    if changed && app.get_webview("twitch").is_some() {
        do_close(&app, "twitch")?;
    }
    for id in app.state::<Shell>().snapshot().open.keys() {
        if let Some(webview) = app.get_webview(id) {
            webview.reload().map_err(err)?;
        }
    }
    Ok(())
}

/// Applique le thème à l'interface et aux sites qui suivent celui du système.
#[tauri::command]
async fn set_theme(app: AppHandle, theme: String, backdrop: (u8, u8, u8)) -> Result {
    {
        let shell = app.state::<Shell>();
        let mut state = shell.state.lock().unwrap();
        state.backdrop = backdrop;
        state.theme = theme.clone();
    }
    main_window(&app)?.set_background_color(Some(color(backdrop))).map_err(err)?;
    #[cfg(windows)]
    theme::apply(&app, &theme)?;
    #[cfg(not(windows))]
    let _ = theme;
    Ok(())
}

#[tauri::command]
async fn set_quality(app: AppHandle, quality: Quality, best_source: bool) -> Result {
    let before = {
        let shell = app.state::<Shell>();
        let mut state = shell.state.lock().unwrap();
        (std::mem::replace(&mut state.quality, quality), std::mem::replace(&mut state.best_source, best_source))
    };
    let (before, source_changed) = (before.0, before.1 != best_source && quality != Quality::Auto);
    // Comme pour le bloqueur, les scripts sont fixés à la création de la vue.
    let screen_changed = (before == Quality::Highest) != (quality == Quality::Highest);
    for service in services::SERVICES {
        let concerned = match service.id {
            "youtube" => before != quality || source_changed,
            "twitch" => before != quality,
            _ => screen_changed && service.fake_screen(),
        };
        if concerned && app.get_webview(service.id).is_some() {
            do_close(&app, service.id)?;
        }
    }
    Ok(())
}

#[tauri::command]
async fn set_sound(app: AppHandle, sound: Sound) -> Result {
    let band = |gain: f64| if gain.is_finite() { gain.clamp(-12.0, 12.0) } else { 0.0 };
    let sound = Sound { bass: band(sound.bass), voice: band(sound.voice), treble: band(sound.treble), ..sound };
    app.state::<Shell>().state.lock().unwrap().sound = sound;
    for service in services::SERVICES.iter().filter(|s| s.sound()) {
        if let Some(webview) = app.get_webview(service.id) {
            sound.apply(&webview);
        }
    }
    Ok(())
}

#[tauri::command]
async fn set_upscale(app: AppHandle, upscale: Upscale) -> Result {
    if [upscale.factor, upscale.recall, upscale.sharp, upscale.clean, upscale.refine].iter().chain(&upscale.ai).any(|n| !n.is_finite()) {
        return Err("réglage invalide".into());
    }
    let upscale = Upscale {
        factor: upscale.factor.clamp(1.0, 8.0),
        ai: upscale.ai.map(|n| n.max(0.0)),
        content: upscale.content,
        memory: upscale.memory,
        recall: upscale.recall.max(1.0),
        sharp: upscale.sharp.clamp(0.0, 1.0),
        clean: upscale.clean.clamp(0.0, 1.0),
        shrink: upscale.shrink,
        fps: upscale.fps.min(240),
        times: upscale.times.min(8),
        refine: upscale.refine.max(0.0),
        compact: upscale.compact,
    };
    app.state::<Shell>().state.lock().unwrap().upscale = upscale;
    for service in services::SERVICES.iter().filter(|s| s.upscale()) {
        if let Some(webview) = app.get_webview(service.id) {
            upscale.install(&webview);
        }
    }
    Ok(())
}

#[tauri::command]
async fn set_always_on_top(app: AppHandle, enabled: bool) -> Result {
    app.state::<Shell>().state.lock().unwrap().on_top = enabled;
    main_window(&app)?.set_always_on_top(enabled).map_err(err)
}

#[tauri::command]
async fn get_autostart(app: AppHandle) -> Result<bool> {
    app.autolaunch().is_enabled().map_err(err)
}

#[tauri::command]
async fn set_autostart(app: AppHandle, enabled: bool) -> Result {
    let autostart = app.autolaunch();
    if enabled { autostart.enable() } else { autostart.disable() }.map_err(err)
}

/// L'interface est dessinée dans le bon thème : la fenêtre peut apparaître sans flash.
#[tauri::command]
async fn ui_ready(app: AppHandle) -> Result {
    main_window(&app)?.show().map_err(err)
}

/// Version disponible, s'il y en a une plus récente.
#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<String>> {
    let update = app.updater().map_err(err)?.check().await.map_err(err)?;
    Ok(update.map(|u| u.version))
}

/// Télécharge, vérifie la signature et installe. L'installateur relance ensuite l'app.
#[tauri::command]
async fn install_update(app: AppHandle) -> Result {
    let update = app.updater().map_err(err)?.check().await.map_err(err)?;
    match update {
        Some(update) => update.download_and_install(|_, _| {}, || {}).await.map_err(err),
        None => Ok(()),
    }
}

/// Présent dans le dossier de l'app quand l'accélération matérielle est coupée.
/// WebView2 lit ce choix à son démarrage : il doit être connu avant l'interface.
const NO_GPU: &str = "no-gpu";

#[derive(Serialize)]
struct Gpu {
    /// En service depuis le démarrage.
    active: bool,
    /// Choix pour le prochain démarrage.
    wanted: bool,
}

struct GpuActive(bool);

#[tauri::command]
fn get_gpu(app: AppHandle, active: State<'_, GpuActive>) -> Result<Gpu> {
    let marker = app.path().app_local_data_dir().map_err(err)?.join(NO_GPU);
    Ok(Gpu { active: active.0, wanted: !marker.exists() })
}

#[tauri::command]
fn set_gpu(app: AppHandle, enabled: bool) -> Result {
    let folder = app.path().app_local_data_dir().map_err(err)?;
    let marker = folder.join(NO_GPU);
    if !enabled {
        std::fs::create_dir_all(&folder).map_err(err)?;
        std::fs::write(marker, "").map_err(err)
    } else if marker.exists() {
        std::fs::remove_file(marker).map_err(err)
    } else {
        Ok(())
    }
}

#[tauri::command]
async fn restart(app: AppHandle) {
    app.restart()
}

/// Coupe la carte graphique pour l'interface et tous les services, qui partagent le même moteur.
fn start_gpu(identifier: &str) -> bool {
    const ARGS: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
    const OFF: &str = "--disable-gpu";
    // Un redémarrage hérite des variables de l'ancienne instance : repartir sans l'option.
    let given = std::env::var(ARGS).unwrap_or_default();
    let mut args: Vec<&str> = given.split_whitespace().filter(|a| *a != OFF).collect();
    let off = std::env::var_os("LOCALAPPDATA").is_some_and(|dir| std::path::Path::new(&dir).join(identifier).join(NO_GPU).exists());
    if off {
        args.push(OFF);
    }
    if args.is_empty() {
        std::env::remove_var(ARGS);
    } else {
        std::env::set_var(ARGS, args.join(" "));
    }
    !off
}

fn main() {
    let context = tauri::generate_context!();
    let gpu = start_gpu(&context.config().identifier);
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Ok(window) = main_window(app) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
        .manage(Shell::default())
        .manage(link::Link::default())
        .manage(GpuActive(gpu))
        .invoke_handler(tauri::generate_handler![
            get_state,
            open_service,
            go_home,
            close_service,
            navigate,
            toggle_fullscreen,
            set_pause_on_switch,
            set_sleep,
            player::set_panel,
            player::player_state,
            player::player_apply,
            link::link_start,
            link::link_friends,
            link::link_connect,
            link::link_send,
            set_saver,
            search_service,
            open_page,
            current_page,
            set_page_options,
            set_order,
            set_mini,
            set_timer,
            set_adblock,
            set_theme,
            set_quality,
            set_sound,
            set_upscale,
            set_always_on_top,
            get_autostart,
            set_autostart,
            get_gpu,
            set_gpu,
            restart,
            ui_ready,
            check_update,
            install_update
        ])
        .setup(|app| {
            // Filet de sécurité : la fenêtre s'affiche même si l'interface ne répond pas.
            let window = main_window(app.handle())?;
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(4));
                let _ = window.show();
            });
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Réduire la fenêtre annonce une taille nulle : ne pas écraser la page du service.
            WindowEvent::Resized(size) if size.width == 0 || size.height == 0 => {}
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => layout(window.app_handle()),
            // Quitter en mini-lecteur : retrouver d'abord la vraie taille, qui sera mémorisée.
            WindowEvent::CloseRequested { api, .. } if window.state::<Shell>().snapshot().mini => {
                api.prevent_close();
                let app = window.app_handle().clone();
                std::thread::spawn(move || {
                    let _ = mini::leave(&app);
                    let _ = main_window(&app).map(|w| w.close());
                });
            }
            // Quitter en plein écran ne doit pas mémoriser la taille de l'écran entier.
            WindowEvent::CloseRequested { .. } if window.is_fullscreen().unwrap_or(false) => {
                let _ = window.set_fullscreen(false);
            }
            _ => {}
        })
        .run(context)
        .expect("impossible de démarrer Rust Multi App");
}
