use neuink_domain::{PdfParseStatus, SegmentType};
use neuink_parser::OFFICIAL_MINERU_ENDPOINT;
use neuink_parser::{OfficialMineru, ParseTaskState, ParsedPdf};
use serde_json::{json, Value};
use std::time::Duration;

const SAMPLE: &[u8] = include_bytes!("reading-study.pdf");
static TEST: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn credential() -> Result<keyring::Entry, String> {
    keyring::Entry::new("com.neuink.workspace", "mineru-official")
        .map_err(|_| "无法访问系统凭据库".into())
}

pub(crate) fn token() -> Result<String, String> {
    credential()?
        .get_password()
        .map_err(|_| "请先在 PDF 解析设置中验证 MinerU 官方 Token".into())
}

pub(super) fn configured() -> Result<Value, String> {
    match credential()?.get_password() {
        Ok(key) => Ok(json!(!key.trim().is_empty())),
        Err(keyring::Error::NoEntry) => Ok(json!(false)),
        Err(_) => Err("无法读取 MinerU 官方凭据状态".into()),
    }
}

pub(super) fn forget() -> Result<Value, String> {
    match credential()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(json!(false)),
        Err(_) => Err("未能清除 MinerU 官方凭据".into()),
    }
}

pub(crate) async fn provider() -> Result<OfficialMineru, String> {
    let key = tauri::async_runtime::spawn_blocking(token)
        .await
        .map_err(|_| "读取 MinerU 凭据中断")??;
    OfficialMineru::new(&key).map_err(|e| e.to_string())
}

pub(super) async fn verify_and_save(key: String) -> Result<Value, String> {
    let _guard = TEST
        .try_lock()
        .map_err(|_| "正在测试 MinerU，请勿重复提交")?;
    let key = key.trim();
    let key = key.strip_prefix("Bearer ").unwrap_or(key).trim().to_owned();
    let stats = tokio::time::timeout(Duration::from_secs(600), verify(&key))
        .await
        .map_err(|_| "MinerU 测试超时，任务可能仍在排队，未更改连接")??;
    tauri::async_runtime::spawn_blocking(move || {
        credential()?
            .set_password(&key)
            .map_err(|_| "解析成功，但未能保存到系统凭据库".to_string())
    })
    .await
    .map_err(|_| "保存凭据中断")??;
    Ok(stats)
}

// This endpoint deliberately accepts no path or PDF bytes from the WebView.
async fn verify(key: &str) -> Result<Value, String> {
    let client = OfficialMineru::new(key).map_err(|e| e.to_string())?;
    let batch = client
        .submit(SAMPLE.to_vec())
        .await
        .map_err(|e| e.to_string())?;
    loop {
        tokio::time::sleep(Duration::from_secs(4)).await;
        let (task, result) = client
            .poll(&batch.task_id)
            .await
            .map_err(|e| e.to_string())?;
        if let Some(result) = result {
            return tauri::async_runtime::spawn_blocking(move || check_sample(result))
                .await
                .map_err(|_| "验证 MinerU 结果包时中断")?;
        }
        if task.state == ParseTaskState::Failed {
            return Err("MinerU 未能解析测试文档，原配置已保留".into());
        }
    }
}

