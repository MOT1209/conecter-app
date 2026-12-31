use std::collections::HashMap;
use std::fs::OpenOptions;
use std::net::UdpSocket;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use mdns_sd::{ServiceDaemon, ServiceInfo};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio_rustls::TlsAcceptor;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::protocol::Message;
use uuid::Uuid;

use crate::clipboard_sync::CLIPBOARD_MANAGER;
use crate::connection_manager::{PairingStatus, TransportType, CONNECTION_MANAGER};
use crate::error::{lock, AppError, AppResult};
use crate::security;

// ─── Tunables ─────────────────────────────────────────────────────────────────

/// How long the sender waits for the user to accept an incoming transfer.
/// 30s proved too short in practice — the request expired before the user
/// noticed the window.
const APPROVAL_TIMEOUT: Duration = Duration::from_secs(60);
/// Minimum interval between progress persists/emits — protects flash storage.
const PROGRESS_FLUSH_INTERVAL: Duration = Duration::from_millis(500);
/// Progress jump that forces a flush even inside the interval.
const PROGRESS_FLUSH_DELTA: f64 = 0.10;
/// Largest chunk we will ever buffer from the wire.
const MAX_CHUNK_BYTES: usize = 4 * 1024 * 1024;
/// Largest file we are willing to accept, independent of what the sender claims.
const MAX_TRANSFER_BYTES: u64 = 20 * 1024 * 1024 * 1024;
/// A data-channel connection must complete TLS and send its preamble within this.
const DATA_HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
/// How often the frame reader wakes up to re-check PAUSE/CANCEL while idle.
const DATA_IDLE_POLL: Duration = Duration::from_millis(200);
/// Cap on simultaneous data-channel connections (slowloris containment).
const MAX_DATA_CONNECTIONS: usize = 16;

// ─── Public Data Types ────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SystemInfo {
    pub ip: String,
    pub port: u16,
    pub device_name: String,
    pub device_id: String,
    /// SHA-256 of the TLS certificate — Android pins this after scanning the QR.
    pub tls_fingerprint: String,
    /// Ed25519 public key of this desktop, lowercase hex.
    pub public_key: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TransferHistoryItem {
    pub id: String,
    pub file_name: String,
    pub file_size: u64,
    pub direction: String,
    pub status: String,
    pub progress: f64,
}

#[derive(Clone, Debug)]
pub struct AndroidDevice {
    pub id: String,
    pub name: String,
    pub ip: String,
    pub tcp_port: u16,
    /// SHA-256 of the phone's own data-channel certificate, learned over the
    /// authenticated control channel and pinned when we send to it.
    pub data_fingerprint: String,
    /// Session token of the phone's live control connection.
    pub session_token: String,
    /// Pushes a control message into that live connection.
    pub outbox: tokio::sync::mpsc::UnboundedSender<Message>,
}

/// The last thing on a data channel, from the side that received: the file is
/// verified and saved. Only sent to, and expected from, a peer that said it does.
const RECEIPT_SAVED: u8 = 1;
/// The last bytes may still be on their way when the sender finishes writing.
const RECEIPT_TIMEOUT: Duration = Duration::from_secs(120);

/// A phone's answer to a file offered to it.
#[derive(Debug)]
struct PhoneAnswer {
    accepted: bool,
    /// It will send a receipt. Phones up to 0.5.1 do not.
    confirms: bool,
}

// ─── Internal Types ───────────────────────────────────────────────────────────

#[derive(Clone, Debug)]
struct PendingTransferMeta {
    file_name: String,
    file_size: u64,
    /// Whole-file SHA-256 from the transfer request, verified on completion.
    checksum: String,
    /// Session token that is allowed to open the data channel for this transfer.
    session_token: String,
}

pub struct SendResult {
    pub transfer_id: String,
    pub success: bool,
    pub error: Option<String>,
}

/// Emitted to the UI so the user can accept or reject an incoming file.
#[derive(Serialize, Clone, Debug)]
pub struct TransferRequestEvent {
    pub transfer_id: String,
    pub file_name: String,
    pub file_size: u64,
    pub device_id: String,
    pub device_name: String,
    pub timeout_secs: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct TransferProgressEvent {
    pub transfer_id: String,
    pub file_name: String,
    pub direction: String,
    pub status: String,
    pub progress: f64,
    pub bytes_transferred: u64,
    pub speed_mbps: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct DeviceEvent {
    pub device_id: String,
    pub name: String,
    pub ip: String,
    pub tcp_port: u16,
    pub platform: String,
}

// ─── Global State ─────────────────────────────────────────────────────────────

lazy_static::lazy_static! {
    static ref ACTIVE_TRANSFER_STATUS: Arc<Mutex<HashMap<String, String>>> =
        Arc::new(Mutex::new(HashMap::new()));

    /// Bounds how many data-channel connections may be in flight at once, so a
    /// flood of half-open sockets cannot exhaust tasks/sockets.
    static ref DATA_CONN_LIMIT: tokio::sync::Semaphore =
        tokio::sync::Semaphore::new(MAX_DATA_CONNECTIONS);

    static ref DB_PATH: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));

    /// Populated once a transfer is APPROVED, consumed by the TCP receiver.
    static ref APPROVED_TRANSFERS: Arc<Mutex<HashMap<String, PendingTransferMeta>>> =
        Arc::new(Mutex::new(HashMap::new()));

    /// Requests awaiting an approve/deny decision from the UI.
    static ref PENDING_APPROVAL: Arc<Mutex<HashMap<String, oneshot::Sender<bool>>>> =
        Arc::new(Mutex::new(HashMap::new()));

    /// Android devices currently authenticated over the control channel.
    static ref CONNECTED_ANDROIDS: Arc<Mutex<Vec<AndroidDevice>>> =
        Arc::new(Mutex::new(Vec::new()));

    /// Handle used to push events to the frontend instead of it polling us.
    static ref APP_HANDLE: Arc<Mutex<Option<AppHandle>>> = Arc::new(Mutex::new(None));

    /// TLS fingerprint published in the pairing QR code.
    static ref TLS_FINGERPRINT: Arc<Mutex<String>> = Arc::new(Mutex::new(String::new()));

    /// Outbound transfers waiting for the phone's accept/reject answer.
    static ref OUTBOUND_APPROVAL: Arc<Mutex<HashMap<String, oneshot::Sender<PhoneAnswer>>>> =
        Arc::new(Mutex::new(HashMap::new()));

    /// Last clipboard text this desktop saw or wrote — so the outbound watcher
    /// does not re-broadcast a value that arrived from a phone.
    static ref LAST_CLIPBOARD: Arc<Mutex<String>> = Arc::new(Mutex::new(String::new()));

    /// Per-IP connection counter for the control port: (count, window_start).
    static ref AUTH_ATTEMPTS: Arc<Mutex<HashMap<String, (u32, Instant)>>> =
        Arc::new(Mutex::new(HashMap::new()));

    /// Pairing code carried in the QR and shown for typing, with the moment it was
    /// issued. Valid for PAIRING_CODE_TTL, and for enrolling a single phone.
    static ref PAIRING_CODE: Arc<Mutex<Option<(String, Instant)>>> = Arc::new(Mutex::new(None));

    /// (device_id, device_name, data_port) echoed back when a phone pairs by code.
    static ref PAIRING_IDENTITY: Arc<Mutex<(String, String, u16)>> =
        Arc::new(Mutex::new((String::new(), String::new(), crate::DATA_PORT)));
}

/// Publish the identity a code-pairing phone needs to store alongside the pin.
pub fn set_pairing_identity(device_id: &str, device_name: &str, data_port: u16) {
    *lock(&PAIRING_IDENTITY) = (device_id.to_string(), device_name.to_string(), data_port);
}

/// How long a pairing code stays valid.
const PAIRING_CODE_TTL: Duration = Duration::from_secs(300);

/// Issue (or reuse) the pairing code. Regenerates once expired.
pub fn pairing_code() -> AppResult<String> {
    let mut slot = lock(&PAIRING_CODE);
    if let Some((code, issued)) = slot.as_ref() {
        if issued.elapsed() < PAIRING_CODE_TTL {
            return Ok(code.clone());
        }
    }
    let code = security::random_pairing_code()?;
    *slot = Some((code.clone(), Instant::now()));
    Ok(code)
}

/// The active, unexpired code — `None` once it has timed out.
fn active_pairing_code() -> Option<String> {
    let slot = lock(&PAIRING_CODE);
    slot.as_ref()
        .filter(|(_, issued)| issued.elapsed() < PAIRING_CODE_TTL)
        .map(|(code, _)| code.clone())
}

/// Check a phone's pairing proof against the active code, and burn the code when
/// it matches so it cannot enrol a second device.
fn consume_pairing_proof(challenge: &str, device_id: &str, public_key: &str, proof: &str) -> bool {
    let mut slot = lock(&PAIRING_CODE);
    let Some((code, issued)) = slot.as_ref() else { return false };
    if issued.elapsed() >= PAIRING_CODE_TTL
        || !security::verify_phone_pairing_proof(
            code, challenge, device_id, public_key, &tls_fingerprint(), proof,
        )
    {
        return false;
    }
    *slot = None;
    true
}

/// A control connection with no traffic for this long is considered dead.
const CONTROL_IDLE_TIMEOUT: Duration = Duration::from_secs(45);

pub fn set_app_handle(handle: AppHandle) {
    *lock(&APP_HANDLE) = Some(handle);
}

pub fn set_tls_fingerprint(fp: &str) {
    *lock(&TLS_FINGERPRINT) = fp.to_string();
}

