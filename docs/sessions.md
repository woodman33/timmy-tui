# Sessions

A session is one long-lived program (a harness, a shell, any CLI) that stays open between Timmy commands. Open it
once; then type into it, read its screen, wait on it, interrupt it and close it, from the CLI or from an agent on
Timmy's MCP. Every act is sealed on the receipt chain.

Timmy's run contract (`docs/agent-runtime-contract.md`) is one task per call. Fleets and swarms run many workers. None
of them kept a program open and addressable by an id; sessions are that piece. Nothing was removed to add them: the
lane monitor (`timmy watch --lanes`), `timmy fleet`, the swarm lane and the harness adapters are as they were, and the
harness table below is read from the lane table they already use.

Round R23 added to that table the programs Timmy's code-agent table (`src/code-agents`: qwen, claude, codex) and runtime
profiles (`src/runtime/profiles.ts`: kimi, kilo, cursor, crush) already name, each with where it comes from
(`timmy session harnesses`), and a page that opens and shows sessions (`docs/master-screen.md`).

Round R24, slice 4 added **one-task sessions** (`--task`, below) and one entry to the table: `pydantic-deep`, Pydantic
AI's deep agent (the `pydantic-deep` package), read from its repository. The table has 17 entries.

The contract is `src/session/session.cue`. `src/session/contract.ts` mirrors it and a test fails when they differ.

## What is built and what is only named

| Engine | State | What it is |
|---|---|---|
| `tmux` | built; exercised against real tmux 3.4 in the test suite | any program in a terminal on a tmux server of its own, one server per session |
| `zellij`, `rmux` | named only | the lane monitor already starts lanes on them; they are not behind this contract yet |
| `hc` | named only | herdr-core: durable terminals over JSON-RPC, with status as the program reports it |
| `acp` | named only | the Agent Client Protocol through its SDK: structured turns, tool calls, permission requests |
| `acpx` | named only | the same protocol through the acpx command-line client |
| `cloudroom` | named only | Timmy's Cloudroom Core adapter, a session in a sandbox |
| `pi-durable` | named only | a Pi harness on Durable Objects |

Named only means the contract has a place for it and nothing in this build starts it. `timmy session engines` says the
same.

What the tmux engine can do: send, keys, read, wait until quiet, wait for a pattern, wait for the end, interrupt, and
give a person the command to attach. What it cannot do, and does not claim: say what a program is doing (a terminal
knows only whether its screen changed and whether the program still runs), report structured events, hold an approval
from inside the program, or enforce a read-only mode (`--mode read_only` is refused on it).

## Use it

```sh
timmy session harnesses                     # what can be started by name, and whether each program is on PATH
timmy session open --harness opencode       # a harness from the table
timmy session open -- /bin/sh               # or any program, word for word, after --
timmy session ls
timmy session send  <id> "summarize the repo"
timmy session wait  <id> --quiet 2000       # until the screen stopped changing for 2 s
timmy session read  <id> --lines 60
timmy session keys  <id> Escape
timmy session interrupt <id>                # Ctrl-C
timmy session close <id>
```

`open` prints the command that attaches your own terminal to the session (`tmux -L timmy-s-<id> attach -t main`), so
you can watch or type beside an agent. A session is never on your own tmux server: each has a server of its own,
started with no configuration, and `close` ends exactly that server.

What follows `--` is the program's own argv: none of it is read as an option of Timmy's, and no shell reads it. The
same holds for text after `--` in `send`.

`On PATH` in `timmy session harnesses` means the program was found. It does not mean it works: that command starts
nothing.

## One task, then it ends (round R24, slice 4)

```sh
timmy session open --harness rig --task "fix the failing test"                 # rig -p "fix the failing test"
timmy session open --task 'npm test 2>&1 | tail -5' -- /bin/sh -c '{task}'       # any program that holds {task} once
timmy session wait <id> --exit                                                   # until it has ended
timmy session read <id>                                                          # what it printed
```

`--task` starts a program with one task and lets it end, instead of opening it to be typed into. With `--harness`, the
harness's own one-task form is used; `timmy session harnesses` shows it for each:

| Harness | One-task form | Where the form is from |
|---|---|---|
| `opencode` | `opencode run {task}` | the lane table |
| `hermes` | `hermes -z {task}` | the lane table |
| `pi` | `pi -p {task}` | the lane table |
| `jcode` | `jcode run {task}` | the lane table |
| `aichat` | `aichat {task}` | the lane table |
| `deepagents` | `deepagents-code {task}` | the lane table |
| `rig` | `rig -p {task}` | its repository's README |
| `pydantic-deep` | `pydantic-deep run {task}` | its own `--help` (version 0.4.2) |
| `minds`, `openhands`, `qwen`, `claude`, `codex`, `kimi`, `kilo`, `cursor`, `crush` | none in Timmy's tables | `--task` is refused for these, with the words to open it and type the task in |

A harness with no form here may well have one of its own. It is not in the table because nobody read its
documentation for this build; adding it is one line in `src/session/harnesses.ts`.

