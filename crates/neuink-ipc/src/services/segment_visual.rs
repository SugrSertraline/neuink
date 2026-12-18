use std::fs;
use std::path::{Component, Path, PathBuf};

use neuink_domain::{EntryId, EntryMeta, SegmentType, SegmentUid, SourceSegment};
use neuink_workspace::{
    agent_image_processing::{render_view_from_bitmap, RenderedImageView},
    entry_assets::MAX_ASSET_FILE_BYTES,
    Workspace, WorkspaceError,
};
use serde::Serialize;

use super::pdf_render as page_render;

pub const SEGMENT_IMAGE_PREFIX: &str = "seg:";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentImageSourceMeta {
    pub entry_id: String,
    pub entry_title: String,
    pub segment_uid: String,
    pub page_idx: u32,
    pub quote: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum SegmentVisualSource {
    DiskAsset {
        file_path: PathBuf,
    },
    ZipAsset {
        asset_path: String,
    },
    PdfBbox {
        pdf_path: PathBuf,
        page_idx: u32,
        bbox: [f32; 4],
    },
}

#[derive(Clone, Debug)]
pub struct ResolvedSegmentVisual {
    pub entry_id: EntryId,
    pub entry_title: String,
    pub segment_uid: SegmentUid,
    pub visual_segment_uid: SegmentUid,
    pub segment_type: SegmentType,
    pub page_idx: u32,
    pub quote: String,
    /// Ordered candidate visual sources: DiskAsset -> ZipAsset -> PdfBbox.
    pub sources: Vec<SegmentVisualSource>,
}

impl ResolvedSegmentVisual {
    pub fn has_image(&self) -> bool {
        !self.sources.is_empty()
    }

    pub fn image_id(&self) -> Option<String> {
        self.has_image()
            .then(|| format_segment_image_id(&self.entry_id, &self.segment_uid))
    }
}

pub struct RenderedSegmentImageView {
    pub image_id: String,
    pub mode: &'static str,
    pub region: Option<[u32; 4]>,
    pub view: RenderedImageView,
    pub source: SegmentImageSourceMeta,
}

pub fn format_segment_image_id(entry_id: &EntryId, segment_uid: &SegmentUid) -> String {
    format!("{SEGMENT_IMAGE_PREFIX}{entry_id}:{segment_uid}")
}

/// Parses `seg:<entry_id>:<segment_uid>`. Splits only on the first `:` after `seg:` so
/// synthetic segment UIDs (such as `parent:list-item:0`) are preserved intact.
pub fn parse_segment_image_id(image_id: &str) -> Option<(EntryId, SegmentUid)> {
    let rest = image_id.trim().strip_prefix(SEGMENT_IMAGE_PREFIX)?;
    let (entry_raw, segment_raw) = rest.split_once(':')?;
    let entry_raw = entry_raw.trim();
    let segment_raw = segment_raw.trim();
    if entry_raw.is_empty()
        || segment_raw.is_empty()
        || entry_raw.contains('/')
        || entry_raw.contains('\\')
        || entry_raw.contains("..")
    {
        return None;
    }
    Some((
        EntryId::from_string(entry_raw),
        SegmentUid::from_string(segment_raw),
    ))
}

fn normalize_safe_mineru_relative_path(raw: &str) -> Option<String> {
    let mut normalized = raw.trim().replace('\\', "/");
    while let Some(stripped) = normalized.strip_prefix("./") {
        normalized = stripped.to_string();
    }
    if let Some(stripped) = normalized.strip_prefix("mineru-output/") {
        normalized = stripped.to_string();
    }
    if normalized.is_empty()
        || normalized == "images/"
        || normalized == "images"
        || normalized.starts_with('/')
        || normalized
            .as_bytes()
            .get(1)
            .is_some_and(|byte| *byte == b':')
    {
        return None;
    }
    let path = Path::new(&normalized);
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => {
                let text = part.to_str()?;
                if text.is_empty() {
                    continue;
                }
                parts.push(text);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if parts.is_empty() {
        return None;
    }
    let joined = parts.join("/");
    if joined == "images" {
        return None;
    }
    Some(joined)
}

fn valid_asset_path(raw: Option<&str>) -> Option<String> {
    normalize_safe_mineru_relative_path(raw?)
}

fn extract_asset_path_from_text(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // 1. Bare relative path such as `images/ef0829...jpg`
    if !trimmed.contains(char::is_whitespace) {
        if let Some(normalized) = normalize_safe_mineru_relative_path(trimmed) {
            if normalized.starts_with("images/") && has_image_extension(&normalized) {
                return Some(normalized);
            }
        }
    }
    // 2. Markdown image link `![alt](images/ef0829...jpg)`
    let mut rest = trimmed;
    while let Some(open_idx) = rest.find("](") {
        let after = &rest[open_idx + 2..];
        if let Some(close_idx) = after.find(')') {
            let candidate = after[..close_idx].trim().trim_matches('<').trim_matches('>');
            if let Some(normalized) = normalize_safe_mineru_relative_path(candidate) {
                if normalized.starts_with("images/") && has_image_extension(&normalized) {
                    return Some(normalized);
                }
            }
            rest = &after[close_idx + 1..];
        } else {
            break;
        }
    }
    None
}

fn has_image_extension(path: &str) -> bool {
    let ext = Path::new(path)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp")
}

fn segment_asset_path(segment: &SourceSegment) -> Option<String> {
    valid_asset_path(segment.asset_path.as_deref())
        .or_else(|| {
            segment
                .markdown
                .as_deref()
                .and_then(extract_asset_path_from_text)
        })
        .or_else(|| extract_asset_path_from_text(&segment.text))
}

fn valid_bbox(bbox: Option<[f32; 4]>) -> Option<[f32; 4]> {
    let coords = bbox?;
    if coords.iter().any(|value| !value.is_finite()) {
        return None;
    }
    let x0 = coords[0].min(coords[2]).clamp(0.0, 1000.0);
    let y0 = coords[1].min(coords[3]).clamp(0.0, 1000.0);
    let x1 = coords[0].max(coords[2]).clamp(0.0, 1000.0);
    let y1 = coords[1].max(coords[3]).clamp(0.0, 1000.0);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    Some([x0, y0, x1, y1])
}

fn supports_pdf_bbox_fallback(segment_type: SegmentType) -> bool {
    matches!(
        segment_type,
        SegmentType::Figure | SegmentType::Table | SegmentType::Math
    )
}

fn is_caption_or_footnote(segment: &SourceSegment) -> bool {
    matches!(
        segment.block_role.as_deref(),
        Some("caption") | Some("footnote")
    )
}

fn is_visual_body(segment: &SourceSegment) -> bool {
    matches!(segment.block_role.as_deref(), Some("body"))
        || matches!(segment.segment_type, SegmentType::Figure | SegmentType::Table)
}

fn is_placeholder_or_asset_text(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return true;
    }
    if matches!(
        trimmed,
        "[Figure]" | "[Table]" | "[Equation]" | "[Code]" | "[Page Number]"
    ) {
        return true;
    }
    let normalized = trimmed.replace('\\', "/");
    (normalized.starts_with("images/") || normalized.starts_with("./images/"))
        && !normalized.contains(char::is_whitespace)
}

fn default_visual_quote(segment_type: SegmentType, page_idx: u32) -> String {
    let label = match segment_type {
        SegmentType::Figure => "图",
        SegmentType::Table => "表",
        SegmentType::Math => "公式",
        _ => "片段图片",
    };
    format!("{label} · 第 {} 页", page_idx + 1)
}

fn pick_quote(
    target: &SourceSegment,
    visual: &SourceSegment,
    segments: &[SourceSegment],
) -> String {
    let mut candidates: Vec<&str> = Vec::new();
    if is_caption_or_footnote(target) {
        candidates.push(target.text.as_str());
    }
    if let Some(group_id) = visual
        .visual_group_id
        .as_deref()
        .or(target.visual_group_id.as_deref())
    {
        for sibling in segments {
            if sibling.visual_group_id.as_deref() == Some(group_id)
                && matches!(sibling.block_role.as_deref(), Some("caption"))
            {
                candidates.push(sibling.text.as_str());
            }
        }
    }
    candidates.push(target.text.as_str());
    if visual.uid != target.uid {
        candidates.push(visual.text.as_str());
    }
    for raw in candidates {
        let trimmed = raw.trim();
        if !is_placeholder_or_asset_text(trimmed) {
            return trimmed.chars().take(300).collect();
        }
    }
    default_visual_quote(visual.segment_type, visual.page_idx)
}

fn resolve_visual_sibling<'a>(
    target: &'a SourceSegment,
    segments: &'a [SourceSegment],
) -> &'a SourceSegment {
    let Some(group_id) = target.visual_group_id.as_deref() else {
        return target;
    };
    if !is_caption_or_footnote(target) && segment_asset_path(target).is_some() {
        return target;
    }
    let group_siblings: Vec<&SourceSegment> = segments
        .iter()
        .filter(|segment| segment.visual_group_id.as_deref() == Some(group_id))
        .collect();
    // Prefer an explicit visual body with an asset path, then any visual body with bbox,
    // then any group sibling carrying an asset path.
    group_siblings
        .iter()
        .copied()
        .find(|segment| is_visual_body(segment) && segment_asset_path(segment).is_some())
        .or_else(|| {
            group_siblings
                .iter()
                .copied()
                .find(|segment| is_visual_body(segment) && valid_bbox(segment.bbox).is_some())
        })
        .or_else(|| {
            group_siblings
                .iter()
                .copied()
                .find(|segment| segment_asset_path(segment).is_some())
        })
        .unwrap_or(target)
}

