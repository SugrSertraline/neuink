use super::super::research::{
    arxiv_gate::{self, GateError},
    arxiv_http::{Native, Transport},
    arxiv_query::{PreparedQuery, SearchPlan, SortBy, SortOrder},
    arxiv_runtime::{self, Cancellation, Failure},
    providers::bound_arxiv_text,
};
use chrono::{DateTime, SecondsFormat, Utc};
use neuink_domain::paper::Paper;
use std::time::Duration;

const BUDGET_SECONDS: u64 = 120;
const CANDIDATE_LIMIT: u64 = 40;

#[derive(Debug)]
pub struct FetchError {
    pub message: String,
    pub retry_after_seconds: i64,
    pub gate: Option<GateError>,
}

impl From<String> for FetchError {
    fn from(message: String) -> Self {
        Self {
            message,
            retry_after_seconds: 60,
            gate: None,
        }
    }
}

impl From<Failure> for FetchError {
    fn from(failure: Failure) -> Self {
        match failure.gate {
            Some(gate) => Self {
                message: gate.message(),
                retry_after_seconds: gate.retry_after_seconds.unwrap_or(60) as i64,
                gate: Some(gate),
            },
            None => format!("arXiv 推荐检索失败（{}）；已有推荐已保留。", failure.code).into(),
        }
    }
}

pub async fn fetch(query: &str) -> Result<Vec<Paper>, FetchError> {
    fetch_with(query, &Native).await
}

async fn fetch_with(query: &str, transport: &impl Transport) -> Result<Vec<Paper>, FetchError> {
    let query = PreparedQuery::Search {
        plan: SearchPlan {
            effective_query: query.into(),
            sort_by: SortBy::SubmittedDate,
            sort_order: SortOrder::Descending,
            start: 0,
            page_size: CANDIDATE_LIMIT,
            max_results: CANDIDATE_LIMIT,
            date_filter: None,
        },
    };
    let outcome = arxiv_gate::scope(
        "recommendations",
        BUDGET_SECONDS,
        arxiv_runtime::execute_with_budget(
            &query,
            transport,
            &Cancellation::default(),
            Duration::from_secs(BUDGET_SECONDS),
        ),
    )
    .await?;
    if outcome.status == "partial" {
        let failure = outcome
            .errors
            .into_iter()
            .next()
            .unwrap_or_else(|| Failure::new("partial"));
        return Err(failure.into());
    }
    Ok(outcome
        .papers
        .into_iter()
        .map(|hit| recommendation_candidate(hit.paper))
        .collect())
}

