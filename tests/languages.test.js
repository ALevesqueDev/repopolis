import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage, languageColor, ensureVisible } from '../src/languages.js';

test('detects languages from extensions, case-insensitively', () => {
  assert.equal(detectLanguage('src/App.TSX'), 'TypeScript');
  assert.equal(detectLanguage('lib/main.rs'), 'Rust');
  assert.equal(detectLanguage('a/b/c/script.py'), 'Python');
  assert.equal(detectLanguage('logo.svg'), 'SVG');
});

test('detects special file names', () => {
  assert.equal(detectLanguage('Dockerfile'), 'Dockerfile');
  assert.equal(detectLanguage('docker/Dockerfile.dev'), 'Dockerfile');
  assert.equal(detectLanguage('package-lock.json'), 'Lockfile');
  assert.equal(detectLanguage('Makefile'), 'Makefile');
});

test('dotfiles and unknown extensions are "Other"', () => {
  assert.equal(detectLanguage('.gitignore'), 'Other');
  assert.equal(detectLanguage('data.xyz'), 'Other');
  assert.equal(detectLanguage('LICENSE-MIT'), 'Other');
});

test('every language has a hex color', () => {
  for (const name of ['JavaScript', 'Lockfile', 'Other', 'Nope']) assert.match(languageColor(name), /^#[0-9a-fA-F]{6}$/);
});

test('ensureVisible lifts dark colors and keeps light ones', () => {
  assert.equal(ensureVisible('#f1e05a'), '#f1e05a');
  const lifted = ensureVisible('#000080'); // Lua navy
  assert.notEqual(lifted, '#000080');
  const v = parseInt(lifted.slice(1), 16);
  const brightest = Math.max((v >> 16) & 255, (v >> 8) & 255, v & 255);
  assert.ok(brightest >= 200, lifted);
  assert.equal(ensureVisible('#555555'), '#808080');
});
