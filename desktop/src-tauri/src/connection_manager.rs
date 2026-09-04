use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::lock;

// ─── Transport Types ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum TransportType {
    LocalWiFi,
    Bluetooth,
    InternetRelay,
}

#[allow(dead_code)]
impl TransportType {
    pub fn display_name(&self) -> &str {
        match self {
            Self::LocalWiFi     => "Local Wi-Fi",
            Self::Bluetooth     => "Bluetooth",
            Self::InternetRelay => "Internet Relay",
        }
    }

    pub fn priority(&self) -> u8 {
        match self {
            Self::LocalWiFi     => 1,
            Self::Bluetooth     => 3,
            Self::InternetRelay => 2,
        }
    }
}

// ─── Device Identity & Trust ─────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceIdentity {
    pub device_id: String,
    pub name: String,
    pub platform: String,
    /// Ed25519 public key bound to this device on first pairing, lowercase hex.
    /// Once set it may never change — a different key means a different device.
    pub public_key: Option<String>,
    pub is_trusted: bool,
    pub is_blocked: bool,
    pub last_seen: i64,
    pub connection_method: Option<TransportType>,
    pub connection_count: u32,
}

// ─── Session Management ──────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub session_id: String,
    pub device_id: String,
    pub token: String,
    pub created_at: i64,
    pub expires_at: i64,
    pub transport: TransportType,
}

impl Session {
    pub fn new(device_id: &str, transport: TransportType) -> Self {
        let now = chrono::Utc::now().timestamp();
        Self {
            session_id: Uuid::new_v4().to_string(),
            device_id: device_id.to_string(),
            token: Uuid::new_v4().to_string(),
            created_at: now,
            expires_at: now + 3600, // 1 hour
            transport,
        }
    }

    pub fn is_expired(&self) -> bool {
        chrono::Utc::now().timestamp() > self.expires_at
    }
}

// ─── Connection State ────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConnectionState {
    Disconnected,
    Connecting,
    Connected,
    Reconnecting,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionInfo {
    pub device_id: String,
    pub transport: TransportType,
    pub state: ConnectionState,
    pub session: Option<Session>,
    pub connected_at: Option<i64>,
    pub last_heartbeat: Option<i64>,
    pub retry_count: u32,
}

// ─── Connection Manager ──────────────────────────────────────────────────────

pub struct ConnectionManager {
    connections: Arc<Mutex<HashMap<String, ConnectionInfo>>>,
    devices: Arc<Mutex<HashMap<String, DeviceIdentity>>>,
    sessions: Arc<Mutex<HashMap<String, Session>>>,
    /// Keys seen during authentication, before register_device creates the row.
    pending_keys: Arc<Mutex<HashMap<String, String>>>,
    /// SQLite file the trust store is mirrored to, so keys / trust / block flags
    /// survive a restart. `None` until `init_persistence` runs.
    persist_path: Arc<Mutex<Option<PathBuf>>>,
}

impl ConnectionManager {
    pub fn new() -> Self {
        Self {
            connections: Arc::new(Mutex::new(HashMap::new())),
            devices: Arc::new(Mutex::new(HashMap::new())),
            sessions: Arc::new(Mutex::new(HashMap::new())),
            pending_keys: Arc::new(Mutex::new(HashMap::new())),
            persist_path: Arc::new(Mutex::new(None)),
        }
    }

    // ─── Persistence ─────────────────────────────────────────────────────────

    /// Point the trust store at `db_path` and load every persisted device into
    /// memory. Safe to call more than once.
    pub fn init_persistence(&self, db_path: &str) {
        *lock(&self.persist_path) = Some(PathBuf::from(db_path));
        let Ok(conn) = Connection::open(db_path) else { return };
        let loaded = conn.prepare(
            "SELECT device_id, name, platform, public_key, is_trusted, is_blocked,
                    last_seen, connection_count FROM devices",
        ).and_then(|mut stmt| {
            let rows = stmt.query_map([], |r| {
                Ok(DeviceIdentity {
                    device_id: r.get(0)?,
                    name: r.get(1)?,
                    platform: r.get(2)?,
                    public_key: r.get(3)?,
                    is_trusted: r.get::<_, i64>(4)? != 0,
                    is_blocked: r.get::<_, i64>(5)? != 0,
                    last_seen: r.get(6)?,
                    connection_method: None,
                    connection_count: r.get::<_, i64>(7)? as u32,
                })
            })?;
            Ok(rows.flatten().collect::<Vec<_>>())
        });

        if let Ok(devices) = loaded {
            let mut map = lock(&self.devices);
            for d in devices {
                map.entry(d.device_id.clone()).or_insert(d);
            }
        }
    }

