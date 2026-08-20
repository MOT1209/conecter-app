use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

// ─── Transfer Priority ───────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum TransferPriority {
    Low = 0,
    Normal = 1,
    High = 2,
    Urgent = 3,
}

// ─── Transfer Queue Item ─────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QueueItem {
    pub transfer_id: String,
    pub file_path: String,
    pub file_name: String,
    pub file_size: u64,
    pub target_device_id: String,
    pub target_ip: String,
    pub target_port: u16,
    pub priority: TransferPriority,
    pub status: QueueStatus,
    pub added_at: i64,
    pub started_at: Option<i64>,
    pub completed_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum QueueStatus {
    Queued,
    Transferring,
    Completed,
    Failed,
    Cancelled,
}

// ─── Adaptive Chunk Size ─────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct AdaptiveChunker {
    base_chunk_size: usize,
    current_chunk_size: usize,
    min_chunk_size: usize,
    max_chunk_size: usize,
    recent_speeds: VecDeque<f64>,
    window_size: usize,
}

impl AdaptiveChunker {
    pub fn new() -> Self {
        Self {
            base_chunk_size: 1024 * 1024,
            current_chunk_size: 1024 * 1024,
            min_chunk_size: 256 * 1024,
            max_chunk_size: 4 * 1024 * 1024,
            recent_speeds: VecDeque::with_capacity(10),
            window_size: 10,
        }
    }

    pub fn record_speed(&mut self, bytes_per_sec: f64) {
        let mbps = bytes_per_sec / (1024.0 * 1024.0);
        self.recent_speeds.push_back(mbps);
        if self.recent_speeds.len() > self.window_size {
            self.recent_speeds.pop_front();
        }
        self.adjust_chunk_size();
    }

    fn adjust_chunk_size(&mut self) {
        if self.recent_speeds.is_empty() { return; }
        let avg_speed: f64 = self.recent_speeds.iter().sum::<f64>() / self.recent_speeds.len() as f64;
        self.current_chunk_size = if avg_speed > 50.0 {
            self.max_chunk_size
        } else if avg_speed > 20.0 {
            (self.base_chunk_size * 2).min(self.max_chunk_size)
        } else if avg_speed > 5.0 {
            self.base_chunk_size
        } else if avg_speed > 1.0 {
            (self.base_chunk_size / 2).max(self.min_chunk_size)
        } else {
            self.min_chunk_size
        };
    }

    pub fn current_chunk_size(&self) -> usize { self.current_chunk_size }

    pub fn current_speed_mbps(&self) -> f64 {
        if self.recent_speeds.is_empty() { return 0.0; }
        self.recent_speeds.iter().sum::<f64>() / self.recent_speeds.len() as f64
    }
}

// ─── Transfer Optimizer ──────────────────────────────────────────────────────

pub struct TransferOptimizer {
    queue: Arc<Mutex<VecDeque<QueueItem>>>,
    active: Arc<Mutex<HashMap<String, QueueItem>>>,
    completed: Arc<Mutex<Vec<QueueItem>>>,
    chunkers: Arc<Mutex<HashMap<String, AdaptiveChunker>>>,
    file_hashes: Arc<Mutex<HashMap<String, String>>>, // file_path -> hash for dedup
    max_concurrent: Arc<Mutex<u32>>,
}

impl TransferOptimizer {
    pub fn new() -> Self {
        Self {
            queue: Arc::new(Mutex::new(VecDeque::new())),
            active: Arc::new(Mutex::new(HashMap::new())),
            completed: Arc::new(Mutex::new(Vec::new())),
            chunkers: Arc::new(Mutex::new(HashMap::new())),
            file_hashes: Arc::new(Mutex::new(HashMap::new())),
            max_concurrent: Arc::new(Mutex::new(3)),
        }
    }

    pub fn enqueue(&self, item: QueueItem) -> bool {
        let mut queue = self.queue.lock().unwrap();
        let pos = queue.iter().position(|i| item.priority > i.priority);
        match pos {
            Some(p) => queue.insert(p, item),
            None => queue.push_back(item),
        }
        true
    }

    pub fn dequeue(&self) -> Option<QueueItem> {
        self.queue.lock().unwrap().pop_front()
    }

    pub fn start_transfer(&self, item: QueueItem) {
        let mut active = self.active.lock().unwrap();
        active.insert(item.transfer_id.clone(), item);
    }

    pub fn complete_transfer(&self, transfer_id: &str) {
        let mut active = self.active.lock().unwrap();
        let mut completed = self.completed.lock().unwrap();
        if let Some(mut item) = active.remove(transfer_id) {
            item.status = QueueStatus::Completed;
            item.completed_at = Some(chrono::Utc::now().timestamp());
            completed.push(item);
            if completed.len() > 500 {
                completed.drain(0..100);
            }
        }
    }

    pub fn cancel_transfer(&self, transfer_id: &str) {
        self.active.lock().unwrap().remove(transfer_id);
        let mut queue = self.queue.lock().unwrap();
        queue.retain(|i| i.transfer_id != transfer_id);
    }

    pub fn get_or_create_chunker(&self, transfer_id: &str) -> AdaptiveChunker {
        let mut chunkers = self.chunkers.lock().unwrap();
        chunkers.entry(transfer_id.to_string())
            .or_insert_with(AdaptiveChunker::new)
            .clone()
    }

    pub fn update_chunker_speed(&self, transfer_id: &str, bytes_per_sec: f64) {
        let mut chunkers = self.chunkers.lock().unwrap();
        if let Some(chunker) = chunkers.get_mut(transfer_id) {
            chunker.record_speed(bytes_per_sec);
        }
    }

    pub fn is_duplicate_file(&self, file_path: &str, file_hash: &str) -> bool {
        let hashes = self.file_hashes.lock().unwrap();
        if let Some(existing) = hashes.get(file_path) {
            return existing == file_hash;
        }
        false
    }

    pub fn register_file_hash(&self, file_path: &str, hash: &str) {
        self.file_hashes.lock().unwrap()
            .insert(file_path.to_string(), hash.to_string());
    }

    pub fn set_max_concurrent(&self, max: u32) {
        *self.max_concurrent.lock().unwrap() = max.clamp(1, 10);
    }

    pub fn can_start_new_transfer(&self) -> bool {
        self.active.lock().unwrap().len() < *self.max_concurrent.lock().unwrap() as usize
    }

    pub fn queue_length(&self) -> usize {
        self.queue.lock().unwrap().len()
    }

    pub fn active_count(&self) -> usize {
        self.active.lock().unwrap().len()
    }

    pub fn get_queue(&self) -> Vec<QueueItem> {
        self.queue.lock().unwrap().iter().cloned().collect()
    }

    pub fn get_active(&self) -> Vec<QueueItem> {
        self.active.lock().unwrap().values().cloned().collect()
    }

    pub fn get_completed(&self) -> Vec<QueueItem> {
        self.completed.lock().unwrap().clone()
    }
}

// ─── Shared Static ───────────────────────────────────────────────────────────

lazy_static::lazy_static! {
    pub static ref TRANSFER_OPTIMIZER: TransferOptimizer = TransferOptimizer::new();
}