fn resolve_entry_pdf_path(workspace: &Workspace, entry_id: &EntryId) -> Option<PathBuf> {
    let primary = workspace.layout().entry_pdf_file(entry_id);
    if primary.is_file() {
        return Some(primary);
    }
    let mineru_origin = workspace
        .layout()
        .entry_mineru_output_dir(entry_id)
        .join("paper_origin.pdf");
    if mineru_origin.is_file() {
        return Some(mineru_origin);
    }
    None
}

/// Resolves authoritative visual metadata and pixel sources using an already-loaded
/// entry, segment, and optional sibling segment slice (zero extra disk reads for segments.json).
pub fn resolve_segment_visual_with_segments(
    workspace: &Workspace,
    entry: &EntryMeta,
    target: &SourceSegment,
    segments: &[SourceSegment],
) -> ResolvedSegmentVisual {
    let entry_id = &entry.id;
    let visual = resolve_visual_sibling(target, segments);

    let asset_path = segment_asset_path(visual).or_else(|| segment_asset_path(target));
    let mut sources = Vec::new();

    if let Some(relative_asset) = asset_path {
        // 1. Prefer unpacked file under `<entry>/mineru-output/<asset_path>` (covers folder
        //    imports, API JSON parses, synced entries, and extracted ZIP parses).
        let disk_path = workspace
            .layout()
            .entry_mineru_output_dir(entry_id)
            .join(&relative_asset);
        if disk_path.is_file() {
            sources.push(SegmentVisualSource::DiskAsset {
                file_path: disk_path,
            });
        }
        // 2. Fall back to reading straight from `<entry>/mineru-output/full.zip`.
        if workspace.layout().entry_mineru_output_zip(entry_id).is_file() {
            sources.push(SegmentVisualSource::ZipAsset {
                asset_path: relative_asset,
            });
        }
    }

    // 3. Optional PDFium page crop fallback for visual blocks (Figure/Table/Math).
    if supports_pdf_bbox_fallback(visual.segment_type) && page_render::available() {
        if let (Some(pdf_path), Some(bbox)) = (
            resolve_entry_pdf_path(workspace, entry_id),
            valid_bbox(visual.bbox),
        ) {
            sources.push(SegmentVisualSource::PdfBbox {
                pdf_path,
                page_idx: visual.page_idx,
                bbox,
            });
        }
    }

    let quote = pick_quote(target, visual, segments);
    ResolvedSegmentVisual {
        entry_id: entry.id.clone(),
        entry_title: entry.title.clone(),
        segment_uid: target.uid.clone(),
        visual_segment_uid: visual.uid.clone(),
        segment_type: visual.segment_type,
        page_idx: visual.page_idx,
        quote,
        sources,
    }
}

