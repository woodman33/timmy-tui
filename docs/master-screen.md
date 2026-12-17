# The Master page

Round R23 (the operator's order of 2026-12-09): one screen with the agent's chat on the left and a tldraw board of
what that chat is doing on the right. The board shows the terminals of the harnesses that were called, as nodes.

It is a page of the Timmy app (`timmy app`, then **Master** on the rail, the item under Chat; or `/app?page=master`).
The left pane is the project's real chat: the same conversation, model and receipts as the Chat page. The right pane
is a board kept per project (`master-run`, in the project's board storage), so it comes back as it was left.

## What is built, what was run, and what is only named

| Thing | State |
|---|---|
| The page: two panes, the three palettes, the nodes, the board kept per project | **Exercised** in a headless Chromium against the real companion (`tests/timmy-app-master-browser.test.ts`), on Linux |
| Opening a session from the page and typing into its node | **Exercised** with `/bin/sh` on tmux 3.4, on Linux |
| The chat agent driving a session (`session_list`, then `session_send` behind NEEDS YOU) | **Exercised with a scripted FAKE model.** No real model was asked |
| The harness entries (opencode, hermes, pi, jcode, minds, aichat, deepagents, openhands, qwen, claude, codex, kimi, kilo, cursor, crush, rig, and since slice 4 pydantic-deep) | **Startable by name.** The page says for each whether its program is on the PATH. **One was started, once, by hand** (round R24, slice 4, from the CLI, not from this page): `pydantic-deep` 0.4.2 as a one-task session on pydantic-ai's built-in test model, so no model was asked (`docs/sessions.md`, Limits). No other was started |
| OrcaRouter, AnonRouter and Cloudflare Workers AI as a session's model route | **Written** from each one's OpenAI-compatible endpoint (AnonRouter's from its own documentation, round R26). **Never contacted:** no key was set where this was tested |
| OrcaRouter, AnonRouter or Cloudflare answering the chat itself | **Not built.** The chat answers through OpenRouter or Ollama, as before |
| A key for a route, saved instead of exported (round R26) | **Exercised with made-up keys** against a recording engine: the route's key is looked up in the saved keys (the app's Models page, `timmy keys`), and the session's program is given that one key and its route's address, not the other saved keys ([keys](keys.md)) |
| Engines other than tmux (zellij, rmux, herdr-core, ACP, ACPX, Cloudroom, pi-durable) | **Named only**, as in round R22 |
| The Rive faces on the nodes | **Drawn.** The agent node's face is the `AgentConsole` artboard of `timmy-ui.riv` (in this repository under `src/companion/assets/rive/timmy-ui/`), and the NEEDS YOU buttons are its `ActionButton`. Checked in a real page: the node holds a canvas the bindings mark `drawn`, and the file is served. An earlier version of this table said the file was not in the repository; that was wrong. New artboard shapes are compiled with the Rive CLI on the operator's machine, so new nodes reuse the three there are (AgentConsole, ProviderCard, ActionButton) |
| The Logs page and the short menu (round R24) | **Exercised** in a headless Chromium against the real companion (`tests/timmy-app-logs-browser.test.ts`), with a scripted FAKE model |
| Nodes the run adds, and each node's own log (round R24, slice 2) | **Exercised** in a headless Chromium against the real companion (`tests/timmy-app-master-autonodes-browser.test.ts`) with real tmux, on Linux. **Scripted demonstration:** the model is a FAKE (a script), and the harness it asks for is a FAKE too: a shell script named `rig` on the test's PATH. No real harness and no real model ran |
| The board's own toolbar, the dock: Timmy's buttons (nine in slice 3, ten tools since slice 4), cursors, drag box and selection frame (round R24, slice 3) | **Exercised** in a headless Chromium against the real companion (`tests/timmy-app-master-dock-browser.test.ts`) with real tmux, on Linux: each button, the keys, a note, a wire, Tidy, Fit, and the drag box and frame read from the pixels of tldraw's overlay canvas. The harness opened from the dock is a **FAKE** (a shell script named `rig` on the test's PATH); no model was asked. **Not run** on macOS, on a touch screen, or with a valid tldraw licence key (the test's address is a development address) |
| What a note grows: Branch, Add, Harvest, Trace, the order line and Tidy's tree (round R24, slice 4) | **Exercised** in a headless Chromium against the real companion (`tests/timmy-app-master-limbs-browser.test.ts`, 10 cases) with real tmux and `/bin/sh`, on Linux. The shell hand ran real commands. **Scripted demonstration for the rest:** the model is a FAKE (a script), and the two harnesses a note is branched to are FAKE too (`rig` and `qwen`, shell scripts on the test's PATH). No real harness and no real model ran through this page |
| A test on a copy of the project: the TEST node (round R24, slice 5a) | **Exercised** in a headless Chromium against the real companion and the Control Room's real engine (`tests/timmy-app-master-test-node-browser.test.ts`, 10 cases): the plan, the approval, the copy of the project, the run's record, its end, its receipt in the project's chain, Stop, and Recover of a run gone without its end. **Scripted demonstration:** `timmy act` (the whole agent run), `docker`, OpenHands' preflight and the model list are FAKE. **OpenHands itself was not run**, here or anywhere in this round: no Docker engine answers in the sandbox this was built in, and it has no Ollama |
| A workflow node (`+ workflow`): the Workspace's own operation node on this board | **Added by hand** where this was built. Running an operation from this board was **not exercised** in this round's tests |
| A cloud backup of boards and records | **Not built** |
| macOS | **Not run** |

## The left pane: a REPL

Type a message and press Enter to send it to the chat's agent. Three characters at the start of the line open a palette
(arrow keys move, Tab completes, Enter picks, Escape closes):

| Start | Lists | Picking one |
|---|---|---|
| `/` | The project's skills (each folder with a `SKILL.md` under `skills/`, `.agents/skills/` or `.claude/skills/`, and the names `skills-lock.json` lists), then the page's own commands | Attaches the skill to the **next message**: its text travels with that message, between two marked lines, and a tag node appears on the board. A skill longer than 12,000 characters is cut for the message, and its tag on the board says so |
| `@` | The integrations catalog (the same entries and states as the Integrations page) | Attaches one line naming the integration and its state. It gives the agent no tool it did not have |
| `+` | The harnesses a session can start, `shell`, and `workflow` (the Workspace's operations) | Adds a node (below) |

The page's commands: `/new` (a new conversation), `/stop` (stop the running turn), `/model` (opens Models & accounts),
`/sessions` (list them), `/fit` (fit the board), `/help`.

A message with its attachments must fit one turn (64,000 characters). If it does not, it is not sent and the page says
by how much.

## `+`: add a harness, a shell or a workflow node

```
+ opencode                                  a harness by name, with its own model settings
+ pi openrouter:<model>                     the same, pointed at a model route
+ hermes agents sends=10 minutes=60         open it to agents: up to 10 sends, for 60 minutes
+ shell                                     a shell
+ -- <program> [words…]                     any program, word for word ("quoted words" stay whole)
+ workflow [words]                          one of the Workspace's operations, as its own executable node
```

Each session is the session service's (`docs/sessions.md`): one long-lived program on a tmux server of its own. What the
page opens, `timmy session ls` lists, and the other way round.

A session node shows the program's screen (read about once a second while it is open and the page is visible), a line
to type into it, and Enter, Interrupt and Close. tmux cannot say what a program is doing, so the node's word is
"screen changing" or "quiet N s" (this companion's own observation), never a status the program did not report.

## What the agent can do

The chat's agent has five more tools. Each is the session service called as an agent, so the rules are the service's:

| Tool | Does | Asks first |
|---|---|---|
| `session_list` | Lists the sessions a person opened to agents; counts the rest without listing them | No |
| `session_wait` | Waits until a screen is quiet or its program ends. Takes no pattern, so it cannot be used to ask what a screen says | No |
| `session_read` | Sends a session's screen to the model | **Yes** |
| `session_send` | Types into the session, with Enter | **Yes** (the whole text is shown) |
| `session_propose` (round R24, slice 2) | **Asks** for a harness session. Starts nothing: the plan appears as a node on the board, and the call waits (up to 120 seconds) for what a person does with it | No box: your press on the node is the decision |

- The agent sees and uses **only** sessions a person opened to agents (`agents` after `+`, or
  `timmy session open --allow-agents`), for that session's minutes and up to its sends.
- There is no tool to open a session from the chat. A model's words never start a program: `session_propose` only asks.
- Every send, and every refusal, is sealed by the service with the size and hash of what was typed, never the text.
  The board's log node shows those receipts.

## Nodes the run adds by itself (round R24, slice 2)

As the chat runs, the board adds nodes from what the companion recorded, never from a guess:

| Node | Appears when | Shows |
|---|---|---|
| **TOOL** / **PLUGIN** | The project's log first lists a call of that tool by the agent (PLUGIN: a call out through MCP) | How many times it was called and how each call ended (ran, failed, denied). One node per tool, in a row above the agent, at most 12 |
| **ASKED** | The agent asks for a harness session (`session_propose`), or an agent on Timmy's MCP planned one (`timmy_session_plan`) | The plan exactly as the session service reads it (engine, program, folder, mode, model route, minutes and sends), the agent's own words for why beside it, and two buttons |

**An ASKED node starts nothing.** The harness starts only when you press **Open** on that node (the Rive button). That
press is your own act: the session is opened as yours, to agents, for the plan's minutes and sends, and its receipt
says an agent asked for it. **Dismiss** answers no: nothing starts, the plan is no longer kept, and the refusal is
sealed. Either way the agent is told in the same turn (or, if nobody answers within its wait, that the plan still
waits on the board). A plan waits for a day; `timmy session pending` lists the same plans.

- Only a harness of Timmy's table can be asked for (`+` lists them), never a program by its words.
- A plan that could not start is refused at the ask and makes no node: the harness's program is not on this computer,
  or its model route needs a key that is not set (the variable is named, never a value).
- At most 8 plans wait at once in a project; an agent that asks for a ninth is told so.
- Both buttons work only from a page on the computer Timmy runs on, like every other open.
- A session opened from a plan takes the plan's place on the board. A plan's node you delete comes back while the plan
  waits (answer it with Open or Dismiss). A tool's node you delete stays off the board while the page is open.

**The arrows.** A dashed arrow says "may": agents may use that session, or the agent asked for that plan. A solid arrow
says a call was **observed**: the log lists the agent's call of that tool, or the receipt chain holds an agent's own
send into that session.

## Every node has its own log (round R24, slice 2)

Each node lists **its own lines** of the project's log (the same reading as the Logs page, read about once a second):

| Node | Its lines |
|---|---|
| The agent | Each turn's start and end (with its receipt), each tool call as one line with how it ended, each NEEDS YOU and its answer, each error |
| A session | Its receipts: opened, typed into, keys, interrupted, closed, and whether a person or an agent did it. It starts folded to its last line, under the terminal; `▸ LOG` opens it |
| A tool | Its calls: when, how each ended, and in which turn |

`all ↗` on a pane opens the whole log (the Logs page). A pane lists what the log's reading lists (the newest 300
lines of the project): a node whose lines are older says so instead of showing nothing.

## The board's own toolbar: the dock (round R24, slice 3)

The operator's order of 2026-12-09, 17:38: only Timmy's own buttons under the board, and where a generic tool repeats
(select), its own cursor, selector and drag box. The dock replaces tldraw's generic toolbar and its zoom menu on this
board. It is made with the tldraw SDK's own customization API (its `components`, `tools`, `overrides`, `overlayUtils`
and `options` props): no CSS hides any part of tldraw, and the SDK's licence notice is left alone and never covered.
The Workspace's boards are not changed by this.

| Button | Key | What it does |
|---|---|---|
| **Pick** | V | tldraw's select tool with Timmy's cursor, drag box and selection frame: pick nodes, move them, resize them. A drag on the empty board picks several, with a count beside the pointer |
| **Move** | H | Drag the board (tldraw's hand tool with Timmy's cursor) |
| **Node** | | One list (slice 4 joined slice 3's Harness and Workflow buttons): this build's harnesses that are on this computer, a shell, "another program…" (which puts `+ -- ` in the message line), and the operations this Timmy offers as workflow nodes. Choose one, then click the board. A harness or a shell is opened there as your own act, by the companion and the session service, with the same request as `+ <harness>`. Nothing starts when you choose; it starts with the click. The harnesses that are not on this computer are one greyed line that names them. "The agent may use it" is off until you tick it (it adds `agents`) |
| **Note** | N | A note where you click. Its text is yours and stays on the board (up to 2,000 characters). Text pasted onto the board becomes a note. A note goes nowhere until you Add it, Branch it or Ask with it |
| **Wire** | W | Drag from one node to another, or click each. It makes a wire of your own: dotted and grey. A wire starts nothing and opens nothing to the agent |
| **Branch** | B | Slice 4. Forks the picked notes to the hands ticked in its menu: each hand is a real terminal beside the note, started with the note as its task. Since slice 5a its menu also lists **test hands** (OpenHands or Qwen Code, on a copy of the project): for one of those Branch makes a TEST node with a plan, and nothing starts. See the next two sections |
| **Add** | G | Slice 4. Sends the picked notes into the main workflow as orders: each is one turn of the conversation, in the order added |
| **Harvest** | R | Slice 4. Copies the picked terminals' last screens to the board as notes; since slice 5a also the picked tests' results |
| **Ask** | A | Puts the picked nodes, notes and wires in the message line, one line each, then a line to write your question on. Nothing is sent until you press Enter. A note has an Ask of its own |
| **Trace** | T | Slice 4. Lights only the lineage of what is picked and dims the rest. T or Esc ends it |
| **Tidy** | | A view control. Arranges the nodes around the agent: the tools it called above it, the receipts under it, terminals to its right with workflow nodes and files under them, skills, integrations and notes to its left, and what a note grew in the columns beyond it (slice 4, below). One undo takes it back |
| **Fit** | ⇧1 | A view control. Every node in view, clear of the dock, never closer than 100 % |
| the zoom | ⇧0 | Says the zoom; a press shows the board at 100 % |

Node and Note wait for the next click: an outline shows where the node will land, Enter puts it in the
middle of the view, and Esc cancels.

**Drawn by Timmy.** The cursors (tldraw's own cursor variables, set for this board: a dart for Pick, an amber dart over
a button of the dock, a finder while a node is placed or wired, four arrows for Move, amber arrows on a grip), the drag
box (dashed, with solid corners and the count), the selection frame (corner brackets, grips and a label such as
`TERMINAL · rig` or `3 NODES`), the landing outline, and a wire while it is made. All of it is amber: amber is where
to look and act, never a verification (DESIGN.md §10 B10).

**Still tldraw's own.** What can be dragged and where (the grips' hit areas are inherited unchanged), the cursor of a
grip on a turned selection, the outline round a hovered or picked shape, the right-click menu, and undo, redo, delete,
copy, paste, align and the zoom keys.

**Taken off this board.** tldraw's draw, eraser, arrow, text, note, media, shapes, line, frame, highlight and laser
tools with their keys, the actions that start one (insert embed, insert media, the zoom tool, the shapes tool, the
tool lock), and the text shape a double click on the empty board made. A drawing an older board holds stays on it: it
can be picked, moved and deleted, and tldraw's style panel shows while it is picked. A file or a web address pasted
onto the board is still tldraw's own image or bookmark.

**The licence.** The board hands tldraw the key through its `licenseKey` prop when Timmy was started with
`TLDRAW_LICENSE_KEY` set in its environment; nothing else reads the key. The page's status line says tldraw's own
verdict, and while that verdict is not "licensed" it also says whether a key reached Timmy at all, so a missing key
is told apart from one the SDK does not accept. The key itself is never shown. The dock does not depend on the
licence: the SDK's customization API works the same with or without one.

A node taken off the board takes the page's arrows and your wires that ended at it with it (an undo brings them back
together). The page's top row no longer repeats Harness, Shell, Workflow node and Fit; Receipts stays there. The `+`
command of the message line is unchanged.

