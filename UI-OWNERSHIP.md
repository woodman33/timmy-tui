# UI ownership — R11 round 7, "finish the product experience" (2026-10-24)

One writer per file, per shared contract and per native artboard. Independent reviewers do not edit. The integration
branch is `r11/r4-integration` (pushed as `r11/review-build`, draft PR #106); the base revision of this round is `73c2291e`.
Each owner works on `r11/<owner>-r7` from that base in its own worktree and delivers commits the lead merges; the lead
freezes, installs, captures on the Mac and writes the deliverable. Merge, npm publish, tags, deployment, the global
install and paid model/compute spend stay on HOLD; no history is rewritten.

The design direction is the operator's order of 2026-10-24 13:40 PT with its handoff (START-HERE, the three Card Lab
references, the rendered Amber/Glacier studies, REUSE-MAP, the draft design-system skill). The handoff is reference
material: its study CSS/JS and the Card Lab source are adapted, never copied wholesale into this repo.

## The hierarchy every page embeds

Timmy → project → current task → primary next action → work area → contextual tools/details → progress and evidence.
Regions: a permanent grouped left rail; a page title/description above the work; the work in the centre; models or the
selected item's context on the right; task-specific tools beneath the work; a quiet, expandable records area. On a phone
the regions become accessible sheets/navigation without trapping focus or hiding the composer.

## Lanes and writers

| Lane | Writer | Writable files (exactly) | Consumes | Reviewed by |
|---|---|---|---|---|
| Design tokens + shared shell | **H175** | `src/theme/tokens.ts` (the HOMEBREW/terminal values unchanged; the web theme families, type scale, spacing, radii, elevation, motion added), `src/companion/client/companion.css`, `src/companion/client/index.html`, `src/companion/client/shell.js`, `skills/timmy-design-system/**` (the skill updated from the implemented tokens at the end), `tests/theme-tokens*.test.ts`, `tests/companion-shell-*.test.ts`, the font assertions of `tests/companion-page-browser.test.ts` (this round; the policy and vendor-path rules of that file stay) | — (posts the SHELL CONTRACT first) | H168 |
| Chat and its tools | **H171** | `src/companion/client/chat-shell.js`, `chat-shell.css`, `tests/companion-chat-shell-*.test.ts` | H175 shell contract; H169 catalog metadata; H174 mount API | H168, H172 |
| Routes, Workflows, Runs & receipts, Control Room | **H169** | `src/companion/chat-run.ts`, `chat-view.ts`, `run-detail.ts`, `panels.ts`, `src/companion/panels/control.ts`, `src/companion/client/panel-run.js`, `panel-control.js`, `panels.js`, new `panel-run.css`, `panel-control.css`, their tests | H175 shell contract | H168, H172 |
| Models & accounts (Connections), VoxVision, Tools & integrations | **H170** | `src/companion/connections.ts`, `src/companion/client/screen-connections.js`, `screen-connections.css`, `panel-vox.js`, `panel-tools.js`, new `panel-vox.css`, `panel-tools.css`, `src/companion/panels/vox.ts`, `tools.ts`, `tools-inventory.ts`, their tests | H175 shell contract; H174 ProviderCard mount | H168, H172 |
| Identity, account, Files, settings | **H173** | `src/companion/identity/**`, `src/companion/client/account.js`, `account.css`, `account-callback.js`, `src/companion/workspace.ts`, new `panel-files.js`, `panel-files.css`, `panel-settings.js`, `panel-settings.css`, their tests | H175 shell contract | H168, H172 |
| Rive assets and runtime | **H174** | `src/companion/assets/rive/timmy-ui/**` (the editable source, the compiled `.riv`, fonts/licences, `CONTRACT.json`, README), `src/companion/rive-assets.ts`, `src/companion/client/rive-bindings.js`, `rive-components.css`, `screen-inspect-animation.js`, `companion/studio-canvas/src/rive-shape.js`, `license-state.js`, their tests | H175 tokens (the native artboards match the web type system) | H168, H172 |
| Canvas / Houdini, Motion & 3D | **H176** | `companion/studio-canvas/src/**` except `rive-shape.js`, `license-state.js` and the licence lines of `canvas.js`; `companion/studio-canvas/index.html`; `src/studio/templates.ts`, `boards.ts`, `board-items.ts`, `references.ts`, `document.ts` (board/template routes only; identity and project isolation untouched); new `src/studio/templates/*.json` (the guided blank public starters); `src/companion/panels/studio.ts`, `create.ts`; `src/companion/client/panel-studio.js`, `panel-create.js`, new `panel-studio.css`, `panel-create.css`; their tests | H175 shell contract; H174 shape contract | H168, H172 |
| Terminal Workbench | **H177** | `src/workbench/**` (the palette values unchanged), `tests/workbench-*.test.ts` | H175 tokens (semantic names only) | H168 |
| Journeys, captures, recordings, the installed-package mode | **H172** | `tests/journey-*.test.ts`, `tests/user-isolation.test.ts` (unchanged unless told), the capture journeys and sidecars | every lane | H168 |
| Independent visual/interaction review | **H168** | nothing (read-only; findings go to the writers) | every lane | — |
| Integration, merges, gates, freeze, Mac, the deliverable | **lead** | `UI-OWNERSHIP.md`, `DESIGN.md`, `scripts/review/**`, the licence lines of `companion/studio-canvas/src/canvas.js`, merges; this round also `src/companion/server.ts` CLIENT_FILES, `scripts/copy-runtime-assets.mjs`, the policy/tab parts of `tests/companion-page-browser.test.ts`, `tests/helpers/companion-page-kit.ts`, and the project-route mirror of `src/companion/client/companion.js` (`projectRoute` / `readProjectRoute` / `drawProjectRoute` only) | — | H168 |

