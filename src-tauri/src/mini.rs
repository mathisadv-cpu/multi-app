//! Mini-lecteur : la fenêtre se réduit dans un coin de l'écran, au-dessus des autres.

use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize};

use crate::{err, layout, main_window, update, Result, Shell};

// À garder identiques à body.mini dans ui/style.css.
pub const BAR: f64 = 32.0;
pub const BORDER: f64 = 4.0;
const SIZE: LogicalSize<f64> = LogicalSize::new(488.0, 310.0);
const MIN: LogicalSize<f64> = LogicalSize::new(320.0, 216.0);
// Même minimum que dans tauri.conf.json.
const NORMAL_MIN: LogicalSize<f64> = LogicalSize::new(940.0, 580.0);
const MARGIN: f64 = 16.0;

/// Cadre la page du service sur son lecteur, ou lui rend sa mise en page.
pub fn frame_player(app: &AppHandle, id: &str, mini: bool) {
    if let Some(webview) = app.get_webview(id) {
        let _ = webview.eval(include_str!("mini.js").replace("MINI ?", if mini { "true ?" } else { "false ?" }));
    }
}

pub struct Geometry {
    size: PhysicalSize<u32>,
    position: PhysicalPosition<i32>,
    maximized: bool,
}

pub fn enter(app: &AppHandle, corner: &str) -> Result {
    let shell = app.state::<Shell>();
    let state = shell.snapshot();
    if state.mini || state.active.is_none() {
        return Ok(());
    }
    let service = state.active.unwrap_or_default();
    let window = main_window(app)?;
    if window.is_fullscreen().map_err(err)? {
        window.set_fullscreen(false).map_err(err)?;
    }
    let maximized = window.is_maximized().map_err(err)?;
    if maximized {
        window.unmaximize().map_err(err)?;
    }
    let geometry = Geometry {
        size: window.inner_size().map_err(err)?,
        position: window.outer_position().map_err(err)?,
        maximized,
    };
    *shell.before_mini.lock().unwrap() = Some(geometry);
    update(app, |s| s.mini = true);

    let monitor = window.current_monitor().map_err(err)?.ok_or("écran introuvable")?;
    let (scale, area) = (monitor.scale_factor(), monitor.work_area());
    let size: PhysicalSize<u32> = SIZE.to_physical(scale);
    let margin = (MARGIN * scale) as i32;
    let right = area.position.x + area.size.width as i32 - size.width as i32 - margin;
    let bottom = area.position.y + area.size.height as i32 - size.height as i32 - margin;
    let x = if corner.ends_with("left") { area.position.x + margin } else { right };
    let y = if corner.starts_with("top") { area.position.y + margin } else { bottom };

    window.set_min_size(Some(MIN)).map_err(err)?;
    window.set_size(size).map_err(err)?;
    window.set_position(PhysicalPosition::new(x, y)).map_err(err)?;
    window.set_always_on_top(true).map_err(err)?;
    frame_player(app, &service, true);
    relayout(app)
}

pub fn leave(app: &AppHandle) -> Result {
    let shell = app.state::<Shell>();
    let Some(before) = shell.before_mini.lock().unwrap().take() else { return Ok(()) };
    let window = main_window(app)?;
    if window.is_fullscreen().map_err(err)? {
        window.set_fullscreen(false).map_err(err)?;
    }
    update(app, |s| s.mini = false);
    for id in shell.snapshot().open.keys() {
        frame_player(app, id, false);
    }
    window.set_always_on_top(shell.snapshot().on_top).map_err(err)?;
    window.set_size(before.size).map_err(err)?;
    window.set_position(before.position).map_err(err)?;
    window.set_min_size(Some(NORMAL_MIN)).map_err(err)?;
    if before.maximized {
        window.maximize().map_err(err)?;
    }
    relayout(app)
}

fn relayout(app: &AppHandle) -> Result {
    let handle = app.clone();
    app.run_on_main_thread(move || layout(&handle)).map_err(err)
}
