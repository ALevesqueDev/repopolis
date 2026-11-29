<div align="center">

# 🌃 Repopolis

### Fly through any GitHub repository as a 3D city at night.

Folders become districts. Files become skyscrapers. Every building is a real file.

**[▶ Open Repopolis](https://alevesquedev.github.io/repopolis/)** &nbsp;·&nbsp; [React](https://alevesquedev.github.io/repopolis/?repo=facebook/react) &nbsp;·&nbsp; [VS Code](https://alevesquedev.github.io/repopolis/?repo=microsoft/vscode) &nbsp;·&nbsp; [Linux: 67,000 buildings](https://alevesquedev.github.io/repopolis/?repo=torvalds/linux)

[![CI](https://github.com/ALevesqueDev/repopolis/actions/workflows/ci.yml/badge.svg)](https://github.com/ALevesqueDev/repopolis/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-ffc46b?labelColor=05070f)](LICENSE)
![No install](https://img.shields.io/badge/install-none-ffc46b?labelColor=05070f)
![Runs in the browser](https://img.shields.io/badge/runs%20in-your%20browser-ffc46b?labelColor=05070f)

<img src="docs/react.jpg" alt="The React repository as a 3D night city in miniature mode: stepped skyscrapers with antennas, thousands of lit windows, yellow JavaScript and blue TypeScript districts" width="100%">

</div>

---

## What is this? (no coding knowledge needed)

Every app you use, from Instagram to Windows, is built from thousands of text files written by programmers. Those files are stored in folders, a bit like documents on your computer. On **GitHub**, the website where most of the world's code lives, such a collection of folders and files is called a **repository**.

A big repository can hold tens of thousands of files. Scrolling through a list of them tells you nothing about its shape: which parts are huge, which are tiny, which languages it is written in.

**Repopolis turns that list into a city you can fly through:**

| In the code | In the city |
| --- | --- |
| 📁 A folder | 🏙️ A neighborhood. Folders inside folders become raised terraces |
| 📄 A file | 🏢 A building. The bigger the file, the bigger the building |
| 🎨 The programming language | 🌈 The building's color (yellow for JavaScript, blue for TypeScript, …) |
| 📏 A huge file | 🗼 A skyscraper you can spot from across the city. The tallest ones get setbacks and a blinking antenna |

And the city is alive: cars drive along the streets between the neighborhoods, the windows glow, the skyline reflects on the wet ground, and stars shine above it.

You don't need an account or any install. Open the link, type the name of a project, and watch it rise from the ground.

<div align="center">
<img src="docs/demo.gif" alt="Animation: the camera dives from the sky while the React city builds itself, then Miniature mode turns it into a scale model" width="100%">
<br><sub>The camera dives in while the city builds itself from the center outwards, then Miniature mode turns it into a scale model.</sub>
</div>

## Try it in 10 seconds

1. Open **[alevesquedev.github.io/repopolis](https://alevesquedev.github.io/repopolis/)**.
2. Type a project name such as `facebook/react`, or paste any GitHub link, and press **Build city**.
3. **Drag** to turn around the city, **scroll** to zoom, **right-drag** to move sideways.
4. **Click a building** to fly to it and see which file it is. One more click opens that file on GitHub.

## Features

| | |
| --- | --- |
| 🔍 **Search** | Press `/` and type `test`, `.css` or any word: matching buildings stay lit, the rest of the city goes dark. |
| 🎨 **Language filter** | Click a language to light up only its buildings. Combine it with search. |
| 🗼 **Tallest buildings** | The biggest files of the project, one click away. |
| 🔦 **Light beam** | The selected building gets a beam of light so you never lose it. |
| 🔭 **Miniature mode** | A tilt-shift blur turns the city into what looks like a scale model. Perfect for screenshots. |
| 🌃 **Living city** | Traffic on the streets, blinking aviation lights, a reflection on the wet ground, stars and a moon. |
| 🎬 **Cinematic intro** | Each city opens with the camera diving from the sky while the buildings rise. |
| 📸 **Screenshot** | Save the current view as a PNG image. |
| 🎬 **Record clip** | Film an 8-second aerial orbit of the city as a video (WebM, or MP4 where WebM is not available), ready to post. |
| 🔗 **Share link** | The address contains the project (`?repo=owner/name`). Send it and others see the same city. |
| 📴 **Works offline** | If GitHub is unreachable, the React city still loads from a saved snapshot. |

<table>
<tr>
<td width="50%"><img src="docs/skyline.jpg" alt="Street-level view of the VS Code repository: towers covered in lit windows above glowing terraces"><br><sub><b>VS Code</b> from the street: 21,889 files, 2,000 cars.</sub></td>
<td width="50%"><img src="docs/linux.jpg" alt="The Linux kernel as a city of 67,000 buildings"><br><sub><b>Linux kernel</b>: 67,355 files, 4,119 folders, one city.</sub></td>
</tr>
</table>

## Put your project on the map

Add this badge to your own README so visitors can fly through your code. Replace `OWNER/REPO` with your repository:

```markdown
[![View as a city](https://img.shields.io/badge/view%20as-a%20city-ffc46b?labelColor=05070f)](https://alevesquedev.github.io/repopolis/?repo=OWNER/REPO)
```

It looks like this: [![View as a city](https://img.shields.io/badge/view%20as-a%20city-ffc46b?labelColor=05070f)](https://alevesquedev.github.io/repopolis/?repo=ALevesqueDev/repopolis)

## Privacy and safety

- **Nothing is uploaded and nothing is tracked.** There is no server, no analytics and no cookie.
- Your browser only talks to **api.github.com** (to read the public list of files) and Google Fonts (**fonts.googleapis.com** and **fonts.gstatic.com**, for the typefaces). The 3D engine, Three.js, ships inside this repository.
- **Optional token:** GitHub allows 60 requests per hour without an account, about 30 cities. If you hit that limit, you can paste a personal access token. It stays in the current browser tab (`sessionStorage`), is sent only to `api.github.com`, and disappears when you close the tab.
- File names and descriptions coming from GitHub are always displayed as text, never run as code.

---

## For developers

### How it works

**Two API calls per city.** `GET /repos/{owner}/{repo}` returns the default branch. `GET /git/trees/{branch}?recursive=1` then returns every file path and size in one response.

**Squarified treemap.** The folder tree is laid out with the squarified treemap algorithm (Bruls, Huizing & van Wijk, 2000), which keeps tiles close to square so files become buildings, not slivers. A footprint follows the square root of the file size, so a single 20 MB asset cannot swallow the city. Height follows the cube root of the size. A footprint is never wider than about its height, so a repository with three files becomes three towers on a plaza rather than three flat slabs.

**One draw call for 67,000 buildings.** Every building part is an instance of a single `THREE.InstancedMesh`. Position, size, color, rise delay and ground level are per-instance data. The tallest buildings (about the top 6%) are split into three stacked tiers, and the very tallest also get an antenna; the picker maps every part back to its file. On a desktop GPU the Linux kernel (76,000 parts) renders at the display's refresh rate.

**Shaders do the rest.** The building material is a `MeshStandardMaterial` patched with `onBeforeCompile`:

- the **vertex shader** grows each building out of its terrace, all setbacks together, with a delay that increases with distance from the center;
- the **fragment shader** draws an anti-aliased window grid (`fwidth`) and lights a random subset with a hash function. When a window becomes smaller than a pixel it melts into its average brightness instead of flickering. Window size follows the median building width;
- facades get a contact shadow at street level and a vertical gradient, rooftops glow in the language color.

**A living night scene.**

- **Reflection:** the same instanced city is drawn a second time, flipped (`scale.y = -1`), under a semi-transparent ground, fading with depth. It shares every GPU buffer with the real city.
- **Traffic:** about 2,000 cars, each a head point and two trail points, drive around the street that rings each district of the first three folder levels. Their positions are computed in the vertex shader from time, so the CPU does nothing per frame.
- **Sky:** twinkling stars, a moon sprite, and blinking aviation lights on the antennas. The aviation lights fade into the fog exactly like the buildings, so distant ones never float alone.
- **Post-processing:** a 4× multisampled render target keeps edges smooth through the effects chain, then bloom, an optional two-pass tilt-shift blur (Miniature), and a grade with vignette and cool shadows.

Cities with more than 45,000 buildings skip the reflection and use fewer cars (Linux has 465 instead of about 2,000), so they stay smooth.

### Run it locally

**Prerequisites**

- A browser with WebGL 2. Repopolis is developed and tested in Chrome; recent Edge, Firefox and Safari support WebGL 2 as well
- [Node.js](https://nodejs.org/) **20 or newer**, only for the local server and the tests

There is no build step and no npm dependency. Three.js 0.160.0 is vendored in `vendor/three/` (MIT license included). There is no `.env` file; if you ever add one, never commit it (it is already in `.gitignore`).

```bash
git clone https://github.com/ALevesqueDev/repopolis.git
cd repopolis
npm start
```

Expected output:

```
Repopolis running at http://localhost:5173
```

Open http://localhost:5173 and add `?repo=owner/name` to open a specific repository. Add `&debug` to expose the scene as `window.repopolis` in the browser console. The dev server only listens on `127.0.0.1`.

### Tests

```bash
npm test
```

Expected output (end of the report):

```
ℹ tests 29
ℹ suites 0
ℹ pass 29
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

The suites use Node's built-in `node:test` runner and cover the treemap geometry (areas, bounds, no overlaps, no building on a street), the tree builder, the GitHub client with a fake `fetch` (rate limit, 404, empty repository, network failure), input parsing (including path-traversal attempts like `owner/..`) and language colors.

### Deploy

Every push to `main` runs the tests and publishes the site to GitHub Pages through `.github/workflows/pages.yml`.

### Project structure

```
repopolis/
├── index.html           # HUD layout and the import map
├── src/
│   ├── main.js          # Loads a repository; panels, search, share, screenshot, video
│   ├── city.js          # Three.js scene: instancing, shaders, reflection, picking, camera flights
│   ├── effects.js       # Post-processing shaders, stars, moon, traffic, antenna lights
│   ├── layout.js        # Squarified treemap → districts and buildings
│   ├── tree.js          # Flat paths → folder tree with totals, languages, largest files
│   ├── github.js        # GitHub API client with readable errors
│   ├── languages.js     # Extension → language, GitHub Linguist colors, contrast lift
│   └── styles.css       # Night theme and glass panels
├── vendor/three/        # Three.js 0.160.0 (only the modules used)
├── demo/                # Saved snapshot of facebook/react for offline use
├── docs/                # README images
├── tests/               # node:test suites
├── scripts/serve.js     # Zero-dependency dev server
└── .github/workflows/   # CI and GitHub Pages deployment
```

### Limitations

- **Very large repositories:** GitHub cuts the recursive tree at about 100,000 entries or 7 MB. For projects like Linux, Repopolis says so and draws what GitHub sent.
- **Size is not complexity:** height comes from bytes, not lines of code. A big image is a tall tower.
- **Private repositories** need a token with read access.
- **Tiny files in huge repositories** can be too small to draw; the side panel shows how many.

### Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| Blank page, console says `Failed to load module script` | The page was opened as `file://`. Run `npm start` and open http://localhost:5173 |
| `Port 5173 is already in use` | Run `PORT=5174 npm start` (PowerShell: `$env:PORT=5174; npm start`) |
| "GitHub's limit of 60 requests per hour is reached" | Wait for the reset time shown, or add a personal access token in the side panel |
| "… was not found" | Check the spelling. Private repositories need a token |
| Black screen, no city | WebGL is disabled. Turn on hardware acceleration in your browser settings |
| **Record clip** says the browser cannot record | The browser cannot record a canvas as WebM or MP4. Chrome, Edge and Firefox save WebM; browsers that only record MP4 save an .mp4 file |

### Contributing

Ideas and pull requests are welcome: commit history as a time-lapse, lines of code as height, GitLab support. Please run `npm test` before opening a pull request and keep the project build-free.

## More tools

Free and open source, like this one.

| Tool | What it does |
| --- | --- |
| [**hotspots**](https://github.com/ALevesqueDev/hotspots) | Find where the bugs of tomorrow live: a heat map of your code from its git history |
| [**rewind**](https://github.com/ALevesqueDev/rewind) | Watch any file in your git history write itself, then export it as a GIF |
| [**codemetro**](https://github.com/ALevesqueDev/codemetro) | Your codebase as a metro map, interactive or as an SVG poster |
| [**codegraveyard**](https://github.com/ALevesqueDev/codegraveyard) | Find the dead code in your JS/TS project and visit it in a graveyard |
| [**Unlocate**](https://github.com/ALevesqueDev/unlocate) | See what your photos reveal (GPS location, date, device), then remove it |

---

<div align="center">

**If Repopolis made you say "wow", a ⭐ helps other people find it.**

[MIT](LICENSE) © André Levesque

</div>