## What a note grows: Branch, Add, Harvest, Trace (round R24, slice 4)

The operator's order of 2026-12-09, 20:45: notes should fork to rig or Pydantic AI's deep agent as subagent nodes
outside the main workflow; an order can be green and be added to the workflow; "green add, brown branch … they can
look like trees … but focus on real nodes … wire it all so it all works".

A note does nothing by itself. It has three buttons, each also a tool of the dock, and each is your own act.

### Branch (brown): a hand outside the main workflow

A **hand** is a harness on this computer, or the shell. The dock's Branch menu lists them with a tick each; the choice
is remembered in this browser. Before any choice it is the first harness on this computer that takes a task.

Branch opens a real session beside the note for each ticked hand, joined to the note by a brown limb:

| The hand | What starts | Then |
|---|---|---|
| a harness with a one-task form (`rig -p`, `pydantic-deep run`, `pi -p`, `opencode run` …; `docs/sessions.md` has the table) | that form, with the note as its one task | it ends when it has answered; its screen stays in the node |
| any other harness | the harness, as `+ <harness>` opens it | the note is typed into it once its screen shows something; it stays open |
| the shell | `/bin/sh -c` with the note's first shell block, or the whole note when it has none | it ends when the command has |

The note's last line says what it grew, in words: `branched: sh ended · rig ended · qwen running`.

