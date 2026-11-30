use std::path::PathBuf;

use neuink_domain::{EntryId, SegmentType, SegmentUid, SourceSegment};
use neuink_workspace::{
    agent_image_processing::{render_view_from_bitmap, RenderedImageView},
    Workspace, WorkspaceError,
};
use serde::Serialize;

use super::search::page_render;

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
    pub source: Option<SegmentVisualSource>,
    pub fallback_pdf_bbox: Option<SegmentVisualSource>,
}

impl ResolvedSegmentVisual {
    pub fn has_image(&self) -> bool {
        self.source.is_some()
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

fn valid_asset_path(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() || trimmed == "images/" || trimmed == "images" {
        return None;
    }
    Some(trimmed.to_string())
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
    if !is_caption_or_footnote(target) && valid_asset_path(target.asset_path.as_deref()).is_some() {
        return target;
    }
    let group_siblings: Vec<&SourceSegment> = segments
        .iter()
        .filter(|segment| segment.visual_group_id.as_deref() == Some(group_id))
        .collect();
    // Prefer an explicit visual body with an asset_path, then any visual body with bbox,
    // then any group sibling carrying an asset_path.
    group_siblings
        .iter()
        .copied()
        .find(|segment| is_visual_body(segment) && valid_asset_path(segment.asset_path.as_deref()).is_some())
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
                .find(|segment| valid_asset_path(segment.asset_path.as_deref()).is_some())
        })
        .unwrap_or(target)
}

/// Resolves authoritative visual metadata and pixel source for a workspace segment.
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
    let segments = if target.visual_group_id.is_some() {
        workspace.read_segments(entry_id).unwrap_or_default()
    } else {
        Vec::new()
    };
    let visual = resolve_visual_sibling(&target, &segments);

    let zip_available = workspace.layout().entry_mineru_output_zip(entry_id).is_file();
    let zip_asset = valid_asset_path(visual.asset_path.as_deref())
        .or_else(|| valid_asset_path(target.asset_path.as_deref()))
        .filter(|_| zip_available)
        .map(|asset_path| SegmentVisualSource::ZipAsset { asset_path });

    let pdf_path = workspace.layout().entry_pdf_file(entry_id);
    let pdf_bbox = if supports_pdf_bbox_fallback(visual.segment_type)
        && pdf_path.is_file()
        && page_render::available()
    {
        valid_bbox(visual.bbox).map(|bbox| SegmentVisualSource::PdfBbox {
            pdf_path,
            page_idx: visual.page_idx,
            bbox,
        })
    } else {
        None
    };

    let (source, fallback_pdf_bbox) = match zip_asset {
        Some(asset) => (Some(asset), pdf_bbox),
        None => (pdf_bbox, None),
    };

    let quote = pick_quote(&target, visual, &segments);
    Ok(ResolvedSegmentVisual {
        entry_id: entry.id,
        entry_title: entry.title,
        segment_uid: target.uid.clone(),
        visual_segment_uid: visual.uid.clone(),
        segment_type: visual.segment_type,
        page_idx: visual.page_idx,
        quote,
        source,
        fallback_pdf_bbox,
    })
}

fn load_source_bytes(
    workspace: &Workspace,
    entry_id: &EntryId,
    source: &SegmentVisualSource,
) -> Result<Vec<u8>, WorkspaceError> {
    match source {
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
    let primary = resolved
        .source
        .as_ref()
        .ok_or_else(|| "该论文片段没有可读取的图片资源或 PDF 区域截图。".to_string())?;

    let raw_bytes = match load_source_bytes(workspace, &resolved.entry_id, primary) {
        Ok(bytes) => bytes,
        Err(WorkspaceError::AssetMissing(_)) => {
            if let Some(fallback) = resolved.fallback_pdf_bbox.as_ref() {
                load_source_bytes(workspace, &resolved.entry_id, fallback)
                    .map_err(|error| error.to_string())?
            } else {
                return Err("该论文片段对应的图片文件在 MinerU 归档中缺失，且无法从 PDF 裁切兜底。".to_string());
            }
        }
        Err(error) => return Err(error.to_string()),
    };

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
}
