# Timmy TUI

A workspace for running AI agents from your terminal and your browser, with your own model keys.

- **The app** (`timmy app`): chat with an agent beside a board of what it is doing. Each terminal, tool call and
  receipt is a node you can open.
- **The terminal** (`timmy`): the same agent as a REPL, with a full-screen monitor (`timmy watch`).
- **Receipts**: what the agent ran is written down and can be checked afterwards (`timmy receipts`).

## Requirements

- Node.js 24 or later
- git
- tmux, for terminals inside the app
- Optional: [Ollama](https://ollama.com) to run models on your own computer

## Install and run

```bash
git clone https://github.com/woodman33/timmy-tui.git
cd timmy-tui
npm ci
npm run build
node dist/timmy.js app
```

`timmy app` starts a local server on `127.0.0.1` and opens the app in your browser. Press `o` in the terminal to open
it again and `q` to stop it. `node dist/timmy.js --help` lists every command.

## Add a model provider

Timmy ships with no key and no account. You bring your own, and it stays on your computer.

| Provider | How to add it |
|---|---|
| Ollama on this computer | Start Ollama. In the app, allow Timmy to look for models on this computer when it asks. |
| OpenRouter | In the app, open **Providers** and sign in with OpenRouter in your browser. Or set `OPENROUTER_API_KEY` before you start Timmy. |
| Ollama Cloud | Set `OLLAMA_API_KEY` before you start Timmy. |

A key Timmy saves for you (the OpenRouter sign-in does this) is kept in `providers.json` under your Timmy home
(`~/timmy`, or the folder `TIMMY_HOME` names), readable only by you, outside this repository. A key set in the
environment is used first. `.env.example` lists the optional variables other tools read.

Never commit a real key. `.env` is ignored by git, and this command checks the files git knows about for keys and
personal details before you push:

```bash
node dist/timmy.js privacy scan --tree . --fail-on medium
```

## The canvas

The board is built on the [tldraw SDK](https://tldraw.dev), which has its own licence: read
`companion/studio-canvas/LICENSE-tldraw.md`. That licence allows development use and asks for a licence key from tldraw
for production use. If you have a key, set `TLDRAW_LICENSE_KEY` before you start Timmy. Timmy passes it to the SDK and
never prints it. It shows the SDK's licence state on the page and never hides the SDK's own notice.

## Tests

```bash
npm test
```

The tests start real tmux sessions and drive the app in a headless Chrome or Chromium, so both must be installed
(`TIMMY_UI_CHROMIUM` names the browser if it is not in a usual place). No test calls a model: they use a stand-in.

## Licence

MIT. See [LICENSE](LICENSE). Third-party licences are in `companion/studio-canvas/licenses/`.