/// Resolves authoritative visual metadata and pixel sources for an already-loaded segment.
/// Never trusts caller-supplied file paths: reads exclusively from authoritative workspace data.
pub fn resolve_segment_visual_from_loaded(
    workspace: &Workspace,
    entry: &EntryMeta,
    target: &SourceSegment,
) -> ResolvedSegmentVisual {
    let segments = if target.visual_group_id.is_some() {
        workspace.read_segments(&entry.id).unwrap_or_default()
    } else {
        Vec::new()
    };
    resolve_segment_visual_with_segments(workspace, entry, target, &segments)
}

/// Resolves authoritative visual metadata and pixel sources for a workspace segment.
/// Never trusts caller-supplied file paths: reads exclusively from authoritative workspace data.
pub fn resolve_segment_visual(
    workspace: &Workspace,
    entry_id: &EntryId,
    segment_uid: &SegmentUid,
) -> Result<ResolvedSegmentVisual, String> {
    let entry = workspace
        .read_entry(entry_id)
        .map_err(|error| error.to_string())?;
    let target = workspace
        .resolve_source_segment(entry_id, segment_uid)
        .map_err(|error| error.to_string())?;
    Ok(resolve_segment_visual_from_loaded(workspace, &entry, &target))
}

fn read_bounded_disk_file(path: &Path) -> Result<Vec<u8>, WorkspaceError> {
    let metadata = fs::metadata(path)?;
    if metadata.len() > MAX_ASSET_FILE_BYTES {
        return Err(WorkspaceError::AssetFileTooLarge(
            path.to_string_lossy().to_string(),
        ));
    }
    Ok(fs::read(path)?)
}