pub fn tls_fingerprint() -> String {
    lock(&TLS_FINGERPRINT).clone()
}

/// Push an event to the frontend. Silently no-ops before the window exists.
fn emit<P: Serialize + Clone>(event: &str, payload: P) {
    if let Some(handle) = lock(&APP_HANDLE).as_ref() {
        if let Err(e) = handle.emit(event, payload) {
            eprintln!("[Event] failed to emit {event}: {e}");
        }
    }
}

// ─── Public API ───────────────────────────────────────────────────────────────

pub fn get_local_ip() -> String {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| {
            s.connect("8.8.8.8:80")?;
            s.local_addr()
        })
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}

pub fn get_connected_android_devices() -> Vec<AndroidDevice> {
    lock(&CONNECTED_ANDROIDS).clone()
}

pub fn init_db() -> AppResult<()> {
    let mut db_path = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
    db_path.push("Wasl");
    std::fs::create_dir_all(&db_path)?;
    db_path.push("wasl_desktop.db");

    let path_str = db_path.to_string_lossy().to_string();
    *lock(&DB_PATH) = Some(path_str.clone());

    let conn = Connection::open(&path_str)?;
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS transfers (
            id          TEXT PRIMARY KEY,
            file_name   TEXT NOT NULL,
            file_size   INTEGER NOT NULL DEFAULT 0,
            direction   TEXT NOT NULL,
            status      TEXT NOT NULL,
            progress    REAL DEFAULT 0.0,
            checksum    TEXT,
            created_at  INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_transfers_created ON transfers(created_at DESC);

        CREATE TABLE IF NOT EXISTS devices (
            device_id        TEXT PRIMARY KEY,
            name             TEXT NOT NULL,
            platform         TEXT NOT NULL,
            public_key       TEXT,
            is_trusted       INTEGER NOT NULL DEFAULT 0,
            is_blocked       INTEGER NOT NULL DEFAULT 0,
            last_seen        INTEGER NOT NULL DEFAULT 0,
            connection_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value INTEGER NOT NULL
        );
        ",
    )?;

    // The trust store (keys, trusted/blocked flags) must outlive the process:
    // a restart used to reset TOFU key-pinning and unblock blocked devices.
    CONNECTION_MANAGER.init_persistence(&path_str);

    // Likewise the clipboard switches: they used to turn themselves back on at
    // every launch.
    if let Some(v) = read_flag(&conn, CLIPBOARD_ENABLED_KEY) {
        CLIPBOARD_MANAGER.set_enabled(v);
    }
    if let Some(v) = read_flag(&conn, CLIPBOARD_AUTO_KEY) {
        CLIPBOARD_MANAGER.set_auto_sync(v);
    }
    Ok(())
}

const CLIPBOARD_ENABLED_KEY: &str = "clipboard_enabled";
const CLIPBOARD_AUTO_KEY: &str = "clipboard_auto_sync";

fn read_flag(conn: &Connection, key: &str) -> Option<bool> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| {
        r.get::<_, i64>(0)
    })
    .ok()
    .map(|v| v != 0)
}

fn write_flag(conn: &Connection, key: &str, value: bool) -> rusqlite::Result<usize> {
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
        params![key, value as i64],
    )
}

pub fn set_clipboard_enabled(enabled: bool) {
    CLIPBOARD_MANAGER.set_enabled(enabled);
    with_db(|conn| write_flag(conn, CLIPBOARD_ENABLED_KEY, enabled));
}

pub fn set_clipboard_auto_sync(auto: bool) {
    CLIPBOARD_MANAGER.set_auto_sync(auto);
    with_db(|conn| write_flag(conn, CLIPBOARD_AUTO_KEY, auto));
}

fn with_db<F, T>(f: F) -> Option<T>
where
    F: FnOnce(&Connection) -> rusqlite::Result<T>,
{
    let path = lock(&DB_PATH).clone()?;
    let conn = Connection::open(path).ok()?;
    match f(&conn) {
        Ok(v) => Some(v),
        Err(e) => {
            eprintln!("[DB] {e}");
            None
        }
    }
}

pub fn log_transfer(
    id: &str,
    file_name: &str,
    file_size: u64,
    direction: &str,
    status: &str,
    progress: f64,
) {
    with_db(|conn| {
        conn.execute(
            "INSERT OR REPLACE INTO transfers
             (id, file_name, file_size, direction, status, progress, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id,
                file_name,
                file_size as i64,
                direction,
                status,
                progress,
                chrono::Utc::now().timestamp()
            ],
        )
    });
}

fn update_transfer_status(id: &str, status: &str, progress: f64) {
    with_db(|conn| {
        conn.execute(
            "UPDATE transfers SET status = ?1, progress = ?2 WHERE id = ?3",
            params![status, progress, id],
        )
    });
}

pub fn read_transfer_history() -> Vec<TransferHistoryItem> {
    with_db(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, file_name, file_size, direction, status, progress
             FROM transfers ORDER BY created_at DESC LIMIT 200",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(TransferHistoryItem {
                id: row.get(0)?,
                file_name: row.get(1)?,
                file_size: row.get::<_, i64>(2)? as u64,
                direction: row.get(3)?,
                status: row.get(4)?,
                progress: row.get(5)?,
            })
        })?;
        Ok(rows.flatten().collect::<Vec<_>>())
    })
    .unwrap_or_default()
}

pub fn clear_transfer_history() -> AppResult<()> {
    with_db(|conn| conn.execute("DELETE FROM transfers", []));
    Ok(())
}

// ─── Approval gate ────────────────────────────────────────────────────────────

/// Resolve a pending approval. Returns false if the request is unknown/expired.
pub fn resolve_approval(transfer_id: &str, accepted: bool) -> bool {
    let sender = lock(&PENDING_APPROVAL).remove(transfer_id);
    match sender {
        Some(tx) => tx.send(accepted).is_ok(),
        None => false,
    }
}

/// Set the pause/resume/cancel action for an in-flight transfer. Both the send
/// and receive loops poll ACTIVE_TRANSFER_STATUS each chunk. `RESUME` clears it.
pub fn control_transfer(transfer_id: &str, action: &str) {
    let mut map = lock(&ACTIVE_TRANSFER_STATUS);
    match action {
        "RESUME" | "ACTIVE" => { map.remove(transfer_id); }
        other => { map.insert(transfer_id.to_string(), other.to_string()); }
    }
}

pub fn pending_approval_ids() -> Vec<String> {
    lock(&PENDING_APPROVAL).keys().cloned().collect()
}

// ─── mDNS ─────────────────────────────────────────────────────────────────────

/// Advertise the service without leaking the user's device name to everyone on
/// the network: only an opaque instance id and the TLS fingerprint prefix are
/// published. The real name is exchanged after the channel is authenticated.
pub fn start_mdns_broadcaster(device_id: &str, port: u16) -> AppResult<ServiceDaemon> {
    let mdns = ServiceDaemon::new().map_err(|e| AppError::Network(e.to_string()))?;
    let service_type = "_wasl._tcp.local.";

    // Opaque, stable-per-install label. Nothing identifying the human.
    let anon_id = &device_id[..device_id.len().min(12)];
    let instance_name = format!("dl-{anon_id}");
    let host_name = format!("{anon_id}.local.");
    let ip = get_local_ip();

    let fp = tls_fingerprint();
    let fp_short = fp.get(..16).unwrap_or("").to_string();

    let properties = [
        ("v", "2".to_string()),
        ("fp", fp_short),
        ("tls", "1".to_string()),
    ];

    let service = ServiceInfo::new(
        service_type,
        &instance_name,
        &host_name,
        &ip,
        port,
        &properties[..],
    )
    .map_err(|e| AppError::Network(e.to_string()))?;

    mdns.register(service)
        .map_err(|e| AppError::Network(e.to_string()))?;
    println!("[mDNS] Registered anonymous instance {instance_name} at {ip}:{port}");
    Ok(mdns)
}

// ─── WebSocket Control Server (TLS) ───────────────────────────────────────────

/// Bind `addr`, retrying with backoff instead of giving up silently on the
/// first failure (e.g. the port is briefly still held after a restart).
async fn bind_with_retry(addr: &str, scope: &str) -> Option<TcpListener> {
    let mut delay = Duration::from_secs(1);
    for attempt in 1..=5 {
        match TcpListener::bind(addr).await {
            Ok(l) => return Some(l),
            Err(e) => {
                eprintln!("[{scope}] bind {addr} failed (try {attempt}/5): {e}");
                emit("server-error", json!({ "scope": scope, "error": e.to_string() }));
                tokio::time::sleep(delay).await;
                delay = (delay * 2).min(Duration::from_secs(5));
            }
        }
    }
    None
}

pub async fn run_control_server(port: u16, acceptor: TlsAcceptor) {
    let addr = format!("0.0.0.0:{port}");
    let Some(listener) = bind_with_retry(&addr, "control").await else {
        return;
    };
    println!("[WS] Control server (wss) on {addr}");

    while let Ok((stream, peer)) = listener.accept().await {
        let peer_ip = peer.ip().to_string();

        // Cheap brute-force guard: too many fresh connections from one IP in a
        // short window get dropped before the TLS handshake.
        if connection_rate_exceeded(&peer_ip) {
            eprintln!("[WS] rate-limited {peer_ip}");
            continue;
        }

        let acceptor = acceptor.clone();
        tokio::spawn(async move {
            match acceptor.accept(stream).await {
                Ok(tls) => handle_control_connection(tls, peer_ip).await,
                Err(e) => eprintln!("[WS] TLS handshake failed from {peer_ip}: {e}"),
            }
        });
    }
}

