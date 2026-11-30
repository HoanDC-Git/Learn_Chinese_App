use crate::app::state::AppState;
use crate::domain::config;
use crate::infra::models::{Flashcard, SrsStatistics};
use chrono::{Duration, Local, NaiveDate, Utc};
use serde::Serialize;
use tauri::State;

#[derive(Debug, Clone, Serialize)]
pub struct DailyPlan {
    pub date: String,
    pub day_label: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct StudyDayPlan {
    pub key: String,
    pub offset: i64,
    pub label: String,
    pub count: i64,
    pub unlocked: bool,
    pub completed: bool,
}

const STUDY_DAY_LABELS: [&str; 3] = ["Hôm nay", "Ngày mai", "Ngày kia"];
const STUDY_DAY_WINDOW: i64 = 3;

/// Thẻ thuộc một ngày local: thẻ mới/quá hạn dồn về hôm nay, còn lại đúng
/// ngày local của next_review. Khớp isCardInDay bên web điện thoại.
fn is_card_in_study_day(card: &Flashcard, day: NaiveDate, today: NaiveDate) -> bool {
    if card.deleted_at.is_some() {
        return false;
    }

    let Some(next_review) = card.next_review else {
        return day == today;
    };

    let due_day = next_review.with_timezone(&Local).date_naive();
    if due_day <= today {
        day == today
    } else {
        due_day == day
    }
}

#[tauri::command]
pub async fn get_statistics(state: State<'_, AppState>) -> Result<SrsStatistics, String> {
    let now = Utc::now();

    let total_cards: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM flashcards WHERE deleted_at IS NULL")
            .fetch_one(&state.db.app_db)
            .await
            .map_err(|e| e.to_string())?;

    let new_cards: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM flashcards WHERE deleted_at IS NULL AND level = 0")
            .fetch_one(&state.db.app_db)
            .await
            .map_err(|e| e.to_string())?;

    let learning_cards: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM flashcards WHERE deleted_at IS NULL AND level BETWEEN 1 AND 2")
            .fetch_one(&state.db.app_db)
            .await
            .map_err(|e| e.to_string())?;

    let familiar_cards: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM flashcards WHERE deleted_at IS NULL AND level BETWEEN 3 AND 4")
            .fetch_one(&state.db.app_db)
            .await
            .map_err(|e| e.to_string())?;

    let proficient_cards: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM flashcards WHERE deleted_at IS NULL AND level BETWEEN 5 AND 6")
            .fetch_one(&state.db.app_db)
            .await
            .map_err(|e| e.to_string())?;

    let mastered_cards: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM flashcards WHERE deleted_at IS NULL AND level >= 7")
            .fetch_one(&state.db.app_db)
            .await
            .map_err(|e| e.to_string())?;

    let due_today: (i64,) = sqlx::query_as(
        r#"
        SELECT COUNT(*) FROM flashcards
        WHERE deleted_at IS NULL
          AND (next_review IS NULL OR next_review <= ?)
        "#,
    )
    .bind(now)
    .fetch_one(&state.db.app_db)
    .await
    .map_err(|e| e.to_string())?;

    let accuracy_rate: Option<f64> = sqlx::query_scalar(
        r#"
        SELECT AVG(level)
        FROM flashcards
        WHERE deleted_at IS NULL
        "#,
    )
    .fetch_one(&state.db.app_db)
    .await
    .map_err(|e| e.to_string())?;

    let seven_days_ago = now - chrono::Duration::days(7);

    let total_cards_trend: (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM flashcards WHERE deleted_at IS NULL AND date_added >= ?"
    )
    .bind(seven_days_ago)
    .fetch_one(&state.db.app_db)
    .await
    .map_err(|e| e.to_string())?;

    let mastered_cards_trend: (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM flashcards WHERE deleted_at IS NULL AND level >= 7 AND date_added >= ?"
    )
    .bind(seven_days_ago)
    .fetch_one(&state.db.app_db)
    .await
    .map_err(|e| e.to_string())?;

    let old_accuracy_rate: Option<f64> = sqlx::query_scalar(
        r#"
        SELECT AVG(level)
        FROM flashcards
        WHERE deleted_at IS NULL AND date_added < ?
        "#
    )
    .bind(seven_days_ago)
    .fetch_one(&state.db.app_db)
    .await
    .map_err(|e| e.to_string())?;

    let current_acc = accuracy_rate.unwrap_or(0.0);
    let old_acc = old_accuracy_rate.unwrap_or(0.0);
    let accuracy_rate_trend = current_acc - old_acc;

    Ok(SrsStatistics {
        total_cards: total_cards.0,
        new_cards: new_cards.0,
        learning_cards: learning_cards.0,
        familiar_cards: familiar_cards.0,
        proficient_cards: proficient_cards.0,
        mastered_cards: mastered_cards.0,
        due_today: due_today.0,
        accuracy_rate: current_acc,
        total_cards_trend: total_cards_trend.0,
        mastered_cards_trend: mastered_cards_trend.0,
        accuracy_rate_trend,
    })
}

#[tauri::command]
pub async fn get_review_plan(state: State<'_, AppState>) -> Result<Vec<DailyPlan>, String> {
    let mut plan = Vec::new();

    let local_now = chrono::Local::now();
    let local_today_midnight = local_now
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_local_timezone(chrono::Local)
        .unwrap();

    let utc_now = Utc::now();

    for i in 0..7 {
        let day_start = local_today_midnight + Duration::days(i);
        let day_end = day_start + Duration::days(1);

        let date_str = day_start.format("%Y-%m-%d").to_string();
        let day_label = if i == 0 {
            "Hôm nay".to_string()
        } else if i == 1 {
            "Ngày mai".to_string()
        } else {
            day_start.format("%d/%m").to_string()
        };

        let count: (i64,) = if i == 0 {
            sqlx::query_as(
                r#"
                SELECT COUNT(*) FROM flashcards
                WHERE deleted_at IS NULL
                  AND (next_review IS NULL OR next_review <= ?)
                "#,
            )
            .bind(utc_now)
            .fetch_one(&state.db.app_db)
            .await
            .map_err(|e| e.to_string())?
        } else {
            let start_utc = day_start.with_timezone(&Utc);
            let end_utc = day_end.with_timezone(&Utc);

            sqlx::query_as(
                r#"
                SELECT COUNT(*) FROM flashcards
                WHERE deleted_at IS NULL
                  AND next_review IS NOT NULL
                  AND next_review >= ?
                  AND next_review < ?
                "#,
            )
            .bind(start_utc)
            .bind(end_utc)
            .fetch_one(&state.db.app_db)
            .await
            .map_err(|e| e.to_string())?
        };

        plan.push(DailyPlan {
            date: date_str,
            day_label,
            count: count.0,
        });
    }

    Ok(plan)
}

/// Dựng 3 kế hoạch ngày từ số thẻ và các ngày đã hoàn thành. Ngày không
/// còn thẻ nào cũng được coi là đã xong.
fn build_study_day_plans(
    keys: &[String; 3],
    counts: &[i64; 3],
    completed: &[String],
) -> Vec<StudyDayPlan> {
    let complete =
        |index: usize| counts[index] == 0 || completed.iter().any(|day| day == &keys[index]);
    let unlocked = |index: usize| {
        index == 0 || (index == 1 && complete(0)) || (index == 2 && complete(0) && complete(1))
    };

    (0..STUDY_DAY_WINDOW as usize)
        .map(|index| StudyDayPlan {
            key: keys[index].clone(),
            offset: index as i64,
            label: STUDY_DAY_LABELS[index].to_string(),
            count: counts[index],
            unlocked: unlocked(index),
            completed: complete(index),
        })
        .collect()
}

/// Ba ngày học gần nhất. Hôm nay luôn mở; ngày mai mở khi hôm nay xong;
/// ngày kia mở khi cả hôm nay và ngày mai xong.
#[tauri::command]
pub async fn get_study_day_plans(
    state: State<'_, AppState>,
) -> Result<Vec<StudyDayPlan>, String> {
    let today = Local::now().date_naive();
    let completed = config::get_saved_config().sync_completed_days;

    let keys: [String; 3] = std::array::from_fn(|index| {
        (today + Duration::days(index as i64))
            .format("%Y-%m-%d")
            .to_string()
    });

    let cache = state.flashcards_cache.read().map_err(|e| e.to_string())?;
    let counts: [i64; 3] = std::array::from_fn(|index| {
        let day = today + Duration::days(index as i64);
        cache
            .iter()
            .filter(|card| is_card_in_study_day(card, day, today))
            .count() as i64
    });

    Ok(build_study_day_plans(&keys, &counts, &completed))
}

/// Danh sách thẻ của một ngày trong cửa sổ 3 ngày, xáo trộn như phiên cũ.
#[tauri::command]
pub async fn get_study_day_cards(
    state: State<'_, AppState>,
    day_key: String,
) -> Result<Vec<Flashcard>, String> {
    let day = NaiveDate::parse_from_str(&day_key, "%Y-%m-%d")
        .map_err(|_| "Ngày ôn không hợp lệ.".to_string())?;
    let today = Local::now().date_naive();

    // Cho phép ngày hôm qua để phiên bắt đầu trước nửa đêm vẫn đánh dấu được.
    if day < today - Duration::days(1) || day > today + Duration::days(STUDY_DAY_WINDOW - 1) {
        return Err("Chỉ có thể ôn trong 3 ngày gần nhất.".to_string());
    }

    let cache = state.flashcards_cache.read().map_err(|e| e.to_string())?;
    let mut cards: Vec<Flashcard> = cache
        .iter()
        .filter(|card| is_card_in_study_day(card, day, today))
        .cloned()
        .collect();
    drop(cache);

    use rand::seq::SliceRandom;
    cards.shuffle(&mut rand::thread_rng());

    Ok(cards)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card_due_on(day: Option<NaiveDate>) -> Flashcard {
        let next_review = day.map(|day| {
            day.and_hms_opt(12, 0, 0)
                .unwrap()
                .and_local_timezone(Local)
                .unwrap()
                .with_timezone(&Utc)
        });

        Flashcard {
            id: 1,
            hanzi: "你".to_string(),
            pinyin: None,
            meaning: None,
            date_added: None,
            level: 1,
            next_review,
            deleted_at: None,
        }
    }

    #[test]
    fn study_days_move_new_and_overdue_cards_to_today() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();

        assert!(is_card_in_study_day(&card_due_on(None), today, today));
        assert!(!is_card_in_study_day(
            &card_due_on(None),
            today + Duration::days(1),
            today
        ));

        let overdue = card_due_on(Some(today - Duration::days(4)));
        assert!(is_card_in_study_day(&overdue, today, today));
        assert!(!is_card_in_study_day(&overdue, today + Duration::days(1), today));

        let tomorrow = card_due_on(Some(today + Duration::days(1)));
        assert!(!is_card_in_study_day(&tomorrow, today, today));
        assert!(is_card_in_study_day(&tomorrow, today + Duration::days(1), today));

        let day_after = card_due_on(Some(today + Duration::days(2)));
        assert!(is_card_in_study_day(&day_after, today + Duration::days(2), today));
        assert!(!is_card_in_study_day(
            &day_after,
            today + Duration::days(3),
            today
        ));
    }

