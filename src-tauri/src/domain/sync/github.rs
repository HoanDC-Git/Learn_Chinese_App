use base64::{engine::general_purpose::STANDARD, Engine as _};
use reqwest::{StatusCode, Url};
use serde_json::{json, Value};
use std::fmt;
use std::time::Duration;

const API_BASE: &str = "https://api.github.com/";
const TIMEOUT_SECS: u64 = 25;

#[derive(Debug, Clone)]
pub struct GhConfig {
    pub owner: String,
    pub repo: String,
    pub path: String,
    pub token: String,
}

#[derive(Debug, Clone)]
pub struct RemoteFile {
    pub sha: String,
    pub text: String,
}

#[derive(Debug)]
pub enum GithubError {
    Conflict,
    Unauthorized,
    Forbidden,
    Decode(String),
    Http(u16, String),
    Network(String),
}

impl fmt::Display for GithubError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            GithubError::Conflict => write!(
                f,
                "File trên cloud vừa đổi (có thể laptop vừa đẩy). Hãy thử lại."
            ),
            GithubError::Unauthorized => {
                write!(f, "Token sai hoặc hết hạn, hãy tạo token mới.")
            }
            GithubError::Forbidden => write!(
                f,
                "Token thiếu quyền Contents trên repo này, hoặc GitHub đang giới hạn tần suất."
            ),
            GithubError::Decode(message) => write!(f, "GitHub trả định dạng lạ: {message}"),
            GithubError::Http(status, message) => {
                write!(f, "GitHub lỗi {status} khi đồng bộ file: {message}")
            }
            GithubError::Network(message) => write!(f, "{message}"),
        }
    }
}

impl std::error::Error for GithubError {}

fn client() -> Result<reqwest::Client, GithubError> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(TIMEOUT_SECS))
        .user_agent("hoan-hoc-tieng-trung/1.0")
        .build()
        .map_err(|e| GithubError::Network(format!("Không tạo được HTTP client: {e}")))
}

fn contents_url(cfg: &GhConfig) -> Result<Url, GithubError> {
    let mut url = Url::parse(API_BASE)
        .map_err(|e| GithubError::Network(format!("URL GitHub không hợp lệ: {e}")))?;
    {
        let mut segments = url
            .path_segments_mut()
            .map_err(|_| GithubError::Network("URL GitHub không hợp lệ.".to_string()))?;
        segments.pop_if_empty();
        segments
            .push("repos")
            .push(cfg.owner.trim())
            .push(cfg.repo.trim())
            .push("contents");
        for part in cfg.path.trim().trim_matches('/').split('/') {
            if !part.is_empty() {
                segments.push(part);
            }
        }
    }
    Ok(url)
}

fn decode_content(encoded: &str) -> Result<String, GithubError> {
    let cleaned: String = encoded.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = STANDARD
        .decode(cleaned)
        .map_err(|e| GithubError::Decode(format!("base64 không hợp lệ ({e})")))?;
    String::from_utf8(bytes)
        .map_err(|e| GithubError::Decode(format!("nội dung không phải UTF-8 ({e})")))
}

fn api_message(body: &Value) -> String {
    body.get("message")
        .and_then(Value::as_str)
        .unwrap_or("không có thông tin chi tiết")
        .to_string()
}

fn map_status(status: StatusCode, body: Value) -> GithubError {
    match status.as_u16() {
        401 => GithubError::Unauthorized,
        403 => GithubError::Forbidden,
        409 | 422 => GithubError::Conflict,
        code => GithubError::Http(code, api_message(&body)),
    }
}

async fn send(
    request: reqwest::RequestBuilder,
) -> Result<(StatusCode, Value), GithubError> {
    let response = request.send().await.map_err(|e| {
        if e.is_timeout() {
            GithubError::Network(format!(
                "Mạng quá chậm (quá {TIMEOUT_SECS}s), hãy thử lại."
            ))
        } else {
            GithubError::Network("Lỗi mạng, kiểm tra kết nối rồi thử lại.".to_string())
        }
    })?;

    let status = response.status();
    let body = response.json::<Value>().await.unwrap_or(Value::Null);
    Ok((status, body))
}

/// Tải `sync.json`. Trả `None` khi file chưa tồn tại.
pub async fn get_file(cfg: &GhConfig) -> Result<Option<RemoteFile>, GithubError> {
    let url = contents_url(cfg)?;
    let (status, body) = send(
        client()?
            .get(url)
            .bearer_auth(&cfg.token)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28"),
    )
    .await?;

    if status == StatusCode::OK {
        let sha = body
            .get("sha")
            .and_then(Value::as_str)
            .ok_or_else(|| GithubError::Decode("thiếu sha".to_string()))?;
        let content = body
            .get("content")
            .and_then(Value::as_str)
            .ok_or_else(|| GithubError::Decode("thiếu nội dung file".to_string()))?;
        let encoding = body
            .get("encoding")
            .and_then(Value::as_str)
            .unwrap_or_default();
        if encoding != "base64" {
            return Err(GithubError::Decode(format!(
                "encoding không phải base64 ({encoding})"
            )));
        }
        return Ok(Some(RemoteFile {
            sha: sha.to_string(),
            text: decode_content(content)?,
        }));
    }

    if status == StatusCode::NOT_FOUND {
        return Ok(None);
    }

    Err(map_status(status, body))
}

/// Ghi `sync.json`. `sha = None` để tạo file mới, truyền sha cũ để CAS.
pub async fn put_file(
    cfg: &GhConfig,
    text: &str,
    sha: Option<&str>,
    message: &str,
) -> Result<String, GithubError> {
    let url = contents_url(cfg)?;
    let mut payload = json!({
        "message": message,
        "content": STANDARD.encode(text.as_bytes()),
    });
    if let Some(sha) = sha {
        payload["sha"] = Value::String(sha.to_string());
    }

    let (status, body) = send(
        client()?
            .put(url)
            .bearer_auth(&cfg.token)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .json(&payload),
    )
    .await?;

    if status == StatusCode::OK || status == StatusCode::CREATED {
        return body
            .get("content")
            .and_then(|content| content.get("sha"))
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| GithubError::Decode("GitHub không trả sha mới".to_string()));
    }

    Err(map_status(status, body))
}