A file not listed is not written this round without the lead naming its writer here first.

## Shared contracts (versioned; the writer posts, the consumers adapt)

- **SHELL CONTRACT v1 (H175):** token names (`--timmy-*`), the page scaffold (one `section.page` per destination with
  head / work / context / dock / records containers), how a page registers its title, description and primary next
  action, the theme attribute (`data-theme="amber" | "glacier"`, per viewer), the mobile sheets, Help & find.
- **RIVE CONTRACT v2 (H174):** `timmy-ui.riv` artboards and sizes, the `TimmyUI` state machine and inputs, the named
  text runs (each ProviderCard subtitle run named apart; the ActionButton's caption run), the preview variant separated
  from the production artboards at source, the mount API (`TimmyRive.mountConsole / mountProviderCard /
  mountActionButton`), the `timmy-rive` shape's props.
- **CATALOG METADATA (H169):** the models route's per-model description, provider, capabilities, price and "newest"
  ordering when the provider supplies them; absent metadata is `unknown`, never invented.
- **TEMPLATE SCHEMA (H176):** the guided blank starters' shape `meta` (workbench version, page, role, lane, data) and
  the parameter / native-operation bindings on the installed tldraw.

## Status

Posted and kept in the round's handoff by the lead; this file records who writes what, not what is done.

## R12 (2026-10-25): the Timmy app — `companion/timmy-app/`

The operator's 03:04 order and the finish brief: Timmy's main UI as one React app on the licensed tldraw SDK with the native
Rive components, served by the companion at `/app` and opened by `timmy app`. One writer per file this round; the lead
integrated each lane's files one at a time and rebuilt and re-tested on the merged tree.

| Lane | Writer | Files | Reads (contract) |
|---|---|---|---|
| The app shell, the store, Chat, Models & accounts, Canvas, the tests | **lead** | `companion/timmy-app/{index.html,src/app.jsx,app.css,api.js,store.js,nav.js,shell.jsx,ui.jsx,rive.jsx,md.jsx,models-parts.jsx}`, `src/pages/{chat,models,canvas,pending,index}.{jsx,js}`, `scripts/canvas/build-app.mjs`, `src/companion/timmy-app.ts`, `src/app/launch.ts`, the local-catalog scope in `src/companion/chat-view.ts`, `tests/timmy-app*.test.ts`, `tests/companion-local-catalog-scope.test.ts` | RIVE CONTRACT v2 (the mounts, the `timmy-rive` shape reused as is); the `--timmy-ui-*` registry |
| Files, Workflows | **R12 lane A** (a lead's fork) | `src/pages/files.{jsx,css}`, `src/pages/workflows.{jsx,css}` | APP SHELL v1; `/api/files*`, `/api/panel/workflows/docs` |
| Runs & receipts, Control Room | **R12 lane B** | `src/pages/runs.{jsx,css}`, `src/pages/control.{jsx,css}` | APP SHELL v1; `/api/panel/runs/list`, `/api/panel/control/{room,panes}`, `POST /api/chat/stop` |
| VoxVision, Motion & 3D (with the Studio's starters) | **R12 lane C** | `src/pages/voxvision.{jsx,css}`, `src/pages/motion.{jsx,css}` | APP SHELL v1; `/api/panel/voxvision/*`, `/api/panel/create/*`, `/api/panel/studio/{board,open}` |
| Tools & integrations, Help & find, Settings | **R12 lane D** | `src/pages/tools.{jsx,css}`, `src/pages/help.{jsx,css}`, `src/pages/settings.{jsx,css}` | APP SHELL v1; `/api/panel/tools/*`, `/api/workspace`, `POST /api/workspace/prefs` |

Each lane wrote only its own files and its own line of `src/pages/index.js`; anything it needed elsewhere it reported to the
lead (the markdown fence hang, the tool label wrap, the plain word for "not set up": fixed by the lead).

- **APP SHELL CONTRACT v1 (lead):** `nav.js` is the rail's registry (group, glyph, kicker, title, lead, context heading per
  page); a page renders `<Page id actions band context tools fill>` from `shell.jsx` (the head with ONE primary next step,
  the band's `[label, value]` cells of real facts, the work area, the context column, the tools row) and builds its work
  from `<Panel>`, `<Tool>` (a tool without `onClick` is unavailable and says why) and `ui.jsx`'s words; it reads and acts
  only through `api.js` (`getJson`, `postJson`, `call` — the token in a header, never in a URL) and `store.js`; a page's own
  sheet is prefixed `tx-<page>-` and reads only the `--timmy-ui-*` registry and the shell's `--ta-*` materials (made of it).
- **The desk's layout (the operator's 19:03 order):** one sectioned rectangle of two long rows, RUN (01 Ask · 02 Agent ·
  03 Proof) over SETUP (04 Connection · 05 Model · 06 Notes) (`SECTIONS`, `DESK` in `pages/canvas.jsx`); Fit fits the rows'
  height at most 100 % (`fit-y-100`) and the camera pans along them, held inside the desk's bounds (DESK grown to hold every
  shape). A Rive shape on the desk is its title and its native face; the artboard choice and the state's source are in the
  context column, with what the shape does: an ActionButton's request (`meta.request`, sent as a real turn on a trusted
  press), a ProviderCard's Check, the AgentConsole's turn (NEEDS YOU answers, Stop, receipt).