/// True when `ip` has opened more than 10 connections in the last 60s.
fn connection_rate_exceeded(ip: &str) -> bool {
    const MAX: u32 = 10;
    const WINDOW: Duration = Duration::from_secs(60);
    let mut map = lock(&AUTH_ATTEMPTS);
    let now = Instant::now();

    // Drop entries whose window has fully elapsed so the map cannot grow
    // unbounded with one row per IP that ever connected.
    map.retain(|_, (_, start)| now.duration_since(*start) <= WINDOW);

    let entry = map.entry(ip.to_string()).or_insert((0, now));
    if now.duration_since(entry.1) > WINDOW {
        *entry = (1, now);
        return false;
    }
    entry.0 += 1;
    entry.0 > MAX
}

type TlsServerStream = tokio_rustls::server::TlsStream<tokio::net::TcpStream>;

async fn handle_control_connection(tls: TlsServerStream, peer_ip: String) {
    let ws_stream = match accept_async(tls).await {
        Ok(ws) => ws,
        Err(e) => {
            eprintln!("[WS] handshake failed from {peer_ip}: {e}");
            return;
        }
    };

    let (mut write, mut read) = ws_stream.split();

    // A single writer task owns the sink, so `send_file` can push a request into
    // a live connection while the read loop keeps handling replies.
    let (outbox, mut outbox_rx) = tokio::sync::mpsc::unbounded_channel::<Message>();

    // ── Step 1: challenge the peer before accepting any command ───────────────
    let challenge = match security::random_challenge() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[WS] cannot create challenge: {e}");
            return;
        }
    };
    // Sign the challenge so the phone can authenticate us in return: the TLS
    // pin proves the certificate, this proves possession of the Ed25519 key.
    let hello = json!({
        "type": "AUTH_CHALLENGE",
        "challenge": challenge,
        "server_public_key": security::public_key_hex().unwrap_or_default(),
        "server_signature": security::sign(challenge.as_bytes()).unwrap_or_default(),
    });
    if write.send(Message::Text(hello.to_string())).await.is_err() {
        return;
    }

    // ── Step 2: the peer must answer with a valid Ed25519 signature ───────────
    let session = match authenticate(&mut read, &mut write, &challenge, &peer_ip, &outbox).await {
        Some(s) => s,
        None => {
            let _ = write
                .send(Message::Text(json!({ "type": "AUTH_FAILED" }).to_string()))
                .await;
            eprintln!("[WS] authentication failed for {peer_ip} — closing");
            return;
        }
    };

    let device_id = session.device_id.clone();
    let token = session.token.clone();

    // From here on nothing else touches `write` directly.
    let writer = tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            if write.send(msg).await.is_err() {
                break;
            }
        }
    });

    // ── Step 3: authenticated command loop ────────────────────────────────────
    // The phone heartbeats every 15s; if nothing arrives for 45s the socket is
    // half-open — stop waiting so the device is cleaned out of CONNECTED_ANDROIDS.
    loop {
        let msg = match tokio::time::timeout(CONTROL_IDLE_TIMEOUT, read.next()).await {
            Ok(Some(Ok(msg))) => msg,
            Ok(_) => break,          // stream closed / errored
            Err(_) => {
                eprintln!("[WS] {device_id} idle past {CONTROL_IDLE_TIMEOUT:?} — closing");
                break;
            }
        };
        let Message::Text(text) = msg else { continue };
        let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&text) else {
            continue;
        };

        // Every command must carry the session token issued at AUTH_OK.
        let presented = parsed["session_token"].as_str().unwrap_or("");
        if presented != token || !CONNECTION_MANAGER.validate_session(&device_id, presented) {
            eprintln!("[WS] rejected command from {device_id}: invalid session token");
            let _ = outbox.send(Message::Text(
                json!({ "type": "SESSION_INVALID" }).to_string(),
            ));
            break;
        }

        let msg_type = parsed["type"].as_str().unwrap_or("");
        match msg_type {
            "TRANSFER_REQUEST" => {
                // Handled off the read loop so a 30s consent wait does not
                // block heartbeats or a cancel arriving behind it.
                let parsed = parsed.clone();
                let device_id = device_id.clone();
                let token = token.clone();
                let outbox = outbox.clone();
                tokio::spawn(async move {
                    handle_transfer_request(&parsed, &device_id, &token, &outbox).await;
                });
            }

            // The phone answering a file *we* offered it.
            "TRANSFER_RESPONSE" => {
                let transfer_id = parsed["payload"]["transfer_id"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let accepted = parsed["payload"]["accepted"].as_bool().unwrap_or(false);
                if let Some(tx) = lock(&OUTBOUND_APPROVAL).remove(&transfer_id) {
                    let confirms = parsed["payload"]["confirms"].as_bool().unwrap_or(false);
                    let _ = tx.send(PhoneAnswer { accepted, confirms });
                }
            }

            "TRANSFER_CONTROL" => {
                let action = parsed["payload"]["action"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let transfer_id = parsed["payload"]["transfer_id"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                lock(&ACTIVE_TRANSFER_STATUS).insert(transfer_id.clone(), action.clone());
                println!("[WS] control: {action} for {transfer_id}");
            }

            "HEARTBEAT" => {
                CONNECTION_MANAGER.heartbeat(&device_id);
                let pong = json!({
                    "type": "HEARTBEAT_ACK",
                    "timestamp": chrono::Utc::now().timestamp_millis()
                });
                let _ = outbox.send(Message::Text(pong.to_string()));
            }

            "CLIPBOARD_SYNC" => {
                handle_clipboard_sync(&parsed, &device_id, &outbox);
            }

            "LINK_SHARE" => {
                let url = parsed["payload"]["url"].as_str().unwrap_or("").to_string();
                if url.is_empty() || (!url.starts_with("http://") && !url.starts_with("https://")) {
                    let err = json!({
                        "type": "LINK_SHARE_ACK", "status": "error", "error": "Invalid URL"
                    });
                    let _ = outbox.send(Message::Text(err.to_string()));
                    continue;
                }
                println!("[WS] link shared from {device_id}: {url}");
                // Open it here rather than in the frontend: the scheme is already
                // restricted to http(s), and the frontend only showed a toast, so
                // "share link" from the phone did nothing on the PC.
                let app = lock(&APP_HANDLE).clone();
                if let Some(handle) = app {
                    if let Err(e) = handle.opener().open_url(url.clone(), None::<&str>) {
                        eprintln!("[WS] could not open shared link: {e}");
                    }
                }
                emit("link-shared", json!({ "url": url, "device_id": device_id }));
                let ack = json!({ "type": "LINK_SHARE_ACK", "status": "ok", "url": url });
                let _ = outbox.send(Message::Text(ack.to_string()));
            }

            other => println!("[WS] unknown message type: {other}"),
        }
    }

    // ── Disconnected ──────────────────────────────────────────────────────────
    drop(outbox);
    writer.abort();
    close_session(&device_id, &token);
    println!("[WS] device disconnected: {device_id} ({peer_ip})");
}

/// Clean up after one control connection. The phone may already be back on a newer
/// one, so only state belonging to this session's token is touched.
fn close_session(device_id: &str, token: &str) {
    lock(&CONNECTED_ANDROIDS).retain(|d| d.session_token != token);
    if CONNECTION_MANAGER.end_session(device_id, token) {
        emit("device-disconnected", json!({ "device_id": device_id }));
    }
}

/// Prove to a pairing phone that we hold the code, without ever sending
/// the code itself. The HMAC covers the phone's nonce *and* our certificate
/// fingerprint, so a man in the middle that swapped the certificate cannot
/// produce a value the phone will accept.
fn build_pair_code_proof(nonce: &str) -> serde_json::Value {
    let Some(code) = active_pairing_code() else {
        return json!({
            "type": "PAIR_CODE_ERROR",
            "error": "لا يوجد كود اقتران فعّال — اعرض الكود في تطبيق الكمبيوتر"
        });
    };
    if nonce.len() != 64 || !nonce.bytes().all(|b| b.is_ascii_hexdigit()) {
        return json!({ "type": "PAIR_CODE_ERROR", "error": "nonce غير صالح" });
    }

    let fingerprint = tls_fingerprint();
    let (device_id, device_name, data_port) = lock(&PAIRING_IDENTITY).clone();
    json!({
        "type": "PAIR_CODE_PROOF",
        "hmac": security::desktop_pairing_proof(&code, nonce, &fingerprint),
        "device_id": device_id,
        "device_name": device_name,
        "data_port": data_port,
    })
}

/// Verify the peer's AUTH_RESPONSE and open a session. `None` = reject.
async fn authenticate<R, W>(
    read: &mut R,
    write: &mut W,
    challenge: &str,
    peer_ip: &str,
    outbox: &tokio::sync::mpsc::UnboundedSender<Message>,
) -> Option<crate::connection_manager::Session>
where
    R: StreamExt<Item = Result<Message, tokio_tungstenite::tungstenite::Error>> + Unpin,
    W: SinkExt<Message> + Unpin,
{
    // Give the peer a bounded window to answer the challenge.
    let msg = tokio::time::timeout(Duration::from_secs(10), read.next())
        .await
        .ok()??
        .ok()?;

    let Message::Text(text) = msg else { return None };
    let parsed = serde_json::from_str::<serde_json::Value>(&text).ok()?;

    // A phone pairing by typed code asks us to prove we know that code before it
    // will trust our certificate. Answer the proof and close: it reconnects
    // normally once it has pinned the fingerprint.
    if parsed["type"].as_str() == Some("PAIR_CODE_VERIFY") {
        let response = build_pair_code_proof(parsed["nonce"].as_str().unwrap_or(""));
        let _ = write.send(Message::Text(response.to_string())).await;
        return None;
    }

    if parsed["type"].as_str() != Some("AUTH_RESPONSE") {
        return None;
    }

    let device_id = parsed["device_id"].as_str()?.to_string();
    let device_name = parsed["device_name"]
        .as_str()
        .unwrap_or("Android")
        .to_string();
    let platform = parsed["platform"].as_str().unwrap_or("Android").to_string();
    let public_key = parsed["public_key"].as_str()?.to_string();
    let signature = parsed["signature"].as_str()?.to_string();
    // The phone's own inbound data port; it uses the same default as ours.
    let tcp_port = parsed["tcp_port"].as_u64().unwrap_or(crate::DATA_PORT as u64) as u16;
    // Fingerprint of the phone's own listener, so we can pin it when sending.
    let data_fingerprint = parsed["data_fingerprint"]
        .as_str()
        .unwrap_or("")
        .to_lowercase();

    // The signature must cover the challenge *and* the claimed identity, so a
    // captured signature cannot be replayed under a different device id.
    let signed_payload = format!("{challenge}:{device_id}");
    if !security::verify(&public_key, signed_payload.as_bytes(), &signature) {
        eprintln!("[Auth] bad signature from {device_id} @ {peer_ip}");
        emit(
            "security-alert",
            json!({ "message": format!("رفض جهاز بتوقيع غير صالح من {peer_ip}") }),
        );
        return None;
    }

    if CONNECTION_MANAGER.is_blocked(&device_id) {
        eprintln!("[Auth] blocked device rejected: {device_id}");
        return None;
    }

    // The signature only proves the peer owns *a* key; anyone on the network can
    // generate one. Authorisation comes from having paired: either right now, by
    // proving knowledge of the code on our screen, or earlier with this same key.
    let proof = parsed["pairing_proof"].as_str().unwrap_or("");
    if !proof.is_empty() && consume_pairing_proof(challenge, &device_id, &public_key, proof) {
        if !CONNECTION_MANAGER.pair_device(&device_id, &device_name, &platform, &public_key) {
            return None;
        }
        println!("[Auth] paired {device_name} ({device_id})");
    } else {
        match CONNECTION_MANAGER.check_paired(&device_id, &public_key) {
            PairingStatus::Paired => {
                CONNECTION_MANAGER.register_device(&device_id, &device_name, &platform);
            }
            status => {
                eprintln!("[Auth] {device_id} @ {peer_ip} refused: {status:?}");
                if status == PairingStatus::KeyMismatch {
                    emit(
                        "security-alert",
                        json!({ "message": format!("مفتاح مختلف لجهاز معروف: {device_name}") }),
                    );
                }
                let refused = json!({ "type": "AUTH_FAILED", "reason": "PAIRING_REQUIRED" });
                let _ = write.send(Message::Text(refused.to_string())).await;
                return None;
            }
        }
    }

    let session = CONNECTION_MANAGER.create_session(&device_id, TransportType::LocalWiFi)?;

    {
        let mut devices = lock(&CONNECTED_ANDROIDS);
        devices.retain(|d| d.id != device_id);
        devices.push(AndroidDevice {
            id: device_id.clone(),
            name: device_name.clone(),
            ip: peer_ip.to_string(),
            tcp_port,
            data_fingerprint,
            session_token: session.token.clone(),
            outbox: outbox.clone(),
        });
    }

    let ok = json!({
        "type": "AUTH_OK",
        "session_id": session.session_id,
        "session_token": session.token,
        "expires_at": session.expires_at,
    });
    if write.send(Message::Text(ok.to_string())).await.is_err() {
        close_session(&device_id, &session.token);
        return None;
    }

    println!("[Auth] {device_name} ({device_id}) authenticated from {peer_ip}");
    emit(
        "device-connected",
        DeviceEvent {
            device_id: device_id.clone(),
            name: device_name,
            ip: peer_ip.to_string(),
            tcp_port,
            platform,
        },
    );

    Some(session)
}

/// Ask the user before accepting a file. Nothing is written to disk until the
/// user says yes, or the request times out (which counts as a rejection).
async fn handle_transfer_request(
    parsed: &serde_json::Value,
    device_id: &str,
    session_token: &str,
    outbox: &tokio::sync::mpsc::UnboundedSender<Message>,
) {
    let payload = &parsed["payload"];
    let transfer_id = payload["transfer_id"].as_str().unwrap_or("").to_string();
    if transfer_id.is_empty() {
        return;
    }

    let Some(file) = payload["files"].as_array().and_then(|a| a.first()) else {
        return;
    };

    let file_name = file["file_name"].as_str().unwrap_or("unknown").to_string();
    let file_size = file["file_size"].as_u64().unwrap_or(0);
    let checksum = file["checksum_sha256"].as_str().unwrap_or("").to_string();

    // A declared size of 0 would disable the receiver's "did not exceed the
    // declared size" guard, and an absurd size is a disk-fill attempt. Reject
    // both before the user is ever prompted.
    if file_size == 0 || file_size > MAX_TRANSFER_BYTES {
        let reason = if file_size == 0 { "empty_file" } else { "file_too_large" };
        eprintln!("[WS] rejected transfer '{transfer_id}': {reason} ({file_size} bytes)");
        log_transfer(&transfer_id, &file_name, file_size, "INCOMING", "REJECTED", 0.0);
        if file_size > MAX_TRANSFER_BYTES {
            emit(
                "security-alert",
                json!({ "message": "طلب نقل يتجاوز الحد الأقصى المسموح — تم الرفض" }),
            );
        }
        let response = json!({
            "type": "TRANSFER_RESPONSE",
            "timestamp": chrono::Utc::now().timestamp_millis(),
            "payload": {
                "transfer_id": transfer_id,
                "accepted": false,
                "error": reason,
                "bytes_received": 0
            }
        });
        let _ = outbox.send(Message::Text(response.to_string()));
        return;
    }

    let device_name = CONNECTION_MANAGER
        .device_name(device_id)
        .unwrap_or_else(|| device_id.to_string());

    log_transfer(
        &transfer_id,
        &file_name,
        file_size,
        "INCOMING",
        "PENDING",
        0.0,
    );

    // Register the pending decision and ask the UI.
    let (tx, rx) = oneshot::channel::<bool>();
    lock(&PENDING_APPROVAL).insert(transfer_id.clone(), tx);

    // A consent prompt the user never sees is a failed transfer: raise the
    // window so the request cannot expire behind another app.
    if let Some(handle) = lock(&APP_HANDLE).as_ref() {
        if let Some(window) = handle.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }

    emit(
        "transfer-request",
        TransferRequestEvent {
            transfer_id: transfer_id.clone(),
            file_name: file_name.clone(),
            file_size,
            device_id: device_id.to_string(),
            device_name: device_name.clone(),
            timeout_secs: APPROVAL_TIMEOUT.as_secs(),
        },
    );
    println!("[WS] transfer '{transfer_id}' awaiting user approval: {file_name} ({file_size} bytes) from {device_name}");

    // Wait for the user — a timeout is a rejection, never an acceptance.
    let accepted = match tokio::time::timeout(APPROVAL_TIMEOUT, rx).await {
        Ok(Ok(decision)) => decision,
        Ok(Err(_)) => false, // sender dropped
        Err(_) => {
            lock(&PENDING_APPROVAL).remove(&transfer_id);
            emit(
                "transfer-request-expired",
                json!({ "transfer_id": transfer_id }),
            );
            println!("[WS] transfer '{transfer_id}' timed out awaiting approval — rejected");
            false
        }
    };

    if accepted {
        lock(&APPROVED_TRANSFERS).insert(
            transfer_id.clone(),
            PendingTransferMeta {
                file_name: file_name.clone(),
                file_size,
                checksum,
                session_token: session_token.to_string(),
            },
        );
        update_transfer_status(&transfer_id, "ACCEPTED", 0.0);
    } else {
        update_transfer_status(&transfer_id, "REJECTED", 0.0);
    }

    let response = json!({
        "type": "TRANSFER_RESPONSE",
        "timestamp": chrono::Utc::now().timestamp_millis(),
        "payload": {
            "transfer_id": transfer_id,
            "accepted": accepted,
            "confirms": true,
            "bytes_received": 0
        }
    });
    let _ = outbox.send(Message::Text(response.to_string()));

    println!(
        "[WS] transfer '{transfer_id}' {}",
        if accepted {
            "accepted by user"
        } else {
            "rejected"
        }
    );
}

fn handle_clipboard_sync(
    parsed: &serde_json::Value,
    device_id: &str,
    outbox: &tokio::sync::mpsc::UnboundedSender<Message>,
) {
    let content = parsed["payload"]["content"]
        .as_str()
        .unwrap_or("")
        .to_string();

    if !CLIPBOARD_MANAGER.is_enabled() {
        return;
    }

    match CLIPBOARD_MANAGER.validate_content(&content) {
        Ok(()) => {
            let data = CLIPBOARD_MANAGER.create_clipboard_data(&content, device_id);
            if CLIPBOARD_MANAGER.is_duplicate(&data) {
                return;
            }
            CLIPBOARD_MANAGER.record_sync(device_id, &data.hash);

            // Put it on the actual system clipboard, and remember it so the
            // outbound watcher does not immediately echo it back to the phone.
            *lock(&LAST_CLIPBOARD) = content.clone();
            if let Some(handle) = lock(&APP_HANDLE).as_ref() {
                if let Err(e) = handle.clipboard().write_text(content.clone()) {
                    eprintln!("[Clipboard] write failed: {e}");
                }
            }
            // Relay to the other connected phones so the desktop acts as a hub:
            // clipboard copied on phone A reaches phone B, not just this PC.
            let relay = json!({
                "type": "CLIPBOARD_SYNC",
                "timestamp": chrono::Utc::now().timestamp_millis(),
                "payload": { "content": content, "content_type": "text" }
            })
            .to_string();
            for peer in lock(&CONNECTED_ANDROIDS).iter() {
                if peer.id != device_id {
                    let _ = peer.outbox.send(Message::Text(relay.clone()));
                }
            }

            log_transfer(
                &Uuid::new_v4().to_string(),
                &format!("clipboard:{:?}", data.content_type),
                content.len() as u64,
                "INCOMING",
                "COMPLETED",
                1.0,
            );
            emit(
                "clipboard-synced",
                json!({ "content_type": data.content_type, "device_id": device_id }),
            );
            let ack = json!({
                "type": "CLIPBOARD_SYNC_ACK",
                "status": "ok",
                "content_type": data.content_type,
            });
            let _ = outbox.send(Message::Text(ack.to_string()));
        }
        Err(e) => {
            let err = json!({ "type": "CLIPBOARD_SYNC_ACK", "status": "error", "error": e });
            let _ = outbox.send(Message::Text(err.to_string()));
        }
    }
}

/// Push clipboard text to every connected phone. Also remembers it as the last
/// clipboard value so the polling watcher does not echo it a second time.
pub fn broadcast_clipboard(text: &str) {
    *lock(&LAST_CLIPBOARD) = text.to_string();
    let msg = json!({
        "type": "CLIPBOARD_SYNC",
        "timestamp": chrono::Utc::now().timestamp_millis(),
        "payload": { "content": text, "content_type": "text" }
    })
    .to_string();
    for device in lock(&CONNECTED_ANDROIDS).iter() {
        let _ = device.outbox.send(Message::Text(msg.clone()));
    }
}

/// Watch the desktop's own clipboard and push changes to every connected phone
/// while auto-sync is on. There is no OS change event, so poll gently.
pub fn spawn_clipboard_watcher(handle: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            if !CLIPBOARD_MANAGER.is_enabled() || !CLIPBOARD_MANAGER.is_auto_sync() {
                continue;
            }
            let Ok(text) = handle.clipboard().read_text() else { continue };
            if text.is_empty() || CLIPBOARD_MANAGER.validate_content(&text).is_err() {
                continue;
            }
            if *lock(&LAST_CLIPBOARD) == text {
                continue;
            }
            broadcast_clipboard(&text);
        }
    });
}

