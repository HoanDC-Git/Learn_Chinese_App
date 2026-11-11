use crate::app::state::AppState;
use crate::domain::config::{self, DEFAULT_SYNC_PATH};
use crate::domain::sync::github::{self, GhConfig, GithubError};
use crate::domain::sync::{
    self as sync_domain, SyncFile, UPDATED_BY_PHONE,
};
use crate::infra::models::Flashcard;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use tauri::State;
use tokio::sync::Mutex;

/// Chỉ cho phép một tiến trình sync chạm vào GitHub/DB tại một thời điểm.
static SYNC_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

#[derive(Debug, Clone, Serialize)]
pub struct SyncStatus {
    pub configured: bool,
    pub exists: bool,
    pub version: Option<i64>,
    pub updated_by: Option<String>,
    pub updated_at: Option<String>,
    pub card_count: usize,
    pub applied_results: usize,
    pub pushed: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SyncConfigView {
    pub owner: String,
    pub repo: String,
    pub path: String,
    pub token_set: bool,
    pub configured: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SaveSyncConfigInput {
    pub owner: String,
    pub repo: String,
    pub path: String,
    pub token: Option<String>,
}

fn unconfigured_status() -> SyncStatus {
    SyncStatus {
        configured: false,
        exists: false,
        version: None,
        updated_by: None,
        updated_at: None,
        card_count: 0,
        applied_results: 0,
        pushed: false,
    }
}

fn status_from_file(file: &SyncFile, applied_results: usize, pushed: bool) -> SyncStatus {
    SyncStatus {
        configured: true,
        exists: true,
        version: Some(file.version),
        updated_by: Some(file.updated_by.clone()),
        updated_at: Some(file.updated_at.clone()),
        card_count: file.cards.len(),
        applied_results,
        pushed,
    }
}

fn normalized_path(path: &str) -> String {
    let trimmed = path.trim().trim_matches('/');
    if trimmed.is_empty() {
        DEFAULT_SYNC_PATH.to_string()
    } else {
        trimmed.to_string()
    }
}

fn app_config_view(app: &config::AppConfig) -> SyncConfigView {
    let owner = app.sync_owner.trim().to_string();
    let repo = app.sync_repo.trim().to_string();
    let path = normalized_path(&app.sync_path);
    let token_set = app
        .sync_token
        .as_deref()
        .map(str::trim)
        .is_some_and(|token| !token.is_empty());
    SyncConfigView {
        configured: token_set && !owner.is_empty() && !repo.is_empty(),
        owner,
        repo,
        path,
        token_set,
    }
}

/// `Ok(None)` = chưa đủ owner/repo/token để sync.
fn load_gh_config() -> Result<Option<GhConfig>, String> {
    let app = config::get_saved_config();
    let view = app_config_view(&app);
    if !view.configured {
        return Ok(None);
    }

    let token = app
        .sync_token
        .unwrap_or_default()
        .trim()
        .to_string();
    if token.is_empty() {
        return Ok(None);
    }

    Ok(Some(GhConfig {
        owner: view.owner,
        repo: view.repo,
        path: view.path,
        token,
    }))
}

/// Dùng ở close handler để biết có nên hiện overlay "đang đồng bộ" không.
pub fn sync_is_configured() -> bool {
    matches!(load_gh_config(), Ok(Some(_)))
}

fn validate_repo_part(label: &str, value: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(format!("{label} không được trống."));
    }
    if value.contains('/') || value.contains(char::is_whitespace) {
        return Err(format!("{label} không được chứa dấu / hoặc khoảng trắng."));
    }
    Ok(value.to_string())
}

fn validate_path(path: &str) -> Result<String, String> {
    let path = normalized_path(path);
    if path.split('/').any(|part| part == ".." || part == ".") {
        return Err("Đường dẫn file sync không hợp lệ.".to_string());
    }
    Ok(path)
}

async fn load_live_cards(state: &AppState) -> Result<Vec<Flashcard>, String> {
    sqlx::query_as::<_, Flashcard>(
        r#"
        SELECT id, hanzi, pinyin, meaning, date_added, level, next_review, deleted_at
        FROM flashcards
        WHERE deleted_at IS NULL
        ORDER BY id
        "#,
    )
    .fetch_all(&state.db.app_db)
    .await
    .map_err(|e| e.to_string())
}

/// Ghi kết quả phone vào DB. Chỉ cập nhật thẻ còn tồn tại (chưa bị xóa mềm).
async fn apply_phone_results(
    state: &AppState,
    file: &SyncFile,
) -> Result<usize, String> {
    let results = sync_domain::phone_results(file);
    if results.is_empty() {
        return Ok(0);
    }

    let mut tx = state.db.app_db.begin().await.map_err(|e| e.to_string())?;
    let mut applied = 0usize;

    for result in results {
        let update = sqlx::query(
            r#"
            UPDATE flashcards
            SET level = ?, next_review = ?
            WHERE id = ? AND deleted_at IS NULL
              AND (level != ? OR next_review IS NOT ?)
            "#,
        )
        .bind(result.level)
        .bind(result.next_review)
        .bind(result.id)
        .bind(result.level)
        .bind(result.next_review)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        applied += update.rows_affected() as usize;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    state.refresh_flashcards_cache().await;
    Ok(applied)
}

/// Chỉ áp kết quả phone mới hơn lần đã áp gần nhất. Nhờ vậy kết quả cũ
/// còn nằm trên cloud không ghi đè thẻ vừa ôn trên laptop.
fn should_apply_phone_results(file: &SyncFile) -> bool {
    if file.updated_by != UPDATED_BY_PHONE {
        return false;
    }
    let app = config::get_saved_config();
    app.sync_applied_version
        .map_or(true, |applied_version| file.version > applied_version)
}

fn mark_applied_version(version: i64) -> Result<(), String> {
    let mut app = config::get_saved_config();
    if app.sync_applied_version.unwrap_or(0) < version {
        app.sync_applied_version = Some(version);
        config::save_config(&app)?;
    }
    Ok(())
}

/// Đọc cloud, nhưng không ghi gì lên đó. Nếu cloud là kết quả phone thì áp vào DB.
async fn perform_pull_locked(state: &AppState) -> Result<SyncStatus, String> {
    let Some(cfg) = load_gh_config()? else {
        return Ok(unconfigured_status());
    };

    let Some(remote) = github::get_file(&cfg).await.map_err(|e| e.to_string())? else {
        return Ok(SyncStatus {
            configured: true,
            exists: false,
            ..unconfigured_status()
        });
    };

    let file = sync_domain::parse_sync_file(&remote.text)?;
    let mut applied = 0usize;
    if should_apply_phone_results(&file) {
        applied = apply_phone_results(state, &file).await?;
        mark_applied_version(file.version)?;
    }
    Ok(status_from_file(&file, applied, false))
}

/// Push snapshot 3 ngày tới. Trước khi đẩy, luôn kéo kết quả phone mới nhất
/// (nếu có) để không ghi đè mất tiến trình vừa học trên điện thoại.
async fn perform_push_locked(state: &AppState) -> Result<SyncStatus, String> {
    let Some(cfg) = load_gh_config()? else {
        return Ok(unconfigured_status());
    };

    let mut remote = github::get_file(&cfg).await.map_err(|e| e.to_string())?;
    let mut remote_version = 0i64;
    let mut applied_results = 0usize;

    if let Some(file_remote) = &remote {
        let file = sync_domain::parse_sync_file(&file_remote.text)?;
        remote_version = file.version;
        if should_apply_phone_results(&file) {
            applied_results += apply_phone_results(state, &file).await?;
            mark_applied_version(file.version)?;
        }
    }

    let cards = load_live_cards(state).await?;
    let file = sync_domain::build_sync_file(&cards, remote_version);
    let text = serde_json::to_string(&file).map_err(|e| e.to_string())?;
    let message = format!("sync: laptop snapshot v{}", file.version);

    let result = github::put_file(
        &cfg,
        &text,
        remote.as_ref().map(|file| file.sha.as_str()),
        &message,
    )
    .await;

    match result {
        Ok(_) => Ok(status_from_file(&file, applied_results, true)),
        Err(GithubError::Conflict) => {
            // Cloud vừa đổi giữa lúc GET và PUT. Lấy bản mới, merge kết quả
            // phone (nếu có) rồi thử lại đúng một lần.
            remote = github::get_file(&cfg).await.map_err(|e| e.to_string())?;
            let mut retry_version = 0i64;

            if let Some(file_remote) = &remote {
                let fresh = sync_domain::parse_sync_file(&file_remote.text)?;
                retry_version = fresh.version;
                if should_apply_phone_results(&fresh) {
                    applied_results += apply_phone_results(state, &fresh).await?;
                    mark_applied_version(fresh.version)?;
                }
            }

            let cards = load_live_cards(state).await?;
            let retry_file = sync_domain::build_sync_file(&cards, retry_version);
            let retry_text = serde_json::to_string(&retry_file).map_err(|e| e.to_string())?;
            let retry_message = format!("sync: laptop snapshot v{}", retry_file.version);

            github::put_file(
                &cfg,
                &retry_text,
                remote.as_ref().map(|file| file.sha.as_str()),
                &retry_message,
            )
            .await
            .map_err(|e| e.to_string())?;

            Ok(status_from_file(&retry_file, applied_results, true))
        }
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn sync_get_config() -> Result<SyncConfigView, String> {
    Ok(app_config_view(&config::get_saved_config()))
}

#[tauri::command]
pub fn sync_save_config(input: SaveSyncConfigInput) -> Result<SyncConfigView, String> {
    let mut app = config::get_saved_config();

    let owner = validate_repo_part("Owner", &input.owner)?;
    let repo = validate_repo_part("Repo", &input.repo)?;
    let path = validate_path(&input.path)?;

    let target_changed = app.sync_owner.trim() != owner
        || app.sync_repo.trim() != repo
        || normalized_path(&app.sync_path) != path;
    if target_changed {
        // Đổi repo/file thì marker version cũ không còn ý nghĩa.
        app.sync_applied_version = None;
    }

    app.sync_owner = owner;
    app.sync_repo = repo;
    app.sync_path = path;

    // Token để trống = giữ token đã lưu (chỉ lần đầu bắt buộc nhập).
    if let Some(token) = input.token {
        let token = token.trim();
        if !token.is_empty() {
            app.sync_token = Some(token.to_string());
        }
    }

    config::save_config(&app)?;
    Ok(app_config_view(&app))
}

#[tauri::command]
pub fn sync_clear_token() -> Result<SyncConfigView, String> {
    let mut app = config::get_saved_config();
    app.sync_token = None;
    config::save_config(&app)?;
    Ok(app_config_view(&app))
}

#[tauri::command]
pub async fn sync_check() -> Result<SyncStatus, String> {
    let Some(cfg) = load_gh_config()? else {
        return Ok(unconfigured_status());
    };

    let Some(remote) = github::get_file(&cfg).await.map_err(|e| e.to_string())? else {
        return Ok(SyncStatus {
            configured: true,
            exists: false,
            ..unconfigured_status()
        });
    };

    let file = sync_domain::parse_sync_file(&remote.text)?;
    Ok(status_from_file(&file, 0, false))
}

#[tauri::command]
pub async fn sync_pull(state: State<'_, AppState>) -> Result<SyncStatus, String> {
    let _guard = SYNC_LOCK.lock().await;
    perform_pull_locked(state.inner()).await
}

#[tauri::command]
pub async fn sync_push(state: State<'_, AppState>) -> Result<SyncStatus, String> {
    let _guard = SYNC_LOCK.lock().await;
    perform_push_locked(state.inner()).await
}

#[tauri::command]
pub async fn sync_full(state: State<'_, AppState>) -> Result<SyncStatus, String> {
    let _guard = SYNC_LOCK.lock().await;
    perform_push_locked(state.inner()).await
}

/// Gọi từ sự kiện đóng cửa sổ. Không lỗi nếu chưa cấu hình sync.
pub async fn auto_sync_on_close(state: &AppState) {
    let _guard = SYNC_LOCK.lock().await;
    match load_gh_config() {
        Ok(None) => {}
        Ok(Some(_)) => match perform_push_locked(state).await {
            Ok(status) if status.pushed => {
                log::info!(
                    "Auto-sync on close: pushed {} cards due within {} days (v{:?})",
                    status.card_count,
                    sync_domain::SYNC_WINDOW_DAYS,
                    status.version
                );
            }
            Ok(_) => {}
            Err(error) => log::warn!("Auto-sync on close failed: {error}"),
        },
        Err(error) => log::warn!("Cannot read sync config: {error}"),
    }
}