fn load_source_bytes(
    workspace: &Workspace,
    entry_id: &EntryId,
    source: &SegmentVisualSource,
) -> Result<Vec<u8>, WorkspaceError> {
    match source {
        SegmentVisualSource::DiskAsset { file_path } => read_bounded_disk_file(file_path),
        SegmentVisualSource::ZipAsset { asset_path } => {
            workspace.entry_asset_bytes(entry_id, asset_path)
        }
        SegmentVisualSource::PdfBbox {
            pdf_path,
            page_idx,
            bbox,
        } => page_render::render_page_bbox(pdf_path, *page_idx, *bbox).map_err(|message| {
            std::io::Error::new(std::io::ErrorKind::Other, message).into()
        }),
    }
}

pub fn read_segment_visual_view(
    workspace: &Workspace,
    entry_id: &EntryId,
    segment_uid: &SegmentUid,
    region: Option<[u32; 4]>,
) -> Result<RenderedSegmentImageView, String> {
    let resolved = resolve_segment_visual(workspace, entry_id, segment_uid)?;
    if resolved.sources.is_empty() {
        return Err("该论文片段没有可读取的图片资源或 PDF 区域截图。".to_string());
    }

    let mut raw_bytes: Option<Vec<u8>> = None;
    let mut last_error: Option<String> = None;
    for candidate in &resolved.sources {
        match load_source_bytes(workspace, &resolved.entry_id, candidate) {
            Ok(bytes) if !bytes.is_empty() => {
                raw_bytes = Some(bytes);
                break;
            }
            Ok(_) => {
                last_error = Some("图片文件内容为空。".to_string());
            }
            Err(error) => {
                last_error = Some(error.to_string());
            }
        }
    }

    let raw_bytes = raw_bytes.ok_or_else(|| {
        last_error.unwrap_or_else(|| "无法读取该论文片段对应的图片资源。".to_string())
    })?;

    let view = render_view_from_bitmap(&raw_bytes, region).map_err(|error| error.to_string())?;
    let mode = if region.is_some() { "region" } else { "full" };
    let image_id = format_segment_image_id(&resolved.entry_id, &resolved.segment_uid);

    Ok(RenderedSegmentImageView {
        image_id,
        mode,
        region,
        view,
        source: SegmentImageSourceMeta {
            entry_id: resolved.entry_id.to_string(),
            entry_title: resolved.entry_title,
            segment_uid: resolved.segment_uid.to_string(),
            page_idx: resolved.page_idx,
            quote: resolved.quote,
        },
    })
}

