use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::{Duration, Instant},
};

use chrono::Utc;
use futures_util::StreamExt;
use neuink_config::LlmProfile;
use neuink_domain::{EntryId, SegmentType, SegmentUid, SourceSegment};
use neuink_job::{Job, JobKind, JobScope};
use neuink_workspace::{
    EntryTranslation, TranslatedSegment, TranslatedSegmentStatus, TranslationPaperContext,
    TranslationProgress, TranslationStatus, TranslationTaskSnapshot, TranslationTerm, Workspace,
};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Runtime};
use tokio::time::timeout;

mod batch_recovery;
mod batch_response;
#[cfg(test)]
mod batch_tests;
#[cfg(test)]
mod compat_tests;
mod control;
mod diagrams;
mod engine;
#[cfg(test)]
mod engine_tests;
use engine::TranslationClient;

pub(crate) async fn service_request_slot(endpoint: &str, api_key: &str) -> Result<rate_limit::RequestSlot, String> {
    RateLimitGate::for_api(endpoint, api_key)
        .acquire(&scheduler::request_scheduler(), false, |_| {})
        .await
        .map_err(|error| error.to_string())
}

// Reader SDK requests execute in the webview. Keep their permit in the native
// scheduler until the caller releases it through the existing cancellation IPC.
#[tauri::command]
pub async fn acquire_reader_model_slot<R: Runtime>(
    app: AppHandle<R>,
    profile_id: String,
    request_id: String,
) -> Result<(), String> {
    let control = super::selection_translation::cancellation::Request::register(request_id)?;
    let profile = super::settings::get_llm_settings(app)?.profiles.into_iter()
        .find(|profile| profile.id == profile_id)
        .ok_or("模型配置已更改，请重新选择模型。")?;
    let gate = RateLimitGate::for_profile(&profile);
    let (ready, granted) = tokio::sync::oneshot::channel();
    tauri::async_runtime::spawn(control.run(async move {
        let result = gate.acquire(&scheduler::request_scheduler(), false, |_| {}).await;
        let _slot = match result {
            Ok(slot) => slot,
            Err(error) => {
                let _ = ready.send(Err(error.to_string()));
                return Ok(());
            }
        };
        if ready.send(Ok(())).is_ok() {
            // An abandoned webview cannot permanently block this API. The SDK
            // has a shorter deadline, started only once it receives the grant.
            tokio::time::sleep(Duration::from_secs(180)).await;
        }
        Ok(())
    }));
    granted.await.map_err(|_| "翻译请求已取消。")?
}

pub mod diagnostics;
pub mod lifecycle;
#[cfg(test)]
mod live_tests;
mod model_json;
pub mod paragraph;
pub(crate) mod chunks;
pub(crate) mod chunk_cache;
mod chunked_model;
#[cfg(test)]
mod chunk_resume_tests;
mod prompts;
mod rate_limit;
mod response;
use model_json::parse_json_object;
#[cfg(test)]
mod recovery_tests;
mod scheduler;
mod single_segment;
mod transport;
use control::{TranslationStop, TranslationTaskControl};
use rate_limit::{RateLimitGate, RequestError};

type TranslationTextSink = Arc<dyn Fn(&str) + Send + Sync>;
type TranslationActivitySink = Arc<dyn Fn(RequestActivity) + Send + Sync>;

#[derive(Clone, Copy)]
enum RequestActivity {
    Queued,
    RateLimited(u64),
    Generating,
}

use super::{
    job::{emit_job_event, job_manager},
};

const MAX_PAPER_CONTEXT_BUDGET: usize = 120_000;
const MAX_BATCH_CHAR_BUDGET: usize = 60_000;
const MAX_BATCH_SEGMENTS: usize = 12;
// One merged request followed by at most one request for each member of the batch.
const MAX_BATCH_RECOVERY_REQUESTS: usize = MAX_BATCH_SEGMENTS + 1;
const LLM_REQUEST_BASE_TIMEOUT: Duration = Duration::from_secs(120);
const LLM_TIMEOUT_RETRY_STEP: Duration = Duration::from_secs(60);
const LLM_REQUEST_MAX_ATTEMPTS: u32 = 3;
const CONTEXT_PREPARATION_TIMEOUT: Duration = Duration::from_secs(90);
const STREAM_RESPONSE_TIMEOUT: Duration = Duration::from_secs(180);
const TRANSLATION_BATCH_TIMEOUT: Duration = Duration::from_secs(240);
/// 实时进度事件的最小间隔，避免流式回调打爆事件通道。
const LIVE_PROGRESS_INTERVAL: Duration = Duration::from_millis(800);
// Submit one batch per document at a time so other papers get their turn on the same API.
const TRANSLATION_CONCURRENCY: usize = 1;

static TRANSLATION_TASK_CONTROLS: OnceLock<Mutex<HashMap<String, Arc<TranslationTaskControl>>>> =
    OnceLock::new();
static TRANSLATION_START_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Deserialize)]
pub struct ReadEntryTranslationRequest {
    pub root: PathBuf,
    pub entry_id: EntryId,
}

#[derive(Debug, Deserialize)]
pub struct BeginEntryTranslationRequest {
    pub root: PathBuf,
    pub entry_id: EntryId,
    #[serde(default = "default_source_language")]
    pub source_language: String,
    #[serde(default = "default_target_language")]
    pub target_language: String,
    #[serde(default)]
    pub model: Option<String>,
    pub total: usize,
}

#[derive(Debug, Deserialize)]
pub struct RunEntryTranslationRequest {
    pub root: PathBuf,
    pub entry_id: EntryId,
    #[serde(default = "default_source_language")]
    pub source_language: String,
    #[serde(default = "default_target_language")]
    pub target_language: String,
    #[serde(default)]
    pub strategy: RunTranslationStrategy,
    #[serde(default)]
    pub segment_uids: Option<Vec<SegmentUid>>,
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Deserialize)]
pub struct PauseEntryTranslationRequest {
    pub job_id: String,
}

