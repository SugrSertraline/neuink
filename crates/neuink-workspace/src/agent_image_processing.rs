use std::io::Cursor;

use image::{
    codecs::{jpeg::JpegEncoder, png::PngEncoder},
    imageops::FilterType,
    ColorType, DynamicImage, ImageEncoder, ImageFormat, ImageReader, Rgb, RgbImage,
};

use crate::WorkspaceError;

pub const MAX_INPUT_IMAGE_BYTES: usize = 20 * 1024 * 1024;
pub const MAX_SOURCE_DIMENSION: u32 = 8192;
pub const MAX_SOURCE_PIXELS: u64 = 33_554_432;
pub const PREVIEW_MAX_EDGE: u32 = 512;
pub const PREVIEW_MAX_BYTES: usize = 120 * 1024;
pub const READ_VIEW_MAX_EDGE: u32 = 1536;
pub const READ_VIEW_MAX_BYTES: usize = 1536 * 1024;
pub const MIN_NORMALIZED_SPAN: u32 = 10;
pub const MIN_CROP_PIXELS: u32 = 16;

pub struct NormalizedImagePayload {
    pub width: u32,
    pub height: u32,
    pub bitmap_bytes: Vec<u8>,
    pub bitmap_ext: &'static str,
    pub bitmap_mime_type: &'static str,
    pub preview_jpeg_bytes: Vec<u8>,
    pub preview_width: u32,
    pub preview_height: u32,
}

pub struct RenderedImageView {
    pub bytes: Vec<u8>,
    pub mime_type: &'static str,
    pub source_width: u32,
    pub source_height: u32,
    pub output_width: u32,
    pub output_height: u32,
}

fn invalid(message: &str) -> WorkspaceError {
    std::io::Error::new(std::io::ErrorKind::InvalidData, message).into()
}

pub fn decode_and_normalize_image(
    raw_bytes: &[u8],
) -> Result<NormalizedImagePayload, WorkspaceError> {
    if raw_bytes.is_empty() || raw_bytes.len() > MAX_INPUT_IMAGE_BYTES {
        return Err(invalid("图片为空或超过 20 MB 大小限制"));
    }

    let format =
        image::guess_format(raw_bytes).map_err(|_| invalid("文件不是受支持的图片格式"))?;
    match format {
        ImageFormat::Png
        | ImageFormat::Jpeg
        | ImageFormat::WebP
        | ImageFormat::Gif
        | ImageFormat::Bmp => {}
        _ => return Err(invalid("仅支持 PNG、JPEG、WebP、GIF、BMP 图片格式")),
    }

    let (width, height) = ImageReader::with_format(Cursor::new(raw_bytes), format)
        .into_dimensions()
        .map_err(|_| invalid("图片内容损坏或无法读取尺寸"))?;
    if width == 0 || height == 0 {
        return Err(invalid("图片尺寸无效"));
    }
    if width > MAX_SOURCE_DIMENSION
        || height > MAX_SOURCE_DIMENSION
        || (width as u64).saturating_mul(height as u64) > MAX_SOURCE_PIXELS
    {
        return Err(invalid("图片分辨率超过允许上限（最大 8192px 或 3300 万像素）"));
    }

    let decoded = ImageReader::with_format(Cursor::new(raw_bytes), format)
        .decode()
        .map_err(|_| invalid("图片解码失败，文件可能已损坏"))?;

    // Preserve original raw bytes for formats natively supported by all vision APIs
    // (PNG/JPEG/WebP) to avoid lossy recompression or JPEG->PNG size blowup;
    // convert BMP/GIF losslessly to full-resolution PNG.
    let (bitmap_bytes, bitmap_ext, bitmap_mime_type) = match format {
        ImageFormat::Png => (raw_bytes.to_vec(), "png", "image/png"),
        ImageFormat::Jpeg => (raw_bytes.to_vec(), "jpg", "image/jpeg"),
        ImageFormat::WebP => (raw_bytes.to_vec(), "webp", "image/webp"),
        ImageFormat::Gif | ImageFormat::Bmp => (encode_png(&decoded)?, "png", "image/png"),
        _ => return Err(invalid("仅支持 PNG、JPEG、WebP、GIF、BMP 图片格式")),
    };
    let (preview_jpeg_bytes, preview_width, preview_height) =
        encode_bounded_jpeg(&decoded, PREVIEW_MAX_EDGE, PREVIEW_MAX_BYTES)?;

    Ok(NormalizedImagePayload {
        width: decoded.width(),
        height: decoded.height(),
        bitmap_bytes,
        bitmap_ext,
        bitmap_mime_type,
        preview_jpeg_bytes,
        preview_width,
        preview_height,
    })
}

