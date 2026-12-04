# Timmy Python agents

This uv project supplies Python 3.12 libraries for Timmy agent development.
`pydantic-deep` is Vstorm’s harness for Pydantic AI. `deepagents` is
LangChain’s harness built on LangGraph. Their factories share the name
`create_deep_agent` and live in different modules.

Run these commands from the Timmy repository root:

```sh
uv sync --project packages/python-agents --locked
uv run --project packages/python-agents --locked python packages/python-agents/test_agents.py -v
```

The tests drive a fixture tool through each harness using deterministic models.
They exercise tool dispatch and the return value without provider credentials.
For an interactive Python shell, use `uv run --project packages/python-agents --locked python`.
The environment lives at `packages/python-agents/.venv` and Git ignores it.

Keep the manifest and lockfile together when updating dependencies. Vstorm’s
harness and Pydantic AI depend on matching releases of `pydantic-ai-slim`.
Review changes to `uv.lock` and run both tool tests after an upgrade.

## Runtime boundaries

| Component | Environment |
| --- | --- |
| Timmy TUI and its Pi adapter | Node 24 and npm at the repository root. Use `npm ci` on a fresh checkout. TypeScript 7 ships a Go-built compiler and produces JavaScript for Node. |
| Python agent workers | This uv project. A host process can start a Python worker with the project interpreter or `uv run --project packages/python-agents --locked`. |
| Founder Terminal | Its own Python project in `founder-terminal/`, with its own interpreter environment and dependencies. |
| Native components | Cargo builds Rust code. A component authored in Go owns its `go.mod` and `go.sum`. Timmy’s sandbox already builds its Rust `rmux` binary in a separate Docker stage. |
| Linux workers and execution sandboxes | Docker supplies the container image and runtime interface. OrbStack can run Docker on macOS. A Python worker image can install the same locked uv dependencies inside the image. |

The Python tests run locally. Run `timmy-kit team rive` to exercise the registered
Timmy adapters, or `timmy-kit local rive` to use the configured local model.
[Timmy Agent Kit](../../workers/agent-kit/README.md)
