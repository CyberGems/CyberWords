//! Error type shared by commands and providers.
//!
//! Commands return `Result<T, AppError>`. The frontend receives a small
//! machine-readable payload ({ code, status?, notices? }) and translates it
//! through the shipped catalogs, so interface text never lives in Rust. The
//! `Display` implementation stays English because it only feeds logs and tests.

use serde::{Deserialize, Serialize, Serializer};

/// One provider problem attached to a word card.
///
/// The provider is a stable id (`google`, `mymemory`, `dictionary`,
/// `wiktionary`, `datamuse`) and the kind is a closed set. The card renders the
/// localized sentence from these values, never from a Rust-formatted message.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderNotice {
    pub provider: String,
    pub kind: NoticeKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NoticeKind {
    Timeout,
    Network,
    Http,
    Failed,
}

impl ProviderNotice {
    pub fn new(provider: &str, kind: NoticeKind) -> Self {
        Self {
            provider: provider.to_string(),
            kind,
            status: None,
        }
    }

    /// Classify a provider failure without copying its English detail into the
    /// card. HTTP statuses are kept for the localized message; the rest falls
    /// back to a generic "could not answer".
    pub fn from_error(provider: &str, error: &AppError) -> Self {
        match error {
            AppError::Timeout(_) => Self::new(provider, NoticeKind::Timeout),
            AppError::Network(_) => Self::new(provider, NoticeKind::Network),
            AppError::Provider(message) => match http_status(message) {
                Some(status) => Self {
                    provider: provider.to_string(),
                    kind: NoticeKind::Http,
                    status: Some(status),
                },
                None => Self::new(provider, NoticeKind::Failed),
            },
            _ => Self::new(provider, NoticeKind::Failed),
        }
    }
}

/// Extract the status from messages shaped like `provider: HTTP 429`.
fn http_status(message: &str) -> Option<u16> {
    let index = message.rfind("HTTP ")?;
    message[index + 5..]
        .split_whitespace()
        .next()?
        .parse()
        .ok()
}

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
    /// A definition provider missed its time budget.
    Timeout(u64),
    /// Every attempted provider failed or none was configured.
    NoAnswer(Vec<ProviderNotice>),
    /// A stable code for command-level failures (updater, shortcuts, ...).
    Coded { code: &'static str, detail: String },
}

impl AppError {
    pub fn coded(code: &'static str, detail: impl Into<String>) -> Self {
        Self::Coded {
            code,
            detail: detail.into(),
        }
    }

    /// Whether a provider answered "there is no such entry".
    ///
    /// A dictionary reports a word it does not know with HTTP 404. That is an
    /// answer, not an outage: every sentence gets one, so turning it into a
    /// notice would flag a normal phrase card as a failure and keep it out of
    /// the cache.
    pub fn is_not_found(&self) -> bool {
        matches!(self, AppError::Provider(message) if http_status(message) == Some(404))
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AppError::Network(message) => write!(f, "network: {message}"),
            AppError::Provider(message) => write!(f, "provider: {message}"),
            AppError::Storage(message) => write!(f, "storage: {message}"),
            AppError::Invalid(message) => write!(f, "invalid: {message}"),
            AppError::Timeout(seconds) => {
                write!(f, "timeout: provider did not answer within {seconds}s")
            }
            AppError::NoAnswer(notices) => {
                write!(f, "provider: no service answered ({} notice(s))", notices.len())
            }
            AppError::Coded { code, detail } => write!(f, "{code}: {detail}"),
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppErrorPayload<'a> {
    code: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notices: Option<&'a [ProviderNotice]>,
}

/// Serialize to a stable code the frontend can translate.
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        match self {
            AppError::Network(_) => AppErrorPayload {
                code: "network",
                status: None,
                notices: None,
            },
            AppError::Provider(message) => AppErrorPayload {
                code: if http_status(message).is_some() {
                    "http"
                } else {
                    "provider"
                },
                status: http_status(message),
                notices: None,
            },
            AppError::Storage(_) => AppErrorPayload {
                code: "storage",
                status: None,
                notices: None,
            },
            AppError::Invalid(message) => AppErrorPayload {
                code: match message.as_str() {
                    "empty query" => "queryEmpty",
                    "query too long" => "queryTooLong",
                    _ => "invalid",
                },
                status: None,
                notices: None,
            },
            AppError::Timeout(_) => AppErrorPayload {
                code: "timeout",
                status: None,
                notices: None,
            },
            AppError::NoAnswer(notices) => AppErrorPayload {
                code: "noProvider",
                status: None,
                notices: Some(notices.as_slice()),
            },
            AppError::Coded { code, .. } => AppErrorPayload {
                code,
                status: None,
                notices: None,
            },
        }
        .serialize(serializer)
    }
}

/// Convenience alias used across the crate.
pub use std::result::Result as StdResult;

pub type Result<T> = StdResult<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn http_status_is_extracted_from_provider_messages() {
        assert_eq!(http_status("google_translate: HTTP 429"), Some(429));
        assert_eq!(http_status("wiktionary: HTTP 404"), Some(404));
        assert_eq!(http_status("datamuse: error decoding response body"), None);
    }

    #[test]
    fn notices_classify_failures_without_english_text() {
        let timeout = ProviderNotice::from_error("dictionary", &AppError::Timeout(6));
        assert_eq!(timeout.provider, "dictionary");
        assert_eq!(timeout.kind, NoticeKind::Timeout);
        assert_eq!(timeout.status, None);

        let http = ProviderNotice::from_error(
            "google",
            &AppError::Provider("google_translate: HTTP 503".into()),
        );
        assert_eq!(http.kind, NoticeKind::Http);
        assert_eq!(http.status, Some(503));

        let network = ProviderNotice::from_error("mymemory", &AppError::Network("dns".into()));
        assert_eq!(network.kind, NoticeKind::Network);

        let json = serde_json::to_value(&http).unwrap();
        assert_eq!(json["provider"], "google");
        assert_eq!(json["kind"], "http");
        assert_eq!(json["status"], 503);
    }

    #[test]
    fn errors_serialize_as_translatable_codes() {
        let invalid = serde_json::to_value(AppError::Invalid("query too long".into())).unwrap();
        assert_eq!(invalid["code"], "queryTooLong");

        let no_answer = serde_json::to_value(AppError::NoAnswer(vec![ProviderNotice::new(
            "google",
            NoticeKind::Timeout,
        )]))
        .unwrap();
        assert_eq!(no_answer["code"], "noProvider");
        assert_eq!(no_answer["notices"][0]["provider"], "google");

        let coded = serde_json::to_value(AppError::coded("updateNotReady", "not downloaded"))
            .unwrap();
        assert_eq!(coded["code"], "updateNotReady");
        assert_eq!(coded.as_object().unwrap().len(), 1);
    }

    /// Only a 404 means "no entry". Any other status is still a failure, and
    /// a rate limit (429) in particular must keep reaching the card.
    #[test]
    fn only_a_404_is_a_missing_entry() {
        let missing = AppError::Provider("free_dictionary: HTTP 404".into());
        assert!(missing.is_not_found());

        let throttled = AppError::Provider("google_translate: HTTP 429".into());
        assert!(!throttled.is_not_found());

        let broken = AppError::Provider("free_dictionary: empty result".into());
        assert!(!broken.is_not_found());
        assert!(!AppError::Timeout(6).is_not_found());
    }
}
