/**
 * Repopolis — page controller: loads a repository, builds the city, drives the panels.
 */
import { City, CITY_SIZE } from './city.js';
import { fetchRepository, parseRepoInput } from './github.js';
import { buildTree, languageBreakdown, largestFiles } from './tree.js';
import { layoutCity } from './layout.js';
import { ensureVisible, languageColor } from './languages.js';

const DEFAULT_REPO = 'facebook/react';
const SNAPSHOT = { key: 'facebook/react', url: 'demo/facebook-react.json' };
const TOKEN_KEY = 'repopolis:token';
const $ = (id) => document.getElementById(id);

let current = null;        // { owner, repo, branch, ... }
let tree = null;
let languages = [];
let activeLanguage = null;
let loadController = null;

const city = new City($('stage'), {
  onHover: showTooltip,
  onSelect: showSelection,
});
// Add ?debug to the URL to drive the scene from the browser console (window.repopolis).
if (new URLSearchParams(location.search).has('debug')) window.repopolis = city;

/* ------------------------------------------------------------ loading */

/**
 * Fetch a repository and turn it into a city.
 * @param {string} input - "owner/repo" or a GitHub URL
 */
async function loadRepo(input) {
  let owner;
  let repo;
  try {
    ({ owner, repo } = parseRepoInput(input));
  } catch (error) {
    showError(error.message);
    return;
  }
  loadController?.abort();
  loadController = new AbortController();
  $('repoInput').value = `${owner}/${repo}`;
  hideError();
  showLoader(`Fetching the file tree of ${owner}/${repo}…`);

  let data;
  let notice = '';
  try {
    data = await fetchRepository(owner, repo, { token: readToken(), signal: loadController.signal });
  } catch (error) {
    if (error.name === 'AbortError') return;
    const isDefault = `${owner}/${repo}`.toLowerCase() === SNAPSHOT.key;
    if (isDefault && (error.rateLimited || error.status === 0)) {
      // The showcase repository always works, even offline or rate-limited.
      try {
        data = await (await fetch(SNAPSHOT.url)).json();
        notice = `Showing a saved snapshot (${data.snapshot}). ${error.message}`;
      } catch (snapshotError) {
        hideLoader();
        showError(`${error.message} The offline snapshot could not be loaded either (${snapshotError.message}).`, error.rateLimited);
        return;
      }
    } else {
      hideLoader();
      showError(error.message, error.rateLimited);
      return;
    }
  }

  showLoader(`Laying out ${data.files.length.toLocaleString('en-US')} files…`);
  await nextFrame(); // let the loader paint before the heavy synchronous work

  const built = buildTree(data.files);
  const layout = layoutCity(built.root, CITY_SIZE);
  current = data;
  tree = built;
  languages = languageBreakdown(built.root);
  activeLanguage = null;
  city.build(layout);
  showTooltip(null); // the previous city's hover tooltip must not survive the switch

  renderRepoCard(data, built, layout.hidden, notice);
  renderLanguages();
  renderLargest();
  $('search').value = '';
  $('searchCount').textContent = '';
  showSelection(null);
  setTourButton(true);

  const url = new URL(location.href);
  url.searchParams.set('repo', `${data.owner}/${data.repo}`);
  history.replaceState(null, '', url);
  document.title = `${data.owner}/${data.repo} · Repopolis`;
  hideLoader();
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

function readToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (error) { console.warn(`Token storage unavailable: ${error.message}`); return ''; }
}

/* ------------------------------------------------------------ panels */

function renderRepoCard(data, built, hidden, notice) {
  const repoUrl = `https://github.com/${data.owner}/${data.repo}`;
  $('repoName').innerHTML = `<a href="${esc(repoUrl)}" target="_blank" rel="noopener">${esc(data.owner)}/<b>${esc(data.repo)}</b></a>`;
  $('repoDescription').textContent = data.description || 'No description.';
  $('repoStats').innerHTML = [
    ['★', compact(data.stars), 'stars'],
    ['', built.fileCount.toLocaleString('en-US'), 'files'],
    ['', built.folderCount.toLocaleString('en-US'), 'folders'],
    ['', formatBytes(built.totalSize), 'of code and assets'],
  ].map(([icon, value, label]) => `<div><b>${icon ? `${icon} ` : ''}${value}</b><span>${label}</span></div>`).join('');

  const notes = [];
  if (notice) notes.push(notice);
  if (data.truncated) notes.push('GitHub returned a partial file list for this very large repository. The city shows what it sent.');
  if (hidden) notes.push(`${hidden.toLocaleString('en-US')} tiny files are too small to draw at this scale.`);
  $('repoNotes').innerHTML = notes.map((n) => `<p>${esc(n)}</p>`).join('');
  $('repoBranch').textContent = data.branch;
}

