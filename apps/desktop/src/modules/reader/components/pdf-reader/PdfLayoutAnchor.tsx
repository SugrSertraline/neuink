import { Component, type ReactNode, type RefObject } from 'react';
import type { ReadingPosition } from '../navigation/ReadingNavigation';
import { capturePdfReadingPosition, restorePdfReadingPosition } from '../navigation/pdfReadingPosition';
import { capturePdfZoomAnchor, restorePdfZoomAnchor, type PdfZoomAnchor, type PdfZoomScroll } from './pdfViewportLayout';

type Props = { recordLayout?: 'left' | 'right' | 'both'; scrollRef: RefObject<HTMLDivElement>; documentKey?: string; pageWidth: number; zoom: number; bookMode: boolean; leftInset?: number; children: ReactNode };
type LayoutSnapshot = { zoom: PdfZoomAnchor } | { reading: ReadingPosition } | null;

/** Capture BEFORE React changes page geometry; effect cleanup is already too late. */
export class PdfLayoutAnchor extends Component<Props, Record<string, never>, LayoutSnapshot> {
  private before = new Map<string, DOMRect>();
  private motions: Animation[] = [];

  private captureCards(previous: Props) {
    const viewport = this.props.scrollRef.current;
    this.before.clear();
    if (previous.recordLayout === this.props.recordLayout && previous.documentKey === this.props.documentKey &&
        previous.pageWidth === this.props.pageWidth) return;
    if (viewport && previous.documentKey === this.props.documentKey && previous.recordLayout !== this.props.recordLayout &&
        !this.props.bookMode && !previous.bookMode && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      for (const page of viewport.querySelectorAll<HTMLElement>('[data-record-motion-page]')) {
        this.before.set(page.id, page.getBoundingClientRect());
      }
    }
    this.motions.forEach(animation => animation.cancel());
    this.motions = [];
  }

  private animateCards(viewport: HTMLElement, previous: Props) {
    if (!this.before.size) return;
    const closing = !this.props.recordLayout || previous.recordLayout === 'both';
    const duration = closing ? 100 : 160;
    const scale = viewport.getBoundingClientRect().width / viewport.offsetWidth || 1;
    // Animate painted pages without changing the PDF.js raster width on every frame.
    const pages = Array.from(viewport.querySelectorAll<HTMLElement>('[data-record-motion-page]'),
      page => ({ page, from: this.before.get(page.id), to: page.getBoundingClientRect() }));
    this.before.clear();
    for (const { page, from, to } of pages) {
      if (!from?.width || !to.width || !page.animate) continue;
      const pageScale = page.offsetWidth ? to.width / page.offsetWidth : scale;
      const dx = (from.left - to.left) / pageScale;
      const dy = (from.top - to.top) / pageScale;
      this.motions.push(page.animate([
        { transformOrigin: '0 0', transform: `translate(${dx}px,${dy}px) scale(${from.width / to.width})` },
        { transformOrigin: '0 0', transform: 'none' },
      ], { duration, easing: 'cubic-bezier(.22,.75,.32,1)' }));
    }
    const stage = viewport.querySelector<HTMLElement>('[data-pdf-document-stage]');
    const first = this.motions[0];
    if (!stage || !first) return;
    stage.dataset.motionUntil = String(performance.now() + duration);
    stage.dispatchEvent(new Event('record-layout'));
    first.onfinish = () => {
      delete stage.dataset.motionUntil;
      stage.dispatchEvent(new Event('record-layout-end'));
    };
  }

  private zoomScroll: PdfZoomScroll | null = null;
  private zoomAnchor: PdfZoomAnchor | null = null;
  private releaseAnchor: (() => void) | null = null;

  private cancelZoomAnchor = () => {
    this.releaseAnchor?.();
    this.releaseAnchor = null;
    this.zoomAnchor = null;
    this.zoomScroll = null;
  };

  private restoreZoomAnchor = () => {
    const container = this.props.scrollRef.current;
    if (!container || !this.zoomAnchor) return;
    this.zoomScroll = restorePdfZoomAnchor(container, this.zoomAnchor, this.props.leftInset ?? 0) ?? null;
    if (!this.zoomScroll) this.cancelZoomAnchor();
  };

