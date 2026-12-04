# Timmy Agent Kit

Run `timmy-kit` in a project to exercise the Rive case from end to end. The terminal prints each stage and the path to its JSON receipt. Run `timmy-kit tui` for the R13 terminal, then type `/kit`. Long operations get a Timmy job ID for `/jobs ID` and `/stop ID`. The kit UUID identifies the saved run across sessions.

| Command | What it runs |
| --- | --- |
| `timmy-kit list` | Show the registered harnesses and installed tool dependencies. |
| `timmy-kit inspect rive` | Discover the Rive operations through the installed Sherlock checkout. |
| `timmy-kit read rive rive_verify` | Invoke Model Studio's MCP server on its sample Rive asset. |
| `timmy-kit pack rive` | Run Sherlock's source analysis, CLI, MCP and HTTP parity checks. |
| `timmy-kit contracts` | Run all ten approved API, MCP and workflow contract checks. A tool ID selects one. |
| `timmy-kit packets` | Build a synthetic MCP-over-HTTP capture and process it with the packet tools. |
| `timmy-kit packets --open` | Analyze the sample and open its generated capture in Wireshark. Add a filename to open your trace. |
| `timmy-kit packets ./example.pcapng` | Analyze a supplied capture and retain the new files in a per-run directory. |
| `timmy-kit team rive` | Run the eight SDK harnesses with scripted models, two at a time. |
| `timmy-kit agent openai rive` | Run one SDK harness. Supply a fourth argument to select a configured model. |
| `timmy-kit local rive` | Run Pydantic AI and OpenAI Agents against an installed, tool-capable Ollama model. |
| `timmy-kit hand CLIENT` | Open a private Pi, OpenCode, Hermes, Qwen or Kimi client with the kit available. |
| `timmy-kit clients` | Write private profiles and print each client's launcher or cockpit instructions. |
| `timmy-kit status UUID` | Read a saved run from the same project. |

Add `--json` to a CLI command for machine output. Receipts and generated fixtures live under `.timmy/private/agent-kit/runs` in the calling project. The full run includes the local model pair when `localModel` is configured. On Rive, Pydantic reads the inspection catalog. OpenAI Agents receives its summary as data alongside a fresh native verification result. Each worker retains its own tool count and model output in the receipt. See [the ten contract checks](contracts/README.md) for the mock, code generation, protocol and replay exercises. Supported cases are `rive`, `studio` and `wheel`. The wheel operations depend on the local Model Studio dashboard.

## Tools and agents

Sherlock runs Reverse Engineer Anything, CLI-Anything, bindPuppet, MCP Probe and ApiSnip. The pack also uses mcpc, MCP Snoop and the OAPI translator against the same registered case. For stdio MCP traffic, use the MCP Snoop stage. For an HTTP trace, open the `capture` path from `timmy-kit packets --json` (in the packets stage result) in Wireshark.

| Saved-trace tool | Operation in this kit |
| --- | --- |
| Wireshark | Open the capture interactively. Timmy returns the file path. |
| TShark | Decode frame and protocol information. |
| sharkd | Query the file through JSON-RPC. |
| tcpdump | Cross-check frame decoding independently. |
| capinfos | Count packets, read capture size and identify the file format. |
| DNS-OARC NCAP (ncaptool) | Count supported datagrams in a saved trace. The native library skips TCP, including the sample HTTP exchange. |
| editcap, mergecap and reordercap | Extract a frame range, combine traces and sort frames by time. |
| text2pcap | Construct a reproducible HTTP request and response fixture. |

Packet tools run against a file. macOS supplies libpcap. DNS-OARC NCAP reads IP records from the saved trace. Npcap is the Windows capture driver. [Wireshark tools](https://www.wireshark.org/docs/man-pages/) · [DNS-OARC NCAP](https://www.dns-oarc.net/tools/ncap) · [Npcap](https://npcap.com/)

The SDK harnesses are Pydantic AI, Vstorm Pydantic Deep, LangChain Deep Agents, Vercel AI SDK, OpenAI Agents SDK, OpenRouter Agent SDK, an OpenAI-compatible OrcaRouter route and Pi Durable on local Cloudflare workerd. Workers receive the public operation catalog and selected native fields. Use `TIMMY_KIT_BASE_URL` for a compatible local provider or `TIMMY_KIT_ORCAROUTER_BASE_URL` for the OrcaRouter-compatible route. The Pi Durable adapter runs its fixture model through a SQLite-backed Durable Object. The native Pi client uses an installed extension.

## Client and host integration

MCP clients can start `timmy-kit mcp` over stdio. The patched Timmy MCP host also publishes `timmy_kit_list`, `timmy_kit_inspect`, `timmy_kit_read`, `timmy_kit_run` and `timmy_kit_status`. For a long MCP run, call `timmy_kit_run` with `{"action":"run","case":"rive","delivery":"job"}`, then poll `timmy_kit_status` with the returned ID. Include `"host":"t3-local"` or `"host":"cloudroom-local"` to select the host for that job. To cancel, call `timmy_kit_run` with `{"action":"cancel","id":"…"}` on the same connection. Closing that server cancels its active work and preserves the receipt. Registry ID `openrouter-agents` selects the OpenRouter worker. Jcode uses the cockpit profile. Pi, OpenCode, Hermes, Qwen and Kimi use their private launchers. Minds receives an operator-selected case summary. Run `timmy-kit clients --json` for the exact profile locations and supported checks.

Run `timmy-kit host t3-local rive run` or `timmy-kit host cloudroom-local rive run` to run the full pack on a fresh local host. Timmy starts the native application server, waits for its workflow or terminal, saves the receipt in the project and closes that server. Use `inspect` in place of `run` for a quick catalog check.

Run `timmy-kit host herdr PANE rive inspect` inside the selected Herdr session. It creates a new pane. Run `timmy-kit host t3 rive inspect` on a T3 server with Workflows enabled, or `timmy-kit host cloudroom ENV rive inspect` with a connected Cloudroom environment that has the kit installed. For a selected Cloudroom machine, use `timmy-kit host cloudroom-machine MACHINE rive inspect --cwd /absolute/project`. The host response records submission. The kit receipt in the target project records completion. These same host operations can run as jobs in the terminal with `/kit host …`.

## Reproduce the installation

Use Node 24 and npm for the host, uv and Python 3.12 for Python agents, and a JDK 17 or later for the contract tools. In this checkout run the following commands.

```sh
npm ci --include=dev
npm ci --prefix workers/agent-kit/sdk
npm ci --prefix workers/agent-kit/pi-cloudflare
python3 workers/agent-kit/contracts/setup.py
# On macOS with the Xcode command-line tools
sh workers/agent-kit/install-ncap.sh
npm run build
```

Use the shared `packages/python-agents` project from the Timmy checkout with the Python agent lockfile. From that checkout, run `uv sync --project packages/python-agents --locked`. When using a separate worktree, set `TIMMY_KIT_PYTHON` to that environment's absolute Python executable path. Configure the existing Sherlock installation and the OAPI source checkout. The packet stage also requires the Wireshark CLI distribution and tcpdump on PATH.

For persistent settings, create `~/.config/timmy/agent-kit.json` with the keys `python`, `sherlock`, `oapiRepo` (absolute paths) and optionally `localModel` (an installed Ollama model name). Environment variables take precedence. In a source checkout the equivalent entry point is `npm run --silent timmy -- kit`.
