//! Liaison directe et chiffrée entre les apps de plusieurs amis, sans serveur à nous (bibliothèque iroh).
//! Ce module ne fait que transporter des textes : leur sens est dans ui/friends.js et ui/room.js.
//! Chaque app a une identité, une clé gardée sur le PC ; sa partie publique est le « code ami ».

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use iroh::endpoint::{presets, Connection, QuicTransportConfig, RecvStream};
use iroh::{Endpoint, EndpointId, SecretKey};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;

use crate::{err, Result};

const PROTOCOL: &[u8] = b"rust-multi-app/salon/1";
/// Fichier de l'identité, dans le dossier de l'app.
const IDENTITY: &str = "identity";
/// Un GIF de 8 Mo, une fois écrit en texte.
const LONGEST: usize = 12 * 1024 * 1024;
/// Les messages longs ont leur propre canal : ils ne retardent pas les autres.
const SHORT: usize = 64 * 1024;
/// Un inconnu ne peut envoyer qu'une courte demande d'ami.
const FROM_STRANGER: usize = 1024;
const STRANGERS: usize = 10;

struct Peer {
    connection: Connection,
    outbox: mpsc::UnboundedSender<String>,
}

#[derive(Default)]
pub struct Link {
    /// Le verrou évite de démarrer deux fois la liaison.
    endpoint: tokio::sync::Mutex<Option<Endpoint>>,
    peers: Mutex<HashMap<EndpointId, Peer>>,
    friends: Mutex<HashSet<EndpointId>>,
    strangers: Mutex<HashSet<EndpointId>>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Event {
    Online { from: String },
    Offline { from: String },
    Message { from: String, friend: bool, text: String },
}

fn tell(app: &AppHandle, event: Event) {
    let _ = app.emit_to("main", "link", event);
}

fn identity(app: &AppHandle) -> Result<SecretKey> {
    let folder = app.path().app_local_data_dir().map_err(err)?;
    let file = folder.join(IDENTITY);
    if let Some(bytes) = std::fs::read(&file).ok().and_then(|b| <[u8; 32]>::try_from(b).ok()) {
        return Ok(SecretKey::from_bytes(&bytes));
    }
    let key = SecretKey::generate();
    std::fs::create_dir_all(&folder).map_err(err)?;
    std::fs::write(file, key.to_bytes()).map_err(err)?;
    Ok(key)
}

/// Démarre la liaison au premier besoin et renvoie le code ami de cette app.
#[tauri::command]
pub async fn link_start(app: AppHandle, link: State<'_, Link>) -> Result<String> {
    let mut slot = link.endpoint.lock().await;
    if let Some(endpoint) = &*slot {
        return Ok(endpoint.id().to_string());
    }
    let transport = QuicTransportConfig::builder().keep_alive_interval(Duration::from_secs(5)).build();
    let endpoint = Endpoint::builder(presets::N0)
        .secret_key(identity(&app)?)
        .alpns(vec![PROTOCOL.to_vec()])
        .transport_config(transport)
        .bind()
        .await
        .map_err(err)?;
    let id = endpoint.id().to_string();
    *slot = Some(endpoint.clone());
    tauri::async_runtime::spawn(async move {
        while let Some(incoming) = endpoint.accept().await {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(connection) = incoming.await {
                    welcome(&app, connection);
                }
            });
        }
    });
    Ok(id)
}

/// Seuls ces amis peuvent envoyer autre chose qu'une demande. Les autres sont déconnectés.
#[tauri::command]
pub fn link_friends(link: State<'_, Link>, ids: Vec<String>) {
    let friends: HashSet<EndpointId> = ids.iter().filter_map(|id| id.parse().ok()).collect();
    link.peers.lock().unwrap().retain(|id, peer| {
        let keep = friends.contains(id) || link.strangers.lock().unwrap().contains(id);
        if !keep {
            peer.connection.close(0u32.into(), b"");
        }
        keep
    });
    link.strangers.lock().unwrap().retain(|id| !friends.contains(id));
    *link.friends.lock().unwrap() = friends;
}

