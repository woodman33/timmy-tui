/**
 * The open tools order (2026-12-01: "add what we can, scan to see what we have already"): the open-source command-line
 * tools the stack research of 2026-10-26 named for Timmy's work areas, as ONE registry the integration catalog reads
 * (src/capabilities/catalog.ts). It is how Timmy names each tool, finds its program and says the one step that would
 * install it. It runs nothing and contacts nothing: a program is looked up on the PATH, never started, and its version
 * is not read.
 *
 * What an entry claims, and what it does not:
 *
 *   researched   it is named here, with its licence, its source, how an agent drives it and what it reaches
 *   installed    its program is on this computer's PATH (found is not run, and found is not working)
 *   callable     never, yet: no Timmy operation starts any of these, so none has a job, a receipt or a result card
 *
 * A tool moves on when an adapter is written for it and a real run of that adapter is sealed; until then it is listed
 * with no operation. Licences are as each Homebrew formula declared them on 2026-12-01 (`licenseFrom: 'homebrew'`), or
 * as the project itself states them, read for the 2026-10-26 research (`'project'`); a licence can change with a release,
 * so the formula or the project is the authority, not this file.
 *
 * Not here, on purpose: a tool another registry already owns. FFmpeg and OpenCV are VoxVision's (src/vox/tools.ts),
 * Rerun, Viser and FiftyOne its viewer layers (src/vox/layers.ts), Blender, OpenSCAD and FreeCAD the native engines
 * (src/native/index.ts), Brush, KIRI and gsplat the spatial tools (src/spatial/tools.ts), upmd the workflow runner
 * (src/workflows/upmd.ts). Naming one twice would give it two states.
 */

/** The work a tool serves, in the words the catalog shows. */
export type OpenToolArea = 'proof' | '3D' | 'video' | 'live' | 'image' | 'documents' | 'terminal' | 'models';
export const OPEN_TOOL_AREAS: readonly OpenToolArea[] = ['proof', '3D', 'video', 'live', 'image', 'documents', 'terminal', 'models'];

export interface OpenToolDef {
  /** stable, lower case; the catalog's id is `opentools:<id>` */
  id: string;
  name: string;
  area: OpenToolArea;
  /** the program names looked up on the PATH, in this order (the first found is the one named) */
  programs: readonly string[];
  /** an SPDX expression where there is one */
  license: string;
  licenseFrom: 'homebrew' | 'project';
  /** the project's own repository */
  source: string;
  /** what it would do in Timmy, in a sentence */
  what: string;
  /** how an agent drives it (its control surface) */
  control: string;
  /** what it reads, writes, contacts or listens on (its privacy and network boundary) */
  boundary: string;
  /** the one step that installs it */
  install: string;
  /** what else must be in place before it is useful (a key, a model file, another program) */
  needs?: string;
  /** what its output is not (the evidence rule: a reading is not a measurement) */
  caveat?: string;
}

const LOCAL = 'reads and writes local files; contacts nothing';