#[derive(Debug, Deserialize)]
pub struct TranslateEntrySegmentRequest {
    pub root: PathBuf,
    pub entry_id: EntryId,
    pub segment_uid: SegmentUid,
    #[serde(default = "default_source_language")]
    pub source_language: String,
    #[serde(default = "default_target_language")]
    pub target_language: String,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum RunTranslationStrategy {
    Restart,
    #[default]
    Resume,
}

#[derive(Debug, Deserialize)]
pub struct SaveTranslationContextRequest {
    pub root: PathBuf,
    pub entry_id: EntryId,
    pub context: SaveTranslationContextPayload,
}

#[derive(Debug, Deserialize)]
pub struct SaveTranslationContextPayload {
    pub summary: String,
    #[serde(default)]
    pub terminology: Vec<TranslationTerm>,
}

#[derive(Debug, Deserialize)]
pub struct UpsertTranslatedSegmentsRequest {
    pub root: PathBuf,
    pub entry_id: EntryId,
    #[serde(default)]
    pub segments: Vec<TranslatedSegmentPatch>,
}

#[derive(Debug, Deserialize)]
pub struct TranslatedSegmentPatch {
    pub segment_uid: SegmentUid,
    pub page_idx: u32,
    pub segment_type: SegmentType,
    pub source_hash: String,
    pub source_text: String,
    #[serde(default)]
    pub translated_text: Option<String>,
    pub status: TranslatedSegmentStatus,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FinishEntryTranslationRequest {
    pub root: PathBuf,
    pub entry_id: EntryId,
    pub status: TranslationStatus,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct EntryTranslationResponse {
    pub translation: Option<EntryTranslation>,
}

#[derive(Debug, Serialize)]
pub struct RunEntryTranslationResponse {
    pub job: Job,
    pub translation: EntryTranslation,
}

#[tauri::command]
pub fn read_entry_translation(
    request: ReadEntryTranslationRequest,
) -> Result<EntryTranslationResponse, String> {
    let _guard = TRANSLATION_START_LOCK
        .lock()
        .map_err(|error| error.to_string())?;
    let workspace = Workspace::open(request.root.clone()).map_err(|error| error.to_string())?;
    let translation = workspace
        .read_entry_translation(&request.entry_id)
        .map_err(|error| error.to_string())?;
    if let Some(translation) = &translation {
        lifecycle::restore_paused_job(&request.root, translation)?;
    }
    Ok(EntryTranslationResponse { translation })
}

#[tauri::command]
pub fn begin_entry_translation(
    request: BeginEntryTranslationRequest,
) -> Result<EntryTranslationResponse, String> {
    let workspace = Workspace::open(request.root.clone()).map_err(|error| error.to_string())?;
    let translation = new_translation(
        request.entry_id.clone(),
        request.source_language,
        request.target_language,
        request.model,
        request.total,
    );
    workspace
        .write_entry_translation(&request.entry_id, &translation)
        .map_err(|error| error.to_string())?;
    Ok(EntryTranslationResponse {
        translation: Some(translation),
    })
}

#[tauri::command]
pub async fn run_entry_translation<R: Runtime>(
    app: AppHandle<R>,
    request: RunEntryTranslationRequest,
) -> Result<RunEntryTranslationResponse, String> {
    // No awaits before worker registration: serialize check + creation across surfaces.
    let _start_guard = TRANSLATION_START_LOCK
        .lock()
        .map_err(|error| error.to_string())?;
    if job_manager().list().iter().any(|job| {
        job.kind == JobKind::Translation
            && matches!(job.status, neuink_job::JobStatus::Queued | neuink_job::JobStatus::Processing)
            && matches!(&job.scope, Some(JobScope::Entry { root, entry_id }) if root == &request.root.to_string_lossy() && entry_id == &request.entry_id.to_string())
    }) {
        return Err("此条目已有翻译任务，请等待完成或暂停／取消后再开始。".into());
    }
    let workspace = Workspace::open(request.root.clone()).map_err(|error| error.to_string())?;
    let segments = workspace
        .read_segments(&request.entry_id)
        .map_err(|error| error.to_string())?;
    let total = segments.len();
    let requested = request
        .segment_uids
        .map(|uids| uids.into_iter().collect::<HashSet<_>>());
    let selected: HashSet<_> = segments
        .iter()
        .filter(|segment| {
            requested
                .as_ref()
                .is_none_or(|uids| uids.contains(&segment.uid))
        })
        .filter(|segment| should_translate_segment(segment))
        .map(|segment| segment.uid.clone())
        .collect();
    let selected_total = selected.len();
    let selected_segment_uids = Some(selected);
    if selected_total == 0 {
        return Err("没有可翻译的选中内容。".to_string());
    }
    let client = TranslationClient::read(&app, neuink_config::TranslationKind::Document)?;
    let previous = workspace
        .read_entry_translation(&request.entry_id)
        .map_err(|error| error.to_string())?;
    if previous.as_ref().is_some_and(|translation| {
        matches!(translation.status, TranslationStatus::Paused) && translation.task.is_some()
    }) {
        return Err("此条目有已暂停的翻译任务，请继续或取消当前任务。".into());
    }
    let should_restart = (requested.is_none()
        && matches!(request.strategy, RunTranslationStrategy::Restart))
        || previous
            .as_ref()
            .is_none_or(|translation| translation.progress.total != total);
    let mut translation = if should_restart {
        new_translation(
            request.entry_id.clone(),
            request.source_language.clone(),
            request.target_language.clone(),
            Some(client.label()),
            total,
        )
    } else {
        let mut translation = previous.ok_or_else(|| "translation missing".to_string())?;
        translation.status = TranslationStatus::Running;
        translation.error = None;
        translation.model = Some(client.label());
        translation.source_language = request.source_language.clone();
        translation.target_language = request.target_language.clone();
        translation.updated_at = Utc::now();
        translation
    };
    // The document total still includes blanks, but no API task should own them.
    record_empty_segments(&mut translation, &segments);
    recompute_progress(&mut translation);
    let scope = JobScope::Entry {
        root: request.root.to_string_lossy().to_string(),
        entry_id: request.entry_id.to_string(),
    };
    let event = job_manager().create(JobKind::Translation, Some(scope), selected_total);
    translation.task = Some(TranslationTaskSnapshot {
        job_id: event.job.id.clone(),
        profile_id: client.id(),
        force: request.force,
        source_hashes: segments
            .iter()
            .filter(|segment| {
                selected_segment_uids
                    .as_ref()
                    .is_none_or(|uids| uids.contains(&segment.uid))
            })
            .map(|segment| (segment.uid.clone(), source_hash(&source_text(segment))))
            .collect(),
        remaining_segment_uids: segments
            .iter()
            .filter(|segment| {
                selected_segment_uids
                    .as_ref()
                    .is_none_or(|uids| uids.contains(&segment.uid))
            })
            .map(|segment| segment.uid.clone())
            .collect(),
        created_at: event.job.created_at,
    });
    if let Err(error) = workspace.write_entry_translation(&request.entry_id, &translation) {
        if let Some(event) = job_manager().fail(&event.job.id, error.to_string(), Value::Null) {
            emit_job_event(&app, event);
        }
        return Err(error.to_string());
    }
    emit_job_event(&app, event.clone());

    let job_id = event.job.id.clone();
    let control = register_translation_task_control(&job_id);
    let task = TranslationTask {
        control,
        entry_id: request.entry_id,
        force: request.force,
        job_total: selected_total,
        client,
        root: request.root,
        selected_segment_uids,
        strategy: request.strategy,
    };
    tauri::async_runtime::spawn(async move {
        run_translation_task(app, job_id, task).await;
    });

    Ok(RunEntryTranslationResponse {
        job: event.job,
        translation,
    })
}

/// Starts the user-configured post-parse translation without making parsing depend
/// on the availability of a translation model.  The caller intentionally treats an
/// error as non-fatal because the PDF has already been parsed successfully.
pub async fn start_auto_entry_translation<R: Runtime>(
    app: AppHandle<R>,
    root: PathBuf,
    entry_id: EntryId,
    segment_types: &[String],
) -> Result<Option<RunEntryTranslationResponse>, String> {
    let workspace = Workspace::open(root.clone()).map_err(|error| error.to_string())?;
    let selected_segment_uids = workspace
        .read_segments(&entry_id)
        .map_err(|error| error.to_string())?
        .into_iter()
        .filter(|segment| {
            should_translate_segment(segment) && segment_types
                .iter()
                .any(|value| value == segment_type_key(segment.segment_type))
        })
        .map(|segment| segment.uid)
        .collect::<Vec<_>>();
    if selected_segment_uids.is_empty() {
        return Ok(None);
    }
    run_entry_translation(
        app,
        RunEntryTranslationRequest {
            root,
            entry_id,
            source_language: default_source_language(),
            target_language: default_target_language(),
            strategy: RunTranslationStrategy::Resume,
            segment_uids: Some(selected_segment_uids),
            force: false,
        },
    )
    .await
    .map(Some)
}

#[tauri::command]
pub async fn translate_entry_segment<R: Runtime>(
    app: AppHandle<R>,
    request: TranslateEntrySegmentRequest,
) -> Result<EntryTranslationResponse, String> {
    let client = TranslationClient::read(&app, neuink_config::TranslationKind::Segment)?;
    single_segment::translate(request, client).await
}

#[tauri::command]
pub fn pause_entry_translation(
    request: PauseEntryTranslationRequest,
) -> Result<Option<Job>, String> {
    stop_entry_translation(&request.job_id, TranslationStop::Pause)
}

fn stop_entry_translation(job_id: &str, reason: TranslationStop) -> Result<Option<Job>, String> {
    let job = job_manager()
        .get(job_id)
        .ok_or("翻译任务不存在，请重新打开翻译任务。")?;
    if job.kind != JobKind::Translation {
        return Err("此操作只能停止全文翻译任务。".into());
    }
    if let Some(control) = get_translation_task_control(job_id) {
        control.request_stop(reason);
    } else if matches!(
        job.status,
        neuink_job::JobStatus::Queued | neuink_job::JobStatus::Processing
    ) {
        return Err("未找到正在执行的翻译任务，请重新打开翻译任务。".into());
    }
    Ok(Some(job))
}

#[tauri::command]
pub fn save_translation_context(
    request: SaveTranslationContextRequest,
) -> Result<EntryTranslationResponse, String> {
    update_translation(request.root, request.entry_id, |translation| {
        translation.paper_context = Some(TranslationPaperContext {
            summary: request.context.summary,
            terminology: request.context.terminology,
            generated_at: Utc::now(),
        });
        translation.status = TranslationStatus::Running;
        translation.error = None;
    })
}

#[tauri::command]
pub fn upsert_translated_segments(
    request: UpsertTranslatedSegmentsRequest,
) -> Result<EntryTranslationResponse, String> {
    update_translation(request.root, request.entry_id, |translation| {
        upsert_segments(
            translation,
            request.segments.into_iter().map(segment_from_patch),
        );
    })
}

#[tauri::command]
pub fn finish_entry_translation(
    request: FinishEntryTranslationRequest,
) -> Result<EntryTranslationResponse, String> {
    update_translation(request.root, request.entry_id, |translation| {
        recompute_progress(translation);
        translation.status = request.status;
        translation.error = request.error;
    })
}

async fn run_translation_task<R: Runtime>(
    app: AppHandle<R>,
    job_id: String,
    task: TranslationTask,
) {
    let pipeline = TranslationPipeline::new(task);
    // Dropping the entire pipeline also drops every concurrent request, stream,
    // retry timer and owned scheduler permit BEFORE publishing the stopped event.
    let result = match pipeline
        .task
        .control
        .run_until_stopped(pipeline.run(&app, &job_id))
        .await
    {
        Some(result) => result,
        None => pipeline
            .pause_if_requested(&app, &job_id)
            .map(|outcome| outcome.unwrap_or(TranslationRunOutcome::Paused)),
    };
    clear_translation_task_control(&job_id, &pipeline.task.control);
    match result {
        Ok(TranslationRunOutcome::Completed) | Ok(TranslationRunOutcome::Paused) => {}
        Err(error) => {
            let _ = pipeline.mark_failed(error.clone());
            if let Some(event) = job_manager().fail(&job_id, error.clone(), Value::Null) {
                emit_job_event(&app, event);
            }
        }
    }
}

struct TranslationTask {
    control: Arc<TranslationTaskControl>,
    entry_id: EntryId,
    force: bool,
    job_total: usize,
    client: TranslationClient,
    root: PathBuf,
    selected_segment_uids: Option<HashSet<SegmentUid>>,
    strategy: RunTranslationStrategy,
}

enum TranslationRunOutcome {
    Completed,
    Paused,
}

struct TranslationPipeline {
    client: TranslationClient,
    task: TranslationTask,
}

impl TranslationPipeline {
    fn new(task: TranslationTask) -> Self {
        Self {
            client: task.client.clone(),
            task,
        }
    }

    async fn run<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        job_id: &str,
    ) -> Result<TranslationRunOutcome, String> {
        let workspace =
            Workspace::open(self.task.root.clone()).map_err(|error| error.to_string())?;
        let entry = workspace
            .read_entry(&self.task.entry_id)
            .map_err(|error| error.to_string())?;
        let segments = workspace
            .read_segments(&self.task.entry_id)
            .map_err(|error| error.to_string())?;
        let previous_translation = workspace
            .read_entry_translation(&self.task.entry_id)
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "translation has not been started".to_string())?;
        let selected_segments =
            lifecycle::pending_segments(&self.task, segments, &previous_translation).into_iter();
        let (candidates, skipped): (Vec<_>, Vec<_>) =
            selected_segments.partition(should_translate_segment);
        emit_started(app, job_id, if self.client.is_service() { "准备翻译内容" } else { "准备论文背景" });

        if let Some(outcome) = self.pause_if_requested(app, job_id)? {
            return Ok(outcome);
        }

        let existing_by_segment_uid = previous_translation
            .segments
            .iter()
            .map(|segment| (segment.segment_uid.clone(), segment))
            .collect::<HashMap<_, _>>();
        let candidate_count = candidates.len();
        let pending_candidates = candidates
            .into_iter()
            .filter(|segment| {
                self.task.force
                    || !is_reusable_translated_segment(
                        segment,
                        existing_by_segment_uid.get(&segment.uid).copied(),
                    )
            })
            .collect::<Vec<_>>();
        let reused_count = candidate_count.saturating_sub(pending_candidates.len());
        self.update_translation(|translation| {
            if let Some(task) = translation.task.as_mut() {
                task.remaining_segment_uids = pending_candidates
                    .iter()
                    .map(|segment| segment.uid.clone())
                    .collect();
            }
        })?;
        let done_counter = Arc::new(AtomicUsize::new(
            self.task.job_total.saturating_sub(pending_candidates.len()),
        ));

        if !skipped.is_empty() {
            self.update_translation(|translation| {
                record_empty_segments(translation, &skipped);
            })?;
            self.emit_translation_progress(app, job_id, "已跳过不适合翻译的区域")?;
        }

        if !skipped.is_empty() {
            if let Some(outcome) = self.pause_if_requested(app, job_id)? {
                return Ok(outcome);
            }
        }

        if reused_count > 0 && matches!(self.task.strategy, RunTranslationStrategy::Resume) {
            self.emit_translation_progress(
                app,
                job_id,
                &format!("已复用 {} 个既有译文 Segment", reused_count),
            )?;
        }

        if reused_count > 0 && matches!(self.task.strategy, RunTranslationStrategy::Resume) {
            if let Some(outcome) = self.pause_if_requested(app, job_id)? {
                return Ok(outcome);
            }
        }

        if pending_candidates.is_empty() {
            let final_translation = self.update_translation(|translation| {
                recompute_progress(translation);
                translation.status = completed_translation_status(translation);
                translation.task = None;
                translation.error = None;
            })?;
            let message = if matches!(final_translation.status, TranslationStatus::Partial) {
                "翻译部分完成"
            } else {
                "翻译已是最新"
            };
            if let Some(event) = job_manager().succeed_with_progress(
                job_id,
                self.completed_count(&final_translation),
                self.task.job_total,
                message,
                translation_payload(&final_translation),
            ) {
                emit_job_event(app, event);
            }
            return Ok(TranslationRunOutcome::Completed);
        }

        let context = if self.client.is_service() {
            empty_paper_context()
        } else if let Some(context) = previous_translation.paper_context.clone() {
            self.update_translation(|translation| {
                translation.paper_context = Some(context.clone());
                translation.status = TranslationStatus::Running;
                translation.error = None;
            })?;
            self.emit_translation_progress(app, job_id, "已复用论文背景和术语表")?;
            context
        } else {
            if let Some(outcome) = self.pause_if_requested(app, job_id)? {
                return Ok(outcome);
            }
            let context_result = timeout(
                CONTEXT_PREPARATION_TIMEOUT,
                self.build_context(
                    &self.client.llm()?.clone().with_progress(self.live_progress_sink(
                        app,
                        job_id,
                        "正在生成论文背景（这一步较长，请耐心等待）".to_string(),
                        &done_counter,
                    )),
                    &entry.title,
                    &pending_candidates,
                ),
            )
            .await;
            let (context, context_ready) = match context_result {
                Ok(Ok(result)) => result,
                Ok(Err(error)) => {
                    crate::translation_log::best_effort(
                        &self.client.llm()?.profile,
                        crate::translation_log::Stage::ContextValidation,
                        &error,
                        crate::translation_log::Details::default(),
                    );
                    (empty_paper_context(), false)
                }
                Err(_) => {
                    crate::translation_log::best_effort(
                        &self.client.llm()?.profile,
                        crate::translation_log::Stage::ContextValidation,
                        "context preparation timed out",
                        crate::translation_log::Details {
                            elapsed_ms: CONTEXT_PREPARATION_TIMEOUT.as_millis() as u64,
                            ..Default::default()
                        },
                    );
                    (empty_paper_context(), false)
                }
            };
            self.update_translation(|translation| {
                if context_ready {
                    translation.paper_context = Some(context.clone());
                }
                translation.status = TranslationStatus::Running;
                translation.error = None;
            })?;
            self.emit_translation_progress(
                app,
                job_id,
                if context_ready {
                    "论文背景已生成"
                } else {
                    "论文背景不可用，继续使用模型翻译正文"
                },
            )?;
            context
        };

        if let Some(outcome) = self.pause_if_requested(app, job_id)? {
            return Ok(outcome);
        }

        let batches = if self.client.is_service() {
            // Service responses are plain text, so each segment is independently
            // dispatched and committed. A shared failure stops later dispatch.
            pending_candidates.into_iter().map(|segment| vec![segment]).collect()
        } else {
            build_translation_batches(pending_candidates, self.client.batch_budget())
        };
        self.emit_translation_progress(app, job_id, "正在翻译")?;
        // 串行化磁盘写与进度事件：并发批次都往同一个译文文件 upsert，
        // 不加锁会互相覆盖（读-改-写竞态）。
        let io_lock = Arc::new(Mutex::new(()));
        // 并发闭包里不能用 `?` 上抛，致命错误（磁盘读写失败）先记在这里。
        let fatal_error: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));