function renderLanguages() {
  const total = tree.totalSize || 1;
  const top = languages.slice(0, 8);
  $('langBar').innerHTML = top
    .map((l) => `<i style="width:${((l.size / total) * 100).toFixed(2)}%;background:${colorOf(l.language)}" title="${esc(l.language)}"></i>`)
    .join('');
  $('langList').innerHTML = top.map((l) => `
    <li><button type="button" data-lang="${esc(l.language)}" aria-pressed="${l.language === activeLanguage}">
      <i style="background:${colorOf(l.language)}"></i>
      <span class="name">${esc(l.language)}</span>
      <span class="pct">${percent(l.size / total)}</span>
    </button></li>`).join('');
}

function renderLargest() {
  $('largest').innerHTML = largestFiles(tree.root, 6).map((file) => `
    <li><button type="button" data-path="${esc(file.path)}">
      <i style="background:${colorOf(file.language)}"></i>
      <span class="name"><b>${esc(file.name)}</b><small>${esc(file.parent?.path || '/')}</small></span>
      <span class="pct">${formatBytes(file.size)}</span>
    </button></li>`).join('');
}

function showSelection(building) {
  const card = $('selection');
  if (!building) { card.hidden = true; return; }
  const { node } = building;
  const fileUrl = `https://github.com/${current.owner}/${current.repo}/blob/${encodeURIComponent(current.branch)}/${node.path.split('/').map(encodeURIComponent).join('/')}`;
  $('selName').textContent = node.name;
  $('selPath').textContent = node.path;
  $('selMeta').innerHTML = `<span><i style="background:${colorOf(node.language)}"></i>${esc(node.language)}</span><span>${formatBytes(node.size)}</span><span>${node.depth - 1} folder${node.depth === 2 ? '' : 's'} deep</span>`;
  $('selOpen').href = fileUrl;
  card.hidden = false;
}

function showTooltip(building, event) {
  const tip = $('tooltip');
  if (!building || !event) { tip.hidden = true; return; }
  tip.innerHTML = `<b>${esc(building.node.name)}</b><span>${esc(building.node.path)}</span><span>${esc(building.node.language)} · ${formatBytes(building.node.size)}</span>`;
  tip.hidden = false;
  const flip = event.clientX > window.innerWidth - 320;
  tip.style.transform = `translate(${flip ? event.clientX - tip.offsetWidth - 16 : event.clientX + 16}px, ${event.clientY + 16}px)`;
}

/* ------------------------------------------------------------ filters */

function applyFilter() {
  const query = $('search').value.trim().toLowerCase();
  if (!query && !activeLanguage) {
    city.setFilter(null);
    $('searchCount').textContent = '';
    return;
  }
  const matches = city.setFilter((node) =>
    (!query || node.path.toLowerCase().includes(query)) && (!activeLanguage || node.language === activeLanguage));
  $('searchCount').textContent = `${matches.toLocaleString('en-US')} match${matches === 1 ? '' : 'es'}`;
}

/* ------------------------------------------------------------ feedback */

function showLoader(text) { $('loaderText').textContent = text; $('loader').hidden = false; }
function hideLoader() { $('loader').hidden = true; }

function showError(message, offerToken = false) {
  $('errorText').textContent = message;
  $('error').hidden = false;
  if (offerToken) $('tokenBox').open = true;
}
function hideError() { $('error').hidden = true; }

let toastTimer = null;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2600);
}

function setTourButton(on) {
  $('tour').setAttribute('aria-pressed', String(on));
  $('tour').textContent = on ? 'Pause tour' : 'Tour';
}

/* ------------------------------------------------------------ events */

$('repoForm').addEventListener('submit', (event) => {
  event.preventDefault();
  loadRepo($('repoInput').value);
});

$('examples').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-repo]');
  if (button) loadRepo(button.dataset.repo);
});

let searchTimer = null;
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(applyFilter, 140);
});
$('search').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  // Enter flies to the biggest matching file.
  const query = $('search').value.trim().toLowerCase();
  const index = city.buildings.reduce((best, b, i) => {
    const ok = b.node.path.toLowerCase().includes(query) && (!activeLanguage || b.node.language === activeLanguage);
    return ok && (best < 0 || b.node.size > city.buildings[best].node.size) ? i : best;
  }, -1);
  if (index >= 0) city.select(index);
});

