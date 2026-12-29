export const NOTE_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif'];
export function isNoteImagePath(path: string) {
  const dot = path.lastIndexOf('.');
  return dot >= 0 && NOTE_IMAGE_EXTENSIONS.includes(path.slice(dot + 1).toLowerCase());
}

type Drop = (paths: string[], clientY: number) => void;
const editors = new WeakMap<HTMLElement, Drop>();

// Only mounted editors register a target. Hit testing excludes covered panes and dialogs.
export function registerNoteImageDrop(element: HTMLElement, drop: Drop) {
  editors.set(element, drop);
  return () => { editors.delete(element); };
}

export function nativeNoteDropTarget(position: { x: number; y: number }) {
  const scale = window.devicePixelRatio || 1;
  const y = position.y / scale;
  const element = document.elementFromPoint?.(position.x / scale, y)?.closest<HTMLElement>('.markdown-note-scroll');
  const drop = element && editors.get(element);
  return drop ? { element, drop, y } : null;
}