        futures_util::stream::iter(batches)
            .for_each_concurrent(TRANSLATION_CONCURRENCY, |batch| async {
                // 不再启动新批次；停止信号由外层 runner 同时释放所有在途请求。
                if self.task.control.pause_requested()
                    || fatal_error
                        .lock()
                        .unwrap_or_else(|error| error.into_inner())
                        .is_some()
                {
                    return;
                }
                let (list_segments, ordinary_segments): (Vec<_>, Vec<_>) = batch
                    .into_iter()
                    .partition(|segment| segment.segment_type == SegmentType::List);

                if !ordinary_segments.is_empty() {
                    let batch_client = self.client.clone().with_checkpoint(workspace.clone(), self.task.entry_id.clone()).with_progress(self.live_progress_sink(
                        app,
                        job_id,
                        "正在翻译".to_string(),
                        &done_counter,
                    ));
                    let timeout_segments = ordinary_segments.clone();
                    let outcome = timeout(
                        TRANSLATION_BATCH_TIMEOUT,
                        batch_client.translate_batch_recovering(
                            &entry.title,
                            &context,
                            ordinary_segments,
                            &self.task.control,
                            |completed| {
                                let translated_count = completed.len();
                                let _io = io_lock.lock().unwrap_or_else(|error| error.into_inner());
                                self.update_translation(|translation| {
                                    upsert_segments(translation, completed)
                                })?;
                                done_counter.fetch_add(translated_count, Ordering::Relaxed);
                                self.emit_translation_progress(app, job_id, "正在翻译")
                            },
                        ),
                    )
                    .await
                    .unwrap_or_else(|_| {
                        let _io = io_lock.lock().unwrap_or_else(|error| error.into_inner());
                        self.update_translation(|translation| {
                            let unfinished = timeout_segments.iter().filter(|source| !translation.segments.iter().any(|saved|
                                saved.segment_uid == source.uid && matches!(saved.status, TranslatedSegmentStatus::Translated | TranslatedSegmentStatus::Skipped)))
                                .map(|source| failed_segment(source, "本段翻译超时，请重试；其他段落继续处理")).collect::<Vec<_>>();
                            upsert_segments(translation, unfinished);
                        }).map(|_| ())
                    });
                    if let Err(error) = outcome {
                        record_fatal(&fatal_error, error);
                        return;
                    }
                }

                for segment in list_segments {
                    let list_client = self.client.clone().with_progress(self.live_progress_sink(
                        app,
                        job_id,
                        "正在翻译".to_string(),
                        &done_counter,
                    ));
                    let outcome = timeout(
                        TRANSLATION_BATCH_TIMEOUT,
                        self.translate_list_segment(&list_client, &entry.title, &context, &segment),
                    )
                    .await
                    .unwrap_or_else(|_| Err("翻译模型请求超时，请重试失败项".into()));
                    let io = io_lock.lock().unwrap_or_else(|error| error.into_inner());
                    match outcome {
                        Ok(translated_text) => {
                            if let Err(error) = self.update_translation(|translation| {
                                upsert_segments(
                                    translation,
                                    [translated_segment(&segment, Some(&translated_text))],
                                );
                            }) {
                                record_fatal(&fatal_error, error);
                                return;
                            }
                        }
                        Err(error) => {
                            let reason = format!("列表项翻译失败，已跳过：{error}");
                            if let Err(error) = self.update_translation(|translation| {
                                upsert_segments(translation, [failed_segment(&segment, &reason)]);
                            }) {
                                record_fatal(&fatal_error, error);
                                return;
                            }
                            let _ = self.emit_translation_progress(app, job_id, &reason);
                        }
                    }
                    done_counter.fetch_add(1, Ordering::Relaxed);
                    if let Err(error) = self.emit_translation_progress(app, job_id, "正在翻译")
                    {
                        record_fatal(&fatal_error, error);
                        return;
                    }
                    drop(io);
                }
            })
            .await;