// ─── TCP Binary File Receiver (TLS) ───────────────────────────────────────────

pub async fn run_tcp_receiver_server(port: u16, acceptor: TlsAcceptor) {
    let addr = format!("0.0.0.0:{port}");
    let Some(listener) = bind_with_retry(&addr, "data").await else {
        return;
    };
    println!("[TCP] Data channel (TLS) on {addr}");

    while let Ok((socket, peer)) = listener.accept().await {
        // Refuse rather than queue when saturated: a backlog of half-open
        // sockets is exactly what a slowloris wants.
        let Ok(permit) = DATA_CONN_LIMIT.try_acquire() else {
            eprintln!("[TCP] too many data connections — dropping {peer}");
            continue;
        };
        let acceptor = acceptor.clone();
        tokio::spawn(async move {
            let _permit = permit;
            match tokio::time::timeout(DATA_HANDSHAKE_TIMEOUT, acceptor.accept(socket)).await {
                Ok(Ok(tls)) => handle_tcp_transfer(tls).await,
                Ok(Err(e)) => eprintln!("[TCP] TLS handshake failed from {peer}: {e}"),
                Err(_) => eprintln!("[TCP] TLS handshake timed out from {peer}"),
            }
        });
    }
}

/// Outcome of a cancel-aware exact read.
#[derive(Debug, PartialEq, Eq)]
enum FillOutcome {
    Complete,
    Eof,
    Cancelled,
}

