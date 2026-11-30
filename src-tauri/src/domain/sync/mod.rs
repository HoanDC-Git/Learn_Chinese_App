use crate::infra::models::Flashcard;
use chrono::{DateTime, Duration, Local, NaiveDate, SecondsFormat, TimeZone, Utc};
use serde::{Deserialize, Serialize};

pub mod github;

pub const UPDATED_BY_LAPTOP: &str = "laptop";
pub const UPDATED_BY_PHONE: &str = "phone";

/// Điện thoại chỉ cần các thẻ sắp đến hạn; gửi cả kho sẽ làm file sync
/// phình to và tải chậm trên mạng di động. Cửa sổ là hôm nay, ngày mai và
/// ngày kia theo giờ local (hết ngày kia là mốc cắt).
pub const SYNC_WINDOW_DAYS: i64 = 3;

/// Khóa phiên học chỉ có hiệu lực 2 giờ. Nếu thiết bị hết pin hoặc mất mạng
/// giữa phiên, thiết bị kia vẫn mở khóa được thay vì chờ vô hạn.
pub const SESSION_LEASE_MINUTES: i64 = 120;

/// Giữ danh sách ngày hoàn thành trong 60 ngày để file sync không phình mãi.
pub const COMPLETED_DAY_RETENTION_DAYS: i64 = 60;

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
    /// Các ngày local (YYYY-MM-DD) đã hoàn thành phiên ôn, dùng để mở khóa
    /// dần các ngày trên web. File cũ không có trường này vẫn đọc được.
    #[serde(default)]
    pub completed_days: Vec<String>,
    /// Khóa phiên học dùng chung giữa laptop và điện thoại. `None` nghĩa là
    /// đang rảnh; khóa hết hạn cũng được coi như rảnh.
    #[serde(default)]
    pub session_lock: Option<SessionLock>,
}

/// Khóa mềm trên cloud để hai thiết bị không cùng mở một phiên ôn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionLock {
    /// ID ổn định của thiết bị đang giữ khóa.
    pub client_id: String,
    /// "laptop" hoặc "phone" để hiển thị cho thiết bị còn lại.
    pub device: String,
    pub acquired_at: String,
    pub expires_at: String,
}

impl SessionLock {
    pub fn is_active(&self, now: DateTime<Utc>) -> bool {
        parse_rfc3339(&self.expires_at).is_some_and(|expires_at| expires_at > now)
    }
}

/// Khóa còn hiệu lực, nếu có.
pub fn active_lock(lock: Option<&SessionLock>, now: DateTime<Utc>) -> Option<&SessionLock> {
    lock.filter(|lock| lock.is_active(now))
}

/// Khóa mới cho một phiên bắt đầu lúc `now`.
pub fn new_session_lock(client_id: &str, device: &str, now: DateTime<Utc>) -> SessionLock {
    SessionLock {
        client_id: client_id.to_string(),
        device: device.to_string(),
        acquired_at: format_timestamp(now),
        expires_at: format_timestamp(now + Duration::minutes(SESSION_LEASE_MINUTES)),
    }
}

fn parse_rfc3339(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|value| value.with_timezone(&Utc))
}