The note's text is handed to the program and kept nowhere by Timmy: the session's plan, record and receipts hold its
size and SHA-256 (`docs/sessions.md`). A branch's terminal is yours alone; a branch made from the dock while "The
agent may use it" is ticked in the Node menu is opened to the agent, as any terminal is. Branch starts programs, so it
works only from a page on the computer Timmy runs on.

**The shell hand runs what the note says, at once, with your own rights in the project folder.** There is no second
question. It is not `timmy md`: it reads the same fences, runs one block (`sh`, `bash`, `zsh`, `shell`, `console`, or
no language), and none of that runner's gates apply. Running a note through `timmy md` itself is not built (the note
would have to be saved as a file first).

**The shell hand does not run a harvested note.** A harvest is what a program printed, not your words, and a model's
words never start a program (the session service's own rule, `src/session/service.ts`). Copy what you want run into a
note of your own. A harness may still be given a harvested note as its task.

### Add (green): an order into the main workflow

Add sends the note to the agent as a turn of the project's conversation: the same conversation, model and receipts
as a message typed in the pane, and it is kept in the conversation like one. A green limb joins the note to the agent.

One turn runs at a time, so orders stand in a line on the board:

| The note says | What it means |
|---|---|
| `waiting for the turn that runs to end` · `waiting, 2 ahead of it` | in line (a dashed green border). **Take back** makes it a note again |
| `in the workflow: its turn is running` | it is the turn the agent is answering |
| `added: its turn was answered` · `… was stopped` · `… failed` | how its turn ended. **Add again** sends it again |
| `not added: the turn was refused, nothing was sent` | the companion refused the turn |
| `waiting: the turn before it was stopped. Add (G) sends it` (also: `failed`, `was refused`, `this page lost sight of the turn before it`) | the line stands still. It goes on by itself only after a turn that was **answered**. After any other end the next order waits for you: a model that is down, or a turn the companion is still running, would otherwise take every order in line |
| `waiting: no model is chosen for this project (/model)` | nothing can be sent yet |
| `not sent: it was still waiting when this page was closed. Add again sends it` | **held**. The page that opens next sends nothing you did not add in that visit |
| `sent as a turn; this page did not see how it ended (the conversation has it)` | **unseen**. The page was opened again, or lost its connection, while the turn ran. The companion goes on answering a turn whose page went away |

### Harvest: a terminal's last screen as a note

Harvest reads a terminal's screen (its last 200 lines) and makes a note of the last whole lines that fit a note,
under a first line that says where it is from (`From rig (its last screen):`). A dotted brown limb joins the terminal
to it. The note is yours from then on: Add it, and side work has come back into the main workflow.

### Trace: one lineage

Trace dims the board except the lineage of what is picked: what it grew from and what grew from it, along the page's
own arrows. The agent's node is where a lineage ends: it is lit when reached and never walked through, so one order
does not light every terminal the agent may use. T or Esc ends it.

### The limbs, and Tidy's tree

A limb is tldraw's own arrow, drawn at right angles (its elbow kind), in one of two colours this board adds to
tldraw's palette: brown for a branch (hand-drawn line, a dot at the terminal) and for a harvest (dotted), green for an
add (solid). Limbs are saved with the board. Each leaves and enters by the sides of its two nodes that face each
other, so it runs in the room between them.

Tidy lays out what a note grew as a tree that grows away from the agent: the notes in the column beside the agent,
the terminals they were branched to in the next column out, the notes harvested from those in the column beyond, and
so on. Between two columns is a strip that holds no node: the limbs' room. A terminal a note grew is therefore not
among the terminals to the agent's right. With no limbs the board is laid out as before.

### The colours

Green and brown here are the operator's order of 2026-12-09. DESIGN.md §10 B10 keeps green for what was verified; on
this board green also marks Add and a note that is an order. So that a colour alone never says a result, every note
says its state in words, and the three limbs differ in their line as well as their colour. The two colours are
defined once (`--tx-master-leaf`, `--tx-master-bark`).

### What this slice found and fixed on the way

- **A turn sent the instant the one before it ended was marked failed** while it was still being answered: the
  earlier turn's stream, closing, wrote its last word on whatever turn the page then had. A person cannot type that
  fast; the order line met it every time. A stream now changes only its own turn (`store.js`).
- **A program that printed and ended at once lost its output** in 4 of 40 runs. Sessions now start their program a
  twentieth of a second after the terminal exists (`docs/sessions.md`, Limits).
- **Send and Stop were pushed out of a narrow chat pane** by a long model name, where nothing could press them.

### What was and was not run

Run in a headless Chromium against the real companion, with real tmux 3.4 and `/bin/sh`, on Linux
(`tests/timmy-app-master-limbs-browser.test.ts`): Branch to the shell, to a one-task harness and to a typed-into
harness; Harvest; Add; the line (waiting, Take back, going on, standing still after a stop, held and unseen after the
page is opened again); Trace, read from the pixels of tldraw's overlay canvas. The model in those tests is a FAKE (a
script) and so are the two harnesses (`rig` and `qwen`, shell scripts). **Not run:** a real harness or a real model
through this page; `rig` at all (not installed here); macOS. One real harness was run through a session from the CLI,
once, on a test model (`docs/sessions.md`, Limits).

