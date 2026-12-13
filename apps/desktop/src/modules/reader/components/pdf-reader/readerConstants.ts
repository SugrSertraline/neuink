export const DEFAULT_PAGE_WIDTH = 820;
export const NOTE_PANE_WIDTH = 390;
export const PDF_RAIL_WIDTH = 48;
export const PDF_VIEWPORT_PADDING = 48;
export const RECORD_EDGE_GAP = 8;
const RECORD_PAGE_OVERLAP = 12;

// Replace the existing paper margin on the card side instead of stacking two gutters.
export function pdfRecordInset(width: number) {
  return Math.max(0, width + RECORD_EDGE_GAP - RECORD_PAGE_OVERLAP - PDF_VIEWPORT_PADDING / 2);
}
export const PDF_SPREAD_GAP = 16;
export const PDF_MIN_ZOOM = 0.1;
export const PDF_MAX_ZOOM = 3;
export const PDF_ZOOM_STEP = 0.01;
export const SEGMENT_FLASH_DURATION_MS = 2600;