        if let Some(error) = fatal_error
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .take()
        {
            return Err(error);
        }
        if let Some(outcome) = self.pause_if_requested(app, job_id)? {
            return Ok(outcome);
        }

        let final_translation = self.update_translation(|translation| {
            recompute_progress(translation);
            translation.status = completed_translation_status(translation);
            translation.task = None;
            translation.error = (translation.progress.failed > 0).then(|| {
                format!("{} 个片段翻译失败，请重试失败项", translation.progress.failed)
            });
        })?;
        let message = if final_translation.progress.failed > 0 {
            format!(
                "本次翻译已结束：{} 个片段未完成，已有译文已保留，可逐项重试",
                final_translation.progress.failed
            )
        } else if matches!(final_translation.status, TranslationStatus::Partial) {
            "翻译部分完成".to_string()
        } else {
            "翻译完成".to_string()
        };
        let event = {
            job_manager().succeed_with_progress(
                job_id,
                self.completed_count(&final_translation),
                self.task.job_total,
                message,
                translation_payload(&final_translation),
            )
        };
        if let Some(event) = event {
            emit_job_event(app, event);
        }
        Ok(TranslationRunOutcome::Completed)
    }

    async fn translate_list_segment(
        &self,
        client: &TranslationClient,
        entry_title: &str,
        context: &TranslationPaperContext,
        segment: &SourceSegment,
    ) -> Result<String, String> {
        let units = list_translation_units(segment);
        if units.is_empty() {
            let translated = client
                .translate_batch(entry_title, context, std::slice::from_ref(segment))
                .await?;
            return translated
                .get(&segment.uid)
                .filter(|text| !text.trim().is_empty())
                .cloned()
                .ok_or_else(|| format!("模型未返回列表 Block {} 的有效译文", segment.uid));
        }

        let mut translated_items = Vec::with_capacity(units.len());
        for (index, unit) in units.iter().enumerate() {
            let mut item = segment.clone();
            item.uid = SegmentUid::from_string(format!("{}::list-item-{index}", segment.uid));
            item.text = unit.text.clone();
            item.markdown = None;
            let translated = client
                .translate_batch(entry_title, context, std::slice::from_ref(&item))
                .await?;
            let translated_text = translated
                .get(&item.uid)
                .filter(|text| !text.trim().is_empty())
                .ok_or_else(|| format!("模型未返回第 {} 个列表项的有效译文", index + 1))?;
            translated_items.push(format!("{}{}", unit.prefix, translated_text.trim()));
        }
        Ok(translated_items.join("\n"))
    }

    async fn build_context(
        &self,
        client: &LlmClient,
        entry_title: &str,
        segments: &[SourceSegment],
    ) -> Result<(TranslationPaperContext, bool), String> {
        let markdown = trim_to_budget(
            &segments
                .iter()
                .filter(|segment| segment.segment_type != SegmentType::Figure)
                .map(source_text)
                .collect::<Vec<_>>()
                .join("\n\n"),
            translation_budgets(
                client.profile.max_context_length,
                client.profile.max_output_tokens,
            )
            .context,
        );
        let prompt = format!(
            "Paper title: {entry_title}\n\nRead the parsed Markdown below. Identify the paper background, research problem, method/data terms, abbreviations, and translation conventions. Output Chinese summary and terminology pairs.\n\nParsed Markdown:\n{markdown}"
        );
        let text = client
            .generate_text(
                "You prepare context for academic paper translation. Return strict JSON only: {\"summary\":\"...\",\"terminology\":[{\"source\":\"...\",\"target\":\"...\",\"note\":null}]}. Do not translate the full paper.",
                &prompt,
            )
            .await?;
        match parse_json_object::<PaperContextJson>(&text) {
            Ok(parsed) => Ok((TranslationPaperContext {
                summary: parsed.summary.unwrap_or_default().trim().to_string(),
                terminology: normalize_terms(parsed.terminology),
                generated_at: Utc::now(),
            }, true)),
            Err(error) => {
                crate::translation_log::best_effort(
                    &client.profile,
                    crate::translation_log::Stage::ContextValidation,
                    &error,
                    crate::translation_log::response_details(&text),
                );
                // Context is advisory. A malformed summary must not prevent the
                // selected source segments from reaching the translation stage.
                Ok((empty_paper_context(), false))
            }
        }
    }

    /// 构造流式接收的实时进度回调：LLM 仍在生成时按 ~800ms 节流推送
    /// 「label · 已接收 N 字」。payload 为空，避免每次实时事件都重读磁盘。
    fn live_progress_sink<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        job_id: &str,
        label: String,
        done_counter: &Arc<AtomicUsize>,
    ) -> TranslationProgressSink {
        let app = app.clone();
        let job_id = job_id.to_string();
        let done_counter = Arc::clone(done_counter);
        let job_total = self.task.job_total;
        let last_emit = Arc::new(Mutex::new(Instant::now() - LIVE_PROGRESS_INTERVAL));
        Arc::new(move |received: usize| {
            let mut last = last_emit.lock().unwrap_or_else(|error| error.into_inner());
            if last.elapsed() < LIVE_PROGRESS_INTERVAL {
                return;
            }
            *last = Instant::now();
            drop(last);
            let done = done_counter.load(Ordering::Relaxed).min(job_total);
            if let Some(event) = job_manager().progress(
                &job_id,
                done,
                job_total,
                format!("{label} · 已接收 {received} 字"),
                Value::Null,
            ) {
                emit_job_event(&app, event);
            }
        })
    }

    fn update_translation(
        &self,
        update: impl FnOnce(&mut EntryTranslation),
    ) -> Result<EntryTranslation, String> {
        update_translation_value(self.task.root.clone(), self.task.entry_id.clone(), update)
    }

    fn emit_translation_progress<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        job_id: &str,
        message: &str,
    ) -> Result<(), String> {
        let workspace =
            Workspace::open(self.task.root.clone()).map_err(|error| error.to_string())?;
        let translation = workspace
            .read_entry_translation(&self.task.entry_id)
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "translation has not been started".to_string())?;
        let done = self.completed_count(&translation);
        if let Some(event) = job_manager().progress(
            job_id,
            done,
            self.task.job_total,
            message,
            translation_payload(&translation),
        ) {
            emit_job_event(app, event);
        }
        Ok(())
    }

    fn completed_count(&self, translation: &EntryTranslation) -> usize {
        let completed = self
            .task
            .selected_segment_uids
            .as_ref()
            .map(|selected| {
                translation
                    .segments
                    .iter()
                    .filter(|segment| {
                        selected.contains(&segment.segment_uid)
                            && matches!(
                                segment.status,
                                TranslatedSegmentStatus::Translated
                                    | TranslatedSegmentStatus::Skipped
                                    | TranslatedSegmentStatus::Failed
                            )
                    })
                    .count()
            })
            .unwrap_or(translation.progress.translated + translation.progress.skipped + translation.progress.failed);
        completed.min(self.task.job_total)
    }

    fn mark_failed(&self, error: String) -> Result<(), String> {
        let _ = self.update_translation(|translation| {
            translation.task = None;
            recompute_progress(translation);
            let has_completed = translation.progress.translated + translation.progress.skipped > 0;
            translation.status = if has_completed {
                TranslationStatus::Partial
            } else {
                TranslationStatus::Failed
            };
            translation.error = Some(error);
        })?;
        Ok(())
    }

    fn pause_if_requested<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        job_id: &str,
    ) -> Result<Option<TranslationRunOutcome>, String> {
        if !self.task.control.pause_requested() {
            return Ok(None);
        }

        let canceled = self.task.control.reason() == Some(TranslationStop::Cancel);
        let _guard = TRANSLATION_START_LOCK
            .lock()
            .map_err(|error| error.to_string())?;
        let message = if canceled {
            "已取消全文翻译"
        } else {
            "已暂停全文翻译"
        };
        let translation = self.mark_stopped(canceled)?;
        clear_translation_task_control(job_id, &self.task.control);
        let event = if canceled {
            job_manager().cancel(job_id, message, translation_payload(&translation))
        } else {
            job_manager().pause(job_id, translation_payload(&translation))
        };
        if let Some(event) = event {
            emit_job_event(app, event);
        }
        Ok(Some(TranslationRunOutcome::Paused))
    }

    fn mark_stopped(&self, canceled: bool) -> Result<EntryTranslation, String> {
        self.update_translation(|translation| {
            if canceled {
                translation.task = None;
            }
            recompute_progress(translation);
            translation.status = if canceled {
                TranslationStatus::Canceled
            } else {
                TranslationStatus::Paused
            };
            translation.error = None;
        })
    }
}

