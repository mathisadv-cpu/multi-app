//! Met en veille un service resté masqué : ses scripts s'arrêtent et sa mémoire est libérée.
//! WebView2 le réveille tout seul dès qu'il redevient visible.

use std::time::Duration;

use tauri::{AppHandle, Manager};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, TrySuspendCompletedHandler};
use windows::core::{Interface, BOOL};

use crate::{sound, Shell};

/// Laisse le temps des allers-retours rapides entre deux services.
const DELAY: Duration = Duration::from_secs(20);

pub fn schedule(app: &AppHandle, id: &str, departure: u64) {
    let (app, id) = (app.clone(), id.to_owned());
    std::thread::spawn(move || {
        std::thread::sleep(DELAY);
        let state = app.state::<Shell>().snapshot();
        let still_hidden = state.active.as_deref() != Some(&id) && state.departures.get(&id) == Some(&departure);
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
