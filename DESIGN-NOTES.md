# VoxVision & Multi-Engine Swarm Architecture — Design Notes

> **Session context:** Architecture & roadmap notes from the December 12, 2026 design session.
> **Baseline audited:** `timmy-next` branch (head `7858e42`, post-PR #127, 1,870 commits ahead of `main`).
> **Governance:** Companion to [`AGENTS.md`](AGENTS.md), [`DOCTRINE.md`](DOCTRINE.md), [`DESIGN.md`](DESIGN.md), and [`decisions.md`](decisions.md). This document is a design & roadmap specification; it does not claim unbuilt capabilities are implemented or lift any standing gate or HOLD.
> **Geometry disclaimer (DOCTRINE §15):** *Timmy can compute and verify dimensions of generated CAD. Converting that CAD cannot establish the dimensions or density of a physical object.*

---

## 1. Executive Summary & What Already Exists in `timmy-tui`

Timmy is evolving toward a unified **spatial-aware, multi-engine creative swarm** that closes the loop across five layers:

1. **VoxVision adaptive voxel perception** (depth uncertainty heat maps, Hermite Dual Contouring, `fVDB`, `SAM 3` / `RF-DETR`, `Rerun`)
2. **Typed `.intent` files** (`CUE` / `Nickel`) as the single machine-checked source of truth for scene constraints and budgets
3. **Predict–Analyze–Recode** pre-flight verification using the OpenHands SDK before invoking heavy 3D engines
4. **Decentralized stigmergic engine swarm** (Houdini, FAB, Unreal) coordinating over a 4-tool **FastMCP Blackboard** and **Code Mode** (`search` + `execute`)
5. **Visual control plane** built on **Rive Data Binding / View Models** inside **tldraw SDK** workflow shapes

### What Already Exists on `timmy-next` vs. What Is Planned

> Note: There is no root `ARCHITECTURE.md` in this checkout; the existing high-level architecture overview lives at [`docs/timmy-architecture.md`](docs/timmy-architecture.md) alongside [`docs/master-screen.md`](docs/master-screen.md).

| Subsystem | Existing on `timmy-next` (Verified Paths) | Current Status | Planned Delta (This Design) |
|---|---|---|---|
| **Swarm Runtime** | `lanes/swarm/` (`swarm.mjs`, `schemas/swarm.cue`, 12 `presets/*.cue`, `fit.mjs`, `slots.mjs`, `airgap.mjs`), `workers/ai-proxy/src/swarm-core.ts`, `workers/ai-proxy/src/timmy.ts` | **Implemented.** 8 CUE-vetted topologies (`fanout`, `fusion`, `relay`, `coordinator`, `tournament`, `council`, `crew`, `closed` air-gap), cost `Governor`, Ollama `OLLAMA_NUM_PARALLEL` slot math, Level 2 Timmy-of-Timmys Durable Objects. | Add stigmergic blackboard coordination so 3D engine workers self-claim slots instead of requiring central topology orchestration. |
| **In-Process Multi-Agent** | `src/agent/multi-agent.ts` (`AgentSwarm`, `PROFILES`) | **Skeleton only.** Defines model-agnostic `orchestrator`, `code-review`, `research`, `generate`, `chat` profiles; code explicitly notes no surface wires it today. | Superseded for 3D swarms by UPMD slot contracts + FastMCP Blackboard; keep additive compatibility. |
| **Engine Room & Fleet** | `lanes/engine-room/node.mjs`, `fleet/fleet.json`, `fleet/nodes.example.json`, `src/fleet/`, `lanes/engines/` (`houdini/`, `unreal/`, `blender/`, `usd/`, `defold/`, `unity/`, `godot/`, `cocos/`), `workers/unreal/timmy_unreal.py` + `unreal_readback.py`, `templates/unreal-starter/` | **Partially proven.** Tailscale SSH DGX Spark lifecycle (`probe\|join\|ollama\|pick\|pull\|serve\|register\|prove`), Houdini 22.0.429 templates (`karma-still`, `procedural-asset`, `usd-export`) & Blender/USD proven; `timmy_unreal.py` exercised on UE 5.8.2 with two-pass readback (`lanes/engines/unreal/env-lock.json` still `installed: false` on default Mac profile); **no FAB adapter yet**. | Wire DGX Spark workers for `fVDB`/depth/segmentation offload, add FAB catalog/import adapter, and wrap Houdini/FAB/Unreal behind Code Mode + UPMD contracts. |
| **Edge Commander & Code Mode** | `lanes/commander/cli.mjs`, `workers/ai-proxy/src/commander.ts`, `workers/ai-proxy/src/code.ts`, `workers/ai-proxy/package.json` | **Implemented.** Cloudflare Agents SDK (`agents` `^0.22.0`) SQLite Durable Object per room (`turns`, `memory`, `receipts`, `swarms`), WebSocket feed, handoff hold tokens, spend cap/kill switch, and `@cloudflare/codemode` (`^0.5.1`) `DynamicWorkerExecutor` running single `async () => …` scripts. | Extend Code Mode to 2-tool `search` + `execute` (~1k-token overhead) across 2,000+ engine APIs; add local Python FastMCP 3.1 `CodeMode` (Monty sandbox). |
| **Master Auto-Node Board** | `companion/timmy-app/src/pages/master.jsx`, `master-nodes.jsx`, `master-dock.jsx`, `master-store.js`, `master-words.js`, `src/companion/master.ts`, `src/companion/runlog.ts`, `src/session/` (`TmuxEngine`, `session.cue`, `harnesses.ts`) | **Exercised (`7858e42` / post-PR #127).** Dual-pane REPL + licensed `tldraw` 5.5.2 board; auto-spawns `TOOL`/`PLUGIN` (`timmy-tool`, up to 12), `ASKED` (`timmy-plan`) with operator-only **Open** / **Dismiss** gates, `TEST` (`timmy-test`), `Note` Branch/Add/Harvest limbs, plus up to 50 organic `LIVE` nodes (`timmy-live`) driven over `POST /api/master/log` + `GET /api/master/log/stream` SSE. | Add `BindingUtil` typed ports/wires for Houdini → FAB → Unreal slot handoffs, wire VoxVision/Roboflow auto-nodes, and surface CUE `.intent` / blackboard state on the board. |
| **Organic Auto-Spawn Pipeline & Agent Pass** | `src/utils/agent-passport.ts`, `src/drop/index.ts`, `src/taskforge/intent.ts`, `src/companion/runlog.ts`, `src/companion/server.ts`, `companion/timmy-app/src/live-rive-pool.js`, `tests/organic-autospawn-pipeline.test.ts` | **Verified on `timmy-next` (`7858e42`, post-PR #127; 12/12 Vitest passing in `tests/organic-autospawn-pipeline.test.ts`).** Ships Agent Pass variable-only credential isolation (`ap_tok_*` proxy tokens + allowlist env stripping), `inbox-<agentId>` + `intents/` runtime hot-drop watcher, JSON/YAML/frontmatter `.intent` parser + `runIntentPipeline` Predict–Verify–Recode loop, `POST /api/master/log` SSE broadcast, and 50-node `SharedLiveRivePool`. | Bridge `taskforge.intent/0.1` JSON/YAML/frontmatter contracts into CUE (`timmy.intent/1`) `cue vet` validation, wire broker-side proxy token resolution into FastMCP Blackboard / 3D workers, and attach spatial verifiers to `runIntentPipeline`. |
| **Rive UI on tldraw** | `src/companion/assets/rive/timmy-ui/timmy-ui.riv` (`CONTRACT.json`, `create-controls.py`), `src/companion/client/rive-bindings.js`, `companion/timmy-app/src/rive.jsx`, `companion/timmy-app/src/live-rive-pool.js`, `companion/studio-canvas/src/rive-shape.js` | **Drawn & tested (`7858e42`).** Contract v2 `.riv` (93 KB, 7 artboards: `AgentConsole`, `ProviderCard`, `ActionButton`, `ActionButtonGlacier`, +3 previews) rendered inside tldraw `HTMLContainer` shapes via `@rive-app/canvas` (`^2.36.0`), plus `SharedLiveRivePool` reusing one offscreen 2D canvas (0 per-node WebGL contexts) across up to 50 `LIVE` nodes. `TimmyUI` has `State` `0..4` — **no `verified` pose**. | Migrate interactive cards from imperative state-machine inputs (`useStateMachineInput` pattern) to Rive Data Binding / View Models (`useViewModelInstanceEnum`, `onTrigger`, `useGlobalViewModelInstance`), and add a `verified` pose. |
| **VoxVision, Geo & Roboflow** | `src/vox/` (`record.ts`, `preview.ts`, `rrd-cli.ts`, `projection.ts`, …), `companion/timmy-app/src/pages/voxvision.jsx`, `src/workbench/voxvision-tab.ts`, `lanes/geo/voxel_score.py`, `src/vision/`, `src/agent/vision-tools.ts`, `scripts/vision-bridge.py`, `scripts/roboflow-bridge.py`, `scripts/roboflow-mcp-server.ts`, `src/utils/roboflow*.ts` | **Separate subsystems.** Read-only VoxVision page (`timmy.vox/1` records from `/inspect`, `/measure`, `/detect`, `/compare`), Rerun CLI 0.38.1 inspection (`rrd-cli.ts`), metric voxel/Chamfer/F-score@τ scorer (`voxel_score.py`), OpenCV `Look`, and standalone Roboflow stdio MCP server (`roboflow_upload`, `roboflow_detect`, `roboflow_sample`). As `src/vox/preview.ts` states, **SAM 3, Depth Anything 3, and mask-to-voxel grids are not yet built**, and neither subsystem is wired into Master auto-nodes. | Build Battleship adaptive voxelization + Hermite Dual Contouring + `fVDB` + `SAM 3`/`RF-DETR` + `Rerun` streaming and connect spatial verdicts directly into Master nodes & blackboard gates. |
| **OpenHands, UPMD & Zellij** | `src/taskforge/intent.ts` (`runIntentPipeline`, `createOpenHandsPredictor`), `workers/openhands/timmy_openhands.py`, `src/code-agents/openhands.ts`, `src/workflows/upmd.ts`, `workers/upmd/pty_run.py`, `templates/tray-workflow/WORKFLOW.md`, `src/agent/zellij.ts`, `src/agent/layouts/layout-timmy.kdl` | **Pipeline verified; container & UPMD extensions pending (`7858e42`).** `runIntentPipeline` + `createOpenHandsPredictor` (HTTP/CLI + deterministic local fallback) is verified in `tests/organic-autospawn-pipeline.test.ts` (12/12 Vitest passing); `workers/openhands/timmy_openhands.py` runs single-shot Docker copy-runs (unexercised against live Docker in CI); `upmd` 0.2.7 parses `[name:…, deps:…]` fences; isolated `ZellijManager` + KDL layout exist (`tmux` remains the active Master session engine). | Anchor spatial Predict–Analyze–Recode verifiers, containerized execution, and conversation-fork hypothesis audits on `runIntentPipeline`; extend UPMD with YAML frontmatter slot contracts; unify into a 1-second local Light Core. |

### Target End-to-End Architecture

```mermaid
flowchart TB
  subgraph Truth["Single Source of Truth & Governance"]
    INT[".intent Files<br/>JSON/YAML/Frontmatter Parser (Existing · 7858e42)<br/>→ CUE / Nickel Bridge (Planned · cue vet)"]
    AP["Agent Pass Vault<br/>Scoped ap_tok_* Proxy Tokens & Env Stripping<br/>(Existing · agent-passport.ts)"]
    RCP[".timmy/receipts/runs.jsonl<br/>Mixed Stream: Hash-Chained Receipts + Bus Events<br/>(Existing)"]
  end

  subgraph ControlPlane["Visual Control Plane (companion/timmy-app · timmy-next)"]
    REPL["Master REPL Chat & POST /api/master/log SSE<br/>/ skills · @ catalog · + nodes · live stream<br/>(Existing · master.jsx, runlog.ts)"]
    TLD["tldraw 5.5.2 Board<br/>TOOL / ASKED / TEST / 50 LIVE / Port BindingUtil<br/>(Existing base + LIVE · Planned ports)"]
    RIVE["Rive UI (timmy-ui.riv)<br/>SharedLiveRivePool 2D (Existing) →<br/>v3 View Models + verified pose (Planned)"]
    REPL <--> TLD
    TLD --> RIVE
  end

  subgraph PreFlight["Predict–Analyze–Recode Loop (OpenHands SDK)"]
    PRED["Predictor Agent<br/>runIntentPipeline + createOpenHandsPredictor (Existing)<br/>→ PLAN.md + Spatial Manifest (Planned)"]
    VER["Verifier / Analyzer<br/>defaultIntentVerifier (Existing) →<br/>Critic + /goal judge + PreToolUse hooks (Planned)"]
    AUDIT["Post-Run Hypothesis Audit<br/>Immutable Event Log + Conversation Forking<br/>(Planned)"]
    PRED -->|"Predicted bounds / polycount / scripts"| VER
    VER -->|"Constraint violation → Recode"| PRED
  end

  subgraph Blackboard["Decentralized Swarm Bus (FastMCP + Code Mode)"]
    BB["FastMCP Blackboard Server<br/>read_state · claim_slot · publish_artifact · post_delta<br/>(Planned)"]
    CM["Code Mode MCP (~1k-token schema)<br/>search + execute over 2,000+ APIs<br/>CF DynamicWorkerExecutor (Existing) /<br/>FastMCP 3.1 Monty Sandbox (Planned)"]
    ART["Hot-Drop Artifacts<br/>artifacts/&lt;scene_id&gt;/&lt;slot&gt;/<br/>(Planned)"]
    BB <--> ART
    BB <--> CM
  end

  subgraph Engines["Multi-Engine Swarm Workers (UPMD Frontmatter Contracts)"]
    HOU["Houdini Worker<br/>produces: terrain_mesh<br/>(Existing hython lane + Planned UPMD)"]
    FAB["FAB Worker<br/>produces: prop_kit<br/>(Planned)"]
    UE["Unreal Worker<br/>produces: final_level<br/>(Existing timmy_unreal.py + Planned UPMD)"]
    HOU -->|"terrain_mesh"| BB
    FAB -->|"prop_kit"| BB
    UE -->|"final_level + readback"| BB
  end

  subgraph VoxVision["VoxVision Spatial AI & Adaptive Voxel Pipeline"]
    SEG["SAM 3 / RF-DETR<br/>(Planned · extends roboflow-mcp)"]
    DEP["Depth Anything 3 / Depth Pro<br/>(Planned)"]
    HEAT["Battleship Tracker Heat Map<br/>Adaptive Subdivision on Uncertainty<br/>(Planned)"]
    FVDB["Sub-Voxel Hermite + Dual Contouring<br/>SVO Slabs / SDF Bricks on fVDB<br/>(Planned · M5 Max + Tailscale DGX Spark)"]
    SCORE["Metric Scorer & Visual Debug<br/>lanes/geo/voxel_score.py (Existing)<br/>Rerun .rrd (Existing CLI + Planned stream)"]
    SEG --> HEAT
    DEP --> HEAT
    HEAT --> FVDB
    FVDB --> SCORE
  end

  INT --> VER
  INT --> BB
  AP -->|"Isolated Env + $AGENT_PASS_* Refs"| PRED
  AP -->|"Planned Broker Proxy Resolution"| CM
  REPL -->|"Operator Open / Dismiss Gate"| TLD
  TLD -->|"gate: approved_to_run"| BB
  VER -->|"Verified Plan"| BB
  CM --> HOU
  CM --> FAB
  CM --> UE
  ART --> VoxVision
  SCORE -->|"Observed Readback & Voxel F1"| AUDIT
  SCORE -->|"Provenance-Tagged Verdicts"| TLD
  BB --> RCP
  SCORE --> RCP
```

---

## 2. VoxVision Spatial AI & Adaptive Voxel Pipeline

### Epistemic & Provenance Discipline (`AGENTS.md §4`, `DOCTRINE.md §15`)

Currently, `src/vox/record.ts` records metric tiers (`computed`, `native`, `declared`, `model`) and `src/vox/preview.ts` maps non-model tiers to `measured` via `provenanceOf`, while neither `VoxMetric` nor `lanes/geo/voxel_score.py` enforces provenance/evidence fields on every emitted artifact. Under this design, every spatial artifact and derivation emitted by the upgraded VoxVision pipeline will **enforce** strict typed separation:

- **Enforced provenance & evidence tags:** Every emitted artifact and derivation MUST carry explicit provenance (`measured` | `reconstructed:scale?` | `generated`) and evidence state (`declared` | `constructed` | `checked` | `inferred` | `stale`), preserving `declared`, `native`, `reconstructed:scale?`, and `generated` distinctions without collapsing them. Tags are inherited by derivation and never upgraded by a model's opinion.
- **Unknown space is never empty space (with scorer mask):** Unobserved or occluded voxels remain explicitly typed as `unknown`, never silently collapsed into free space or solid occupancy. Because the existing `lanes/geo/voxel_score.py` derives occupied keys from point clouds without an unknown-space mask (which would score occluded regions as empty misses on partial scans), the planned VoxVision scorer extension adds an explicit known/unknown occupancy mask and excludes `unknown` cells from occupancy precision/recall/IoU comparisons.
- **Typed separation:** Geometry, solid fill, occupancy probability, opacity, mass density, and physical measurements remain distinct fields. Depth-model outputs stay `reconstructed:scale?` + `inferred` until calibrated against a known baseline or verified native CAD frame (`voxel_score.py` enforces `metric: false` and exit code `2` whenever similarity fitting `--fit` is applied).

### Adaptive Voxelization Architecture

Uniform dense voxel grids at `512³` waste >95% of compute and memory on empty air and flat surfaces. VoxVision replaces uniform grids with an uncertainty-driven sparse pipeline:

1. **Multi-View Depth & Segmentation Frontend**
   - **Depth estimation:** `Depth Anything 3` / `Depth Pro` produce per-view metric-scale hypotheses alongside per-pixel depth variance / cross-view reprojection disagreement.
   - **Instance & semantic segmentation:** `SAM 3` (open-vocabulary masks) and `RF-DETR` (fast object bounding/class detections, extending Timmy's existing `scripts/roboflow-mcp-server.ts` and `scripts/vision-bridge.py`) isolate individual objects so structural boundaries and contact zones are tracked per entity.

2. **Battleship-Style Tracker Heat Map**
   - A coarse spatial belief grid acts like a **Battleship tracker** over the depth + segmentation outputs:
     - **Miss / low-variance cells** (consistent free-space rays or low-curvature planar slabs) remain at coarse octree levels.
     - **Hit / frontier cells** (high depth gradient, mask boundaries, thin geometry, multi-view disagreement, or `.intent` clearance boundaries) elevate heat-map priority and trigger localized octree subdivision ("hunt → target" refinement).
     - **Unobserved cells** stay tagged `unknown` rather than being cleared to empty.
   - Only hot cells advance to leaf resolution (`128³`–`512³` effective resolution), focusing compute where surface complexity or constraint risk actually resides.

3. **Sub-Voxel Hermite Data & Surface Representation**
   - Active leaf cells store **sub-voxel Hermite data**: exact edge-crossing positions and surface normals (`p_i, n_i`), rather than scalar occupancy alone.
   - Surface extraction uses **Dual Contouring** (solving per-cell QEF minimization to preserve sharp architectural corners and creases), serialized into **SVO contour slabs** and **SDF bricks** for fast boolean, clearance, and collision queries.

4. **GPU Sparse Voxels via `fVDB` & Metric Verification**
   - Sparse voxel hierarchies, adaptive subdivision, batched ray-marching, and SDF brick updates run on **`fVDB` (`openvdb/fvdb-core`)**.
   - Reconstructed or engine-exported meshes are scored deterministically via the existing `lanes/geo/voxel_score.py` (voxel occupancy precision/recall/F1/IoU across 8 half-voxel grid phases to flag `grid_sensitivity > 0.1`, symmetric Chamfer distance, and `F-score@τ`).

5. **Visual Debugging via `Rerun`**
   - Extends existing `src/vox/rrd-cli.ts` (`rerun-cli 0.38.1`, analytics-disabled via `CI=1`) and `/vox view` into a live/recorded `.rrd` debugging stream showing:
     - Input RGB frames + `SAM 3` / `RF-DETR` overlays
     - Depth heat maps and Battleship subdivision cells
     - Hermite edge crossings, normals, and SDF brick slices
     - Explicit source timestamps, static vs. temporal separation, and `unknown` volume masks (`AGENTS.md §8`).

### Hardware & Compute Target

| Tier | Hardware | Workload | Existing Repo Hook |
|---|---|---|---|
| **Local Prototype** | Apple M5 Max (128 GB unified memory) | Interactive `128³`–`512³` adaptive voxel grids, Dual Contouring / SDF bricks, Rerun visual debugger, local Ollama GGUF parallel slots | `lanes/swarm/fit.mjs`, `lanes/swarm/slots.mjs` (`OLLAMA_NUM_PARALLEL` on GGUF llama.cpp runner; note MLX runner ignores parallel slots) |
| **Tailnet Offload** | NVIDIA DGX Spark workers (`spark1`–`spark3`) over Tailscale SSH | CUDA-accelerated `fVDB`, `SAM 3` / `RF-DETR` batching, Depth Anything 3 / Depth Pro inference, high-throughput Qwen/local judge slots | `lanes/engine-room/node.mjs` (`timmy node probe\|join\|serve\|register\|prove`), private overlay `.timmy/private/fleet/nodes.json` |

---

## 3. `.intent` Files as Single Source of Truth (CUE / Nickel)

Timmy already uses CUE (`cue vet`) as its contract validator for swarms (`lanes/swarm/schemas/swarm.cue`), sessions (`src/session/session.cue`), and engine templates (`lanes/engines/schemas/engine-workflow.cue`; `decisions.md D3`). Extending this pattern to declarative **`.intent` files** gives human operators, Predictor/Verifier agents, and 3D engines a single, versioned contract.

- **Location:** Dropped into `intents/<scene_id>.intent.cue` (or `.intent.ncl` for Nickel contracts).
- **Pre-flight validation & bootstrap slot:** Every run prospectively runs `cue vet -c schemas/intent.cue intents/<scene_id>.intent.cue` (or `nickel typecheck intents/<scene_id>.intent.ncl`) before any slot is claimed or any engine process spawns. Passing validation initializes and marks the root `scene_intent` slot as `verified` on the blackboard so downstream workers can satisfy their `consumes` prerequisite.
- **Byte identity vs. threshold freezing:** Pinning the `.intent` file's SHA-256 hash into the blackboard state, every `claim_slot` lease, and every sealed receipt commits to the exact contract bytes so thresholds cannot drift mid-run (`AGENTS.md §4`). Preventing threshold fitting (`DOCTRINE §12`) additionally requires that acceptance thresholds be independently controlled and frozen prospectively before execution—a byte hash alone cannot prove thresholds were not fitted prior to pinning.
- **CUE open-list note (`decisions.md D8`):** Aggregate counts and budget sums are supplied by the loader and cross-checked by CUE rather than computed over open lists at definition time.

### Illustrative `.intent` Schema Instance (`intents/courtyard-01.intent.cue`)

```cue
package intent

scene: #SceneIntent & {
	schema_version: "timmy.intent/1"
	scene_id:       "courtyard-01"
	frame: {
		units:   "m"
		up_axis: "Z"
		bounds_m: {min: [-20, -20, 0], max: [20, 20, 12]}
	}
	provenance: {
		required_cad_tier:      "constructed"
		allow_fitted_score:     false // DOCTRINE §15: fitted score exits 2, never passes metric gate
		unknown_space_is_empty: false // AGENTS.md §4 invariant
	}
	constraints: {
		max_polycount:          450_000
		min_walkway_clearance_m: 1.5
		max_collision_overlaps:  0
		watertight_hero_meshes:  true
	}
	// Reference-based voxel metrics (lanes/geo/voxel_score.py) require an explicit, hash-pinned
	// truth mesh/cloud; omit reference_truth to skip reference-relative F1, Chamfer, and 8-phase grid-sensitivity checks.
	reference_truth?: {
		slot:   "truth_ref"
		path:   "refs/courtyard-01-truth.ply"
		sha256: string & =~"^[0-9a-f]{64}$"
	}
	acceptance: {
		voxel_resolution_m:     0.10
		min_voxel_f1:           0.88 // conditional on reference_truth being supplied
		fscore_tau_m:           0.05
		min_fscore:             0.90 // conditional on reference_truth being supplied
		max_grid_sensitivity:   0.10 // conditional on reference_truth being supplied (lanes/geo/voxel_score.py 8-phase band)
	}
	budgets: {
		max_usd:             2.50 // enforced via atomic per-claim spend reservations in SQLite
		max_wall_ms:         600_000
		max_recode_loops:    4
	}
	slots: {
		scene_intent: {engine: "validator", gate: "auto"} // bootstrap slot verified by cue vet / nickel typecheck
		terrain_mesh: {engine: "houdini",   gate: "approved_to_run"}
		prop_kit:     {engine: "fab",       gate: "approved_to_run"}
		final_level:  {engine: "unreal",    gate: "approved_to_run"}
	}
}
```

### Shipped JSON/YAML/Frontmatter Intent Parser → CUE Validation Bridge

Commit `7858e42` (PR #127) already ships the author-facing `.intent` intake parser in `src/taskforge/intent.ts` (verified in `tests/organic-autospawn-pipeline.test.ts`), accepting three drop-in formats under `intents/`:

- **JSON** (`.intent` / `.json`),
- **Flat & 1-level nested YAML-like key/value files** (`parseSimpleYaml`, dependency-free), and
- **Markdown YAML frontmatter + prompt body** (`--- ... ---\n<body>`).

`parseIntentText()` / `parseIntentFile()` normalize these formats through `validateIntentObject()` into a typed `IntentContract` (`schema_version: 'taskforge.intent/0.1'`, `id`, `goal`, `agent`, `credentials`, `maxRecodes`, `predictor`, `verify: { checks, expectContains }`, optional `target`, and `context`), returning structured `errors[]` on invalid contracts.

To bridge this shipped drop-file intake layer cleanly into strict CUE (`timmy.intent/1`) and Nickel scene contracts without sacrificing low-friction authoring, end-to-end validation runs as a three-stage funnel:

1. **Intake & canonical normalization (shipped in `src/taskforge/intent.ts`):** `startIntentWatcher()` / `src/drop/index.ts` reads dropped `intents/*.intent` files, parses JSON, YAML, or frontmatter via `parseIntentFile()`, validates required TaskForge fields via `validateIntentObject()`, and emits a canonical JSON representation alongside the raw file SHA-256.
2. **CUE / Nickel contract vetting (planned bridge):**
   - Simple `taskforge.intent/0.1` intents can proceed directly through `runIntentPipeline()` (maintaining backward compatibility with the 12-test organic autospawn suite).
   - Multi-engine spatial contracts (`timmy.intent/1`, whether authored directly in `.intent.cue`/`.intent.ncl` or translated from JSON/YAML/frontmatter) are piped into `cue vet -c schemas/intent.cue <canonical.json>` (or `nickel typecheck`) to enforce cross-field frame units, bounds, polycount/clearance invariants, conditional `reference_truth` checks, and `budgets.max_usd`.
3. **Bootstrap slot verification & Agent Pass handoff:** Only after contract vetting succeeds does the blackboard hash-pin the validated contract bytes (`intent_sha256`), mark the root `scene_intent` slot `verified`, resolve `contract.credentials` via `resolveAgentPassport()`, and dispatch downstream Predictor/Verifier or engine-slot claims.

---

## 4. Predict–Analyze–Recode Loop with OpenHands SDK

Today, `src/taskforge/intent.ts` (`7858e42`, PR #127) already implements and tests a live **Predict–Verify–Recode** loop (`runIntentPipeline` + `createOpenHandsPredictor`), while `workers/openhands/timmy_openhands.py` (with `src/code-agents/openhands.ts` and the Master board's `TEST` node) executes a single-shot OpenHands container (`timmy-openhands:1.21.0`) on an isolated copy of the project with `NeverConfirm`, streaming JSONL events (`action`, `observation`, `result`). Invoking Houdini, FAB, or Unreal directly on unverified agent code is slow and expensive. The planned architecture extends this verified loop into full spatial pre-flight verification using the OpenHands SDK:

### Role Mapping

1. **Predictor (OpenHands `PLAN.md` + Custom Prediction Prompt)**
   - Reads the vetted `.intent` file, blackboard `read_state`, and workspace context.
   - Authors `PLAN.md` plus a structured **Prediction Manifest** (`prediction.json`) alongside candidate engine scripts (`scene.py`, SOP/HDA parameter patches):
     - Predicted bounding boxes, vertex/polycount ranges, material slots, and actor placements
     - Explicit hypotheses about which `.intent` invariants could fail and how the script prevents them
     - Declared `consumes` / `produces` artifact paths and expected SHA-256 inputs

2. **Verifier / Analyzer (Pre-Engine Gate & Bounded Recode Loop)**
   - Runs **before** any heavy 3D engine process launches:
     - **`PreToolUse` hooks:** Enforce `cue vet` / `nickel typecheck` on `.intent` + parameters, verify declared write budgets (`DOCTRINE §2`), block unauthorized egress, and run fast static/analytical checks (e.g., parametric bounds & clearance math).
     - **Critic / `/goal` Judge:** Scores predicted bounds, polycount, collision clearances, and scene composition against `.intent` constraints (preferring local DGX/Mac judges first via `fleet/fleet.json` `local-judges`, escalating only on low confidence).
   - **Recode Loop:** If `PreToolUse` or the Critic flags a violation, the Verifier posts structured failure reasons back to the Predictor and loops up to `budgets.max_recode_loops`—fixing geometric and parameter bugs in seconds of text/code compute before touching Houdini or Unreal.

3. **Executor Agents (Engine Dispatch & Native Readback)**
   - Only after the Verifier passes **and** any operator `gate: approved_to_run` carries an operator-minted approval token bound to the engine slot plan hash (`timmy approve <planHash>` or the planned Master engine-gate approval action) do Executor agents invoke Houdini (`hython`), FAB, or Unreal (`UnrealEditor-Cmd`).
   - Every native output undergoes independent second-pass readback (`workers/unreal/unreal_readback.py`, Houdini `.asset.json`, OCP STEP readback, `lanes/geo/voxel_score.py`).

4. **Post-Run Hypothesis Audit (Immutable Event Log & Conversation Forking)**
   - Compares the Predictor's pre-run `prediction.json` against actual post-run readback and VoxVision measurements.
   - Because the OpenHands SDK persists an **immutable event log**, any divergence (e.g., predicted polycount 180k vs. actual 520k, or unexpected collision in Unreal readback) triggers a **conversation fork** at the exact pre-execution event index.
   - The audit fork diagnoses why the hypothesis missed without mutating the primary run history, emitting a checked lesson candidate (`templates/tray-workflow/WORKFLOW.md` `/lesson add` pattern) tied to exact artifact hashes.

### Anchoring the OpenHands Roadmap on the Verified Intent Pipeline

Rather than building the OpenHands loop from scratch, the roadmap builds directly on the verified `runIntentPipeline()` implementation shipped in `src/taskforge/intent.ts` (`7858e42`, PR #127; 12/12 Vitest passing in `tests/organic-autospawn-pipeline.test.ts`):

- **What is already verified today:**
  - `runIntentPipeline(contract, options)` executes the bounded `1 + contract.maxRecodes` Predict → Verify → Recode state machine end to end.
  - Resolves credentials through Agent Pass (`resolveAgentPassport` + `buildIsolatedAgentEnv`) before invoking `createOpenHandsPredictor`, which supports live OpenHands HTTP (`OPENHANDS_API_URL`), OpenHands CLI (`OPENHANDS_CLI`), and a deterministic `localFallbackPredict` (`predictor: 'auto' | 'local'`), while failing honestly (`agent.error`) when `predictor: 'openhands'` has no configured endpoint or receives an HTTP 500 error.
  - Runs `defaultIntentVerifier` (or an injected `options.verifier`), emits redacted `agent.start` → `intent.predict` → `intent.verify` → `intent.recode` (on retry) → `agent.done` / `agent.error` events to `.timmy/receipts/runs.jsonl` and `POST /api/master/log` SSE, writes `.intent-result.json`, and seals a receipt via `appendReceipt`.
- **Incremental OpenHands roadmap anchored on `runIntentPipeline`:**
  1. **Spatial `options.verifier` plugins:** Plug CUE-backed `PreToolUse` hooks and local/frontier Critic judges into `IntentPipelineOptions.verifier` so `intent.verify` scores predicted bounds, polycount, clearances, and collision risks before touching Houdini, FAB, or Unreal.
  2. **Containerized Executor handoff (`workers/openhands/timmy_openhands.py`):** Connect verified `runIntentPipeline` outputs—behind operator-minted `gate: approved_to_run` tokens—to Docker-isolated OpenHands and 3D engine execution with two-pass native readback (`unreal_readback.py`, `lanes/geo/voxel_score.py`).
  3. **Post-run conversation-fork audits:** Feed observed post-run readback back into an OpenHands SDK conversation fork at the pre-execution event index to diagnose prediction drift and emit checked lessons.

---

## 5. Decentralized Multi-Engine Swarm (Houdini, FAB, Unreal) via FastMCP Blackboard & Code Mode

### Stigmergic Coordination via the 4-Tool FastMCP Blackboard

Instead of a single monolithic orchestrator holding locks and full context for every engine, specialist agents coordinate **stigmergically** by reading and mutating shared state on a lightweight **FastMCP Blackboard** backed by SQLite + immutable versioned hot-drop folders under `artifacts/<scene_id>/<slot>/rev-<n>/`:

| Blackboard Tool | Purpose | Concurrency, Durability & Receipt Contract |
|---|---|---|
| `read_state(scene_id)` | Returns `.intent` hash, all slot states (`unclaimed \| claimed \| published \| verified \| stale \| failed`), active leases, versioned artifact revisions, reserved/spent USD, and recent deltas. | Read-only; returns deterministic SQLite snapshot revision ID. |
| `claim_slot(scene_id, slot, agent_id, lease_s, est_usd, approval_token?)` | Atomically acquires a bounded lease on an `unclaimed`, `stale`, or `failed` slot **only if** all `consumes` upstream slots are `verified`, remaining unreserved scene budget covers `est_usd`, and any `gate: approved_to_run` carries a valid operator-minted approval token bound to `(scene_id, slot, intent_sha256, plan_hash)`. | Single SQLite CAS transaction: mints a monotonic fencing token `(lease_token, lease_generation)`, pins immutable upstream `(slot, rev, manifest_sha256)` references, transitions the slot to `claimed`, and atomically reserves `est_usd` from `budgets.max_usd` (reconciled on release/publish). Expired leases return to `unclaimed` and release their unused reservation. |
| `publish_artifact(scene_id, slot, lease_token, idempotency_key, files[], manifest)` | Stages outputs, verifies SHA-256 of every file, atomically publishes an immutable `artifacts/<scene_id>/<slot>/rev-<n>/` revision with per-artifact provenance/evidence tags (`DOCTRINE §15`) and pinned upstream input hashes, and enqueues verification. | **Fenced, input-checked & idempotent:** Validate `scene_id` and `slot` against `^[a-z0-9][a-z0-9_-]{0,63}$` (disallowing `.`, `..`, and path separators). (1) In an initial SQLite transaction, replay any completed result for `idempotency_key` or reject a concurrent in-flight duplicate; then check that the slot is currently `claimed` by an active, non-expired `lease_token`—if not, reject read-only without mutating slot state or reservations. Only when this caller owns the active `claimed` lease: if any pinned upstream `(slot, rev, manifest_sha256)` is no longer `verified`, atomically revoke only this owned lease, release its still-held `est_usd` reservation once, mark the slot `stale`, and reject; otherwise record `idempotency_key` as in-flight and allocate a monotonic never-reused `rev-<n>` plus a server-generated UUID staging directory `.staging-<uuid>/` (never interpolating caller-supplied `idempotency_key` into paths). (2) Write bytes into `.staging-<uuid>/`, verify SHA-256 hashes, and atomically rename `.staging-<uuid>/` → `rev-<n>/`. (3) In the commit SQLite transaction, re-verify active `lease_token` ownership and pinned upstream `verified` status, then commit `state='published'`, mark `idempotency_key` completed, set `receipt_pending=true`, insert the durable verification queue row, and reconcile spend. On any error in steps (2)–(3), clear the in-flight `idempotency_key` row and delete `.staging-<uuid>/` so the caller can safely retry. (4) Append hash-chained receipt via `appendReceipt` and clear `receipt_pending`. Startup recovery reconciles `receipt_pending` rows, clears abandoned in-flight `idempotency_key` rows, garbage-collects unreferenced `.staging-*` and uncommitted `rev-*` directories, and resumes verification jobs—each verifier completion updates SQLite conditionally (`WHERE slot=? AND rev=? AND state='published'`) so a concurrent `post_delta` invalidation to `stale` can never overwrite back to `verified`. |
| `post_delta(scene_id, slot, rev, idempotency_key, kind, payload)` | Publishes structured change deltas, verifier failures, or spatial drift alerts (`collision`, `polycount_exceeded`, `scale_ambiguous`). | **Idempotent & cascading:** Replays original result on duplicate `idempotency_key`. When a delta disputes a `published` or `verified` revision, SQLite atomically marks that slot `stale`/`invalidated`, cancels any pending verification row for `(slot, rev)`, and cascades `stale` invalidation across all downstream `claimed`, `published`, or `verified` slots referencing that revision—revoking any active downstream leases and releasing their unused `est_usd` reservations so they become reclaimable via `claim_slot` once upstream inputs are re-verified. |

### Code Mode MCP (`search` + `execute`)

Exposing 2,000+ raw MCP tools across Houdini (`hou` SOP/LOP/USD), FAB asset APIs, and Unreal Editor Python (`unreal.*`) destroys LLM context budgets (100k+ tokens of JSON schemas before a single user prompt). Timmy solves this with **2-tool Code Mode**, keeping agent tool-schema overhead at **~1,000 tokens**:

- `search(namespace, query)` — Queries an indexed catalog of typed API signatures (TypeScript/Python stubs + parameter constraints) and returns only the narrow slice needed for the current subtask.
- `execute(namespace, script, inputs)` — Runs one agent-authored script composing multiple engine/blackboard calls in a single round-trip, returning bounded JSON + a single sealed receipt (`script_sha256`, `output_sha256`, `tool_calls`).

**Dual Sandbox Execution Runtimes:**

| Runtime | Package / Engine | Use Case | Status in Repo |
|---|---|---|---|
| **Edge / JS Isolate** | `@cloudflare/codemode` (`DynamicWorkerExecutor`, V8 Dynamic Worker isolate) | Cloudflare Commander hands, edge API/blackboard composition, zero-trust JS scripts | **Existing** in `workers/ai-proxy/src/code.ts` & `commander.ts` (`^0.5.1`) |
| **Local / Python Sandbox** | **FastMCP 3.1 `CodeMode`** with **Monty** sandbox | Local Python orchestration over Houdini (`hython`), FAB, Unreal Python bridges, and VoxVision scripts with strict filesystem & egress allowlists | **Planned** (replaces ad-hoc raw tool registration in `src/mcp/server.ts`) |

### Concrete UPMD YAML Frontmatter Contracts

Building additively on `src/workflows/upmd.ts` (`upmd` 0.2.7 fenced `[name:…, deps:…]` blocks), each swarm worker workflow declares a machine-readable **YAML frontmatter contract** specifying `consumes`, `produces`, `tool_namespaces`, and `gate: approved_to_run`.

#### 1. Houdini Worker (`workflows/swarm-houdini-terrain.md`)

```yaml
---
schema: timmy.upmd-slot/1
slot: terrain_mesh
engine: houdini
consumes:
  - slot: scene_intent # bootstrap slot verified by cue vet / nickel typecheck
    format: cue
produces:
  - slot: terrain_mesh
    path: artifacts/{scene_id}/terrain_mesh/rev-{rev}/
    artifacts:
      - {format: usd,        provenance: generated, evidence: constructed}
      - {format: bgeo.sc,    provenance: generated, evidence: constructed}
      - {format: asset.json, provenance: measured,  evidence: constructed}
tool_namespaces:
  - blackboard
  - houdini.sop
  - houdini.usd
  - voxvision.readback
gate: approved_to_run
---
```

#### 2. FAB Asset Worker (`workflows/swarm-fab-props.md`)

```yaml
---
schema: timmy.upmd-slot/1
slot: prop_kit
engine: fab
consumes:
  - slot: scene_intent
    format: cue
  - slot: terrain_mesh
    format: usd
produces:
  - slot: prop_kit
    path: artifacts/{scene_id}/prop_kit/rev-{rev}/
    artifacts:
      - {format: usd,               provenance: generated, evidence: declared}
      - {format: glb,               provenance: generated, evidence: declared}
      - {format: kit.manifest.json, provenance: measured,  evidence: declared}
tool_namespaces:
  - blackboard
  - fab.catalog
  - fab.import
  - voxvision.readback
gate: approved_to_run
---
```

#### 3. Unreal Assembly Worker (`workflows/swarm-unreal-level.md`)

```yaml
---
schema: timmy.upmd-slot/1
slot: final_level
engine: unreal
consumes:
  - slot: scene_intent
    format: cue
  - slot: terrain_mesh
    format: usd
  - slot: prop_kit
    format: usd
produces:
  - slot: final_level
    path: artifacts/{scene_id}/final_level/rev-{rev}/
    artifacts:
      - {format: umap,          provenance: generated, evidence: constructed}
      - {format: render.png,    provenance: generated, evidence: constructed}
      - {format: readback.json, provenance: measured,  evidence: checked}
tool_namespaces:
  - blackboard
  - unreal.level
  - unreal.actor
  - unreal.readback
  - voxvision.score
gate: approved_to_run
---
```

> **Gate semantics:** `gate: approved_to_run` requires an operator-minted approval token bound to the specific engine slot (`(scene_id, slot, intent_sha256, plan_hash)`)—minted via CLI (`timmy approve <planHash>`) or a **planned** Master board slot-approval route (`POST /api/master/slots/:sceneId/:slot/approve`). Note that today's `ASKED` node **Open** action (`POST /api/master/plans/:hash/open` → `openPlan`) only opens an agent-requested terminal session and does **not** mint an engine-slot approval token; the two authorities remain strictly separate. Models cannot self-approve (`AGENTS.md §7`).

---

## 6. Agent Pass Credential Isolation

To prevent multi-engine workers, spawned harnesses, and LLM prompts from ever handling raw secrets, commit `7858e42` (PR #127) implements **Agent Pass variable-only credential isolation** in `src/utils/agent-passport.ts` (integrated with clearance tiers `T0`–`T4` in `src/utils/agentpass.ts`, wired into `src/drop/index.ts` and `src/taskforge/intent.ts`, and verified in `tests/organic-autospawn-pipeline.test.ts`):

- **Scoped proxy token minting (`resolveAgentPassport` & `AgentPassportVault`):**
  - Resolves requested credentials from `DEFAULT_CREDENTIAL_KEYS` (`OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `ROBOFLOW_API_KEY`, `OPENHANDS_API_KEY`, `TASKFORGE_API_KEY`, `CLOUDFLARE_API_TOKEN`, `GITHUB_TOKEN`), explicit `requestedKeys`, or host `AGENT_PASS_*` variables into an immutable `AgentPassport` (`schema_version: 'agent-passport/0.1'`, default 15-minute TTL).
  - For each present credential, the process-local sealed `AgentPassportVault` (`sharedPassportVault`, whose `toJSON()` exposes only `{ activeTokens }`) mints an HMAC-SHA256-derived, expiring opaque proxy token (`ap_tok_<32-hex>`) bound to `(passportId, agentId, keyName)` and returns two projections:
    - `envRefs`: non-secret variable references (`$AGENT_PASS_<NAME>`) safe for prompts, configs, logs, and `passportSummary()` receipts.
    - `proxyTokens`: `AGENT_PASS_<NAME>=ap_tok_...` entries for the isolated worker environment.
  - Only the trusted broker/proxy boundary may call `vault.resolve(token, expectedAgentId)` (enforcing TTL expiry and exact `agentId` match); passports can be revoked immediately via `vault.revokePassport(passportId)`.
- **Strict allowlist stripping of raw API keys (`buildIsolatedAgentEnv`):**
  - Constructs spawned worker environments from a strict case-insensitive allowlist of non-secret host variables (`SAFE_HOST_ENV_KEYS`, covering Unix + Windows basics such as `PATH`, `HOME`, `TMPDIR`, `LANG`, `TERM`, `SYSTEMROOT`, `COMSPEC`, etc.) plus explicit caller `allowEnvKeys`.
  - Unconditionally strips `DEFAULT_CREDENTIAL_KEYS`, `passport.boundKeys`, and any variable matching secret/auth patterns (`_API_KEY`, `_SECRET`, `_TOKEN`, `_PASSWORD`, `_PASSWD`, `_PRIVATE_KEY`, `_CREDENTIAL`, `DATABASE_URL`, `AUTH`), injecting only `AGENT_PASS_ID`, `AGENT_PASS_AGENT`, `AGENT_PASS_CLEARANCE`, and opaque `AGENT_PASS_<NAME>=ap_tok_...` tokens.
- **Defense-in-depth log & receipt redaction (`redactPassportSecrets` & `sanitizePayloadForLog`):**
  - Before any string or JSON payload reaches prompts, `.timmy/receipts/runs.jsonl`, `POST /api/master/log`, or SSE broadcasts, vault-tracked raw secrets (longest-first) and common secret prefixes (`sk-or-v1-...`, `sk-...`, `gh*...`, `Bearer ...`) are scrubbed to `[REDACTED:AGENT_PASS]`.
- **Planned swarm extension:** Extend trusted broker-side `vault.resolve()` proxying to the FastMCP Blackboard, Code Mode sandboxes, and Houdini/FAB/Unreal worker bridges so raw API keys remain strictly outside agent containers and 3D engine runtimes.

---

## 7. Visual Control Plane: Rive UI on tldraw SDK

### Current Baseline on `timmy-next`

- **Canvas:** `companion/timmy-app/src/pages/master.jsx` and `master-nodes.jsx` render custom `BaseBoxShapeUtil` nodes (`timmy-agent`, `timmy-session`, `timmy-tool`, `timmy-live`, `timmy-plan`, `timmy-test`, `timmy-note`, `timmy-log`, `timmy-tag`) inside tldraw `5.5.2` `HTMLContainer`s, with Timmy's custom dock (`master-dock.jsx`).
- **Rive mounting:** `companion/timmy-app/src/rive.jsx` delegates to `window.TimmyRive` (`src/companion/client/rive-bindings.js`), loading `/assets/rive/timmy-ui/timmy-ui.riv` (`CONTRACT.json` v2) via `@rive-app/canvas` (`^2.36.0`) served from the same origin (`/vendor/rive/rive.js + rive.wasm`, CDN disabled), while `timmy-live` nodes share a single offscreen 2D canvas via `SharedLiveRivePool` (`companion/timmy-app/src/live-rive-pool.js`).
- **Current limitation:** `TimmyUI` uses legacy imperative state-machine inputs (`State` Number `0..4`, `Hover`, `Pressed`, `ReducedMotion`) plus runtime `artboard.textRun(name)` overrides, and has **no `verified` pose** (`connected` stays `State 0 Idle` while HTML text carries the word).

### Implemented Live Master Log SSE Stream & 50-Node Shared Offscreen Rive Canvas Pool

Commit `7858e42` (PR #127) implements and verifies (`tests/organic-autospawn-pipeline.test.ts`, 12/12 Vitest passing) the real-time event transport and 50-node Rive rendering pool behind organic `LIVE` nodes on the Master board:

- **Live Master Log Ingest & SSE Stream (`src/companion/runlog.ts`, `src/companion/server.ts`, `companion/timmy-app/src/master-store.js`):**
  - `POST /api/master/log` (`RUN_LOG`) validates incoming `{ v: 1, ts?, kind, payload }` envelopes via `validateIngestEvent()` (returning `400` on malformed bodies), scrubs home paths (`scrubHomes`) and secrets (`sanitizePayloadForLog`), stamps `project_id` in shared `TIMMY_STORE` mode, appends to `.timmy/receipts/runs.jsonl`, and broadcasts immediately to subscribed project SSE clients (`201 { ok: true, event, clients }`).
  - `GET /api/master/log/stream` (`RUN_LOG_STREAM`, also served on `GET /api/master/log?stream=1` or `Accept: text/event-stream`) maintains per-project SSE streams with keep-alive `: ping` heartbeats and clean shutdown teardown (`runLog.closeAll()`).
  - Runtime hot-drop watchers (`src/drop/index.ts`, wired into `startCompanionServer` in `src/companion/server.ts`) broadcast `agent.start`, `intent.predict`, `intent.verify`, `intent.recode`, `agent.done`, and `agent.error` events straight to SSE clients so `LIVE` nodes spawn and transition in real time without polling lag.
- **50-Node Organic `LIVE` Nodes & `SharedLiveRivePool` (`companion/timmy-app/src/live-rive-pool.js`, `master-nodes.jsx`, `master-words.js`):**
  - Incoming `agent.start` events queue lightweight `timmy-live` (`LIVE_SHAPE`, `236×122`) nodes through `createLiveSpawnQueue()` with `100–300 ms` staggered pop jitter and `organicClusterPlace()` golden-angle polar clustering + collision-nudge repulsion (no rigid grid), capped at `LIVE_NODES_MAX = 50` with completed/LRU eviction (`ensureLiveNode`).
  - `SharedLiveRivePool` (`getSharedRivePool()`) instantiates **at most one** shared detached offscreen 2D `<canvas>` (`160×96`, falling back to `OffscreenCanvas` in workers) and **zero** per-node WebGL contexts (`stats().canvasCount <= 1`, `stats().webglContexts === 0`) across all 50 simultaneous `LIVE` nodes.
  - Loads `/assets/rive/timmy-ui/timmy-ui.riv` (`AgentConsole`, state machine `TimmyUI`) once, drives lifecycle poses (`birth`, `working`, `idle`/`done`, `failed`/`error` via `triggerBirthToIdle`), caches reusable data-URL snapshots per phase (`frameFor(phase)`), respects `prefers-reduced-motion`, and degrades cleanly to pure HTML/CSS state when Rive WASM is absent (SSR/headless/tests).

### Avoiding Chrome's 16-Context WebGL Cap

As the Master board scales to concurrent swarm nodes (`Agent` + `Houdini` + `FAB` + `Unreal` + `VoxVision` + `OpenHands` + `TOOL` / `ASKED` cards), mounting one WebGL canvas per tldraw `HTMLContainer` quickly hits Chromium's **~16 active WebGL context cap**, causing silent context loss on older nodes.

- **Default strategy (stay 2D Canvas):** Continue using `@rive-app/canvas` (2D Canvas renderer) for all standard board cards (`AgentConsole`, `ProviderCard`, `ActionButton`), which incurs **0 WebGL contexts** regardless of board node count.
- **WebGL2 opt-in rule (if vector feathering / GPU shaders are added):** If upgrading to `@rive-app/react-webgl2`, **mandate `useOffscreenRenderer: true`** so all Rive node instances share **one** offscreen WebGL2 context and blit into per-shape 2D canvases—preventing context exhaustion even at 50+ nodes.

### Migrating to Rive Data Binding / View Models (`timmy-ui.riv` v3)

To eliminate brittle integer-to-state mapping (`0..4`), deprecated React `useStateMachineInput` patterns, and fragile `artboard.textRun(...)` string mutations:

- **Runtime alignment:** Because `useViewModelInstanceEnum`, `onTrigger`, and `useGlobalViewModelInstance` are React hooks, adopting them inside `companion/timmy-app/src/rive.jsx` requires migrating the companion's mount layer from the imperative `window.TimmyRive` (`@rive-app/canvas`) wrapper to a React Rive runtime (`@rive-app/react-canvas` for 0-WebGL 2D boards, or `@rive-app/react-webgl2` with `useOffscreenRenderer: true`). If any surface keeps imperative `@rive-app/canvas` mounting, it must bind to the same View Models through the imperative JS Data Binding API (`rive.viewModelByName()` / `vmi.enum()` / `vmi.trigger()`) rather than React hooks.

| Legacy Pattern (`timmy-ui.riv` v2) | Target Data Binding / View Model (`timmy-ui.riv` v3) | Benefit |
|---|---|---|
| Imperative `State` Number (`0..4`) / deprecated `useStateMachineInput` | **`useViewModelInstanceEnum`** (or imperative `vmi.enum()`) bound to a typed `NodeStatus` enum (`idle`, `working`, `awaiting`, `stopping`, `stopped`, `failed`, **`verified`**) | Compile-time/contract-checked enum states; zero magic numbers. |
| DOM `<button>` wrapper + `Pressed` Bool workaround on `ActionFace` | **`onTrigger`** (or imperative `vmi.trigger()`) View Model trigger bindings for **`Open`** / **`Approve`** and **`Dismiss`** on `ASKED` and `gate: approved_to_run` nodes (preserving accessible HTML `<button>` semantics alongside) | Clean bidirectional operator triggers directly coupled to the Rive press animation. |
| Per-node polling / `window.TimmyRive` imperative fan-out | **`useGlobalViewModelInstance`** for shared scene-level telemetry (`.intent` hash, active spend vs. budget cap, kill-switch state, reduced-motion flag) | Single reactive source of truth across every Rive node on the tldraw board. |
| No `verified` pose (`CONTRACT.json` maps `connected` → `State 0 Idle`) | **New `verified` pose** authored in `timmy-ui.riv` v3 | Distinct visual indicator strictly gated on cryptographically verified receipts / passing `voxel_score.py` + readback gates (`DESIGN.md`: green only for proof). |

### Visualizing Slot Handoffs with tldraw's Workflow Starter Kit (`BindingUtil`)

Today `master-nodes.jsx` links nodes using standard tldraw `arrow` shapes (`link()` + `faceLimbs()`). For the multi-engine swarm, adopt **tldraw's workflow starter kit architecture**:

- **Typed Ports & `BindingUtil` Connections:** Define custom `PortBindingUtil` bindings anchoring typed output ports (`terrain_mesh:usd`, `prop_kit:usd`, `final_level:umap`, `vox_record:timmy.vox/1`) to matching downstream input ports.
- **Visualizing Blackboard State Live:** Port connectors reflect live FastMCP Blackboard transitions:
  - **Dashed amber** — waiting on `gate: approved_to_run` (operator slot approval token or `Dismiss`)
  - **Animated cyan** — slot `claimed` / executing inside Houdini, FAB, or Unreal
  - **Solid green** — artifact `published` + VoxVision / readback `verified` (receipt hash attached to edge metadata)
  - **Red** — Verifier failure, `stale` upstream invalidation, or `post_delta` violation (clicking edge opens the offending delta or Rerun `.rrd` slice)

---

## 8. Light-Core vs. Heavy-Architecture Gap Assessment & Next Steps

### Honest Gap Assessment

Inspecting `main` vs. `timmy-next` (`7858e42`, post-PR #127) reveals a clear architectural split:

1. **Heavy distributed infrastructure already exists—but is fragmented across branches and lanes:**
   - `timmy-next` is **1,870 commits ahead of `main`**, while `main` does not yet contain `companion/timmy-app/` (the Master screen), `src/session/`, `src/vox/`, `src/workflows/`, `src/taskforge/`, or `src/utils/agent-passport.ts`.
   - Heavy distributed components exist across `timmy-next` and order branches: Cloudflare Agents SDK `Commander` & `Timmy` Durable Objects (`workers/ai-proxy/`), `@cloudflare/codemode` Dynamic Worker execution, CUE-vetted multi-topology swarms (`lanes/swarm/`), Tailscale DGX Engine Room (`lanes/engine-room/node.mjs`), licensed tldraw + Rive Master UI with `POST /api/master/log` SSE & `SharedLiveRivePool`, and the verified organic autospawn `.intent` / Agent Pass pipeline (`7858e42`).
2. **Missing 1-second local "Light Core":**
   - Neither `main` nor `timmy-next` currently provides a zero-friction, 1-second local startup loop uniting **Zellij KDL (`src/agent/layouts/layout-timmy.kdl`) + UPMD frontmatter workflows (`src/workflows/upmd.ts`) + one local FastMCP server + Git snapshot/undo** without requiring Cloudflare edge tokens, separate companion servers, or manual tmux wiring.
   - `src/session/session.cue` lists `zellij` as a named-only engine while `TmuxEngine` is the only implemented session backend.
3. **VoxVision & Roboflow are disconnected from the Master control plane:**
   - `companion/timmy-app/src/pages/voxvision.jsx` is a separate read-only table ("This page reads records; it runs nothing"), `scripts/roboflow-mcp-server.ts` runs as a standalone stdio server, and `lanes/geo/voxel_score.py` is a CLI scorer. None of them automatically spawn or update nodes on the Master tldraw canvas (`master-nodes.jsx`).
   - `SAM 3`, `Depth Anything 3`, `fVDB`, FAB integration, FastMCP 3.1 Monty Code Mode, and full spatial Critic / conversation-fork OpenHands loops (beyond the verified `runIntentPipeline` base in `src/taskforge/intent.ts`) are **not yet implemented**.

### Phased Roadmap

#### Phase 1 — Consolidate `timmy-next` → `main` & Lock Down the 1-Second Light Core

- **Branch consolidation:** Merge `timmy-next` into `main` with `DOCTRINE §13` keep assertions ensuring existing CLI verbs, Ink TUI, receipt chains, companion pages, and tests stay green.
- **1-Second Light Core entrypoint:** Unify four local primitives into one deterministic startup command:
  1. **Zellij KDL** (`src/agent/layouts/layout-timmy.kdl` + `ZellijEngine` implementing `src/session/engine.ts` alongside `TmuxEngine`)
  2. **UPMD** (`src/workflows/upmd.ts` extended to parse YAML frontmatter contracts)
  3. **Single local FastMCP server** (consolidating `src/mcp/server.ts` + `scripts/roboflow-mcp-server.ts` under one local stdio/SSE endpoint)
  4. **Git undo / worktree snapshots** (ephemeral git worktrees or non-commit file/tree snapshots before mutable agent steps so every local turn is 1-command reversible without violating `AGENTS.md §7`; actual `git commit` checkpoints always require explicit operator authorization)
- **Wire existing VoxVision & Roboflow into Master auto-nodes:** Emit `timmy-vox` / `timmy-tool` auto-nodes onto `master-nodes.jsx` whenever `/inspect`, `/measure`, `/detect`, `/compare`, or `roboflow_*` runs, displaying provenance tags and receipt verification status inline.

#### Phase 2 — FastMCP Blackboard, Code Mode & `.intent` Validation

- **`.intent` CUE bridge:** Add `schemas/intent.cue` (and optional Nickel mirror) bridging the shipped JSON/YAML/frontmatter parser (`src/taskforge/intent.ts`) into mandatory `cue vet` / `nickel typecheck` pre-flight validation and `scene_intent` bootstrap verification.
- **4-Tool FastMCP Blackboard:** Implement `read_state`, `claim_slot`, `publish_artifact`, and `post_delta` over SQLite (with fencing tokens, atomic budget reservations, idempotency keys, durable verification queue, and cascading invalidation) + immutable `artifacts/<scene_id>/<slot>/rev-<n>/` folders, appending hash-chained receipt entries to `.timmy/receipts/runs.jsonl`.
- **2-Tool Code Mode (`search` + `execute`):**
  - Keep schema overhead ~1,000 tokens across Houdini, FAB, Unreal, and VoxVision APIs.
  - Reuse `@cloudflare/codemode` (`workers/ai-proxy/src/code.ts`) for edge JS isolates and integrate **FastMCP 3.1 `CodeMode` (Monty sandbox)** for local Python/3D orchestration with broker-side Agent Pass token resolution (`src/utils/agent-passport.ts`).

#### Phase 3 — OpenHands Predict–Analyze–Recode, 3D Engine Swarm, VoxVision fVDB/Rerun & Rive View Models

- **OpenHands Predict–Analyze–Recode:** Anchor spatial `PLAN.md` + `prediction.json` manifests, `PreToolUse` + `/goal` Critic verifiers, Docker-isolated execution (`workers/openhands/timmy_openhands.py` + `timmy-test`), and conversation-fork hypothesis audits onto the verified `runIntentPipeline` base (`src/taskforge/intent.ts`).
- **Multi-Engine Swarm Execution:** Activate the Houdini (`terrain_mesh`), FAB (`prop_kit`, new adapter), and Unreal (`final_level`, wiring `workers/unreal/timmy_unreal.py` + `unreal_readback.py`) UPMD contracts on the blackboard behind `gate: approved_to_run`.
- **VoxVision Adaptive Voxel Loop:** Build Depth Anything 3 / Depth Pro + `SAM 3` / `RF-DETR` → Battleship uncertainty heat map → sub-voxel Hermite Dual Contouring / SVO slabs / SDF bricks on `fVDB`, benchmarked on M5 Max (128 GB, `128³`–`512³`) with DGX Spark tailnet offload (`lanes/engine-room/node.mjs`), streaming `.rrd` diagnostics to `Rerun` and scoring via `lanes/geo/voxel_score.py`.
- **Rive v3 View Models & tldraw `BindingUtil` Ports:** Recompile `timmy-ui.riv` with Data Binding View Models (`useViewModelInstanceEnum`, `onTrigger` for `Open`/`Approve`/`Dismiss`, `useGlobalViewModelInstance`, and the new `verified` pose), migrate companion mounts to `@rive-app/react-canvas` (or `@rive-app/react-webgl2` with `useOffscreenRenderer: true`) — or imperative JS View Model bindings where `@rive-app/canvas` stays — and wire tldraw `BindingUtil` port connectors for live Houdini → FAB → Unreal → VoxVision slot handoffs.