fn translation_task_controls() -> &'static Mutex<HashMap<String, Arc<TranslationTaskControl>>> {
    TRANSLATION_TASK_CONTROLS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn register_translation_task_control(job_id: &str) -> Arc<TranslationTaskControl> {
    let control = Arc::new(TranslationTaskControl::default());
    if let Ok(mut controls) = translation_task_controls().lock() {
        controls.insert(job_id.to_string(), control.clone());
    }
    control
}

fn get_translation_task_control(job_id: &str) -> Option<Arc<TranslationTaskControl>> {
    translation_task_controls()
        .lock()
        .ok()?
        .get(job_id)
        .cloned()
}

fn clear_translation_task_control(job_id: &str, owner: &Arc<TranslationTaskControl>) {
    if let Ok(mut controls) = translation_task_controls().lock() {
        if controls
            .get(job_id)
            .is_some_and(|control| Arc::ptr_eq(control, owner))
        {
            controls.remove(job_id);
        }
    }
}

/// 流式接收进度回调：参数是累计收到的字符数。由 pipeline 注入，
/// 用于在 LLM 仍在生成时向 job 推送「已接收 N 字」的实时消息。
type TranslationProgressSink = Arc<dyn Fn(usize) + Send + Sync>;

#[derive(Clone)]
struct LlmClient {
    chunk_cache: Option<chunk_cache::ChunkCache>,
    client: Client,
    profile: LlmProfile,
    progress: Option<TranslationProgressSink>,
    rate_limit: Arc<RateLimitGate>,
    scheduler: Arc<scheduler::RequestScheduler>,
    interactive: bool,
    output: Option<TranslationTextSink>,
    activity: Option<TranslationActivitySink>,
}

impl LlmClient {
    fn new(profile: LlmProfile) -> Self {
        Self {
            chunk_cache: None,
            client: Client::new(),
            rate_limit: RateLimitGate::for_profile(&profile),
            profile,
            progress: None,
            scheduler: scheduler::request_scheduler(),
            interactive: false,
            output: None,
            activity: None,
        }
    }

    fn with_progress(mut self, progress: TranslationProgressSink) -> Self {
        self.progress = Some(progress);
        self
    }

    async fn translate_batch(
        &self,
        entry_title: &str,
        context: &TranslationPaperContext,
        batch: &[SourceSegment],
    ) -> Result<HashMap<SegmentUid, String>, String> {
        self.translate_chunked_batch(entry_title, context, batch).await
    }

    async fn translate_raw_batch(
        &self,
        entry_title: &str,
        context: &TranslationPaperContext,
        batch: &[SourceSegment],
    ) -> Result<HashMap<SegmentUid, String>, String> {
        let terminology = context
            .terminology
            .iter()
            .take(40)
            .map(|term| {
                format!(
                    "- {} => {}{}",
                    term.source,
                    term.target,
                    term.note
                        .as_deref()
                        .map(|note| format!(" ({note})"))
                        .unwrap_or_default()
                )
            })
            .collect::<Vec<_>>()
            .join("\n");
        let diagrams_by_segment_uid = batch
            .iter()
            .map(|segment| {
                (
                    segment.uid.clone(),
                    diagrams::DiagramText::prepare(&source_text(segment)),
                )
            })
            .collect::<HashMap<_, _>>();
        let protected_by_segment_uid = batch
            .iter()
            .map(|segment| {
                (
                    segment.uid.clone(),
                    protect_formula_spans(
                        &diagrams_by_segment_uid[&segment.uid].text,
                        matches!(segment.segment_type, SegmentType::Math),
                    ),
                )
            })
            .collect::<HashMap<_, _>>();
        let segments = batch
            .iter()
            .map(|segment| {
                let protected = protected_by_segment_uid
                    .get(&segment.uid)
                    .expect("formula protection prepared for every segment");
                json!({
                    "segment_uid": segment.uid,
                    "type": segment_type_key(segment.segment_type),
                    "content_format": if diagrams_by_segment_uid[&segment.uid].contains_mermaid() { "mermaid" } else { "text" },
                    "page": segment.page_idx + 1,
                    "translation_rules": prompts::rules(segment.segment_type),
                    "source_text": protected.text,
                    "diagram_labels": diagrams_by_segment_uid[&segment.uid].input_labels(),
                })
            })
            .collect::<Vec<_>>();
        let prompt = json!({
            "paper_title": entry_title,
            "paper_context": context.summary,
            "terminology": terminology,
            "segments": segments,
        })
        .to_string();
        let text = self.generate_text(prompts::SYSTEM, &prompt).await?;
        let result = batch_response::restore_batch_translations(
            &text,
            &protected_by_segment_uid,
            &diagrams_by_segment_uid,
        );
        let accepted = result.as_ref().map(|v| v.len()).unwrap_or(0);
        if accepted != batch.len() || result.is_err() {
            let mut details = crate::translation_log::response_details(&text);
            details.expected_segments = Some(batch.len());
            details.accepted_segments = Some(accepted);
            crate::translation_log::best_effort(&self.profile, crate::translation_log::Stage::BatchValidation,
                result.as_ref().err().map(String::as_str).unwrap_or("TEST_INCOMPLETE_TRANSLATION"), details);
        }
        result
    }
}

#[derive(Debug, Deserialize)]
struct PaperContextJson {
    #[serde(default)]
    summary: Option<String>,
    #[serde(default)]
    terminology: Vec<TranslationTermJson>,
}

#[derive(Debug, Deserialize)]
struct TranslationTermJson {
    #[serde(default)]
    source: Option<String>,
    #[serde(default)]
    target: Option<String>,
    #[serde(default)]
    note: Option<String>,
}

fn empty_paper_context() -> TranslationPaperContext {
    TranslationPaperContext {
        summary: String::new(),
        terminology: Vec::new(),
        generated_at: Utc::now(),
    }
}

fn update_translation(
    root: PathBuf,
    entry_id: EntryId,
    update: impl FnOnce(&mut EntryTranslation),
) -> Result<EntryTranslationResponse, String> {
    let translation = update_translation_value(root, entry_id, update)?;
    Ok(EntryTranslationResponse {
        translation: Some(translation),
    })
}

fn update_translation_value(
    root: PathBuf,
    entry_id: EntryId,
    update: impl FnOnce(&mut EntryTranslation),
) -> Result<EntryTranslation, String> {
    let workspace = Workspace::open(root).map_err(|error| error.to_string())?;
    let mut translation = workspace
        .read_entry_translation(&entry_id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "translation has not been started".to_string())?;
    update(&mut translation);
    recompute_progress(&mut translation);
    translation.updated_at = Utc::now();
    workspace
        .write_entry_translation(&entry_id, &translation)
        .map_err(|error| error.to_string())?;
    Ok(translation)
}

fn new_translation(
    entry_id: EntryId,
    source_language: String,
    target_language: String,
    model: Option<String>,
    total: usize,
) -> EntryTranslation {
    let now = Utc::now();
    EntryTranslation {
        task: None,
        schema_version: 1,
        entry_id,
        source_language,
        target_language,
        status: TranslationStatus::Running,
        progress: TranslationProgress {
            total,
            translated: 0,
            skipped: 0,
            failed: 0,
        },
        paper_context: None,
        segments: Vec::new(),
        model,
        error: None,
        created_at: now,
        updated_at: now,
    }
}

