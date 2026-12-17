# Timmy Architecture

Timmy is organized into four core layers documented at high level in [`docs/timmy-architecture.md`](docs/timmy-architecture.md): the terminal interface (`cli.tsx`, `src/tui/`, `src/repl/`, `src/workbench/`), the agent core (`src/agent/core.ts`, `src/agent/chat-session.ts`), the runner and receipt layer (`scripts/`, `src/utils/receipts.ts`, `.timmy/receipts/`), and the edge/companion layer (`src/companion/`, `companion/timmy-app/`, `wrangler.jsonc`).

This document details the **Master board auto-node system** introduced across rounds R22–R25 (on `timmy-next` and the `claude/r24-node-logs-autonodes` lineage), including its end-to-end trigger paths, its exact relationship to Roboflow, vision models, and VoxVision, and its current implementation state.

---

## Master Board Auto-Node System

### 1. What the Auto-Node System Does

The Master page (`timmy app` → `/app?page=master`, implemented in `companion/timmy-app/src/pages/master.jsx`) pairs the project's live agent chat on the left with a persistent, licensed `tldraw` board (`master-run`) on the right. Companion-backed nodes (`timmy-agent`, `timmy-session`, `timmy-tool`, `timmy-plan`, `timmy-log`, and live `timmy-test` run state) are live views over state already held by the companion (sessions, run log events, receipts, pending plans, Control Room runs), whereas user-authored content and board metadata (`timmy-note` text and order/harvest metadata, manual wires, `timmy-op` inputs/parameters, and unstarted `timmy-test` proposal/refusal metadata) live in the saved `tldraw` board document (`master-run`).

#### Dual-Pane Layout & Composer

- **Left pane (`Repl` in `companion/timmy-app/src/pages/master.jsx`)**: Runs the project's real chat turn (`POST /api/chat/turn`, `POST /api/chat/answer`, `POST /api/chat/stop`, `POST /api/chat/new`) with three composer palettes:
  - `/` attaches a project skill (`skills/`, `.agents/skills/`, `.claude/skills/`, `skills-lock.json`, truncated at `SKILL_TEXT_MAX = 12,000` chars) or runs a page command (`/new`, `/stop`, `/model`, `/sessions`, `/logs`, `/fit`, `/help`).
  - `@` attaches a read-only summary of an integration from `GET /api/catalog` (grants no additional tools).
  - `+` adds a harness session (`+ <harness> [<endpoint>:<model>] [agents] [sends=<n>] [minutes=<n>]`), shell (`+ shell`), arbitrary argv (`+ -- <program> [words…]`), or Workspace operation (`+ workflow [words]`).
- **Right pane (`Board`)**: Persists per project via `/api/app/boards` and `/api/app/desk` (`board=master-run`, optimistic revision saves via `keepDesk` in `companion/timmy-app/src/pages/canvas.jsx`). On `timmy-next` (R25 lean layout), the split defaults to 32% chat / 68% board with a single 36 px summary bar.

#### Node Types (`companion/timmy-app/src/pages/master-nodes.jsx`)

