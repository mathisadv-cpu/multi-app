#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod adblock;
mod services;
#[cfg(windows)]
mod shortcuts;
#[cfg(windows)]
mod theme;

use std::collections::BTreeMap;
use std::sync::Mutex;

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

const PAUSE_JS: &str = "(function walk(root){root.querySelectorAll('*').forEach(e=>{\
if(e instanceof HTMLMediaElement)e.pause();if(e.shadowRoot)walk(e.shadowRoot)})})(document)";

type Result<T = ()> = std::result::Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Clone, Default, Serialize)]
struct Tab {
    loading: bool,
    title: String,
}

#[derive(Clone, Default, Serialize)]
struct Snapshot {
    active: Option<String>,
    open: BTreeMap<String, Tab>,
    #[serde(skip)]
    pause_on_switch: bool,
    #[serde(skip)]
    adblock: bool,
    #[serde(skip)]
    max_quality: bool,
    #[serde(skip)]
    light: bool,
    #[serde(skip)]
    theme: String,
}

#[derive(Default)]
struct Shell {
    state: Mutex<Snapshot>,
    /// Sérialise ouvertures et fermetures. Ne jamais le prendre depuis le thread principal.
    switching: Mutex<()>,
}

impl Shell {
    fn snapshot(&self) -> Snapshot {
        self.state.lock().unwrap().clone()
    }
}

/// Couleur affichée avant qu'une page ne se dessine (--bg dans ui/style.css).
fn backdrop(light: bool) -> Color {
    if light { Color(243, 238, 248, 255) } else { Color(21, 16, 28, 255) }
}

/// Modifie l'état puis prévient l'interface (hors verrou).
fn update(app: &AppHandle, change: impl FnOnce(&mut Snapshot)) {
    let shell = app.state::<Shell>();
    let snapshot = {
        let mut state = shell.state.lock().unwrap();
        change(&mut state);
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
    if window.is_fullscreen().map_err(err)? {
        return Ok(Rect { position: PhysicalPosition::new(0, 0).into(), size: size.into() });
    }
    let scale = window.scale_factor().map_err(err)?;
    let inset = if window.is_maximized().map_err(err)? { 0.0 } else { INSET };
    let origin: PhysicalPosition<i32> = LogicalPosition::new(RAIL, TITLEBAR).to_physical(scale);
    let margin: PhysicalSize<u32> = LogicalSize::new(RAIL + inset, TITLEBAR + inset).to_physical(scale);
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

fn create_service(app: &AppHandle, service: &'static Service) -> Result {
    let window = main_window(app)?;
    let url = Url::parse(service.url).map_err(err)?;
    let popup_app = app.clone();
    let options = app.state::<Shell>().snapshot();

    let mut builder = WebviewBuilder::new(service.id, WebviewUrl::External(url))
        .background_color(backdrop(options.light))
        .zoom_hotkeys_enabled(true)
        // Doit être identique sur toutes les webviews, qui partagent le même profil.
        .browser_extensions_enabled(true)
        .initialization_script(include_str!("twitch-mute.js"))
        .on_page_load(move |webview, payload| {
            let loading = matches!(payload.event(), PageLoadEvent::Started);
            update(webview.app_handle(), |s| {
                if let Some(tab) = s.open.get_mut(service.id) {
                    tab.loading = loading;
                }
            });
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

    if options.max_quality {
        builder = builder.initialization_script(include_str!("quality.js"));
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
        // Créer une vue remet le profil sur le thème de la fenêtre.
        theme::apply(app, &options.theme)?;
    }
    #[cfg(not(windows))]
    let _ = webview;
    Ok(())
}

/// Masque le service affiché, et met ses vidéos en pause si demandé.
fn leave_active(app: &AppHandle) {
    let state = app.state::<Shell>().snapshot();
    if let Some(webview) = state.active.and_then(|id| app.get_webview(&id)) {
        if state.pause_on_switch {
            let _ = webview.eval(PAUSE_JS);
        }
        let _ = webview.hide();
    }
}

fn do_open(app: &AppHandle, id: &str) -> Result {
    let service = services::find(id).ok_or("service inconnu")?;
    let shell = app.state::<Shell>();
    let _guard = shell.switching.lock().unwrap();

    if shell.snapshot().active.as_deref() != Some(service.id) {
        leave_active(app);
        update(app, |s| {
            s.active = Some(service.id.into());
            s.open.entry(service.id.into()).or_insert(Tab { loading: true, title: String::new() });
        });
        if app.get_webview(service.id).is_none() {
            if let Err(e) = create_service(app, service) {
                update(app, |s| {
                    s.active = None;
                    s.open.remove(service.id);
                });
                return Err(e);
            }
        }
        layout(app);
    }
    if let Some(webview) = app.get_webview(service.id) {
        webview.show().map_err(err)?;
        webview.set_focus().map_err(err)?;
    }
    Ok(())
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
    leave_active(app);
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
async fn set_theme(app: AppHandle, theme: String, light: bool) -> Result {
    {
        let shell = app.state::<Shell>();
        let mut state = shell.state.lock().unwrap();
        state.light = light;
        state.theme = theme.clone();
    }
    main_window(&app)?.set_background_color(Some(backdrop(light))).map_err(err)?;
    #[cfg(windows)]
    theme::apply(&app, &theme)?;
    #[cfg(not(windows))]
    let _ = theme;
    Ok(())
}

#[tauri::command]
async fn set_max_quality(app: AppHandle, enabled: bool) -> Result {
    let changed = {
        let shell = app.state::<Shell>();
        let mut state = shell.state.lock().unwrap();
        std::mem::replace(&mut state.max_quality, enabled) != enabled
    };
    // Comme pour le bloqueur, le script est fixé à la création de la vue.
    for id in ["youtube", "twitch"] {
        if changed && app.get_webview(id).is_some() {
            do_close(&app, id)?;
        }
    }
    Ok(())
}

#[tauri::command]
async fn set_always_on_top(app: AppHandle, enabled: bool) -> Result {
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

fn main() {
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
        .invoke_handler(tauri::generate_handler![
            get_state,
            open_service,
            go_home,
            close_service,
            navigate,
            toggle_fullscreen,
            set_pause_on_switch,
            set_adblock,
            set_theme,
            set_max_quality,
            set_always_on_top,
            get_autostart,
            set_autostart,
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
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => layout(window.app_handle()),
            // Quitter en plein écran ne doit pas mémoriser la taille de l'écran entier.
            WindowEvent::CloseRequested { .. } if window.is_fullscreen().unwrap_or(false) => {
                let _ = window.set_fullscreen(false);
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("impossible de démarrer Multi App");
}
