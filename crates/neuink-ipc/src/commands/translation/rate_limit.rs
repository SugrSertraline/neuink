use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
    time::Duration,
};

use reqwest::{
    header::{HeaderMap, RETRY_AFTER},
    Response, StatusCode,
};
use tokio::time::{sleep_until, timeout, Instant};

use super::{LlmClient, LlmProfile, RequestActivity, Value};
use super::scheduler::RequestScheduler;
use tokio::sync::OwnedSemaphorePermit;

const MAX_RETRIES: u32 = 5;
const MAX_SERVER_WAIT: Duration = Duration::from_secs(300);

#[derive(Debug, thiserror::Error)]
pub(super) enum RequestError {
    #[error("翻译服务仍在限流，请稍后重试失败的翻译。")]
    RateLimited,
    #[error("翻译请求超时。")]
    Timeout,
    #[error("{0}")]
    Other(String),
}

impl From<String> for RequestError {
    fn from(value: String) -> Self {
        Self::Other(value)
    }
}

struct Cooldown {
    until: Instant,
    pace_until: Instant,
    next_start: Instant,
}

pub(super) struct RateLimitGate {
    queue: RequestScheduler,
    cooldown: Mutex<Cooldown>,
    base_delay: Duration,
    spacing: Duration,
}

// Keep both permits through body/stream consumption. A queued task holds no global capacity.
pub(crate) struct RequestSlot {
    _global: OwnedSemaphorePermit,
    _local: OwnedSemaphorePermit,
    gate: Arc<RateLimitGate>,
}

impl RequestSlot {
    pub(crate) fn rate_limited(&self, headers: &HeaderMap) {
        self.gate.defer(0, headers);
    }
}

impl RateLimitGate {
    fn new(base_delay: Duration, spacing: Duration) -> Self {
        let now = Instant::now();
        Self {
            queue: RequestScheduler::new(1),
            cooldown: Mutex::new(Cooldown {
                until: now,
                pace_until: now,
                next_start: now,
            }),
            base_delay,
            spacing,
        }
    }

    pub(super) fn for_profile(profile: &LlmProfile) -> Arc<Self> {
        Self::for_api(&profile.base_url, profile.api_key.as_deref().unwrap_or_default())
    }

    pub(super) fn for_api(endpoint: &str, credential: &str) -> Arc<Self> {
        static GATES: OnceLock<Mutex<HashMap<String, Arc<RateLimitGate>>>> = OnceLock::new();
        // SDK profiles use a base URL, dedicated services may supply a full route.
        // The same key at the same origin shares a quota across models and documents.
        let origin = reqwest::Url::parse(endpoint.trim())
            .map(|url| url.origin().ascii_serialization())
            .unwrap_or_else(|_| endpoint.trim().trim_end_matches('/').to_owned());
        let identity = format!("{}\0{}", origin, credential.trim());
        let key = blake3::hash(identity.as_bytes()).to_hex().to_string();
        let mut gates = GATES
            .get_or_init(Mutex::default)
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        gates.retain(|_, gate| {
            if Arc::strong_count(gate) > 1 { return true; }
            let state = gate.cooldown.lock().unwrap_or_else(|error| error.into_inner());
            state.pace_until.max(state.next_start) > Instant::now()
        });
        if let Some(gate) = gates.get(&key) {
            return gate.clone();
        }
        let gate = Arc::new(Self::new(Duration::from_secs(2), Duration::from_secs(1)));
        gates.insert(key, gate.clone());
        gate
    }

    pub(super) async fn acquire(
        self: &Arc<Self>,
        global: &RequestScheduler,
        interactive: bool,
        report: impl Fn(RequestActivity),
    ) -> Result<RequestSlot, RequestError> {
        report(RequestActivity::Queued);
        let local = self.queue.acquire(interactive).await?;
        self.wait_turn_with_progress(|ms| report(RequestActivity::RateLimited(ms))).await?;
        let next = self.cooldown.lock().unwrap_or_else(|e| e.into_inner()).next_start;
        if next > Instant::now() { sleep_until(next).await; }
        let global = global.acquire(interactive).await?;
        self.cooldown.lock().unwrap_or_else(|e| e.into_inner()).next_start =
            Instant::now() + Duration::from_millis(250);
        Ok(RequestSlot { _global: global, _local: local, gate: self.clone() })
    }

