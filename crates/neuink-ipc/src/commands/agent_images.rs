use std::path::PathBuf;

use base64::Engine as _;
use neuink_workspace::{
    agent_image_store::{
        ingest_bytes, ingest_path, list_conversation_images, read_original, read_preview,
        read_view, update_summary, AgentImageMeta,
    },
    Workspace,
};
use serde::{Deserialize, Serialize};

use crate::services::segment_visual::{
    parse_segment_image_id, read_segment_visual_view, SegmentImageSourceMeta,
};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IngestAgentImageBytesRequest {
    pub root: PathBuf,
    pub conversation_id: String,
    pub base64_data: String,
    #[serde(default)]
    pub file_name: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IngestAgentImagePathRequest {
    pub root: PathBuf,
    pub conversation_id: String,
    pub source_path: PathBuf,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadAgentImagePreviewRequest {
    pub root: PathBuf,
    pub conversation_id: String,
    pub image_id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentImagePreviewResponse {
    pub image_id: String,
    pub base64_data: String,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadAgentImageOriginalRequest {
    pub root: PathBuf,
    pub conversation_id: String,
    pub image_id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentImageOriginalResponse {
    pub image_id: String,
    pub base64_data: String,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    pub byte_size: usize,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadAgentImageViewRequest {
    pub root: PathBuf,
    #[serde(default)]
    pub conversation_id: Option<String>,
    pub image_id: String,
    #[serde(default)]
    pub region: Option<[u32; 4]>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentImageViewResponse {
    pub image_id: String,
    pub mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub region: Option<[u32; 4]>,
    pub base64_data: String,
    pub mime_type: String,
    pub source_width: u32,
    pub source_height: u32,
    pub output_width: u32,
    pub output_height: u32,
    pub byte_size: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<SegmentImageSourceMeta>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAgentImageSummaryRequest {
    pub root: PathBuf,
    pub image_id: String,
    pub status: String,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetAgentImagesMetaRequest {
    pub root: PathBuf,
    pub conversation_id: String,
}

#[tauri::command]
pub fn ingest_agent_image_bytes(
    request: IngestAgentImageBytesRequest,
) -> Result<AgentImageMeta, String> {
    Workspace::open(&request.root).map_err(|e| e.to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(request.base64_data.trim())
        .map_err(|_| "图片数据 Base64 解码失败".to_string())?;
    ingest_bytes(
        &request.root,
        &request.conversation_id,
        &bytes,
        request.file_name.as_deref(),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ingest_agent_image_path(
    request: IngestAgentImagePathRequest,
) -> Result<AgentImageMeta, String> {
    Workspace::open(&request.root).map_err(|e| e.to_string())?;
    ingest_path(&request.root, &request.conversation_id, &request.source_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_agent_image_preview(
    request: ReadAgentImagePreviewRequest,
) -> Result<AgentImagePreviewResponse, String> {
    Workspace::open(&request.root).map_err(|e| e.to_string())?;
    let preview = read_preview(&request.root, &request.conversation_id, &request.image_id)
        .map_err(|e| e.to_string())?;
    Ok(AgentImagePreviewResponse {
        image_id: preview.image_id,
        base64_data: base64::engine::general_purpose::STANDARD.encode(&preview.bytes),
        mime_type: preview.mime_type,
        width: preview.width,
        height: preview.height,
    })
}

#[tauri::command]
pub fn read_agent_image_original(
    request: ReadAgentImageOriginalRequest,
) -> Result<AgentImageOriginalResponse, String> {
    Workspace::open(&request.root).map_err(|e| e.to_string())?;
    let original = read_original(&request.root, &request.conversation_id, &request.image_id)
        .map_err(|e| e.to_string())?;
    let byte_size = original.bytes.len();
    Ok(AgentImageOriginalResponse {
        image_id: original.image_id,
        base64_data: base64::engine::general_purpose::STANDARD.encode(&original.bytes),
        mime_type: original.mime_type,
        width: original.width,
        height: original.height,
        byte_size,
    })
}

#[tauri::command]
pub fn read_agent_image_view(
    request: ReadAgentImageViewRequest,
) -> Result<AgentImageViewResponse, String> {
    let workspace = Workspace::open(&request.root).map_err(|e| e.to_string())?;
    if let Some((entry_id, segment_uid)) = parse_segment_image_id(&request.image_id) {
        let rendered =
            read_segment_visual_view(&workspace, &entry_id, &segment_uid, request.region)?;
        let byte_size = rendered.view.bytes.len();
        return Ok(AgentImageViewResponse {
            image_id: rendered.image_id,
            mode: rendered.mode.to_string(),
            region: rendered.region,
            base64_data: base64::engine::general_purpose::STANDARD.encode(&rendered.view.bytes),
            mime_type: rendered.view.mime_type.to_string(),
            source_width: rendered.view.source_width,
            source_height: rendered.view.source_height,
            output_width: rendered.view.output_width,
            output_height: rendered.view.output_height,
            byte_size,
            source: Some(rendered.source),
        });
    }
    let conversation_id = request
        .conversation_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "缺少会话标识，无法读取会话图片。".to_string())?;
    let view = read_view(
        &request.root,
        conversation_id,
        &request.image_id,
        request.region,
    )
    .map_err(|e| e.to_string())?;
    let byte_size = view.bytes.len();
    Ok(AgentImageViewResponse {
        image_id: view.image_id,
        mode: view.mode.to_string(),
        region: view.region,
        base64_data: base64::engine::general_purpose::STANDARD.encode(&view.bytes),
        mime_type: view.mime_type.to_string(),
        source_width: view.source_width,
        source_height: view.source_height,
        output_width: view.output_width,
        output_height: view.output_height,
        byte_size,
        source: None,
    })
}

#[tauri::command]
pub fn update_agent_image_summary(
    request: UpdateAgentImageSummaryRequest,
) -> Result<AgentImageMeta, String> {
    Workspace::open(&request.root).map_err(|e| e.to_string())?;
    update_summary(
        &request.root,
        &request.image_id,
        &request.status,
        request.text,
        request.model,
        request.error,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_agent_images_meta(
    request: GetAgentImagesMetaRequest,
) -> Result<Vec<AgentImageMeta>, String> {
    Workspace::open(&request.root).map_err(|e| e.to_string())?;
    list_conversation_images(&request.root, &request.conversation_id).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use neuink_domain::EntryId;
    use std::io::Cursor;

    fn sample_png_bytes() -> Vec<u8> {
        let img = image::RgbImage::from_pixel(64, 48, image::Rgb([12, 120, 220]));
        let mut cursor = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut cursor, image::ImageFormat::Png)
            .expect("encode png");
        cursor.into_inner()
    }

    #[test]
    fn ipc_roundtrip_ingest_preview_view_summary_and_meta() {
        let dir = std::env::temp_dir().join(format!("neuink-ipc-img-{}", EntryId::new()));
        Workspace::create(&dir).expect("create workspace");
        let b64 = base64::engine::general_purpose::STANDARD.encode(sample_png_bytes());

        let meta = ingest_agent_image_bytes(IngestAgentImageBytesRequest {
            root: dir.clone(),
            conversation_id: "conv_ipc_1".into(),
            base64_data: b64.clone(),
            file_name: Some("diagram.png".into()),
        })
        .expect("ingest");
        assert_eq!(meta.width, 64);
        assert_eq!(meta.height, 48);

        let preview = read_agent_image_preview(ReadAgentImagePreviewRequest {
            root: dir.clone(),
            conversation_id: "conv_ipc_1".into(),
            image_id: meta.image_id.clone(),
        })
        .expect("preview");
        assert_eq!(preview.mime_type, "image/jpeg");
        assert!(!preview.base64_data.is_empty());

        let original = read_agent_image_original(ReadAgentImageOriginalRequest {
            root: dir.clone(),
            conversation_id: "conv_ipc_1".into(),
            image_id: meta.image_id.clone(),
        })
        .expect("original");
        assert_eq!(original.mime_type, "image/png");
        assert_eq!(original.width, 64);
        assert_eq!(original.height, 48);
        assert_eq!(original.base64_data, b64);

        let view = read_agent_image_view(ReadAgentImageViewRequest {
            root: dir.clone(),
            conversation_id: Some("conv_ipc_1".into()),
            image_id: meta.image_id.clone(),
            region: Some([0, 0, 500, 500]),
        })
        .expect("view");
        assert_eq!(view.mode, "region");
        assert_eq!(view.output_width, 32);
        assert_eq!(view.output_height, 24);
        assert!(view.source.is_none());

        let updated = update_agent_image_summary(UpdateAgentImageSummaryRequest {
            root: dir.clone(),
            image_id: meta.image_id.clone(),
            status: "ready".into(),
            text: Some("蓝色测试图，全图纯色".into()),
            model: Some("vision-test".into()),
            error: None,
        })
        .expect("summary");
        assert_eq!(
            updated.summary.as_ref().and_then(|s| s.text.as_deref()),
            Some("蓝色测试图，全图纯色")
        );

        let list = get_agent_images_meta(GetAgentImagesMetaRequest {
            root: dir.clone(),
            conversation_id: "conv_ipc_1".into(),
        })
        .expect("list");
        assert_eq!(list.len(), 1);

        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn read_agent_image_view_dispatches_segment_handles_without_conversation_id() {
        use neuink_domain::{SegmentType, SourceSegment};
        use std::io::Write;
        use zip::{write::SimpleFileOptions, ZipWriter};

        let dir = tempfile::tempdir().expect("tempdir");
        let workspace = Workspace::create(dir.path()).expect("workspace");
        let entry = workspace.create_entry("Paper With Figure").expect("entry");
        let mut zip_writer = ZipWriter::new(Cursor::new(Vec::new()));
        zip_writer
            .start_file("images/fig1.png", SimpleFileOptions::default())
            .expect("zip start");
        zip_writer.write_all(&sample_png_bytes()).expect("zip write");
        let zip_bytes = zip_writer.finish().expect("zip finish").into_inner();
        workspace
            .write_mineru_output_zip(&entry.id, &zip_bytes)
            .expect("zip");

        let figure = SourceSegment::new(
            SegmentType::Figure,
            1,
            Some([100.0, 100.0, 800.0, 500.0]),
            "Figure 1 caption".to_string(),
        )
        .with_asset_path(Some("images/fig1.png".to_string()));
        let fig_uid = figure.uid.clone();
        workspace
            .write_segments(&entry.id, &[figure])
            .expect("segments");

        let image_id = format!("seg:{}:{}", entry.id, fig_uid);
        let view = read_agent_image_view(ReadAgentImageViewRequest {
            root: dir.path().to_path_buf(),
            conversation_id: None,
            image_id: image_id.clone(),
            region: None,
        })
        .expect("segment view");

        assert_eq!(view.image_id, image_id);
        assert_eq!(view.mode, "full");
        assert_eq!(view.source_width, 64);
        assert_eq!(view.source_height, 48);
        let source = view.source.expect("source metadata");
        assert_eq!(source.entry_id, entry.id.as_str());
        assert_eq!(source.entry_title, "Paper With Figure");
        assert_eq!(source.segment_uid, fig_uid.as_str());
        assert_eq!(source.page_idx, 1);
        assert_eq!(source.quote, "Figure 1 caption");
    }
}
