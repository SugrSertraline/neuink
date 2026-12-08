//! Merge cumulative reading checkpoints by stable session identity, never by
//! adding device totals (which may already contain the same remote sessions).
use crate::ReadingState;
use std::collections::{BTreeMap, BTreeSet};

pub fn validate_reading_state(state: &ReadingState) -> Result<(), String> {
    if state.version != 1 {
        return Err("阅读状态版本不兼容".into());
    }
    let mut ids = BTreeSet::new();
    for session in &state.reading_sessions {
        let elapsed = (session.ended_at - session.started_at).num_milliseconds();
        if session.id.is_empty()
            || session.id.len() > 256
            || !ids.insert(&session.id)
            || elapsed < 0
            || session.active_ms > elapsed as u64
            || chrono::NaiveDate::parse_from_str(&session.local_date, "%Y-%m-%d").is_err()
        {
            return Err("阅读会话记录无效，已保留双方数据".into());
        }
    }
    Ok(())
}

pub fn merge_reading_states(
    left: &ReadingState,
    right: &ReadingState,
) -> Result<ReadingState, String> {
    validate_reading_state(left)?;
    validate_reading_state(right)?;
    if left.document_hash != right.document_hash {
        return Err("阅读记录对应不同版本的 PDF，请处理冲突".into());
    }
    let mut sessions: BTreeMap<String, &crate::ReadingSession> = BTreeMap::new();
    for session in left.reading_sessions.iter().chain(&right.reading_sessions) {
        if let Some(previous) = sessions.get(&session.id) {
            if previous.started_at != session.started_at
                || previous.local_date != session.local_date
            {
                return Err("阅读会话标识重复但起点不同".into());
            }
            if (previous.active_ms, previous.ended_at) >= (session.active_ms, session.ended_at) {
                continue;
            }
        }
        sessions.insert(session.id.clone(), session);
    }
    let latest = if (
        left.last_read_at,
        serde_json::to_string(left).map_err(|e| e.to_string())?,
    ) >= (
        right.last_read_at,
        serde_json::to_string(right).map_err(|e| e.to_string())?,
    ) {
        left
    } else {
        right
    };
    let mut merged = latest.clone();
    merged.reading_sessions = sessions.into_values().cloned().collect();
    let recorded = |state: &ReadingState| {
        state
            .reading_sessions
            .iter()
            .fold(0u64, |sum, s| sum.saturating_add(s.active_ms))
    };
    // Old records have no session IDs. Keep the larger legacy baseline rather
    // than double counting the history copied from another device.
    let legacy = left
        .total_active_ms
        .saturating_sub(recorded(left))
        .max(right.total_active_ms.saturating_sub(recorded(right)));
    merged.total_active_ms = legacy.saturating_add(recorded(&merged));
    let legacy_count = left
        .session_count
        .saturating_sub(left.reading_sessions.len() as u32)
        .max(
            right
                .session_count
                .saturating_sub(right.reading_sessions.len() as u32),
        );
    merged.session_count = legacy_count.saturating_add(merged.reading_sessions.len() as u32);
    let daily_sessions = |state: &ReadingState, date: &str| {
        state
            .reading_sessions
            .iter()
            .filter(|s| s.local_date == date)
            .fold(0u64, |sum, s| sum.saturating_add(s.active_ms))
    };
    let dates: BTreeSet<_> = left
        .daily_active_ms
        .keys()
        .chain(right.daily_active_ms.keys())
        .chain(merged.reading_sessions.iter().map(|s| &s.local_date))
        .cloned()
        .collect();
    merged.daily_active_ms = dates
        .into_iter()
        .map(|date| {
            let legacy = left
                .daily_active_ms
                .get(&date)
                .copied()
                .unwrap_or(0)
                .saturating_sub(daily_sessions(left, &date))
                .max(
                    right
                        .daily_active_ms
                        .get(&date)
                        .copied()
                        .unwrap_or(0)
                        .saturating_sub(daily_sessions(right, &date)),
                );
            let value = legacy.saturating_add(daily_sessions(&merged, &date));
            (date, value)
        })
        .collect();
    merged.visited_pages = left
        .visited_pages
        .iter()
        .chain(&right.visited_pages)
        .copied()
        .filter(|page| *page < merged.page_count)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    Ok(merged)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn state(id: &str, ms: u64) -> ReadingState {
        let start = chrono::DateTime::parse_from_rfc3339("2026-11-20T00:00:00Z")
            .unwrap()
            .to_utc();
        ReadingState {
            total_active_ms: ms,
            session_count: 1,
            daily_active_ms: BTreeMap::from([("2026-11-20".into(), ms)]),
            reading_sessions: vec![crate::ReadingSession {
                id: id.into(),
                local_date: "2026-11-20".into(),
                started_at: start,
                ended_at: start + chrono::Duration::seconds(60),
                active_ms: ms,
            }],
            ..Default::default()
        }
    }
    #[test]
    fn two_devices_merge_sessions_without_counting_retries_twice() {
        let a = state("a", 1000);
        let b = state("b", 2000);
        let merged = merge_reading_states(&a, &b).unwrap();
        assert_eq!(merged.total_active_ms, 3000);
        assert_eq!(merged.session_count, 2);
        assert_eq!(merged.daily_active_ms["2026-11-20"], 3000);
        assert_eq!(merged, merge_reading_states(&b, &a).unwrap());
        assert_eq!(merged, merge_reading_states(&merged, &a).unwrap());
        let newer = state("a", 1500);
        assert_eq!(
            merge_reading_states(&merged, &newer)
                .unwrap()
                .total_active_ms,
            3500
        );
    }

    #[test]
    fn legacy_baseline_is_retained_once_and_latest_position_wins() {
        let mut a = state("a", 1000);
        let mut b = state("b", 2000);
        for item in [&mut a, &mut b] {
            item.total_active_ms += 5000;
            *item.daily_active_ms.get_mut("2026-11-20").unwrap() += 5000;
            item.page_count = 10;
        }
        a.current_page_idx = Some(2);
        a.visited_pages = vec![1, 2];
        b.current_page_idx = Some(7);
        b.visited_pages = vec![2, 7];
        b.last_read_at = Some(b.reading_sessions[0].ended_at);
        let result = merge_reading_states(&a, &b).unwrap();
        assert_eq!(result.total_active_ms, 8000);
        assert_eq!(result.daily_active_ms["2026-11-20"], 8000);
        assert_eq!(result.current_page_idx, Some(7));
        assert_eq!(result.visited_pages, vec![1, 2, 7]);
        assert_eq!(result, merge_reading_states(&result, &a).unwrap());
    }

    #[test]
    fn incompatible_or_invalid_sessions_require_conflict_resolution() {
        let a = state("same", 1000);
        let mut b = a.clone();
        b.document_hash = Some("different-pdf".into());
        assert!(merge_reading_states(&a, &b).is_err());
        b = a.clone();
        b.reading_sessions[0].started_at -= chrono::Duration::seconds(1);
        assert!(merge_reading_states(&a, &b).is_err());
        b = a.clone();
        b.reading_sessions.push(b.reading_sessions[0].clone());
        assert!(validate_reading_state(&b).is_err());
    }
}