## A test on a copy of the project: the TEST node (round R24, slice 5a)

The operator's order of 2026-12-09, 23:01: "Make sure openhands sdk is in there too as a test node, then we can run
our signature .intent file from user prompt to test and predict and log and analyze and either test iterations or onto
production run". This is the first of three increments: the test node. The INTENT and PREDICTION cards and the
ANALYSIS are not built yet (see "What is not built" at the end of this section).

A **test** is a run of the Control Room's own engine (`src/companion/control-runs.ts`, rounds R15 and R16):
`timmy act "/agent …"` on a **copy** of the project, with OpenHands in its container (OpenHands SDK 1.21.0, the image
`timmy-openhands:1.21.0`) or Qwen Code, on a model of this computer's Ollama. The Master page adds no runner of its
own: every fact on a TEST node is an answer of `/api/control/*`, and nothing on this page starts anything the Control
Room page could not.

**The project is not changed by a test.** The run works on a copy made when you start it (without `.git`, `.timmy`
and `node_modules`), under your Timmy home. What it changed is listed on the node; each file's diff against the
project is on the Control Room page (`/api/control/runs/<id>/diff`). Nothing is written back.

### From a note to a test

1. The dock's **Branch** menu has a group, "Test on a copy of the project". It lists the Control Room's harnesses,
   each as found here or with what it needs (`docker is not on PATH here`, `qwen is not on PATH here`). A test hand is
   never ticked by itself: before any choice a Branch still goes to the first harness that takes a task, or the shell.
   Listing them asks this computer's Ollama for its models, so the page asks the Control Room only after you answered
   that Timmy may look for models on this computer (the app's own question, on the Models page). Without that answer
   the group says so, offers no test, and nothing is requested.
2. Tick a test hand and Branch a note. A **TEST** node stands beside the note, joined by a brown limb, holding the
   **plan** the Control Room made: its copy, what it may do, what was checked (for OpenHands: its worker, Docker's
   daemon, its image, the model in this computer's Ollama). **Nothing has started.** A plan that cannot be made is
   said on the node in the companion's own words, with **Plan again**.
3. The model is one this computer's Ollama lists (the node's menu; the last one used is remembered in this browser).
   Choosing another makes a new plan. A test never runs on a paid model: the Control Room refuses a route that is not
   on this computer.
4. **Start** is your approval of the plan that is shown. The run's record keeps that plan's hash
   (`approved.plan_sha256`). A plan is kept for ten minutes; an older one says so and is planned again.
5. The node follows the run: its last log lines while it runs, then **what it changed on its copy** (changed, added,
   deleted), the agent's own last words marked "not checked", the run's id and its receipt in the project's chain.
   **Stop** goes through the run's own stop path; **Recover** settles a run whose process is gone.
6. **Harvest** (on the node, or the dock's R with tests picked) brings the result back as a note: how it ended, the
   files, the agent's words. It is your note then: Add sends it into the workflow. The shell hand does not run it.

Another test of the same note is another Branch: each test keeps its own node, plan and run.

### What a TEST node says, and what it never says

| On the node | Meaning |
|---|---|
| `waits for you` (amber) | a plan is shown; nothing has started |
| `not planned` · `the plan is too old` | no plan can be started; the node says why; Plan again asks for a new one |
| `running on its copy` · `stopping` | the run is live |
| `ended: it says it completed` | the agent run ended and said it completed |
| `ended: failed` · `stopped` · `refused: nothing ran` · `interrupted` | how else it ended |
| `run not found` | the Control Room has no such run for this project |

No state of a test is green. "It says it completed" is the agent's claim about its own run; whether the change is the
wanted one is a separate fact that nothing on this node checks. That check is what the later increments are for.

### What reaches the run, and what is kept

- The note's text is the run's task (at most 2,000 characters, the size of a note). Unlike a one-task session, a
  Control Room run **keeps its task**: in the run's record under your Timmy home (`control-runs/<project>/<run>/run.json`)
  and in the TEST node on the board. The project's receipt for the run holds the task's SHA-256, not its words.
- The run is given no key of Timmy's (the Control Room removes every `*_API_KEY`, `*_TOKEN`, `*_SECRET` from its
  environment); the test of this page checks that none reached it.
- A test is planned and started only from a page on the computer Timmy runs on: the page's own buttons are off
  elsewhere. This is the page's rule; the Control Room's routes have their own (the companion's token, then the user).

### What was and was not run

Run in a headless Chromium against the real companion, on Linux (`tests/timmy-app-master-test-node-browser.test.ts`):
the test hands in the Branch menu; a plan with nothing started (no run, no copy); a second plan for another model;
Start, the run to its end, the copy changed and the project untouched, the approved plan's hash equal to the one the
node showed, the receipt; Harvest; Stop; a run gone without its end read as interrupted (nothing sealed, what it
changed not known) and Recover pressed on the node (the Control Room's own Recover, its words and its receipt on the
node); the page opened again; a page without the answer about this computer's models (no request to the Control
Room's harnesses, no test offered); Tidy. Eight of these also passed at 2× pixel density (run once from a temporary
copy, before the Recover case and the page-without-the-answer case were written).

**FAKE in that test, each labelled where it appears:** `timmy act` itself (a script that writes what an agent run
leaves where the Control Room reads it: no harness, no container and no model runs), `docker` (a script that fails if
it is ever run: the Control Room only looks for it on the PATH), OpenHands' preflight (the Control Room's own test
seam), and the model list (a scripted stand-in for Ollama).