pub fn render_view_from_bitmap(
    bitmap_bytes: &[u8],
    region: Option<[u32; 4]>,
) -> Result<RenderedImageView, WorkspaceError> {
    let decoded = ImageReader::new(Cursor::new(bitmap_bytes))
        .with_guessed_format()
        .map_err(|_| invalid("本地缓存原图格式无法识别"))?
        .decode()
        .map_err(|_| invalid("本地缓存位图已损坏"))?;
    let source_width = decoded.width();
    let source_height = decoded.height();

    let cropped = match region {
        None => decoded,
        Some([x1, y1, x2, y2]) => {
            if x1 >= x2 || y1 >= y2 || x2 > 1000 || y2 > 1000 {
                return Err(invalid("裁剪坐标无效：要求 0 <= x1 < x2 <= 1000 且 0 <= y1 < y2 <= 1000"));
            }
            if x2 - x1 < MIN_NORMALIZED_SPAN || y2 - y1 < MIN_NORMALIZED_SPAN {
                return Err(invalid("裁剪区域过小：宽高跨度至少为 10（归一化 1000 坐标系）"));
            }
            let px1 = ((x1 as u64 * source_width as u64) / 1000) as u32;
            let py1 = ((y1 as u64 * source_height as u64) / 1000) as u32;
            let px2 = (((x2 as u64 * source_width as u64) + 999) / 1000)
                .min(source_width as u64) as u32;
            let py2 = (((y2 as u64 * source_height as u64) + 999) / 1000)
                .min(source_height as u64) as u32;
            let pw = px2.saturating_sub(px1);
            let ph = py2.saturating_sub(py1);
            let min_px_w = MIN_CROP_PIXELS.min(source_width).max(1);
            let min_px_h = MIN_CROP_PIXELS.min(source_height).max(1);
            if pw < min_px_w || ph < min_px_h {
                return Err(invalid("裁剪后的有效像素尺寸过小，请扩大裁剪区域"));
            }
            decoded.crop_imm(px1, py1, pw, ph)
        }
    };

    let resized = resize_to_max_edge(&cropped, READ_VIEW_MAX_EDGE);
    let output_width = resized.width();
    let output_height = resized.height();

    let png_bytes = encode_png(&resized)?;
    if png_bytes.len() <= READ_VIEW_MAX_BYTES {
        return Ok(RenderedImageView {
            bytes: png_bytes,
            mime_type: "image/png",
            source_width,
            source_height,
            output_width,
            output_height,
        });
    }

    let (jpeg_bytes, final_w, final_h) =
        encode_bounded_jpeg(&resized, READ_VIEW_MAX_EDGE, READ_VIEW_MAX_BYTES)?;
    Ok(RenderedImageView {
        bytes: jpeg_bytes,
        mime_type: "image/jpeg",
        source_width,
        source_height,
        output_width: final_w,
        output_height: final_h,
    })
}

fn resize_to_max_edge(img: &DynamicImage, max_edge: u32) -> DynamicImage {
    let (w, h) = (img.width(), img.height());
    if w <= max_edge && h <= max_edge {
        return img.clone();
    }
    img.resize(max_edge, max_edge, FilterType::Lanczos3)
}

fn flatten_on_white(img: &DynamicImage) -> RgbImage {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut rgb = RgbImage::new(w, h);
    for (x, y, pixel) in rgba.enumerate_pixels() {
        let alpha = pixel[3] as u16;
        let inv = 255 - alpha;
        let r = ((pixel[0] as u16 * alpha + 255 * inv) / 255) as u8;
        let g = ((pixel[1] as u16 * alpha + 255 * inv) / 255) as u8;
        let b = ((pixel[2] as u16 * alpha + 255 * inv) / 255) as u8;
        rgb.put_pixel(x, y, Rgb([r, g, b]));
    }
    rgb
}

fn encode_png(img: &DynamicImage) -> Result<Vec<u8>, WorkspaceError> {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut out = Vec::new();
    PngEncoder::new(&mut out)
        .write_image(rgba.as_raw(), w, h, ColorType::Rgba8.into())
        .map_err(|_| invalid("位图 PNG 编码失败"))?;
    Ok(out)
}

fn encode_jpeg_quality(rgb: &RgbImage, quality: u8) -> Result<Vec<u8>, WorkspaceError> {
    let (w, h) = rgb.dimensions();
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, quality)
        .write_image(rgb.as_raw(), w, h, ColorType::Rgb8.into())
        .map_err(|_| invalid("图片 JPEG 编码失败"))?;
    Ok(out)
}

fn encode_bounded_jpeg(
    img: &DynamicImage,
    initial_max_edge: u32,
    max_bytes: usize,
) -> Result<(Vec<u8>, u32, u32), WorkspaceError> {
    let mut edge = initial_max_edge;
    let mut last_attempt: Option<(Vec<u8>, u32, u32)> = None;
    for step in 0..3 {
        let candidate = resize_to_max_edge(img, edge);
        let rgb = flatten_on_white(&candidate);
        let qualities: &[u8] = if step == 0 {
            &[85, 75, 62]
        } else {
            &[72, 58, 45]
        };
        for &quality in qualities {
            let bytes = encode_jpeg_quality(&rgb, quality)?;
            if bytes.len() <= max_bytes {
                return Ok((bytes, rgb.width(), rgb.height()));
            }
            last_attempt = Some((bytes, rgb.width(), rgb.height()));
        }
        edge = (edge * 3 / 4).max(128);
    }
    last_attempt.ok_or_else(|| invalid("图片压缩编码失败"))
}