fn recommendation_candidate(mut paper: Paper) -> Paper {
    // Match the original candidate bounds before ranking and writing the legacy batch.
    bound_arxiv_text(&mut paper);
    if let Some(arxiv) = &mut paper.arxiv {
        for timestamp in [&mut arxiv.published, &mut arxiv.updated] {
            if let Some(value) = timestamp {
                if let Ok(date) = DateTime::parse_from_rfc3339(value) {
                    *value = date
                        .with_timezone(&Utc)
                        .to_rfc3339_opts(SecondsFormat::Secs, false);
                }
            }
        }
        if let Some(categories) = &mut arxiv.categories {
            categories.truncate(100);
        }
    }
    paper
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::research::{arxiv_http::Reply, network::StatusResponse};
    use std::{collections::VecDeque, future::Future, pin::Pin, sync::Mutex};

    struct TransportFixture(Mutex<VecDeque<Option<Result<StatusResponse, GateError>>>>);

    impl Transport for TransportFixture {
        fn get(&self, _url: reqwest::Url) -> Pin<Box<dyn Future<Output = Reply> + Send + '_>> {
            unreachable!("the recommendation must use the gated transport")
        }

        fn get_gate(
            &self,
            url: reqwest::Url,
        ) -> Pin<Box<dyn Future<Output = Result<StatusResponse, GateError>> + Send + '_>> {
            let params: std::collections::HashMap<_, _> = url.query_pairs().collect();
            assert_eq!(params["search_query"], "cat:cs.LG");
            assert_eq!(params["sortBy"], "submittedDate");
            assert_eq!(params["sortOrder"], "descending");
            let first = params["start"] == "0";
            assert_eq!(params["max_results"], if first { "40" } else { "39" });
            let reply = self
                .0
                .lock()
                .unwrap()
                .pop_front()
                .expect("unexpected fetch");
            Box::pin(async move {
                match reply {
                    Some(reply) => reply,
                    None => std::future::pending().await,
                }
            })
        }
    }

    fn page(total: u64, entry: &str) -> StatusResponse {
        StatusResponse {
            status: 200,
            retry_after: None,
            location: None,
            bytes: format!(
                "<feed><totalResults>{total}</totalResults><startIndex>0</startIndex><itemsPerPage>40</itemsPerPage>{entry}</feed>"
            )
            .into_bytes(),
        }
    }

    fn entry(link: &str) -> String {
        format!(
            r#"<entry xmlns:arxiv="http://arxiv.org/schemas/atom">
              <id>https://arxiv.org/abs/2401.00001v2</id><title>A paper</title>
              <link href="https://arxiv.org/abs/2401.00001v2"/>{link}<summary>Abstract</summary>
              <published>2024-01-01T00:00:00Z</published><updated>2024-01-02T00:00:00Z</updated>
              <category term="cs.LG"/><arxiv:primary_category term="cs.LG"/><arxiv:doi>10.1/paper</arxiv:doi>
              <arxiv:comment>Comment</arxiv:comment><arxiv:journal_ref>Journal</arxiv:journal_ref>
              <link href="https://doi.org/10.1/paper" rel="related"/>
            </entry>"#
        )
    }

    #[tokio::test]
    async fn rust_candidates_preserve_metadata_and_pdf_availability() {
        for link in [
            "",
            r#"<link title="pdf" href="https://arxiv.org/pdf/2401.00001v2"/>"#,
        ] {
            let transport = TransportFixture(Mutex::new([Some(Ok(page(1, &entry(link))))].into()));
            let candidates = fetch_with("cat:cs.LG", &transport).await.unwrap();
            let paper = &candidates[0];
            let metadata = paper.arxiv.as_ref().unwrap();
            assert_eq!(paper.id, "arxiv:2401.00001v2");
            assert_eq!(paper.doi.as_deref(), Some("10.1/paper"));
            assert_eq!(
                paper.pdf_url.as_deref(),
                (!link.is_empty()).then_some("https://arxiv.org/pdf/2401.00001v2")
            );
            assert_eq!(
                metadata.published.as_deref(),
                Some("2024-01-01T00:00:00+00:00")
            );
            assert_eq!(metadata.primary_category.as_deref(), Some("cs.LG"));
            assert_eq!(metadata.comment.as_deref(), Some("Comment"));
            assert_eq!(metadata.journal_ref.as_deref(), Some("Journal"));
        }
        let empty = TransportFixture(Mutex::new([Some(Ok(page(0, "")))].into()));
        assert!(fetch_with("cat:cs.LG", &empty).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn partial_fetch_propagates_the_gate_failure_and_cooldown() {
        let mut limited = GateError::new("rate_limited");
        limited.http_status = Some(429);
        limited.retry_after_seconds = Some(300);
        limited.cooldown_until = Some("2026-01-01T00:05:00Z".into());
        let transport = TransportFixture(Mutex::new(
            [Some(Ok(page(2, &entry("")))), Some(Err(limited.clone()))].into(),
        ));
        let error = fetch_with("cat:cs.LG", &transport).await.unwrap_err();
        assert_eq!(error.retry_after_seconds, 300);
        assert_eq!(error.gate, Some(limited));
    }

    #[tokio::test]
    async fn rejects_a_page_that_invalidates_previously_accepted_results() {
        let contradictory_page = StatusResponse {
            bytes: b"<feed><totalResults>0</totalResults><startIndex>1</startIndex><itemsPerPage>0</itemsPerPage></feed>".to_vec(),
            ..page(0, "")
        };
        let transport = TransportFixture(Mutex::new([
            Some(Ok(page(41, &entry("")))),
            Some(Ok(contradictory_page)),
        ].into()));
        let error = fetch_with("cat:cs.LG", &transport).await.unwrap_err();
        assert!(error.message.contains("pagination_metadata_invalid"));
    }

    #[tokio::test(start_paused = true)]
    async fn timeout_after_a_successful_page_is_still_a_failed_recommendation() {
        let transport = TransportFixture(Mutex::new([Some(Ok(page(2, &entry("")))), None].into()));
        let started = tokio::time::Instant::now();
        let error = fetch_with("cat:cs.LG", &transport)
            .await
            .unwrap_err()
            .gate
            .unwrap();
        assert_eq!(error.code, "total_timeout");
        assert_eq!(error.source, "recommendations");
        assert_eq!(started.elapsed(), Duration::from_secs(120));
    }
}