    #[test]
    fn deleted_cards_are_never_in_a_study_day() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let mut card = card_due_on(Some(today));
        card.deleted_at = Some(Utc::now());

        assert!(!is_card_in_study_day(&card, today, today));
    }

    #[test]
    fn study_days_unlock_progressively() {
        let keys = [
            "2026-11-30".to_string(),
            "2026-12-01".to_string(),
            "2026-12-02".to_string(),
        ];
        let counts = [4, 5, 6];

        let fresh = build_study_day_plans(&keys, &counts, &[]);
        assert!(fresh[0].unlocked);
        assert!(!fresh[1].unlocked);
        assert!(!fresh[2].unlocked);

        let after_today = build_study_day_plans(&keys, &counts, &[keys[0].clone()]);
        assert!(after_today[1].unlocked);
        assert!(!after_today[2].unlocked);

        let after_two = build_study_day_plans(
            &keys,
            &counts,
            &[keys[0].clone(), keys[1].clone()],
        );
        assert!(after_two[2].unlocked);

        // Ngày không còn thẻ nào được tính là xong, không cần marker.
        let empty_today = build_study_day_plans(&keys, &[0, 5, 6], &[]);
        assert!(empty_today[0].completed);
        assert!(empty_today[1].unlocked);
        assert!(!empty_today[2].unlocked);
    }
}