/// Fill the 8-byte frame header, tolerating idle gaps of up to `idle`.
///
/// Unlike `timeout(idle, read_exact(..))`, this never cancels an in-flight
/// read: `AsyncReadExt::read` is cancel-safe, so bytes that arrive just before
/// a timeout stay in `buf` and the next tick resumes where it stopped. The
/// previous implementation dropped partial headers, which desynchronised the
/// frame stream and made transfers fail at random on slow Wi-Fi.
async fn fill_frame_header<R, F>(
    reader: &mut R,
    buf: &mut [u8; 8],
    idle: Duration,
    mut cancelled: F,
) -> std::io::Result<FillOutcome>
where
    R: tokio::io::AsyncRead + Unpin,
    F: FnMut() -> bool,
{
    let mut filled = 0usize;
    while filled < buf.len() {
        match tokio::time::timeout(idle, reader.read(&mut buf[filled..])).await {
            Ok(Ok(0)) => return Ok(FillOutcome::Eof),
            Ok(Ok(n)) => filled += n,
            Ok(Err(e)) => return Err(e),
            Err(_) => {
                if cancelled() {
                    return Ok(FillOutcome::Cancelled);
                }
            }
        }
    }
    Ok(FillOutcome::Complete)
}

async fn handle_tcp_transfer(mut socket: TlsServerStream) {
    // ── Step 1: transfer_id (36 bytes) + session token (36 bytes) ─────────────
    // Cancelling `read_exact` here is safe: a timeout drops the whole
    // connection, so there is no next frame that could be desynchronised.
    let mut preamble = [0u8; 72];
    match tokio::time::timeout(DATA_HANDSHAKE_TIMEOUT, socket.read_exact(&mut preamble)).await {
        Ok(Ok(_)) => {}
        Ok(Err(_)) => {
            eprintln!("[TCP] could not read preamble");
            return;
        }
        Err(_) => {
            eprintln!("[TCP] preamble timed out");
            return;
        }
    }
    let (Ok(transfer_id), Ok(token)) = (
        std::str::from_utf8(&preamble[..36]),
        std::str::from_utf8(&preamble[36..]),
    ) else {
        eprintln!("[TCP] preamble is not valid UTF-8");
        return;
    };
    let transfer_id = transfer_id.to_string();

    // ── Step 2: the transfer must have been approved by the user ──────────────
    let meta = lock(&APPROVED_TRANSFERS).remove(&transfer_id);
    let Some(meta) = meta else {
        eprintln!("[TCP] refused {transfer_id}: not approved by the user");
        emit(
            "security-alert",
            json!({ "message": "محاولة نقل ملف بدون موافقة — تم الرفض" }),
        );
        return;
    };

    // ── Step 3: and the data channel must present that transfer's session ─────
    if meta.session_token != token {
        eprintln!("[TCP] refused {transfer_id}: session token mismatch");
        emit(
            "security-alert",
            json!({ "message": "قناة بيانات بجلسة غير مطابقة — تم الرفض" }),
        );
        return;
    }

    println!("[TCP] transfer started: {transfer_id}");
    let (file_name, file_size) = (meta.file_name, meta.file_size);
    let safe_name = sanitize_filename(&file_name);

    // ── Step 4: open the output file inside the sandboxed download folder ─────
    let mut downloads_dir = dirs::download_dir().unwrap_or_else(std::env::temp_dir);
    downloads_dir.push("Wasl");
    if let Err(e) = std::fs::create_dir_all(&downloads_dir) {
        eprintln!("[TCP] cannot create downloads dir: {e}");
        return;
    }

    let (std_file, file_path) = match create_unique_file(&downloads_dir, &safe_name) {
        Some(pair) => pair,
        None => {
            eprintln!("[TCP] cannot create an output file for {safe_name:?}");
            fail_transfer(&transfer_id, &safe_name);
            return;
        }
    };
    // Async handle: a blocking write per megabyte stalled a tokio worker.
    let mut file = tokio::fs::File::from_std(std_file);

    log_transfer(
        &transfer_id,
        &safe_name,
        file_size,
        "INCOMING",
        "TRANSFERRING",
        0.0,
    );

    // ── Step 5: read chunked frames ───────────────────────────────────────────
    // Frame: [ChunkIndex(4B BE) | DataLen(4B BE) | Data(NB) | SHA256(32B)]
    let mut total_received: u64 = 0;
    let mut header = [0u8; 8];
    let mut flush = ProgressFlusher::new();
    let started = Instant::now();
    // Whole-file digest — the per-chunk checksums are computed by the sender and
    // only guard transport corruption, so verify the file against the hash from
    // the transfer request before declaring success.
    let mut whole_file = ring::digest::Context::new(&ring::digest::SHA256);
    let mut chunk_buf = vec![0u8; MAX_CHUNK_BYTES];

    // Stops at the declared size: a sender waiting for its receipt does not close.
    while total_received < file_size {
        {
            let status = lock(&ACTIVE_TRANSFER_STATUS)
                .get(&transfer_id)
                .cloned()
                .unwrap_or_else(|| "ACTIVE".to_string());
            if status == "CANCEL" {
                let _ = std::fs::remove_file(&file_path);
                update_transfer_status(&transfer_id, "CANCELLED", 0.0);
                lock(&ACTIVE_TRANSFER_STATUS).remove(&transfer_id);
                emit("transfer-cancelled", json!({ "transfer_id": transfer_id }));
                println!("[TCP] transfer {transfer_id} cancelled");
                return;
            }
            if status == "PAUSE" {
                tokio::time::sleep(Duration::from_millis(100)).await;
                continue;
            }
        }

        // Cancel-aware header read: a timeout only re-checks the control map,
        // it never discards bytes that already arrived.
        let cancelled = || {
            lock(&ACTIVE_TRANSFER_STATUS)
                .get(&transfer_id)
                .map(|s| s == "CANCEL")
                .unwrap_or(false)
        };
        match fill_frame_header(&mut socket, &mut header, DATA_IDLE_POLL, cancelled).await {
            Ok(FillOutcome::Complete) => {}
            Ok(FillOutcome::Eof) => break, // stream closed
            Ok(FillOutcome::Cancelled) => {
                let _ = std::fs::remove_file(&file_path);
                update_transfer_status(&transfer_id, "CANCELLED", 0.0);
                lock(&ACTIVE_TRANSFER_STATUS).remove(&transfer_id);
                emit("transfer-cancelled", json!({ "transfer_id": transfer_id }));
                println!("[TCP] transfer {transfer_id} cancelled");
                return;
            }
            Err(e) => {
                eprintln!("[TCP] read error while waiting for a frame: {e}");
                break;
            }
        }

        let chunk_index = u32::from_be_bytes([header[0], header[1], header[2], header[3]]);
        let data_len = u32::from_be_bytes([header[4], header[5], header[6], header[7]]) as usize;

        if data_len == 0 || data_len > MAX_CHUNK_BYTES {
            eprintln!("[TCP] invalid data_len={data_len} at chunk #{chunk_index}");
            let _ = std::fs::remove_file(&file_path);
            fail_transfer(&transfer_id, &safe_name);
            return;
        }

        // Reuse one buffer instead of allocating a megabyte per chunk.
        let data_buf = &mut chunk_buf[..data_len];
        if socket.read_exact(data_buf).await.is_err() {
            eprintln!("[TCP] truncated data on chunk #{chunk_index}");
            fail_transfer(&transfer_id, &safe_name);
            return;
        }

        let mut checksum_buf = [0u8; 32];
        if socket.read_exact(&mut checksum_buf).await.is_err() {
            eprintln!("[TCP] truncated checksum on chunk #{chunk_index}");
            fail_transfer(&transfer_id, &safe_name);
            return;
        }

        let computed = ring::digest::digest(&ring::digest::SHA256, data_buf);
        if computed.as_ref() != checksum_buf {
            eprintln!("[TCP] checksum mismatch on chunk #{chunk_index} — aborting");
            let _ = std::fs::remove_file(&file_path);
            fail_transfer(&transfer_id, &safe_name);
            return;
        }

        if let Err(e) = file.write_all(data_buf).await {
            eprintln!("[TCP] disk write error on chunk #{chunk_index}: {e}");
            fail_transfer(&transfer_id, &safe_name);
            return;
        }
        whole_file.update(data_buf);

        // `file_size` is guaranteed non-zero: zero-byte offers are rejected in
        // handle_transfer_request, so the declared-size cap always applies.
        let Some(new_total) = total_received.checked_add(data_len as u64) else {
            eprintln!("[TCP] {transfer_id}: byte counter overflow — aborting");
            let _ = std::fs::remove_file(&file_path);
            fail_transfer(&transfer_id, &safe_name);
            return;
        };
        total_received = new_total;

        // A sender must not exceed the size it declared in the request.
        if total_received > file_size {
            eprintln!("[TCP] {transfer_id}: received {total_received} > declared {file_size} — aborting");
            let _ = std::fs::remove_file(&file_path);
            fail_transfer(&transfer_id, &safe_name);
            emit(
                "security-alert",
                json!({ "message": "الملف الوارد تجاوز الحجم المعلن — تم الرفض" }),
            );
            return;
        }

        let progress = if file_size > 0 {
            (total_received as f64 / file_size as f64).min(1.0)
        } else {
            0.5
        };

        // Persist/emit at most twice a second instead of once per megabyte.
        if flush.should_flush(progress) {
            update_transfer_status(&transfer_id, "TRANSFERRING", progress);
            emit(
                "transfer-progress",
                TransferProgressEvent {
                    transfer_id: transfer_id.clone(),
                    file_name: safe_name.clone(),
                    direction: "INCOMING".into(),
                    status: "TRANSFERRING".into(),
                    progress,
                    bytes_transferred: total_received,
                    speed_mbps: mbps(total_received, started),
                },
            );
        }
    }

    let _ = file.flush().await;

    // A stream that ends before the declared size is truncated, not complete.
    // Without this, a sender that closes early is only caught by the whole-file
    // hash — and that check is skipped when no checksum was supplied.
    if total_received != file_size {
        eprintln!(
            "[TCP] {transfer_id}: stream ended at {total_received}/{file_size} bytes — discarding"
        );
        let _ = std::fs::remove_file(&file_path);
        fail_transfer(&transfer_id, &safe_name);
        return;
    }

    // Verify the whole file against the hash the sender committed to up front.
    if !meta.checksum.is_empty() {
        let actual = hex::encode(whole_file.finish().as_ref());
        if !actual.eq_ignore_ascii_case(&meta.checksum) {
            eprintln!("[TCP] {transfer_id}: whole-file checksum mismatch — discarding");
            let _ = std::fs::remove_file(&file_path);
            fail_transfer(&transfer_id, &safe_name);
            emit(
                "security-alert",
                json!({ "message": "فشل التحقق من سلامة الملف الوارد — تم حذفه" }),
            );
            return;
        }
    }

    let final_size = file_path
        .metadata()
        .map(|m| m.len())
        .unwrap_or(total_received);
    log_transfer(
        &transfer_id,
        &safe_name,
        final_size,
        "INCOMING",
        "COMPLETED",
        1.0,
    );
    lock(&ACTIVE_TRANSFER_STATUS).remove(&transfer_id);

    emit(
        "transfer-completed",
        TransferProgressEvent {
            transfer_id: transfer_id.clone(),
            file_name: safe_name.clone(),
            direction: "INCOMING".into(),
            status: "COMPLETED".into(),
            progress: 1.0,
            bytes_transferred: final_size,
            speed_mbps: mbps(final_size, started),
        },
    );
    println!("[TCP] transfer {transfer_id} complete: {file_path:?} ({final_size} bytes)");
    // A phone up to 0.5.1 has hung up by now; that is fine.
    let _ = socket.write_all(&[RECEIPT_SAVED]).await;
    let _ = socket.shutdown().await;
}

