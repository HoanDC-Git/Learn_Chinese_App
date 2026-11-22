use crate::domain::config::{self, AppConfig};

#[tauri::command]
pub fn get_app_config() -> Result<AppConfig, String> {
    let mut config = config::get_saved_config();
    // Token chỉ cần ở Rust side. UI sync dùng sync_get_config (đã che token).
    config.sync_token = None;
    Ok(config)
}

#[tauri::command]
pub fn save_app_config(mut config: AppConfig) -> Result<(), String> {
    if config.theme != "light" && config.theme != "dark" {
        return Err("Invalid theme".to_string());
    }

    // Frontend chỉ gửi theme + grammar options. Giữ nguyên toàn bộ cấu hình
    // sync đang có trên đĩa để không vô tình xóa owner/repo/token.
    let saved = config::get_saved_config();
    config.sync_owner = saved.sync_owner;
    config.sync_repo = saved.sync_repo;
    config.sync_path = saved.sync_path;
    config.sync_token = saved.sync_token;
    config.sync_applied_version = saved.sync_applied_version;
    config.sync_client_id = saved.sync_client_id;
    config.sync_completed_days = saved.sync_completed_days;

    config::save_config(&config)
}
