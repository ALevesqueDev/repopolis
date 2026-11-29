import { test } from 'node:test';
import assert from 'node:assert/strict';
import { squarify, layoutCity, fileWeight, districtPadding } from '../src/layout.js';
import { buildTree } from '../src/tree.js';

const EPS = 1e-6;
const rect = { x: 0, y: 0, w: 600, h: 400 };
const weights = [6, 6, 4, 3, 2, 2, 1];

const overlaps = (a, b) =>
  a.x + EPS < b.x + b.w && b.x + EPS < a.x + a.w && a.y + EPS < b.y + b.h && b.y + EPS < a.y + a.h;

test('tile areas are proportional to the weights', () => {
  const tiles = squarify(weights, rect);
  const total = weights.reduce((s, w) => s + w, 0);
  tiles.forEach((t, i) => {
    assert.ok(Math.abs(t.w * t.h - (weights[i] / total) * rect.w * rect.h) < 1e-6);
  });
});

test('tiles stay inside the rectangle and never overlap', () => {
  const tiles = squarify(weights, rect);
  for (const t of tiles) {
    assert.ok(t.x >= -EPS && t.y >= -EPS && t.x + t.w <= rect.w + EPS && t.y + t.h <= rect.h + EPS);
  }
  for (let i = 0; i < tiles.length; i++) {
    for (let j = i + 1; j < tiles.length; j++) assert.equal(overlaps(tiles[i], tiles[j]), false, `tiles ${i} and ${j} overlap`);
  }
});

test('the classic paper example produces near-square tiles', () => {
  const tiles = squarify(weights, rect);
  const worst = Math.max(...tiles.map((t) => Math.max(t.w / t.h, t.h / t.w)));
  assert.ok(worst < 3, `worst aspect ratio ${worst.toFixed(2)}`);
});

test('a single weight fills the whole rectangle', () => {
  assert.deepEqual(squarify([5], rect), [{ x: 0, y: 0, w: 600, h: 400 }]);
});

test('zero total weight returns empty tiles instead of NaN', () => {
  const tiles = squarify([0, 0], rect);
  assert.ok(tiles.every((t) => t.w === 0 && t.h === 0));
});

test('districtPadding is 5% of the short side, capped at 2.2', () => {
  assert.equal(districtPadding(20, 40), 1);
  assert.equal(districtPadding(500, 300), 2.2);
});

test('buildings never sit on a district street (the traffic lane)', () => {
  const files = Array.from({ length: 80 }, (_, i) => [`dir${i % 4}/f${i}.js`, 1000 + i * 90]);
  const { districts, buildings } = layoutCity(buildTree(files).root, 800);
  for (const d of districts) {
    const pad = districtPadding(d.w, d.d);
    for (const b of buildings.filter((x) => x.node.path.startsWith(`${d.node.path}/`))) {
      assert.ok(Math.abs(b.x - d.x) + b.w / 2 <= d.w / 2 - pad + EPS, b.node.path);
      assert.ok(Math.abs(b.z - d.z) + b.d / 2 <= d.d / 2 - pad + EPS, b.node.path);
    }
  }
});

test('fileWeight grows with size but sub-linearly', () => {
  assert.ok(fileWeight(10000) > fileWeight(100));
  assert.ok(fileWeight(1_000_000) / fileWeight(10_000) < 20);
  assert.ok(fileWeight(0) > 0);
});

test('layoutCity places every file inside the city bounds', () => {
  const files = [];
  for (let i = 0; i < 300; i++) files.push([`pkg${i % 7}/src/sub${i % 3}/file${i}.js`, 100 + i * 37]);
  const { root } = buildTree(files);
  const size = 1000;
  const { buildings, districts, hidden } = layoutCity(root, size);
  assert.equal(buildings.length + hidden, 300);
  assert.ok(districts.length > 0);
  for (const b of buildings) {
    assert.ok(Math.abs(b.x) + b.w / 2 <= size / 2 + EPS);
    assert.ok(Math.abs(b.z) + b.d / 2 <= size / 2 + EPS);
    assert.ok(b.w > 0 && b.d > 0);
  }
});

test('buildings of sibling files never overlap', () => {
  const files = Array.from({ length: 60 }, (_, i) => [`src/f${i}.ts`, (i + 1) * 500]);
  const { buildings } = layoutCity(buildTree(files).root, 500);
  const boxes = buildings.map((b) => ({ x: b.x - b.w / 2, y: b.z - b.d / 2, w: b.w, h: b.d }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) assert.equal(overlaps(boxes[i], boxes[j]), false);
  }
});