- **Highlights (the operator's 19:04 order):** `--ta-hl-warm` (the family's accent: what you act on), `--ta-hl-cool` (the
  other family's swatch: structure, the agent's lane, depth washes), `--ta-hl-rim` (lit top edges); each a mix of registry
  colours, in about a 60-30-10 proportion. Meanings never move: green is earned, focus is exact `#FFB000`, every state keeps
  its word and glyph, content is never recoloured.
- **The desk:** the Canvas is kept in Timmy's project storage, never in the browser alone: `GET / POST /api/app/desk`
  (`src/companion/timmy-app.ts`, the principal's project under the principal's Timmy home:
  `canvas/projects/<project id>/app-desk/canvas.json`, Studio's revisioned `CanvasDocuments`); the page saves 700 ms after
  the person's last change at the next revision, a save over a newer desk is refused (409) and its version kept as a copy
  beside it, and tldraw's per-viewer `user` records are never saved. The board's React key stays
  `timmy-desk-<key(principal | project root)>`; its
  shapes are `timmy-rive` (RIVE CONTRACT v2, unchanged) and `timmy-card` (`{ w, h, kind: model | receipt | conversation }`,
  each saying when it was read on the page, or "not live"); Export / Import is a `{ format: "timmy-desk", version: 1,
  snapshot }` file.
- **Configure (the operator's 20:38 order):** every capability row says "Configured: Yes / No" (yes = the inventory's
  available AND configured facts; neither is a check that it works; the three facts stay apart in the Tools page's context
  column) and a not-configured row has ONE Configure button. Every one starts the same aid (`companion/timmy-app/src/configure.jsx`,
  the lead's): a ring around the pressed button; a step on another page → that page opens and the ring lands on the exact control,
  focused; a step this page cannot take (a `.env` line, a command, MCPorter's config) → the words, the line to copy and Check
  again (`?refresh=1`), the aid's native Rive ActionButton fed Working / NEEDS-YOU / idle from what the re-read observed. Nothing
  is written or run from the page. The Control Room's fleet and the Tools page's inventory use it; any new capability list does.

## R13 (planned, 2026-10-25 evening): two parallel lanes beside the lead

| Lane | Writer | Files | Reads |
|---|---|---|---|
| 3D Spatial mini app (VoxVision + Kimi K3.1 Pro) | **R13 spatial** (`r13/spatial-3d`) | `src/pages/voxvision.{jsx,css}`, new `src/spatial/**`, new `src/companion/panels/spatial-3d.ts` (+ one marked mount line in `server.ts`), new `tests/timmy-app-spatial*` | APP SHELL v1; `configure.jsx`; the vox and spatial-volume routes |
| Control Room harness wall + the relay | **R13 harness** (`r13/harness-wall`) | `src/pages/control.{jsx,css}`, new `src/harness/**`, new `src/companion/panels/harness.ts` (+ one marked mount line), lanes appended in `src/agent/lanes.ts`, new `src/agent/relay.ts`, new `tests/timmy-app-harness*`, `tests/agent-relay*` | APP SHELL v1; `configure.jsx`; lanes, profiles, the inventory |
| The Master page (chat + the run's board) | **R23** (`claude/r23-master-screen`, stacked on `claude/r22-sessions`) | new `src/pages/master.{jsx,css}`, `src/pages/master-nodes.jsx`, `src/master-store.js`, `src/master-words.js`, new `src/companion/master.ts` (+ one mount in `server.ts`), new `src/agent/session-tools.ts`; one entry in `nav.js` and one line of `src/pages/index.js`; `Turn` and `LiveTurn` exported from `pages/chat.jsx`; the rail folds on this page too (`shell.jsx`) | APP SHELL v1; the Chat's `/api/chat/*`; `/api/catalog`; the boards storage (`keepDesk`); the session service |
| Logs and the short menu | **R24** (`claude/r24-logs-workflow`, stacked on `claude/r23-master-screen`) | new `src/pages/logs.{jsx,css}`, new `src/companion/runlog.ts` (+ one mount in `server.ts`, a recorder tap in `chat-run.ts`); one entry and `SHORT_MENU` in `nav.js`, `menuShort` in `store.js`, the short menu in `shell.jsx` and its rules in `app.css`; the `/logs` page command in `pages/master.jsx`; the rows for Master and Logs in `pages/help.jsx`; `max` and the chat steps' states in `src/workbench/logs-tab.ts` | APP SHELL v1; the Workbench's log reader; the bus |
| The Master board's own toolbar (the dock) | **R24, slice 3** (`claude/r24-timmy-toolbar`, stacked on `claude/r24-node-logs-autonodes`) | new `src/pages/master-dock.jsx` (the dock, the two tools, the four overlay utils, the overrides), new `src/master-dock.js` (its words, Tidy's arrangement, its drawing); the `timmy-note` node, `addNote`, `wireNodes` and `fitBoard` in `src/pages/master-nodes.jsx`; the board's props and the top row in `src/pages/master.jsx`; the dock, cursor and note rules in `src/pages/master.css`; `fillComposer` in `src/master-store.js`, `openable` in `src/master-words.js`; the board's keys and one entry in `pages/help.jsx` | APP SHELL v1; the tldraw SDK's customization API (`components`, `tools`, `overrides`, `overlayUtils`, `options`); `menu.jsx`; the session service through `master-store.js`; `op-node.jsx` (`operations`, `addOperationNode`) |
| Nodes the run adds, and a log in every node | **R24, slice 2** (`claude/r24-node-logs-autonodes`, stacked on `claude/r24-logs-workflow`) | the log pane, the `timmy-tool` and `timmy-plan` nodes and their arrows in `src/pages/master-nodes.jsx`; the run log's reading, the plan actions and the board's effects in `src/master-store.js`, `src/master-words.js`, `src/pages/master.{jsx,css}`; one Help entry in `pages/help.jsx`; `session_propose` in `src/agent/session-tools.ts` (+ its line in `src/repl/approvals.ts`); `proposeSession`, `openPlan`, `dismissPlan`, `planOutcome`, `waitForPlan` in `src/session/service.ts`; the two plan routes and the plans' parts in `src/companion/master.ts`; `ref` on the rows of `src/companion/runlog.ts` | APP SHELL v1; the Logs page's route; the session service; the Rive ActionButton (`rive.jsx`) |
| What a note grows: Branch, Add, Harvest, Trace | **R24, slice 4** (`claude/r24-note-branches`, stacked on `claude/r24-timmy-toolbar`) | new `src/master-limbs.js` (the limbs and their sides, the hands, the shell hand's block, the orders' line, a harvest's text, a lineage, the trace's drawing); `limb`, `faceLimbs`, `branchNote`, `runOrders`, `addOrder`, `takeBackOrder`, `harvestSession`, the note's buttons and state line and the terminal's Harvest button in `src/pages/master-nodes.jsx`; the ten tools, the Node and Branch menus, the lens overlay and Trace in `src/pages/master-dock.jsx`; `DOCK`, `DOCK_VIEW`, the note's size and Tidy's tree (`tidyPlan`'s third argument) in `src/master-dock.js`; the board's two palette colours and the orders' effect in `src/pages/master.jsx`; the limb, order and narrow-pane rules in `src/pages/master.css`; four keys and one entry in `pages/help.jsx`; **in the lead's `store.js`: one change in `send`** (a turn's stream changes only its own turn); `--task`, `TASK_WORD`, `TASK_MAX`, the one-task forms and the `pydantic-deep` entry in `src/session/{harnesses,contract,service,cli}.ts` and `session.cue`; the start delay in `src/session/engines/tmux.ts`; `task` on the session route and rows of `src/companion/master.ts` | APP SHELL v1; the tldraw SDK's theme colours (`themes`), elbow arrows and bindings; the app's `send` and turn; the session service; the lane table's templates |
| A test on a copy: the TEST node | **R24, slice 5a** (`claude/r24-test-node`, stacked on `claude/r24-note-branches`) | new `src/master-tests.js` (the test hands, the plan's request, the node's states and words, what a run changed, a result as a note and as Ask's line); the `timmy-test` node, `planTestNode`, `branchToTest`, `harvestTest`, `allHandsOf`, the note's words for a test and its hands in `src/pages/master-nodes.jsx`; the test actions and the `control` and `tests` slices in `src/master-store.js`; the Branch menu's test group, Harvest and Ask for a test and Tidy's role for it in `src/pages/master-dock.jsx`; a test's word and line in `src/master-dock.js`; the test node's rules in `src/pages/master.css`; one line in `chosenHands` of `src/master-limbs.js`; two keys' words and one entry in `pages/help.jsx`; one line of `/help` in `src/pages/master.jsx` | `/api/control/*` as the Control Room's own page uses it (`src/companion/control-runs.ts`, **not changed**: R15 and R16's), `src/code-agents/**` (not changed) |

The lead keeps the shell, the store, `app.css`, `configure.jsx`, `nav.js`, the tokens and the Rive source (new artboards GuideRing,
HarnessCard, LinkBeam, MenuFold through `create-controls.py` and the Rive CLI on the operator's machine).
