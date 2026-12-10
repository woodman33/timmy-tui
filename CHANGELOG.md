# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Round R24, slice 5a, a test on a copy of the project: on the Master board the dock's **Branch** menu also lists the Control Room's harnesses (**OpenHands** in its container, **Qwen Code**) as test hands, each as found on this computer or with what it needs. Branching a note to one makes a **TEST** node that holds the Control Room's plan (its copy of the project, what it may do, what was checked) and starts nothing; **Start** on the node is the person's approval of that plan, on a model of this computer's Ollama. The node follows the run: its log, what it changed on its copy, the agent's own last words (marked not checked), its receipt in the project's chain, with **Stop**, **Recover** and **Harvest**. The project is not changed by a test. It is the Control Room's engine (`timmy act` on a copy) through its own routes; no runner was added. The page asks the Control Room for its harnesses (which asks this computer's Ollama for its models) only after the person answered that Timmy may look for models on this computer; without that answer no test is offered and nothing is requested. Exercised with a FAKE `timmy act`, a FAKE `docker` and a FAKE model list (`tests/timmy-app-master-test-node-browser.test.ts`); OpenHands itself was not run. Not built: the INTENT and PREDICTION cards and the ANALYSIS that the same order asks for (`docs/master-screen.md`).
- Round R24, slice 4, what a note grows: a note on the Master board can be **branched**, **added** or made from a **harvest**, and the dock is ten tools (**Pick**, **Move**, **Node**, **Note**, **Wire**, **Branch** B, **Add** G, **Harvest** R, **Ask**, **Trace** T) with Tidy, Fit and the zoom beside them; Harness and Workflow are one Node button. **Branch** (brown) forks the picked notes to the hands ticked in its menu, each a real terminal beside the note: a harness with a one-task form is given the note as its one task and ends when it has answered, any other harness is opened and the note typed in, and the shell runs the note's first shell block as one command. **Add** (green) sends a note into the main workflow as an order, one turn of the conversation each, in the order added: while a turn runs the order waits on the board and can be taken back; the line goes on by itself only after a turn that was answered, and after a stop, a failure or a lost connection the next order waits and says why; an order still waiting when the page is closed is held, not sent by the page that opens next. **Harvest** copies a terminal's last screen into a note (which the shell hand will not run: it is a program's words, not yours). **Trace** lights one lineage and dims the rest. Tidy lays out what a note grew as a tree away from the agent, one column a generation, with limbs drawn at right angles in the room between columns. Every state is said in words on the note; green and brown are the operator's order of 2026-12-09. Tested in a headless Chromium with real tmux and `/bin/sh`; the model and the two harnesses in those tests are FAKE (scripts), no real harness or model ran through the page, `rig` is not installed here, and it was not run on macOS. See `docs/master-screen.md`.
- Round R24, slice 4, one-task sessions: `timmy session plan|open --task <text>` starts a program with one task and lets it end, with the harness's own one-task form (`rig -p`, `pydantic-deep run`, `pi -p`, `opencode run`, `hermes -z`, `jcode run`, `aichat`, `deepagents-code`; `timmy session harnesses` shows it) or any program after `--` that holds the word `{task}` once. The task is handed to the program and kept nowhere by Timmy: plans, records and receipts hold its size and SHA-256. A person gives a task; an agent on Timmy's MCP that asks for one is refused. The harness table gains `pydantic-deep` (Pydantic AI's deep agent, 17 entries). One real harness was started through a session, once and by hand: `pydantic-deep` 0.4.2 on pydantic-ai's test model (no model was asked). See `docs/sessions.md`.
- Round R24, slice 3, the Master board's own toolbar: under the board, nine buttons of Timmy's own in place of tldraw's generic tools and zoom menu: **Pick** (V), **Move** (H), **Harness**, **Workflow**, **Wire** (W), **Note** (N), **Ask** (A), **Tidy** and **Fit** (⇧1), with the zoom. Harness, Workflow and Note go where you click next (an outline shows where; Enter puts it in the middle of the view, Esc cancels); a harness is still opened only as your own act through the companion, and is yours alone unless you tick "The agent may use it". Wire makes a wire of your own between two nodes (dotted, grey: it starts nothing and opens nothing); Note is a note of yours on the board, and pasted text becomes one; Ask puts the picked nodes, notes and wires in the message line and sends nothing; Tidy arranges the nodes around the agent in one undoable step; Fit keeps every node clear of the dock. Pick is tldraw's select tool with Timmy's own cursor, drag box (with a count of what it holds) and selection frame (brackets, grips and a label), and Move its hand tool with Timmy's cursor; every other generic tool and its key is off this board, and a double click on the empty board makes nothing. It is made with the tldraw SDK's customization API (`components`, `tools`, `overrides`, `overlayUtils`, `options`): no CSS hides any part of tldraw, and its licence notice is untouched. The page's top row no longer repeats Harness, Shell, Workflow node and Fit, and its status line now says, while tldraw's verdict is not "licensed", whether a tldraw key reached Timmy at all (never the key). Tested in a headless Chromium with real tmux and a FAKE harness script named `rig`; no model was asked, and it was not run on macOS or a touch screen. See `docs/master-screen.md`.
- Round R24, slice 2, nodes the run adds and a log in every node: on the Master board each node lists its own lines of the project's log (the agent: each turn's steps; a session: its receipts and who made them; a tool: its calls), read from the Logs page's own route, whose rows now say which turn, tool or session they are about (`ref`). The board adds nodes by itself: a **TOOL** or **PLUGIN** node when the log first lists the agent's call of that tool, and an **ASKED** node when the agent asks for a harness session with its new `session_propose` tool. Asking starts nothing: the session service checks and keeps the plan (`proposeSession`), and the harness starts only when a person presses **Open** on that node (`POST /api/master/plans/<hash>/open`: the person's own open, from a page on the computer Timmy runs on, its receipt recording that an agent asked) or is refused with **Dismiss** (sealed as denied). The tool waits up to 120 seconds and answers opened, dismissed or still waiting; it takes a harness of Timmy's table only, never a program by its words, and an agent can neither open nor dismiss a plan. A dashed arrow says "may"; a solid one says the call was observed in the log or on the chain. Tested in a headless Chromium with real tmux as a scripted demonstration: the model is a FAKE and the harness is a FAKE shell script named `rig`; no real harness and no real model was run. See `docs/master-screen.md` and `docs/sessions.md`.
- Round R24, Logs and the short menu: **Logs** is a page of the Timmy app with the project's log, live (the newest line last, read about once a second, nothing read again while the store has not changed). It is the terminal Workbench's own reading (receipts, operations, jobs, events) plus the steps of a companion chat turn, which are now written to the store's event stream: the turn's model and route, each tool asked, ran, refused or failed, a NEEDS YOU and its answer, and the turn's end with its receipt. The answer's text and what a NEEDS YOU asked are never written. A selected line shows the record it was read from; Show, Find and Pause narrow and stop the reading. On Master and Logs the rail is a five-item menu (Master, Logs, Providers, Options, Help) with All pages at its foot; Help & find lists the Master message line's keys, the keys in Logs, and where the log and the sessions are kept. `GET /api/master/log` and `/api/master/log/row`. Tested with a scripted FAKE model. See `docs/master-screen.md`.
- Round R23, the Master page of the Timmy app (`timmy app`, **Master** on the rail): the project's real chat as a REPL on the left and a tldraw board of the run on the right, kept per project. `/` attaches one of the project's skills to the next message, `@` names an integration from the catalog, and `+ <harness> [<endpoint>:<model>] [agents] [sends=<n>] [minutes=<n>]`, `+ shell` or `+ -- <program>` opens a session whose terminal is a node on the board with a line to type into it. The chat's agent gets `session_list`, `session_wait`, `session_read` and `session_send`: it uses only sessions a person opened to agents, cannot open one, and reading a screen or typing asks first (NEEDS YOU). The routes answer the operator only, and anything that starts, types into or ends a program is taken only from a page on the computer Timmy runs on. Session harnesses now also come from Timmy's code-agent and runtime tables (qwen, claude, codex, kimi, kilo, cursor, crush), and `orcarouter` and `cloudflare` (Workers AI, with `CLOUDFLARE_ACCOUNT_ID`) are session model routes. Tested with a scripted FAKE model and `/bin/sh` on tmux; no harness CLI and no real model was run, and neither new endpoint was contacted. The chat itself still answers through OpenRouter or Ollama. See `docs/master-screen.md`.
- Round R22, sessions: `timmy session engines|harnesses|endpoints|plan|open|pending|send|keys|read|wait|interrupt|ls|show|close` keeps one long-lived program (a harness from the lane table, rig, or any argv after `--`) open between commands, on a tmux server of its own per session (`-L timmy-s-<id>`, no configuration, never the user's), and the same verbs are tools on Timmy's MCP (`timmy_session_*`, thirteen of them, one parser and one runner for both). An agent opens a session only with a token a person minted for the exact plan (`timmy approve <plan hash>`; `timmy session pending` shows the plan with every hidden character written out), may use only sessions open to agents, and types within the plan's minutes and send limit; every act and every refusal is sealed with the size and hash of what was typed, never the text. `--route <endpoint>:<model>` (ollama, openrouter, venice, huggingface) sets the OpenAI-compatible variables for the program, a key only in its environment. The contract is CUE (`src/session/session.cue`) with a TypeScript mirror; it names eight engines and builds one (tmux), exercised with `/bin/sh` programs against real tmux 3.4 on Linux. No harness and no model has been started through a session yet (`docs/sessions.md`).
- `timmy mcp connect|close|sessions|tools|call|grep`: any MCP server as shell
  commands, through the mcpc client the wire lane adopted (launched at the
  pinned 0.6.0 via npx; `TIMMY_MCPC` overrides the launcher). Every `call`
  seals one receipt on the `runs` stream that binds the session, the tool, a
  hash of the arguments and a hash of the result. Raw arguments and raw
  output are never written to the receipt.
- Round R21, the tool pin on `timmy mcp` (`src/mcp/tool-pin.ts`, `docs/mcp-tool-pin.md`): the first time Timmy sees a session's tools (`connect`, or the first `call`) it records each tool's name, description and input schema and seals their hash; every later `call` reads the server's list again first. A list that changed, a tool that is not on it, or a held tool is refused before anything is sent (exit 20), and the refusal is sealed; `tools` does not show a list that no longer matches its pin. A tool whose name says it runs code (`run_python`, `execute_blender_code`, `sandbox_exec`) is held until you release it. `timmy mcp pin <@session>` shows what changed, with the server's words quoted, cleaned of escape sequences, shown at the change and with hidden characters counted; `--accept <token>` takes the new list, `timmy mcp allow <@session> <tool> <token>` releases a held tool, and each consumes a `timmy approve <planHash>` token bound to that exact list or tool definition; `timmy mcp hold` holds a tool with no approval. A refusal names what changed and never quotes a description; receipts hold hashes, counts and tool names only. It trusts the first list, covers name, description and input schema only (not the server's instructions, which mcpc prints at connect), does not cover `mcpc` run directly, the REPL's `/mcp call` routes or the companion's inspector, and costs one more mcpc start per call. Tested here (`tests/mcpc.test.ts` with a stand-in launcher, `tests/mcp-tool-pin.test.ts`, `tests/mcp-tool-pin-verbs.test.ts`; sixteen deliberate breaks of the pin each failed the tests), and end to end by `scripts/mcp/pin-exercise.sh`, a scripted demonstration: the built Timmy through the real mcpc 0.6.0 against a FAKE server whose list changes with no notice, and against the repository's fake fixture server, with the approvals minted by the script in the operator's place (34 checks as expected; with the pin's comparison broken on purpose the script exits 1). Not run on the Mac; no real third-party server was connected.
- Round R20, the arsenal in the catalog: the integration catalog (`GET /api/catalog`, `src/capabilities/catalog.ts`) reads two more registries. `src/capabilities/arsenal.ts` names 45 tools that a Timmy command already launches, that Timmy ships with, or that are on the roster with nothing behind them, and that no registry listed: /agent's Claude Code, Codex and Qwen Code; mcpc, mcpsnoop, mcp-probe, apisnip and the cmcp bridge; Cloudflare's API MCP server as an mcpc session; tmux, zellij and carbonyl; the agent's browser, load-test, Trigger.dev, Composio and Daytona tools; tldraw and Rive; the Remotion, site and demo-cast exports; Open Design, OpenTimelineIO, the CadQuery recipe, Clerk and Tailscale; and, listed only, Timmy Pro (its scripts are on the feat/pro-cli branch), the Stripe CLI, Loops, Whop, Gumroad, Wrangler, cloudflared and the roster names nothing here runs. `src/runtime/profiles.ts` gives the nine harness profiles `timmy runtimes list` prints that no other entry stands for. Nothing is run or contacted to read them; a key is reported as set or not and never shown; a path is never shown; a name with no module behind it is never callable, whatever is installed (`tests/arsenal.test.ts`).
- Round R20, the catalog by purpose and status: every entry carries a `purpose` (ten groups in the order work flows: models, agents, tool routes, apps, sight, geometry, media, runners, cloud, commerce) and a `status` read from its six facts (callable, setup, installed, listed), and the catalog answers with both lists and their counts (`src/capabilities/purpose.ts`). A status is never a seventh fact: it is callable only where the callable fact is true.
- Round R20, the Integrations page opens with the one catalog, organised for a person: a strip of four statuses (each a number and a filter), a search that opens the groups holding a match, ten groups opened on their own, and one status per row (a glyph and a word); the six facts, the module that runs an entry and the registries that name it are under its Details. The Treg and Canvas cards and the setup inventory follow it; the page's id, rail label, address and panel ids are unchanged.
- Round R4, the terminal Workbench: `timmy workbench` opens one project in five zones (navigation; the project and task, with Stop current naming its target; the work; Tools, Inspector and Files; task controls and Activity) over the same project, workflows, jobs and records the REPL uses. A workflow block runs from it through the REPL's own `/run` (Enter asks first; the NEEDS YOU box is drawn there; its progress shows in Activity); the Inspector shows an operation's run detail; the composer chats through the shared chat session; Companion · Show and Studio · Show open the other two workspaces; below 160 and 110 columns the side zones become drawers; `--json` prints its state, and without a terminal it exits 78 with the cause and the fix. Tested here (ink-testing-library frames, and tmux terminals with a FAKE upmd); not run on the Mac.
- Round R4, one run detail for every surface: `timmy op <id> [--json | --summary] [--save] [--project <dir>]` shows what an operation was asked, Timmy's verdict, the stage, each process's exit, the artifact's freshness and a person's acceptance on rows of their own, its files and receipts, and its cost as reported or unknown with why, each value with the record it came from. The companion's `/run/<id>`, Timmy Studio's Run detail and the Workbench's Inspector show the same detail. Tested here (records from real `/run`s of a FAKE upmd and tray flow); not run on the Mac.
- Round R4, `timmy evidence flow|step|vox|stl [--operation <id>] [--json]`: inside a workflow block, the one record or file of this run, found by the operation's id and checked against its receipt, never the newest file; the `tray-workflow` template's blocks use it and stop with the reason when the run left none, and its lesson says only what ran. `templates/tray-workflow/APPROVAL.md` shows the NEEDS YOU box on a harmless command Timmy's rule counts as destructive (`/run APPROVAL.md tidy`). Tested here (real `timmy act` and `timmy evidence` child processes, a FAKE tray flow); not run on the Mac: r24 and r25 ran the template's earlier blocks, and the same NEEDS YOU path with a document of their own.
- Round R4, chat on a local model: with the setup's chat answer set to local, a REPL message goes to the Ollama the setup recorded, with the one installed model you chose (`/setup chat`, `/model`, or `timmy init --chat local --model <name>`, checked against Ollama's list), with the same tools behind the same NEEDS YOU gate; it never falls back to another model, and a turn on this computer's Ollama is "no charge (local endpoint)". The monitor and the Workbench chat through one shared chat session, and the companion's Send follows the same route (without tools, labelled); with no key and no local route nothing is sent. Tested here against a FAKE Ollama, and in a tmux terminal; not run on the Mac (r24 and r25 sent no chat message).
- Round R4, one guided setup: `timmy init`, `timmy watch` (in place, on a terminal) and the REPL's `/setup` ask one set of questions, each once and only while it has no answer, with the local model and local-only logs preselected and anything paid opt-in; the identity is read hidden and checked at its question; the model key has one place (`providers.json`; `/setup key` reads it hidden, never from a command's arguments). The REPL's first screen and `/help` start with Studio (`/studio`), Control Room (`/room`) and God's Eye View (`/overview`); the REPL and the monitor name the chat route in effect. Tested here (terminals in a pty); run on the Mac in r25 (five questions, a hidden seed imported, a bad key file refused, `/setup key` with a FAKE key, the companion on the port asked for).
- Round R4, "no change" as an outcome of its own: a request whose agent changed nothing ends no change (=) in `/run`, `/jobs`, `/op`, the Control Room, God's Eye View, the board, receipts and `timmy md --json`, never failed or succeeded, with a check of whether the last build is still current; `timmy act` and `timmy md` exit 0 when it is and 4 when it is stale. `/run` names its operation and prints progress read from the run's own records, and operation ids are never cut. Tested here (FAKE upmd, real `timmy act` and `timmy md` child processes, a real headless Chromium); run on the Mac in r25, which found the board's Jobs section and a stale build's block line and receipts still saying otherwise (its D2 and D3): fixed since, with `timmy md --project <dir>` to run a project's workflow from any folder, not yet run on the Mac.
- Round R4, Timmy Studio by operation: each card names the operation its record names; the Project panel groups By kind or By operation; Place this operation lays an operation's workflow, flow and result cards in the order they ran, linked by arrows, as one undo step that leaves your selection, moves and deletions as they were; a card placed for an operation shows the values and run that operation used beside today's; Run detail opens in the side panel; Studio follows the active project unless a board is pinned. Tested here (a real headless Chromium against the real canvas server); Place this operation ran on the Mac in r25, which found its selection, a deleted card's arrow and today's values (its D9): fixed since, not yet run on the Mac.
- Round R4, the browser companion follows the active project (Pin keeps a page on its own), shows an operation's run detail at `/run/<id>`, and its Chat Mirror shows this session's REPL turns as their receipts and says where chat happens when it is empty; Mermaid diagrams keep their labels at 12 px or more on a desktop and on a phone. Tested here (a real headless Chromium against the real companion server); not run on the Mac.
- Round R4, Timmy Connect, slice 1: `timmy connect add|scan|trust|devices|probe|run|jobs|status|wait|retry|stop|fetch|tailnet` and `/connect` reach your own computers over OpenSSH: a host key is trusted only when you confirm its exact fingerprint, a changed key is refused, remote jobs are reconciled before anything is said or retried, a stop signals only the job's own recorded process, and fetched files are checked by sha256 on both computers. Tailscale is read only; Windows command shapes are built but have not run on Windows. Tested here with FAKE OpenSSH programs; its real-OpenSSH test passed 6 of 6 on the Mac in r24, against an sshd it started on 127.0.0.1; no other computer has been reached.
- Round R4, Timmy Cloud, slice 1: a backend for Timmy Pro hosting (`services/cloud`, not in the npm package) with customers, limits and approvals, orders as eight durable steps reconciled with the provider, cancellation said exactly and retention when Pro is cancelled; `timmy cloud use <url> --token-file <file>`, `timmy cloud status` and `/cloud` read it. Tested here against a SIMULATED provider only: nothing real was called, bought, registered or deployed; not run on the Mac.
- Round R4, God's Eye View slice 2: `/overview devices`, `hosting` and `costs` show your computers from Timmy Connect's records, hosting orders step by step from Timmy Cloud's kept answer (marked simulated while the provider is), and provider costs beside model spend (an unknown cost never summed as 0), with more of what needs you. Tested here (FAKE OpenSSH, the simulated provider, a real headless Chromium); r24 on the Mac showed its Devices and Hosting cards only as not set up.
- Round R4, `node scripts/inventory/inventory.mjs [--date YYYY-MM-DD]`: a dated inventory of features and dependencies (`docs/ui-cockpit/INVENTORY.md`, a CycloneDX 1.5 SBOM) and the capability matrix (`docs/ui-cockpit/CAPABILITY-MATRIX.md`: each capability's control paths, backend and UI status with their evidence, visual and usability acceptance left to the operator), read from the repository without installing or running anything. Tested here (a FIXTURE tree and this repository); not run on the Mac.
- Round R4, `timmy watch --lanes`: the monitor's lane programs (opencode, hermes, pi, openhands, jcode, minds) start only when asked, on a tmux server of Timmy's own (`-L timmy-lanes-<pid>`, without the user's tmux configuration) that ends with the monitor; where lanes are offered, the words name each program and say that a program's own first run may install background helpers. `/model test` is the monitor's one explicit model check.
- Round R4, `timmy watch --lan`: the browser companion also serves the local network, only when asked; the QR code's address carries the companion's token, and the start words say the address is plain HTTP and to use it only on a network the user trusts.
- Round R4, `/jobs <id>` says how a job ran (its program and arguments, with the project and Timmy's home named) and when a later recovery recorded its end; `/quit` does what `/exit` does.
- Round R4, God's Eye View (a first slice): `/overview` shows the active project at a glance from the records the Control Room, Workflows, VoxVision, Memory, Results and Timmy Canvas already read: what needs you, agents, workflows, apps and their files, spatial records, history, costs and receipts, each with its source and the command that opens it; what cannot be read says unknown and why, a run whose owner is gone reads left or stale, and a cost that was not returned stays unknown. `/overview <section>`, `--all` and `--json`; the live board's first section, with a map labelled "layout, not geometry"; `GET /overview` on the live board (token-checked). `docs/ui-cockpit/GODS-EYE-VIEW.md` says what exists, what is partial and what remains.
- Round R4, upmd workflows: one receipt per block, sealed as it ends (a block cut short says by what; it names only files that the records of Timmy's own runs in that block name); NEEDS YOU before a risky block (a destructive shell command), asked once per run in the REPL's approval box, while the live board's Run and `timmy act` refuse with the command to type; `timmy md <workflow.md> [<block>] [--plan] [--json]` runs a workflow from the command line as `/run` does.
- Round R4, Timmy Canvas's own workflow, parameter and result cards: each says whether it can act (EXECUTABLE) or only shows (DIAGRAM), and acts only through the REPL that holds the project, after `/canvas open` (a one-time grant, a session kept in the page's memory, a person's own click), through the live board's own action and edit paths.
- Round R4, the tools ladder: every `/tools` row says how far it has got (proposed, installed, reachable, exercised, qualified), each step with its own evidence, and lists the scripted Mac demonstrations beside it without raising a step; `/tools <name>` and `timmy tools <name> [--json]` show one row in full.
- Round R4, Unreal Engine: `/unreal <project.uproject> <script.py>` runs Unreal's own Python headless (`UnrealEditor-Cmd -run=pythonscript`) as a judged job, and a second Unreal process reads each saved level back; the readback's verdict (agrees, or differs with the numbers) is the run's outcome. `templates/unreal-starter` builds a grid of cubes from a parameter file. Found through `TIMMY_UNREAL` or Epic's shared engines folder.
- Round R4, Adobe Illustrator: `/illustrator author`, `edit` (always the next version) and `inspect` run Illustrator's ExtendScript through osascript, with SVG, PDF and PNG exports; Timmy reads the SVG export itself and compares it with Illustrator's report. When macOS refuses the Automation request, Timmy says what the operator allows and never grants it. `templates/illustrator-starter` draws a badge.
- Round R4, Results and review: `/review [<operation>]` and the board's section list what each operation changed, checked now, with a bounded diff where a previous version is kept; `/restore <file> --from <kept>` and the board's Restore put a kept version back only onto exactly what the run left, keeping the current version first and sealing an edit receipt.
- Round R4, live workflow states: `/run` runs upmd on a terminal of its own (`workers/upmd/pty_run.py`, with python3), so each block of the Workflows card reads running, completed, failed, stopped or interrupted as it happens, with its own time from upmd's start and end lines; without python3 it falls back to the pipe and says live states are not available. The wrapper stops every process group upmd started. A `/run` job left by a REPL that ended is ended by recovery as interrupted at the block it ran.
- Round R4, the Control Room's decisions: "Waiting on you" opens `/room` and the board's Control Room, and `/decisions` lists everything that waits on a person in the active project (a NEEDS YOU box, a refused board save, what an ended session left, the `/tools` rows a run needs, the newest interrupted or failed flow and workflow block, draft and stale lessons), each with what is needed, why and the exact command; nothing on it acts.
- Round R4, VoxVision's status words and frames: every metric, claim and highlight says CAD checked, measured, estimated, model prediction, stale or unknown, with what it was checked against, its assumption or why; every input names its frame and unit; two files are drawn together only in one known frame and unit. `/vox view <record> [rerun]` (and View in Rerun on the live board) opens a record's files in the user's own Rerun viewer after saying it opens a window, and records the launch; `/tools` lists Rerun, Viser and FiftyOne.
- Round R4, the live board's token handoff: a board tab opened without the token (Timmy Canvas's Open on the board) takes it from an open tab of the same board over a same-origin BroadcastChannel; the token never enters the address, storage or the page's text.
- Round R4, Timmy Memory: `/recall <words>` finds retained work in the project by words, not meaning (flow, VoxVision, observation, agent, native, MCP-call, recipe, workflow and lesson records, each with its file and receipt; unreadable records named). Lessons are sentences kept with evidence (`.timmy/memory/lessons/<id>.json`, `timmy.lesson/1`): `/lesson add "<text>" --from <record|receipt>`, `/lesson check` (checked only while every evidence file and receipt still verifies; otherwise stale, saying which), `/lessons`, `/lesson retire`, each sealed as a `lesson` receipt. Checked lessons that apply are given to `/iterate` (every kind) and `/agent` before they start, at most 3 and 2,000 characters, named in the start line, the record and the receipt. `/lesson eval <id>` compares runs without and with a lesson (completion, correctness, time, cost with unknowns kept unknown, interventions, recovery; too few runs said as such). Lessons are context for an agent; no model is trained. The board gains a Memory section with a Check per lesson; agents gain the read-only tool `recall_project_work`.
- Round R4, operations: each request (a typed command, a board action, a `timmy act`) is one operation (`.timmy/operations/<id>.json`), and every job, flow, VoxVision record, agent run, native run, MCP call record and receipt it makes names it; children inherit it through `TIMMY_OPERATION`. `/op [<id>]` and `/ops`, and the operation cards atop the Control Room, show the request, the workflow's blocks, each flow and its steps, the native outputs with their sha256, the VoxVision records about them and the lessons that cite them, each checked against its receipt; the Control Room shows each run's role (planner, builder, checker, observer, or not recorded).
- Round R4, `timmy act "<slash command>" [--wait] [--json] [--project <dir>] [--timeout <dur>]`: one REPL command run headlessly through the REPL's own code, joining the operation it is started in; a command that needs a person is refused with the line to type in the REPL; exit 0 succeeded, 1 failed or differs, 2 refused, 3 stopped.
- Round R4, the `tray-workflow` starter: `WORKFLOW.md` carries one request through a local agent's change of the tray recipe, its rebuild and STEP readback, a VoxVision inspection of the exported STEP, the operation's card, and a draft lesson with this run's records as its evidence (`/run WORKFLOW.md lesson`).
- Round R4, `/agent openhands --local <task>`: OpenHands (SDK 1.21.0) runs in a container of its own image (`workers/openhands/Dockerfile`, built by the user: Timmy never builds or pulls it) with a local Ollama model only, on a copy of the project; its changes are written back only onto a project unchanged since the copy, with every overwritten or deleted file kept first, and judged like any agent's; `/stop`, the time limit and recovery stop its container by name and labels. `/tools` says what it needs.
- Round R4, Timmy Canvas on the REPL's project: the REPL names its active project to the canvas server; `GET /api/project` lists the board's own cards (workflows, parameter files, flows, VoxVision records, the Control Room's runs); the canvas page's Project panel places a card as a note that keeps its record and receipt, refreshes it from its record, and links to the live board; the agent tool `canvas_place_project_card`; the board and `/canvas` say whether the canvas shows the same project.
- Round R4, Timmy Workflows: each upmd document is one connected card on the board: its own instructions drawn from its Markdown (a small, escaped subset; links only to web addresses and the project's own files), the graph with each block's state in words, an inspector for the selected block, the parameter files its commands name (the tray recipe's card; an OpenSCAD model's `<model>.params.json` with a checked edit), its runs with the states of the run job's events changing in place on the live board, each block's exit code, time, files written and outcome receipt, and an interrupted run named as such (`/run` again, never a resume). `/workflows <file>` prints the same summary.
- Round R4, Timmy Control Room: `/room` and the board's first section show every run of the active project by owner (chat turns, code agents, flows, native apps, recipes, MCP calls, Look and other jobs): harness and version, model, endpoint class, the route rule in words, state, step, elapsed time, last progress line, record, receipt, outputs and cost as recorded (an unknown cost stays unknown with its reason, never 0; one charge seen through two records is counted once), a flow's handoffs step by step, and the tools-and-connections panel. On `/board live` a Stop is offered only for a job this REPL started or a flow it runs, and runs as the typed `/stop`.
- Round R4, Timmy VoxVision: `/inspect <file>`, `/measure <file>`, `/detect <image|video> [qr] [aruco] [color r,g,b] [--at t,...]` and `/compare <a> <b>` choose the tool by the file's bytes (Look, Timmy's STL reader, OCP's STEP readback, a second Blender pass, ffprobe and the video readback, the spatial module, the geo lane), keep a `timmy.vox/1` record with each metric's method, tier and label, highlight images with their sha256 and the raw output, and seal one `vox` receipt. A missing tool is a "needs setup" row with its step, never a value; Roboflow runs only with `ROBOFLOW_API_KEY` and is labelled a model's claim. The board's VoxVision section shows the tools, the files with Inspect, Measure, Detect and Compare, and one card per record checked against its receipt (stale when an input changed). The Look worker gains `--vox detect` and `--vox diff`; its default output is unchanged.
- Round R4, `/iterate blender <script.py> "<instruction>"`: the local code agent may change only that Blender script (its line diff and the file before it are kept; an AST parse with this machine's `python3`); Blender runs it as a judged native job; a second Blender process opens the saved `.blend` (`workers/readback/blend_readback.py`) and its objects, materials, camera, resolution and, for each object with geometry, its world-space bounding box (Blender units, with the scene's unit settings, within 1e-6) are compared with the run's own report. Sizes before and after come from the previous judged run of the same script. Labelled a second pass by the same application, not an independent implementation.
- Round R4, `/iterate scad <model.scad> "<instruction>"`: the agent may change only the values in `<model>.params.json` (no name added or removed, no other file); `/scad` rebuilds as a judged job; the flow compares Timmy's own reading of the exported STL with OpenSCAD's own summary of the same export, with the bounding box and volume before and after. A build of OpenSCAD that refuses `--summary` ends as "succeeded, no OpenSCAD summary to compare", never "matches".
- Round R4, `/iterate freecad <script.py> "<instruction>"`: the agent may change only the script; `/freecad` runs it; its STEP is read back by the OCP worker and compared with FreeCAD's own report (both are OpenCascade: not an independent kernel). Without `TIMMY_CADQUERY_PYTHON` the flow ends "succeeded without readback".
- Round R4, `/iterate ae <script.jsx> "<instruction>" [--comp <name>] [--om <template>]`: the agent may change only the authoring script (a modern-JavaScript compile check of the ExtendScript source, which never runs it); After Effects builds the next version through `/ae author`, aerender renders it, and `workers/readback/video_readback.py` reads the render outside After Effects (ffprobe's facts; the centroid of each coloured solid at its key times and between them) against After Effects' own report. Without ffprobe or ffmpeg the flow ends "succeeded without readback".
- Round R4, Codex with a local model: `/agent codex --local <task>`, and `--agent codex` for every `/iterate` target. It runs `codex exec --oss --local-provider ollama` on a loopback Ollama with a model that is already pulled and not a cloud tag, with its own HOME and CODEX_HOME, the user's config and rules files ignored, no OpenAI, Codex, OpenRouter or Timmy key, and its sandbox's writable roots limited to the project (`/tmp` and `$TMPDIR` excluded, network off).
- Round R4, `/scad <model.scad> [name=value ...] [--png]`: OpenSCAD headless through Timmy's runner on a read-only copy of the model, parameters from `<model>.params.json` and words (written by Timmy as `-D` literals), the STL read back by Timmy's own TypeScript reader (independent of OpenSCAD's engine) and compared with OpenSCAD's own summary; `templates/scad-starter`; `run_native` app `openscad`.
- Round R4, `/freecad <script.py> [args]` through `freecadcmd` (a read-only copy run as its own module, arguments in `TIMMY_SCRIPT_ARGS`) and `/freecad readback` (the STEP read back with OCP, compared with FreeCAD's report); `templates/freecad-starter`; `run_native` app `freecad`.
- Round R4, After Effects rendering: aerender's output module decides the container, so when the requested file is absent and the run created exactly one file with the same name and another extension, that file is judged and the answer says so; `/ae <project.aep> <comp> <out> --om <template>` passes aerender's `-OMtemplate`. The authoring harness reports in and out points, transform keyframes as time and value (with their interpolation) and the colours of solids.
- Round R4, MCP calls are kept: each `/mcp call` and each agent `call_mcp_tool` writes `.timmy/mcp/<id>/call.json` and the raw `output.json` (both 0600) and seals an `mcp.call` receipt. The answer is shown readably (text wrapped, JSON laid out, and where the whole answer is kept); a server's own error text is shown ("the server said: …"); JSON arguments are taken as typed; a server URL is shown with its private path segments hidden; `/mcp tools` shows the server's own hints when the route returns them (MCPorter 0.12.4 returns none). The board shows MCP calls as result cards, and a turn's receipt names the receipts its tools returned.
- Round R4, recovery after a restart: a new REPL, or `/recover`, picks up what the last one left in the active project: it re-attaches recipe watchers, delivers finished recipes, writes the interrupted record and `flow` receipt of a flow that was cut short (each kind in its own words), and judges native runs that ended meanwhile.
- Round R4, the board's flow cards: a step strip in words (completed, running, waiting, failed, stopped, interrupted, not run) for every kind of flow, the summary first and the long parts in closed details (open when a flow failed or differs, and kept as the operator left them across live redraws), an artifacts row (the editable native file, the render, the record and receipts) and, for an After Effects flow, a timeline drawn from After Effects' own report with the readback's samples marked. Outcomes keep their words in the text colour; green marks actions. The parameter card shows the saved value beside each field and enables Save only when something changed.
- Round R4, the board's kept-record cards (an observation kept when its file could not be written) and costs shown as recorded or unknown.
- Round R4, `/iterate tray "<instruction>"`: one connected workflow. The local code agent (Qwen Code on a loopback Ollama model; paid routes and cloud tags refused) may change only `recipes/tray.params.json`; any other change, an invalid file or no change stops the flow before a build. The recipe then rebuilds as a durable job (prediction sealed first), a separate worker (`workers/readback/step_readback.py`) reads the delivered STEP back in its own process with OCP and compares it with the prediction at the recipe gate's tolerances, and the flow record (`results/flows/<id>.json`) and a `flow` receipt bind every step. `/stop <flow>` stops the step that runs (the recipe through its own cancel). The board's Flows section shows each flow with its parameter change, rebuild, readback verdict (measured from the CAD file, with DOCTRINE §15) and editable files. Agent tool `iterate_recipe` (asks each time).
- Round R4, `recipes/tray.params.json`: the project's parameter file, checked by the recipe's own rules; `/recipe tray` takes it as its defaults (words override), names it in the sealed prediction, and refuses to start on a file the recipe would refuse. Writes are atomic and keep the previous version under `.timmy/params-history/`.
- Round R4, the live board's parameter, workflow and result cards: the parameter card saves the file through a checked edit and rebuilds; each workflow document is a node graph whose blocks can be added, removed, renamed, reordered, edited and re-linked from the live board (prose kept byte for byte, the previous version kept, loops and duplicates refused); result cards show status words, files and receipts, with a recipe's values shown as measured only while its signed result and copies verify.
- Round R4, After Effects authoring: `/ae author <script.jsx> [--name <project>]`, `/ae edit <project.aep> <script.jsx>` (never overwrites the project: saves the next version) and `/ae inspect <project.aep>` run ExtendScript through After Effects itself (osascript on macOS, `-r` elsewhere) inside a harness that records comps, layers and keyframes; `templates/ae-starter`; `run_native` app `afterfx`. Timmy never changes After Effects' script-file preference; a run that needs it says exactly what to turn on.
- Round R4, `timmy drop <file|folder>… [--lane <lane>] [--json]` copies each file into the lane whose rule takes it and runs the drop processor, with a plain line per file (rule, what the tool needs, receipts) and refusals for missing, unreadable, unrouted, ambiguous, hidden or linked-out files.
- Round R4, `scripts/packed-install-check.mjs`: packs the package, installs the tarball into a temporary prefix and runs the installed `timmy` (`--version`, `--help`, `tools`) and checks that its starters and workers are found from the installed package's root. Not a publication.
- Round R3, `/recipe`: the CadQuery enclosure-tray recipe (`enclosure.tray/1`) runs as a durable job from the REPL. The request is checked before anything starts; the analytic prediction (bounds, volume) is sealed first; the recipe's own supervisor runs CadQuery (`TIMMY_CADQUERY_PYTHON`, a Python with CadQuery and Open3D) behind a watcher job in `/jobs`; `/stop` cancels through the recipe's own cancel path; on success the 30-check gate's verified exports (four STLs and a STEP) are copied into `out/recipes/<id>/` with each sha256 checked; `/recipe status`, `recover`, `copy` and `cancel` (the recipe's own cancel, for a job whose watcher is gone); the agent tool `run_recipe` (asks first); a `/tools` row exercised only by a verified success. Every listing of measured CAD carries DOCTRINE §15's sentence.
- Round R3, `/board live`: the board served on 127.0.0.1 for this REPL, with Stop on running jobs, Run on named workflow blocks and Observe on images. The token travels in the link's fragment and then as a header; the Host and Origin are checked; each button runs the typed command's own code and shows in the transcript as coming from the board. `/board off` (or leaving Timmy) stops it. `/board` alone still writes the read-only snapshot.
- Round R3, `/agent`: a code agent as a cancellable job in the project. `/agent qwen <task>` runs Qwen Code on an OpenAI-compatible endpoint (`TIMMY_AGENT_MODEL`; a local Ollama at 127.0.0.1:11434 by default) and counts as free only for a loopback address and a model tag that does not end in `:cloud`; Claude Code, Codex and OpenCode run only with `--paid`. Each run keeps `.timmy/agents/<run>/` (what was added, changed and deleted, with sha256; the final message; the transcript; parsed progress) and a receipt; `/agent last`; an Agents section in `/results`; `TIMMY_AGENT_HOME` gives the agent its own HOME.
- Round R3, `/observe <image> --qualify [question]`: the model's answer is admitted only through the observed-handle + cite protocol (it must cite, with the cite tool, measurements Look observed in this run on these exact bytes); a refusal keeps the raw output and its reason. The board and the observation check tell an admitted answer from a refused one and from an edited record. An admitted answer stays a model's claim.
- Round R3, `/blender <script.py>`: Blender's own Python, headless, as a judged job, with `templates/blender-starter` (an editable `.blend` and a render) and `workers/blender/timmy_blender.py`.
- Round R3, `/mcp servers`: the MCP servers already configured on this machine (MCPorter's config and its imports) listed by exact name without contacting any; `--check` contacts each; OAuth is never started and a name is never corrected; `TIMMY_MCP_HOME` names the home whose MCP configuration MCPorter reads, for a Timmy that runs with a home of its own.
- Round R3, native runs: each run has its own folder (`.timmy/native/<run>/`: the job as submitted, the result, Timmy's verdicts); a result counts only with this run's token, the script's sha256 as submitted and a matching sha256 for every file it names; `/tools` marks each native app exercised by that app's own runs.
- Round R3, `docs/ui-cockpit/FEATURE-CHECKLIST.md`: each user-facing feature by planned, implemented, tested and demonstrated, with blockers and the user action each needs.
- Round R2, a command's output limit: a workspace or agent command shows the first 4 KB and the last 12 KB of each stream, and the full output goes to `.timmy/runs/command-<time>-<random>.log` (up to 256 MiB, `TIMMY_WORKSPACE_LOG_CAP_BYTES`); the answer says how many bytes it left out and where they are.
- Round R2, a fresh Mac: `docs/FRESH-MAC.md`, from nothing installed to a working workspace, each step labelled by where it was checked (the steps from the clone on were run on a Mac); `npm run timmy` goes through `scripts/timmy-dev.mjs`, which says why Timmy cannot start when `tsx` is missing and prints `npm ci --include=dev`.
- Round R2, MCP to CLI: `/mcp` (routes, servers, `tools`, `call`) and the agent tools `list_mcp_tools`, `list_mcp_command_tools` and `call_mcp_tool` (the last two ask each time), over two command-line routes each usable without the other: MCPorter's CLI (`mcporter` 0.12.4, a new dependency) and Timmy's own CLI on `@modelcontextprotocol/sdk` (`src/connectors/mcp-sdk-cli.ts`). A call has a time limit that stops its whole process group, arguments travel on stdin, and at most 32 KB of an answer comes back.
- Round R2, native apps: `/c4d <script.py>` (Cinema 4D's `c4dpy`) and `/ae <aep> <comp> <out>` (`aerender`) run as background jobs, and the agent tool `run_native` (asks each time). A job is judged by the result its script writes with the run's token (`workers/c4d/timmy_c4d.py`) and the sha256 of the files it names; the exit code is recorded, not decisive. `templates/c4d-starter` is a starter scene. `/tools` lists them under NATIVE APPS AND ADAPTERS.
- Round R2, images in and observations out: `/add` copies files into the project's `refs/` (images, documents, video and 3D assets recognised by their bytes or name); `/observe <image>` measures an image with the Look worker (`workers/look/look.py`, OpenCV: size, colours, sharpness, edges, QR codes, ArUco markers) into `results/observations/`, labelled deterministic computation; `/observe <image> <question>` adds a model's interpretation, kept as a separate tier, bound to the sha256 of the bytes it saw and sent only to a model OpenRouter lists as taking images. The agent's `observe_image` (reads only) and `describe_image` (asks each time). `/results` shows Observations.
- Round R2, project starters: `/project new <name> --from <starter>` makes the project from `templates/`: `web-starter` (a page, a zero-dependency development server that `npm run dev` starts, and a `BUILD.md` whose `build` block writes `dist/`) or `c4d-starter`. The files are the project's own editable source; only regular files are copied, only into a new project.
- Round R2, `/board`: a read-only HTML board of the project (`.timmy/board/index.html`) with its references, workflow blocks, jobs, outputs and observations, each card linked to its file and showing the command that acts on it. It names no absolute path and seals nothing.
- One active project for the REPL: `/project` (switch by name or folder, `new`, `list`), `/files` grouped as Source, References, Scripts, Workflows, Outputs and History, `/open` and `/edit` (an edit is sealed with the file's hashes before and after). The agent can list, read and write project files (`list_project_files`, `read_project_file`, `write_project_file`, which asks first); each turn's receipt names the project and the files it wrote. Keys, `.env` files, git internals and `.timmy/private` stay out of reach.
- Workflows: `/workflows` and `/run <file> <block>` run upmd's named Markdown blocks through the installed upmd (`--ci`) as background jobs. The prediction (the blocks in order, each exiting 0) is sealed before anything runs; each block's start and end show as they happen; `/stop` stops the run and everything it started; the outcome is sealed with the outputs it wrote and whether the prediction was met.
- Jobs and Preview: `/preview` serves the project (a built folder such as `dist/`, or its dev script) as a job that is **ready** when its address answers, a different state from a build being **completed**, and opens it in Timmy's Browser. `/jobs`, `/stop` and `/results` (jobs, outputs and changes, linked to the files). The REPL stays usable while jobs run, and stops them when it exits.
- `/help` lists commands in sections (Work, Look, Setup, Session); `/browser` opens a page like `/web`. `timmy tools` gains Workflows (upmd: `brew install rezigned/tap/upmd`) and Project files.
- `/tools` and `timmy tools`: what works here, checked live and placed on the
  ladder (reachable, installed, needs setup, not built), with the exact setup
  step. The checks write nothing and print no key.
- `/canvas`: where Timmy Canvas is, who serves it, whether a page is open,
  its saved revision and latest job; `/canvas open` opens it. The canvas
  server answers `GET /api/canvas/health`.
- Each REPL turn names its folder and model, and ends with where to inspect
  it: the canvas job and the receipt page, as plain text and as a link.
- Timmy Homebrew, the new default look: a palette for macOS Terminal (a
  profile with Monaspace Argon at 14 points), Ghostty, iTerm2, WezTerm, kitty
  and Alacritty, and the same colors and type for the browser pages, from one
  set of shared settings (`src/theme/tokens.ts`). `TIMMY_PALETTE=homebrew`.

### Fixed
- Round R24, slice 4, the Timmy app marked a turn failed ("the stream ended … before the turn said how it ended") when it was sent the instant the turn before it ended, while the companion was still answering it: the earlier turn's stream, closing, changed whatever turn the page then had. A person cannot type that fast; an order waiting on the Master board met it every time. A turn's stream now changes only its own turn. Tested in a headless Chromium (the order that waits behind a slow turn).
- Round R24, slice 4, a session whose program printed and ended within about a millisecond could show an empty screen for good (4 of 40 runs with tmux 3.4 on Linux, the exit status right). Every session's program now starts a twentieth of a second after its terminal exists; none was lost in 60 runs of the engine and 80 through the session service. Not measured on macOS.
- Round R24, slice 4, on the Master page a long model name pushed Send and Stop out of a narrow chat pane, where nothing could press them: the route now gives way (cut with an ellipsis, whole in its title). Tested in a headless Chromium.
- Round R20, the catalog's Details: the six facts of an opened entry drew off the row's edge and hid its status (`.ta-facts` in `app.css` is a two-column grid and comes later in the bundle than the catalog's own rule, so each fact became a cell); they are one fact a row, inside the row, at every width (`tests/timmy-app-integrations-browser.test.ts`).
- Round R20, the Integrations browser test with captures on (`TIMMY_G_SHOTS`): its capture of the Control Room's connector cards waited on `#connector-calls`, an id nothing has; it captures `[data-panel="connector-calls"]`.
- Round R4, the monitor's chat (`timmy watch`, c) sent a message with no model key (OpenRouter with an empty key, then a local model nobody chose) while its drawer said nothing is sent, and its tools ran without asking (r25's D1): it now sends only on the route the setup chose, asks NEEDS YOU before a tool that needs a person, and runs `/storyboard` itself; its flash line wraps and its drawer is drawn full width (D7, D10); the blank-slate text and the setup word the store pin one way (D12); the legacy monitor shell (`TIMMY_SHELL=v1`), which cannot ask, refuses such a tool. Tested here (a real tmux terminal, a recording fetch, a FAKE Ollama); not run on the Mac.
- Round R4, found by the second preview on the Mac (r25): a no-change run read COMPLETED in the board's Jobs section and failed in a stale build's block line and receipts (D2, D3); the board's contents said "Overview" (D8); `timmy md` could not name a project (D4); upmd's lines in a job's log wrapped at about 40 columns (D5); a progress line broke "run 1 s" (D6); `/lanes` called an MCP lane found when only mcporter was (D13); the companion's page logged a 404 for an icon it did not declare (D11). Tested here; not yet run on the Mac.
- Round R4, found by the first preview on the Mac (r24): a satisfied rerun read FAILED; `timmy watch` ignored TIMMY_COMPANION_PORT; the REPL and the monitor named a paid model with no key; a result card miscounted its blocks and squashed its JOB badge; Studio's placed-card note covered the panel's buttons. Tested here; r25 on the Mac saw the companion on the port asked for, "chat: no model key" and "no change" in the views it checked (the card's count and badge and Studio's note were not checked there again).
- Round R4, from the independent review of the run and setup work: a last build made with arguments of the script's own is stale for a flow that runs it with none; a REPL line wider than the terminal wraps instead of being cut; q never quits the monitor; recovery says no change for a left run whose block made none; key advice never puts a key in a command. Tested here; r25 ran their revision on the Mac and checked the hidden identity and the 80-column run lines, not the rest.
- Round R4, the dashboard server behind `/panes`, `/publish` and the legacy Slate panel served the whole working folder (`.env` and `.timmy/` included) on every network address: it is Timmy's own server on 127.0.0.1 now, serving only its pages and data. The companion's page, `timmy logs`' pages, the legacy canvas page and the Rive frame extractor load nothing from the internet (the companion keeps its look and its Streamdown chat, built into the package). Tested here (real HTTP and a real headless Chromium); the companion's pages ran on the Mac in r24 and r25 with every request to Timmy's own servers; the dashboard server, the legacy canvas page and the Rive extractor have not run on the Mac.
- Round R4, `sim --free` covers the simulator too, or refuses before anything is sent (it had left the simulator on a paid model); the OpenHands bridge re-prompts from the task's own failing acceptance, bounded. Tested here (no model called; a FAKE SDK); not run on the Mac.
- Round R4, tests keep to a Timmy home and a settings folder of their own and fail if they touch the account's; a test that wrote into the checkout no longer does. Tested here (the full suite).
- Round R4, Timmy Canvas's own routes needed no credential: `POST /api/canvas/exec` (code that runs in the canvas page) took code from any program on the computer, and `GET /api/canvas/document` returned every placed card's kept detail. Exec now needs the REPL's token and, while a project is named, the REPL that holds it; the document and the page's bridge need the token or a page session that counts now; a session for one project gets another project's kept card detail withheld and cannot change or erase it.
- Round R4, the browser companion's `POST /chat` spent the user's OpenRouter key for any caller that could reach the computer (it listened on every network address, with no Host check), its WebSocket sent the event bus, and `timmy logs` streamed the recent session turns to any caller: both now listen on 127.0.0.1 only by default, check every request's Host and Origin, and need their token for everything that spends, writes or streams.
- Round R4, the monitor (`timmy watch`) closed `ortui-*` sessions on the default tmux server, started six lane programs there and sent a model request at every start (with a placeholder key when none was set): it now does none of these unless asked.
- Round R4, canvas card actions could be sent by code running on the page: an action now needs a person's own click on a button the page drew, code on the page cannot read the page's session, and `canvas_exec` asks NEEDS YOU before every script.
- Round R4, `/run` let upmd read the document again after NEEDS YOU had asked about it: upmd now reads a private, read-only copy of exactly the bytes that were checked; a document that gives two blocks one name is refused in every view.
- Round R4, the live board did unbounded work on every poll (a `ps` per record, the judge index three times, the receipts chain verified each time): it now reads the process table once per build, the judge index once, and the chain head once per head. An Unreal first pass stopped after an ok result no longer starts a readback; the tools ladder counts Unreal as exercised only after a run whose readback agreed.
- Round R4, `timmy act` and `timmy md`: a second Ctrl-C during the end exits 3 and still prints the end and settles the operation and the run's job record; `boot.cjs` turns a signal death into 128 plus its number, never 0. A failed chat turn that reported no cost is sealed unknown, never a measured $0; a block whose outcome is unknown is sealed with no status.
- Round R4, the browser companion's page and `timmy logs`' pages were missing from the package (a 404 that showed the install path, and a crash on `/chat`): they ship, and neither server dies on a request or shows a path. The monitor's first-run screen answers its keys; `timmy studio` follows TIMMY_STUDIO_PORT; the Ollama and Docker rows say what their probes did; paths under the account's own home are written from ~ on the board and in `/tools`.
- Round R4, Unreal: `/unreal` keeps Unreal's derived-data cache and log in the project (no Zen) and, with `TIMMY_NATIVE_HOME`, its user folders in Timmy's native home; the starter's grid spawns by class, which works headless; a failed run's written files are recorded, never as outputs; a run stopped with `/stop` is judged when it ends, with what changed in `Content/` and `out/` since it started; after every job Timmy says whether files changed during it in the 4 folders Unreal keeps in the account's home, by their timestamps (not which process changed them, and no other folder).
- Round R4, a `/run` whose REPL ended: its pty wrapper stops upmd at once and leaves a stop file, and recovery records only what is known (a block the wrapper saw end as it saw it; a later block "not seen" without proof); `/jobs` shows each block's own time and counts the blocks the run was to run. The live board's header says live only once it is.
- Round R4, what an ended REPL left: "Waiting on you" lists every code agent run, flow step and workflow run it left (running or gone, proven by the record's owner), and keeps an interrupted workflow run until a later run settles it; recovery ends the operations it settles with the state "interrupted" (`timmy act '/op <id>'` reads that state and answers 0).
- Round R4, OpenHands' local model goes through LiteLLM's `ollama_chat` route, registered as calling tools natively; a run that says it finished after 0 steps having changed nothing is judged unknown, never a ✓.
- Round R4, `/vox view` says it opens a window before anything starts, keeps Rerun to this machine (`--bind 127.0.0.1`), and shows a STEP as an OCP tessellation checked against the STEP's own box.
- Round R4, found by the Mac run r21: Unreal and OpenHands sit in their groups in the Control Room's tools panel; the package ships the STEP tessellation worker; `/review` names who edited ("by /restore (from …)", "by the live board (parameters)"); OpenHands' time-limit words say the grace as it was; the Automation words of Illustrator and After Effects name the app Timmy runs in; the REPL's lines follow the terminal's current width.
- Round R4, a job whose last process is a zombie (an init that reaps orphans late, as in some containers) is no longer recorded running for ever, and recovery settles a workflow run whose wrapper has just stopped it.
- Round R4, OpenHands' stops: `/stop`, the time limit, the REPL's end and `timmy act` now stop the container before its docker client, so the worker's own last line (stopped at step N, with its token counts) reaches the run's record; a stale run whose container is already gone is ended by recovery; `/recover`'s "nothing to pick up" names everything it looked for.
- Round R4, the Control Room lists VoxVision's tools as a group of their own.
- Round R4, found by the first connected demonstration on the Mac (r19):
  - An operation's card lists the lessons its runs were given, said as given (the reuse's card said no lesson while its flow record named one).
  - A run stopped by something other than `/stop` says what stopped it: "stopped by timmy act (SIGINT received)", "(run without --wait)", "as the REPL ended" (a Ctrl+C to `timmy act` was recorded as "stopped with /stop").
  - The board's VoxVision file list leaves Timmy's own `.timmy/` folders out (it offered a recipe's internal workspace STLs).
  - A parameter file (`<name>.params.json`) is the editable source wherever it sits: a new `tray-workflow` project no longer says "Workflows 2" for one workflow document.
- Round R4, found by the first real OpenHands runs on the Mac (r19o): the worker's event lines no longer end every run at the agent's first tool call; docker runs by its PATH name (OrbStack's `docker` is a link to a multi-call program that refuses its real name); a docker command ended by Timmy's own time limit has no exit code, and a container that ended on the stop's signal is not recorded as killed; swap is limited to the memory limit.
- Round R4, found by the Mac run of the batch-5 features (r18), batch 7: recovery ends a code agent's run record (a flow's agent step, a plain `/agent`, an OpenHands run) as interrupted, never with a result, and `/agent last`, `/results` and the cards say interrupted; the Control Room lists an output only when its file is there; studio, studio CLI and war room tests keep to their own temporary home folders, and a guard names any change under the real home's Timmy folders.
- Round R4, the live board's `/file` serves only inert images (a PNG by its signature, an SVG only as plain drawing), each as a download.
- Round R4, the upmd pty wrapper ships in the package, and the packed-install check asks for it.
- Round R4, found by the Mac run of the batch-5 features (r18): a VoxVision card named its receipt "sha256_2" instead of its short id; the Control Room counted the recipe's prediction receipt (no request) as a known $0 run.
- Round R4, found by the Mac runs of `/iterate ae` and the batch-4 checks:
  - `/recover` and `/stop` no longer end the REPL (Node exit 13) when their wait is the only thing left running.
  - A flow's agent or readback job left by a REPL that ended is recorded as ended when its process is gone; a process group still running is stopped only when the process table proves it is that job's, and otherwise the lines say what runs and how to stop it.
  - `/iterate ae` holds the project like the other flows, and recovery finds its render step's job (aerender's) and keeps the render's receipt among the interrupted record's children.
  - Every `/iterate` start names a flow already running in the project before its own checks of the file, route or app.
  - `timmy tools` and `/tools` show each row's agent tools under the row, every name whole.
  - aerender's own log folder beside a project is named "not judged" in the `/ae` verdict and the `/iterate ae` record.
  - The packed-install check asks the installed package for the video readback worker too.
  - A workflow document's prose is drawn in linear time even from hostile text, with lists and quotes nested 16 deep at most.
- Round R4, from the independent review of `a2016f0` (each finding checked against the source first):
  - An interrupted flow of any kind (tray, Blender, OpenSCAD, FreeCAD, After Effects) gets its record and `flow` receipt in its own kind's words.
  - The `/iterate` change check of every flow kind (tray, Blender, OpenSCAD, FreeCAD and, since the fixes from the Mac runs below, After Effects) covers `.timmy` and `dist` at any depth and leaves out only Timmy's own writes during the agent's step; any other change there stops the flow ("changed while the agent ran: … (Timmy cannot tell who changed it)"). The folders still skipped for size (`.git`, `node_modules`) are named in the record and in the flow's last line.
  - The live board refuses a parameter save while a flow runs in the project.
  - One start at a time in a project, of any flow kind, including while a start is still waiting on its agent.
  - A flow record with an unexpected inner shape no longer takes down the board, the live board or `/iterate`: its card says it cannot be read and the others are shown.
  - Records are placed without hard links where the disk has none (one helper for recovery and for kept files).
  - A recipe's copy is written into a hidden folder beside it and renamed into place when complete; recovery checks a copy file by file and names an incomplete one (`/recipe copy <id>`).
- Round R4, found by running on the operator's Mac: `/mcp call` refused JSON with quoted keys (the line was split on quotes); a server's own error text was hidden behind MCPorter's exit code; aerender's `.mp4` for a requested `.mov` was judged unknown; `/mcp` lost runs of spaces inside JSON strings.
- Round R4, tests: long synchronous test blocks no longer time out vitest's worker RPC; a test file that hangs is named; CI steps have time limits; the CUE plan check removes its temporary folder; the board's recipe card is not recomputed while nothing it reads has changed.
- Round R4, from the independent review of `07f37ec` (each finding checked against the source first):
  - A paid model answer and its cost are kept when the observation file cannot be written: the whole record goes to `.timmy/kept/observations/` (or Timmy's own folder), and the failure receipt seals the cost (or that it is unknown), the model and the hashes of the answer and raw output.
  - A model's raw output or answer longer than 64 KiB is kept whole in a private file with its sha256; the record shows the first 64 KiB and references the whole, and the observation check requires the kept file to match.
  - Responses without ids are counted once (by object and by id); look-alike responses that cannot be told apart make the cost unknown, never a sum that may count one twice.
  - A stopped process group does not settle while a member still runs: a descendant that ignores SIGTERM after its leader exits gets SIGKILL, and a group that still has members after that is reported as unresolved cleanup.
  - Every stop path of a recipe watcher (`/stop`, `/stop all`, the board's Stop, the REPL's end, a second Ctrl+C) cancels the recipe through its own path first, so an early stop no longer leaves the build running; a recipe whose watcher could not start is cancelled.
  - Recipe delivery uses one verified snapshot of the result and its receipt; nothing is re-read after verification.
  - Native runs execute a read-only copy of the submitted script kept in the run's folder (`TIMMY_SCRIPT_ORIGINAL`, `TIMMY_SCRIPT_DIR` name the original), and an output counts as this run's only if this run created or changed it; a file left as it was, or rewritten with the same bytes, is reused.
  - The live board's token never reaches a command line, shell history or a child's environment: the tmux and zellij panes open a private launch page that is removed once the board lets it in.
- Round R3, from the independent review of `40022d9` (each finding checked against the source first):
  - A stop or timeout escalates: SIGTERM, then SIGKILL after a grace period, and the outcome settles even if the program's streams stay open (the shared spawn runtime and the command output runner).
  - An observation's model interpretation runs inside the observation job: `/stop` and `/stop all` abort it, and measuring and interpreting end separately. Its cost is kept as reported or as unknown, never written as 0; an answer to an image that changed after Look is kept with its cost and refused.
  - The board shows a value as measured only when its observation file matches a sealed observe receipt and its image is unchanged; other tiers and edited files show as not verified, with the reason.
  - Native results are bound to their own run: a result path per run, digests required, the input and its sha256 recorded, After Effects judged by its own frames (the full range for a sequence) rather than by file times.
  - `/tools` marks Cinema 4D, After Effects and Blender exercised only by that app's own completed runs, never by the shared tool name.
  - The package carries the starters and the Look, Cinema 4D and Blender workers, and an installed Timmy finds them from its own package root.
- Round R3, from an independent review of the new code (`ee70b9e`): an Ollama model tagged `...-cloud` counted as local and free (now any tag ending in cloud is remote and needs `--paid`); `--paid` inside a task's own words authorized a paid agent and was cut from the task (only a `--paid` right after the agent's name counts); a code agent that printed nothing Timmy could read was judged a success (its outcome is now unknown and it never marks the agent exercised); `/agent`'s snapshot skipped symbolic links (now kept by their link text); a base URL with a user name or password is refused; the recipe copy checks containment before making folders and removes what it wrote when it fails partway; an observe receipt seals the qualified answer's own sha256; the live board's error answer writes no absolute path. The board's heading for a qualified answer put "(measured)" next to the model's answer; it now reads "model answer (a claim), citing measured values: …", or "citing … (not verified)".
- Round R3: `/agent qwen --paid` with a remote endpoint passed its key as `--openai-api-key`, visible in the process list and saved in the job's record; the key now reaches Qwen Code only through the child's `OPENAI_API_KEY`.
- Round R3, found on the operator's Mac: the Blender starter's result listed 3 of the 7 objects (it read the master collection only); `.blend`, `.c4d`, `.hip`, `.abc`, `.step`, `.stp` and `.3mf` files show as 3D.
- Round R2, found on the operator's Mac:
  - The board draws a model claim's **bold** and `code` (after escaping it) instead of showing the Markdown marks.
  - From an independent review of the newest R2 commits: the web starter's server reads a file before answering (a file it could not read stopped it) and judges a link by where it leads (a link to `/etc` or to `.env` was served); a Vite dev script gets `--port`, `--host` and `--strictPort`, since Vite reads no `PORT`; the board's bold needs its marks to hug the text and leaves code alone.
  - `/preview` runs an app's `dev`, `start` or `preview` script when no built folder exists; before, a page at the project's root beside such a script (a Vite app's unbuilt `index.html`) was served as a static file and the dev server never ran.
  - A job stops when its program waits for a person: `c4dpy` asking how to license Cinema 4D ends the job at once with what to do, instead of a job that never finishes.
  - `TIMMY_NATIVE_HOME`: when Timmy runs with a different `HOME` (a sandbox), native jobs and the Look worker use this home, where the app's license and Python's own packages are; before, OpenCV looked missing.
  - An image interpretation on the operator's own provider key (BYOK) counts the provider's charge (`upstream_inference_cost`), not only OpenRouter's fee; when the response leaves it out, the cost is recorded as unknown.
- Independent source review at c7475458, six findings, each reproduced by a failing test before its fix:
  - A project file is refused by what it leads to, not only by its name: a `public.txt` link to `.env` (or a folder link into `.timmy/private`) no longer reads or writes the private file. A link to an ordinary project file still works, and a write through it edits that file.
  - A project write's temporary file has a random name and is created exclusively, so a link planted at the old predictable name can no longer send an approved write outside the project; a replaced file keeps its mode.
  - A job whose first process exits while processes it started keep running stays running (with a note saying so) until they end; `/stop` and the REPL's exit still reach them. On Linux, ended processes an init has not yet reaped no longer count as running.
  - `/stop` stops only the jobs this REPL started: another session's job is left as it is and the answer says so, `/stop all` counts only this REPL's jobs, and a stop that left processes running says so instead of claiming everything stopped.
  - The preview server answers 500 for a file it cannot read (unreadable, or removed while a build rewrites the folder) and keeps serving; before, one such request ended the whole server. The 200 goes out only once the file is open.
  - Results match jobs by the project's folder and receipts by a project id (a hash of the real folder; receipts never carry the path), so two folders named `app` no longer show each other's results. Receipts sealed before the id existed are not shown in Results; `/receipts` still lists them.
- An independent check of those fixes found more, each reproduced by a failing test first:
  - Private names are compared without case: on macOS's usual file system `.GIT/config` and `.timmy/PRIVATE/...` opened the private files (reproduced on the operator's Mac). `.envrc` and `.git-credentials` are private too.
  - The preview server serves only regular files: a request for a FIFO held one of Node's four file threads for good, so a few of them stopped the server answering; a folder named like a page no longer gets a 200 that then breaks.
  - A job's receipt writes the project folder as `.` and the home folder as `~` in its error and its label, so a failed command or a typed `/preview` command no longer carries an absolute path.
  - A project write with a file in the way of its folder, or a read that fails, answers with an error instead of throwing (the thrown message also named the absolute path).
  - `/stop` and the workspace command's time limit now say they stopped the job's process group: a process that detaches itself (setsid, a daemon) leaves the group and is not tracked.
- The workspace command, when it runs on this machine, runs in its own process group with a time limit (120 s, or `TIMMY_WORKSPACE_TIMEOUT_MS`): a command that keeps running, such as a dev server, no longer holds the turn open, a stop takes everything it started, and the answer points to `/preview`.
- A turn whose request throws without an error event of its own now shows the error, its reason and its next step (keys redacted) instead of ending silently; it was sealed failed but looked finished. Found in the R1 workspace demo, where the cause was the next item.
- The conversation log keeps writing where it was made after the working folder changes, and its folder is created by the first message, not on open. `/project` now carries each project's own conversation (its `.sessions`): switching resumes that project's latest conversation or starts one there, and says which.

### Changed
- Round R4, the package declares `@modelcontextprotocol/sdk` (^1.30.0: Timmy's second MCP-to-CLI route imports it; the installed version is unchanged) and ships `templates/tray-workflow/APPROVAL.md`; the companion's chat and fonts come from exact dev dependencies built into the package's own files, adding nothing a user installs. Tested here (the asset and package tests); the packed-install check passed on the Mac in r24 (55 of 55) and r25 (56 of 56), both before APPROVAL.md shipped.
- Round R4, `/tools` lists the scripted Mac demonstrations of u23 and r22 to r25 (ledger rows 166 to 180) beside each row's rung, never raising one; what a run only found (a program on PATH, a lane "found (not checked)") is not one. Tested here (each entry checked against its ledger row's own words).
- Round R4, the npm package carries the `tray-workflow` starter and the OpenHands worker and its image definition; the packed-install check asks for both.
- Round R4, board cards: outcome words (verified, succeeded, ok) are drawn in the text colour on every card, as the flow cards already were (VoxVision's OK badge too); green stays for commands and actions, links stay blue, failures keep the failure colour.
- `spawnProcess` can start a child as the leader of its own process group (`detached`), and `killProcessGroup` stops the whole group; existing callers are unchanged.
- `timmy tools` names the exact install command for agent-browser, Ollama, Claude Code, Codex and Qwen Code, and gives carbonyl's; the Web views row says a page opens in a pane only when Timmy runs inside zellij or tmux. `docs/TOOLS-SETUP.md` lists every row: what it needs, the step and how to check it.
- The monitor only reads when it opens: it no longer writes a model policy or seals a `model.policy` receipt. Its header names the model the REPL last ran, else the one the REPL is set to run; the status line names the model policy as the policy, or `unset`.
- `listLanes()` (and so `/lanes`) calls an API lane ready only when its key is set, returns the key's name and never its value, and calls hyperframes ready only when its own command is on PATH, not npx alone.
- CI runs its full gate on pull requests into `feat/**` integration branches.
- The agent's tools say when their service is missing or failed, with the
  step that sets it up, instead of reporting success: no mock jobs, page
  snapshots, screenshots or connections. A step whose result says it failed
  is shown and sealed as failed.
- The workspace command never runs on this machine after a Daytona call
  fails; without a Daytona key it says it runs here. It asks every time,
  wherever it runs: its box, and `get_env`'s, has no "allow for session".
- When a connection breaks after a request was sent (Daytona, Trigger.dev,
  the Durable Object pulse), the tool says the outcome is unknown and that
  it may have run there, instead of "not run".
- A failed step reads "Run failed", "Read failed" (or "Not run" when you
  denied it), never "Ran".
- `stress_test_endpoint` and the browser tools pass their arguments to the
  program directly, never through a shell; a click takes only a snapshot
  reference (like `@e3`). Screenshots go to Timmy's home (`screenshots/`),
  never the Desktop.
- `get_env` hides any variable whose name looks like it holds a secret
  (including PASS, PWD, PAT, SALT and connection strings), and any value
  that is one whatever its name: a password inside a URL, a private key, or
  a common token shape.
- One address for Timmy Canvas everywhere (`TIMMY_STUDIO_URL`, else
  `TIMMY_STUDIO_PORT`, else 4337); a port held by another program, web
  server or not, is reported, never taken for Timmy.
- `timmy tools`: an API lane needs its key, not only `curl`; canvas tools are
  reachable only when a canvas page answered; "used" dates count only turns
  sealed since this round (receipts now carry `outcome_rule: 2`) in a chain
  that verifies.
- The receipt link after a turn is shown only when the canvas here serves
  that receipt.
- Timmy Canvas: a canvas call that fails keeps nothing. What it drew is
  undone, and when tldraw refused a shape and crashed the page ("Something
  went wrong"), the page starts again from the canvas as it was before the
  call, instead of staying crashed while later calls report done. The step
  says "nothing kept" (and "page restarted"); a job is marked by its last
  call, with its failed calls counted; the turn's inspect rows skip jobs
  that only looked, and say when a job's last call failed.
- `canvas_exec` shows the model a drawing that works in this tldraw (boxes
  with `richText`, a title, an arrow bound to both boxes), tested in a real
  browser.
- A turn that ends at its step or spend limit with a call still open says
  so, and the call reads "outcome unknown" instead of looking done.
- The working folder shows as `~/…` when the home folder is reached through
  a link (macOS `/tmp`).
- The lane list no longer shows memory or cost figures (nothing measured
  them), and the feature-flag tool has no built-in app ID.

## [2.0.0-rc.2]

Second release candidate for v2, for npm's `next` channel: the cockpit (the
inline REPL, `timmy watch`, the canvas) on top of 2.0.0-rc.1.

### Added
- The canvas package carries the two license texts it needs, verbatim:
  tldraw's license (`companion/studio-canvas/LICENSE-tldraw.md`) and
  react-remove-scroll-bar's (`licenses/react-remove-scroll-bar.LICENSE`).
  The privacy scanner exempts only those exact bytes at those paths from its
  email rule; every other check still reads them.

### Changed
- Bare `timmy` opens the inline REPL (`timmy repl`); the full-screen monitor,
  the old Command Post, is `timmy watch`. The switch waited for LIVE-01, a
  real model turn with a tool, a cancel and the next turn on the operator's
  Mac, to pass.
- The release workflow packs one tarball, validates it
  (`scripts/release/validate-tarball.mjs`: the bins, the canvas bundle and its
  licenses, the version, the paths that must never ship), records its full
  SHA-256, npm integrity and qualification evidence, and publishes that exact
  file. The canvas distribution check is its own step: `npm publish
  --ignore-scripts` used to skip it.
- The secret scan (gitleaks 8.24.3) covers a branch's whole history at its
  real head, every commit since the merge base and each merge's own changes,
  and keeps its evidence (the range, the commit count, the scanner version and
  the result) with the run. It used to stop after 30 commits.
- The cockpit's qualification checks the packed package as a user installs it
  (INSTALL-01) and `-v` as the version everywhere (CLI-29). Its replay
  (REPLAY-02) may run on a GitHub-hosted runner, named as such with the runner
  image, the run and the commit: a narrow exception in AGENTS.md §10.

### Fixed
- A first run's prompt starts empty, with a line saying to type `/setup`. The
  prompt used to hold `/setup` already, so a typed `/exit` became `/setup/exit`.
- `timmy init` names `timmy doctor`, then `timmy`, as the next steps, and the
  doctor's own next step is `timmy`: an installed package has no `npm start`.
- `timmy doctor` no longer says "Ready for demo: YES" under a blocked
  preflight. It says what works here: the REPL (ready; opens but has no model
  key; or cannot start, below Node 24) apart from the optional lanes (Docker,
  ComfyUI, CUE), whose checks are marked as the lanes' requirements. Its exit
  code is the REPL's and is written in its output: 0 ready, 78 no model key,
  1 cannot start; the lanes never change it, and `timmy doctor preflight`
  still exits 1 while they are blocked. `--json` carries the same under
  `readiness`. It looks for the model key where the REPL looks (a `.env` in
  the working folder included) without printing it or writing the settings
  file. Its receipt (`doctor.pass` or `doctor.fail`) still records the lanes'
  preflight only.
- The blank canvas names the folder Timmy actually saves it in (the `canvas`
  folder of `TIMMY_HOME`, the home folder shown as `~`), not a fixed
  `~/timmy/canvas`.
- A signal that ends `timmy` mid-turn leaves the shell's next output on a clean
  line: the live line (the spinner) is erased before the terminal is restored.
  A SIGHUP now restores the terminal and exits 129, as a SIGTERM exits 143.
- A turn's cost is what OpenRouter charged for every response of the turn
  (with the provider's own charge on a BYOK key); a cancelled turn says
  "at least" and its receipt marks the figure as not measured. It was a flat
  per-token estimate of the last response only.
- A SIGTERM or SIGHUP sent to `timmy` reaches the command it started: the
  REPL restores the terminal and exits 143 (or 129), and `timmy` reports
  that status. The bin used to die at once and leave the REPL running.
- The model key from the environment (`OPENROUTER_API_KEY`) is used and no
  longer written to the settings file, which used to take it as a default
  and keep it in plain text, 0644. A key typed into setup is the one
  deliberate save. The settings file is kept 0600 (an existing one is
  narrowed when Timmy loads it, its contents unchanged), and so are the
  private files `timmy init` rewrites (`providers.json`, `identity.seed`),
  also when they already existed with wider permissions. Existing settings,
  a key saved earlier included, are kept as they are.
- A cancelled request stays in the conversation, closed by a note of the
  cancel: what finished before it and while the cancel took hold, with
  their results (quoted, secrets redacted), what started without a result,
  and the text so far. A request left unanswered by a quit, a crash or a
  failure is closed the same way before the next one. The next request,
  about anything else, is no longer sent as a second pending request after
  the cancelled one, which a model then finished too; asking to continue
  still sends it everything that had finished.

## [2.0.0-rc.1] - 2026-10-06

First release candidate for v2, published to npm's `next` channel. Everything
below was unreleased since 1.0.x: no tag from v1.0.5 to v1.0.8 reached npm.

### Added
- Feature audit + surface everything (p10, v1.0.6): `FEATURES.md` honest
  inventory (every TUI surface, all 23 MCP tools, spine services — each row
  execution-verified); views grow 4 → 9 (LANES / LIBRARY / PROJECTS /
  SYSTEM / REVIEW) so every working panel is mounted and reachable by key
  and by the ^K "Go to view/feature" section; `specs/keys-v1.md` documents
  the dispatcher order, focus-stack semantics, and per-owner keymaps.
- Audit tooling: `scripts/audit-panels.tsx` (headless mount census),
  `scripts/audit-mcp-tools.ts` (stdio MCP client driving all 23 tools),
  QA walk 1-9 in `scripts/qa-keyboard-60s.ts` + PTY contract extension.
- Quarantine: legacy `router.tsx`, `ChatPanel.tsx`, and `drafts/` moved to
  `src/tui/attic/` with a README — no more phantom features in audits.

### Fixed
- Raw ANSI from live lane captures no longer reaches the screen
  (`stripAnsi` hardened + applied in LanesPanel/BrowsePanel) — it could
  overwrite the header on real terminals.

## [1.0.5] - 2026-08-23

### Changed
- Dual-card visual overhaul (v1.0.5, refs tui3/tui6): orphan icon rail
  removed; header gains centered view tabs `[ 1 COMMAND ] … [ 4 ESCROW ]`
  (active bright `#7dcfff`, inactive `#565f89`); every view renders as two
  bounded round cards with clean top-edge titles — [1] COMMAND POST +
  LIVE LOG RELAY & PASSPORT, [2] SLATE DAG & STORYBOARDS + GENERATION
  CONTROL ROOM (status pills `[DONE]/[RUNNING]/[QUEUED]`), [3] AUDIT LOG
  MONITOR + LIVE EVENT BUS, [4] ESCROW LEDGER (refund = ceiling − drawn on
  every row) + RECEIPT CHAIN (`[SEALED]` / `[VERIFIED]` pills).
- PanelFrame titles sit alone on the top edge with status stacked below —
  no more title/status collisions in narrow cards; round borders +
  `◆`/`◇` active/inactive glyphs everywhere.
- Footer keymap: `[Tab] Switch Card  [1-4] Switch View  [^K] Model
  Palette  [?] Help  [q] Quit`.
- Minds lane fix: pane script probes `minds --version` instead of the bare
  interactive Commander CLI (generator + runtime script), so the lane no
  longer exits on help.

### Changed
- Complete visual rebuild — Cyber-Command Post design system (v1.0.4, refs
  tui3/tui6/tui7): alternate-screen boot with cleared scrollback and a
  strict full-screen bounding box; 5-col icon rail (`>_ ⊞ ≡ 🛡 ⚙`, active
  glows `#7dcfff`); 1-row header `[TIMMY TRUST OS v…]` + MODEL/SESSION +
  right-aligned `● DOCKER / ● COMFY / COST` pills; 1-row footer with
  keymap pills; View [1] is a 60/40 split — round conversation card
  (`#2ac3de` focused / `#292e42` inactive, no nested borders) beside the
  LIVE INVERTED LOG RELAY & PASSPORT (green timestamps, `[WORKER] /
  [ESCROW] / [SEAL]` channel badges, `[SHA-256 SEALED]` emerald badge).
- `^K` palette is now a SOLID full-card overlay (opaque `#16161e` field,
  `#bb9af7` border, numbered rows) — no transparent floats; help overlay
  likewise.
- Neon Tokyo Night tokens added to the single-source theme (`bgDeep`,
  `neonCyan`, `cardFocus`, `emerald`, `neonEmerald`); adaptive footer
  keymap + input placeholder keep 80×24 chrome wrap-free.
- Yoga layout fix: relay title/seal wrapped in shrink-0 boxes so an
  over-tall event list can never collapse panel headers.

### Changed
- Radical View [1] de-clutter (v1.0.2): new `CommandView` — ONLY the
  conversation plus one clean bordered prompt box (`▶ [Type command or
  prompt...]`). The OPENROUTER MODELS sidebar is gone (model switching +
  health live strictly in the `^K` palette); J-BANG action cards evicted
  to View [2] (Mission); internal system chatter (`[Saved to Cloudflare…]`,
  state-sync, run.created noise) filtered out of the scrollback; minimal
  markdown rendering (user prompt one clean line, agent indented below),
  no nested box borders, no scroll-thumb artifacts.
- Chrome consolidated to strict single lines: header
  `TIMMY v1.0.2 · VIEW · model · badges`, footer
  `[Tab] Focus  [1-4] Views  [^K] Models/Palette  [?] Help  [q] Quit`;
  layout budget is now header 1 + footer 1 + main rows−2.

### Removed
- `StatusTicker` ambient line (live surface stays in TELEMETRY).

### Changed
- Full TUI ergonomic overhaul (v1.0.1): the cramped 8-mode monolith is
  replaced by four top-level views — [1] COMMAND (clean chat + concise
  J-BANG action cards), [2] MISSION (DAG + capsules), [3] TELEMETRY
  (log inspector + full LogRain), [4] ESCROW (live ledger + receipt chain
  with verify) — switched by [1-4], pane focus by Tab.
- Strict viewport budgeting: header 2 rows (status bar + `[● LIVE]`
  ticker), footer 2 rows (keymap + view hints), main = rows − 4; all
  dynamic text clamps (`wrap="truncate"`, column clamping); resize
  rerenders debounced (120ms) through a single ViewportContext.
- Active Pane Invariant: focused pane renders bold bright `#7dcfff` border
  + `◆` title glyph; inactive panes drop to muted `#292e42`
  (`PaneFocusContext` + `chromeFor`).
- Ambient noise collapsed: the continuous reverse LogRain no longer rides
  in the chat pane; a single-line ticker (`[● LIVE] Last event: … ·
  [L] telemetry`) is the only ambient live surface outside TELEMETRY.

### Fixed
- Duplicate React key warnings (content-keyed lists in ClipPanel).
- First-run gate re-showing on every launch (`onboarded` now passes through
  cli.tsx into the app shell).

## [1.0.0] - 2026-08-20

TIMMY the Agent Trust OS reaches general availability. All four north-star
targets are graduated with on-disk cryptographic receipts — V-01 Context
Cone (0.7.7), V-02 USD spine (0.8.0), V-03 AgentPass escrow (0.8.0),
V-04 media fabric (0.7.5) — the Command Post ships zero-config (bare
`timmy` boots the Tokyo Night UI), and `timmy doctor preflight` gates every
containerized arm on a verified environment without burning operator
authority. The sovereign golden run (slate → cone → armed dispatch →
USD/ComfyUI generation → escrow settlement) is a first-class test.

### Added
- `timmy doctor` preflight tier (v1.0.0-rc1, friction log #2):
  `src/utils/doctor.ts` audits docker daemon, comfy-cli + tool-venv
  (filelock/sqlalchemy — the 0.28 asset-scanner crash window), CUE CLI,
  OpenSCAD, tmux and ports 8188/4310; `timmy doctor preflight` exits
  non-zero when a required check is missing. Containerized plans cannot
  arm while docker is down — checked BEFORE consuming the one-shot token
  so a bad environment never burns operator authority.
- Zero-config CLI: bare `timmy` now boots the Tokyo Night Command Post
  (dist/cli.js when packaged, tsx cli.tsx from the repo); `--help` keeps
  the command surface.
- End-to-end sovereign golden run (`tests/e2e-sovereign.test.ts`): slate
  tldraw map → context-cone-indexed capsule → operator-armed containerized
  dispatch → content-hashed USD stage + live ComfyUI stem (honest
  not_configured skip when absent) → AgentPass-judged escrow settlement
  with the refund invariant and a clean chain walk.

## [0.9.0] - 2026-08-20

### Added
- Fleet distribution (v0.9.0 horizon 1): `src/utils/fleet-dispatch.ts` +
  `scripts/phaseH-fleet.ts` — one mission fans out a ComfyUI video stem
  (local golden lane) plus tri-modal USD stage renders in parallel against
  the same content-hashed stage; plans arm only via operator-minted tokens
  (`armToken` hook — authority stays external); a parent receipt links the
  fan-out; missing tooling seals honest `not_configured`/`missing_source`,
  never a fake stem.
- Real-time escrow dashboard (v0.9.0 horizon 2): the escrow engine emits
  `escrow.*` events on the bus; `GET /mission/escrows` lists live locks,
  draws, refunds and merkle prefixes; :4310/mission section 6 renders the
  ledger and refreshes on SSE escrow events.
- Version-sync hardening (friction log #1): `tests/globalsetup.ts` wired as
  vitest `globalSetup` regenerates `src/version.ts` even under raw
  `npx vitest`, so version bumps can't break stale assertions.

## [0.8.0] - 2026-08-20

### Added
- V-02 GRADUATION (tri-modal USD spine): `scripts/phaseF-usd-bench.ts`
  proves one stage sha256 (`eea40ee0…`) carried in three lane manifests
  (houdini-mcp, unreal-mcp, webcontainers), a write→read replay that
  byte-compares, and fresh-compile determinism; graduation receipt
  `sha256_0fd8a091…`. `docs/VISION-REGISTER.md` strikes V-02.
- V-03 GRADUATION (AgentPass escrow): `scripts/phaseG-escrow-bench.ts`
  proves settle and cancel both honor refund = ceiling − drawn
  (0.75 = 1.00 − 0.25; 1.50 = 2.00 − 0.50), `verifyChain` walks
  ceiling→draws→refund clean, and a tampered Merkle proof slashes with
  settle refused; graduation receipt `sha256_9a628849…`. The register
  strikes V-03.
- v0.8.0 SOVEREIGN BASELINE: all four north-star targets are now graduated
  (V-01 Context Cone, V-02 USD spine, V-03 AgentPass escrow, V-04 media
  fabric determinism); package version 0.6.0 → 0.8.0. Remaining scopes
  (cone cold base/redaction, real lane renders + EDL fragment addressing
  for USD, fleet bidding, federation routing) stay target-grade per the
  register's maintenance law.

## [0.7.9] - 2026-08-19

### Added
- Unified USD stage composition (V-02 rung 3): `composeUnifiedStage` binds
  OpenSCAD CSG primitives, UsdShade PBR materials (`#Material` →
  UsdPreviewSurface + `material:binding`) and the hero reference into ONE
  CUE-validated, content-hashed `.usda`; `stageHierarchy` exposes the prim
  tree (CSG children, material flags, hero) for inspection.
- Escrow settlement engine (V-03 rung 2): `src/utils/escrow-engine.ts` +
  `schemas/escrow.cue` — `armed → locked → judged → settled / slashed`
  state machine; judge gates strictly on a verified AgentPass Merkle proof
  AND Roboflow QA ≥ threshold (either failure slashes); draws accrue under
  the ceiling (overspend fails closed); settle/cancel refund
  ceiling − drawn; every transition CUE-validated + receipted;
  `verifyEscrow` re-walks legality + refund math.
- Mission Studio inspectors: `POST /mission/inspect` (localhost-gated)
  serves the Merkle proof tree (`merkleProofTree`, root-match flag) and the
  unified stage hierarchy + usda; section 5 of :4310/mission renders both.

## [0.7.8] - 2026-08-19

### Added
- Neural-mesh ingestion (V-02 rung 2): `src/utils/tripo-adapter.ts` +
  `schemas/mesh-asset.cue` — local-first hero-asset ingest (existence-
  checked, sha256-hashed, CUE-validated `.glb`/`.usd`/`.usda`) referenced
  into the compiled stage under `/World/HeroMesh`; USD-native formats get a
  real `prepend references` arc, glb rides provenance until a real
  converter exists; partner generation stays target-grade
  (`not_configured`, default-deny).
- AgentPass rung 1 (V-03): `src/utils/agent-pass.ts` +
  `schemas/agent-pass.cue` — packages parent/child receipt chains, Roboflow
  visual QA scores, and `.agentrun` bundle hashes under a SHA-256 Merkle
  root; `verifyAgentPass` recomputes the root and checks runs-chain
  membership; the pass seals as a verify receipt. Escrow settlement stays
  target-grade.
- V-01 graduation benchmark (`src/utils/cone-bench.ts` +
  `scripts/phaseE-cone-bench.ts`): cone-budgeted capsule vs unconstrained
  raw-repo dump plus mantle ablation; accuracy proxy is retrieval recall of
  per-tier mission facts, tokens a bytes/4 estimator; graduation seals an
  efficiency receipt carrying per-tier token counts and the delta. Ran for
  v0.7.7: **V-01 GRADUATED** — 19,525 → 5,515 tokens (72%) at equal 1.0
  recall, ablation delta 2/3, receipt `sha256_08d24235…`;
  `docs/VISION-REGISTER.md` strikes V-01.
- USD geometry spine (V-02 rung 1): `src/utils/usd-compiler.ts` +
  `schemas/usd.cue` — typed parametric scenes compile to deterministic,
  content-hashed `.usda` stages (native UsdGeom prims; CSG trees ride as
  provenance Scopes) plus an OpenSCAD CSG adapter (`openscadFromScene` /
  `renderCsg`, fail-closed `not_configured` without the binary).
- Mission telemetry hardening: the :4310/mission SSE log panel gains a
  bounded 200-line ring buffer, tail-pinned autoscroll, and connection-drop
  recovery (the /events replay refills a cleared buffer on reconnect).

## [0.7.6] - 2026-08-19

### Added
- Context Cone dispatch integration (V-01 rung 2): `createPlan` accepts a
  cone and derives the sha-pinned `context_manifest` from the budgeted
  L0/L1/L2 selection (`coneToContextManifest`); isolation seeds ONLY the
  selected slices — manifest entries outside the cone selection are refused
  as unconstrained blobs; provenance rides the plan as `context_cone`
  (CUE-validated in `schemas/dispatch.cue`).
- Mission Studio live launch: arming + launching a compiled
  `openhands`+`docker` plan routes through the containerized OpenHands
  engine (`dispatchContainerized`) with real-time telemetry
  (container_started/log/done) streamed over the event-bus SSE into
  :4310/mission; authority stays hash-bound — arm consumes the operator
  token and the adapter records the dispatch plan hash (`preApproved`)
  instead of re-minting.

## [0.7.5] - 2026-08-19

### Added
- V-04 GRADUATION (first ComfyUI federation rung): `scripts/phaseD-golden.ts`
  ran two FRESH headless 5s golden executions (server restarted between runs,
  seed pinned 1337, checkpoint discovered at runtime) producing byte-identical
  output `sha256:50aa3c52…30a69`; graduation receipt `sha256_253c4a08…` with
  the two run receipts as children. `docs/VISION-REGISTER.md` strikes V-04 and
  re-registers the remaining routing scope as V-05. Re-verified after the
  ComfyUI 0.28 tool-env fix: two further fresh runs
  (timmy-golden-5s_00006/00007) reproduce the identical sha — 4/4
  byte-identical across server restarts; receipt `sha256_363f1b8e…`.
- Context Cone (V-01 rung 1): `src/utils/context-cone.ts` +
  `schemas/context-cone.cue` — CUE-validated 3-tier indexing (L0 apex
  manifest / L1 skeleton / L2 diffs+traces) with strict token budgeting;
  selection fails closed when the apex alone exceeds budget; L2 forages
  recency-desc under the remaining budget.
- Companion arming gateway: `POST /mission/store` on :4310 stores a compiled
  plan and returns its id + immutable hash; the Mission Studio page then
  emits hash-bound arm+launch requests through the controller's existing
  `/dispatch/action` (operator token required — the companion never
  executes). Integration tests cover compile→store→arm-denied and the
  theatre-state escape check.

### Fixed
- `comfy-adapter`: binary resolution fallback for PATH-less background
  shells (UV_PY pattern) and `--json env` probe (`--json version` is a usage
  error in comfy-cli 1.16); golden proof restarts the server between runs so
  determinism is proven on fresh executions, not node-cache hits.
- Local ComfyUI 0.28 tool env aligned (sqlalchemy + full requirements.txt) —
  the asset scanner crash that killed the daemon mid-phase.

## [0.7.4] - 2026-08-19

### Added
- Vision Register (`docs/VISION-REGISTER.md`, spec §11): the four unverified
  north-star targets (Hierarchical Context Cone, Tri-modal 3D USD stack,
  AgentPass escrow clearinghouse, ComfyUI federation) codified with
  receipt-grade exit criteria. Targets are not receipts: nothing in the
  register gates runtime behavior; graduation is a CHANGELOG event.
- Mission Studio on the logs companion (`:4310/mission`): survey surface that
  consumes the compiler via `POST /mission/compile` (localhost-only), renders
  dependency-ordered CUE-valid plan cards, plays compiled mission stages
  frame-accurately (Bézier sampler mirroring `theatre-runtime`, 30fps
  timebase) plus W3C media-fragment video stems; `GET /mission/theatre`
  serves compiled-folder state with path-escape checks; the :4321 Mission
  Map links across. Compiles only — launching stays with the controller.
- Media Fabric local blueprint spike (V-04 first rung):
  `src/utils/comfy-adapter.ts` — deterministic comfy-cli execution adapter
  for local headless 5s golden runs: every seed pinned (`GOLDEN_SEED`),
  checkpoints discovered at runtime and injected at the `DISCOVER` sentinel
  (never hardcoded), fail-closed `not_configured` / `missing_source` /
  `server_not_running`, every outcome receipted. `scripts/comfy-golden-5s.json`
  is the pinned core-node spine.

## [0.7.3] - 2026-08-19

### Added
- MCP tool `timmy_mission_compile`: the Mission Map compiler exposed to any
  MCP-speaking agent and the :4321 companion — a tldraw mission doc in,
  typed CUE-validated DispatchPlans out; the map still never launches.
- Studio runtime (`src/utils/theatre-runtime.ts`): loads native Theatre.js
  on-disk state (definition `0.4.0`, sheets keyed by id — the exact shape
  `@theatre/core@0.7.2` validates) from compiled project folders, plays it
  back deterministically via cubic-Bézier sampling (`sampleTrack` /
  `sampleSequence`), and hands the identical state to the browser path
  (`getProject(id, {state})`, CJS-interop safe).
- End-to-end mission verification (`tests/mission-e2e.test.ts`): multi-stage
  Slate map → CUE DispatchPlans → controller store → sanitized multi-track
  OTIO → Theatre state round-trip + playback → signed parent/child receipt
  chain verifies clean.

## [0.7.2] - 2026-08-19

### Added
- Mission Map → DispatchPlan compiler (`src/utils/slate-compiler.ts`): the
  tldraw node vocabulary (capsule / harness-slide / gate / artifact / result
  + dependency edges) compiles into typed CUE DispatchPlans — emitted in
  dependency order with `cadence.depends_on` wiring, sha256-pinned
  `context_manifest` entries from artifact handoffs, and gate-driven
  approval/acceptance; every plan passes `validatePlanCue`; cycles, unknown
  harnesses and missing artifacts fail closed with explicit errors. The map
  still never spawns work — compiled plans go through the controller.
- OTIO media-spine hardening: explicit timebases on every RationalTime (EDL
  `timebase`, default 24), multi-track audio stems (one Audio track per
  music/vo/sfx kind with ducking metadata), and `sanitizeMediaUrl`
  bundle-relative exports — absolute/home paths never leave the machine
  unless the caller opts out.
- Theatre.js native motion state: keyframes carry cubic-Bézier handles and
  `theatreStateFromSequence` emits theatrejs-v1 sheet/sequence/track JSON
  the studio loads verbatim via `@theatre/core`; the EDL transform compile
  (compile-to-EDL law) is unchanged.

## [0.7.1] - 2026-08-19

### Added
- Phase C — true sandbox isolation for the OpenHands runner: `engine: docker`
  (default) executes the agent loop AND its tools inside an ephemeral
  `timmy-oh-runner` container (`--cap-drop=ALL`, `no-new-privileges`, pids/
  memory/cpu caps, single `/work` mount); daemon-down or image-build failure
  fails closed as `not_configured`/`blocked`, never host fallback.
- In-container patch lifecycle: the bridge generates the worktree patch,
  applies it to a pristine clone, and asserts acceptance there — the receipt
  only seals green when the patch ALONE turns red→green
  (`patch_not_portable` otherwise). Host-path canary inside the container
  trips `isolation_violation` on any leaked host mount.
- Demo C GREEN (owner-approved frontier escalation, `llm=auto` under a
  $0.50 hard cap, single-use approval bound to the plan hash): workdir and
  pristine acceptance both exit 0, canary clean; parent receipt
  `sha256_69073a15`. The containerized local-model attempts that stayed red
  remain sealed honestly in the chain (`sha256_a1b85fea` correct patch but
  npm missing in image; `sha256_05a077a7`, `sha256_8c2f8f19` view-only).
- `scripts/phaseC-demo.ts` + `scripts/oh-runner.Dockerfile` (pinned
  openhands-sdk/tools/workspace 1.21/1.21/1.11, uv resolver, Chromium for
  toolset parity, npm for acceptance).

### Changed
- `timmy_openhands_run` plan hash now binds `engine` default `docker`
  (immutability law: host engines are an explicit, approved deviation).
- Note: `.agentrun` portable bundles remain clip-spine artifacts (EDL/media/
  OTIO); Demo C's proof rides the parent/child signed receipt chain instead.

## [0.7.0] - 2026-08-19

### Changed
- UI remap against the MMGEN v2.4.1 reference: strict Tokyo Night palette
  tokens centralized in `src/tui/theme.ts` (zero raw hex outside that file,
  enforced across panels, drafts, companions, logserver and project sites);
  PanelFrame standardized (hairline border, stdout-derived responsive gutters,
  semantic status glyphs from the single StatusGlyph map); Dispatch rail shows
  an 8-char plan hash with `[y]` copy / `[x]` expand, a sandbox isolation badge
  and a budget thermometer, every line width-truncated so the reverse LogRain
  never clips; LogRain is burst-safe (tail-only reads, size-signature skip,
  memoized) so Cloudflare event storms never lag chat/J-BANG input.
- TrueColor fallback: Ink/chalk down-convert the hex tokens automatically when
  `COLORTERM!=truecolor` (bare SSH/CI); `colorLevel` in theme.ts exposes the
  live mode — no second palette to keep in sync.

### Removed
- Orphaned Cloudflare workers `r2-worker` and `openrouter-tui-agent`
  decommissioned per owner decision — eliminates the false Workers-Builds
  PR checks.

## [0.6.0] - 2026-08-19

### Added
- OpenHands A2 SDK engine: Conversation API + LocalWorkspace, tools execute
  in-process against a seeded disposable workspace; NeverConfirm headless
  policy; bounded nudge loop; non-streaming ollama (streaming mangles
  tool-call args). Demo C remains honestly RED (last-mile edit reliability
  unresolved; receipts record every attempt).
- `hyperframes` render lane; Demos A+B re-run through the Command Post
  (plan → J-BANG approval → dispatch → collect, receipted).
- `host-ephemeral` dispatch workspaces seed `context_manifest` files
  (sha256-verified, path-escape-checked) — the ephemeral temp copy the
  isolation law always promised; renders run from the seeded copy, never
  the live checkout.
- Receipt browser (:4310/browser), Mission Map (:4321), UI north-star
  reference + color-consistency law, public-repo organization pass.

### Changed
- Local default OpenHands model `ollama/qwen3.8:27b-mlx`; engine part of the
  plan hash (immutability).

### Honesty
- Demo C acceptance record: workspace seeding ✓, tool invocation ✓, patch
  red→green ✗ (sealed red, `sha256_cf72f858` preserved as the original
  failure record). No fabricated passes.

## [0.5.0] - 2026-08-16

### Added
- **One-command judge loop** (`timmy_judge_loop` MCP tool): phase 1 returns the resolved executor/judge plan + plan hash; phase 2 requires an operator-minted single-use 5-min token bound to that exact hash (`timmy approve <planHash>`). Executors run via `Promise.allSettled`; one configurable judge; child receipts per executor/judge plus a parent receipt linking children, plan hash, spend and tier.
- **AgentPass-named spend policy**: approved plans bind system/user prompts, executor order, judge, transport resolution, parameters, escalation policy and `max_spend`/`tier`/`policy`; paid routes default-deny at `max_spend: 0`; overspend aborts before the judge.
- **Receipt chain v0.5 integrity**: single-writer mkdir lock serializes read-tail → sign → append across processes; release epochs (`EPOCH.json`) let a clean signed epoch start after an incident while legacy broken streams stay queryable as incident evidence; verifier reports per-epoch segments.
- **Receipts v2 bindings**: prompt/response hashes (never raw content), requested vs resolved model, transport, latency, tokens, reported cost, status and error class; failed AND denied attempts seal signed receipts too.
- **Replay integrity enforcement**: replay refuses on active-OS/arch/executable-build-hash or sealed-source-hash mismatch with signed failure receipts; verify records bind EDL + manifest hash + sources + output hash.
- **Portable `.agentrun` acceptance artifact** (`timmy export agentrun <jobId>`): sanitized bundle (relative paths, no credential material) with EDL, media, hashes, env lock, signer key, original + replay receipts, verification report and the OTIO interchange; replays from a fresh workspace and byte-compares.
- **Apify + cult/pro lanes**: `timmy_apify_run` (mcporter http, logged + receipted), cult/pro shadcn registry wired via `config/mcporter.json` env-placeholder header for the UI remix.
- **Parallel-agent git rules** in AGENTS.md (no `git add -A`, stage-only-yours, no resets of foreign work).

### Changed
- Approval booleans removed everywhere; bare `approved: true` no longer approves anything.
- `timmy export` gains `agentrun`; `timmy.ts` delegates `mcp|logs|approve|events` to the modern CLI.

### Fixed
- CI/release pin OpenTimelineIO 0.18.1 (`otioconvert` present); `timmy help`/`version` tests spawn node directly with a real timeout instead of flaking under load.

## [0.4.0] - 2026-07-14

### Added
- **Consensus Fusion Workflow Receipts**: Integrated `/api/workflow/fusion` endpoint on the Cloudflare Durable Object companion server to generate multi-agent consensus and Rive state validation receipts.
- **MCPorter & Rive Companion**: Wired MCPorter integration and `@rive-app/canvas` in root, plus `@rive-app/react-canvas` in `my-react-app`.

### Changed
- **TypeScript 7 Upgrade**: Migrated root package and `my-react-app` workspace devDependencies to TypeScript `^7.0.2`.
- **Single-source Version Generator**: Configured automated version generation writing `src/version.ts` from root `package.json` dynamically before builds, tests, and packing.

## [0.3.0] - 2026-07-11

### Added
- **Break Mode `list_card` Tool**: Added integrated TUI tool in `src/agent/tools.ts` to fetch live card pricing and push Stripe checkout listings live on stream via the Break Mode API.
- **Hermes TUI Gateway**: Implemented Hermes TUI Gateway event mirror MVP for event mirroring, authorization, DMs, D1-backed session state, and sealed gateway receipts.
- **Setup Guidance**: Included git clone command in README and setup guide as the first installation step.
- **Code Reviews**: Configured main branch checks to require code owner reviews.

### Fixed
- **Fixed-Column Options Layout**: Fixed layout overlap issues on the options panel under specific terminal aspect ratios.
- **Repository Clean**: Cleaned up internal planning documents and absolute path file links for open-source publication.

## [0.2.0] - 2026-06-12

### Added
- **TUI Model Rail Readability**: Improved colors, rails layout, and model text truncation rules.
- **Hotfix Automator**: Added release upgrade checklists and hotfix shell automation.

### Fixed
- **TUI Layout regressions**: Resolved terminal panel regressions on Options, Workspace, and Teams layouts.
- **Deterministic Layouts**: Fixed panel flex dimensions to guarantee no overlaps on narrow screens.

## [0.1.0] - 2026-06-07

### Added
- **Deterministic Receipt Hashing**: Implemented key-sorting canonicalization and SHA-256 manifest hashing in `src/receipt/schema.ts`.
- **Command Line Interface**: Expanded `timmy` command with `demo`, `proof`, `version`, and `help` commands in `timmy.ts` and `src/cli.ts`.
- **Vitest Testing Framework**: Added unit and integration tests under `tests/receipt.test.ts` verifying receipt logic and CLI stdout/file behavior.
- **NPM Package Mappings**: Wired whitelist files and `bin` entries in `package.json` for global installs and `npx` executions.
- **GitHub Launch Files**: Added `LICENSE`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `ROADMAP.md`, and CI/Release GitHub Actions workflows.
- **Example Guides**: Added examples for basic demo setup and Cloudflare deployment validation receipts.
