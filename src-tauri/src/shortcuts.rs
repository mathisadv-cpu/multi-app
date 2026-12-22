//! Raccourcis clavier actifs même quand un service a le focus.

use tauri::{AppHandle, Emitter, Manager, Webview};
use webview2_com::{
    AcceleratorKeyPressedEventHandler,
    Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
    },
};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_F11, VK_MENU, VK_SHIFT};

use crate::{do_close, do_fullscreen, do_home, do_open, Shell};

enum Shortcut {
    Open(usize),
    Search,
    Mini,
    Home,
    Close,
    Fullscreen,
}

fn parse(key: u32, ctrl: bool, other: bool) -> Option<Shortcut> {
    match (key, ctrl, other) {
        (k, false, false) if k == VK_F11.0 as u32 => Some(Shortcut::Fullscreen),
        (0x31..=0x39, true, false) => Some(Shortcut::Open((key - 0x31) as usize)),
        (0x4B, true, false) => Some(Shortcut::Search), // Ctrl+K
        (0x4D, true, false) => Some(Shortcut::Mini),   // Ctrl+M
        (0x48, true, false) => Some(Shortcut::Home),  // Ctrl+H
        (0x57, true, false) => Some(Shortcut::Close), // Ctrl+W
        _ => None,
    }
}

fn run(app: &AppHandle, shortcut: Shortcut) {
    let _ = match shortcut {
        Shortcut::Open(index) => match app.state::<Shell>().snapshot().order.get(index) {
            Some(id) => do_open(app, id),
            None => Ok(()),
        },
        // L'interface connaît la suite : champ de recherche, coin choisi pour le mini-lecteur.
        Shortcut::Search => do_home(app).map(|()| drop(app.emit_to("main", "shortcut", "search"))),
        Shortcut::Mini => app.emit_to("main", "shortcut", "mini").map_err(crate::err),
        Shortcut::Home => do_home(app),
        Shortcut::Fullscreen => do_fullscreen(app),
        Shortcut::Close => match app.state::<Shell>().snapshot().active {
            Some(id) => do_close(app, &id),
            None => Ok(()),
        },
    };
}

pub fn attach(webview: &Webview) {
    let app = webview.app_handle().clone();
    let _ = webview.with_webview(move |platform| {
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
            let mut key = 0u32;
            let down = |vk: u16| unsafe { GetKeyState(vk as i32) } < 0;
            unsafe {
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut key)?;
            }
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN {
                return Ok(());
            }
            let other = down(VK_MENU.0) || down(VK_SHIFT.0);
            if let Some(shortcut) = parse(key, down(VK_CONTROL.0), other) {
                unsafe { args.SetHandled(true)? };
                // Hors du thread principal : l'action peut créer ou fermer une webview.
                let app = app.clone();
                std::thread::spawn(move || run(&app, shortcut));
            }
            Ok(())
        }));
        let mut token = 0;
        let _ = unsafe { platform.controller().add_AcceleratorKeyPressed(&handler, &mut token) };
    });
}
