//! Application error type. Replaces the `.unwrap()` calls that previously
//! panicked worker threads (and poisoned the global mutexes with them).

use std::sync::PoisonError;

pub type AppResult<T> = Result<T, AppError>;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),

    #[error("security error: {0}")]
    Security(String),

    #[error("network error: {0}")]
    Network(String),

    #[error("transfer rejected: {0}")]
    Rejected(String),

    #[error("internal lock was poisoned: {0}")]
    Lock(String),

    #[error("{0}")]
    Other(String),
}

impl<T> From<PoisonError<T>> for AppError {
    fn from(e: PoisonError<T>) -> Self {
        AppError::Lock(e.to_string())
    }
}

impl From<AppError> for String {
    fn from(e: AppError) -> String {
        e.to_string()
    }
}

impl serde::Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

/// Lock a mutex without panicking on poison: recover the inner guard instead,
/// so one failed thread cannot take down every later transfer.
pub fn lock<'a, T>(m: &'a std::sync::Mutex<T>) -> std::sync::MutexGuard<'a, T> {
    m.lock().unwrap_or_else(|poisoned| {
        eprintln!("[WARN] recovering from poisoned lock");
        poisoned.into_inner()
    })
}
