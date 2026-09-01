use std::collections::HashMap;
use std::sync::{Arc, Mutex};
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

// ─── Reconnection Strategy ───────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReconnectConfig {
    pub max_retries: u32,
    pub initial_delay_ms: u64,
    pub max_delay_ms: u64,
    pub backoff_factor: f64,
    pub heartbeat_interval_secs: u64,
    pub heartbeat_timeout_secs: u64,
}

impl Default for ReconnectConfig {
    fn default() -> Self {
        Self {
            max_retries: 5,
            initial_delay_ms: 500,
            max_delay_ms: 30_000,
            backoff_factor: 2.0,
            heartbeat_interval_secs: 15,
            heartbeat_timeout_secs: 45,
        }
    }
}

#[derive(Debug)]
struct RetryState {
    attempt: u32,
    delay_ms: u64,
}

impl RetryState {
    fn new() -> Self {
        Self { attempt: 0, delay_ms: 500 }
    }

    fn next_delay(&mut self, config: &ReconnectConfig) -> Option<u64> {
        if self.attempt >= config.max_retries {
            return None;
        }
        let delay = self.delay_ms;
        self.attempt += 1;
        self.delay_ms = (self.delay_ms as f64 * config.backoff_factor) as u64;
        if self.delay_ms > config.max_delay_ms {
            self.delay_ms = config.max_delay_ms;
        }
        Some(delay)
    }

    fn reset(&mut self) {
        self.attempt = 0;
        self.delay_ms = 500;
    }
}

// ─── Notification Events ─────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event_type", content = "data")]
pub enum ConnectionEvent {
    DeviceConnected { device_id: String, name: String, transport: TransportType },
    DeviceDisconnected { device_id: String, reason: String },
    DeviceReconnecting { device_id: String, attempt: u32, max_retries: u32 },
    DeviceReconnected { device_id: String },
    TransferStarted { transfer_id: String, file_name: String, direction: String },
    TransferCompleted { transfer_id: String, file_name: String },
    TransferFailed { transfer_id: String, reason: String },
    ClipboardSynced { content_type: String, source_device: String },
    LinkShared { url: String, source_device: String },
    SessionExpired { device_id: String },
    SecurityAlert { message: String },
}

// ─── Connection Manager ──────────────────────────────────────────────────────

pub struct ConnectionManager {
    connections: Arc<Mutex<HashMap<String, ConnectionInfo>>>,
    devices: Arc<Mutex<HashMap<String, DeviceIdentity>>>,
    sessions: Arc<Mutex<HashMap<String, Session>>>,
    retry_states: Arc<Mutex<HashMap<String, RetryState>>>,
    /// Keys seen during authentication, before register_device creates the row.
    pending_keys: Arc<Mutex<HashMap<String, String>>>,
    config: ReconnectConfig,
    event_log: Arc<Mutex<Vec<(i64, ConnectionEvent)>>>,
}

impl ConnectionManager {
    pub fn new() -> Self {
        Self {
            connections: Arc::new(Mutex::new(HashMap::new())),
            devices: Arc::new(Mutex::new(HashMap::new())),
            sessions: Arc::new(Mutex::new(HashMap::new())),
            retry_states: Arc::new(Mutex::new(HashMap::new())),
            pending_keys: Arc::new(Mutex::new(HashMap::new())),
            config: ReconnectConfig::default(),
            event_log: Arc::new(Mutex::new(Vec::new())),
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

        // Reset retry state on successful connection
        lock(&self.retry_states).remove(device_id);

        Some(session)
    }

    /// Validate a session token
    pub fn validate_session(&self, device_id: &str, token: &str) -> bool {
        let sessions = lock(&self.sessions);
        sessions.values().any(|s| {
            s.device_id == device_id && s.token == token && !s.is_expired()
        })
    }

    /// Mark connection as lost and start reconnection
    pub fn on_disconnect(&self, device_id: &str) -> Option<u64> {
        // Update connection state
        if let Some(conn) = lock(&self.connections).get_mut(device_id) {
            conn.state = ConnectionState::Reconnecting;
        }

        let mut retry_states = lock(&self.retry_states);
        let retry = retry_states.entry(device_id.to_string()).or_insert_with(RetryState::new);

        match retry.next_delay(&self.config) {
            Some(delay_ms) => {
                let attempt = retry.attempt;
                let max = self.config.max_retries;
                println!("[Reconnect] {} attempt {}/{} — waiting {}ms", device_id, attempt, max, delay_ms);
                Some(delay_ms)
            }
            None => {
                println!("[Reconnect] {} — max retries ({}) exceeded", device_id, self.config.max_retries);
                if let Some(conn) = lock(&self.connections).get_mut(device_id) {
                    conn.state = ConnectionState::Failed;
                }
                None
            }
        }
    }

    /// Update heartbeat timestamp
    pub fn heartbeat(&self, device_id: &str) {
        if let Some(conn) = lock(&self.connections).get_mut(device_id) {
            conn.last_heartbeat = Some(chrono::Utc::now().timestamp());
            if conn.state == ConnectionState::Reconnecting {
                conn.state = ConnectionState::Connected;
            }
        }
        // Reset retry on successful heartbeat
        lock(&self.retry_states).remove(device_id);
    }

    /// Get all active connections
    pub fn get_connections(&self) -> Vec<ConnectionInfo> {
        lock(&self.connections).values().cloned().collect()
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
        if blocked {
            self.disconnect_device(device_id);
        }
    }

    /// Trust/untrust a device
    pub fn set_device_trusted(&self, device_id: &str, trusted: bool) {
        if let Some(device) = lock(&self.devices).get_mut(device_id) {
            device.is_trusted = trusted;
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

    /// Remove device completely
    pub fn remove_device(&self, device_id: &str) {
        self.disconnect_device(device_id);
        lock(&self.connections).remove(device_id);
        lock(&self.devices).remove(device_id);
        lock(&self.sessions).retain(|_, s| s.device_id != device_id);
        lock(&self.retry_states).remove(device_id);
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

    pub fn is_trusted(&self, device_id: &str) -> bool {
        lock(&self.devices)
            .get(device_id)
            .map(|d| d.is_trusted)
            .unwrap_or(false)
    }

    pub fn device_name(&self, device_id: &str) -> Option<String> {
        lock(&self.devices).get(device_id).map(|d| d.name.clone())
    }

    /// Get reconnection config
    pub fn config(&self) -> &ReconnectConfig {
        &self.config
    }
}

// ─── Shared Static ───────────────────────────────────────────────────────────

lazy_static::lazy_static! {
    pub static ref CONNECTION_MANAGER: ConnectionManager = ConnectionManager::new();
}