$('langList').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-lang]');
  if (!button) return;
  activeLanguage = activeLanguage === button.dataset.lang ? null : button.dataset.lang;
  renderLanguages();
  applyFilter();
});

$('largest').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-path]');
  if (!button) return;
  const index = city.buildings.findIndex((b) => b.node.path === button.dataset.path);
  if (index >= 0) city.select(index);
  else toast('This file is too small to be drawn.');
});

$('selClose').addEventListener('click', () => city.select(-1));
$('selCopy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('selPath').textContent);
    toast('Path copied');
  } catch (error) {
    toast(`Copy failed: ${error.message}`);
  }
});

$('tour').addEventListener('click', () => {
  const on = $('tour').getAttribute('aria-pressed') !== 'true';
  city.setAutoRotate(on);
  setTourButton(on);
});
city.controls.addEventListener('start', () => setTourButton(false));

$('home').addEventListener('click', () => { city.select(-1); city.flyHome(); });

$('mini').addEventListener('click', () => {
  const on = $('mini').getAttribute('aria-pressed') !== 'true';
  city.setMiniature(on);
  $('mini').setAttribute('aria-pressed', String(on));
});

$('shot').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = city.screenshot();
  link.download = `repopolis-${current?.owner || 'city'}-${current?.repo || ''}.png`;
  link.click();
  toast('Screenshot saved');
});

/**
 * Film an 8-second orbit of the city and download it as a video.
 * canvas.captureStream() turns the WebGL canvas into a live video track; MediaRecorder encodes it.
 * WebM is preferred (Chrome, Edge, Firefox); MP4 is the fallback for browsers that only record MP4.
 */
const CLIP_SECONDS = 8;
const CLIP_FORMATS = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
$('rec').addEventListener('click', () => {
  const canvas = city.renderer.domElement;
  const mimeType = CLIP_FORMATS.find((type) => window.MediaRecorder?.isTypeSupported(type));
  if (!canvas.captureStream || !mimeType) {
    toast('This browser cannot record the canvas. Try Chrome, Edge or Firefox.');
    return;
  }
  const container = mimeType.split(';')[0]; // "video/webm" or "video/mp4"
  const extension = container === 'video/mp4' ? 'mp4' : 'webm';
  const button = $('rec');
  button.disabled = true;
  city.select(-1);
  city.flyHome(0.8);

  setTimeout(() => {
    const stream = canvas.captureStream(60);
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 });
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      city.controls.autoRotateSpeed = 0.35;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(chunks, { type: container }));
      link.download = `repopolis-${current?.owner || 'city'}-${current?.repo || ''}.${extension}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      button.disabled = false;
      button.textContent = 'Record clip';
      toast('Clip saved. Post it anywhere.');
    };
    city.controls.autoRotateSpeed = 2.6; // about a quarter turn in 8 s
    city.setAutoRotate(true);
    setTourButton(true);
    recorder.start();
    let left = CLIP_SECONDS;
    button.textContent = `Recording ${left}s`;
    const countdown = setInterval(() => {
      left -= 1;
      button.textContent = `Recording ${left}s`;
      if (left <= 0) { clearInterval(countdown); recorder.stop(); }
    }, 1000);
  }, 900);
});

$('share').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Link copied. Anyone can open this city.');
  } catch (error) {
    toast(`Copy failed: ${error.message}`);
  }
});

$('tokenForm').addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    sessionStorage.setItem(TOKEN_KEY, $('token').value.trim());
    toast('Token saved for this tab only.');
    $('tokenBox').open = false;
    if (current || $('repoInput').value) loadRepo($('repoInput').value);
  } catch (error) {
    toast(`Could not save the token: ${error.message}`);
  }
});

$('errorClose').addEventListener('click', hideError);

document.addEventListener('keydown', (event) => {
  const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  if (event.key === '/' && !typing) { event.preventDefault(); $('search').focus(); }
  if (event.key === 'Escape') {
    city.select(-1);
    if (typing) document.activeElement.blur();
  }
});

/* ------------------------------------------------------------ helpers */

function colorOf(language) { return ensureVisible(languageColor(language), 0.52); }

function esc(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function compact(n) {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

function percent(ratio) {
  const p = ratio * 100;
  return p < 1 ? '<1%' : `${p.toFixed(p < 10 ? 1 : 0)}%`;
}

/* ------------------------------------------------------------ boot */

loadRepo(new URLSearchParams(location.search).get('repo') || DEFAULT_REPO);
