use std::fs;
use std::path::PathBuf;
use serde::{Serialize, Deserialize};

pub const DEFAULT_SYNC_OWNER: &str = "HoanDC-Git";
pub const DEFAULT_SYNC_REPO: &str = "LearnChineseSync";
pub const DEFAULT_SYNC_PATH: &str = "sync.json";

fn default_theme() -> String {
    "light".to_string()
}

fn default_true() -> bool {
    true
}

fn default_sync_owner() -> String {
    DEFAULT_SYNC_OWNER.to_string()
}

fn default_sync_repo() -> String {
    DEFAULT_SYNC_REPO.to_string()
}

fn default_sync_path() -> String {
    DEFAULT_SYNC_PATH.to_string()
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AppConfig {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_true")]
    pub grammar_show_pinyin: bool,
    #[serde(default = "default_true")]
    pub grammar_show_english: bool,
    // Cấu hình đồng bộ với web điện thoại qua GitHub Contents API.
    #[serde(default = "default_sync_owner")]
    pub sync_owner: String,
    #[serde(default = "default_sync_repo")]
    pub sync_repo: String,
    #[serde(default = "default_sync_path")]
    pub sync_path: String,
    #[serde(default)]
    pub sync_token: Option<String>,
    /// Version phone gần nhất đã áp vào DB. Tránh áp lại kết quả cũ lên
    /// những thẻ người dùng vừa ôn trên laptop.
    #[serde(default)]
    pub sync_applied_version: Option<i64>,
    /// ID ổn định của máy này để phân biệt khóa phiên học của laptop với
    /// khóa do điện thoại tạo trên cùng file sync.
    #[serde(default)]
    pub sync_client_id: Option<String>,
    /// Các ngày (YYYY-MM-DD, giờ local) laptop đã hoàn thành phiên ôn.
    /// Web dùng danh sách này để mở khóa ngày kế tiếp.
    #[serde(default)]
    pub sync_completed_days: Vec<String>,
    /// Dấu vân tay của snapshot laptop đã đẩy thành công gần nhất. Khi đóng
    /// app, nếu dữ liệu hiện tại vẫn khớp dấu này thì bỏ qua upload.
    #[serde(default)]
    pub sync_last_push_fingerprint: Option<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            grammar_show_pinyin: true,
            grammar_show_english: true,
            sync_owner: default_sync_owner(),
            sync_repo: default_sync_repo(),
            sync_path: default_sync_path(),
            sync_token: None,
            sync_applied_version: None,
            sync_client_id: None,
            sync_completed_days: Vec::new(),
            sync_last_push_fingerprint: None,
        }
    }
}

fn get_config_dir() -> PathBuf {
    let manifest = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest.parent().unwrap().join("data")
}

fn get_config_path() -> PathBuf {
    get_config_dir().join("config.json")
}

fn get_legacy_theme_config_path() -> PathBuf {
    get_config_dir().join("theme_config.json")
}

pub fn get_saved_config() -> AppConfig {
    let config_path = get_config_path();
    
    // Check if new config exists
    if config_path.exists() {
        if let Ok(content) = fs::read_to_string(&config_path) {
            if let Ok(config) = serde_json::from_str::<AppConfig>(&content) {
                return config;
            }
        }
    }
    
    // Try migrating from legacy theme_config.json
    let legacy_path = get_legacy_theme_config_path();
    let mut theme = "light".to_string();
    let mut legacy_found = false;
    
    if legacy_path.exists() {
        if let Ok(content) = fs::read_to_string(&legacy_path) {
            if content.contains("\"dark\"") {
                theme = "dark".to_string();
                legacy_found = true;
            } else if content.contains("\"light\"") {
                theme = "light".to_string();
                legacy_found = true;
            }
        }
    }
    
    let config = AppConfig {
        theme,
        ..AppConfig::default()
    };
    
    // Save the new config
    let _ = save_config(&config);
    
    // If legacy was migrated, delete the legacy file
    if legacy_found {
        let _ = fs::remove_file(legacy_path);
    }
    
    config
}

pub fn save_config(config: &AppConfig) -> Result<(), String> {
    let path = get_config_path();
    let dir = path.parent().unwrap();
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_config_without_sync_fields_uses_defaults() {
        let json = r#"{
            "theme": "dark",
            "grammar_show_pinyin": false,
            "grammar_show_english": true
        }"#;
        let config: AppConfig = serde_json::from_str(json).unwrap();
        assert_eq!(config.theme, "dark");
        assert!(!config.grammar_show_pinyin);
        assert_eq!(config.sync_owner, DEFAULT_SYNC_OWNER);
        assert_eq!(config.sync_repo, DEFAULT_SYNC_REPO);
        assert_eq!(config.sync_path, DEFAULT_SYNC_PATH);
        assert!(config.sync_token.is_none());
        assert!(config.sync_applied_version.is_none());
        assert!(config.sync_client_id.is_none());
        assert!(config.sync_completed_days.is_empty());
        assert!(config.sync_last_push_fingerprint.is_none());
    }
}
