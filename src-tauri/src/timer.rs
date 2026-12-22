//! Minuteur de veille : met tout en pause et revient à l'accueil à l'heure choisie.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};

use crate::{do_close, do_home, update, Shell, PAUSE_JS};

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

pub fn set(app: &AppHandle, minutes: u64) {
    let end = (minutes > 0).then(|| now() + minutes.min(600) * 60_000);
    update(app, |s| s.timer_end = end);
    let Some(end) = end else { return };
    let app = app.clone();
    // Vérifier l'heure chaque seconde reste juste même si le PC s'est mis en veille.
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        if app.state::<Shell>().snapshot().timer_end != Some(end) {
            return; // annulé ou remplacé
        }
        if now() >= end {
            finish(&app);
            return;
        }
    });
}

fn finish(app: &AppHandle) {
    let open: Vec<String> = app.state::<Shell>().snapshot().open.into_keys().collect();
    for id in &open {
        if let Some(webview) = app.get_webview(id) {
            let _ = webview.eval(PAUSE_JS);
        }
    }
    let _ = do_home(app);
    update(app, |s| s.timer_end = None);
    // Un lecteur qui ignore la pause est fermé : le silence est le but du minuteur.
    std::thread::sleep(Duration::from_secs(4));
    for (id, tab) in app.state::<Shell>().snapshot().open {
        if tab.audible {
            let _ = do_close(app, &id);
        }
    }
}