  private holdZoomAnchor(anchor: PdfZoomAnchor) {
    const container = this.props.scrollRef.current;
    if (!container || this.zoomAnchor === anchor) return;
    this.cancelZoomAnchor();
    this.zoomAnchor = anchor;
    // WebView's automatic scroll anchoring otherwise competes with our center
    // when PDF.js replaces text/raster layers after the React geometry commit.
    const overflowAnchor = container.style.overflowAnchor;
    container.style.overflowAnchor = 'none';
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(this.restoreZoomAnchor);
    observer?.observe(container);
    observer?.observe(anchor.paper);
    const stage = container.querySelector('[data-pdf-document-stage]');
    if (stage) observer?.observe(stage);
    const onWheel = (event: WheelEvent) => { if (!event.ctrlKey) this.cancelZoomAnchor(); };
    const onKey = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) this.cancelZoomAnchor();
    };
    const onScroll = () => {
      if (this.zoomScroll && (Math.abs(container.scrollLeft - this.zoomScroll.left) > 1 || Math.abs(container.scrollTop - this.zoomScroll.top) > 1)) this.cancelZoomAnchor();
    };
    const onVisibility = () => { if (document.hidden) this.cancelZoomAnchor(); };
    container.addEventListener('wheel', onWheel, { capture: true, passive: true });
    container.addEventListener('pointerdown', this.cancelZoomAnchor, true);
    container.addEventListener('keydown', onKey, true);
    container.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', this.cancelZoomAnchor);
    window.addEventListener('blur', this.cancelZoomAnchor);
    document.addEventListener('visibilitychange', onVisibility);
    this.releaseAnchor = () => {
      observer?.disconnect();
      container.style.overflowAnchor = overflowAnchor;
      container.removeEventListener('wheel', onWheel, true);
      container.removeEventListener('pointerdown', this.cancelZoomAnchor, true);
      container.removeEventListener('keydown', onKey, true);
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', this.cancelZoomAnchor);
      window.removeEventListener('blur', this.cancelZoomAnchor);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }

  getSnapshotBeforeUpdate(previous: Props) {
    this.captureCards(previous);
    if (previous.documentKey !== this.props.documentKey || previous.bookMode !== this.props.bookMode || previous.leftInset !== this.props.leftInset) {
      this.cancelZoomAnchor(); return null;
    }
    if (previous.zoom !== this.props.zoom && previous.recordLayout === this.props.recordLayout) {
      const container = this.props.scrollRef.current;
      if (container && this.zoomScroll && (Math.abs(container.scrollLeft - this.zoomScroll.left) > 1 || Math.abs(container.scrollTop - this.zoomScroll.top) > 1)) this.cancelZoomAnchor();
      const zoom = this.zoomAnchor ?? capturePdfZoomAnchor(container, previous.leftInset ?? 0);
      if (zoom) this.holdZoomAnchor(zoom);
      return zoom ? { zoom } : null;
    }
    // Resizing a split preserves the top reading position; book navigation owns
    // spread changes. Explicit zoom in either mode keeps the viewport center.
    if (previous.pageWidth === this.props.pageWidth || this.props.bookMode) return null;
    this.cancelZoomAnchor();
    const reading = capturePdfReadingPosition(this.props.scrollRef.current);
    return reading ? { reading } : null;
  }
  componentDidUpdate(_previous: Props, _state: Record<string, never>, snapshot: LayoutSnapshot) {
    const container = this.props.scrollRef.current;
    if (this.zoomAnchor && !container?.contains(this.zoomAnchor.paper)) this.cancelZoomAnchor();
    if (!container) return;
    if (snapshot && 'zoom' in snapshot) this.restoreZoomAnchor();
    else if (snapshot) restorePdfReadingPosition(container, snapshot.reading);
    this.animateCards(container, _previous);
  }
  componentWillUnmount() { this.motions.forEach(animation => animation.cancel()); this.cancelZoomAnchor(); }
  render() { return this.props.children; }
}