fn fail_transfer(transfer_id: &str, file_name: &str) {
    update_transfer_status(transfer_id, "FAILED", 0.0);
    emit(
        "transfer-failed",
        json!({ "transfer_id": transfer_id, "file_name": file_name }),
    );
}

// ─── Desktop → Android File Sender (TLS) ──────────────────────────────────────

/// Offer a file to a paired phone, wait for the user on that phone to accept,
/// then stream it over a TLS channel pinned to that phone's certificate.
pub async fn send_file_to_android(
    device_id: String,
    file_path: std::path::PathBuf,
) -> SendResult {
    let transfer_id = Uuid::new_v4().to_string();
    let file_name = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();

    // The phone must be connected: that is where the pinned fingerprint and the
    // control channel we need both come from.
    let device = lock(&CONNECTED_ANDROIDS)
        .iter()
        .find(|d| d.id == device_id)
        .cloned();

    let Some(device) = device else {
        return SendResult {
            transfer_id,
            success: false,
            error: Some("الجهاز غير متصل".into()),
        };
    };

    if device.data_fingerprint.len() != 64 {
        return SendResult {
            transfer_id,
            success: false,
            error: Some("الجهاز لم يقدّم بصمة شهادة صالحة — أعد الإقران".into()),
        };
    }

    let file_size = match std::fs::metadata(&file_path) {
        Ok(m) => m.len(),
        Err(e) => {
            return SendResult {
                transfer_id,
                success: false,
                error: Some(e.to_string()),
            }
        }
    };

    let checksum = match file_sha256(&file_path).await {
        Ok(c) => c,
        Err(e) => {
            return SendResult {
                transfer_id,
                success: false,
                error: Some(e.to_string()),
            }
        }
    };

    log_transfer(
        &transfer_id,
        &file_name,
        file_size,
        "OUTGOING",
        "PENDING",
        0.0,
    );

    // ── Ask the phone's user first ────────────────────────────────────────────
    let (tx, rx) = oneshot::channel::<PhoneAnswer>();
    lock(&OUTBOUND_APPROVAL).insert(transfer_id.clone(), tx);

    let request = json!({
        "type": "TRANSFER_REQUEST",
        "timestamp": chrono::Utc::now().timestamp_millis(),
        "payload": {
            "transfer_id": transfer_id,
            "sender_device_name": "الكمبيوتر",
            "total_files": 1,
            "total_size_bytes": file_size,
            "files": [{
                "file_id": transfer_id,
                "file_name": file_name,
                "file_size": file_size,
                "checksum_sha256": checksum,
                "is_directory": false
            }]
        }
    });

    if device.outbox.send(Message::Text(request.to_string())).is_err() {
        lock(&OUTBOUND_APPROVAL).remove(&transfer_id);
        fail_transfer(&transfer_id, &file_name);
        return SendResult {
            transfer_id,
            success: false,
            error: Some("انقطع الاتصال بالجهاز".into()),
        };
    }

    let answer = match tokio::time::timeout(APPROVAL_TIMEOUT, rx).await {
        Ok(Ok(answer)) => answer,
        _ => {
            lock(&OUTBOUND_APPROVAL).remove(&transfer_id);
            PhoneAnswer { accepted: false, confirms: false }
        }
    };

    if !answer.accepted {
        update_transfer_status(&transfer_id, "REJECTED", 0.0);
        return SendResult {
            transfer_id,
            success: false,
            error: Some("رفض الجهاز استلام الملف أو انتهت المهلة".into()),
        };
    }

    // ── Approved: open the pinned TLS data channel ────────────────────────────
    update_transfer_status(&transfer_id, "CONNECTING", 0.0);

    let connector = match security::pinned_connector(&device.data_fingerprint) {
        Ok(c) => c,
        Err(e) => {
            fail_transfer(&transfer_id, &file_name);
            return SendResult {
                transfer_id,
                success: false,
                error: Some(e.to_string()),
            };
        }
    };

    let addr = format!("{}:{}", device.ip, device.tcp_port);
    let tcp = match tokio::net::TcpStream::connect(&addr).await {
        Ok(s) => s,
        Err(e) => {
            fail_transfer(&transfer_id, &file_name);
            return SendResult {
                transfer_id,
                success: false,
                error: Some(format!("Connection failed: {e}")),
            };
        }
    };

    // The certificate is pinned by fingerprint, so the SNI name is a placeholder.
    let server_name = match rustls::pki_types::ServerName::try_from("wasl") {
        Ok(n) => n,
        Err(e) => {
            fail_transfer(&transfer_id, &file_name);
            return SendResult {
                transfer_id,
                success: false,
                error: Some(e.to_string()),
            };
        }
    };

    let mut stream = match connector.connect(server_name, tcp).await {
        Ok(s) => s,
        Err(e) => {
            fail_transfer(&transfer_id, &file_name);
            emit(
                "security-alert",
                json!({ "message": format!("فشل التحقق من شهادة الجهاز: {e}") }),
            );
            return SendResult {
                transfer_id,
                success: false,
                error: Some(format!("TLS handshake failed: {e}")),
            };
        }
    };

    // Preamble: transfer_id (36) + the session token we issued this phone at
    // AUTH_OK (36). The phone's receiver refuses the stream unless the token
    // matches its live control session — mirroring what the desktop receiver
    // already enforces in the other direction.
    let mut preamble = Vec::with_capacity(72);
    preamble.extend_from_slice(transfer_id.as_bytes());
    preamble.extend_from_slice(device.session_token.as_bytes());
    if preamble.len() != 72 || stream.write_all(&preamble).await.is_err() {
        fail_transfer(&transfer_id, &file_name);
        return SendResult {
            transfer_id,
            success: false,
            error: Some("Failed to send transfer preamble".into()),
        };
    }

    let mut file = match tokio::fs::File::open(&file_path).await {
        Ok(f) => f,
        Err(e) => {
            fail_transfer(&transfer_id, &file_name);
            return SendResult {
                transfer_id,
                success: false,
                error: Some(e.to_string()),
            };
        }
    };

    update_transfer_status(&transfer_id, "TRANSFERRING", 0.0);

    let mut buf = vec![0u8; 1024 * 1024];
    let mut chunk_index: u32 = 0;
    let mut total_sent: u64 = 0;
    let mut flush = ProgressFlusher::new();
    let started = Instant::now();

    loop {
        // Cooperative pause / cancel — the desktop UI writes these into
        // ACTIVE_TRANSFER_STATUS via the `control_transfer` command, mirroring
        // what the receive loop already honours.
        loop {
            let ctl = lock(&ACTIVE_TRANSFER_STATUS)
                .get(&transfer_id)
                .cloned()
                .unwrap_or_default();
            match ctl.as_str() {
                "CANCEL" => {
                    lock(&ACTIVE_TRANSFER_STATUS).remove(&transfer_id);
                    update_transfer_status(&transfer_id, "CANCELLED", 0.0);
                    emit("transfer-cancelled", json!({ "transfer_id": transfer_id.clone() }));
                    return SendResult {
                        transfer_id,
                        success: false,
                        error: Some("cancelled".into()),
                    };
                }
                "PAUSE" => tokio::time::sleep(Duration::from_millis(150)).await,
                _ => break,
            }
        }

        let n = match file.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) => {
                fail_transfer(&transfer_id, &file_name);
                return SendResult {
                    transfer_id,
                    success: false,
                    error: Some(e.to_string()),
                };
            }
        };

        let chunk = &buf[..n];
        let chunk_checksum = ring::digest::digest(&ring::digest::SHA256, chunk);

        let mut frame = Vec::with_capacity(8 + n + 32);
        frame.extend_from_slice(&chunk_index.to_be_bytes());
        frame.extend_from_slice(&(n as u32).to_be_bytes());
        frame.extend_from_slice(chunk);
        frame.extend_from_slice(chunk_checksum.as_ref());

        if stream.write_all(&frame).await.is_err() {
            fail_transfer(&transfer_id, &file_name);
            return SendResult {
                transfer_id,
                success: false,
                error: Some("Write error during send".into()),
            };
        }

        total_sent += n as u64;
        chunk_index += 1;

        let progress = (total_sent as f64 / file_size.max(1) as f64).min(1.0);
        if flush.should_flush(progress) {
            update_transfer_status(&transfer_id, "TRANSFERRING", progress);
            emit(
                "transfer-progress",
                TransferProgressEvent {
                    transfer_id: transfer_id.clone(),
                    file_name: file_name.clone(),
                    direction: "OUTGOING".into(),
                    status: "TRANSFERRING".into(),
                    progress,
                    bytes_transferred: total_sent,
                    speed_mbps: mbps(total_sent, started),
                },
            );
        }
    }

    let _ = stream.flush().await;
    // Before shutting down: the phone stops at the declared size, then answers.
    if answer.confirms {
        let mut receipt = [0u8; 1];
        let got = tokio::time::timeout(RECEIPT_TIMEOUT, stream.read_exact(&mut receipt)).await;
        if !matches!(got, Ok(Ok(_)) if receipt[0] == RECEIPT_SAVED) {
            fail_transfer(&transfer_id, &file_name);
            return SendResult {
                transfer_id,
                success: false,
                error: Some("لم يؤكّد الهاتف حفظ الملف".into()),
            };
        }
    }
    let _ = stream.shutdown().await;
    update_transfer_status(&transfer_id, "COMPLETED", 1.0);
    emit(
        "transfer-completed",
        TransferProgressEvent {
            transfer_id: transfer_id.clone(),
            file_name,
            direction: "OUTGOING".into(),
            status: "COMPLETED".into(),
            progress: 1.0,
            bytes_transferred: total_sent,
            speed_mbps: mbps(total_sent, started),
        },
    );

    SendResult {
        transfer_id,
        success: true,
        error: None,
    }
}

