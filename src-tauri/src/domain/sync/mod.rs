use crate::infra::models::Flashcard;
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};

pub mod github;

pub const UPDATED_BY_LAPTOP: &str = "laptop";
pub const UPDATED_BY_PHONE: &str = "phone";

/// Điện thoại chỉ cần các thẻ sắp đến hạn; gửi cả kho sẽ làm file sync
/// phình to và tải chậm trên mạng di động.
pub const SYNC_WINDOW_DAYS: i64 = 3;

const MAX_LEVEL: i32 = 8;

/// Một thẻ trong `sync.json` — đúng định dạng web điện thoại đang dùng.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncCard {
    pub id: i64,
    pub hanzi: String,
    pub pinyin: Option<String>,
    pub meaning: Option<String>,
    pub level: i32,
    pub next_review: Option<DateTime<Utc>>,
    /// Phone đặt true/false khi đã ôn thẻ; laptop đọc rồi đưa lại null.
    pub remembered: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncFile {
    pub version: i64,
    pub updated_by: String,
    pub updated_at: String,
    pub cards: Vec<SyncCard>,
}

/// Kết quả phone trả về cần ghi vào DB laptop.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhoneResult {
    pub id: i64,
    pub level: i32,
    pub next_review: Option<DateTime<Utc>>,
}

pub fn parse_sync_file(text: &str) -> Result<SyncFile, String> {
    let file: SyncFile =
        serde_json::from_str(text).map_err(|e| format!("File sync không hợp lệ: {e}"))?;

    if file.version <= 0 {
        return Err("File sync thiếu version hợp lệ.".to_string());
    }
    if file.updated_by != UPDATED_BY_PHONE && file.updated_by != UPDATED_BY_LAPTOP {
        return Err(format!("File sync có updated_by lạ: {}", file.updated_by));
    }

    Ok(file)
}

/// Version mới luôn tăng đơn điệu, kể cả khi đồng hồ máy bị lệch.
pub fn next_version(now_sec: i64, remote_version: i64) -> i64 {
    now_sec.max(remote_version + 1)
}

/// Mốc cuối của cửa sổ 3 ngày: thẻ đến hạn trước mốc này mới được gửi.
pub fn sync_window_cutoff(now: DateTime<Utc>) -> DateTime<Utc> {
    now + Duration::days(SYNC_WINDOW_DAYS)
}

/// Snapshot laptop gửi lên cloud: thẻ chưa xóa, chưa có lịch hoặc đến hạn
/// trong 3 ngày tới; xóa cờ `remembered` để phone tự đánh dấu khi ôn.
pub fn build_sync_file(cards: &[Flashcard], remote_version: i64) -> SyncFile {
    let now = Utc::now();
    let cutoff = sync_window_cutoff(now);
    let sync_cards = cards
        .iter()
        .filter(|card| card.deleted_at.is_none())
        .filter(|card| card.next_review.map_or(true, |next| next <= cutoff))
        .map(|card| SyncCard {
            id: card.id,
            hanzi: card.hanzi.clone(),
            pinyin: card.pinyin.clone(),
            meaning: card.meaning.clone(),
            level: card.level,
            next_review: card.next_review,
            remembered: None,
        })
        .collect();

    SyncFile {
        version: next_version(now.timestamp(), remote_version),
        updated_by: UPDATED_BY_LAPTOP.to_string(),
        updated_at: now.to_rfc3339_opts(SecondsFormat::Millis, true),
        cards: sync_cards,
    }
}

