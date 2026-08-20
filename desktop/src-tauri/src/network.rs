use std::collections::HashMap;
use std::net::UdpSocket;
use std::fs::OpenOptions;
use std::io::Write;
use mdns_sd::{ServiceDaemon, ServiceInfo};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::net::{TcpListener, TcpStream};
use tokio::io::AsyncReadExt;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::protocol::Message;
use futures_util::{StreamExt, SinkExt};
use rusqlite::{Connection, params};
use uuid::Uuid;
use std::sync::{Arc, Mutex};
use crate::connection_manager::{CONNECTION_MANAGER, TransportType};
use crate::clipboard_sync::CLIPBOARD_MANAGER;

// ─── Public Data Types ────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SystemInfo {
    pub ip: String,
    pub port: u16,
    pub device_name: String,
    pub device_id: String,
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
}

// ─── Internal Types ───────────────────────────────────────────────────────────

#[derive(Clone, Debug)]
struct PendingTransferMeta {
    file_name: String,
    file_size: u64,
    checksum: String,
}

/// Transfer request pending user approval on Desktop
#[derive(Clone, Debug)]
struct InboundRequest {
    transfer_id: String,
    file_name: String,
    file_size: u64,
    device_name: String,
}

pub struct SendResult {
    pub transfer_id: String,
    pub success: bool,
    pub error: Option<String>,
}

// ─── Global State ─────────────────────────────────────────────────────────────

lazy_static::lazy_static! {
    static ref ACTIVE_TRANSFER_STATUS: Arc<Mutex<HashMap<String, String>>> =
        Arc::new(Mutex::new(HashMap::new()));

    static ref DB_PATH: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));

    /// Populated on TRANSFER_REQUEST, consumed by TCP receiver
    static ref PENDING_TRANSFERS: Arc<Mutex<HashMap<String, PendingTransferMeta>>> =
        Arc::new(Mutex::new(HashMap::new()));

    /// Requests awaiting approval/rejection by UI
    static ref PENDING_APPROVAL: Arc<Mutex<HashMap<String, InboundRequest>>> =
        Arc::new(Mutex::new(HashMap::new()));

    /// Android devices currently connected via WebSocket
    static ref CONNECTED_ANDROIDS: Arc<Mutex<Vec<AndroidDevice>>> =
        Arc::new(Mutex::new(Vec::new()));
}

// ─── Public API ───────────────────────────────────────────────────────────────

pub fn get_local_ip() -> String {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| { s.connect("8.8.8.8:80")?; s.local_addr() })
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}

pub fn get_connected_android_devices() -> Vec<AndroidDevice> {
    CONNECTED_ANDROIDS.lock().unwrap().clone()
}

