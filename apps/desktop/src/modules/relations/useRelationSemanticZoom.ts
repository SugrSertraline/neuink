import { useCallback, useRef, useState } from 'react';
import type { RelationGraph } from './relationGraph';
import type { NodeProjection } from './relationSceneData';

export function semanticLabels(graph: RelationGraph, points: NodeProjection[], zoom: number, hovered: string | null) {
  const level = zoom < 1.35 ? '方向' : zoom < 2.3 ? '论文' : '笔记';
  const kinds = new Map(graph.nodes.map(node => [node.id, node.kind]));
  const visible = points.filter(point => point.visible && kinds.has(point.id));
  const tags = visible.filter(point => kinds.get(point.id) === 'tag');
  const papers = visible.filter(point => kinds.get(point.id) === 'entry');
  const notes = visible.filter(point => kinds.get(point.id) === 'note');
  // Prioritize the new layer when the on-screen label budget is exhausted.
  const showPapers = level !== '方向' || !tags.length;
  const showNotes = level === '笔记' || (!tags.length && !papers.length);
  const ids = new Set(hovered ? [hovered] : []);
  for (const point of [...(showNotes ? notes : []), ...(showPapers ? papers : []), ...tags]) {
    if (ids.size >= 80) break;
    ids.add(point.id);
  }
  return { level: showNotes && notes.length ? '笔记' : showPapers && papers.length ? '论文' : '方向', ids };
}

/** Follow camera distance, not wheel counts. Only re-render when the set of labels changes. */
export function useRelationSemanticZoom(graph: RelationGraph) {
  const [enabled, setEnabled] = useState(false);
  const [labels, setLabels] = useState<ReturnType<typeof semanticLabels> | null>(null);
  const last = useRef({ zoom: 1, graph, enabled, labels });
  last.current = { zoom: last.current.zoom, graph, enabled, labels };
  const update = useCallback((points: NodeProjection[], hovered: string | null, zoom?: number) => {
    const state = last.current;
    if (zoom !== undefined) state.zoom = zoom;
    if (!state.enabled) return;
    const next = semanticLabels(state.graph, points, state.zoom, hovered);
    if (state.labels?.level === next.level && state.labels.ids.size === next.ids.size &&
      [...next.ids].every(id => state.labels?.ids.has(id))) return;
    state.labels = next;
    setLabels(next);
  }, []);
  return { enabled, setEnabled, labels, update };
}