**Not run:** OpenHands (its SDK, its image, a container), Qwen Code, any model, macOS. Where this was built the Docker
client is installed and no engine answers, and there is no Ollama. A real test needs, on your computer: a Docker
engine, the image built once (`docker build -t timmy-openhands:1.21.0 -f workers/openhands/Dockerfile workers/openhands`),
and a local model in Ollama.

### What is not built

- **INTENT and PREDICTION cards** (`name.intent`, a prediction frozen from a finished test and sealed before a
  production run), and the **ANALYSIS** of a prediction against what a production run did, with a `.receipt` file.
  The repository has no `.intent` file format in code yet; DESIGN.md names `.intent` and `.predict` cards (amber).
- Checks: a test here has no command that tells success. The other OpenHands path in Timmy, the MCP tool
  `timmy_openhands_run` (the attempts runner), runs checks in the copy and in a pristine clone; it is not on this page.
- Write-back: a test's changes stay on its copy.
- A test from a harvested note is allowed (a harness may be given one), and is planned like any other.
- Removing a TEST node does not stop its run or remove its record: the node is a view. The Control Room page lists the
  run, with Stop and its diffs.

## The lean page (round R25)

After the first real run on macOS the page was changed so that the board is the main thing on it
(docs/master-lean-and-providers-spec.md holds the criteria; tests/timmy-app-master-lean-browser.test.ts checks each).

