//! Son de chaque service : coupure mémorisée et repérage de celui qu'on entend.

use tauri::{Manager, Webview};
use webview2_com::{IsDocumentPlayingAudioChangedEventHandler, Microsoft::Web::WebView2::Win32::*};
use windows::core::{Interface, BOOL};

use crate::update;

pub fn attach(webview: &Webview, id: &'static str) {
    let app = webview.app_handle().clone();
    let _ = webview.with_webview(move |platform| {
        let listen = || unsafe {
            let webview = platform.controller().CoreWebView2()?.cast::<ICoreWebView2_8>()?;
            let handler = IsDocumentPlayingAudioChangedEventHandler::create(Box::new(move |sender, _| {
                let Some(sender) = sender else { return Ok(()) };
                let audible = playing(&sender)?;
                update(&app, |s| {
                    if let Some(tab) = s.open.get_mut(id) {
                        tab.audible = audible;
                    }
                });
                Ok(())
            }));
            let mut token = 0;
            webview.add_IsDocumentPlayingAudioChanged(&handler, &mut token)
        };
        if let Err(e) = listen() {
            eprintln!("suivi du son impossible : {e}");
        }
    });
}

pub unsafe fn playing(webview: &ICoreWebView2) -> windows::core::Result<bool> {
    let mut audio = BOOL(0);
    webview.cast::<ICoreWebView2_8>()?.IsDocumentPlayingAudio(&mut audio)?;
    Ok(audio.as_bool())
}

pub fn set_muted(webview: &Webview, muted: bool) {
    let _ = webview.with_webview(move |platform| {
        let set = || unsafe { platform.controller().CoreWebView2()?.cast::<ICoreWebView2_8>()?.SetIsMuted(muted) };
        if let Err(e) = set() {
            eprintln!("son non modifié : {e}");
        }
    });
}