fn upsert_segments(
    translation: &mut EntryTranslation,
    segments: impl IntoIterator<Item = TranslatedSegment>,
) {
    for segment in segments {
        if let Some(task) = translation.task.as_mut() {
            task.remaining_segment_uids
                .retain(|uid| uid != &segment.segment_uid);
        }
        if let Some(existing) = translation
            .segments
            .iter_mut()
            .find(|item| item.segment_uid == segment.segment_uid)
        {
            *existing = segment;
        } else {
            translation.segments.push(segment);
        }
    }
}

fn segment_from_patch(patch: TranslatedSegmentPatch) -> TranslatedSegment {
    TranslatedSegment {
        segment_uid: patch.segment_uid,
        page_idx: patch.page_idx,
        segment_type: patch.segment_type,
        source_hash: patch.source_hash,
        source_text: patch.source_text,
        translated_text: patch.translated_text,
        status: patch.status,
        error: patch.error,
        updated_at: Utc::now(),
    }
}

fn record_empty_segments(translation: &mut EntryTranslation, segments: &[SourceSegment]) {
    let mut blanks: HashMap<_, _> = segments.iter()
        .filter(|item| !should_translate_segment(item))
        .map(|item| (&item.uid, item))
        .collect();
    if blanks.is_empty() {
        return;
    }
    // Old tasks may have failed on an image placeholder. Clear that failure,
    // but never replace a previously saved translation when starting another task.
    for existing in &mut translation.segments {
        if let Some(source) = blanks.remove(&existing.segment_uid) {
            if matches!(existing.status, TranslatedSegmentStatus::Failed | TranslatedSegmentStatus::Pending)
                && existing.translated_text.as_deref().is_none_or(|text| text.trim().is_empty())
            {
                *existing = skipped_segment(source);
            }
        }
    }
    translation.segments.extend(segments.iter()
        .filter(|item| blanks.contains_key(&item.uid))
        .map(skipped_segment));
}

fn skipped_segment(segment: &SourceSegment) -> TranslatedSegment {
    TranslatedSegment {
        segment_uid: segment.uid.clone(),
        page_idx: segment.page_idx,
        segment_type: segment.segment_type,
        source_hash: source_hash(&source_text(segment)),
        source_text: source_text(segment),
        translated_text: None,
        status: TranslatedSegmentStatus::Skipped,
        error: None,
        updated_at: Utc::now(),
    }
}

fn translated_segment(
    segment: &SourceSegment,
    translated_text: Option<&String>,
) -> TranslatedSegment {
    let text = translated_text.map(|value| value.trim().to_string());
    let has_text = text.as_ref().is_some_and(|value| !value.is_empty());
    TranslatedSegment {
        segment_uid: segment.uid.clone(),
        page_idx: segment.page_idx,
        segment_type: segment.segment_type,
        source_hash: source_hash(&source_text(segment)),
        source_text: source_text(segment),
        translated_text: has_text.then_some(text.unwrap_or_default()),
        status: if has_text {
            TranslatedSegmentStatus::Translated
        } else {
            TranslatedSegmentStatus::Failed
        },
        error: (!has_text).then(|| "LLM did not return this segment translation".to_string()),
        updated_at: Utc::now(),
    }
}

/// 批次级失败（HTTP 错误、JSON 解析失败等）落到的 segment 记录：保留原始错误，
/// 状态标记 failed，任务继续跑后续批次，由「重试失败」恢复。
fn failed_segment(segment: &SourceSegment, reason: &str) -> TranslatedSegment {
    let mut failed = translated_segment(segment, None);
    failed.error = Some(reason.to_string());
    failed
}

/// Preserve successful responses; after one merged request, retry unresolved members once
/// each. A failed individual request is terminal for that segment, never re-enqueued.
fn retry_individually_or_fail(
    segments: Vec<SourceSegment>,
    reason: &str,
    individual_retry: bool,
    pending: &mut Vec<(Vec<SourceSegment>, bool)>,
    completed: &mut Vec<TranslatedSegment>,
) {
    if individual_retry {
        completed.extend(
            segments
                .iter()
                .map(|segment| failed_segment(segment, reason)),
        );
        return;
    }
    pending.extend(
        segments
            .into_iter()
            .rev()
            .map(|segment| (vec![segment], true)),
    );
}

fn should_retry_individually(error: &str) -> bool {
    // Only malformed/incomplete model output can improve with smaller payloads.
    !is_model_service_failure(error)
}

fn is_model_service_failure(error: &str) -> bool {
    let lower = error.to_ascii_lowercase();
    lower.contains("llm request failed")
        || lower.contains("rate limit")
        || lower.contains("ratelimited")
        || lower.contains("timeout")
        || lower.contains("timed out")
        || lower.contains("stalled")
        || lower.contains("network")
        || lower.contains("connect")
        || error.contains("限流")
        || error.contains("超时")
        || error.contains(response::REASONING_ONLY)
        || error.contains(response::REJECTED)
}

/// 并发批次的闭包里不能用 `?` 上抛，致命错误先记到共享槽位（保留首个错误）。
fn record_fatal(slot: &Arc<Mutex<Option<String>>>, error: String) {
    let mut guard = slot.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if guard.is_none() {
        *guard = Some(error);
    }
}

fn is_reusable_translated_segment(
    segment: &SourceSegment,
    existing: Option<&TranslatedSegment>,
) -> bool {
    existing.is_some_and(|segment_translation| {
        matches!(
            segment_translation.status,
            TranslatedSegmentStatus::Translated
        ) && segment_translation.source_hash == source_hash(&source_text(segment))
            && segment_translation
                .translated_text
                .as_deref()
                .is_some_and(|value| !value.trim().is_empty())
    })
}

fn recompute_progress(translation: &mut EntryTranslation) {
    translation.progress.translated = translation
        .segments
        .iter()
        .filter(|segment| matches!(segment.status, TranslatedSegmentStatus::Translated))
        .count();
    translation.progress.skipped = translation
        .segments
        .iter()
        .filter(|segment| matches!(segment.status, TranslatedSegmentStatus::Skipped))
        .count();
    translation.progress.failed = translation
        .segments
        .iter()
        .filter(|segment| matches!(segment.status, TranslatedSegmentStatus::Failed))
        .count();
}

#[derive(Debug, Eq, PartialEq)]
struct ProtectedFormulaText {
    formulas: Vec<String>,
    text: String,
}

fn protect_formula_spans(text: &str, protect_entire: bool) -> ProtectedFormulaText {
    if protect_entire && !text.is_empty() {
        return ProtectedFormulaText {
            formulas: vec![text.to_string()],
            text: "⟪NEUINK_MATH_0⟫".to_string(),
        };
    }

    let mut formulas = Vec::new();
    let mut protected = String::with_capacity(text.len());
    let mut index = 0usize;
    while index < text.len() {
        let remaining = &text[index..];
        let delimiter = if remaining.starts_with("$$") {
            Some(("$$", "$$"))
        } else if remaining.starts_with("\\[") {
            Some(("\\[", "\\]"))
        } else if remaining.starts_with("\\(") {
            Some(("\\(", "\\)"))
        } else if remaining.starts_with('$') && !text[..index].ends_with('\\') {
            Some(("$", "$"))
        } else {
            None
        };

        if let Some((opening, closing)) = delimiter {
            let content_start = index + opening.len();
            if let Some(relative_end) = text[content_start..].find(closing) {
                let end = content_start + relative_end + closing.len();
                let token = format!("⟪NEUINK_MATH_{}⟫", formulas.len());
                formulas.push(text[index..end].to_string());
                protected.push_str(&token);
                index = end;
                continue;
            }
        }

        let character = remaining
            .chars()
            .next()
            .expect("index remains on a character boundary");
        protected.push(character);
        index += character.len_utf8();
    }

    ProtectedFormulaText {
        formulas,
        text: protected,
    }
}

fn restore_formula_spans(text: &str, formulas: &[String]) -> Result<String, String> {
    let mut restored = text.to_string();
    for (index, formula) in formulas.iter().enumerate() {
        let token = format!("⟪NEUINK_MATH_{index}⟫");
        if restored.matches(&token).count() != 1 {
            return Err(format!(
                "翻译模型改变了公式占位符 {token}，已停止全部任务。"
            ));
        }
        restored = restored.replacen(&token, formula, 1);
    }
    Ok(restored)
}

fn completed_translation_status(translation: &EntryTranslation) -> TranslationStatus {
    let completed = translation.progress.translated + translation.progress.skipped;
    if translation.progress.failed == 0 && completed >= translation.progress.total {
        TranslationStatus::Succeeded
    } else if translation.progress.failed > 0 && translation.progress.translated == 0 {
        TranslationStatus::Failed
    } else {
        TranslationStatus::Partial
    }
}

fn should_translate_segment(segment: &SourceSegment) -> bool {
    has_translation_text(segment.markdown.as_deref().unwrap_or(&segment.text))
}

