use std::{io::Cursor, path::PathBuf};

use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
use neuink_domain::EntryId;

use crate::{
    agent_image_processing::PREVIEW_MAX_EDGE,
    agent_image_store::{
        ingest_bytes, ingest_bytes_with_limit, list_conversation_images, read_original,
        read_preview, read_view, unpin_conversation, update_summary,
    },
    Workspace,
};

fn temp_workspace() -> (PathBuf, Workspace) {
    let dir = std::env::temp_dir().join(format!("neuink-agent-img-{}", EntryId::new()));
    let ws = Workspace::create(&dir).expect("create temp workspace");
    (dir, ws)
}

fn make_png(width: u32, height: u32, seed: u8) -> Vec<u8> {
    let mut img = RgbImage::new(width, height);
    for (x, y, px) in img.enumerate_pixels_mut() {
        *px = Rgb([
            seed.wrapping_add((x % 251) as u8),
            seed.wrapping_mul(3).wrapping_add((y % 251) as u8),
            ((x + y) % 251) as u8,
        ]);
    }
    let mut cursor = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(img)
        .write_to(&mut cursor, ImageFormat::Png)
        .expect("encode png");
    cursor.into_inner()
}

fn make_jpeg(width: u32, height: u32, seed: u8) -> Vec<u8> {
    let mut img = RgbImage::new(width, height);
    for (x, y, px) in img.enumerate_pixels_mut() {
        *px = Rgb([seed, (x % 255) as u8, (y % 255) as u8]);
    }
    let mut cursor = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(img)
        .write_to(&mut cursor, ImageFormat::Jpeg)
        .expect("encode jpeg");
    cursor.into_inner()
}

