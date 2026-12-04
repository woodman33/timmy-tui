# Timmy contract tools

Run the ten approved tools on the same small creative catalog contract. The mock servers bind to loopback on ephemeral ports. Each check has a 60-second deadline. Its result directory contains the inputs, generated artifacts, bounded diagnostics and a JSON summary.

From this directory, with Node 24, npm, uv, Python 3 and Java 17+ available:

```sh
python3 setup.py
node index.mjs
node index.mjs oasdiff
```

Setup installs the npm lockfile, a dedicated Python 3.12 environment and digest-pinned WireMock and oasdiff binaries. Setup needs network access. The fixture checks run locally. Both macOS architectures and Linux x64/arm64 have pinned oasdiff downloads.

The host calls `runContracts({tool, outputDir, signal})`. Omit `tool` to run all ten. `contractInventory()` reports the pinned versions and whether their installation markers exist. A completed check reports `passed`, `failed` or `unavailable`. An interrupted invocation rejects with the abort reason and keeps partial files in its own temporary result directory.

The fixture detects a deleted OpenAPI operation, lints the base specification, generates a client and a Pydantic model, checks receipt examples, exercises two HTTP mock engines, emits a Pact consumer contract, and runs the official MCP server initialization scenario. The Temporal Python SDK replays a five-event local workflow history. Live Temporal service operation, comprehensive MCP conformance and real provider endpoints require independent runs.

| Tool ID | Check in the kit | Upstream repository |
| --- | --- | --- |
| `spectral` | Lint the catalog's OpenAPI description. | [Spectral](https://github.com/stoplightio/spectral) |
| `oasdiff` | Detect the removal of an operation from the contract. | [oasdiff](https://github.com/oasdiff/oasdiff) |
| `prism` | Serve the example on loopback and read its response. | [Prism](https://github.com/stoplightio/prism) |
| `openapi-generator` | Generate a TypeScript fetch client. | [OpenAPI Generator](https://github.com/OpenAPITools/openapi-generator) |
| `datamodel-code-generator` | Generate and import a Pydantic receipt model. | [datamodel-code-generator](https://github.com/koxudaxi/datamodel-code-generator) |
| `mcp-conformance` | Exercise the tool server's MCP initialization handshake. | [MCP Conformance](https://github.com/modelcontextprotocol/conformance) |
| `pact-js` | Exercise a consumer and write its verified HTTP contract. | [Pact JS](https://github.com/pact-foundation/pact-js) |
| `ajv-cli` | Accept a valid receipt and reject an invalid fixture. | [Ajv CLI](https://github.com/ajv-validator/ajv-cli) |
| `temporal-python` | Replay a recorded workflow history. | [Temporal Python SDK](https://github.com/temporalio/sdk-python) |
| `wiremock` | Replay the authored HTTP response. | [WireMock](https://github.com/wiremock/wiremock) |