- **The summary is one line.** PROJECT, MODEL, AGENT, SESSIONS and ENGINE, then the board's saved state, tldraw's
  state, Records and Receipts. A narrower window drops the engine and the saved state first, then the sessions, then
  the project: never a fact that needs a look (tmux not found, a board that did not save).
- **Nothing sits under the two panes.** The tools row is gone; the frame draws no footer on this page, and its records
  bar only while the records are open. Records, in the summary, opens them and says how many of this page's requests
  were not ok.
- **tldraw's state is the SDK's own word**, always whole: `tldraw: unlicensed`, `tldraw: licensed`, and so on. Pressing
  it says the SDK's whole sentence and whether Timmy had a key to give it, never the key. It asks for a look only when
  the state changes what a person sees (the SDK's watermark, an expired licence).
- **The dock keeps out of the corner the SDK draws in.** While tldraw draws its notice or its watermark in the board's
  corner, the dock leaves both corners free, so it stays centred and the notice stays whole. The page reads the corner
  from what is drawn; nothing of the SDK's is moved, covered or hidden.
- **The chat takes 32 % by default** (it was 40 %). A split you dragged is kept.
- **The board's fit rule is unchanged**: every node in view, clear of the dock, never closer than 100 %. At 1440 × 900
  the board went from 777 × 595 to 898 × 784, so a new board opens at 87 % where it opened at 65 %.

Also in this round: a tool with nothing behind it is not drawn (Chat's Attach, Files' Attach to chat and Runs' Export
receipts said "not in this build"), and the footer offers Export and Import only on the page that holds the open
Canvas.

## Who may do what

- The routes behind the page (`/api/master/*`) answer the **operator** only (the launch token's holder). A signed-in
  account of a hosted Timmy is refused in words, and its chat is not offered the session tools.
- Opening, typing into, interrupting and closing a session are taken only from a **page on the computer Timmy runs on**:
  the connection comes from this machine, the address names this machine, and no proxy or tunnel header is present.
  Anything else is refused and starts nothing. This is a check on top of the token, not instead of it.
- With the operator's token, the state and a session's screen can be **read** from wherever the companion is reachable.
- One path remains by design: a session a person opened to agents can be typed into by the agent after a NEEDS YOU is
  allowed, and a NEEDS YOU can be answered from wherever the chat is open. A session kept for people cannot be typed
  into that way.
- No key value, account id or home path is in any listing or receipt. A screen is the terminal's own text and is sent
  as the terminal has it.

## Model routes for a session

`<endpoint>:<model>` after a harness points that program at an OpenAI-compatible endpoint through its environment
(`OPENAI_BASE_URL`, `OPENAI_API_KEY`), for that session only. This round adds two endpoints to round R22's four
(ollama, openrouter, venice, huggingface):

| Endpoint | Key variable | Also needs |
|---|---|---|
| `orcarouter` | `ORCAROUTER_API_KEY` | |
| `cloudflare` (Workers AI, models written `@cf/<maker>/<model>`) | `CLOUDFLARE_API_TOKEN` | `CLOUDFLARE_ACCOUNT_ID` (an id of letters, digits, `-` and `_`; it goes only into that program's base URL) |

A missing key or account id refuses the open and names the variable. Whether a given harness honours those variables is
that program's own behaviour and was not tested here.

## Logs (round R24)

**Logs** on the menu (or `/logs` in the REPL) is the project's log, live: the newest line is last, and the page reads
about once a second while it is shown. It asks for nothing again while the store has not changed.

- **What is in it.** The same reading as the terminal Workbench's Logs tab (`src/workbench/logs-tab.ts`): the project's
  sealed receipts, its operations, its jobs' events and the store's other events. Round R24 adds the steps of a chat
  turn, which until now were said only to the page that started the turn: `chat.turn.start` (the model and where it
  runs), `chat.tool` (asked, ran, refused, failed), `chat.needs_you`, `chat.answer` (allowed once, allowed for the
  session, denied, and whether a person or nobody answered), `chat.turn.end` (with its receipt) and `chat.error`.
- **What is not in it.** The answer's text, and what a NEEDS YOU asked (it can show text about to be typed into a
  terminal). The log says that a tool waited on a person and what was decided.
- **The record behind a line.** Select a line: the context column shows where it was read from and the raw line.
- **Who may read it.** The page's user, for their own project. With an identity provider configured, a signed-in user
  reads only their own project's log, and the launch token alone is refused (401). The page only reads: it runs and
  changes nothing.
- **The receipt chain** in the band is verified in that reading (`verifyChain`); the green mark is only for that.
- **Show** narrows to chat steps, receipts, jobs or other events; **Find** to lines with those words; **Pause** stops
  the reading until **Go live**.
- A job's own events are in its own files, so they can show up to 15 seconds late. Up to 300 lines are listed; the band
  says how many older ones are not.
- **On a phone** a line is two rows of text (its time and its state, then its words, which wrap), the list still
  follows its end, and the selected line's record is under the list and is brought into view.

## The short menu (round R24)

On Master and Logs the rail is five items, each a mark over one word: **Master**, **Logs**, **Providers** (the Models &
accounts page), **Options** (Settings & options) and **Help**. It stays while a person moves among those five.
**All pages** at its foot shows every page of the app; folding the rail on one of the five brings the short menu back.
A phone's drawer keeps every page.

**Help** (Help & find) says how the two pages are used: the message line's keys on Master (`/`, `@`, `+`, Tab) and the
keys in Logs under THE KEYS, and where the log and the sessions are kept under WHERE THINGS ARE KEPT.

## Limits

- The board mirrors sessions; it is not the record. The record is the session service's files and the receipts.
- A node for a session this project no longer lists (closed more than a day ago) says so and can be removed.
- The page reads its state every three seconds. Each read lists the project's skills again (their files are read and
  hashed); the session receipts are read again only when the runs chain changed. On a project with hundreds of skills
  this is repeated work that has not been measured.
- The local-computer check cannot see a proxy that removes every header it adds. Do not put a header-stripping proxy in
  front of the companion.
- Four older browser test files of the app fail where this page was last tested (round R24, slice 3), and fail the same
  way on that slice's untouched base: `timmy-app-control-targets-browser`, `timmy-app-workflow-browser`,
  `timmy-app-agent-browser` and `timmy-app-display-nodes-browser` (the Workspace's tests, not this page's). They were not
  investigated. Round R23 recorded five such files without naming them. Slice 4 ran `timmy-app-agent-browser` again:
  its three cases fail the same way with slice 4's changes and on slice 4's untouched base. The other three were not
  run again.
- **The order line is the page's.** It moves while Master is showing. On another page of the app a waiting order
  waits until Master is shown again, and an order waiting when the page is closed is held, not sent. Keeping the line
  in the companion, so it moves with no page open, is not built.
- **A limb keeps its sides** when you drag a node across to the other side of its neighbour: it then runs round the
  node until Tidy turns it. On a tidy board an order that was harvested two columns out still crosses the nodes
  between it and the agent, and where notes in one column were resized to very different widths a limb can pass over
  the wider one.
