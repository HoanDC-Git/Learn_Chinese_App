use crate::app::state::AppState;
use crate::domain::config::{self, DEFAULT_SYNC_PATH};
use crate::domain::sync::github::{self, GhConfig, GithubError};
use crate::domain::sync::{
    self as sync_domain, SessionLock, SyncFile, UPDATED_BY_LAPTOP, UPDATED_BY_PHONE,
};
use crate::infra::models::Flashcard;
use chrono::{Duration, Local, NaiveDate, Utc};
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
pub struct SessionLockStatus {
    pub sync_configured: bool,
    pub acquired: bool,
    pub held_by: Option<String>,
    pub expires_at: Option<String>,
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

/// Snapshot hiện tại có khác bản đã đẩy thành công gần nhất không. Chỉ đọc
/// cache + config nên gọi được ngay trong close handler, không cần mạng.
pub fn sync_has_pending_changes(state: &AppState) -> bool {
    let Some(stored) = config::get_saved_config().sync_last_push_fingerprint else {
        return true;
    };
    let Ok(cache) = state.flashcards_cache.read() else {
        return true;
    };
    let days = config::get_saved_config().sync_completed_days;
    let preview = sync_domain::build_sync_file(&cache, 0, &days, None);
    sync_domain::payload_fingerprint(&preview) != stored
}

/// Ghi dấu snapshot vừa đẩy thành công để lần đóng sau bỏ qua upload nếu
/// dữ liệu không đổi.
fn remember_push_fingerprint(file: &SyncFile) -> Result<(), String> {
    let fingerprint = sync_domain::payload_fingerprint(file);
    let mut app = config::get_saved_config();
    if app.sync_last_push_fingerprint.as_deref() != Some(fingerprint.as_str()) {
        app.sync_last_push_fingerprint = Some(fingerprint);
        config::save_config(&app)?;
    }
    Ok(())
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

/// ID ổn định của máy này, tạo một lần rồi lưu vào config.
fn ensure_client_id() -> Result<String, String> {
    let mut app = config::get_saved_config();
    if let Some(id) = app
        .sync_client_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty())
    {
        return Ok(id.to_string());
    }

    let id = format!(
        "laptop-{}-{}",
        Utc::now().timestamp_millis(),
        std::process::id()
    );
    app.sync_client_id = Some(id.clone());
    config::save_config(&app)?;
    Ok(id)
}

/// Hợp các ngày hoàn thành vừa đọc được vào config local.
fn remember_completed_days(days: &[String]) -> Result<(), String> {
    if days.is_empty() {
        return Ok(());
    }

    let mut app = config::get_saved_config();
    let merged = sync_domain::merge_completed_days(&app.sync_completed_days, days, None, Utc::now());
    if merged != app.sync_completed_days {
        app.sync_completed_days = merged;
        config::save_config(&app)?;
    }
    Ok(())
}

fn other_lock(
    file: &SyncFile,
    client_id: &str,
    now: chrono::DateTime<Utc>,
) -> Option<SessionLock> {
    sync_domain::active_lock(file.session_lock.as_ref(), now)
        .filter(|lock| lock.client_id != client_id)
        .cloned()
}

fn lock_status(acquired: bool, lock: Option<&SessionLock>) -> SessionLockStatus {
    SessionLockStatus {
        sync_configured: true,
        acquired,
        held_by: lock.map(|lock| lock.device.clone()),
        expires_at: lock.map(|lock| lock.expires_at.clone()),
    }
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
    // Ngày hoàn thành do thiết bị kia ghi cũng cần mở khóa trên laptop.
    remember_completed_days(&file.completed_days)?;
    // Tối ưu thôi: lỗi ở bước này không được làm hỏng việc kéo kết quả.
    let _ = adopt_laptop_snapshot(state, &file).await;
    Ok(status_from_file(&file, applied, false))
}

/// Nếu cloud đang giữ đúng snapshot laptop (nội dung khớp DB hiện tại) thì
/// ghi nhận luôn dấu vân tay. Lần đóng sau không phải đẩy lại bản y hệt,
/// kể cả khi app vừa được cập nhật và chưa có dấu vân tay.
async fn adopt_laptop_snapshot(state: &AppState, file: &SyncFile) -> Result<(), String> {
    if file.updated_by != UPDATED_BY_LAPTOP {
        return Ok(());
    }

    let cards = load_live_cards(state).await?;
    let days = config::get_saved_config().sync_completed_days;
    let preview = sync_domain::build_sync_file(&cards, file.version, &days, None);
    if sync_domain::payload_fingerprint(&preview) == sync_domain::payload_fingerprint(file) {
        remember_push_fingerprint(&preview)?;
    }
    Ok(())
}

/// Push snapshot 3 ngày local tới. Trước khi đẩy, luôn kéo kết quả phone mới
/// nhất (nếu có) để không ghi đè mất tiến trình vừa học trên điện thoại.
/// Ngày hoàn thành và khóa phiên đang có trên cloud được giữ nguyên.
async fn perform_push_locked(state: &AppState) -> Result<SyncStatus, String> {
    let Some(cfg) = load_gh_config()? else {
        return Ok(unconfigured_status());
    };

    let mut remote = github::get_file(&cfg).await.map_err(|e| e.to_string())?;
    let mut remote_version = 0i64;
    let mut remote_days: Vec<String> = Vec::new();
    let mut remote_lock: Option<SessionLock> = None;
    let mut applied_results = 0usize;

    if let Some(file_remote) = &remote {
        let file = sync_domain::parse_sync_file(&file_remote.text)?;
        remote_version = file.version;
        remote_days = file.completed_days.clone();
        remote_lock = file.session_lock.clone();
        if should_apply_phone_results(&file) {
            applied_results += apply_phone_results(state, &file).await?;
            mark_applied_version(file.version)?;
        }
    }

    let local_days = config::get_saved_config().sync_completed_days;
    let days = sync_domain::merge_completed_days(
        &remote_days,
        &local_days,
        None,
        Utc::now(),
    );
    let cards = load_live_cards(state).await?;
    let file = sync_domain::build_sync_file(&cards, remote_version, &days, remote_lock);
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
        Ok(_) => {
            remember_completed_days(&days)?;
            remember_push_fingerprint(&file)?;
            Ok(status_from_file(&file, applied_results, true))
        }
        Err(GithubError::Conflict) => {
            // Cloud vừa đổi giữa lúc GET và PUT. Lấy bản mới, merge kết quả
            // phone và dấu ngày hoàn thành rồi thử lại đúng một lần.
            remote = github::get_file(&cfg).await.map_err(|e| e.to_string())?;
            let mut retry_version = 0i64;
            let mut retry_days: Vec<String> = Vec::new();
            let mut retry_lock: Option<SessionLock> = None;

            if let Some(file_remote) = &remote {
                let fresh = sync_domain::parse_sync_file(&file_remote.text)?;
                retry_version = fresh.version;
                retry_days = fresh.completed_days.clone();
                retry_lock = fresh.session_lock.clone();
                if should_apply_phone_results(&fresh) {
                    applied_results += apply_phone_results(state, &fresh).await?;
                    mark_applied_version(fresh.version)?;
                }
            }

            let local_days = config::get_saved_config().sync_completed_days;
            let retry_days = sync_domain::merge_completed_days(
                &retry_days,
                &local_days,
                None,
                Utc::now(),
            );
            let cards = load_live_cards(state).await?;
            let retry_file =
                sync_domain::build_sync_file(&cards, retry_version, &retry_days, retry_lock);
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

            remember_completed_days(&retry_days)?;
            remember_push_fingerprint(&retry_file)?;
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
        // Đổi repo/file thì marker version và ngày hoàn thành cũ không còn ý nghĩa.
        app.sync_applied_version = None;
        app.sync_completed_days.clear();
        app.sync_last_push_fingerprint = None;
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

/// Lấy khóa phiên trên cloud trước khi bắt đầu ôn. Chưa cấu hình sync thì
/// trả `acquired: true` để laptop vẫn học offline bình thường.
#[tauri::command]
pub async fn sync_acquire_session(
    state: State<'_, AppState>,
) -> Result<SessionLockStatus, String> {
    let Some(cfg) = load_gh_config()? else {
        return Ok(SessionLockStatus {
            sync_configured: false,
            acquired: true,
            held_by: None,
            expires_at: None,
        });
    };

    let _guard = SYNC_LOCK.lock().await;
    let client_id = ensure_client_id()?;
    let mut last_error = String::new();

    for _ in 0..3 {
        let remote = github::get_file(&cfg).await.map_err(|e| e.to_string())?;
        let now = Utc::now();

        let (mut file, sha) = match &remote {
            Some(remote) => (
                sync_domain::parse_sync_file(&remote.text)?,
                Some(remote.sha.clone()),
            ),
            None => {
                // Chưa có file: tạo luôn snapshot để phone không thấy file rỗng.
                let cards = load_live_cards(state.inner()).await?;
                let local_days = config::get_saved_config().sync_completed_days;
                (
                    sync_domain::build_sync_file(&cards, 0, &local_days, None),
                    None,
                )
            }
        };

        if let Some(lock) = other_lock(&file, &client_id, now) {
            return Ok(lock_status(false, Some(&lock)));
        }

        let lock = sync_domain::new_session_lock(&client_id, UPDATED_BY_LAPTOP, now);
        file.session_lock = Some(lock.clone());
        let text = serde_json::to_string(&file).map_err(|e| e.to_string())?;

        match github::put_file(
            &cfg,
            &text,
            sha.as_deref(),
            "sync: laptop session lock",
        )
        .await
        {
            Ok(_) => {
                let _ = remember_completed_days(&file.completed_days);
                if sha.is_none() {
                    // Vừa tạo snapshot đầu tiên từ máy này; đánh dấu luôn để
                    // đóng app ngay sau đó không phải đẩy lại y hệt.
                    let _ = remember_push_fingerprint(&file);
                }
                return Ok(lock_status(true, Some(&lock)));
            }
            Err(GithubError::Conflict) => {
                // Thiết bị khác vừa ghi; đọc lại và kiểm tra khóa của họ.
                last_error = GithubError::Conflict.to_string();
            }
            Err(error) => return Err(error.to_string()),
        }
    }

    Err(format!(
        "Chưa lấy được khóa phiên do file sync vừa đổi. {last_error}"
    ))
}

/// Trả khóa nếu chính laptop đang giữ. Thiết bị khác giữ thì không đụng vào.
#[tauri::command]
pub async fn sync_release_session() -> Result<(), String> {
    let Some(cfg) = load_gh_config()? else {
        return Ok(());
    };

    let _guard = SYNC_LOCK.lock().await;
    let client_id = ensure_client_id()?;

    for _ in 0..3 {
        let Some(remote) = github::get_file(&cfg).await.map_err(|e| e.to_string())? else {
            return Ok(());
        };
        let mut file = sync_domain::parse_sync_file(&remote.text)?;
        let owned = file
            .session_lock
            .as_ref()
            .is_some_and(|lock| lock.client_id == client_id);
        if !owned {
            return Ok(());
        }

        file.session_lock = None;
        let text = serde_json::to_string(&file).map_err(|e| e.to_string())?;
        match github::put_file(
            &cfg,
            &text,
            Some(remote.sha.as_str()),
            "sync: release laptop session",
        )
        .await
        {
            Ok(_) => return Ok(()),
            Err(GithubError::Conflict) => continue,
            Err(error) => return Err(error.to_string()),
        }
    }

    Err("File sync vừa đổi nên chưa trả được khóa; khóa sẽ tự hết hạn.".to_string())
}

/// Chuẩn hóa ngày hoàn thành do UI gửi lên. Không truyền = hôm nay (tương
/// thích lệnh cũ). Chỉ nhận trong cửa sổ 3 ngày, lùi 1 ngày cho phiên học
/// bắt đầu trước nửa đêm.
fn resolve_completed_day(day: Option<String>) -> Result<String, String> {
    let today = Local::now().date_naive();
    let parsed = match day.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => NaiveDate::parse_from_str(value, "%Y-%m-%d")
            .map_err(|_| "Ngày hoàn thành không hợp lệ.".to_string())?,
        None => today,
    };

    if parsed < today - Duration::days(1)
        || parsed > today + Duration::days(sync_domain::SYNC_WINDOW_DAYS - 1)
    {
        return Err("Chỉ có thể đánh dấu ngày trong 3 ngày gần nhất.".to_string());
    }

    Ok(parsed.format("%Y-%m-%d").to_string())
}

/// Ghi một ngày (mặc định hôm nay) là đã hoàn thành, cả local lẫn cloud nếu
/// đã cấu hình. Trả về ngày local dạng YYYY-MM-DD.
#[tauri::command]
pub async fn sync_mark_day_completed(day: Option<String>) -> Result<String, String> {
    let day = resolve_completed_day(day)?;

    {
        let mut app = config::get_saved_config();
        let merged = sync_domain::merge_completed_days(
            &app.sync_completed_days,
            &[],
            Some(&day),
            Utc::now(),
        );
        if merged != app.sync_completed_days {
            app.sync_completed_days = merged;
            config::save_config(&app)?;
        }
    }

    let Some(cfg) = load_gh_config()? else {
        return Ok(day);
    };

    let _guard = SYNC_LOCK.lock().await;

    for _ in 0..3 {
        let Some(remote) = github::get_file(&cfg).await.map_err(|e| e.to_string())? else {
            return Ok(day);
        };
        let mut file = sync_domain::parse_sync_file(&remote.text)?;
        let local_days = config::get_saved_config().sync_completed_days;
        let merged = sync_domain::merge_completed_days(
            &file.completed_days,
            &local_days,
            Some(&day),
            Utc::now(),
        );
        if merged == file.completed_days {
            return Ok(day);
        }

        file.completed_days = merged.clone();
        let text = serde_json::to_string(&file).map_err(|e| e.to_string())?;
        match github::put_file(
            &cfg,
            &text,
            Some(remote.sha.as_str()),
            "sync: mark laptop day completed",
        )
        .await
        {
            Ok(_) => {
                let _ = remember_completed_days(&merged);
                return Ok(day);
            }
            Err(GithubError::Conflict) => continue,
            Err(error) => return Err(error.to_string()),
        }
    }

    // Local đã có dấu ngày; lần push sau sẽ mang lên cloud.
    Ok(day)
}

/// Gọi từ sự kiện đóng cửa sổ. Không lỗi nếu chưa cấu hình sync.
/// Nếu dữ liệu local không đổi kể từ lần đẩy thành công gần nhất thì thoát
/// ngay, không chạm mạng và không tạo version mới trên cloud.
pub async fn auto_sync_on_close(state: &AppState) {
    let _guard = SYNC_LOCK.lock().await;
    match load_gh_config() {
        Ok(None) => {}
        Ok(Some(_)) => {
            if !sync_has_pending_changes(state) {
                log::info!("Auto-sync on close: no local changes, skipped upload");
                return;
            }

            match perform_push_locked(state).await {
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
            }
        }
        Err(error) => log::warn!("Cannot read sync config: {error}"),
    }
}