After `--`, the program's own words must hold the word `{task}` exactly once, and not as the first word: that is where
the task goes. No shell reads the task: it is one word of the program's argv, whatever it holds. (With
`/bin/sh -c '{task}'` the shell you named runs it, which is the point of that form.)

**What is kept.** The task's text is handed to the program when it starts and written nowhere by Timmy: the plan, the
session's record and the receipts hold the form with the word `{task}` in it, the task's size, and its SHA-256. The
program's screen shows whatever the program prints, and a harness may keep its own files (see Limits).

**Who may give one.** A person. A caller on Timmy's MCP (an agent) that asks for a session with a task is refused: an
agent asks for a session with no task, and types into it once a person has opened it to agents. A task is at most
4,000 characters.

## From an agent (Timmy's MCP)

`timmy mcp serve` offers the same verbs as tools: `timmy_session_engines`, `_harnesses`, `_endpoints`, `_plan`,
`_open`, `_send`, `_keys`, `_read`, `_wait`, `_interrupt`, `_list`, `_show`, `_close`. A tool's arguments are turned
into the CLI's argv, so one parser and one runner check both.

A caller on Timmy's MCP is an agent, and an agent opens a session only with a person's approval of that exact plan:

1. The agent calls `timmy_session_plan`. Nothing starts. It gets the plan and its hash.
2. A person reads it: `timmy session pending` shows the whole argv (every hidden character written out), the folder,
   the route, the minutes and the sends. A plan waits a day.
3. The person approves it: `timmy approve <plan hash>`, in the folder the server runs in. The token that prints is for
   that one plan, one use, five minutes.
4. The agent calls `timmy_session_open` with the same arguments and the token.

Anything else is refused with exit code 20 and sealed as denied: no token, a token for another plan, a used token.

A plan is kept in the project it names (`timmy session pending --project <folder>` when a tool was given `project`);
an approval is always minted in the folder the server runs in.

## From the chat's agent: it asks, a person opens (round R24, slice 2)

The chat's agent has `session_propose` (`src/agent/session-tools.ts`). It asks for a harness session and starts
nothing:

1. The agent calls `session_propose` with a harness of Timmy's table, and optionally a model route, minutes, sends and
   one line of why. The service checks the plan as an open would (the engine, the route's key, the program on this
   machine) and keeps it, exactly as `timmy_session_plan` does. A plan that could not start is refused there.
2. The plan is a node on the Master page's board (`docs/master-screen.md`), and `timmy session pending` lists it.
3. A person presses **Open** on the node. The plan is made again from what was kept and must come to the same hash;
   then it is opened as the **person's** own session, to agents, for the plan's minutes and sends. The open's receipt
   is the person's, and records that an agent asked for it. Or the person presses **Dismiss**: the plan is forgotten,
   and the refusal is sealed as denied.