pub(crate) fn has_translation_text(text: &str) -> bool {
    // PDF extraction can leave invisible formatting or image placeholders in empty blocks.
    let mut rest = text;
    loop {
        rest = rest.trim_start_matches(|c: char| c.is_whitespace() ||
            matches!(c, '\u{200b}'..='\u{200d}' | '\u{2060}' | '\u{feff}'));
        if rest.is_empty() { return false; }
        if let Some(after) = rest.strip_prefix("&nbsp;").or_else(|| rest.strip_prefix("&#160;")) {
            rest = after;
        } else if let Some((_, after)) = rest.strip_prefix("![")
            .and_then(|s| s.split_once(']'))
            .and_then(|(_, s)| s.strip_prefix('('))
            .and_then(|s| s.split_once(')')) {
            rest = after;
        } else if let Some((_, after)) = rest.strip_prefix("<img ").and_then(|s| s.split_once('>')) {
            rest = after;
        } else {
            return true;
        }
    }
}

fn segment_type_key(segment_type: SegmentType) -> &'static str {
    match segment_type {
        SegmentType::Paragraph => "paragraph",
        SegmentType::Heading => "heading",
        SegmentType::Table => "table",
        SegmentType::Math => "math",
        SegmentType::Figure => "figure",
        SegmentType::Code => "code",
        SegmentType::List => "list",
        SegmentType::PageHeader => "page_header",
        SegmentType::PageFooter => "page_footer",
        SegmentType::PageNumber => "page_number",
        SegmentType::AsideText => "aside_text",
        SegmentType::PageFootnote => "page_footnote",
    }
}

fn build_translation_batches(
    segments: Vec<SourceSegment>,
    char_budget: usize,
) -> Vec<Vec<SourceSegment>> {
    let mut batches = Vec::new();
    let mut current = Vec::new();
    let mut current_chars = 0;

    for segment in segments {
        let length = source_text(&segment).chars().count();
        if !current.is_empty()
            && (current.len() >= MAX_BATCH_SEGMENTS || current_chars + length > char_budget)
        {
            batches.push(current);
            current = Vec::new();
            current_chars = 0;
        }
        current.push(segment);
        current_chars += length;
    }

    if !current.is_empty() {
        batches.push(current);
    }
    batches
}

#[derive(Clone, Copy)]
struct TranslationBudgets {
    batch: usize,
    context: usize,
}

fn translation_budgets(
    max_context_length: Option<u32>,
    max_output_tokens: Option<u32>,
) -> TranslationBudgets {
    // 输入侧：token→字符按 ~3 字符/token 估算；输出侧才是批大小的真正约束
    // （译文 + JSON 包裹约占 max_output_tokens 的六成），留四成安全余量防截断。
    let estimated_context_chars = (max_context_length.unwrap_or(128_000) as usize)
        .saturating_mul(3)
        .max(12_000);
    let output_tokens = (max_output_tokens.unwrap_or(8_192)).min(65_536) as usize;
    let output_safe_chars = output_tokens * 6 / 10 * 19 / 10;
    TranslationBudgets {
        batch: (estimated_context_chars / 4)
            .min(output_safe_chars)
            .clamp(2_000, MAX_BATCH_CHAR_BUDGET),
        context: ((estimated_context_chars * 35) / 100).clamp(4_000, MAX_PAPER_CONTEXT_BUDGET),
    }
}

fn request_timeout_for_attempt(attempt: u32) -> Duration {
    LLM_REQUEST_BASE_TIMEOUT + LLM_TIMEOUT_RETRY_STEP * attempt
}

#[derive(Debug, Eq, PartialEq)]
struct ListTranslationUnit {
    prefix: String,
    text: String,
}

#[derive(Debug, Deserialize)]
struct ListItemMetadata {
    text: String,
}

fn list_translation_units(segment: &SourceSegment) -> Vec<ListTranslationUnit> {
    let parsed = split_list_translation_units(&source_text(segment));
    let metadata_items = segment
        .mineru_metadata
        .get("list_item_regions")
        .and_then(|value| serde_json::from_str::<Vec<ListItemMetadata>>(value).ok())
        .unwrap_or_default()
        .into_iter()
        .filter(|item| !item.text.trim().is_empty())
        .collect::<Vec<_>>();

    // MinerU may expose visual list items even when the Markdown has lost its
    // markers.  Prefer that authoritative visual order whenever it disagrees
    // with the textual split, so every highlighted region still gets one call.
    if !metadata_items.is_empty() && metadata_items.len() != parsed.len() {
        return metadata_items
            .into_iter()
            .map(|item| ListTranslationUnit {
                prefix: "- ".to_string(),
                text: item.text,
            })
            .collect();
    }
    parsed
}

/// Splits nested Markdown-style lists into source-order items.  The prefix includes
/// indentation and the original marker so a translated item can be reassembled at
/// exactly the same logical position as its source item.
fn split_list_translation_units(text: &str) -> Vec<ListTranslationUnit> {
    let mut items = Vec::new();
    for line in text.lines() {
        if let Some((prefix, item_text)) = split_list_marker(line) {
            items.push(ListTranslationUnit {
                prefix: format!("{prefix} "),
                text: item_text.to_string(),
            });
        } else if let Some(item) = items.last_mut() {
            let continuation = line.trim();
            if !continuation.is_empty() {
                item.text.push('\n');
                item.text.push_str(continuation);
            }
        }
    }
    items
}

fn split_list_marker(line: &str) -> Option<(&str, &str)> {
    let trimmed_start = line.trim_start();
    let indent_len = line.len() - trimmed_start.len();
    let marker_len = if trimmed_start.starts_with("- ")
        || trimmed_start.starts_with("* ")
        || trimmed_start.starts_with("+ ")
    {
        1
    } else if let Some(closing_index) = trimmed_start
        .strip_prefix('[')
        .and_then(|value| value.find("] ").map(|index| index + 1))
    {
        closing_index + 1
    } else {
        let digits = trimmed_start
            .chars()
            .take_while(|value| value.is_ascii_digit())
            .count();
        if digits > 0
            && matches!(trimmed_start.as_bytes().get(digits), Some(b'.' | b')'))
            && trimmed_start.as_bytes().get(digits + 1) == Some(&b' ')
        {
            digits + 1
        } else {
            return None;
        }
    };
    let prefix_end = indent_len + marker_len;
    Some((&line[..prefix_end], line[prefix_end..].trim_start()))
}

fn source_text(segment: &SourceSegment) -> String {
    segment
        .markdown
        .as_deref()
        .unwrap_or(segment.text.as_str())
        .to_string()
}

fn source_hash(text: &str) -> String {
    let mut hash = 2166136261u32;
    for code_unit in text.encode_utf16() {
        hash ^= u32::from(code_unit);
        hash = hash.wrapping_mul(16777619);
    }
    format!("{hash:08x}")
}

fn trim_to_budget(text: &str, budget: usize) -> String {
    if text.chars().count() <= budget {
        return text.to_string();
    }
    format!(
        "{}\n\n[Truncated]",
        text.chars().take(budget).collect::<String>()
    )
}

fn normalize_terms(terms: Vec<TranslationTermJson>) -> Vec<TranslationTerm> {
    terms
        .into_iter()
        .filter_map(|term| {
            let source = term.source?.trim().to_string();
            let target = term.target?.trim().to_string();
            (!source.is_empty() && !target.is_empty()).then_some(TranslationTerm {
                source,
                target,
                note: term.note.and_then(|note| {
                    let note = note.trim().to_string();
                    (!note.is_empty()).then_some(note)
                }),
            })
        })
        .take(80)
        .collect()
}

fn translation_payload(translation: &EntryTranslation) -> Value {
    json!({ "translation": translation })
}

#[cfg(test)]
#[path = "translation/stop_tests.rs"]
mod stop_tests;

#[cfg(test)]
mod tests {
    use super::{
        completed_translation_status, has_translation_text, is_model_service_failure, list_translation_units,
        parse_json_object, protect_formula_spans,
        request_timeout_for_attempt, restore_formula_spans, retry_individually_or_fail,
        should_retry_individually, should_translate_segment, split_list_translation_units,
        translation_budgets, MAX_PAPER_CONTEXT_BUDGET,
    };
    use std::time::Duration;

    use neuink_domain::{SegmentType, SourceSegment};
    use serde_json::Value;

    #[test]
    fn translation_budgets_follow_the_configured_context_window() {
        let small = translation_budgets(Some(8_192), None);
        let large = translation_budgets(Some(128_000), Some(32_768));

        assert!(small.batch < large.batch);
        assert!(small.context < large.context);
        assert_eq!(large.batch, 37_354);
        assert_eq!(large.context, MAX_PAPER_CONTEXT_BUDGET);
    }

    #[test]
    fn translation_budgets_default_to_a_modern_context_window() {
        let budgets = translation_budgets(None, None);
        // 未配置时按 128k 上下文 / 8k 输出推导，而不是旧版按 8k 上下文的极小批次。
        assert_eq!(budgets.batch, 8_192 * 6 / 10 * 19 / 10);
        assert_eq!(budgets.context, MAX_PAPER_CONTEXT_BUDGET);
    }

    #[test]
    fn translation_budgets_cap_batch_by_output_tokens() {
        // 输出上限才是批大小的真正约束：即使上下文巨大，小输出仍限制批次。
        let budgets = translation_budgets(Some(1_000_000), Some(4_096));
        assert_eq!(budgets.batch, 4_096 * 6 / 10 * 19 / 10);
    }