    #[cfg(test)]
    async fn wait_turn(&self) -> Result<(), RequestError> {
        self.wait_turn_with_progress(|_| {}).await
    }

    async fn wait_turn_with_progress(&self, report: impl Fn(u64)) -> Result<(), RequestError> {
        loop {
            let deadline = {
                let mut cooldown = self
                    .cooldown
                    .lock()
                    .unwrap_or_else(|error| error.into_inner());
                let now = Instant::now();
                if cooldown.until <= now {
                    // After a rejection, release waiting requests gradually, not as a burst.
                    if now < cooldown.pace_until {
                        cooldown.until = now + self.spacing;
                    }
                    return Ok(());
                }
                cooldown.until
            };
            if deadline.saturating_duration_since(Instant::now()) > MAX_SERVER_WAIT {
                return Err(RequestError::RateLimited);
            }
            report(
                deadline
                    .saturating_duration_since(Instant::now())
                    .as_millis() as u64,
            );
            sleep_until(deadline).await;
        }
    }

    fn defer(&self, attempt: u32, headers: &HeaderMap) -> bool {
        let delay = self.base_delay * (1 << attempt.min(MAX_RETRIES));
        let delay = delay.max(retry_after(headers).unwrap_or_default());
        let mut cooldown = self
            .cooldown
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let now = Instant::now();
        cooldown.until = cooldown
            .until
            .max(now.checked_add(delay).unwrap_or(now + MAX_SERVER_WAIT));
        cooldown.pace_until = cooldown.until + Duration::from_secs(60);
        // Never retry sooner than a long Retry-After requested by the provider.
        delay <= MAX_SERVER_WAIT
    }
}

fn retry_after(headers: &HeaderMap) -> Option<Duration> {
    let value = headers.get(RETRY_AFTER)?.to_str().ok()?.trim();
    if let Ok(seconds) = value.parse::<u64>() {
        return Some(Duration::from_secs(seconds));
    }
    let at = chrono::DateTime::parse_from_rfc2822(value).ok()?;
    Some(
        (at.with_timezone(&chrono::Utc) - chrono::Utc::now())
            .to_std()
            .unwrap_or_default(),
    )
}

impl LlmClient {
    pub(super) async fn send_translation_request(
        &self,
        url: &str,
        headers: &HeaderMap,
        body: &Value,
        request_timeout: Duration,
    ) -> Result<(Response, RequestSlot), RequestError> {
        for attempt in 0..=MAX_RETRIES {
            let slot = self.rate_limit.acquire(&self.scheduler, self.interactive, |phase| {
                if let Some(report) = &self.activity { report(phase); }
            }).await?;
            if let Some(report) = &self.activity {
                report(RequestActivity::Generating);
            }
            let started = Instant::now();
            let response = timeout(
                request_timeout,
                self.client
                    .post(url)
                    .headers(headers.clone())
                    .json(body)
                    .send(),
            )
            .await
            .map_err(|_| RequestError::Timeout)
            .and_then(|result| {
                result.map_err(|error| RequestError::Other(error.without_url().to_string()))
            })
            .inspect_err(|error| {
                crate::translation_log::best_effort(
                    &self.profile,
                    crate::translation_log::Stage::Request,
                    &error.to_string(),
                    crate::translation_log::Details {
                        elapsed_ms: started.elapsed().as_millis() as u64,
                        attempt: Some(attempt + 1),
                        ..Default::default()
                    },
                )
            })?;
            if response.status() != StatusCode::TOO_MANY_REQUESTS {
                return Ok((response, slot));
            }
            let retry_allowed = self.rate_limit.defer(attempt, response.headers());
            crate::translation_log::best_effort(
                &self.profile,
                crate::translation_log::Stage::Request,
                "HTTP_429",
                crate::translation_log::Details {
                    http_status: Some(429),
                    attempt: Some(attempt + 1),
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    ..Default::default()
                },
            );
            // Release the HTTP response before waiting. A 429 is never a stream-format error.
            drop(response);
            drop(slot);
            if attempt == MAX_RETRIES || !retry_allowed {
                return Err(RequestError::RateLimited);
            }
        }
        Err(RequestError::RateLimited)
    }
}

#[cfg(test)]
mod tests;
