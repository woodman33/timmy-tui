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
| The harness entries (opencode, hermes, pi, jcode, minds, aichat, deepagents, openhands, qwen, claude, codex, kimi, kilo, cursor, crush, rig) | **Startable by name.** None was started in this round: the page says for each whether its program is on the PATH |
| OrcaRouter and Cloudflare Workers AI as a session's model route | **Written** from each one's OpenAI-compatible endpoint. **Never contacted:** no key was set where this was tested |
| OrcaRouter or Cloudflare answering the chat itself | **Not built.** The chat answers through OpenRouter or Ollama, as before |
| Engines other than tmux (zellij, rmux, herdr-core, ACP, ACPX, Cloudroom, pi-durable) | **Named only**, as in round R22 |
| The Rive faces on the nodes | **Mounted** through the app's existing bindings. The compiled `.riv` is not in this repository, so no animation was observed in the tests |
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

The chat's agent has four more tools. Each is the session service called as an agent, so the rules are the service's:

| Tool | Does | Asks first |
|---|---|---|
| `session_list` | Lists the sessions a person opened to agents; counts the rest without listing them | No |
| `session_wait` | Waits until a screen is quiet or its program ends. Takes no pattern, so it cannot be used to ask what a screen says | No |
| `session_read` | Sends a session's screen to the model | **Yes** |
| `session_send` | Types into the session, with Enter | **Yes** (the whole text is shown) |

- The agent sees and uses **only** sessions a person opened to agents (`agents` after `+`, or
  `timmy session open --allow-agents`), for that session's minutes and up to its sends.
- There is no tool to open a session from the chat. A model's words never start a program.
- Every send, and every refusal, is sealed by the service with the size and hash of what was typed, never the text.
  The board's log node shows those receipts.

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

## Limits

- The board mirrors sessions; it is not the record. The record is the session service's files and the receipts.
- A node for a session this project no longer lists (closed more than a day ago) says so and can be removed.
- The page reads its state every three seconds. Each read lists the project's skills again (their files are read and
  hashed); the session receipts are read again only when the runs chain changed. On a project with hundreds of skills
  this is repeated work that has not been measured.
- The local-computer check cannot see a proxy that removes every header it adds. Do not put a header-stripping proxy in
  front of the companion.
- Five older browser test files of the app fail where this round was tested, on the untouched base branch too (the same
  tests). They were not investigated in this round.