/// Rejoint un ami. Échoue si son app est fermée.
#[tauri::command]
pub async fn link_connect(app: AppHandle, link: State<'_, Link>, id: String) -> Result {
    let id: EndpointId = id.trim().parse().map_err(|_| "code ami invalide")?;
    if link.peers.lock().unwrap().contains_key(&id) {
        return Ok(());
    }
    let endpoint = link.endpoint.lock().await.clone().ok_or("liaison arrêtée")?;
    if id == endpoint.id() {
        return Err("c'est ton propre code".into());
    }
    let dialing = tokio::time::timeout(Duration::from_secs(15), endpoint.connect(id, PROTOCOL));
    let connection = dialing.await.map_err(|_| "ami injoignable")?.map_err(err)?;
    welcome(&app, connection);
    Ok(())
}

#[tauri::command]
pub fn link_send(link: State<'_, Link>, id: String, text: String) -> Result {
    if text.len() > LONGEST {
        return Err("message trop lourd".into());
    }
    let id: EndpointId = id.parse().map_err(|_| "code ami invalide")?;
    let peers = link.peers.lock().unwrap();
    let peer = peers.get(&id).ok_or("ami hors ligne")?;
    peer.outbox.send(text).map_err(|_| "ami hors ligne".into())
}

fn welcome(app: &AppHandle, connection: Connection) {
    let link = app.state::<Link>();
    let id = connection.remote_id();
    if !link.friends.lock().unwrap().contains(&id) {
        let mut strangers = link.strangers.lock().unwrap();
        if strangers.len() >= STRANGERS {
            return connection.close(0u32.into(), b"");
        }
        strangers.insert(id);
    }
    let (outbox, messages) = mpsc::unbounded_channel();
    // Si les deux apps se sont appelées en même temps, les deux connexions marchent : chacune écrit sur la dernière.
    link.peers.lock().unwrap().insert(id, Peer { connection: connection.clone(), outbox });
    tell(app, Event::Online { from: id.to_string() });

    tauri::async_runtime::spawn(write(connection.clone(), messages));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let asked = Arc::<AtomicBool>::default();
        while let Ok(stream) = connection.accept_uni().await {
            tauri::async_runtime::spawn(read(app.clone(), connection.clone(), stream, asked.clone()));
        }
        let link = app.state::<Link>();
        let gone = {
            let mut peers = link.peers.lock().unwrap();
            let current = peers.get(&id).is_some_and(|p| p.connection.stable_id() == connection.stable_id());
            if current {
                peers.remove(&id);
            }
            current || !peers.contains_key(&id)
        };
        if gone {
            link.strangers.lock().unwrap().remove(&id);
            tell(&app, Event::Offline { from: id.to_string() });
        }
    });
}

/// Chaque message est précédé de sa longueur. Les courts partagent un canal, qui garde leur ordre.
async fn write(connection: Connection, mut messages: mpsc::UnboundedReceiver<String>) {
    let Ok(mut main) = connection.open_uni().await else { return };
    while let Some(text) = messages.recv().await {
        let length = (text.len() as u32).to_be_bytes();
        if text.len() > SHORT {
            let connection = connection.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(mut stream) = connection.open_uni().await {
                    let _ = stream.write_all(&length).await;
                    let _ = stream.write_all(text.as_bytes()).await;
                    let _ = stream.finish();
                    let _ = stream.stopped().await;
                }
            });
        } else if main.write_all(&length).await.is_err() || main.write_all(text.as_bytes()).await.is_err() {
            return;
        }
    }
}

async fn read(app: AppHandle, connection: Connection, mut stream: RecvStream, asked: Arc<AtomicBool>) {
    let id = connection.remote_id();
    let link = app.state::<Link>();
    let mut length = [0; 4];
    while stream.read_exact(&mut length).await.is_ok() {
        let size = u32::from_be_bytes(length) as usize;
        let friend = link.friends.lock().unwrap().contains(&id);
        if size > if friend { LONGEST } else { FROM_STRANGER } || (!friend && asked.swap(true, Ordering::Relaxed)) {
            return connection.close(0u32.into(), b"");
        }
        let mut bytes = vec![0; size];
        if stream.read_exact(&mut bytes).await.is_err() {
            return;
        }
        let Ok(text) = String::from_utf8(bytes) else { return };
        tell(&app, Event::Message { from: id.to_string(), friend, text });
    }
}
