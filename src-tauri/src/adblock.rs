//! Installe et active uBlock Origin Lite dans le profil WebView2 commun à tous les services.

use std::{fs, path::PathBuf, sync::mpsc, time::Duration};

use tauri::{webview::PlatformWebview, AppHandle, Manager};
use webview2_com::{
    take_pwstr,
    BrowserExtensionEnableCompletedHandler, Microsoft::Web::WebView2::Win32::*,
    ProfileAddBrowserExtensionCompletedHandler, ProfileGetBrowserExtensionsCompletedHandler,
};
use windows::core::{Interface, BOOL, HSTRING, PWSTR};

use crate::{err, Result};

type Done = mpsc::Sender<windows::core::Result<()>>;

/// À appeler hors du thread principal : attend la réponse de WebView2.
pub fn apply(app: &AppHandle, enabled: bool) -> Result {
    let source = extension_dir(app)?;
    let version = bundled_version(&source)?;
    let marker = app.path().app_local_data_dir().map_err(err)?.join("ublock-version");
    // Après une mise à jour de l'app, l'extension doit être rechargée avec ses nouveaux filtres.
    let up_to_date = fs::read_to_string(&marker).is_ok_and(|v| v == version);

    let (done, result) = mpsc::channel();
    let main = app.get_webview("main").ok_or("interface introuvable")?;
    main.with_webview(move |platform| {
        let failed = done.clone();
        if let Err(e) = start(&platform, HSTRING::from(source.as_path()), up_to_date, enabled, done) {
            let _ = failed.send(Err(e));
        }
    })
    .map_err(err)?;

    result.recv_timeout(Duration::from_secs(20)).map_err(|_| "le bloqueur ne répond pas")?.map_err(err)?;
    if enabled {
        fs::write(marker, version).map_err(err)?;
    }
    Ok(())
}

fn extension_dir(app: &AppHandle) -> Result<PathBuf> {
    let dir = app.path().resource_dir().map_err(err)?.join("ublock");
    // WebView2 refuse les chemins « \\?\ ».
    let text = dir.to_string_lossy();
    Ok(PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text)))
}

fn bundled_version(dir: &std::path::Path) -> Result<String> {
    let manifest = fs::read(dir.join("manifest.json")).map_err(err)?;
    let manifest: serde_json::Value = serde_json::from_slice(&manifest).map_err(err)?;
    Ok(manifest["version"].as_str().ok_or("version du bloqueur introuvable")?.to_owned())
}

fn start(
    platform: &PlatformWebview,
    source: HSTRING,
    up_to_date: bool,
    enabled: bool,
    done: Done,
) -> windows::core::Result<()> {
    unsafe {
        let profile = platform
            .controller()
            .CoreWebView2()?
            .cast::<ICoreWebView2_13>()?
            .Profile()?
            .cast::<ICoreWebView2Profile7>()?;
        let owner = profile.clone();
        let on_list = ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |status, list| {
            let outcome = status.and_then(|()| {
                let installed = match list {
                    Some(list) => find(&list)?,
                    None => None,
                };
                match installed {
                    Some(extension) if up_to_date || !enabled => enable(&extension, enabled, done.clone()),
                    None if !enabled => {
                        let _ = done.send(Ok(()));
                        Ok(())
                    }
                    _ => install(&owner, &source, done.clone()),
                }
            });
            if let Err(e) = outcome {
                let _ = done.send(Err(e));
            }
            Ok(())
        }));
        profile.GetBrowserExtensions(&on_list)
    }
}

/// WebView2 liste aussi ses extensions internes : on repère la nôtre par son nom.
unsafe fn find(list: &ICoreWebView2BrowserExtensionList) -> windows::core::Result<Option<ICoreWebView2BrowserExtension>> {
    let mut count = 0;
    list.Count(&mut count)?;
    for index in 0..count {
        let extension = list.GetValueAtIndex(index)?;
        let mut name = PWSTR::null();
        extension.Name(&mut name)?;
        if take_pwstr(name).starts_with("uBlock") {
            return Ok(Some(extension));
        }
    }
    Ok(None)
}

fn install(profile: &ICoreWebView2Profile7, source: &HSTRING, done: Done) -> windows::core::Result<()> {
    let handler = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |status, extension| {
        let outcome = match (status, extension) {
            (Ok(()), Some(extension)) => enable(&extension, true, done.clone()),
            (Ok(()), None) => Err(windows::core::Error::empty()),
            (Err(e), _) => Err(e),
        };
        if let Err(e) = outcome {
            let _ = done.send(Err(e));
        }
        Ok(())
    }));
    unsafe { profile.AddBrowserExtension(source, &handler) }
}

fn enable(extension: &ICoreWebView2BrowserExtension, enabled: bool, done: Done) -> windows::core::Result<()> {
    let mut current = BOOL(0);
    unsafe { extension.IsEnabled(&mut current)? };
    if current.as_bool() == enabled {
        let _ = done.send(Ok(()));
        return Ok(());
    }
    let handler = BrowserExtensionEnableCompletedHandler::create(Box::new(move |status| {
        let _ = done.send(status);
        Ok(())
    }));
    unsafe { extension.Enable(enabled, &handler) }
}