pub fn init_db() -> Result<(), String> {
    let mut db_path = std::env::temp_dir();
    db_path.push("devicelink_desktop.db");
    let path_str = db_path.to_string_lossy().to_string();
    *DB_PATH.lock().unwrap() = Some(path_str.clone());

    let conn = Connection::open(&path_str).map_err(|e| e.to_string())?;
    conn.execute_batch("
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
    ").map_err(|e| e.to_string())?;
    Ok(())
}

pub fn log_transfer(id: &str, file_name: &str, file_size: u64, direction: &str, status: &str, progress: f64) {
    if let Some(path) = &*DB_PATH.lock().unwrap() {
        if let Ok(conn) = Connection::open(path) {
            let _ = conn.execute(
                "INSERT OR REPLACE INTO transfers
                 (id, file_name, file_size, direction, status, progress, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![id, file_name, file_size as i64, direction, status, progress,
                        chrono::Utc::now().timestamp()],
            );
        }
    }
}

fn update_transfer_status(id: &str, status: &str, progress: f64) {
    if let Some(path) = &*DB_PATH.lock().unwrap() {
        if let Ok(conn) = Connection::open(path) {
            let _ = conn.execute(
                "UPDATE transfers SET status = ?1, progress = ?2 WHERE id = ?3",
                params![status, progress, id],
            );
        }
    }
}

pub fn read_transfer_history() -> Vec<TransferHistoryItem> {
    let mut list = Vec::new();
    if let Some(path) = &*DB_PATH.lock().unwrap() {
        if let Ok(conn) = Connection::open(path) {
            if let Ok(mut stmt) = conn.prepare(
                "SELECT id, file_name, file_size, direction, status, progress
                 FROM transfers ORDER BY created_at DESC LIMIT 200"
            ) {
                let rows = stmt.query_map([], |row| Ok(TransferHistoryItem {
                    id: row.get(0)?,
                    file_name: row.get(1)?,
                    file_size: row.get::<_, i64>(2)? as u64,
                    direction: row.get(3)?,
                    status: row.get(4)?,
                    progress: row.get(5)?,
                }));
                if let Ok(items) = rows {
                    for item in items.flatten() { list.push(item); }
                }
            }
        }
    }
    list
}

pub fn clear_transfer_history() -> Result<(), String> {
    if let Some(path) = &*DB_PATH.lock().unwrap() {
        if let Ok(conn) = Connection::open(path) {
            conn.execute("DELETE FROM transfers", []).map_err(|e| e.to_string())?;
            return Ok(());
        }
    }
    Ok(())
}

pub fn start_mdns_broadcaster(device_id: &str, device_name: &str, port: u16) -> Result<ServiceDaemon, String> {
    let mdns = ServiceDaemon::new().map_err(|e| e.to_string())?;
    let service_type = "_devicelink._tcp.local.";
    let instance_name = format!("{}_desktop", device_name);
    let host_name = format!("{}.local.", device_id);
    let ip = get_local_ip();

    let properties = [
        ("id",   device_id.to_string()),
        ("name", device_name.to_string()),
        ("type", "WINDOWS".to_string()),
    ];

    let my_service = ServiceInfo::new(service_type, &instance_name, &host_name, &ip, port, &properties[..])
        .map_err(|e| e.to_string())?;
    mdns.register(my_service).map_err(|e| e.to_string())?;
    println!("[mDNS] Registered: {} at {}:{}", instance_name, ip, port);
    Ok(mdns)
}

// ─── WebSocket Control Server ─────────────────────────────────────────────────

pub fn run_control_server(port: u16) {
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let addr = format!("0.0.0.0:{}", port);
        let listener = TcpListener::bind(&addr).await
            .unwrap_or_else(|e| panic!("Failed to bind WS server on {}: {}", addr, e));
        println!("[WS] Control Server on {}", addr);

        while let Ok((stream, peer)) = listener.accept().await {
            let peer_ip = peer.ip().to_string();
            println!("[WS] Client connected: {}", peer_ip);
            tokio::spawn(handle_control_connection(stream, peer_ip));
        }
    });
}

