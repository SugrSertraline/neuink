import type { SceneLink, SceneNode } from './relationSceneData';

const BASE_DISTANCE = 115;
const HUB_THRESHOLD = 4;
const MAX_EXTRA = 8;
const MIN_PULL = .04;
const leaf = { degree: 1, extra: 0, pull: 1 };

/** Compute the spacing once per graph change, independently of the camera. */
export function relationLinkForces(nodes: readonly SceneNode[]) {
  const byId = new Map<string, typeof leaf>();
  for (const { id, degree } of nodes) {
    if (degree < 2) continue;
    // Increase the radius with the square root of the number of neighbors.
    const extra = Math.min(MAX_EXTRA, Math.max(0, Math.sqrt(degree) - Math.sqrt(HUB_THRESHOLD)) * .6);
    const pull = Math.max(MIN_PULL, Math.min(1, (HUB_THRESHOLD / degree) ** .8));
    byId.set(id, { degree, extra, pull });
  }
  return {
    distance({ data: { from, to } }: SceneLink) {
      const a = byId.get(from) ?? leaf, b = byId.get(to) ?? leaf;
      // Give two connected hubs some extra room between their branches.
      return BASE_DISTANCE * (1 + Math.max(a.extra, b.extra) + .5 * Math.min(a.extra, b.extra));
    },
    strength({ data: { from, to } }: SceneLink) {
      const a = byId.get(from) ?? leaf, b = byId.get(to) ?? leaf;
      // Soften the default D3 spring at hubs so shared papers can spread out.
      return Math.min(a.pull, b.pull) / Math.min(a.degree, b.degree);
    },
  };
}