    /// Write one device row through to SQLite. Best effort — a failure here must
    /// never break an in-progress connection.
    fn persist(&self, d: &DeviceIdentity) {
        let Some(path) = lock(&self.persist_path).clone() else { return };
        let Ok(conn) = Connection::open(path) else { return };
        let _ = conn.execute(
            "INSERT OR REPLACE INTO devices
             (device_id, name, platform, public_key, is_trusted, is_blocked,
              last_seen, connection_count)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                d.device_id, d.name, d.platform, d.public_key,
                d.is_trusted as i64, d.is_blocked as i64,
                d.last_seen, d.connection_count as i64,
            ],
        );
    }

    fn persist_id(&self, device_id: &str) {
        let snapshot = lock(&self.devices).get(device_id).cloned();
        if let Some(d) = snapshot {
            self.persist(&d);
        }
    }

    /// Register a device identity
    pub fn register_device(&self, id: &str, name: &str, platform: &str) {
        let now = chrono::Utc::now().timestamp();
        let mut devices = lock(&self.devices);
        let entry = devices.entry(id.to_string()).or_insert_with(|| DeviceIdentity {
            device_id: id.to_string(),
            name: name.to_string(),
            platform: platform.to_string(),
            public_key: None,
            // A device is never trusted implicitly. Trust is granted by the user
            // (trust_device) after the pairing dialog, never by connecting.
            is_trusted: false,
            is_blocked: false,
            last_seen: now,
            connection_method: None,
            connection_count: 0,
        });
        entry.last_seen = now;
        entry.name = name.to_string();
        entry.connection_count += 1;
        if entry.public_key.is_none() {
            entry.public_key = lock(&self.pending_keys).remove(id);
        }
        let snapshot = entry.clone();
        drop(devices);
        self.persist(&snapshot);
    }

    /// Create a session for a connected device
    pub fn create_session(&self, device_id: &str, transport: TransportType) -> Option<Session> {
        let devices = lock(&self.devices);
        if let Some(device) = devices.get(device_id) {
            if device.is_blocked {
                return None;
            }
        }
        drop(devices);

        let session = Session::new(device_id, transport.clone());
        lock(&self.sessions).insert(session.session_id.clone(), session.clone());

        let conn = ConnectionInfo {
            device_id: device_id.to_string(),
            transport,
            state: ConnectionState::Connected,
            session: Some(session.clone()),
            connected_at: Some(chrono::Utc::now().timestamp()),
            last_heartbeat: Some(chrono::Utc::now().timestamp()),
            retry_count: 0,
        };
        lock(&self.connections).insert(device_id.to_string(), conn);

        Some(session)
    }

    /// Validate a session token
    pub fn validate_session(&self, device_id: &str, token: &str) -> bool {
        let sessions = lock(&self.sessions);
        sessions.values().any(|s| {
            s.device_id == device_id && s.token == token && !s.is_expired()
        })
    }

    /// Update heartbeat timestamp
    pub fn heartbeat(&self, device_id: &str) {
        if let Some(conn) = lock(&self.connections).get_mut(device_id) {
            conn.last_heartbeat = Some(chrono::Utc::now().timestamp());
            if conn.state == ConnectionState::Reconnecting {
                conn.state = ConnectionState::Connected;
            }
        }
    }

    /// Get all registered devices
    pub fn get_devices(&self) -> Vec<DeviceIdentity> {
        lock(&self.devices).values().cloned().collect()
    }

    /// Block/unblock a device
    pub fn set_device_blocked(&self, device_id: &str, blocked: bool) {
        if let Some(device) = lock(&self.devices).get_mut(device_id) {
            device.is_blocked = blocked;
        }
        self.persist_id(device_id);
        if blocked {
            self.disconnect_device(device_id);
        }
    }

    /// Trust/untrust a device
    pub fn set_device_trusted(&self, device_id: &str, trusted: bool) {
        if let Some(device) = lock(&self.devices).get_mut(device_id) {
            device.is_trusted = trusted;
        }
        self.persist_id(device_id);
    }

    /// Disconnect a device
    pub fn disconnect_device(&self, device_id: &str) {
        if let Some(conn) = lock(&self.connections).get_mut(device_id) {
            conn.state = ConnectionState::Disconnected;
            conn.session = None;
        }
        lock(&self.sessions).retain(|_, s| s.device_id != device_id);
    }

    /// Remove device completely
    pub fn remove_device(&self, device_id: &str) {
        self.disconnect_device(device_id);
        lock(&self.connections).remove(device_id);
        lock(&self.devices).remove(device_id);
        lock(&self.sessions).retain(|_, s| s.device_id != device_id);

        if let Some(path) = lock(&self.persist_path).clone() {
            if let Ok(conn) = Connection::open(path) {
                let _ = conn.execute("DELETE FROM devices WHERE device_id = ?1", params![device_id]);
            }
        }
    }

    /// Bind a public key to a device on first sight, or verify it has not
    /// changed. Returns false when a known device presents a different key,
    /// which is the signature of an impersonation attempt.
    pub fn bind_or_check_key(&self, device_id: &str, public_key: &str) -> bool {
        let mut devices = lock(&self.devices);
        match devices.get_mut(device_id) {
            Some(device) => match &device.public_key {
                Some(known) => known == public_key,
                None => {
                    device.public_key = Some(public_key.to_string());
                    let snapshot = device.clone();
                    drop(devices);
                    self.persist(&snapshot);
                    true
                }
            },
            // Unknown device: register_device runs next and will store the key.
            None => {
                self.pending_keys
                    .lock()
                    .map(|mut p| p.insert(device_id.to_string(), public_key.to_string()))
                    .is_ok()
            }
        }
    }

    pub fn is_blocked(&self, device_id: &str) -> bool {
        lock(&self.devices)
            .get(device_id)
            .map(|d| d.is_blocked)
            .unwrap_or(false)
    }

    #[allow(dead_code)]
    pub fn is_trusted(&self, device_id: &str) -> bool {
        lock(&self.devices)
            .get(device_id)
            .map(|d| d.is_trusted)
            .unwrap_or(false)
    }

    pub fn device_name(&self, device_id: &str) -> Option<String> {
        lock(&self.devices).get(device_id).map(|d| d.name.clone())
    }
}

// ─── Shared Static ───────────────────────────────────────────────────────────

lazy_static::lazy_static! {
    pub static ref CONNECTION_MANAGER: ConnectionManager = ConnectionManager::new();
}