async fn handle_control_connection(stream: tokio::net::TcpStream, peer_ip: String) {
    let ws_stream = match accept_async(stream).await {
        Ok(ws) => ws,
        Err(e) => { eprintln!("[WS] Handshake failed from {}: {}", peer_ip, e); return; }
    };

    let (mut write, mut read) = ws_stream.split();
    let mut device_registered = false;

    while let Some(Ok(msg)) = read.next().await {
        if let Message::Text(text) = msg {
            let parsed = match serde_json::from_str::<serde_json::Value>(&text) {
                Ok(v) => v,
                Err(_) => continue,
            };
            let msg_type = parsed["type"].as_str().unwrap_or("");

            match msg_type {
                "HELLO" => {
                    // Android announces itself: { type: "HELLO", device_id, device_name, tcp_port }
                    let device_id   = parsed["device_id"].as_str().unwrap_or("unknown").to_string();
                    let device_name = parsed["device_name"].as_str().unwrap_or("Android").to_string();
                    let tcp_port    = parsed["tcp_port"].as_u64().unwrap_or(50322) as u16;

                    let device = AndroidDevice {
                        id: device_id.clone(),
                        name: device_name.clone(),
                        ip: peer_ip.clone(),
                        tcp_port,
                    };

                    let mut devices = CONNECTED_ANDROIDS.lock().unwrap();
                    devices.retain(|d| d.id != device_id); // dedup
                    devices.push(device);
                    device_registered = true;

                    println!("[WS] Android registered: {} @ {}:{}", device_name, peer_ip, tcp_port);

                    let ack = json!({ "type": "HELLO_ACK", "status": "ok" });
                    let _ = write.send(Message::Text(ack.to_string())).await;
                }

                "TRANSFER_REQUEST" => {
                    let payload     = &parsed["payload"];
                    let transfer_id = payload["transfer_id"].as_str().unwrap_or("").to_string();

                    if let Some(file) = payload["files"].as_array().and_then(|a| a.first()) {
                        let file_name = file["file_name"].as_str().unwrap_or("unknown").to_string();
                        let file_size = file["file_size"].as_u64().unwrap_or(0);
                        let checksum  = file["checksum_sha256"].as_str().unwrap_or("").to_string();
                        let sender    = payload["sender_device_id"].as_str().unwrap_or("Android").to_string();

                        // Store metadata for TCP receiver
                        PENDING_TRANSFERS.lock().unwrap().insert(
                            transfer_id.clone(),
                            PendingTransferMeta { file_name: file_name.clone(), file_size, checksum },
                        );

                        // Log as PENDING (user hasn't approved yet)
                        log_transfer(&transfer_id, &file_name, file_size, "INCOMING", "PENDING", 0.0);

                        // Store request for UI approval — default deny until user accepts
                        PENDING_APPROVAL.lock().unwrap().insert(
                            transfer_id.clone(),
                            InboundRequest {
                                transfer_id: transfer_id.clone(),
                                file_name: file_name.clone(),
                                file_size,
                                device_name: sender.clone(),
                            },
                        );

                        // Emit notification to Tauri frontend (fires a window event)
                        // Frontend should call approve_transfer(transfer_id) or deny_transfer(transfer_id)
                        println!("[WS] Transfer '{}' awaiting user approval: {} ({} bytes) from {}", transfer_id, file_name, file_size, sender);

                        // For MVP: auto-accept after 0ms (replace with Tauri event in next phase)
                        PENDING_APPROVAL.lock().unwrap().remove(&transfer_id);
                        let response = json!({
                            "type": "TRANSFER_RESPONSE",
                            "timestamp": chrono::Utc::now().timestamp_millis(),
                            "payload": {
                                "transfer_id": transfer_id,
                                "accepted": true,
                                "bytes_received": 0
                            }
                        });
                        let _ = write.send(Message::Text(response.to_string())).await;
                        println!("[WS] Transfer '{}' accepted: {} ({} bytes)", transfer_id, file_name, file_size);
                    }
                }

                "TRANSFER_CONTROL" => {
                    let action      = parsed["payload"]["action"].as_str().unwrap_or("").to_string();
                    let transfer_id = parsed["payload"]["transfer_id"].as_str().unwrap_or("").to_string();

                    ACTIVE_TRANSFER_STATUS.lock().unwrap()
                        .insert(transfer_id.clone(), action.clone());
                    println!("[WS] Control: {} for {}", action, transfer_id);
                }

                "HEARTBEAT" => {
                    let device_id = parsed["device_id"].as_str().unwrap_or("").to_string();
                    CONNECTION_MANAGER.heartbeat(&device_id);
                    let pong = json!({ "type": "HEARTBEAT_ACK", "timestamp": chrono::Utc::now().timestamp_millis() });
                    let _ = write.send(Message::Text(pong.to_string())).await;
                }

                "CLIPBOARD_SYNC" => {
                    let payload = &parsed["payload"];
                    let content = payload["content"].as_str().unwrap_or("").to_string();
                    let source_device = parsed["device_id"].as_str().unwrap_or("unknown").to_string();

                    if !CLIPBOARD_MANAGER.is_enabled() {
                        println!("[WS] Clipboard sync disabled, ignoring");
                        continue;
                    }

                    match CLIPBOARD_MANAGER.validate_content(&content) {
                        Ok(()) => {
                            let data = CLIPBOARD_MANAGER.create_clipboard_data(&content, &source_device);
                            if CLIPBOARD_MANAGER.is_duplicate(&data) {
                                println!("[WS] Duplicate clipboard, skipping");
                                continue;
                            }
                            CLIPBOARD_MANAGER.record_sync(&source_device, &data.hash);
                            log_transfer(
                                &Uuid::new_v4().to_string(),
                                &format!("clipboard:{}", data.content_type),
                                content.len() as u64,
                                "INCOMING",
                                "COMPLETED",
                                1.0,
                            );
                            println!("[WS] Clipboard synced from {}: {:?} ({} bytes)",
                                source_device, data.content_type, content.len());
                            let ack = json!({
                                "type": "CLIPBOARD_SYNC_ACK",
                                "status": "ok",
                                "content_type": data.content_type,
                            });
                            let _ = write.send(Message::Text(ack.to_string())).await;
                        }
                        Err(e) => {
                            println!("[WS] Clipboard validation failed: {}", e);
                            let err = json!({ "type": "CLIPBOARD_SYNC_ACK", "status": "error", "error": e });
                            let _ = write.send(Message::Text(err.to_string())).await;
                        }
                    }
                }

                "LINK_SHARE" => {
                    let payload = &parsed["payload"];
                    let url = payload["url"].as_str().unwrap_or("").to_string();
                    let source_device = parsed["device_id"].as_str().unwrap_or("unknown").to_string();

                    if url.is_empty() || (!url.starts_with("http://") && !url.starts_with("https://")) {
                        let err = json!({ "type": "LINK_SHARE_ACK", "status": "error", "error": "Invalid URL" });
                        let _ = write.send(Message::Text(err.to_string())).await;
                        continue;
                    }

                    println!("[WS] Link shared from {}: {}", source_device, url);
                    let ack = json!({
                        "type": "LINK_SHARE_ACK",
                        "status": "ok",
                        "url": url,
                    });
                    let _ = write.send(Message::Text(ack.to_string())).await;
                }

                _ => {
                    println!("[WS] Unknown message type: {}", msg_type);
                }
            }
        }
    }

    // WebSocket disconnected — remove device from active list
    if device_registered {
        let mut devices = CONNECTED_ANDROIDS.lock().unwrap();
        devices.retain(|d| d.ip != peer_ip);
        println!("[WS] Device disconnected: {}", peer_ip);
    }
}