export const OPEN_TOOLS: readonly OpenToolDef[] = Object.freeze([
  // ── proof: outputs anyone can check ────────────────────────────────────────────────────────────────────────────
  {
    id: 'duckdb', name: 'DuckDB', area: 'proof', programs: ['duckdb'], license: 'MIT', licenseFrom: 'homebrew',
    source: 'https://github.com/duckdb/duckdb',
    what: 'SQL over the runs journal and receipts where they sit (JSON lines, Parquet, CSV): spend, counts and history as queries.',
    control: 'its CLI, with JSON output (duckdb -json -c "…"); Node and WebAssembly clients exist',
    boundary: 'reads local files; contacts the network only when a query names a remote file or installs an extension',
    install: 'brew install duckdb',
    caveat: 'the journal stays the source of truth: a query result is a view of it, not a receipt',
  },
  {
    id: 'c2patool', name: 'C2PA Content Credentials (c2patool)', area: 'proof', programs: ['c2patool'], license: 'Apache-2.0 OR MIT', licenseFrom: 'homebrew',
    source: 'https://github.com/contentauth/c2pa-rs',
    what: 'Reads, validates and adds a signed provenance manifest inside an image, audio or video file.',
    control: 'its CLI, with JSON reports',
    boundary: 'reads and writes local files; a remote manifest or a timestamp authority named in its settings is contacted',
    install: 'brew install c2patool',
    needs: 'a signing certificate and key (a test certificate signs, but outside verifiers will not trust it)',
    caveat: 'a manifest says who signed which bytes, not that what the file shows is true',
  },
  {
    id: 'cosign', name: 'Sigstore cosign', area: 'proof', programs: ['cosign'], license: 'Apache-2.0', licenseFrom: 'homebrew',
    source: 'https://github.com/sigstore/cosign',
    what: 'Signs and verifies blobs and in-toto attestations, so a receipt can be checked with standard tools.',
    control: 'its CLI (sign-blob, attest-blob, verify-blob, verify-blob-attestation)',
    boundary: 'signing records to the public Rekor log unless that upload is switched off (stated for cosign 2; confirm on the installed version); keyless signing publishes the signer’s identity',
    install: 'brew install cosign',
    needs: 'a local key for private work, with the log upload off',
  },
  // ── 3D: the measured gate before a model is listed, printed or trained on ─────────────────────────────────────────
  {
    id: 'gltf-transform', name: 'glTF-Transform', area: '3D', programs: ['gltf-transform'], license: 'MIT', licenseFrom: 'project',
    source: 'https://github.com/donmccurdy/glTF-Transform',
    what: 'Inspects, validates and optimizes a glTF or GLB model: counts and validator errors before a model is listed.',
    control: 'its CLI (inspect, validate, optimize, meshopt, draco); a Node library',
    boundary: LOCAL,
    install: 'npm install --global @gltf-transform/cli',
  },
  {
    id: 'f3d', name: 'F3D', area: '3D', programs: ['f3d'], license: 'BSD-3-Clause', licenseFrom: 'homebrew',
    source: 'https://github.com/f3d-app/f3d',
    what: 'Renders a model to an image without opening a window: thumbnails and turntable frames.',
    control: 'its CLI (--output writes the image)',
    boundary: LOCAL,
    install: 'brew install f3d',
    caveat: 'a render shows a model; it measures nothing',
  },
  {
    id: 'colmap', name: 'COLMAP', area: '3D', programs: ['colmap'], license: 'BSD-3-Clause', licenseFrom: 'homebrew',
    source: 'https://github.com/colmap/colmap',
    what: 'Solves camera poses from photographs: the posed dataset a Gaussian splat is trained from.',
    control: 'its CLI (feature_extractor, exhaustive_matcher, mapper)',
    boundary: LOCAL,
    install: 'brew install colmap',
    caveat: 'poses and points are a reconstruction, at an unknown scale unless one is given: not a measurement',
  },
  // ── video ───────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'scenedetect', name: 'PySceneDetect', area: 'video', programs: ['scenedetect'], license: 'BSD-3-Clause', licenseFrom: 'project',
    source: 'https://github.com/Breakthrough/PySceneDetect',
    what: 'Finds the shot boundaries in a video, to cut long footage into clips.',
    control: 'its CLI and a Python API',
    boundary: LOCAL,
    install: 'uv tool install "scenedetect[opencv]"',
    caveat: 'a detected cut is a threshold’s answer, not an editor’s',
  },
  {
    id: 'whisper-cpp', name: 'whisper.cpp', area: 'video', programs: ['whisper-cli', 'whisper-cpp'], license: 'MIT', licenseFrom: 'homebrew',
    source: 'https://github.com/ggml-org/whisper.cpp',
    what: 'Transcribes speech with timestamps on this computer, for captions and search.',
    control: 'its CLI (JSON, SRT or VTT output) and a local HTTP server',
    boundary: 'reads local audio; contacts nothing once its model file is on disk',
    install: 'brew install whisper-cpp',
    needs: 'a model file (a separate download)',
    caveat: 'a transcript is a model’s reading, not a record of what was said',
  },
  {
    id: 'otio', name: 'OpenTimelineIO tools', area: 'video', programs: ['otioconvert'], license: 'Apache-2.0', licenseFrom: 'project',
    source: 'https://github.com/AcademySoftwareFoundation/OpenTimelineIO',
    what: 'Converts an edit timeline between editors’ formats. Timmy writes OTIO itself (timmy export otio): this reads it elsewhere.',
    control: 'its CLIs (otioconvert, otiostat, otiocat) and a Python API',
    boundary: LOCAL,
    install: 'uv tool install opentimelineio',
  },
  {
    id: 'melt', name: 'MLT (melt)', area: 'video', programs: ['melt'], license: 'LGPL-2.1-only', licenseFrom: 'homebrew',
    source: 'https://github.com/mltframework/mlt',
    what: 'Renders an MLT XML timeline without an editor window (the engine under Kdenlive and Shotcut).',
    control: 'its CLI (melt project.mlt -consumer avformat:out.mp4)',
    boundary: LOCAL,
    install: 'brew install mlt',
  },
  // ── live ────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'mediamtx', name: 'MediaMTX', area: 'live', programs: ['mediamtx'], license: 'MIT', licenseFrom: 'homebrew',
    source: 'https://github.com/bluenviron/mediamtx',
    what: 'One local media server: takes and serves RTSP, RTMP, SRT and WebRTC streams.',
    control: 'a YAML file and a control API',
    boundary: 'a server: once started it listens on network ports; bind it to this computer unless a stream is meant to leave it',
    install: 'brew install mediamtx',
  },
  {
    id: 'livekit', name: 'LiveKit server', area: 'live', programs: ['livekit-server'], license: 'Apache-2.0', licenseFrom: 'homebrew',
    source: 'https://github.com/livekit/livekit',
    what: 'Self-hosted real-time rooms for audio, video and agents.',
    control: 'its server API and CLI; agent frameworks in Python and Node',
    boundary: 'a server: once started it listens on network ports; rooms are joined with tokens made from its key and secret',
    install: 'brew install livekit',
    needs: 'its API key and secret',
  },
  // ── image ───────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'imagemagick', name: 'ImageMagick', area: 'image', programs: ['magick'], license: 'ImageMagick', licenseFrom: 'homebrew',
    source: 'https://github.com/ImageMagick/ImageMagick',
    what: 'Converts and edits images in batches: the fallback converter.',
    control: 'its CLI (magick)',
    boundary: LOCAL,
    install: 'brew install imagemagick',
  },
  {
    id: 'vips', name: 'libvips', area: 'image', programs: ['vips'], license: 'LGPL-2.1-or-later', licenseFrom: 'homebrew',
    source: 'https://github.com/libvips/libvips',
    what: 'Fast, low-memory thumbnails, crops and format changes for large image batches.',
    control: 'its CLI (vips, vipsthumbnail)',
    boundary: LOCAL,
    install: 'brew install vips',
  },
  {
    id: 'inkscape', name: 'Inkscape', area: 'image', programs: ['inkscape'], license: 'GPL-3.0-or-later', licenseFrom: 'project',
    source: 'https://gitlab.com/inkscape/inkscape',
    what: 'Cleans up and exports SVG from the command line: card templates and laser files.',
    control: 'its CLI (--export-type, --actions)',
    boundary: LOCAL,
    install: 'brew install --cask inkscape',
  },
  // ── documents ───────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'typst', name: 'Typst', area: 'documents', programs: ['typst'], license: 'Apache-2.0', licenseFrom: 'homebrew',
    source: 'https://github.com/typst/typst',
    what: 'Typesets a document from text to PDF: reports, one-pagers, result sheets.',
    control: 'its CLI (typst compile)',
    boundary: 'reads and writes local files; downloads a package only when a document imports one',
    install: 'brew install typst',
  },
  {
    id: 'pandoc', name: 'Pandoc', area: 'documents', programs: ['pandoc'], license: 'GPL-2.0-or-later', licenseFrom: 'homebrew',
    source: 'https://github.com/jgm/pandoc',
    what: 'Converts documents between Markdown, HTML, Word and more.',
    control: 'its CLI (pandoc in.md -o out.docx)',
    boundary: LOCAL,
    install: 'brew install pandoc',
  },
  {
    id: 'd2', name: 'D2', area: 'documents', programs: ['d2'], license: 'MPL-2.0', licenseFrom: 'homebrew',
    source: 'https://github.com/terrastruct/d2',
    what: 'Draws a diagram from text, to SVG or PNG.',
    control: 'its CLI (d2 in.d2 out.svg)',
    boundary: LOCAL,
    install: 'brew install d2',
  },
  // ── terminal ────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'vhs', name: 'VHS', area: 'terminal', programs: ['vhs'], license: 'MIT', licenseFrom: 'homebrew',
    source: 'https://github.com/charmbracelet/vhs',
    what: 'Records a scripted terminal session to GIF, MP4 or PNG: a demo that re-renders from its script.',
    control: 'its CLI and a tape file',
    boundary: LOCAL,
    install: 'brew install vhs',
    needs: 'ttyd and ffmpeg on the PATH',
    caveat: 'a tape is a scripted demonstration and is labelled as one',
  },
  // ── models ──────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'llama-cpp', name: 'llama.cpp', area: 'models', programs: ['llama-server'], license: 'MIT', licenseFrom: 'homebrew',
    source: 'https://github.com/ggml-org/llama.cpp',
    what: 'Serves a local model file over an OpenAI-style HTTP API on this computer.',
    control: 'its server’s HTTP API; llama-cli for one prompt',
    boundary: 'a server: once started it listens on a port; contacts nothing once its model file is on disk',
    install: 'brew install llama.cpp',
    needs: 'a model file (a separate download)',
  },
] satisfies OpenToolDef[]);