/// Whole-file SHA-256, streamed so a large file never lands in memory.
async fn file_sha256(path: &std::path::Path) -> AppResult<String> {
    let mut file = tokio::fs::File::open(path).await?;
    let mut ctx = ring::digest::Context::new(&ring::digest::SHA256);
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = file.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        ctx.update(&buf[..n]);
    }
    Ok(hex::encode(ctx.finish().as_ref()))
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/// Rate-limits progress writes so a 1 GB transfer costs ~2 DB writes per second
/// instead of one per megabyte.
struct ProgressFlusher {
    last_at: Instant,
    last_progress: f64,
}

impl ProgressFlusher {
    fn new() -> Self {
        Self {
            last_at: Instant::now()
                .checked_sub(PROGRESS_FLUSH_INTERVAL)
                .unwrap_or_else(Instant::now),
            last_progress: 0.0,
        }
    }

    fn should_flush(&mut self, progress: f64) -> bool {
        let due = self.last_at.elapsed() >= PROGRESS_FLUSH_INTERVAL;
        let jumped = (progress - self.last_progress).abs() >= PROGRESS_FLUSH_DELTA;
        if due || jumped || progress >= 1.0 {
            self.last_at = Instant::now();
            self.last_progress = progress;
            return true;
        }
        false
    }
}

/// Throughput in **megabytes per second** — both UIs render `speed_mbps` with a
/// "MB/s" label, so the field must carry MB/s, not megabits.
fn mbps(bytes: u64, since: Instant) -> f64 {
    let secs = since.elapsed().as_secs_f64();
    if secs <= 0.0 {
        return 0.0;
    }
    (bytes as f64) / (secs * 1024.0 * 1024.0)
}