// ─── TCP Binary File Receiver ─────────────────────────────────────────────────

pub fn run_tcp_receiver_server(port: u16) {
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let addr = format!("0.0.0.0:{}", port);
        let listener = TcpListener::bind(&addr).await
            .unwrap_or_else(|e| panic!("Failed to bind TCP receiver on {}: {}", addr, e));
        println!("[TCP] Data Channel on {}", addr);

        while let Ok((socket, peer)) = listener.accept().await {
            println!("[TCP] Connection from {}", peer);
            tokio::spawn(handle_tcp_transfer(socket));
        }
    });
}

async fn handle_tcp_transfer(mut socket: tokio::net::TcpStream) {
    // ── Step 1: Read transfer_id (36 UTF-8 bytes = UUID v4) ──────────────────
    let mut id_buf = [0u8; 36];
    if socket.read_exact(&mut id_buf).await.is_err() {
        eprintln!("[TCP] Failed to read transfer_id");
        return;
    }
    let transfer_id = match std::str::from_utf8(&id_buf) {
        Ok(s) => s.to_string(),
        Err(_) => { eprintln!("[TCP] transfer_id is not valid UTF-8"); return; }
    };
    println!("[TCP] Transfer started: {}", transfer_id);

    // ── Step 2: Look up file metadata ────────────────────────────────────────
    let meta = PENDING_TRANSFERS.lock().unwrap().remove(&transfer_id);
    let (file_name, file_size, _expected_checksum) = match meta {
        Some(m) => (m.file_name, m.file_size, m.checksum),
        None => {
            eprintln!("[TCP] No metadata for transfer_id={}", transfer_id);
            (format!("received_{}.bin", Uuid::new_v4()), 0, String::new())
        }
    };

    // ── Step 3: Sanitize filename ─────────────────────────────────────────────
    let safe_name = sanitize_filename(&file_name);

    // ── Step 4: Open output file ──────────────────────────────────────────────
    let mut downloads_dir = dirs::download_dir().unwrap_or_else(|| std::env::temp_dir());
    downloads_dir.push("DeviceLink");
    if let Err(e) = std::fs::create_dir_all(&downloads_dir) {
        eprintln!("[TCP] Cannot create downloads dir: {}", e);
        return;
    }

    let file_path = resolve_unique_path(&downloads_dir, &safe_name);
    let mut file = match OpenOptions::new().create(true).write(true).open(&file_path) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("[TCP] Cannot create {:?}: {}", file_path, e);
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return;
        }
    };

    log_transfer(&transfer_id, &safe_name, file_size, "INCOMING", "TRANSFERRING", 0.0);

    // ── Step 5: Read chunked binary frames ────────────────────────────────────
    // Frame: [ChunkIndex(4B BE) | DataLen(4B BE) | Data(NB) | SHA256(32B)]
    let mut total_received: u64 = 0;
    let mut header = [0u8; 8];

    loop {
        // ── Check CANCEL/PAUSE before blocking read ───────────────────────────
        {
            let status = ACTIVE_TRANSFER_STATUS.lock().unwrap()
                .get(&transfer_id).cloned().unwrap_or_else(|| "ACTIVE".to_string());
            if status == "CANCEL" {
                let _ = std::fs::remove_file(&file_path);
                update_transfer_status(&transfer_id, "CANCELLED", 0.0);
                ACTIVE_TRANSFER_STATUS.lock().unwrap().remove(&transfer_id);
                println!("[TCP] Transfer {} cancelled", transfer_id);
                return;
            }
            if status == "PAUSE" {
                tokio::time::sleep(tokio::time::Duration::from_millis(100)).await;
                continue;
            }
        }

        // ── Non-blocking read with 200ms timeout so CANCEL/PAUSE are responsive ─
        match tokio::time::timeout(
            tokio::time::Duration::from_millis(200),
            socket.read_exact(&mut header),
        ).await {
            Ok(Ok(_)) => {} // header read successfully
            Ok(Err(_)) => break, // end of stream / connection closed
            Err(_) => continue,  // timeout — loop back to check status
        }

        let chunk_index = u32::from_be_bytes([header[0], header[1], header[2], header[3]]);
        let data_len    = u32::from_be_bytes([header[4], header[5], header[6], header[7]]) as usize;

        // Guard against memory bombs
        if data_len == 0 || data_len > 4 * 1024 * 1024 {
            eprintln!("[TCP] Invalid data_len={} at chunk #{}", data_len, chunk_index);
            let _ = std::fs::remove_file(&file_path);
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return;
        }

        let mut data_buf = vec![0u8; data_len];
        if socket.read_exact(&mut data_buf).await.is_err() {
            eprintln!("[TCP] Truncated data on chunk #{}", chunk_index);
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return;
        }

        let mut checksum_buf = [0u8; 32];
        if socket.read_exact(&mut checksum_buf).await.is_err() {
            eprintln!("[TCP] Truncated checksum on chunk #{}", chunk_index);
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return;
        }

        // Verify per-chunk SHA-256
        use ring::digest;
        let computed = digest::digest(&digest::SHA256, &data_buf);
        if computed.as_ref() != checksum_buf {
            eprintln!("[TCP] Checksum mismatch on chunk #{} — aborting", chunk_index);
            let _ = std::fs::remove_file(&file_path);
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return;
        }

        if let Err(e) = file.write_all(&data_buf) {
            eprintln!("[TCP] Disk write error on chunk #{}: {}", chunk_index, e);
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return;
        }

        total_received += data_len as u64;
        let progress = if file_size > 0 {
            (total_received as f64 / file_size as f64).min(1.0)
        } else { 0.5 };

        update_transfer_status(&transfer_id, "TRANSFERRING", progress);
    }

    // ── Step 6: Mark complete ─────────────────────────────────────────────────
    let final_size = file_path.metadata().map(|m| m.len()).unwrap_or(total_received);
    log_transfer(&transfer_id, &safe_name, final_size, "INCOMING", "COMPLETED", 1.0);
    ACTIVE_TRANSFER_STATUS.lock().unwrap().remove(&transfer_id);
    println!("[TCP] Transfer {} complete: {:?} ({} bytes)", transfer_id, file_path, final_size);
}

