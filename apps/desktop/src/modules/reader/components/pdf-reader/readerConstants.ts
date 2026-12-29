export const DEFAULT_PAGE_WIDTH = 820;
export const PDF_RAIL_WIDTH = 48;
export const PDF_VIEWPORT_PADDING = 48;
export const RECORD_EDGE_GAP = 8;
const RECORD_CONNECTOR_GAP = 24;

// One lane per side regardless of the number of open segments.
export function pdfRecordWidth(viewportWidth: number) {
  const available = viewportWidth - PDF_RAIL_WIDTH;
  return Math.min(280, Math.max(200, Math.floor(available * 0.24)));
}

export function pdfRecordInset(width: number) {
  return width > 0 ? width + RECORD_EDGE_GAP + RECORD_CONNECTOR_GAP - PDF_VIEWPORT_PADDING / 2 : 0;
}
export const PDF_SPREAD_GAP = 16;
export const PDF_MIN_ZOOM = 0.1;
export const PDF_MAX_ZOOM = 3;
export const PDF_ZOOM_STEP = 0.01;
export const SEGMENT_FLASH_DURATION_MS = 2600;
