use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::collections::HashMap;

// ─── Clipboard Data Types ────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ClipboardContentType {
    Text,
    Url,
    Email,
    Html,
}

impl ClipboardContentType {
    pub fn classify(content: &str) -> Self {
        let trimmed = content.trim();
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            Self::Url
        } else if trimmed.contains('@') && trimmed.contains('.') && !trimmed.contains(' ') {
            Self::Email
        } else if trimmed.contains('<') && trimmed.contains('>') {
            Self::Html
        } else {
            Self::Text
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClipboardData {
    pub content: String,
    pub content_type: ClipboardContentType,
    pub source_device_id: String,
    pub timestamp: i64,
    pub hash: String, // deduplication
}

// ─── Clipboard Manager ───────────────────────────────────────────────────────

pub struct ClipboardManager {
    last_synced_hash: Arc<Mutex<HashMap<String, String>>>, // device_id -> hash
    enabled: Arc<Mutex<bool>>,
    auto_sync: Arc<Mutex<bool>>,
}

impl ClipboardManager {
    pub fn new() -> Self {
        Self {
            last_synced_hash: Arc::new(Mutex::new(HashMap::new())),
            enabled: Arc::new(Mutex::new(true)),
            auto_sync: Arc::new(Mutex::new(true)),
        }
    }

    /// Check if clipboard sync is enabled
    pub fn is_enabled(&self) -> bool {
        *self.enabled.lock().unwrap()
    }

    /// Enable/disable clipboard sync
    pub fn set_enabled(&self, enabled: bool) {
        *self.enabled.lock().unwrap() = enabled;
    }

    /// Check if auto-sync is enabled
    pub fn is_auto_sync(&self) -> bool {
        *self.auto_sync.lock().unwrap()
    }

    /// Enable/disable auto-sync
    pub fn set_auto_sync(&self, auto: bool) {
        *self.auto_sync.lock().unwrap() = auto;
    }

    /// Create clipboard data with dedup hash
    pub fn create_clipboard_data(&self, content: &str, source_device_id: &str) -> ClipboardData {
        use std::collections::hash_map::DefaultHasher;
        use std::hash::{Hash, Hasher};

        let mut hasher = DefaultHasher::new();
        content.hash(&mut hasher);
        let hash = format!("{:x}", hasher.finish());

        ClipboardData {
            content: content.to_string(),
            content_type: ClipboardContentType::classify(content),
            source_device_id: source_device_id.to_string(),
            timestamp: chrono::Utc::now().timestamp(),
            hash,
        }
    }

    /// Check if this clipboard data is a duplicate (prevents loops)
    pub fn is_duplicate(&self, data: &ClipboardData) -> bool {
        let hashes = self.last_synced_hash.lock().unwrap();
        if let Some(last_hash) = hashes.get(&data.source_device_id) {
            return last_hash == &data.hash;
        }
        false
    }

    /// Record a synced clipboard hash
    pub fn record_sync(&self, device_id: &str, hash: &str) {
        self.last_synced_hash.lock().unwrap()
            .insert(device_id.to_string(), hash.to_string());
    }

    /// Validate clipboard content (security check)
    pub fn validate_content(&self, content: &str) -> Result<(), String> {
        // Max 1MB clipboard content
        if content.len() > 1_000_000 {
            return Err("Clipboard content too large (max 1MB)".into());
        }

        // Block null bytes
        if content.contains('\0') {
            return Err("Clipboard content contains invalid characters".into());
        }

        Ok(())
    }
}

// ─── Shared Static ───────────────────────────────────────────────────────────

lazy_static::lazy_static! {
    pub static ref CLIPBOARD_MANAGER: ClipboardManager = ClipboardManager::new();
}
