# Open tools registry

2026-12-01, the open tools order ("add what we can, scan to see what we have already"). Writer: the Claude chat that
received the order, on `claude/open-tools-registry` (a draft pull request into `r13/integration`). Merge, publish, tags,
deployment and the global install stay on HOLD.

## What was added

`src/opentools/registry.ts` names 20 open-source command-line tools the stack research of 2026-10-26 picked for Timmy's
work areas. The integration catalog (`src/capabilities/catalog.ts`, `GET /api/catalog`) reads it as one more registry,
`opentools`, and the Integrations page lists it as **Open tools**.

For each tool the registry holds: its licence, its source repository, how an agent drives it, what it reads, writes,
contacts or listens on, the one step that installs it, and what its output is not.

## What an entry claims

| Fact | What it means here |
|---|---|
| researched | It is named in the registry with the fields above. Nothing more. |
| installed | Its program is on the PATH of the computer Timmy runs on. It was looked up, not run. Its version is not read. |
| configured | "No account or key", or "not read here" when it needs a key, a certificate or a model file. |
| discovered | Not read: nothing is listed live. |
| callable | **No, for every entry.** No Timmy operation starts any of these tools. |
| verified here | Not read: no receipt names one, because nothing in Timmy runs one. |

Each entry is `metadataOnly`: it has no adapter, offers no operation, and is never a Workspace node or a Control Room
choice. The registry adds no dependency to `package.json` and nothing to the npm package beyond its own module.

## The tools

| Tool | Area | Program | Licence | Install step |
|---|---|---|---|---|
| DuckDB | proof | `duckdb` | MIT | `brew install duckdb` |
| C2PA Content Credentials (c2patool) | proof | `c2patool` | Apache-2.0 OR MIT | `brew install c2patool` |
| Sigstore cosign | proof | `cosign` | Apache-2.0 | `brew install cosign` |
| glTF-Transform | 3D | `gltf-transform` | MIT | `npm install --global @gltf-transform/cli` |
| F3D | 3D | `f3d` | BSD-3-Clause | `brew install f3d` |
| COLMAP | 3D | `colmap` | BSD-3-Clause | `brew install colmap` |
| PySceneDetect | video | `scenedetect` | BSD-3-Clause | `uv tool install "scenedetect[opencv]"` |
| whisper.cpp | video | `whisper-cli` or `whisper-cpp` | MIT | `brew install whisper-cpp` |
| OpenTimelineIO tools | video | `otioconvert` | Apache-2.0 | `uv tool install opentimelineio` |
| MLT (melt) | video | `melt` | LGPL-2.1-only | `brew install mlt` |
| MediaMTX | live | `mediamtx` | MIT | `brew install mediamtx` |
| LiveKit server | live | `livekit-server` | Apache-2.0 | `brew install livekit` |
| ImageMagick | image | `magick` | ImageMagick | `brew install imagemagick` |
| libvips | image | `vips` | LGPL-2.1-or-later | `brew install vips` |
| Inkscape | image | `inkscape` | GPL-3.0-or-later | `brew install --cask inkscape` |
| Typst | documents | `typst` | Apache-2.0 | `brew install typst` |
| Pandoc | documents | `pandoc` | GPL-2.0-or-later | `brew install pandoc` |
| D2 | documents | `d2` | MPL-2.0 | `brew install d2` |
| VHS | terminal | `vhs` | MIT | `brew install vhs` |
| llama.cpp | models | `llama-server` | MIT | `brew install llama.cpp` |

Licences are the Homebrew formula's declared licence, read on 2026-12-01, except glTF-Transform, PySceneDetect,
OpenTimelineIO and Inkscape, which are the project's own statement as read for the 2026-10-26 research. A licence can
change with a release. Homebrew's DuckDB formula is 2.0.1; the tech scan of 2026-10-11 advised staying on 1.5 until 2.0's
storage changes settle, so read the journal with it and do not let it write Timmy's stores.

## Not in this registry, on purpose

A tool another registry already owns is not named again, so it cannot have two states:

- FFmpeg and OpenCV: VoxVision (`src/vox/tools.ts`).
- Rerun, Viser, FiftyOne: the viewer layers (`src/vox/layers.ts`).
- Blender, OpenSCAD, FreeCAD: the native engines (`src/native/index.ts`).
- Brush, KIRI, gsplat: the spatial tools (`src/spatial/tools.ts`).
- upmd: the workflow runner (`src/workflows/upmd.ts`).

Also left out: tools with no program to look up (libraries such as React Flow, ELK.js, dotLottie, axe-core), model
weights, and desktop apps with no command-line entry.