#[test]
fn ingest_deduplicates_on_raw_original_hash_and_normalizes_bitmap() {
    let (dir, _ws) = temp_workspace();
    let raw_jpg = make_jpeg(900, 600, 42);
    let expected_hash = blake3::hash(&raw_jpg).to_hex().to_string();

    let first = ingest_bytes(&dir, "conv_1", &raw_jpg, Some("chart.jpg")).unwrap();
    assert!(!first.deduplicated);
    assert_eq!(first.original_hash, expected_hash);
    assert_eq!(first.width, 900);
    assert_eq!(first.height, 600);
    assert!(first.preview_width <= PREVIEW_MAX_EDGE);
    assert!(first.preview_height <= PREVIEW_MAX_EDGE);
    assert!(first.bitmap_available);

    // Original JPEG bytes are preserved untouched without recompression or PNG blowup.
    let original = read_original(&dir, "conv_1", &first.image_id).unwrap();
    assert_eq!(original.mime_type, "image/jpeg");
    assert_eq!(original.width, 900);
    assert_eq!(original.height, 600);
    assert_eq!(original.bytes, raw_jpg);

    // Cropping read_view still works directly on stored JPEG originals.
    let jpeg_crop = read_view(&dir, "conv_1", &first.image_id, Some([0, 0, 500, 500])).unwrap();
    assert_eq!(jpeg_crop.output_width, 450);
    assert_eq!(jpeg_crop.output_height, 300);

    // BMP is losslessly normalized to full-resolution PNG for vision API compatibility.
    let mut bmp_cursor = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(RgbImage::from_pixel(32, 24, Rgb([10, 20, 30])))
        .write_to(&mut bmp_cursor, ImageFormat::Bmp)
        .expect("encode bmp");
    let bmp_meta = ingest_bytes(&dir, "conv_1", &bmp_cursor.into_inner(), Some("raw.bmp")).unwrap();
    let bmp_orig = read_original(&dir, "conv_1", &bmp_meta.image_id).unwrap();
    assert_eq!(bmp_orig.mime_type, "image/png");
    assert_eq!(bmp_orig.width, 32);
    assert_eq!(bmp_orig.height, 24);

    update_summary(
        &dir,
        &first.image_id,
        "ready",
        Some("折线图，上方标题，中下区域为曲线".into()),
        Some("test-vision".into()),
        None,
    )
    .unwrap();

    // Same raw bytes in another conversation deduplicate and reuse summary.
    let second = ingest_bytes(&dir, "conv_2", &raw_jpg, Some("copy.jpg")).unwrap();
    assert!(second.deduplicated);
    assert_eq!(second.image_id, first.image_id);
    assert_eq!(
        second.summary.as_ref().and_then(|s| s.text.as_deref()),
        Some("折线图，上方标题，中下区域为曲线")
    );

    // Reject spoofed/corrupt bytes.
    assert!(ingest_bytes(&dir, "conv_1", b"<html>not an image</html>", Some("a.png")).is_err());
    assert!(ingest_bytes(&dir, "conv_1", b"\x89PNG\r\n\x1a\n", Some("broken.png")).is_err());

    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn single_conversation_unlimited_and_global_lru_evicts_only_bitmaps_keeping_previews() {
    let (dir, _ws) = temp_workspace();

    // Use a small limit=3 to exercise eviction cleanly.
    let mut old_ids = Vec::new();
    for i in 0..3u8 {
        let png = make_png(80, 60, i);
        let meta = ingest_bytes_with_limit(&dir, "conv_old", &png, Some("old.png"), 3).unwrap();
        update_summary(
            &dir,
            &meta.image_id,
            "ready",
            Some(format!("历史图片索引 {i}")),
            None,
            None,
        )
        .unwrap();
        old_ids.push(meta.image_id);
    }

    // Active conversation adds 5 distinct images (> limit 3): all 5 stay available!
    let mut active_ids = Vec::new();
    for i in 10..15u8 {
        let png = make_png(80, 60, i);
        let meta = ingest_bytes_with_limit(&dir, "conv_active", &png, Some("cur.png"), 3).unwrap();
        active_ids.push(meta.image_id);
    }

    // All 5 active conversation images keep high-res bitmaps.
    for id in &active_ids {
        assert!(read_view(&dir, "conv_active", id, None).is_ok());
    }

    // All 3 old images had their high-res bitmaps evicted, BUT previews & summaries survive!
    for id in &old_ids {
        let err = read_view(&dir, "conv_old", id, None).unwrap_err();
        assert!(err.to_string().contains("IMAGE_EVICTED"));
        let orig_err = read_original(&dir, "conv_old", id).unwrap_err();
        assert!(orig_err.to_string().contains("IMAGE_EVICTED"));
        let preview = read_preview(&dir, "conv_old", id).unwrap();
        assert!(!preview.bytes.is_empty());
    }
    let old_list = list_conversation_images(&dir, "conv_old").unwrap();
    assert_eq!(old_list.len(), 3);
    assert!(old_list.iter().all(|m| !m.bitmap_available && m.summary.is_some()));

    // Deleting conv_old removes its orphaned previews and records.
    unpin_conversation(&dir, "conv_old").unwrap();
    assert!(list_conversation_images(&dir, "conv_old").unwrap().is_empty());
    // Active conversation remains intact.
    assert_eq!(list_conversation_images(&dir, "conv_active").unwrap().len(), 5);

    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn read_view_supports_full_and_normalized_1000_crop_with_bounds_checks() {
    let (dir, _ws) = temp_workspace();
    let png = make_png(400, 200, 7);
    let meta = ingest_bytes(&dir, "conv_crop", &png, Some("grid.png")).unwrap();

    // Full read (region = None).
    let full = read_view(&dir, "conv_crop", &meta.image_id, None).unwrap();
    assert_eq!(full.mode, "full");
    assert_eq!(full.source_width, 400);
    assert_eq!(full.source_height, 200);
    assert_eq!(full.output_width, 400);
    assert_eq!(full.output_height, 200);

    // Cropped read (normalized 0..1000: right-bottom quadrant [500, 500, 1000, 1000]).
    let cropped = read_view(&dir, "conv_crop", &meta.image_id, Some([500, 500, 1000, 1000])).unwrap();
    assert_eq!(cropped.mode, "region");
    assert_eq!(cropped.output_width, 200);
    assert_eq!(cropped.output_height, 100);

    // Invalid coordinates & cross-conversation access rejected.
    assert!(read_view(&dir, "conv_crop", &meta.image_id, Some([500, 0, 500, 100])).is_err());
    assert!(read_view(&dir, "conv_crop", &meta.image_id, Some([0, 0, 1001, 500])).is_err());
    assert!(read_view(&dir, "conv_crop", &meta.image_id, Some([0, 0, 5, 5])).is_err());
    assert!(read_view(&dir, "conv_other", &meta.image_id, None).is_err());

    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn pre_existing_index_without_bitmap_mime_type_does_not_block_ingest_or_reads() {
    let (dir, _ws) = temp_workspace();
    let png = make_png(64, 48, 3);
    let first = ingest_bytes(&dir, "conv_existing", &png, Some("old.png")).unwrap();

    // Simulate an existing workspace index.json written before bitmapMimeType existed.
    let index_path = dir
        .join("conversations")
        .join(".image-store")
        .join("index.json");
    let raw = std::fs::read_to_string(&index_path).unwrap();
    let mut parsed: serde_json::Value = serde_json::from_str(&raw).unwrap();
    for entry in parsed["entries"].as_object_mut().unwrap().values_mut() {
        entry.as_object_mut().unwrap().remove("bitmapMimeType");
    }
    std::fs::write(&index_path, serde_json::to_vec_pretty(&parsed).unwrap()).unwrap();

    // Both existing reads and new uploads must succeed.
    let orig = read_original(&dir, "conv_existing", &first.image_id).unwrap();
    assert_eq!(orig.mime_type, "image/png");
    let view = read_view(&dir, "conv_existing", &first.image_id, None).unwrap();
    assert_eq!(view.output_width, 64);

    let jpg = make_jpeg(120, 80, 9);
    let second = ingest_bytes(&dir, "conv_new", &jpg, Some("new.jpg")).unwrap();
    assert_eq!(second.width, 120);
    let second_orig = read_original(&dir, "conv_new", &second.image_id).unwrap();
    assert_eq!(second_orig.mime_type, "image/jpeg");

    std::fs::remove_dir_all(dir).unwrap();
}
