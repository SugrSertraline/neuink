import { expect, it } from 'vitest';
import type { RelationGraph } from './relationGraph';
import { semanticLabels } from './useRelationSemanticZoom';

it('adds papers then notes with zoom, preserving hover and falling back when no tags are visible', () => {
  const graph = { nodes: ['tag', 'entry', 'note'].map(kind => ({ id: kind, kind })), edges: [] } as unknown as RelationGraph;
  const points = graph.nodes.map(({ id }) => ({ id, x: 10, y: 10, visible: true, depth: 1 }));
  expect(semanticLabels(graph, points, 1, null).ids).toEqual(new Set(['tag']));
  expect(semanticLabels(graph, points, 1.7, null).ids).toEqual(new Set(['tag', 'entry']));
  expect(semanticLabels(graph, points, 3, null).ids.size).toBe(3);
  expect(semanticLabels(graph, points, 1, 'note').ids.has('note')).toBe(true);
  points[0].visible = false;
  expect(semanticLabels(graph, points, 1, null).ids).toEqual(new Set(['entry']));
});