## How a tool becomes callable

1. Write its adapter as a Timmy job, the way `src/spatial/jobs.ts` does: bounded inputs, cancellation, a result read
   back from the tool's own output.
2. Give its runs a receipt kind, and seal a real run.
3. Give the catalog entry its operation, its adapter and its `verified` fact from the receipts.

Until all three exist the entry stays as it is. A found program is not a working integration.

## Checks run for this change (cloud sandbox, Linux, Node 24.23.0)

- `tests/opentools-registry.test.ts`: 6 passed. Each tool is complete; a program is looked up and never run; found is
  installed and nothing more; no path appears in the words; no tool another registry owns is named; the table above is
  the registry's, row for row.
- `tests/timmy-app-opentools-browser.test.ts`: 3 passed, against the real companion with a FAKE PATH holding two empty
  executables. All 20 rows are listed; the two found say installed; none is callable; a row's details stay inside the
  row at 1440 × 900 and 390 × 844.
- `tests/catalog.test.ts` (registry list updated) and the existing Integrations browser test: passed.
- `tsc --noEmit` and `tsgo --noEmit`: exit 0.

### A layout fault this change found and fixed

`companion/timmy-app/src/pages/tools.css` set the catalog's fact list to one column, but `app.css`'s two-column
`.ta-facts` rule loads later and won the equal-specificity tie. Every second fact sat in a second column. Read on the
base revision `dfc697ab`: at 390 px wide that column was 0 px, and an opened row's details were 4,924 to 5,670 px tall
for the three rows measured (`spatial:kiri`, `native:blender`, `provider:openai`). The selector is now
`.ta-facts.tx-cat-facts`. The new browser test fails on the old stylesheet and passes on the new one.

- The catalog, inventory, spatial-jobs and app-page tests together (24 files): 113 passed, 4 skipped, 5 failed. The 5
  failures are in three files and fail the same way on the base revision in the same sandbox (next section).
- The full suite was not run for this change.

### Seen on the base revision, not changed here

Each was run on `dfc697ab` and on this branch, one file at a time, in the same Linux sandbox, with the same result:

- `tests/timmy-app-workflow-browser.test.ts`: 1 failed (`expected 'no' to be 'yes'`, line 87).
- `tests/timmy-app-control-targets-browser.test.ts`: 1 failed (a 30 s wait for a selector, line 78).
- `tests/timmy-app-agent-browser.test.ts`: 3 failed (30 s waits, lines 102, 121, 148).
- With `TIMMY_G_SHOTS` set, `tests/timmy-app-integrations-browser.test.ts` times out in its capture helper
  (`scrollIntoViewIfNeeded`, 30 s). Without that variable it passes.

Their cause was not investigated. The sandbox is not the Mac the review builds are qualified on.

## Four tools run by hand in the cloud sandbox

These runs are **outside Timmy**: no job, no receipt. They check the registry's install step and control surface, and
that each tool reads something Timmy wrote. They say nothing about the operator's computers.

| Tool (version run) | Installed with | Input | Predicted | Observed |
|---|---|---|---|---|
| OpenTimelineIO 0.18.1 (`otiostat`) | the registry's step | `studio/timmy-promo-v2/promo.validated.otio`, a timeline in this repository | it parses | parsed; 1 track, 3 clips, 216 frames at 24 fps (00:00:09:00); exit 0 |
| DuckDB 2.0.1 | `uv tool install duckdb-cli` (not the registry's Homebrew step: Linux) | `lanes/factory/seals.jsonl` | 3 rows (`wc -l` says 3) | 3 rows; subjects `omma.prediction`, `factory.c2b`, `factory.c2-panes`, all `ok`; exit 0 |
| glTF-Transform 4.5.1 | `npm install` of `@gltf-transform/cli` into a folder (not `--global`) | a SYNTHETIC one-triangle GLB made for the check | 3 vertices, bounds 0,0,0 to 1,1,0, valid | `inspect`: 3 vertices, those bounds; `validate`: exit 0. A file with a GLB header and no body: `validate` exit 1 |
| PySceneDetect 0.7.3 | the registry's step | a SYNTHETIC 7-second clip: red 2 s, blue 3 s, green 2 s, 24 fps | cuts at 2.000 s and 5.000 s | 3 scenes; cuts at 00:00:02.000 and 00:00:05.000 |

The other 16 were not installed or run anywhere for this change.

## Next

The first adapter worth writing is glTF-Transform's `inspect` and `validate` as a VoxVision reader for `.glb`: Timmy
already reads STL, STEP and `.blend`, and a model for sale needs the same measured gate.