| Shape type | Badge | How it appears | Purpose & interactive controls |
|---|---|---|---|
| `timmy-agent` | `AGENT` | Created on initial mount (`firstNodes`) | Shows active model/route, turn ID, agent-shared session count, native Rive `AgentConsole` (`ConsoleFace`), and an always-open visual log pane of the agent's own chat steps (up to 80 lines). |
| `timmy-log` | `LOG` | Created under the agent (`firstNodes`) | Lists up to 40 session receipts (`via: 'timmy-session@1'`) from `GET /api/master/state` (`sessionReceipts()` reads `TIMMY_STORE` when set, else the project's `runs` chain; it filters by `via` without filtering by `project_id`). |
| `timmy-tool` | `TOOL` / `PLUGIN` | **Auto-added** when `GET /api/master/log` first lists a non-`session_*` `chat.tool` event | Labeled `PLUGIN` when `/(^\|_)mcp(_\|$)/` matches the tool name, otherwise `TOOL`. Shows total/failed/denied counts, latest status dot, and an inline visual log pane of up to 40 calls with timestamps, status (`asked`, `ran`, `failed`, `denied`), and turn IDs. |
| `timmy-plan` | `ASKED` | **Auto-added** while a plan waits in `master.pending` (`session_propose` or MCP `timmy_session_plan`) | Displays exact `planLines()` from the session service (engine, program/argv, folder, mode, route, minutes/sends), the agent's unverified reason (`note`), a native Rive `ActionButton` (**Open `<name>`**), and **Dismiss**. Starts nothing until a person presses **Open**. |
| `timmy-session` | `HARNESS` / `PROGRAM` | **Auto-mirrored** for every non-closed session in `master.sessions` (replaces its `timmy-plan` node in place when opened from a plan) | Renders a per-session Rive `AgentConsole` (`SessionFace`), session metadata and remaining agent quota (`agentRoom`), live terminal screen polled every `1200 ms` (`GET /api/master/sessions/:id/screen`, reporting observed `screen changing` or `quiet N s`), a folded visual log pane (`▸ LOG`) of that session's receipts, inline text input, `⏎ Enter`, `■ Interrupt`, `Close`, and `Harvest ›`. |
| `timmy-tag` | `SKILL` / `INTEGRATION` | Added left of `timmy-agent` when `/` or `@` attaches an item | Displays attached skill metadata (path, bytes, truncated flag, SHA-256 prefix) or catalog integration state. |
| `timmy-note` | `NOTE` / `ORDER` / `HARVEST` | User-created via dock `Note (N)`, paste, or `Harvest` (R24 slices 3–4) | Holds up to 2,000 characters. **Add** queues it as a sequential chat turn order (green `timmy-leaf` limb, with `Take back` / `Add again`); **Branch** forks it to ticked hands (brown `timmy-bark` limb); **Ask ›** injects it into the composer without sending. Harvested notes are blocked from running in the shell hand. |
| `timmy-test` | `TEST` | Created by branching a note to a Control Room test hand (R24 slice 5a) | Plans and runs OpenHands (Docker) or Qwen Code via `/api/control/*` on a copy of the project using a local Ollama model. Controls: local model selector, Rive **Start** button, **Plan again**, **Stop**, **Recover**, **Harvest ›**, and link to diffs in Control Room. No state is green. |
| `timmy-op` & `timmy-display` | `WORKFLOW` / `FILE` | Added via `+ workflow` or the dock `Node` menu (`op-node.jsx`, `display-node.jsx`) | Shared Workspace executable operation nodes and output display nodes backed by `/api/workflow/*`. |

#### Visual Log Panes & Edge Semantics

- **Per-node visual log panes (`NodePane` in `master-nodes.jsx`)**: Auto-scrolling log lists bound to the project's single run log (`GET /api/master/log?max=300`), with an `all ↗` button that opens the live **Logs** page (`companion/timmy-app/src/pages/logs.jsx`). `timmy-agent` merges log rows with live in-flight SSE tool calls (`agentLines`); `timmy-tool` filters calls for its tool (`toolCalls`); `timmy-session` starts folded to its last receipt (`sessionLines`) and expands via `▸ LOG`.
- **Arrows (`MASTER_EDGE = 'timmy-master'`)**:
  - **Dashed orange (`asked`)**: `timmy-agent` → `timmy-plan` (waiting proposal).
  - **Dashed light-green (`may-use`)**: `timmy-agent` → `timmy-session` (agents permitted, no agent action observed yet). Upgrades to **solid light-green** once `agentUsed(runlog, id)` observes an `ok` receipt with `by: 'agent'` and event `send`, `keys`, or `interrupt`.
  - **Solid light-blue (`called`)**: `timmy-agent` → `timmy-tool` (observed tool call in the run log).
  - **Dotted grey (`wired`)**: Manual user connection from dock `Wire (W)` (informational only).
  - **Elbow limbs (R24 slice 4, `master-limbs.js`)**: Brown (`timmy-bark`) hand-drawn (`branch`) and dotted (`harvest`); green (`timmy-leaf`) solid (`add`).
- **Custom toolbar ("the dock", R24 slices 3–4, `master-dock.js` / `master-dock.jsx`)**: Uses tldraw's official customization API (`components`, `tools`, `overrides`, `overlayUtils`, `options`) to replace tldraw's generic drawing tools with 10 Timmy tools (`Pick (V)`, `Move (H)`, `Node`, `Note (N)`, `Wire (W)`, `Branch (B)`, `Add (G)`, `Harvest (R)`, `Ask (A)`, `Trace (T)`), view controls (`Tidy`, `Fit (⇧1)`, zoom `⇧0`), and custom amber cursors/drag box/selection frame while preserving tldraw's license notice.

---

### 2. How Node Generation Is Triggered

Node generation follows two deterministic, companion-recorded data paths—the board never infers nodes from raw model prose. Path A reads the append-only project bus and run log, while Path B reads pending plan files under `.timmy/sessions/plans/` (which are removed on open, dismissal, or 24-hour expiry, while open/dismiss outcomes are appended to the receipt chain).

#### Path A: Agent Tool Calls → `TOOL` / `PLUGIN` Autonodes & Node Log Panes

```
POST /api/chat/turn (src/companion/chat-run.ts)
  └─ openChatSession (src/agent/chat-session.ts)
       └─ AgentCore tool loop (src/agent/core.ts) + gateTools (src/repl/approvals.ts)
  └─ tap: chatRecorder() (src/companion/runlog.ts, mounted in src/companion/server.ts)
       └─ publish() → project event bus (src/bus/index.ts)
            chat.turn.start | chat.tool | chat.needs_you | chat.answer | chat.turn.end | chat.error
  └─ GET /api/master/log?max=300&sig=<sig> (src/companion/runlog.ts)
       └─ readLogs() (src/workbench/logs-tab.ts) + refOf() (extracts turn, tool, call, status, session, event, by, plan)
       └─ returns { same: true, sig } while file stats + 15 s staleness window are unchanged
  └─ MasterPage polls readRunLog() every 1200 ms (companion/timmy-app/src/master-store.js)
       └─ toolCalls(runlog) (master-words.js): skips /^session_/, coalesces call lifecycle (asked → ran|failed|refused)
       └─ ensureToolNode(editor, name) (master-nodes.jsx): creates timmy-tool above timmy-agent + solid 'called' arrow
```

- **Caps and suppression**:
  - `TOOL_NODES_MAX = 12` (`master-nodes.jsx`): at most 12 auto-added `timmy-tool` nodes are created on the board; additional tools remain recorded in the project log and visible on `/app?page=logs`.
  - `RUN_LOG_ROWS = 300`: node panes reflect the newest 300 rows returned by `GET /api/master/log` (rows that age out display an explicit note rather than silently appearing empty).
  - Deleting a `timmy-tool` or `timmy-session` shape fires `editor.sideEffects.registerAfterDeleteHandler`, adding it to `dismissedTools` / `dismissed` so it is not re-added during the current page visit.
  - Camera reframing (`fitBoard` / `showNode`) runs only when `calm()` confirms focus is not currently inside `.tx-master-board`.

#### Path B: Session Proposals (`session_propose` & MCP `timmy_session_plan`) → `ASKED` Nodes & Human Approval

```
(1a) Chat agent calls session_propose (src/agent/session-tools.ts)
       └─ harness ID from Timmy's table only (never arbitrary program argv)
       └─ proposeSession() (src/session/service.ts)
            ├─ makePlan(req, root, { by: 'agent' })
            ├─ checks engine (tmux), route env vars, binary preflight (planNotStartable)
            ├─ enforces cap: PLANS_WAITING_MAX = 8 pending plans per project (exit 20 if full)
            └─ rememberPlan() → writes <project>/.timmy/sessions/plans/<plan_hash>.json (mode 0600, 24 h TTL; write errors are silently caught)
       └─ waitForPlan(hash, since, wait_s) polls planOutcome() every 400 ms (default 90 s, max 120 s)

(1b) External MCP caller calls timmy_session_plan (src/session/mcp.ts → src/session/cli.ts)
       └─ makePlan() + rememberPlan() → writes to the exact same plans/<plan_hash>.json directory (does not enforce PLANS_WAITING_MAX)
       └─ (also remembered without PLANS_WAITING_MAX if timmy_session_open is called without an approval token)

(2)  GET /api/master/state (src/companion/master.ts)
       └─ for the operator: reads pendingPlans(root) (verifies hash & 24 h TTL) and listSessions(root)
       └─ for non-operator accounts: returns HTTP 200 with reduced state (operator: false, here: false, sessionsRefused, empty session/plan/receipt arrays, skills still listed)
       └─ MasterPage polls refreshMaster() every 3000 ms, plus an immediate + 700 ms refresh when SSE reports session_propose

(3)  MasterPage reconciles master.pending → ensurePlanNode() (timmy-plan, dashed orange 'asked' arrow)
       └─ Deleting a timmy-plan node does NOT dismiss it; it returns on the next sync while still pending.

(4)  Human decision on the timmy-plan node (operator + local-machine guarded):
       ├─ Open button (Rive ActionButton) → POST /api/master/plans/:hash/open
       │    ├─ Guards: withToken + withUser + scope.operator === true + fromThisComputer(req)
       │    ├─ openPlan(hash, root, { by: 'person' }): refuses agents (exit 20), recomputes makePlan() and verifies identical plan_hash
       │    ├─ openSession({ ...req, askedBy: 'agent' }, root, { by: 'person' }): starts tmux session with agents:true,
       │    │    seals open receipt (by:'person', asked_by:'agent'), deletes pending plan file
       │    ├─ waitForPlan() sees new session with matching plan_hash & opened_at >= since → returns { opened: true, state: 'opened', id }
       │    └─ MasterPage replaces timmy-plan in place with timmy-session (dashed 'may-use' arrow)
       │
       └─ Dismiss button → POST /api/master/plans/:hash/dismiss
            ├─ Same operator + fromThisComputer guards
            ├─ dismissPlan(hash, root, { by: 'person' }): deletes plan file, seals denied receipt (by:'person', asked_by:'agent', session:null)
            ├─ waitForPlan() returns { opened: false, state: 'dismissed' }
            └─ MasterPage calls removePlanNode()
```

- **Human-in-the-loop safety invariants**:
  - `session_propose` is listed in `READ_ONLY` (`src/repl/approvals.ts`) so it does not trigger a duplicate `NEEDS YOU` modal; pressing **Open** on the `ASKED` node *is* the approval gate.
  - `fromThisComputer(req)` (`src/companion/master.ts`) requires a loopback socket (`127.0.0.1` / `::1`), a loopback `Host` header, and the absence of proxy/tunnel headers (`x-forwarded-*`, `cf-connecting-ip`, `tailscale-user-login`, `ngrok-trace-id`, `via`, etc.).
  - Hosted (non-operator) accounts receive HTTP `200` with reduced state (`operator: false`, `sessionsRefused`, empty session/plan/receipt lists) from `GET /api/master/state`, receive `403` from all `/api/master/sessions/*` and `/api/master/plans/*` routes, and are never offered `createSessionTools()` (`src/companion/chat-run.ts` passes `sessionTools: user.operator === true`).
  - Once a session is opened to agents, `session_read` and `session_send` still require `NEEDS YOU` approval (`src/repl/approvals.ts`, displaying the full text to be sent), while `session_list` and `session_wait` (which accepts no screen-matching pattern in chat) are read-only.

---

### 3. Connections to Roboflow, Vision Models, and VoxVision

#### What Exists in the Repository (Separate Subsystems)

The repository contains substantial Roboflow, vision, and VoxVision implementations outside the Master auto-node system:

| Subsystem | Key paths | What it does |
|---|---|---|
| **Async Vision / Roboflow Runtime** | `src/vision/runtime.ts`, `src/vision/platform.ts`, `src/vision/store.ts`, `src/vision/mcp.ts`, `src/vision/cli.ts`, `src/vision/server.ts`, `scripts/vision-bridge.py` | Local/HTTP Roboflow inference bridge (`inference-sdk` / `inference`), local receipted event archive, feedback/learning queue, cloud sync, standalone HTTP API (`/api/vision/*`, port `4336`), CLI (`timmy vision …`), and 8 MCP tools (`timmy_vision_*`). Workflow execution is gated off until sink controls are qualified; `docs/VISION-REAL-CHECKS.md` records that real Roboflow model inference remains **unverified** (SDK-double unit tests only). |
| **Legacy Roboflow Adapter & MCP** | `src/utils/roboflow.ts`, `src/utils/roboflow-adapter.ts`, `scripts/roboflow-bridge.py`, `scripts/roboflow-mcp-server.ts`, `lanes/wire/sessions/roboflow.json` | Synchronous `roboflowRun` (`upload`, `detect`, `sample`), dataset uploader (`roboflowUpload`), `timmy_roboflow_run` on `src/mcp/server.ts`, and standalone stdio MCP server (`timmy-roboflow`). |
| **Observer Lane** | `lanes/observer/observe.mjs`, `lanes/observer/subscriber.mjs` | Runs Roboflow serverless or local Docker Inference Server (`localhost:9001`: `doctr/ocr`, `clip/compare`, `yolo_world/infer`) over rendered PNGs/videos, seals `observer.evidence` receipts, and writes `companion/boards/observer.board.json` for **Slate 3D** (not Master). |
| **Forge Vision Judge Feed (Stubbed)** | `src/forge/judges/vision-feed.ts` | Normalizes Roboflow-shaped detections into `DetectionObservation` records with literal `inference_judgment_is_proof: false`. Its header explicitly marks the `runPanel` wiring as `INTEGRATION POINT (documented, NOT implemented here)`. |
| **Agent Image Vision Tools** | `src/agent/vision-tools.ts`, `workers/look/look.py`, `src/vision/route.ts` | `observe_image` (deterministic OpenCV pixel/QR/ArUco measurements) and `describe_image` (paid OpenRouter vision model, `NEEDS YOU` every call). |
| **Optional Vision Adapters** | `src/vision/integrations/registry.ts`, `src/vision/integrations/runner.ts` | 9 CLI-invoked adapters (`camera-fit`, `mcap`, `plotjuggler`, `viser`, `fiftyone`, `paraview`, `trame`, bounded `openhands` Qwen review, `cosmos` NVIDIA Cosmos3-Edge Reasoner). Catalog explicitly notes: `Not yet a Workspace node`. |
| **Spatial Model Review Tools** | `src/agent/spatial-model-tools.ts`, `src/vision/spatial/*` | `list_local_spatial_models`, `read_spatial_model_context`, `review_spatial_with_local_model` (local Ollama spatial review over verified volume manifests or saved Spline/Hana MCP envelopes). |
| **VoxVision** | `src/repl/vox.ts`, `src/vox/*`, `src/companion/panels/vox.ts`, `companion/timmy-app/src/pages/voxvision.jsx`, `src/companion/client/panel-vox.js` | Terminal REPL commands (`/inspect`, `/measure`, `/detect`, `/compare`, `/vox view`) executing deterministic local readers (OpenCV Look, STL, CadQuery/OCP STEP, Blender `.blend`, `ffprobe`/`ffmpeg` video, Gaussian-splat PLY, `lanes/geo/voxel_score.py`) plus optional Roboflow hosted predictions (`/detect <image> roboflow <project>/<version>`, recorded strictly as unverified model claims). The companion page (`/app?page=voxvision`, `/api/panel/voxvision/*`) is **read-only**: it views sealed `results/vox/<id>.json` records and copies commands for the terminal. |

#### Actual Wiring to the Auto-Node System Today

- **No direct code connection**: Zero files in the Master auto-node stack (`companion/timmy-app/src/pages/master*.jsx`, `companion/timmy-app/src/master-*.js`, `src/companion/master.ts`, `src/agent/session-tools.ts`, `src/session/*`) import or invoke Roboflow, `src/vision/*`, `src/vox/*`, or `/api/panel/voxvision/*`. There are no dedicated Roboflow, vision-model, or VoxVision node shapes on the Master board.
- **What IS indirectly reachable on Master today**:
  1. **Local spatial-model tools → generic `TOOL` autonodes**: `defaultTools` (`src/agent/tools.ts`, loaded by `openChatSession` in `src/agent/chat-session.ts`) includes `list_local_spatial_models`, `read_spatial_model_context`, and `review_spatial_with_local_model`. When the Master chat agent invokes them, `chatRecorder` logs `chat.tool` events and the board automatically creates generic `TOOL` (`timmy-tool`) autonodes for them.
  2. **3D Gaussian-splat Workspace operations (`+ workflow` / dock `Node`)**: `GET /api/workflow/operations` (`src/companion/workflow-ops.ts`) exposes `spatial.kiri-crop-export`, `spatial.brush-train`, and `spatial.gsplat-smoke` (plus `stream-studio.animate-image` and `animate.export`) as `timmy-op` nodes. No Roboflow, OpenCV Look, vision-bridge, or VoxVision operation is registered in `OPERATIONS`.
  3. **Passive `@` catalog tags**: The Master composer's `@` palette queries `GET /api/catalog` (`src/capabilities/catalog.ts`), which lists `vox:*` (including `vox:roboflow` and `vox:look`), `vision:*`, and `spatial:*`. Selecting one creates a passive `INTEGRATION` (`timmy-tag`) node and prepends a status line to the next message without adding any tool.
- **What is explicitly NOT wired to Master chat yet**:
  - `createVisionTools()` (`observe_image`, `describe_image`) is wired only into the terminal REPL (`src/repl/main.ts`), **not** into `openChatSession()` (`src/agent/chat-session.ts`), so Master chat turns do not have `observe_image` or `describe_image` by default.
  - `createMcpTools()` (`list_mcp_tools`, `list_mcp_command_tools`, `call_mcp_tool`) is likewise wired only in `src/repl/main.ts`, **not** in `src/agent/chat-session.ts`. Consequently, although `toolKind()` (`master-words.js`) is ready to badge MCP tool calls as `PLUGIN` nodes, the Master chat agent cannot call external MCP servers (such as `timmy-roboflow` or `timmy_vision_*`) directly from its default toolset.
  - Historical branch `feat/vision-register-companion-studio` (`f0780cdf`, v0.7.4) predates R22–R25 and belongs to the earlier vision register / Mission Studio work, unrelated to the Master auto-node system.

---

### 4. Current State of the Implementation

#### Branch Distribution

- **`main` (`08006fb9`)**: Does **not** contain the session service or Master auto-node system.
- **`claude/r24-node-logs-autonodes` (`de17c78c`)**: Contains R24 slice 2 (per-node visual log panes, `TOOL`/`PLUGIN` and `ASKED` autonodes, `session_propose`, `openPlan`/`dismissPlan`/`waitForPlan`, `refOf()` in `runlog.ts`), building on `claude/r22-sessions` (`4463176f`), `claude/r23-master-screen` (`0bb06c32`), and `claude/r24-logs-workflow` (`f2704e4c`).
- **`timmy-next` (`92092b27`)**: Superset of `claude/r24-node-logs-autonodes`, additionally carrying:
  - `claude/r24-timmy-toolbar` (`3fcbfa96`): R24 slice 3 custom Master dock, cursors, selection frame, `timmy-note`, and manual `Wire`.
  - `claude/r24-note-branches` (`314a3c7d`): R24 slice 4 note `Branch` (brown), `Add` (green order queue), `Harvest`, `Trace`, Tidy tree layout, one-task sessions (`--task`), and `pydantic-deep` (17 harnesses total).
  - `claude/r24-test-node` (`048e183e`, `af6df102`): R24 slice 5a `TEST` node (`timmy-test`) backed by Control Room `/api/control/*`.
  - `claude/r25-lean-master` (`2332d8f7`, `20e10296`) & `claude/r25-public-export` (`92092b27`): R25 lean Master page, privacy sweep, Hand/Move pan fixes, and public export tooling.

#### Implemented End-to-End vs. Scripted/Mocked Verification

- **Real end-to-end code exercised in automated suites (Linux)**:
  - Express companion server and auth/local-machine routes (`/api/master/*`, `/api/chat/*`, `/api/control/*`, `/api/app/desk`), built React 19 / `tldraw` 5.5.2 web app bundle, `AgentCore` tool loop, `chatRecorder` → bus → `readLogs` → `GET /api/master/log`, `src/session/service.ts` on real `tmux 3.4` (`TmuxEngine`) with `/bin/sh`, Ed25519 hash-chained receipts, and headless Chromium Playwright tests (`tests/timmy-app-master-autonodes-browser.test.ts`, `tests/timmy-app-master-browser.test.ts`, `tests/timmy-app-master-dock-browser.test.ts`, `tests/timmy-app-master-limbs-browser.test.ts`, `tests/timmy-app-master-test-node-browser.test.ts`, `tests/timmy-app-master-lean-browser.test.ts`) alongside unit suites (`tests/session-plans.test.ts`, `tests/master-routes.test.ts`, `tests/master-words.test.ts`, `tests/runlog.test.ts`, `tests/master-dock.test.ts`, `tests/master-limbs.test.ts`, `tests/master-tests.test.ts`).
- **Exercised ONLY with scripted/mocked doubles (not live models or harnesses)**:
  - **Models**: All Master browser tests run against `tests/fixtures/fake-ollama-chat.ts` (scripted stand-in for Ollama). No real LLM runs in the automated suite.
  - **Harnesses**: Browser tests place FAKE shell scripts named `rig` and `qwen` on `PATH` (wrapping `/bin/sh`). Only one real harness (`pydantic-deep` 0.4.2) has been started once by hand from the CLI (not from Master), running on pydantic-ai's built-in `test` model (`docs/sessions.md`). None of the other 16 harnesses in `src/session/harnesses.ts` was run live through Master.
  - **TEST nodes**: `tests/timmy-app-master-test-node-browser.test.ts` uses fake `timmy act` (`tests/fixtures/fake-act-harness.mjs`), fake `docker`, mocked OpenHands preflight, and a scripted Ollama model list; real OpenHands containers and Qwen Code were not run.
  - **New model routes & macOS**: `orcarouter` and `cloudflare` Workers AI session routes were never contacted live. One manual macOS run with local Ollama motivated R25's lean layout (`docs/master-lean-and-providers-spec.md`), but the automated suites have not been run on macOS or with a production tldraw license key.

#### Current Limitations & Gaps

- **Single implemented session engine**: Only `tmux` is implemented; the other 7 engines declared in `src/session/contract.ts` (`zellij`, `rmux`, `hc`, `acp`, `acpx`, `cloudroom`, `pi-durable`) are named-only. Because `tmux` is terminal-only, it cannot enforce `--mode read_only`, emit structured events, or intercept inner-harness permissions.
- **Chat providers & in-app key management**: Master chat routes only through OpenRouter or Ollama (not OrcaRouter or Cloudflare Workers AI). R25 increment 3 (safe in-app provider sign-in / key entry in `docs/master-lean-and-providers-spec.md`) is specified but not yet built.
- **Unbuilt R24 slice 5 increments**: `.intent` and `.predict` cards, automated test-vs-production `ANALYSIS` with `.receipt`, automated check commands on `TEST` nodes, and write-back from test copies are not implemented.
- **Client-side order queue**: The green `Add` order queue lives in Master page state (`master-nodes.jsx`); orders pause when leaving the page and become `held` across reloads (no companion-side order queue yet).
- **Polling & windowing limits**: `GET /api/master/state` polls every `3 s` and re-reads/hashes all project `SKILL.md` files on every poll; `GET /api/master/log` polls every `1.2 s` over a 300-row window with a `15 s` staleness window for job events; boards cap auto-added tools at 12 (`TOOL_NODES_MAX`) and `proposeSession()` (`session_propose`) caps pending plans at 8 (`PLANS_WAITING_MAX`, though MCP `timmy_session_plan` / unapproved `timmy_session_open` bypass this cap).
- **Known edge cases in current backend helpers**: `sessionReceipts()` (`src/companion/master.ts`) does not filter by `project_id` when reading from a shared `TIMMY_STORE`, and `rememberPlan()` (`src/session/service.ts`) suppresses filesystem write errors instead of failing `proposeSession()`.
- **Other gaps**: No cloud backup of boards/records; `+ workflow` node execution from Master was not exercised in R23–R25 browser tests; header-stripping reverse proxies can obscure `fromThisComputer` checks; and several pre-existing Workspace browser test files (`timmy-app-control-targets-browser`, `timmy-app-workflow-browser`, `timmy-app-agent-browser`, `timmy-app-display-nodes-browser`) have documented baseline failures noted in `docs/master-screen.md`.
