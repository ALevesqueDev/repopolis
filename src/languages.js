/**
 * File → language detection and colors.
 * Colors follow GitHub Linguist so the city matches the language bar people know from GitHub.
 */

const LANGUAGES = {
  JavaScript: { color: '#f1e05a', ext: ['js', 'mjs', 'cjs', 'jsx'] },
  TypeScript: { color: '#3178c6', ext: ['ts', 'tsx', 'mts', 'cts'] },
  Python: { color: '#3572A5', ext: ['py', 'pyi', 'pyx'] },
  Java: { color: '#b07219', ext: ['java'] },
  Kotlin: { color: '#A97BFF', ext: ['kt', 'kts'] },
  C: { color: '#555555', ext: ['c', 'h'] },
  'C++': { color: '#f34b7d', ext: ['cc', 'cpp', 'cxx', 'hpp', 'hh', 'hxx'] },
  'C#': { color: '#178600', ext: ['cs'] },
  Go: { color: '#00ADD8', ext: ['go'] },
  Rust: { color: '#dea584', ext: ['rs'] },
  Ruby: { color: '#701516', ext: ['rb', 'erb'] },
  PHP: { color: '#4F5D95', ext: ['php'] },
  Swift: { color: '#F05138', ext: ['swift'] },
  'Objective-C': { color: '#438eff', ext: ['m', 'mm'] },
  Dart: { color: '#00B4AB', ext: ['dart'] },
  Scala: { color: '#c22d40', ext: ['scala'] },
  Elixir: { color: '#6e4a7e', ext: ['ex', 'exs'] },
  Haskell: { color: '#5e5086', ext: ['hs'] },
  Lua: { color: '#000080', ext: ['lua'] },
  Zig: { color: '#ec915c', ext: ['zig'] },
  R: { color: '#198CE7', ext: ['r'] },
  Julia: { color: '#a270ba', ext: ['jl'] },
  Assembly: { color: '#6E4C13', ext: ['s', 'asm'] },
  Vue: { color: '#41b883', ext: ['vue'] },
  Svelte: { color: '#ff3e00', ext: ['svelte'] },
  HTML: { color: '#e34c26', ext: ['html', 'htm'] },
  CSS: { color: '#663399', ext: ['css'] },
  SCSS: { color: '#c6538c', ext: ['scss', 'sass', 'less'] },
  Shell: { color: '#89e051', ext: ['sh', 'bash', 'zsh', 'fish', 'ps1'] },
  Markdown: { color: '#083fa1', ext: ['md', 'mdx', 'rst', 'txt'] },
  JSON: { color: '#cbcb41', ext: ['json', 'jsonc', 'json5'] },
  YAML: { color: '#cb171e', ext: ['yml', 'yaml', 'toml'] },
  XML: { color: '#0060ac', ext: ['xml', 'plist', 'xsd'] },
  SQL: { color: '#e38c00', ext: ['sql'] },
  GraphQL: { color: '#e10098', ext: ['graphql', 'gql'] },
  SVG: { color: '#ff9a00', ext: ['svg'] },
  Image: { color: '#a0a7b4', ext: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'avif'] },
  Font: { color: '#8b95a7', ext: ['woff', 'woff2', 'ttf', 'otf', 'eot'] },
};

/** Files recognised by their full name rather than their extension. */
const FILENAMES = {
  dockerfile: 'Dockerfile',
  makefile: 'Makefile',
  'cmakelists.txt': 'CMake',
  'package-lock.json': 'Lockfile',
  'yarn.lock': 'Lockfile',
  'pnpm-lock.yaml': 'Lockfile',
  'cargo.lock': 'Lockfile',
  'poetry.lock': 'Lockfile',
  'go.sum': 'Lockfile',
  'gemfile.lock': 'Lockfile',
  license: 'Text',
  'license.md': 'Text',
};

const EXTRA = {
  Dockerfile: '#384d54',
  Makefile: '#427819',
  CMake: '#DA3434',
  Lockfile: '#6b7280',
  Text: '#9aa3b2',
  Other: '#7d8590',
};

/** Extension → language name, built once. */
const BY_EXTENSION = new Map();
for (const [name, { ext }] of Object.entries(LANGUAGES)) {
  for (const e of ext) BY_EXTENSION.set(e, name);
}

/**
 * Detect the language of a file from its path.
 * @param {string} path - e.g. "packages/react/src/React.js"
 * @returns {string} language name, "Other" when unknown
 */
export function detectLanguage(path) {
  const file = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (FILENAMES[file]) return FILENAMES[file];
  if (file.startsWith('dockerfile')) return 'Dockerfile';
  const dot = file.lastIndexOf('.');
  if (dot <= 0) return 'Other'; // no extension, or a dotfile like ".gitignore"
  return BY_EXTENSION.get(file.slice(dot + 1)) || 'Other';
}

/**
 * The display color of a language.
 * @param {string} language
 * @returns {string} hex color
 */
export function languageColor(language) {
  return LANGUAGES[language]?.color || EXTRA[language] || EXTRA.Other;
}

/**
 * Lift dark colors so they stay readable on a night-time city.
 * Linguist uses near-black for some languages (C is #555555, Lua is #000080).
 * Keeps the hue, raises lightness to at least `minLightness` (0..1).
 * @param {string} hex - "#rrggbb"
 * @param {number} [minLightness=0.5]
 * @returns {string} "#rrggbb"
 */
export function ensureVisible(hex, minLightness = 0.5) {
  const [h, s, l] = hexToHsl(hex);
  return l >= minLightness ? hex.toLowerCase() : hslToHex(h, s, minLightness);
}

function hexToHsl(hex) {
  const value = parseInt(hex.slice(1), 16);
  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h, s, l) {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const toHex = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${toHex(channel(h + 1 / 3))}${toHex(channel(h))}${toHex(channel(h - 1 / 3))}`;
}
