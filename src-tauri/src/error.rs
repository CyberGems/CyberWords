//! Error type shared by commands and providers.
//!
//! Commands return `Result<T, AppError>`; the enum serialises to a plain
//! string so the frontend can show it without parsing a nested structure.

use serde::{Serialize, Serializer};

#[derive(Debug)]
pub enum AppError {
    /// The request never reached the remote service.
    Network(String),
    /// The service answered, but with an error or an unusable body.
    Provider(String),
    /// Local persistence failed.
    Storage(String),
    /// The caller asked for something that cannot work.
    Invalid(String),
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AppError::Network(message) => write!(f, "network: {message}"),
            AppError::Provider(message) => write!(f, "provider: {message}"),
            AppError::Storage(message) => write!(f, "storage: {message}"),
            AppError::Invalid(message) => write!(f, "invalid: {message}"),
        }
    }
}

impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(value: rusqlite::Error) -> Self {
        AppError::Storage(value.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(value: std::io::Error) -> Self {
        AppError::Storage(value.to_string())
    }
}

impl From<tauri::Error> for AppError {
    fn from(value: tauri::Error) -> Self {
        AppError::Storage(value.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(value: serde_json::Error) -> Self {
        AppError::Storage(value.to_string())
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// Convenience alias used across the crate.
pub use std::result::Result as StdResult;

pub type Result<T> = StdResult<T, AppError>;
