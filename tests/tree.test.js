import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree, languageBreakdown, largestFiles } from '../src/tree.js';

const files = [
  ['README.md', 1200],
  ['src/index.js', 3000],
  ['src/utils/math.js', 800],
  ['src/utils/strings.ts', 500],
  ['docs/logo.png', 9000],
];

test('builds folders from paths and counts them', () => {
  const { root, folderCount, fileCount, totalSize } = buildTree(files);
  assert.equal(fileCount, 5);
  assert.equal(folderCount, 3); // src, src/utils, docs
  assert.equal(totalSize, 14500);
  const src = root.children.find((c) => c.name === 'src');
  assert.equal(src.isDir, true);
  assert.equal(src.size, 4300);
  assert.equal(src.fileCount, 3);
});

test('children are sorted largest first', () => {
  const { root } = buildTree(files);
  assert.deepEqual(root.children.map((c) => c.name), ['docs', 'src', 'README.md']);
});

test('files know their depth, parent and language', () => {
  const { root } = buildTree(files);
  const utils = root.children.find((c) => c.name === 'src').children.find((c) => c.name === 'utils');
  const strings = utils.children.find((c) => c.name === 'strings.ts');
  assert.equal(strings.depth, 3);
  assert.equal(strings.parent, utils);
  assert.equal(strings.language, 'TypeScript');
});

test('language breakdown sums bytes per language', () => {
  const breakdown = languageBreakdown(buildTree(files).root);
  assert.deepEqual(breakdown.map((l) => l.language), ['Image', 'JavaScript', 'Markdown', 'TypeScript']);
  assert.equal(breakdown.find((l) => l.language === 'JavaScript').size, 3800);
  assert.equal(breakdown.find((l) => l.language === 'JavaScript').files, 2);
});

test('largestFiles returns the n biggest files', () => {
  assert.deepEqual(largestFiles(buildTree(files).root, 2).map((f) => f.path), ['docs/logo.png', 'src/index.js']);
});

test('handles 20,000 files in a deep tree quickly', () => {
  const many = Array.from({ length: 20000 }, (_, i) => [`a/b${i % 50}/c${i % 13}/d${i % 5}/file${i}.js`, i]);
  const start = performance.now();
  const { fileCount } = buildTree(many);
  assert.equal(fileCount, 20000);
  assert.ok(performance.now() - start < 1500);
});
