//! Met en veille un service resté masqué : ses scripts s'arrêtent et sa mémoire est libérée.
//! WebView2 le réveille tout seul dès qu'il redevient visible.

use std::time::Duration;

use tauri::{AppHandle, Manager, Webview};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, TrySuspendCompletedHandler};
use windows::core::{Interface, BOOL};

use crate::{sound, Shell};

/// Laisse le temps des allers-retours rapides entre deux services.
const DELAY: Duration = Duration::from_secs(20);
/// Économie d'énergie : temps avant de fermer un service masqué.
const IDLE: Duration = Duration::from_secs(if cfg!(debug_assertions) { 30 } else { 10 * 60 });
const RETRY: Duration = Duration::from_secs(if cfg!(debug_assertions) { 5 } else { 60 });

pub fn schedule(app: &AppHandle, id: &str, departure: u64) {
    let (app, id) = (app.clone(), id.to_owned());
    {
        let (app, id) = (app.clone(), id.clone());
        std::thread::spawn(move || {
            std::thread::sleep(IDLE);
            // Il joue encore du son, ou l'option est coupée : on regarde de nouveau plus tard.
            while !crate::close_idle(&app, &id, departure) {
                std::thread::sleep(RETRY);
            }
        });
    }
    std::thread::spawn(move || {
        std::thread::sleep(DELAY);
        let state = app.state::<Shell>().snapshot();
        let still_hidden = state.active.as_deref() != Some(&id) && state.departures.get(&id) == Some(&departure);
        // Même sans mise en veille, une page masquée rend la mémoire dont elle peut se passer.
        if let Some(webview) = app.get_webview(&id).filter(|_| still_hidden) {
            lighten(&webview, true);
        }
        // Sans pause automatique, l'utilisateur veut peut-être garder le son en fond.
        if !still_hidden || !state.sleep || !state.pause_on_switch {
            return;
        }
        if let Some(webview) = app.get_webview(&id) {
            let _ = webview.with_webview(|platform| {
                if let Err(e) = unsafe { suspend(&platform.controller()) } {
                    eprintln!("mise en veille impossible : {e}");
                }
            });
        }
    });
}

/// Demande au moteur de garder le moins possible en mémoire (caches, images décodées), sans rien arrêter.
pub fn lighten(webview: &Webview, light: bool) {
    let level = if light { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
    let _ = webview.with_webview(move |platform| {
        let set = || unsafe {
            let controller = platform.controller();
            let mut visible = BOOL(0);
            controller.IsVisible(&mut visible)?;
            // Rouverte entre-temps : elle a de nouveau besoin de toute sa mémoire.
            if light && visible.as_bool() {
                return Ok(());
            }
            controller.CoreWebView2()?.cast::<ICoreWebView2_19>()?.SetMemoryUsageTargetLevel(level)
        };
        if let Err(e) = set() {
            eprintln!("mémoire non allégée : {e}");
        }
    });
}

unsafe fn suspend(controller: &ICoreWebView2Controller) -> windows::core::Result<()> {
    let mut visible = BOOL(0);
    controller.IsVisible(&mut visible)?;
    let webview = controller.CoreWebView2()?;
    if visible.as_bool() || sound::playing(&webview)? {
        return Ok(());
    }
    let done = TrySuspendCompletedHandler::create(Box::new(|_, asleep| {
        if cfg!(debug_assertions) {
            eprintln!("mise en veille : {asleep}");
        }
        Ok(())
    }));
    webview.cast::<ICoreWebView2_3>()?.TrySuspend(&done)
}
