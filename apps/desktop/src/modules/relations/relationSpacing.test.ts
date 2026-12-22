import { expect, it } from 'vitest';
import { relationLinkForces } from './relationSpacing';
import type { SceneLink, SceneNode } from './relationSceneData';

const node = (id: string, degree: number): SceneNode => ({
  id, degree, data: { id, kind: 'tag', title: id, subtitle: '', available: true },
});
const link = (from: string, to: string): SceneLink => ({
  source: from, target: to, data: { id: from + to, from, to, kind: 'hierarchy', evidence: [] },
});

it('preserves short links and D3 spring strength through four connections, even in a large graph', () => {
  const nodes = Array.from({ length: 600 }, (_, i) => node(String(i), i === 0 ? 120 : 4));
  const { distance, strength } = relationLinkForces(nodes);
  expect(distance(link('1', '2'))).toBe(115);
  expect(strength(link('1', '2'))).toBe(.25);
  expect(distance(link('0', '1'))).toBeGreaterThan(115);
  expect(strength(link('0', '1'))).toBeLessThan(.25);
});

it('increases room and eases the pull from the fifth link up to high degree hubs', () => {
  const degrees = [4, 5, 8, 24, 64, 120];
  const { distance, strength } = relationLinkForces([node('leaf', 1), ...degrees.map(d => node(String(d), d))]);
  const links = degrees.map(d => link('leaf', String(d)));
  for (let i = 1; i < links.length; i++) {
    expect(distance(links[i])).toBeGreaterThan(distance(links[i - 1]));
    expect(strength(links[i])).toBeLessThan(strength(links[i - 1]));
  }
});

it('reserves extra space between two busy endpoints and stays symmetric after D3 resolves links', () => {
  const a = node('a', 24), b = node('b', 48);
  const { distance, strength } = relationLinkForces([a, b, node('leaf', 1)]);
  const forward = link('a', 'b'), reverse = { ...link('b', 'a'), source: b, target: a };
  expect(distance(forward)).toBeGreaterThan(distance(link('b', 'leaf')));
  expect(distance(forward)).toBeLessThan(distance(link('a', 'leaf')) + distance(link('b', 'leaf')));
  expect(distance(reverse)).toBe(distance(forward));
  expect(strength(reverse)).toBe(strength(forward));
});

it('caps the effect of extreme hubs while keeping their leaves attached', () => {
  const { distance, strength } = relationLinkForces([node('a', 1000), node('b', 10000), node('leaf', 1)]);
  expect(distance(link('a', 'leaf'))).toBe(distance(link('b', 'leaf')));
  expect(strength(link('a', 'leaf'))).toBe(strength(link('b', 'leaf')));
  expect(strength(link('b', 'leaf'))).toBeGreaterThan(0);
});