    #[test]
    fn request_timeout_escalates_by_sixty_seconds_per_retry() {
        assert_eq!(request_timeout_for_attempt(0), Duration::from_secs(120));
        assert_eq!(request_timeout_for_attempt(1), Duration::from_secs(180));
        assert_eq!(request_timeout_for_attempt(2), Duration::from_secs(240));
    }

    #[test]
    fn failed_merged_batch_retries_each_unresolved_segment_once() {
        let segments = (0..4)
            .map(|index| {
                SourceSegment::new(SegmentType::Paragraph, index, None, format!("text {index}"))
            })
            .collect::<Vec<_>>();
        let mut pending = Vec::new();
        let mut completed = Vec::new();
        retry_individually_or_fail(
            segments,
            "invalid JSON",
            false,
            &mut pending,
            &mut completed,
        );
        assert_eq!(pending.len(), 4);
        assert!(pending
            .iter()
            .all(|(batch, individual)| batch.len() == 1 && *individual));
        assert!(completed.is_empty());
        let (first, individual) = pending.pop().unwrap();
        assert_eq!(first[0].page_idx, 0);
        retry_individually_or_fail(
            first,
            "invalid JSON",
            individual,
            &mut pending,
            &mut completed,
        );
        assert_eq!(pending.len(), 3);
        assert_eq!(completed.len(), 1);
        assert!(matches!(
            completed[0].status,
            neuink_workspace::TranslatedSegmentStatus::Failed
        ));
        // Recovery is awaited one member at a time, in original source order;
        // a failure is recorded without preventing the following members.
        for expected_page in 1..4 {
            let (batch, individual) = pending.pop().unwrap();
            assert!(individual);
            assert_eq!(batch.len(), 1);
            assert_eq!(batch[0].page_idx, expected_page);
        }
        assert!(pending.is_empty());
    }

    #[test]
    fn provider_configuration_errors_do_not_multiply_requests() {
        assert!(!should_retry_individually(
            "LLM request failed (403 Forbidden): denied"
        ));
        assert!(!should_retry_individually("rate limit exceeded"));
        assert!(should_retry_individually("EOF while parsing a list"));
        assert!(should_retry_individually(
            "LLM response did not contain message content"
        ));
        assert!(is_model_service_failure("LLM response body timed out after 120 seconds."));
        assert!(!should_retry_individually("LLM stream stalled after 120 seconds"));
        assert!(!should_retry_individually("LLM request failed (503 Service Unavailable)"));
        assert!(!should_retry_individually("翻译服务仍在限流，请稍后重试"));
        assert!(!should_retry_individually(super::response::REASONING_ONLY));
    }

    #[test]
    fn no_successful_translation_with_failed_segments_is_a_failed_task() {
        let mut translation = super::new_translation(
            neuink_domain::EntryId::new(), "en".into(), "zh-CN".into(), None, 2,
        );
        translation.progress.failed = 2;
        assert!(matches!(
            completed_translation_status(&translation),
            neuink_workspace::TranslationStatus::Failed
        ));
        translation.progress.translated = 1;
        assert!(matches!(
            completed_translation_status(&translation),
            neuink_workspace::TranslationStatus::Partial
        ));
    }

    #[test]
    fn repairs_invalid_backslash_escapes_in_llm_json() {
        let parsed: Value =
            parse_json_object(r#"{"segments":[{"translated_text":"keep \\[x\\] and \\_"}]}"#)
                .expect("invalid LaTex escapes should be repaired");
        assert_eq!(
            parsed["segments"][0]["translated_text"],
            "keep \\[x\\] and \\_"
        );
    }

    #[test]
    fn protects_and_restores_inline_and_display_formulas_exactly() {
        let source = "Loss $L_i = x_i^2$ is defined by:\n$$\\sum_i x_i$$\nDone.";
        let protected = protect_formula_spans(source, false);

        assert_eq!(
            protected.text,
            "Loss ⟪NEUINK_MATH_0⟫ is defined by:\n⟪NEUINK_MATH_1⟫\nDone."
        );
        assert_eq!(
            restore_formula_spans(
                "损失 ⟪NEUINK_MATH_0⟫ 定义为：\n⟪NEUINK_MATH_1⟫\n完成。",
                &protected.formulas,
            )
            .expect("formula tokens should restore"),
            "损失 $L_i = x_i^2$ 定义为：\n$$\\sum_i x_i$$\n完成。"
        );
    }

    #[test]
    fn rejects_changed_or_duplicated_formula_tokens() {
        let formulas = vec!["$x_i$".to_string()];
        assert!(restore_formula_spans("没有公式占位符", &formulas).is_err());
        assert!(restore_formula_spans("⟪NEUINK_MATH_0⟫ 和 ⟪NEUINK_MATH_0⟫", &formulas,).is_err());
    }

    #[test]
    fn blank_progress_is_idempotent_and_preserves_previously_saved_translations() {
        use super::TranslatedSegmentStatus;
        let mut translation = super::new_translation(
            neuink_domain::EntryId::new(), "en".into(), "zh-CN".into(), None, 3,
        );
        let sources = ["![](a.png)", " ", "&nbsp;"].map(|text|
            SourceSegment::new(SegmentType::Paragraph, 0, None, text.to_owned()));
        let mut saved = super::skipped_segment(&sources[0]);
        saved.status = TranslatedSegmentStatus::Translated;
        saved.translated_text = Some("已有译文".into());
        let mut failed = super::skipped_segment(&sources[1]);
        failed.status = TranslatedSegmentStatus::Failed;
        translation.segments = vec![saved, failed];
        for _ in 0..2 {
            super::record_empty_segments(&mut translation, &sources);
            super::recompute_progress(&mut translation);
            assert_eq!(translation.segments.len(), 3);
            assert_eq!(translation.segments[0].translated_text.as_deref(), Some("已有译文"));
            assert_eq!(translation.progress.skipped, 2);
            assert!(matches!(completed_translation_status(&translation),
                neuink_workspace::TranslationStatus::Succeeded));
        }
    }

    #[test]
    fn skips_empty_and_image_only_sources_but_keeps_captions() {
        for value in ["", "  \t\n", "\u{a0}\u{200b}\u{feff}", "&#160; &nbsp;",
            "![figure](images/a.png)\n![](b.png)", "<img src='a.png'>"] {
            assert!(!has_translation_text(value), "{value:?}");
        }
        for value in ["x", "图", "![figure](a.png) Fig. 1", "β = 1"] {
            assert!(has_translation_text(value));
        }
    }

    #[test]
    fn allows_translation_of_original_display_segments() {
        let segment_types = [
            SegmentType::Paragraph,
            SegmentType::Heading,
            SegmentType::Table,
            SegmentType::Math,
            SegmentType::Figure,
            SegmentType::Code,
            SegmentType::List,
            SegmentType::PageHeader,
            SegmentType::PageFooter,
            SegmentType::PageNumber,
            SegmentType::AsideText,
            SegmentType::PageFootnote,
        ];

        for segment_type in segment_types {
            let segment = SourceSegment::new(segment_type, 0, None, "English source".to_string());
            assert_eq!(should_translate_segment(&segment), true, "{segment_type:?}");
        }
    }

    #[test]
    fn splits_nested_list_items_in_source_order_and_preserves_markers() {
        let items = split_list_translation_units(
            "- First item\n  continuation\n  - Nested item\n2. Second item",
        );

        assert_eq!(
            items,
            vec![
                super::ListTranslationUnit {
                    prefix: "- ".to_string(),
                    text: "First item\ncontinuation".to_string(),
                },
                super::ListTranslationUnit {
                    prefix: "  - ".to_string(),
                    text: "Nested item".to_string(),
                },
                super::ListTranslationUnit {
                    prefix: "2. ".to_string(),
                    text: "Second item".to_string(),
                },
            ]
        );
    }

    #[test]
    fn uses_visual_list_items_when_markers_are_missing_from_markdown() {
        let mut segment =
            SourceSegment::new(SegmentType::List, 0, None, "first\nsecond".to_string());
        segment.mineru_metadata.insert(
            "list_item_regions".to_string(),
            r#"[{"bbox":[0,0,1,1],"text":"first"},{"bbox":[0,2,1,3],"text":"second"}]"#.to_string(),
        );

        assert_eq!(
            list_translation_units(&segment),
            vec![
                super::ListTranslationUnit {
                    prefix: "- ".to_string(),
                    text: "first".to_string()
                },
                super::ListTranslationUnit {
                    prefix: "- ".to_string(),
                    text: "second".to_string()
                },
            ]
        );
    }
}

fn emit_started<R: Runtime>(app: &AppHandle<R>, job_id: &str, message: &str) {
    if let Some(event) = job_manager().start(job_id, message) {
        emit_job_event(app, event);
    }
}

fn default_source_language() -> String {
    "en".to_string()
}

fn default_target_language() -> String {
    "zh-CN".to_string()
}
