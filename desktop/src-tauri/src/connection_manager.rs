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

/// Result of checking a device against the trust store.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PairingStatus {
    Paired,
    /// Never paired, or trust was withdrawn.
    NotPaired,
    /// A paired device id presented by someone holding a different key.
    KeyMismatch,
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
        // Trust is what authorises a session, so losing it ends the live one.
        if !trusted {
            self.disconnect_device(device_id);
        }
    }

    /// Disconnect a device
    pub fn disconnect_device(&self, device_id: &str) {
        if let Some(conn) = lock(&self.connections).get_mut(device_id) {
            conn.state = ConnectionState::Disconnected;
            conn.session = None;
        }
        lock(&self.sessions).retain(|_, s| s.device_id != device_id);
    }

    /// End one session, leaving any newer session of the same device alone. A
    /// phone that reconnects may be authenticated on the new socket before the
    /// old one is noticed dead. Returns whether this was the current session.
    pub fn end_session(&self, device_id: &str, token: &str) -> bool {
        lock(&self.sessions).retain(|_, s| s.token != token);
        let mut connections = lock(&self.connections);
        let Some(conn) = connections.get_mut(device_id) else { return true };
        if conn.session.as_ref().is_some_and(|s| s.token != token) {
            return false;
        }
        conn.state = ConnectionState::Disconnected;
        conn.session = None;
        true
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

    /// Enrol a device that just proved it knows the pairing code: bind its key and
    /// trust it. This may replace an earlier key — a reinstalled app has a new one,
    /// and the user authorised it by pairing again. A blocked device stays blocked.
    pub fn pair_device(&self, id: &str, name: &str, platform: &str, public_key: &str) -> bool {
        if self.is_blocked(id) {
            return false;
        }
        self.register_device(id, name, platform);
        if let Some(device) = lock(&self.devices).get_mut(id) {
            device.public_key = Some(public_key.to_string());
            device.is_trusted = true;
        }
        self.persist_id(id);
        true
    }

    /// Whether a device may connect without pairing again.
    pub fn check_paired(&self, device_id: &str, public_key: &str) -> PairingStatus {
        match lock(&self.devices).get(device_id) {
            Some(d) if d.is_trusted => match &d.public_key {
                Some(known) if known == public_key => PairingStatus::Paired,
                _ => PairingStatus::KeyMismatch,
            },
            _ => PairingStatus::NotPaired,
        }
    }

    pub fn is_blocked(&self, device_id: &str) -> bool {
        lock(&self.devices)
            .get(device_id)
            .map(|d| d.is_blocked)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unpaired_device_is_not_authorised() {
        let m = ConnectionManager::new();
        assert_eq!(m.check_paired("a", "k1"), PairingStatus::NotPaired);
        // A row left by an older version, where connecting alone registered it.
        m.register_device("a", "Phone", "Android");
        assert_eq!(m.check_paired("a", "k1"), PairingStatus::NotPaired);
    }

    #[test]
    fn pairing_binds_the_key_until_paired_again() {
        let m = ConnectionManager::new();
        assert!(m.pair_device("a", "Phone", "Android", "k1"));
        assert_eq!(m.check_paired("a", "k1"), PairingStatus::Paired);
        assert_eq!(m.check_paired("a", "k2"), PairingStatus::KeyMismatch);
        assert!(m.pair_device("a", "Phone", "Android", "k2"));
        assert_eq!(m.check_paired("a", "k2"), PairingStatus::Paired);
        m.set_device_trusted("a", false);
        assert_eq!(m.check_paired("a", "k2"), PairingStatus::NotPaired);
    }

    #[test]
    fn blocked_device_cannot_pair() {
        let m = ConnectionManager::new();
        m.pair_device("a", "Phone", "Android", "k1");
        m.set_device_blocked("a", true);
        assert!(!m.pair_device("a", "Phone", "Android", "k1"));
    }

    #[test]
    fn closing_an_old_session_keeps_the_new_one() {
        let m = ConnectionManager::new();
        let old = m.create_session("a", TransportType::LocalWiFi).unwrap();
        let new = m.create_session("a", TransportType::LocalWiFi).unwrap();
        assert!(!m.end_session("a", &old.token));
        assert!(!m.validate_session("a", &old.token));
        assert!(m.validate_session("a", &new.token));
        assert!(m.end_session("a", &new.token));
        assert!(!m.validate_session("a", &new.token));
    }
}