// ─── Desktop → Android File Sender ───────────────────────────────────────────

pub async fn send_file_to_android(ip: String, tcp_port: u16, file_path: std::path::PathBuf) -> SendResult {
    use tokio::io::AsyncWriteExt;
    use ring::digest;

    let transfer_id = Uuid::new_v4().to_string();
    let file_name = file_path.file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();

    let file_size = match std::fs::metadata(&file_path) {
        Ok(m) => m.len(),
        Err(e) => return SendResult { transfer_id, success: false, error: Some(e.to_string()) },
    };

    log_transfer(&transfer_id, &file_name, file_size, "OUTGOING", "CONNECTING", 0.0);

    let addr = format!("{}:{}", ip, tcp_port);
    let mut stream = match tokio::net::TcpStream::connect(&addr).await {
        Ok(s) => s,
        Err(e) => {
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return SendResult { transfer_id, success: false, error: Some(format!("Connection failed: {}", e)) };
        }
    };

    // Send transfer_id first (36 bytes)
    if stream.write_all(transfer_id.as_bytes()).await.is_err() {
        update_transfer_status(&transfer_id, "FAILED", 0.0);
        return SendResult { transfer_id, success: false, error: Some("Failed to send transfer_id".into()) };
    }

    let mut file = match tokio::fs::File::open(&file_path).await {
        Ok(f) => f,
        Err(e) => {
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return SendResult { transfer_id, success: false, error: Some(e.to_string()) };
        }
    };

    update_transfer_status(&transfer_id, "TRANSFERRING", 0.0);

    let chunk_size: usize = 1024 * 1024;
    let mut buf = vec![0u8; chunk_size];
    let mut chunk_index: u32 = 0;
    let mut total_sent: u64 = 0;

    loop {
        let n = match tokio::io::AsyncReadExt::read(&mut file, &mut buf).await {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) => {
                update_transfer_status(&transfer_id, "FAILED", total_sent as f64 / file_size.max(1) as f64);
                return SendResult { transfer_id, success: false, error: Some(e.to_string()) };
            }
        };

        let chunk = &buf[..n];
        let checksum = digest::digest(&digest::SHA256, chunk);

        // Frame: [index(4B)] [len(4B)] [data(nB)] [sha256(32B)]
        let mut frame = Vec::with_capacity(8 + n + 32);
        frame.extend_from_slice(&chunk_index.to_be_bytes());
        frame.extend_from_slice(&(n as u32).to_be_bytes());
        frame.extend_from_slice(chunk);
        frame.extend_from_slice(checksum.as_ref());

        if stream.write_all(&frame).await.is_err() {
            update_transfer_status(&transfer_id, "FAILED", 0.0);
            return SendResult { transfer_id, success: false, error: Some("Write error during send".into()) };
        }

        total_sent += n as u64;
        chunk_index += 1;
        update_transfer_status(&transfer_id, "TRANSFERRING", (total_sent as f64 / file_size as f64).min(1.0));
    }

    let _ = stream.flush().await;
    update_transfer_status(&transfer_id, "COMPLETED", 1.0);
    SendResult { transfer_id, success: true, error: None }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn sanitize_filename(name: &str) -> String {
    let base = std::path::Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("received_file");

    let sanitized: String = base.chars().filter(|c| {
        !matches!(*c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0')
    }).collect();

    if sanitized.is_empty() { "received_file".to_string() } else { sanitized }
}

fn resolve_unique_path(dir: &std::path::Path, name: &str) -> std::path::PathBuf {
    // Security: canonicalize the directory first (it must already exist)
    let canonical_dir = match dir.canonicalize() {
        Ok(c) => c,
        Err(_) => {
            eprintln!("[SECURITY] Cannot canonicalize downloads dir: {:?}", dir);
            return dir.join(format!("safe_{}", Uuid::new_v4()));
        }
    };

    let candidate = canonical_dir.join(name);

    // Security: verify candidate stays inside canonical_dir without canonicalize()
    // (file may not exist yet, so we normalise manually)
    let normalised = normalise_path(&candidate);
    if !normalised.starts_with(&canonical_dir) {
        eprintln!("[SECURITY] Path traversal attempt blocked: {:?}", candidate);
        return canonical_dir.join(format!("safe_{}", Uuid::new_v4()));
    }

    if !normalised.exists() { return normalised; }

    let stem = std::path::Path::new(name).file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let ext  = std::path::Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or("");

    for i in 1..=999 {
        let new_name = if ext.is_empty() {
            format!("{} ({})", stem, i)
        } else {
            format!("{} ({}).{}", stem, i, ext)
        };
        let path = canonical_dir.join(&new_name);
        if !path.exists() { return path; }
    }
    canonical_dir.join(format!("{}_{}", stem, Uuid::new_v4()))
}

/// Resolve `..` and `.` components without requiring the path to exist.
fn normalise_path(path: &std::path::Path) -> std::path::PathBuf {
    let mut out = std::path::PathBuf::new();
    for component in path.components() {
        match component {
            std::path::Component::ParentDir => { out.pop(); }
            std::path::Component::CurDir    => {}
            c                               => out.push(c),
        }
    }
    out
}
