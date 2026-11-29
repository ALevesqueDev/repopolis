<div align="center">

# Repopolis

**Fly through any GitHub repository as a 3D city at night.**

Folders become districts. Files become skyscrapers. Every lit window is real code.

[**Open Repopolis →**](https://pitaaupoulet.github.io/repopolis/) · [Try React](https://pitaaupoulet.github.io/repopolis/?repo=facebook/react) · [Try Linux (67,000 buildings)](https://pitaaupoulet.github.io/repopolis/?repo=torvalds/linux)

![Repopolis building the React repository as a night-time city](docs/demo.gif)

</div>

---

## What it does

Type `owner/repo`, or paste any GitHub URL. A few seconds later the repository rises out of the ground:

| In the repository | In the city |
| --- | --- |
| A folder | A district, raised one terrace per nesting level |
| A file | A building. Bigger file, wider and taller building |
| The file's language | The building's color (GitHub's own language colors) |
| The biggest top-level folders | Floating district labels |

Then explore it:

- **Orbit, pan and zoom** with the mouse or touch.
- **Hover** a building to see its path, language and size. **Click** it: the camera flies there, a beam of light marks it, and one click opens the file on GitHub.
- **Search** (`/`) highlights matching files and dims the rest: try `test`, `.css` or `hooks`.
- **Click a language** to light up only its buildings. It combines with search.
- **Tallest buildings** lists the biggest files; click one to fly to it.
- **Screenshot** saves a PNG. **Record clip** films an 8-second aerial orbit as a video, ready to post.
- **Copy link** shares the exact city: `?repo=owner/name`.

No install, no account, no server. Everything runs in your browser.

## Put your repository on the map

Add this badge to your README so visitors can fly through your code:

```markdown
[![View as a city](https://img.shields.io/badge/view%20as-a%20city-ffc46b?labelColor=05070f)](https://pitaaupoulet.github.io/repopolis/?repo=OWNER/REPO)
```

[![View as a city](https://img.shields.io/badge/view%20as-a%20city-ffc46b?labelColor=05070f)](https://pitaaupoulet.github.io/repopolis/?repo=PitaAuPoulet/repopolis)

## How it works

**Two API calls per city.** `GET /repos/{owner}/{repo}` gives the default branch, then `GET /git/trees/{branch}?recursive=1` returns every file path and size at once. Unauthenticated, GitHub allows 60 requests per hour, so about 30 cities per hour. For more, paste a personal access token in the side panel. It is kept in `sessionStorage` for the current tab only and is sent only to `api.github.com`.

**Squarified treemap layout.** The file tree is laid out with the squarified treemap algorithm (Bruls, Huizing & van Wijk, 2000). It keeps tiles close to square, so files become buildings instead of slivers. A file's footprint follows the square root of its size, so one 20 MB asset cannot swallow the city.

**One draw call for 70,000 buildings.** All buildings share one `THREE.InstancedMesh`; position, size and color are per-instance data. The Linux kernel (67,355 files) renders at the display's refresh rate on a desktop GPU.

**Shaders do the rest.** The building material is a `MeshStandardMaterial` patched with `onBeforeCompile`:

- the vertex shader raises each building from the ground, with a delay that grows with the distance from the center, so the city "builds itself";
- the fragment shader draws a grid of windows on every facade and lights a random subset with a hash function. Window size adapts to the typical building width, so small and huge repositories both look like cities;
- rooftops glow in the language color, and an `UnrealBloomPass` turns the lights into a night-time haze.

## Run it locally

### Prerequisites

- A browser with WebGL 2 (any recent Chrome, Edge, Firefox or Safari)
- [Node.js](https://nodejs.org/) **20 or newer**, only for the local server and the tests

The project has no build step and no npm dependencies. Three.js loads from the jsDelivr CDN, pinned to version 0.160.0. There is no `.env` file; if you ever add one, never commit it (it is already in `.gitignore`).

### Start

```bash
git clone https://github.com/PitaAuPoulet/repopolis.git
cd repopolis
npm start
```

Expected output:

```
Repopolis running at http://localhost:5173
```

Open http://localhost:5173. Add `?repo=owner/name` to open a specific repository.

### Test

```bash
npm test
```

Expected output (end of the report):

```
ℹ tests 27
ℹ suites 0
ℹ pass 27
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

The tests use Node's built-in `node:test` runner. They cover the treemap geometry (areas, bounds, no overlaps), the tree builder, the GitHub client (with a fake `fetch`: rate limit, 404, empty repository, network failure), input parsing and language colors.

### Deploy

Every push to `main` runs the tests and publishes the site to GitHub Pages (`.github/workflows/pages.yml`). Enable it once in **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Project structure

```
repopolis/
├── index.html           # HUD layout and the Three.js import map
├── src/
│   ├── main.js          # Loads a repository, drives panels, search, share, screenshot, video
│   ├── city.js          # Three.js scene: instancing, shaders, bloom, picking, camera flights
│   ├── layout.js        # Squarified treemap → districts and buildings
│   ├── tree.js          # Flat paths → folder tree with totals, languages, largest files
│   ├── github.js        # GitHub API client with readable errors
│   ├── languages.js     # Extension → language, Linguist colors, contrast lift
│   └── styles.css       # Night theme and glass panels
├── demo/                # Saved snapshot of facebook/react (used offline or when rate-limited)
├── tests/               # node:test suites
├── scripts/serve.js     # Zero-dependency dev server
└── .github/workflows/   # CI and GitHub Pages deployment
```

## Limitations

- **Very large repositories.** GitHub cuts the recursive tree at about 100,000 entries or 7 MB. For repositories like Linux, Repopolis says so and draws what GitHub sent.
- **Size is not complexity.** Height comes from bytes, not lines of code or churn. A big SVG is a tall tower.
- **Private repositories** need a token with read access.
- **Tiny files in huge repositories** can be too small to draw; the side panel shows how many.

## Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| Blank page, console says `Failed to load module script` | The page was opened as `file://`. Run `npm start` and open http://localhost:5173 |
| `Port 5173 is already in use` | Run `PORT=5174 npm start` (PowerShell: `$env:PORT=5174; npm start`) |
| "GitHub's limit of 60 requests per hour is reached" | Wait for the reset time shown, or add a personal access token in the side panel |
| "… was not found" | Check the spelling. Private repositories need a token |
| Black screen, no city | WebGL is disabled or unsupported. Enable hardware acceleration in your browser settings |
| **Record clip** says the browser cannot record | Safari does not support recording a WebGL canvas. Use Chrome, Edge or Firefox |

## Contributing

Ideas and pull requests are welcome: commit history as a time-lapse, lines of code as height, GitLab support. Please run `npm test` before opening a pull request and keep the project build-free.

If Repopolis made you say "wow", a ⭐ helps other people find it.

## License

[MIT](LICENSE) © André Levesque
