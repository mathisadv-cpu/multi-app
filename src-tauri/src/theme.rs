//! Thème clair ou sombre du profil WebView2, partagé par l'interface et tous les services.

use tauri::{AppHandle, Manager};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use windows::core::Interface;

use crate::{err, Result};

pub fn apply(app: &AppHandle, theme: &str) -> Result {
    let scheme = match theme {
        "light" => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT,
        "dark" => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK,
        "auto" => COREWEBVIEW2_PREFERRED_COLOR_SCHEME_AUTO,
        _ => return Err("thème inconnu".into()),
    };
    let main = app.get_webview("main").ok_or("interface introuvable")?;
    main.with_webview(move |platform| {
        let set = || unsafe {
            let webview = platform.controller().CoreWebView2()?.cast::<ICoreWebView2_13>()?;
            webview.Profile()?.SetPreferredColorScheme(scheme)
        };
        if let Err(e) = set() {
            eprintln!("thème non appliqué : {e}");
        }
    })
    .map_err(err)
}