4. The tool waits up to 120 seconds for that and answers opened (with the session's id), dismissed, or still waiting.

The tool has no code path that starts a program. An agent cannot open or dismiss a plan, its own included
(`openPlan` and `dismissPlan` refuse an agent with exit code 20). At most 8 plans wait at once in a project.

## Who may do what

- A person at the CLI opens and uses sessions freely. `--allow-agents` at open lets agents use that session too.
- An agent uses only sessions that are open to agents: its own approved ones, and a person's shared ones. A session a
  person opened for themselves is listed to an agent, and cannot be read, typed into, interrupted or closed by it.
- `--ttl <minutes>` and `--max-sends <n>` bound an agent's typing (send and keys). After them an agent can still read,
  interrupt and close; a person is not bound by either. Nothing closes a session by itself: the limits stop an agent
  typing, they do not stop the program.

## Model routes

`--route <endpoint>:<model>` points a session's program at a model. Every endpoint speaks the OpenAI chat API:

| Endpoint | Base URL | Key variable |
|---|---|---|
| `ollama` | `http://127.0.0.1:11434/v1` | none |
| `openrouter` | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` |
| `venice` | `https://api.venice.ai/api/v1` | `VENICE_API_KEY` |
| `huggingface` | `https://router.huggingface.co/v1` | `HF_TOKEN` |
| `orcarouter` (round R23) | `https://api.orcarouter.ai/v1` | `ORCAROUTER_API_KEY` |
| `cloudflare` (round R23; Workers AI) | `https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1` | `CLOUDFLARE_API_TOKEN` |

`cloudflare` also needs `CLOUDFLARE_ACCOUNT_ID` (letters, digits, `-` and `_`): it is put into that program's base URL only,
and no listing or receipt holds it. Without it, or without the token, the open is refused and names the variable. The two
round R23 endpoints were written from each service's published OpenAI-compatible address and were never contacted.

A route sets `OPENAI_BASE_URL`, `OPENAI_API_BASE`, `OPENAI_MODEL` and `OPENAI_API_KEY` in the program's environment
(the key copied from the endpoint's own variable), plus `TIMMY_SESSION_ENDPOINT` and `TIMMY_SESSION_MODEL`. Whether a
program reads those variables is its own behavior: no harness has been exercised with a route yet, and a harness's own
way of choosing a model (`src/harness/policy.ts`) is unchanged. `TIMMY_SESSION_ENDPOINT_<ID>_URL` points an endpoint
somewhere else, for example an Ollama on another machine.

The model id is whatever the endpoint knows; Timmy keeps no list. That includes a model pulled into Ollama by its
Hugging Face name (`ollama pull hf.co/<user>/<repository>`), and models tuned to refuse nothing. Timmy's gates do not
rest on a model refusing: the approval, the limits and the receipts are the same for every model. A model that
refuses nothing will not refuse a destructive instruction either, so give such a session a narrow folder and a short
plan.

A key travels only in the program's environment. It is not in argv, in a file Timmy writes, in a receipt, or in
anything printed; a receipt holds the names of the variables that were set. The receipt keeps the harness and the
model apart: the program in its facts, the model in `model_requested`.

## What is sealed

Open, send, keys, interrupt and close each seal one receipt on `runs` (kind `session`), and so does every refusal.
A send's receipt holds the size and SHA-256 of the text, never the text. An open's receipt holds the program's name
and the SHA-256 of its argv, never the argv; for a one-task session the argv hashed is the form with the word `{task}`
in it, and the receipt adds the task's own size and SHA-256 (`task_chars`, `task_sha256`), never the task. Reads and
waits seal nothing. A close holds the SHA-256 of the last screen and the program's exit status.

Session records are in `<project>/.timmy/sessions/<id>.json` (mode 0600); plans waiting for approval are in
`<project>/.timmy/sessions/plans/`.

## Limits, as measured

- **Quiet is not done.** `wait --quiet` returns when the screen stopped changing. A program that is thinking without
  printing looks the same as one that finished. Prefer `--match` on a prompt you know.
- **Reading.** A long line the terminal wrapped is read as one line. Spaces at a line's end and empty rows below the
  last line are not kept, so match a prompt as `ready>$`, not `ready> $`. After a program ends, tmux writes a closing
  line of its own on the bottom row; it is not part of what is read.
- **A program that ends at once could lose its output; it is now started a moment late.** tmux can close a terminal
  before reading what the program printed in its last instant. Round R22 saw it with a program that was not there
  (an empty screen in 2 of 3 runs), so such a program is refused before anything starts. Round R24, slice 4 met it
  again with one-task sessions: `/bin/sh -c 'echo …'` left an empty screen for good in 4 of 40 runs, with the exit
  status right. Every session's program is now started through a fixed line that waits a twentieth of a second and
  then becomes the program (`/bin/sh -c 'sleep 0.05; exec "$@"'`): the program is still the terminal's own process,
  with its own status and signals, and its words reach it unread by any shell. Measured with tmux 3.4 on Linux: no
  output lost in 60 runs of the engine, and none in 80 through the session service. Not measured on macOS. It costs
  every session that twentieth of a second.
- **Exit status.** tmux 3.4 on Linux, in a build that links libutempter, can miss its child's end: the pane is dead
  and the status never arrives (21 of 80 runs in the sandbox). The engine then signals that session's own tmux server
  to look again, which recovered the status in all 21. When a status still does not come, it is reported as unknown,
  never guessed. A program ended by a signal has no status.
- **Typing.** Text may hold no control characters except newline and tab (use `keys` for those) and is at most 16 KB.
  Several lines go in as one paste.
- **Closing.** tmux 3.4 leaves an ended server's socket file in its socket folder. `close` removes the session's own
  (a socket, named for the session, that no server answers on) and nothing else.
- **A one-task program writes where it runs.** The folder is the project (mode `write`). The one real harness run
  below left its own `.pydantic-deep/` and `.deep/` in the project folder and `.pydantic-deep` in the home folder; on
  the test model it also wrote a file named `a`, because that model calls each tool with placeholder arguments.
- **What was exercised.** The engine and the whole path (MCP over stdio, `timmy approve`, the CLI, receipts) ran
  against real tmux 3.4 on Linux with `/bin/sh` programs, one-task sessions included (`tests/session-task.test.ts`).
  **One real harness was started through a session, once, by hand** (2026-12-09, not part of the test suite):
  `pydantic-deep` 0.4.2 with `timmy session open --harness pydantic-deep --task "<40 characters>"` in a scratch
  project. It ran on pydantic-ai's built-in **test model**: a wrapper script named `pydantic-deep` on the PATH added
  `--model test --no-web-search --no-web-fetch --no-subagents --no-memory --no-browser --no-liteparse --timeout 60`,
  so no model was asked and nothing left the machine. It ended with status 0 after about 1.7 s; its screen held two
  warnings of its own and the test model's canned output. Timmy's files held the task's size and SHA-256 and not its
  words. That run shows the one-task path starts and ends a real harness program; it shows nothing about the quality
  of its answers. No other harness and no real model was started through a session, `rig` is not installed here (it
  needs Rust 1.97.1; this sandbox has 1.97.0), and nothing was run on macOS.
