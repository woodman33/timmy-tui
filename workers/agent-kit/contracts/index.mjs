import { spawn } from 'node:child_process';
import { constants, accessSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const bin = 'node_modules/.bin/';
const py = '.venv/bin/';
const tools = [
  ['spectral', 'Spectral', '6.17.1', bin + 'spectral', 'Lint the local OpenAPI contract.'],
  ['oasdiff', 'oasdiff', '1.41.0', '.bin/oasdiff', 'Detect a removed operation.'],
  ['prism', 'Prism', '5.16.0', bin + 'prism', 'Serve and read the catalog example on loopback.'],
  ['openapi-generator', 'OpenAPI Generator', '7.28.0', py + 'openapi-generator-cli', 'Generate a TypeScript fetch client.'],
  ['datamodel-code-generator', 'datamodel-code-generator', '0.107.0', py + 'datamodel-codegen', 'Generate and import a Pydantic receipt model.'],
  ['mcp-conformance', 'MCP Conformance', '0.1.16', bin + 'conformance', 'Check the local MCP initialization handshake.'],
  ['pact-js', 'Pact JS', '17.1.4', 'node_modules/@pact-foundation/pact/package.json', 'Generate a verified HTTP consumer contract.'],
  ['ajv-cli', 'Ajv CLI', '5.0.0', bin + 'ajv', 'Validate positive and negative receipt fixtures.'],
  ['temporal-python', 'Temporal Python SDK', '1.37.0', '.venv/lib/python3.12/site-packages/temporalio/__init__.py', 'Replay a completed local workflow history.'],
  ['wiremock', 'WireMock', '3.13.2', '.bin/wiremock-3.13.2.jar', 'Replay an authored HTTP response on loopback.'],
];

export function contractInventory() {
  return tools.map(([id, name, version, marker, operation]) => {
    let installed = true;
    try { accessSync(path.join(root, marker), constants.R_OK); } catch { installed = false; }
    return { id, name, version, operation, installed };
  });
}

function runCheck(id, cwd, signal) {
  signal?.throwIfAborted();
  const env = {
    PATH: process.env.PATH, HOME: cwd, TMPDIR: tmpdir(), LANG: 'en_US.UTF-8', PACT_DO_NOT_TRACK: 'true',
    NO_COLOR: '1', NO_PROXY: '127.0.0.1,localhost', OPENAPI_NPM_NAME: 'timmy-case-client',
  };
  if (process.env.JAVA_HOME) env.JAVA_HOME = process.env.JAVA_HOME;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'checks.mjs'), id], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    let timedOut = false;
    const append = data => { tail = (tail + data.toString()).slice(-16_384); };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const killGroup = () => {
      if (!child.pid) return;
      try { process.kill(-child.pid, 'SIGKILL'); } catch (err) { if (err.code !== 'ESRCH') throw err; }
    };
    const timer = setTimeout(() => { timedOut = true; killGroup(); }, 60_000);
    signal?.addEventListener('abort', killGroup, { once: true });
    process.once('exit', killGroup);
    child.once('error', reject);
    child.once('close', async code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', killGroup);
      process.removeListener('exit', killGroup);
      try {
        killGroup();
        signal?.throwIfAborted();
        await writeFile(path.join(cwd, 'tool.log'), tail, { mode: 0o600 });
        if (code === 0) {
          resolve(JSON.parse(await readFile(path.join(cwd, 'result.json'), 'utf8')));
        } else {
          resolve({ id, status: 'failed', detail: timedOut ? '60 second deadline reached' : 'Tool exited ' + code + '. See ' + id + '/tool.log' });
        }
      } catch (err) { reject(err); }
    });
  });
}

/** Run the fixed local contract pack. Each invocation retains its own private artifact directory. */
export async function runContracts({ tool, outputDir = tmpdir(), signal } = {}) {
  const inventory = contractInventory();
  const selected = tool ? inventory.filter(row => row.id === tool) : inventory;
  if (!selected.length) throw new Error('Unknown contract tool: ' + tool);
  signal?.throwIfAborted();
  await mkdir(outputDir, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(path.join(outputDir, 'timmy-contracts-'));
  const results = [];
  for (const entry of selected) {
    signal?.throwIfAborted();
    if (!entry.installed) {
      results.push({ id: entry.id, status: 'unavailable', detail: 'Install the pinned worker packages with python3 setup.py.' });
      continue;
    }
    const cwd = path.join(directory, entry.id);
    await mkdir(cwd, { mode: 0o700 });
    results.push(await runCheck(entry.id, cwd, signal));
  }
  const result = { ok: results.every(row => row.status === 'passed'), scope: 'local-contract-fixture', directory, results };
  await writeFile(path.join(directory, 'summary.json'), JSON.stringify(result, null, 2), { mode: 0o600 });
  return result;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const result = await runContracts({ tool: process.argv[2] });
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}