/** A tool's definition by its id, or undefined. */
export const openTool = (id: string): OpenToolDef | undefined => OPEN_TOOLS.find((t) => t.id === id);

export interface OpenToolState {
  id: string;
  /** the program found on the PATH (its name, never its path), or null */
  program: string | null;
  installed: { ok: boolean; words: string };
  /** null: Timmy does not read whether what it needs is in place */
  configured: { ok: boolean | null; words: string };
  /** always false: no Timmy operation starts an open tool yet */
  callable: { ok: false; words: string };
  /** the install step when it is not found; why it is not offered as an operation when it is */
  next: string;
}

/** Why no entry is callable, in one sentence (the catalog and the tests share it). */
export const NOT_ROUTED = 'no Timmy operation starts it yet, so it has no job, no receipt and no result card';

/**
 * Each tool's state from a PATH lookup alone. `which` answers where a program is, or null (src/capabilities/live.ts
 * whichOnPath); nothing is run, so a found program's version, and whether it works, stay unknown here.
 */
export function openToolStates(which: (program: string) => string | null): OpenToolState[] {
  return OPEN_TOOLS.map((t) => {
    const program = t.programs.find((p) => Boolean(which(p))) ?? null;
    const names = t.programs.map((p) => `\`${p}\``).join(' or ');
    return {
      id: t.id, program,
      installed: program
        ? { ok: true, words: `\`${program}\` is on this computer’s PATH (found, not run: its version is not read)` }
        : { ok: false, words: `${names} is not on this computer’s PATH` },
      configured: t.needs ? { ok: null, words: `needs ${t.needs}: not read here` } : { ok: true, words: 'no account or key' },
      callable: { ok: false, words: NOT_ROUTED },
      next: program
        ? `found, not run: ${NOT_ROUTED}. From a terminal it runs outside Timmy`
        : `${t.install} (then: ${NOT_ROUTED})`,
    };
  });
}