/// Chỉ lấy các thẻ phone thực sự đã ôn (`remembered` là true/false).
/// Thẻ phone chưa đụng tới, hoặc cloud do laptop đẩy lên, đều bị bỏ qua.
pub fn phone_results(file: &SyncFile) -> Vec<PhoneResult> {
    if file.updated_by != UPDATED_BY_PHONE {
        return Vec::new();
    }

    file.cards
        .iter()
        .filter_map(|card| {
            card.remembered.map(|_| PhoneResult {
                id: card.id,
                // Clamp để dữ liệu cloud lỗi không phá bảng SRS trong DB.
                level: card.level.clamp(0, MAX_LEVEL),
                next_review: card.next_review,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flashcard(id: i64, deleted: bool) -> Flashcard {
        Flashcard {
            id,
            hanzi: "你".to_string(),
            pinyin: Some("nǐ".to_string()),
            meaning: Some("bạn".to_string()),
            date_added: None,
            level: 3,
            next_review: None,
            deleted_at: deleted.then(Utc::now),
        }
    }

    #[test]
    fn next_version_is_monotonic() {
        assert_eq!(next_version(1_700_000_000, 0), 1_700_000_000);
        assert_eq!(next_version(100, 100), 101);
        assert_eq!(next_version(100, 500), 501);
    }

    #[test]
    fn build_excludes_deleted_and_clears_remembered() {
        let file = build_sync_file(&[flashcard(1, false), flashcard(2, true)], 42);
        assert_eq!(file.cards.len(), 1);
        assert_eq!(file.cards[0].id, 1);
        assert_eq!(file.cards[0].remembered, None);
        assert!(file.version > 42);
        assert_eq!(file.updated_by, UPDATED_BY_LAPTOP);
    }

    #[test]
    fn build_only_includes_cards_due_within_three_days() {
        let now = Utc::now();
        let card_due_in = |id: i64, days: Option<i64>| {
            let mut card = flashcard(id, false);
            card.next_review = days.map(|days| now + Duration::days(days));
            card
        };

        let file = build_sync_file(
            &[
                card_due_in(1, None),        // thẻ mới, luôn gửi
                card_due_in(2, Some(-1)),    // quá hạn
                card_due_in(3, Some(2)),     // trong cửa sổ
                card_due_in(4, Some(3)),     // đúng biên 3 ngày
                card_due_in(5, Some(4)),     // ngoài cửa sổ
            ],
            0,
        );

        let ids: Vec<i64> = file.cards.iter().map(|card| card.id).collect();
        assert_eq!(ids, vec![1, 2, 3, 4]);
    }

    #[test]
    fn parse_rejects_bad_payload() {
        assert!(parse_sync_file("{}").is_err());
        assert!(parse_sync_file(
            r#"{"version":1,"updated_by":"tablet","updated_at":"x","cards":[]}"#
        )
        .is_err());
        assert!(parse_sync_file(
            r#"{"version":1,"updated_by":"phone","updated_at":"x","cards":[]}"#
        )
        .is_ok());
    }

    #[test]
    fn phone_results_only_returns_reviewed_cards() {
        let json = r#"{
            "version": 10,
            "updated_by": "phone",
            "updated_at": "2026-11-09T16:00:00Z",
            "cards": [
                {"id":1,"hanzi":"你","pinyin":null,"meaning":null,"level":4,"next_review":"2026-11-12T00:00:00Z","remembered":true},
                {"id":2,"hanzi":"好","pinyin":null,"meaning":null,"level":2,"next_review":"2026-11-11T00:00:00Z","remembered":false},
                {"id":3,"hanzi":"吗","pinyin":null,"meaning":null,"level":1,"next_review":null,"remembered":null}
            ]
        }"#;
        let file = parse_sync_file(json).unwrap();
        let results = phone_results(&file);
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].id, 1);
        assert_eq!(results[0].level, 4);
        assert_eq!(results[1].id, 2);
        assert_eq!(results[1].level, 2);
    }

    #[test]
    fn phone_results_are_empty_for_laptop_file_and_clamp_level() {
        let json = r#"{
            "version": 10,
            "updated_by": "laptop",
            "updated_at": "2026-11-09T16:00:00Z",
            "cards": [
                {"id":1,"hanzi":"你","pinyin":null,"meaning":null,"level":99,"next_review":null,"remembered":true}
            ]
        }"#;
        let file = parse_sync_file(json).unwrap();
        assert!(phone_results(&file).is_empty());

        let phone = SyncFile {
            updated_by: UPDATED_BY_PHONE.to_string(),
            ..file
        };
        assert_eq!(phone_results(&phone)[0].level, MAX_LEVEL);
    }

    #[test]
    fn parses_javascript_iso_timestamps_and_writes_compatible_json() {
        // Web dùng `new Date().toISOString()` nên có milliseconds + Z.
        let json = r#"{
            "version": 10,
            "updated_by": "phone",
            "updated_at": "2026-11-09T16:00:00.123Z",
            "cards": [
                {"id":1,"hanzi":"你","pinyin":"nǐ","meaning":"bạn","level":4,"next_review":"2026-11-12T00:00:00.456Z","remembered":true}
            ]
        }"#;
        let file = parse_sync_file(json).unwrap();
        assert_eq!(file.cards[0].next_review.unwrap().timestamp_millis(), 1_794_441_600_456);

        let built = build_sync_file(&[flashcard(1, false)], file.version);
        let text = serde_json::to_string(&built).unwrap();
        assert!(text.contains("\"remembered\":null"));
        assert!(text.contains("\"updated_by\":\"laptop\""));
        parse_sync_file(&text).unwrap();
    }
}