#[cfg(test)]
mod tests {
    use std::io::{Cursor, Write};

    use neuink_domain::{SegmentType, SourceSegment};
    use neuink_workspace::Workspace;
    use zip::{write::SimpleFileOptions, ZipWriter};

    use super::*;

    fn sample_png_bytes(width: u32, height: u32) -> Vec<u8> {
        let img = image::RgbImage::from_pixel(width, height, image::Rgb([30, 140, 210]));
        let mut cursor = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut cursor, image::ImageFormat::Png)
            .expect("encode png");
        cursor.into_inner()
    }

    fn zip_with(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in entries {
            writer
                .start_file(*name, SimpleFileOptions::default())
                .expect("start file");
            writer.write_all(bytes).expect("write bytes");
        }
        writer.finish().expect("finish zip").into_inner()
    }

    #[test]
    fn parses_segment_image_id_preserving_colons_in_segment_uid() {
        let parsed = parse_segment_image_id("seg:entry123:parent:list-item:0").expect("parsed");
        assert_eq!(parsed.0.as_str(), "entry123");
        assert_eq!(parsed.1.as_str(), "parent:list-item:0");
        assert!(parse_segment_image_id("img_abc").is_none());
        assert!(parse_segment_image_id("seg::uid").is_none());
        assert!(parse_segment_image_id("seg:../evil:uid").is_none());
    }

    #[test]
    fn resolves_figure_from_zip_and_renders_full_and_cropped_view_with_caption_quote() {
        let dir = tempfile::tempdir().expect("tempdir");
        let workspace = Workspace::create(dir.path()).expect("workspace");
        let entry = workspace.create_entry("Attention Paper").expect("entry");
        let png = sample_png_bytes(200, 100);
        workspace
            .write_mineru_output_zip(&entry.id, &zip_with(&[("images/fig1.png", &png)]))
            .expect("zip");

        let figure = SourceSegment::new(
            SegmentType::Figure,
            2,
            Some([100.0, 100.0, 900.0, 500.0]),
            "images/fig1.png".to_string(),
        )
        .with_asset_path(Some("images/fig1.png".to_string()))
        .with_mineru_metadata(Some("image".into()), None, Some("body".into()))
        .with_relation_groups(None, Some("visual-image-p2".into()));

        let caption = SourceSegment::new(
            SegmentType::Paragraph,
            2,
            Some([100.0, 510.0, 900.0, 580.0]),
            "Figure 1: Model architecture overview.".to_string(),
        )
        .with_mineru_metadata(Some("image".into()), None, Some("caption".into()))
        .with_relation_groups(None, Some("visual-image-p2".into()));

        let paragraph = SourceSegment::new(
            SegmentType::Paragraph,
            0,
            Some([100.0, 100.0, 900.0, 200.0]),
            "Ordinary introduction text.".to_string(),
        );

        let fig_uid = figure.uid.clone();
        let cap_uid = caption.uid.clone();
        let para_uid = paragraph.uid.clone();
        workspace
            .write_segments(&entry.id, &[figure, caption, paragraph])
            .expect("segments");

        // Direct figure segment resolves and crops cleanly, picking up sibling caption as quote.
        let full = read_segment_visual_view(&workspace, &entry.id, &fig_uid, None).expect("full");
        assert_eq!(full.mode, "full");
        assert_eq!(full.view.source_width, 200);
        assert_eq!(full.view.source_height, 100);
        assert_eq!(full.source.entry_title, "Attention Paper");
        assert_eq!(full.source.page_idx, 2);
        assert_eq!(full.source.quote, "Figure 1: Model architecture overview.");

        let crop = read_segment_visual_view(
            &workspace,
            &entry.id,
            &fig_uid,
            Some([0, 0, 500, 500]),
        )
        .expect("crop");
        assert_eq!(crop.mode, "region");
        assert_eq!(crop.view.output_width, 100);
        assert_eq!(crop.view.output_height, 50);

        // Caption segment with same visual_group_id resolves to the figure's asset even without its own asset_path.
        let resolved_caption =
            resolve_segment_visual(&workspace, &entry.id, &cap_uid).expect("caption");
        assert!(resolved_caption.has_image());
        assert_eq!(resolved_caption.visual_segment_uid, fig_uid);
        assert_eq!(resolved_caption.segment_type, SegmentType::Figure);
        let from_caption =
            read_segment_visual_view(&workspace, &entry.id, &cap_uid, None).expect("caption image");
        assert_eq!(
            from_caption.image_id,
            format_segment_image_id(&entry.id, &cap_uid)
        );
        assert_eq!(from_caption.view.source_width, 200);

        // Ordinary paragraph has no image.
        let resolved_para =
            resolve_segment_visual(&workspace, &entry.id, &para_uid).expect("paragraph");
        assert!(!resolved_para.has_image());
        assert!(resolved_para.image_id().is_none());
        assert!(read_segment_visual_view(&workspace, &entry.id, &para_uid, None).is_err());
    }

    #[test]
    fn resolves_unpacked_disk_asset_without_full_zip_and_without_explicit_asset_path() {
        let dir = tempfile::tempdir().expect("tempdir");
        let workspace = Workspace::create(dir.path()).expect("workspace");
        let entry = workspace.create_entry("Folder Imported Paper").expect("entry");
        let images_dir = workspace
            .layout()
            .entry_mineru_output_dir(&entry.id)
            .join("images");
        fs::create_dir_all(&images_dir).expect("images dir");
        fs::write(images_dir.join("legacy_fig.png"), sample_png_bytes(160, 120)).expect("write png");

        // No `full.zip` and `asset_path` is None; path lives only in `text`.
        let figure = SourceSegment::new(
            SegmentType::Figure,
            4,
            Some([50.0, 50.0, 950.0, 450.0]),
            "images/legacy_fig.png".to_string(),
        );
        let fig_uid = figure.uid.clone();
        workspace
            .write_segments(&entry.id, &[figure])
            .expect("segments");

        let resolved = resolve_segment_visual(&workspace, &entry.id, &fig_uid).expect("resolved");
        assert!(resolved.has_image());
        assert!(matches!(
            resolved.sources.first(),
            Some(SegmentVisualSource::DiskAsset { .. })
        ));

        let view = read_segment_visual_view(&workspace, &entry.id, &fig_uid, None).expect("view");
        assert_eq!(view.view.source_width, 160);
        assert_eq!(view.view.source_height, 120);
        assert_eq!(view.source.page_idx, 4);
    }
}