fn sanitize_filename(name: &str) -> String {
    let base = std::path::Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("received_file");

    let sanitized: String = base
        .chars()
        .filter(|c| !matches!(*c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0'))
        .collect();

    if sanitized.is_empty() {
        "received_file".to_string()
    } else {
        sanitized
    }
}

/// Create a fresh output file inside `dir`, picking a non-colliding name. The
/// file is opened with `create_new` so the name choice and the creation are one
/// atomic step — no TOCTOU window, and an existing file is never truncated.
fn create_unique_file(
    dir: &std::path::Path,
    name: &str,
) -> Option<(std::fs::File, std::path::PathBuf)> {
    let canonical_dir = match dir.canonicalize() {
        Ok(c) => c,
        Err(_) => {
            eprintln!("[SECURITY] cannot canonicalize downloads dir: {dir:?}");
            return None;
        }
    };

    let normalised = normalise_path(&canonical_dir.join(name));
    if !normalised.starts_with(&canonical_dir) {
        eprintln!("[SECURITY] path traversal attempt blocked: {name:?}");
        return None;
    }

    let stem = std::path::Path::new(name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file")
        .to_string();
    let ext = std::path::Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_string();

    for i in 0..=999 {
        let candidate = if i == 0 {
            canonical_dir.join(name)
        } else if ext.is_empty() {
            canonical_dir.join(format!("{stem} ({i})"))
        } else {
            canonical_dir.join(format!("{stem} ({i}).{ext}"))
        };
        match OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(f) => return Some((f, candidate)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => {
                eprintln!("[TCP] cannot create {candidate:?}: {e}");
                return None;
            }
        }
    }
    None
}

/// Resolve `..` and `.` components without requiring the path to exist.
fn normalise_path(path: &std::path::Path) -> std::path::PathBuf {
    let mut out = std::path::PathBuf::new();
    for component in path.components() {
        match component {
            std::path::Component::ParentDir => {
                out.pop();
            }
            std::path::Component::CurDir => {}
            c => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use tokio::io::AsyncWriteExt;

    #[tokio::test]
    async fn fill_frame_header_survives_partial_reads() {
        let (mut client, mut server) = tokio::io::duplex(64);

        let writer = tokio::spawn(async move {
            client.write_all(&[0, 0, 0]).await.unwrap();
            client.flush().await.unwrap();
            // Longer than DATA_IDLE_POLL. The old `timeout(read_exact)` lost
            // these three bytes here and desynchronised the stream.
            tokio::time::sleep(Duration::from_millis(350)).await;
            client.write_all(&[0, 1, 2, 3, 4]).await.unwrap();
            client.flush().await.unwrap();
        });

        let mut header = [0u8; 8];
        let outcome = fill_frame_header(&mut server, &mut header, DATA_IDLE_POLL, || false)
            .await
            .expect("read should not fail");

        assert_eq!(outcome, FillOutcome::Complete);
        assert_eq!(header, [0, 0, 0, 0, 1, 2, 3, 4]);
        writer.await.unwrap();
    }

    #[tokio::test]
    async fn fill_frame_header_reports_cancellation() {
        let (mut client, mut server) = tokio::io::duplex(64);
        client.write_all(&[1, 2, 3]).await.unwrap();
        client.flush().await.unwrap();

        let mut header = [0u8; 8];
        let outcome = fill_frame_header(&mut server, &mut header, DATA_IDLE_POLL, || true)
            .await
            .expect("read should not fail");

        assert_eq!(outcome, FillOutcome::Cancelled);
        assert_eq!(header[..3], [1, 2, 3]);
    }

    #[tokio::test]
    async fn fill_frame_header_reports_eof() {
        let (client, mut server) = tokio::io::duplex(64);
        drop(client);

        let mut header = [0u8; 8];
        let outcome = fill_frame_header(&mut server, &mut header, DATA_IDLE_POLL, || false)
            .await
            .expect("read should not fail");

        assert_eq!(outcome, FillOutcome::Eof);
    }

    struct Phone {
        id: &'static str,
        key: Ed25519KeyPair,
    }

    impl Phone {
        fn new(id: &'static str) -> Self {
            let rng = ring::rand::SystemRandom::new();
            let pkcs8 = Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
            Self { id, key: Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap() }
        }

        fn public_key(&self) -> String {
            hex::encode(self.key.public_key().as_ref())
        }

        fn proof(&self, code: &str, challenge: &str) -> String {
            let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, code.as_bytes());
            let message = format!(
                "wasl-pair-phone:{challenge}:{}:{}:{}",
                self.id, self.public_key(), tls_fingerprint()
            );
            hex::encode(ring::hmac::sign(&key, message.as_bytes()).as_ref())
        }

        /// Answer one challenge; returns the session token when accepted.
        async fn connect(&self, code: Option<&str>) -> Option<String> {
            let challenge = security::random_challenge().unwrap();
            let signature = self.key.sign(format!("{challenge}:{}", self.id).as_bytes());
            let mut response = json!({
                "type": "AUTH_RESPONSE",
                "device_id": self.id,
                "public_key": self.public_key(),
                "signature": hex::encode(signature.as_ref()),
            });
            if let Some(code) = code {
                response["pairing_proof"] = json!(self.proof(code, &challenge));
            }
            let mut read = futures_util::stream::iter([Ok(Message::Text(response.to_string()))]);
            let mut write = futures_util::sink::drain();
            let (outbox, _rx) = tokio::sync::mpsc::unbounded_channel();
            authenticate(&mut read, &mut write, &challenge, "127.0.0.1", &outbox)
                .await
                .map(|s| s.token)
        }
    }

    // One test, because it drives the process-wide pairing code and registry.
    #[tokio::test]
    async fn only_a_phone_that_knows_the_code_gets_a_session() {
        let phone = Phone::new("phone-1");
        let code = pairing_code().unwrap();

        assert!(phone.connect(None).await.is_none(), "unpaired phone was accepted");
        assert!(phone.connect(Some("000000000000")).await.is_none(), "wrong code was accepted");

        let first = phone.connect(Some(&code)).await.expect("pairing with the code");
        let second = phone.connect(None).await.expect("reconnecting once paired");

        // The code enrolled one phone and is now spent.
        assert!(Phone::new("phone-2").connect(Some(&code)).await.is_none(), "code was reused");
        assert_ne!(pairing_code().unwrap(), code);

        // Same id, different key.
        assert!(Phone::new("phone-1").connect(None).await.is_none(), "impersonator accepted");

        // The dead first connection closing must not take down the second.
        close_session("phone-1", &first);
        assert!(CONNECTION_MANAGER.validate_session("phone-1", &second));
        assert!(get_connected_android_devices().iter().any(|d| d.session_token == second));
        close_session("phone-1", &second);
        assert!(get_connected_android_devices().iter().all(|d| d.id != "phone-1"));
    }

    /// A phone that takes the whole file, then confirms it, or only hangs up.
    async fn send_to_phone(confirms: bool, says_saved: bool) -> SendResult {
        use tokio::io::AsyncReadExt;
        let cert = rcgen::generate_simple_self_signed(vec!["wasl".to_string()]).unwrap();
        // Each serialization signs anew, so the fingerprint comes from this very PEM.
        let cert_pem = cert.serialize_pem().unwrap();
        let der = rustls_pemfile::certs(&mut cert_pem.as_bytes()).next().unwrap().unwrap();
        let identity = crate::security::TlsIdentity {
            key_pem: cert.serialize_private_key_pem(),
            fingerprint: hex::encode(ring::digest::digest(&ring::digest::SHA256, &der)),
            cert_pem,
        };
        let acceptor =
            TlsAcceptor::from(crate::security::build_server_config(&identity).unwrap());
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let id = format!("phone-{port}");
        let (outbox, _inbox) = tokio::sync::mpsc::unbounded_channel();
        lock(&CONNECTED_ANDROIDS).push(AndroidDevice {
            id: id.clone(),
            name: id.clone(),
            ip: "127.0.0.1".into(),
            tcp_port: port,
            data_fingerprint: identity.fingerprint.clone(),
            session_token: Uuid::new_v4().to_string(),
            outbox,
        });

        let phone = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut tls = acceptor.accept(tcp).await.unwrap();
            // preamble, then one frame: header, "hello", checksum
            let mut received = [0u8; 72 + 8 + 5 + 32];
            tls.read_exact(&mut received).await.unwrap();
            if says_saved {
                tls.write_all(&[RECEIPT_SAVED]).await.unwrap();
            }
            let _ = tls.shutdown().await;
        });

        let path = std::env::temp_dir().join(format!("wasl-{port}.txt"));
        std::fs::write(&path, b"hello").unwrap();
        let sending = tokio::spawn(send_file_to_android(id.clone(), path.clone()));
        let approval = loop {
            // Tests run side by side: each takes one of the waiting offers.
            let waiting = {
                let mut map = lock(&OUTBOUND_APPROVAL);
                let key = map.keys().next().cloned();
                key.and_then(|k| map.remove(&k))
            };
            match waiting {
                Some(tx) => break tx,
                None => tokio::time::sleep(Duration::from_millis(5)).await,
            }
        };
        approval.send(PhoneAnswer { accepted: true, confirms }).unwrap();
        let result = sending.await.unwrap();
        phone.await.unwrap();
        lock(&CONNECTED_ANDROIDS).retain(|d| d.id != id);
        let _ = std::fs::remove_file(path);
        result
    }

    #[tokio::test]
    async fn a_file_counts_as_sent_once_the_phone_says_it_saved_it() {
        assert!(send_to_phone(true, true).await.success);
        assert!(!send_to_phone(true, false).await.success, "claimed without a receipt");
        // Phones up to 0.5.1 send no receipt.
        assert!(send_to_phone(false, false).await.success);
    }

    #[test]
    fn saved_flags_survive_and_default_to_unset() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL)")
            .unwrap();
        assert_eq!(read_flag(&conn, CLIPBOARD_ENABLED_KEY), None);
        write_flag(&conn, CLIPBOARD_ENABLED_KEY, false).unwrap();
        assert_eq!(read_flag(&conn, CLIPBOARD_ENABLED_KEY), Some(false));
        write_flag(&conn, CLIPBOARD_ENABLED_KEY, true).unwrap();
        assert_eq!(read_flag(&conn, CLIPBOARD_ENABLED_KEY), Some(true));
    }
}