fn format_timestamp(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn is_day_key(value: &str) -> bool {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").is_ok()
}

/// Bỏ ngày sai định dạng, ngày quá cũ; sắp xếp và loại trùng.
pub fn prune_completed_days(days: &[String], now: DateTime<Utc>) -> Vec<String> {
    let oldest = (now.with_timezone(&Local).date_naive()
        - Duration::days(COMPLETED_DAY_RETENTION_DAYS))
    .format("%Y-%m-%d")
    .to_string();

    let mut days: Vec<String> = days
        .iter()
        .filter(|day| is_day_key(day) && day.as_str() >= oldest.as_str())
        .cloned()
        .collect();
    days.sort();
    days.dedup();
    days
}

/// Hợp ngày hoàn thành từ cloud, từ máy này và (tuỳ chọn) một ngày mới.
/// Không bao giờ làm mất dấu của thiết bị kia khi push.
pub fn merge_completed_days(
    remote: &[String],
    local: &[String],
    extra: Option<&str>,
    now: DateTime<Utc>,
) -> Vec<String> {
    let mut merged = Vec::with_capacity(remote.len() + local.len() + 1);
    merged.extend(remote.iter().cloned());
    merged.extend(local.iter().cloned());
    if let Some(day) = extra {
        merged.push(day.to_string());
    }
    prune_completed_days(&merged, now)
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

/// Mốc cuối của cửa sổ 3 ngày local: hết ngày kia (00:00 ngày thứ ba).
pub fn sync_window_cutoff(now: DateTime<Utc>) -> DateTime<Utc> {
    let end_of_window = now
        .with_timezone(&Local)
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .expect("nửa đêm luôn hợp lệ")
        + Duration::days(SYNC_WINDOW_DAYS);

    Local
        .from_local_datetime(&end_of_window)
        .earliest()
        .map(|cutoff| cutoff.with_timezone(&Utc))
        // DST hiếm khi làm mất nửa đêm; khi đó lùi về đúng 3 ngày.
        .unwrap_or_else(|| now + Duration::days(SYNC_WINDOW_DAYS))
}

/// Snapshot laptop gửi lên cloud: thẻ chưa xóa, chưa có lịch hoặc đến hạn
/// trong cửa sổ 3 ngày local; xóa cờ `remembered` để phone tự đánh dấu khi ôn.
pub fn build_sync_file(
    cards: &[Flashcard],
    remote_version: i64,
    completed_days: &[String],
    session_lock: Option<SessionLock>,
) -> SyncFile {
    let now = Utc::now();
    let cutoff = sync_window_cutoff(now);
    let sync_cards = cards
        .iter()
        .filter(|card| {
            card.deleted_at.is_none()
                && card.next_review.map_or(true, |next| next < cutoff)
        })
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
        updated_at: format_timestamp(now),
        cards: sync_cards,
        completed_days: prune_completed_days(completed_days, now),
        // Chỉ giữ khóa còn hạn; khóa hết hạn tự biến mất khỏi file.
        session_lock: session_lock.filter(|lock| lock.is_active(now)),
    }
}

/// Dấu vân tay nội dung snapshot, bỏ qua version/thời gian và khóa phiên.
/// Dùng để biết app có việc thật sự cần đẩy lên cloud hay không khi đóng.
pub fn payload_fingerprint(file: &SyncFile) -> String {
    #[derive(Serialize)]
    struct Payload<'a> {
        cards: Vec<&'a SyncCard>,
        completed_days: &'a [String],
    }

    // Thứ tự thẻ trong cache/DB không quan trọng; sắp theo id để dấu vân tay
    // chỉ thay đổi khi nội dung thật sự đổi.
    let mut cards: Vec<&SyncCard> = file.cards.iter().collect();
    cards.sort_by_key(|card| card.id);

    let text = serde_json::to_string(&Payload {
        cards,
        completed_days: &file.completed_days,
    })
    .unwrap_or_default();

    // FNV-1a 64-bit: ổn định giữa các lần chạy, không cần thêm dependency.
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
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
    fn fingerprint_ignores_version_and_lock_but_sees_content_changes() {
        let base = build_sync_file(&[flashcard(1, false)], 10, &[], None);
        let mut same = base.clone();
        same.version += 100;
        same.updated_at = "2099-01-01T00:00:00Z".to_string();
        same.session_lock = Some(new_session_lock("abc", UPDATED_BY_LAPTOP, Utc::now()));
        assert_eq!(payload_fingerprint(&base), payload_fingerprint(&same));

        let mut changed_level = base.clone();
        changed_level.cards[0].level = 4;
        assert_ne!(payload_fingerprint(&base), payload_fingerprint(&changed_level));

        let mut changed_day = base.clone();
        changed_day.completed_days = vec!["2026-11-30".to_string()];
        assert_ne!(payload_fingerprint(&base), payload_fingerprint(&changed_day));

        let mut reordered =
            build_sync_file(&[flashcard(2, false), flashcard(1, false)], 0, &[], None);
        let mut sorted = reordered.clone();
        sorted.cards.reverse();
        assert_eq!(payload_fingerprint(&reordered), payload_fingerprint(&sorted));
        reordered.cards[0].id = 3;
        assert_ne!(payload_fingerprint(&reordered), payload_fingerprint(&sorted));
    }

    #[test]
    fn build_excludes_deleted_and_clears_remembered() {
        let file = build_sync_file(
            &[flashcard(1, false), flashcard(2, true)],
            42,
            &[],
            None,
        );
        assert_eq!(file.cards.len(), 1);
        assert_eq!(file.cards[0].id, 1);
        assert_eq!(file.cards[0].remembered, None);
        assert!(file.version > 42);
        assert_eq!(file.updated_by, UPDATED_BY_LAPTOP);
        assert!(file.completed_days.is_empty());
        assert!(file.session_lock.is_none());
    }

    #[test]
    fn build_only_includes_cards_due_within_three_local_days() {
        let now = Utc::now();
        let card_due_in = |id: i64, days: Option<i64>| {
            let mut card = flashcard(id, false);
            card.next_review = days.map(|days| now + Duration::days(days));
            card
        };

        let file = build_sync_file(
            &[
                card_due_in(1, None),     // thẻ mới, luôn gửi
                card_due_in(2, Some(-1)), // quá hạn
                card_due_in(3, Some(2)),  // trong cửa sổ
                card_due_in(4, Some(4)),  // ngoài cửa sổ
            ],
            0,
            &[],
            None,
        );

        let ids: Vec<i64> = file.cards.iter().map(|card| card.id).collect();
        assert_eq!(ids, vec![1, 2, 3]);
    }

    #[test]
    fn window_cutoff_is_start_of_day_after_tomorrow_local() {
        let now = DateTime::parse_from_rfc3339("2026-11-22T05:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let cutoff = sync_window_cutoff(now).with_timezone(&Local);
        let expected = Local
            .with_ymd_and_hms(2026, 11, 25, 0, 0, 0)
            .earliest()
            .unwrap();
        assert_eq!(cutoff, expected);
    }

    #[test]
    fn old_file_without_new_fields_still_parses() {
        let json = r#"{
            "version": 10,
            "updated_by": "phone",
            "updated_at": "2026-11-09T16:00:00Z",
            "cards": []
        }"#;
        let file = parse_sync_file(json).unwrap();
        assert!(file.completed_days.is_empty());
        assert!(file.session_lock.is_none());
    }

    #[test]
    fn parses_web_session_lock_and_completed_days() {
        let json = r#"{
            "version": 10,
            "updated_by": "phone",
            "updated_at": "2026-11-22T05:00:00.000Z",
            "cards": [],
            "completed_days": ["2026-11-22"],
            "session_lock": {
                "client_id": "phone-abc",
                "device": "phone",
                "acquired_at": "2026-11-22T05:00:00.000Z",
                "expires_at": "2099-01-01T00:00:00.000Z"
            }
        }"#;
        let file = parse_sync_file(json).unwrap();
        assert_eq!(file.completed_days, vec!["2026-11-22"]);
        let lock = file.session_lock.unwrap();
        assert_eq!(lock.device, UPDATED_BY_PHONE);
        assert!(lock.is_active(Utc::now()));
    }

    #[test]
    fn prunes_and_merges_completed_days() {
        let now = Utc::now();
        let today = now.with_timezone(&Local).date_naive();
        let key = |offset: i64| (today + Duration::days(offset)).format("%Y-%m-%d").to_string();
        let days = vec![
            key(-1),
            key(-1),
            key(-61), // quá 60 ngày
            "not-a-day".to_string(),
            key(0),
        ];

        let pruned = prune_completed_days(&days, now);
        assert_eq!(pruned, vec![key(-1), key(0)]);

        let merged = merge_completed_days(&pruned, &[key(-2)], Some(key(1).as_str()), now);
        assert_eq!(merged, vec![key(-2), key(-1), key(0), key(1)]);
    }

    #[test]
    fn session_lock_expires_after_lease() {
        let now = Utc::now();
        let lock = new_session_lock("abc", UPDATED_BY_LAPTOP, now);
        assert!(lock.is_active(now));
        assert!(lock.is_active(now + Duration::minutes(SESSION_LEASE_MINUTES - 1)));
        assert!(!lock.is_active(now + Duration::minutes(SESSION_LEASE_MINUTES)));

        let built = build_sync_file(&[], 0, &[], Some(lock.clone()));
        assert_eq!(built.session_lock.as_ref(), Some(&lock));

        let expired = build_sync_file(
            &[],
            0,
            &[],
            Some(new_session_lock(
                "abc",
                UPDATED_BY_LAPTOP,
                now - Duration::minutes(SESSION_LEASE_MINUTES + 1),
            )),
        );
        assert!(expired.session_lock.is_none());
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

        let built = build_sync_file(&[flashcard(1, false)], file.version, &[], None);
        let text = serde_json::to_string(&built).unwrap();
        assert!(text.contains("\"remembered\":null"));
        assert!(text.contains("\"updated_by\":\"laptop\""));
        assert!(text.contains("\"completed_days\":[]"));
        assert!(text.contains("\"session_lock\":null"));
        parse_sync_file(&text).unwrap();
    }
}
