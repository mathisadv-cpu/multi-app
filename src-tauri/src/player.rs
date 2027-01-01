//! Regarder à plusieurs : lit et cale la vidéo du service affiché (voir player.js), et place le volet du salon.

use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Webview};

use crate::{err, layout, services, update, Result, Shell};

pub const SCRIPT: &str = include_str!("player.js");

/// Volet du salon, à droite du service.
#[derive(Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Panel {
    #[default]
    Closed,
    Open,
    /// Reste affiché en plein écran.
    Pinned,
}

#[derive(Serialize, Deserialize)]
pub struct Order {
    time: Option<f64>,
    rate: Option<f64>,
    paused: Option<bool>,
}

fn shown(app: &AppHandle, id: &str) -> Result<Webview> {
    let active = app.state::<Shell>().snapshot().active;
    app.get_webview(id).filter(|_| active.as_deref() == Some(id)).ok_or_else(|| "service masqué".into())
}

/// État de la lecture, écrit par la page : à vérifier avant usage. L'adresse, elle, vient du navigateur.
#[tauri::command]
pub async fn player_state(app: AppHandle, id: String) -> Result<serde_json::Value> {
    let service = services::find(&id).ok_or("service inconnu")?;
    let webview = shown(&app, &id)?;
    let (reply, answer) = tokio::sync::oneshot::channel();
    let reply = Mutex::new(Some(reply));
    webview
        .eval_with_callback("window.__multiappPlayer?.state?.()", move |json| {
            if let Some(reply) = reply.lock().unwrap().take() {
                let _ = reply.send(json);
            }
        })
        .map_err(err)?;
    let json = tokio::time::timeout(Duration::from_secs(2), answer).await.map_err(err)?.map_err(err)?;
    let mut state: serde_json::Value = serde_json::from_str(&json).map_err(err)?;
    let url = webview.url().ok().and_then(|url| services::own_page(service, url.as_str()));
    if let Some(state) = state.as_object_mut() {
        state.insert("url".into(), url.map(String::from).into());
    }
    Ok(state)
}

#[tauri::command]
pub async fn player_apply(app: AppHandle, id: String, order: Order) -> Result {
    let valid = |n: Option<f64>, max: f64| n.is_none_or(|n| n.is_finite() && (0.0..=max).contains(&n));
    if !valid(order.time, 1e6) || !valid(order.rate, 4.0) {
        return Err("ordre invalide".into());
    }
    let order = serde_json::to_string(&order).map_err(err)?;
    shown(&app, &id)?.eval(format!("window.__multiappPlayer?.apply?.({order})")).map_err(err)
}

#[tauri::command]
pub async fn set_panel(app: AppHandle, panel: Panel) -> Result {
    update(&app, |s| s.panel = panel);
    let handle = app.clone();
    app.run_on_main_thread(move || layout(&handle)).map_err(err)
}
