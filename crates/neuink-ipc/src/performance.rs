use std::{fs, io::Write, path::Path};
use tauri::Manager;
use tokio::sync::Semaphore;

// Keep reads from exhausting the blocking pool. Serializing mutations also
// avoids letting back-to-back editor saves race on different blocking threads.
static READS: Semaphore = Semaphore::const_new(3);
static WRITES: Semaphore = Semaphore::const_new(1);
static LOG: Semaphore = Semaphore::const_new(1);
pub(crate) struct Interrupted;

impl From<Interrupted> for String {
    fn from(_: Interrupted) -> Self {
        "后台任务被中断，请重试。".into()
    }
}

async fn run<T: Send + 'static, E: From<Interrupted> + Send + 'static>(
    gate: &'static Semaphore,
    task: impl FnOnce() -> Result<T, E> + Send + 'static,
) -> Result<T, E> {
    let permit = gate.acquire().await.map_err(|_| Interrupted)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        task()
    })
    .await
    .map_err(|_| Interrupted)?
}

pub(crate) async fn read<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    run(&READS, task).await
}

pub(crate) async fn write<T: Send + 'static, E: From<Interrupted> + Send + 'static>(
    task: impl FnOnce() -> Result<T, E> + Send + 'static,
) -> Result<T, E> {
    run(&WRITES, task).await
}

#[derive(serde::Deserialize, serde::Serialize)]
pub(crate) struct Sample {
    at: u64,
    op: String,
    ms: f64,
    value: u64,
    ok: bool,
}

fn append(dir: &Path, samples: &[Sample], limit: u64) -> std::io::Result<()> {
    let mut batch = Vec::new();
    for row in samples {
        if row.op.len() > 64
            || !row
                .op
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b"._-0123456789".contains(&b))
        {
            continue;
        }
        serde_json::to_writer(&mut batch, row)?;
        batch.push(b'\n');
    }
    fs::create_dir_all(dir)?;
    let path = dir.join("performance.jsonl");
    if fs::metadata(&path).is_ok_and(|m| m.len() + batch.len() as u64 > limit) {
        fs::rename(&path, dir.join("performance.previous.jsonl"))?;
    }
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?
        .write_all(&batch)
}

#[tauri::command]
pub(crate) async fn record_performance<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    samples: Vec<Sample>,
) -> Result<(), String> {
    if samples.len() > 512 {
        return Err("batch too large".into());
    }
    let dir = crate::storage::portable(&app)
        .map(|p| p.data().join("logs"))
        .or_else(|| app.path().app_log_dir().ok())
        .ok_or("missing log directory")?;
    run(&LOG, move || {
        append(&dir, &samples, 4 * 1024 * 1024).map_err(|e| e.to_string())
    })
    .await
}

#[test]
fn performance_rotates_and_excludes_free_text() {
    let dir = tempfile::tempdir().unwrap();
    let rows = ["pdf.load", "private note"].map(|op| Sample {
        at: 1,
        op: op.into(),
        ms: 1.5,
        value: 0,
        ok: true,
    });
    for _ in 0..3 {
        append(dir.path(), &rows, 1).unwrap();
    }
    for file in ["performance.jsonl", "performance.previous.jsonl"] {
        let data = fs::read_to_string(dir.path().join(file)).unwrap();
        assert_eq!(data.lines().count(), 1);
        assert!(data.contains("pdf.load"));
    }
}