fn check_sample(result: ParsedPdf) -> Result<Value, String> {
    let segments = &result.document.segments;
    let zip = result.zip_bytes.ok_or("测试结果缺少 ZIP")?;
    let tmp = tempfile::tempdir().map_err(|_| "无法创建临时测试目录")?;
    let ws = neuink_workspace::Workspace::create(tmp.path()).map_err(|_| "无法建立临时测试库")?;
    let id = ws
        .create_entry("MinerU synthetic PDF")
        .map_err(|_| "无法创建测试条目")?
        .id;
    ws.import_pdf_bytes(&id, "paper.pdf", SAMPLE)
        .map_err(|_| "测试样稿导入失败")?;
    ws.enqueue_pdf_parse(&id)
        .and_then(|_| ws.claim_next_pdf_parse())
        .map_err(|_| "测试任务入队失败")?;
    for state in [PdfParseStatus::Uploaded, PdfParseStatus::Parsing] {
        ws.set_pdf_parse_state_with_task(
            &id,
            state,
            None,
            Some("sample".into()),
            Some(OFFICIAL_MINERU_ENDPOINT.into()),
        )
        .map_err(|_| "测试队列状态更新失败")?;
    }
    ws.apply_account_parse_result(&id, "sample", OFFICIAL_MINERU_ENDPOINT, &zip, segments)
        .map_err(|_| "测试结果包无法导入")?;
    let layout = ws
        .read_mineru_middle_json(&id)
        .map_err(|_| "解析结果的版面文件无法读取")?
        .ok_or("解析结果缺少版面文件")?;
    if layout
        .get("pdf_info")
        .and_then(Value::as_array)
        .map(Vec::len)
        != Some(2)
        || !(0..2).all(|i| {
            segments
                .iter()
                .any(|s| s.page_idx == i && s.bbox.is_some() && !s.text.is_empty())
        })
    {
        return Err("测试文档未能还原两页正文及坐标".into());
    }
    if !segments
        .iter()
        .any(|s| s.page_idx == 0 && s.segment_type == SegmentType::Table && s.bbox.is_some())
    {
        return Err("测试文档的表格未能还原".into());
    }
    let output = ws.layout().entry_mineru_output_dir(&id);
    if !segments.iter().any(|s| {
        s.page_idx == 1
            && s.segment_type == SegmentType::Figure
            && s.bbox.is_some()
            && s.asset_path.as_ref().is_some_and(|p| {
                p.starts_with("images/") && !p.contains("..") && output.join(p).is_file()
            })
    }) {
        return Err("测试文档的图片未能还原".into());
    }
    let saved = ws.read_segments(&id).map_err(|_| "测试片段回读失败")?;
    if saved.len() != segments.len() {
        return Err("测试片段回读不完整".into());
    }
    Ok(json!({"pages":2,"segments":segments.len()}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn official_sample_survives_queue_commit_and_readback() {
        use std::io::{Cursor, Write};
        use zip::{write::SimpleFileOptions, ZipWriter};
        let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
        let opts = SimpleFileOptions::default();
        archive.start_file("layout.json", opts).unwrap();
        archive
            .write_all(br#"{"pdf_info":[{"page_idx":0},{"page_idx":1}]}"#)
            .unwrap();
        archive.start_file("paper_content_list.json", opts).unwrap();
        archive.write_all(br#"[
            {"page_idx":0,"type":"text","text":"Measuring","bbox":[3,4,55,66]},
            {"page_idx":0,"type":"table","table_body":"<table><tr><td>120</td></tr></table>","bbox":[4,95,66,120]},
            {"page_idx":1,"type":"text","text":"Comparing","bbox":[3,4,55,66]},
            {"page_idx":1,"type":"image","img_path":"images/chart.jpg","bbox":[4,96,66,124]}
        ]"#).unwrap();
        archive.start_file("images/chart.jpg", opts).unwrap();
        archive.write_all(b"chart").unwrap();
        let bytes = archive.finish().unwrap().into_inner();
        let document = neuink_parser::normalize_mineru_zip(&bytes).unwrap();
        let stats = check_sample(ParsedPdf {
            document,
            zip_bytes: Some(bytes),
        })
        .unwrap();
        assert_eq!(stats["pages"], 2);
        assert_eq!(stats["segments"], 4);
    }

    #[tokio::test]
    #[ignore = "Requires MINERU_API_TOKEN and sends only the bundled two-page synthetic PDF"]
    async fn official_live_pdf_round_trip() {
        let key = std::env::var("MINERU_API_TOKEN").expect("MINERU_API_TOKEN required");
        let stats = tokio::time::timeout(Duration::from_secs(600), verify(&key))
            .await
            .expect("MinerU timeout")
            .expect("MinerU sample verification");
        println!("MinerU synthetic verification: {stats}");
    }
}
