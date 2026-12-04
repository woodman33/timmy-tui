// The caller chooses a registered Sherlock case. Service addresses and subprocess
// commands are supplied by the installed adapters, never by a case or a model.
import { execFile } from 'node:child_process';
import { constants, accessSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const cases = { rive: ['rive_inspect', 'rive_verify'], wheel: ['wheel_status'], studio: ['rive_inspect', 'rive_verify', 'wheel_status'] };
const required = name => {
  if (typeof name !== 'string' || !Object.hasOwn(cases, name)) throw new Error('Expected one of: studio, rive, wheel');
  return cases[name];
};

function isFile(path, executable = false) {
  try {
    if (executable) accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch { return false; }
}

function binary(name, override) {
  if (override) return isAbsolute(override) && isFile(override, true) ? override : undefined;
  return (process.env.PATH || '').split(delimiter).filter(isAbsolute)
    .map(dir => join(dir, name)).find(path => isFile(path, true));
}

function mcpcBinary() {
  const configured = binary('mcpc', process.env.TIMMY_MCPC_BIN);
  if (configured || process.env.TIMMY_MCPC_BIN) return configured;
  const cache = join(process.env.npm_config_cache || join(homedir(), '.npm'), '_npx');
  let entries;
  try { entries = readdirSync(cache).sort(); } catch { return undefined; }
  for (const entry of entries) {
    const modules = join(cache, entry, 'node_modules');
    try {
      const pkg = JSON.parse(readFileSync(join(modules, '@apify/mcpc/package.json'), 'utf8'));
      const path = join(modules, '.bin/mcpc');
      if (pkg.name === '@apify/mcpc' && pkg.version === '0.6.0' && isFile(path, true)) return path;
    } catch { /* Entries for other packages are normal. */ }
  }
}

function paths() {
  const sherlock = binary('timmy-sherlock', process.env.TIMMY_SHERLOCK_BIN);
  const integrations = sherlock && join(dirname(realpathSync(sherlock)), 'integrations');
  const oapi = process.env.TIMMY_OAPI_REPO && join(process.env.TIMMY_OAPI_REPO, 'src/tool/translator.ts');
  return {
    sherlock,
    rea: binary('rea'),
    'cli-anything': integrations && binary('cli-anything-blender', join(integrations, '.venv/bin/cli-anything-blender')),
    mcpc: mcpcBinary(),
    bindpuppet: integrations && join(integrations, 'node_modules/@mcpc-tech/cmcp/package.json'),
    'mcp-probe': binary('mcp-probe'),
    mcpsnoop: binary('mcpsnoop', process.env.TIMMY_MCPSNOOP_BIN),
    oapi: oapi && isAbsolute(oapi) ? oapi : undefined,
    apisnip: binary('apisnip'),
  };
}

export function toolInventory() {
  return { cases: Object.keys(cases), tools: Object.entries(paths()).map(([id, path]) => ({ id, installed: Boolean(path && isFile(path)) })) };
}

function environment() {
  return Object.fromEntries(['HOME', 'PATH', 'TMPDIR', 'LANG', 'USER', 'TIMMY_MODEL_STUDIO'].filter(key => process.env[key]).map(key => [key, process.env[key]]));
}

async function command(bin, args, opts = {}) {
  if (!bin) throw new Error('Tool is not installed or configured');
  const { stdout } = await execute(bin, args, {
    env: environment(), timeout: 35_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, ...opts,
  });
  return stdout;
}

function checkNames(actual, expected) {
  if (!Array.isArray(actual) || JSON.stringify([...actual].sort()) !== JSON.stringify([...expected].sort())) {
    throw new Error('Operation names differ from the registered case');
  }
}

export async function inspectCase(caseName, {signal} = {}) {
  const expected = required(caseName);
  signal?.throwIfAborted();
  const definitions = JSON.parse(await command(paths().sherlock, ['inspect', caseName], {signal}));
  checkNames(definitions.map(d => d.name), expected);
  return { case: caseName, tools: definitions.map(({name, description, inputSchema}) => ({name, description, inputSchema})) };
}

async function runSherlock(bin, caseName, signal) {
  signal.throwIfAborted();
  // Collect the ID even if cancelled during launch so the detached job can be stopped.
  const started = JSON.parse(await command(bin, ['start', caseName]));
  if (!/^\d{8}T\d{6}Z-[a-f0-9]{10}$/.test(started.runId)) throw new Error('Sherlock returned an invalid run ID');
  const folder = join(dirname(realpathSync(bin)), 'runs', started.runId);
  try {
    while (true) {
      signal.throwIfAborted();
      const state = JSON.parse(await command(bin, ['status', started.runId], {signal}));
      if (state.case !== caseName || state.runId !== started.runId) throw new Error('Unexpected Sherlock job identity');
      if (!['queued', 'running'].includes(state.status)) {
        return { folder, runId: started.runId, status: state.status, receipt: join(folder, 'receipt.json'),
          stages: (state.stages ?? []).map(({ name, status }) => ({ name, status })) };
      }
      await sleep(500, undefined, {signal});
    }
  } catch (error) {
    await command(bin, ['cancel', started.runId]);
    throw error;
  }
}

async function convertSpec(translator, specPath, expected, signal) {
  if (!isFile(translator)) return { id: 'oapi', status: 'needs_setup', setting: 'TIMMY_OAPI_REPO' };
  // Invoke only upstream's pure schema translation function. No server, network
  // fetch, extension interpreter, or API operation participates in this step.
  const script = `
    import { readFileSync } from 'node:fs';
    import { pathToFileURL } from 'node:url';
    const {openapiToAIToolSchema} = await import(pathToFileURL(process.argv[1]).href);
    const {standardTools} = await openapiToAIToolSchema(JSON.parse(readFileSync(process.argv[2], 'utf8')));
    console.log(JSON.stringify(standardTools.map(({name,method,path}) => ({name,method,path}))));
  `;
  const operations = JSON.parse(await command(process.execPath, ['--no-warnings', '--experimental-strip-types', '--input-type=module', '-e', script, translator, specPath], {signal}));
  checkNames(operations.map(op => op.name), ['about', ...expected]);
  return {id: 'oapi', status: 'passed', operations};
}

async function protocolInventory(native, folder, expected, signal) {
  if (!native.mcpc) return [
    {id: 'mcpc', status: 'needs_setup', setting: 'TIMMY_MCPC_BIN'},
    {id: 'mcpsnoop', status: native.mcpsnoop ? 'skipped' : 'needs_setup', reason: 'This check uses mcpc as its client'},
  ];
  // mcpc's daemon uses a pathname Unix socket. A nested host TMPDIR can exceed
  // even the library's fallback socket path limit (103 bytes on Darwin).
  const socketRoot = process.platform === 'win32' ? tmpdir() : '/tmp';
  const scratch = await mkdtemp(join(socketRoot, 'timmy-kit-'));
  const trace = join(scratch, 'session.jsonl');
  const target = join(folder, 'pack/server');
  const config = join(scratch, 'mcp.json');
  const server = native.mcpsnoop
    ? {command: native.mcpsnoop, args: ['--label', 'timmy-case', '--trace-file', trace, '--redact-secrets', '--', target]}
    : {command: target, args: []};
  const env = {...environment(), HOME: scratch, TMPDIR: scratch, MCPC_HOME_DIR: join(scratch, 'mcpc'), XDG_STATE_HOME: scratch, XDG_CONFIG_HOME: scratch};
  const opts = {cwd: scratch, env};
  const request = (...args) => command(native.mcpc, args, {...opts, signal});
  let opened = false;
  try {
    await writeFile(config, JSON.stringify({mcpServers: {pack: server}}), {mode: 0o600});
    try {
      await request('connect', config + ':pack', '@pack', '--json');
      opened = true;
      const listed = JSON.parse(await request('@pack', 'tools-list', '--json'));
      checkNames(listed.map(t => t.name), expected);
    } finally {
      // Only our private MCPC_HOME_DIR contains this session. Also try cleanup
      // after a partial handshake or abortion that raced the connection reply.
      try { await command(native.mcpc, ['close', '@pack'], opts); }
      catch (error) { if (opened) throw error; }
    }
    const operations = [{id: 'mcpc', status: 'passed', tools: expected}];
    if (!native.mcpsnoop) return [...operations, {id: 'mcpsnoop', status: 'needs_setup'}];
    try {
      const exported = JSON.parse(await command(native.mcpsnoop, ['export', trace, '-T', 'json'], {...opts, signal}));
      const requests = exported.session?.requests, responses = exported.session?.responses;
      if (!(requests > 0 && responses > 0)) throw new Error('No MCP request/response exchange in the local case trace');
      return [...operations, {id: 'mcpsnoop', status: 'passed', requests, responses}];
    } catch (error) {
      return [...operations, failed('mcpsnoop', error)];
    }
  } finally { await rm(scratch, {recursive: true, force: true}); }
}

function failed(id, error) {
  // Runtime exceptions may contain the full invocation or document. The local
  // pack owns those artifacts; return a bounded diagnostic to the host.
  const reason = error.code ? String(error.code) : error.message.split('\n')[0].slice(0, 160);
  return {id, status: 'failed', reason};
}

export async function runPack(caseName, options = {}) {
  const expected = required(caseName);
  const timeout = AbortSignal.timeout(12 * 60_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  signal.throwIfAborted();
  const native = paths();
  const {folder, ...sherlock} = await runSherlock(native.sherlock, caseName, signal);
  // Only paths derived from the fresh run ID under the installed Sherlock's
  // private runs directory are accepted here.
  const pack = join(folder, 'pack');
  if (!isFile(join(pack, 'contract.json'))) return {case: caseName, status: 'failed', sherlock, operations: []};
  const contract = JSON.parse(await readFile(join(pack, 'contract.json'), 'utf8'));
  if (contract.name !== caseName) throw new Error('Unexpected generated pack identity');
  checkNames(contract.tools.map(t => t.name), expected);
  const operations = await Promise.all([
    convertSpec(native.oapi, join(pack, 'openapi.json'), expected, signal).catch(err => failed('oapi', err)),
    protocolInventory(native, folder, expected, signal).catch(err => [failed('mcpc', err), failed('mcpsnoop', err)]),
  ]);
  signal.throwIfAborted();
  const checks = operations.flat();
  const status = sherlock.status !== 'passed' ? 'failed' : checks.every(c => c.status === 'passed') ? 'passed' : 'partial';
  return {case: caseName, status, sherlock, operations: checks};
}
