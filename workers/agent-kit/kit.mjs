#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspectCase, runPack, toolInventory } from './toolpack.mjs';
import { packetInventory, packetReport } from './packets.mjs';
import { contractInventory, runContracts } from './contracts/index.mjs';

import { caseOperations, readCaseOperation } from './native.mjs';
import { loadKitConfig } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const cases = ['rive', 'studio', 'wheel'];
const py = ['pydantic', 'pydantic-deep', 'langchain-deepagents'];
const js = ['vercel', 'openai', 'openrouter', 'orcarouter'];
const harnesses = [...py, ...js, 'pi-cloudflare'];
export const help = [
  'timmy-kit                           Run the Rive tool pack and agent team',
  'timmy kit run [rive|studio|wheel]     Run a selected case',
  'timmy-kit tui                       Open the R13 terminal with /kit',
  'timmy kit read CASE OPERATION       Call a native Rive or wheel read via MCP',
  'timmy kit inspect [case]             Discover this case’s native tools',
  'timmy kit pack [case]                Run the original Sherlock tools',
  'timmy kit local [case]               Run a Pydantic + OpenAI Agents pair with a local Ollama model',
  'timmy kit team [case]                Run the agent harnesses, two at a time',
  'timmy kit agent HARNESS [case] [model]   Run one agent (fixture by default)',
  'timmy kit contracts [tool]           Exercise the ten contract tools',
  'timmy kit packets [file] [--open]   Analyze a saved or synthetic trace and optionally open Wireshark',
  'timmy-kit hand CLIENT [args]         Open a client with its Timmy tool profile',
  'timmy-kit host t3-local|cloudroom-local [case] [action]   Use a fresh local host',
  'timmy-kit list | clients | status RUN_ID | mcp',
].join('\n');

function selectCase(value = 'rive') {
  if (!cases.includes(value))
    throw new Error('Unknown case. Choose rive, studio or wheel.');
  return value;
}
function python() {
  const configured = process.env.TIMMY_KIT_PYTHON;
  return (
    configured || join(here, '../../packages/python-agents/.venv/bin/python')
  );
}
function pythonCall(harness, job, signal, baseURL) {
  return new Promise((resolve, reject) => {
    const ctl = AbortSignal.any([signal, AbortSignal.timeout(120000)]);
    const child = spawn(python(), [join(here, 'python_worker.py'), harness], {
      signal: ctl,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: baseURL
        ? { ...process.env, TIMMY_KIT_BASE_URL: baseURL }
        : process.env,
    });
    const chunks = [];
    let length = 0;
    child.once('error', reject);
    child.stdout.on('data', (c) => {
      length += c.length;
      if (length > 131072) child.kill();
      else chunks.push(c);
    });
    child.stderr.resume();
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(job));
    child.once('close', (code) => {
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString());
        if (
          code !== 0 ||
          value.harness !== harness ||
          value.model !== job.model ||
          !Number.isInteger(value.toolCalls) ||
          value.toolCalls < 1
        )
          throw new Error(
            value.error || 'worker did not complete a catalog tool call',
          );
        resolve(value);
      } catch (e) {
        reject(new Error(harness + ' worker: ' + e.message));
      }
    });
  });
}

async function catalog(caseName, signal) {
  const inspected = await inspectCase(caseName, { signal });
  // Expose public operation identifiers. Paths, input defaults and creative data stay with Sherlock.
  const operations = inspected.tools.map((tool) => tool.name);
  const native = await readCaseOperation(caseName, operations[0], { signal });
  return { operations, native };
}
async function agent(harness, job, signal, baseURL, reasoningEffort) {
  if (!harnesses.includes(harness))
    throw new Error('Unknown agent: ' + harness);
  if (py.includes(harness)) return pythonCall(harness, job, signal, baseURL);
  if (harness === 'pi-cloudflare') {
    const { runPi } = await import('./pi-cloudflare/index.mjs');
    return runPi(job, { signal });
  }
  const { runSdk } = await import('./sdk/index.mjs');
  return runSdk(harness, job, { signal, baseURL, reasoningEffort });
}
async function team(caseName, signal) {
  const job = {
    case: caseName,
    model: 'fixture',
    catalog: await catalog(caseName, signal),
  };
  const results = [];
  // Bounded concurrency also limits the number of local browser/worker runtimes.
  for (let i = 0; i < harnesses.length; i += 2) {
    signal.throwIfAborted();
    const chunk = await Promise.all(
      harnesses.slice(i, i + 2).map(async (harness) => {
        try {
          return { ok: true, ...(await agent(harness, job, signal)) };
        } catch (e) {
          return { ok: false, harness, error: e.message };
        }
      }),
    );
    results.push(...chunk);
  }
  return { ok: results.every((row) => row.ok), results };
}

async function localPair(caseName, signal) {
  const model = process.env.TIMMY_KIT_LOCAL_MODEL;
  if (!model || model.endsWith(':cloud'))
    throw new Error(
      'Set TIMMY_KIT_LOCAL_MODEL to an installed local Ollama model with tools.',
    );
  const base = 'http://127.0.0.1:11434';
  const check = await fetch(base + '/api/show', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model }),
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if (!check.ok)
    throw new Error('Local Ollama could not find the configured model.');
  const metadata = await check.json();
  if (
    metadata.remote_model ||
    metadata.remote_host ||
    !metadata.capabilities?.includes('tools')
  )
    throw new Error(
      'The selected Ollama model must support tools and local weights.',
    );
  const operations = caseOperations[caseName];
  const results = [];
  let handoff;
  for (const [index, harness] of ['pydantic', 'openai'].entries()) {
    signal.throwIfAborted();
    try {
      const native = await readCaseOperation(
        caseName,
        operations[Math.min(index, operations.length - 1)],
        { signal },
      );
      if (native.verified === false)
        throw new Error('Native Rive verification failed.');
      const catalog = handoff
        ? { operations, native, priorAgent: handoff }
        : { operations, native };
      const value = await agent(
        harness,
        { case: caseName, model, catalog },
        signal,
        base + '/v1',
        metadata.capabilities.includes('thinking') ? 'none' : undefined,
      );
      results.push({
        ok: true,
        ...value,
        operation: native.operation,
        ...(handoff && { receivedFrom: handoff.harness }),
      });
      if (index === 0)
        handoff = {
          harness,
          operation: native.operation,
          summary: value.output,
        };
    } catch (error) {
      results.push({ ok: false, harness, error: error.message });
    }
  }
  return { ok: results.every((row) => row.ok), results };
}

export async function main(
  args = [],
  { signal = new AbortController().signal, progress = () => {} } = {},
) {
  loadKitConfig();
  const open = args[0] === 'packets' && args.includes('--open');
  if (open) args = args.filter((arg) => arg !== '--open');
  const [verb = 'list', name, caseArg, model = 'fixture'] = args;
  if (verb === 'help' || verb === '--help' || verb === '-h')
    return { ok: true, help };
  if (verb === 'list')
    return {
      ok: true,
      harnesses,
      caseOperations,
      pythonInstalled: existsSync(python()),
      originals: toolInventory(),
      contracts: contractInventory(),
      packets: await packetInventory(),
    };
  if (verb === 'clients' || verb === 'host') {
    const { clientCommand } = await import('./clients.mjs');
    return clientCommand(args, { signal, progress });
  }
  const store =
    process.env.TIMMY_KIT_RUNS ||
    join(process.cwd(), '.timmy', 'private', 'agent-kit', 'runs');
  if (verb === 'status') {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(name || ''))
      throw new Error('Expected a kit run UUID.');
    const record = JSON.parse(
      await readFile(join(store, name + '.json'), 'utf8'),
    );
    if (record.state === 'running') {
      try {
        process.kill(record.pid, 0);
      } catch (e) {
        if (e.code === 'ESRCH') return { ...record, state: 'interrupted' };
      }
    }
    return record;
  }
  if (
    ![
      'inspect',
      'read',
      'pack',
      'team',
      'local',
      'agent',
      'run',
      'contracts',
      'packets',
    ].includes(verb)
  )
    throw new Error(help);
  if (args.length > (verb === 'agent' ? 4 : verb === 'read' ? 3 : 2))
    throw new Error(help);
  if (
    verb === 'agent' &&
    (!harnesses.includes(name) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._:/+@-]{0,199}$/.test(model))
  )
    throw new Error('Invalid harness or model. See kit list.');
  const caseName = selectCase(
    verb === 'agent'
      ? caseArg
      : ['inspect', 'run', 'team', 'local', 'pack'].includes(verb)
        ? name
        : undefined,
  );
  if (verb === 'read') {
    const result = await readCaseOperation(selectCase(name), caseArg, {
      signal,
    });
    return { ok: result.verified !== false, result };
  }
  if (verb === 'inspect')
    return { ok: true, ...(await inspectCase(caseName, { signal })) };
  const id = randomUUID();
  await mkdir(store, { recursive: true, mode: 0o700 });
  const record = {
    id,
    verb,
    case: caseName,
    state: 'running',
    pid: process.pid,
    started: new Date().toISOString(),
    stages: [],
  };
  const target = join(store, id + '.json');
  async function save() {
    const tmp = target + '.tmp';
    await writeFile(tmp, JSON.stringify(record, null, 2) + '\n', {
      mode: 0o600,
    });
    await rename(tmp, target);
  }
  async function stage(label, fn) {
    signal.throwIfAborted();
    record.current = label;
    await save();
    progress({ id, stage: label });
    try {
      const value = await fn();
      const ok = value.ok ?? (value.status ? value.status === 'passed' : true);
      record.stages.push({ label, ok, result: value });
    } catch (e) {
      record.stages.push({ label, ok: false, error: e.message });
    }
    await save();
    signal.throwIfAborted();
  }
  const outputDir = join(store, id);
  await mkdir(outputDir, { mode: 0o700 });
  try {
    if (verb === 'run' || verb === 'pack')
      await stage('pack', () => runPack(caseName, { signal }));
    if (verb === 'run' || verb === 'contracts')
      await stage('contracts', () =>
        runContracts({
          signal,
          outputDir,
          tool: verb === 'contracts' ? name : undefined,
        }),
      );
    if (verb === 'run' || verb === 'packets')
      await stage('packets', () =>
        packetReport(verb === 'packets' ? name : undefined, {
          signal,
          dir: outputDir,
          open,
        }),
      );
    if (verb === 'run' || verb === 'team')
      await stage('team', () => team(caseName, signal));
    if (
      verb === 'local' ||
      (verb === 'run' && process.env.TIMMY_KIT_LOCAL_MODEL)
    )
      await stage('local', () => localPair(caseName, signal));
    if (verb === 'agent')
      await stage(name, async () =>
        agent(
          name,
          { case: caseName, model, catalog: await catalog(caseName, signal) },
          signal,
        ),
      );
    record.ok = record.stages.every((s) => s.ok);
    record.state = record.ok ? 'completed' : 'failed';
  } catch (e) {
    record.ok = false;
    record.state = signal.aborted ? 'cancelled' : 'failed';
    record.error = e.message;
  }
  delete record.current;
  record.ended = new Date().toISOString();
  await save();
  return { ...record, receipt: target };
}

export function formatResult(result) {
  if (result.help) return result.help;
  if (result.harnesses) {
    const names = (rows) =>
      rows
        .map(
          (row) =>
            (row.id ?? row.name) + (row.installed ? '' : ' (needs setup)'),
        )
        .join(', ');
    return [
      help,
      '',
      'Agent team: ' + result.harnesses.join(', '),
      'Original pack: ' + names(result.originals.tools),
      'Contract tools: ' + names(result.contracts),
      'Packet tools: ' + names(result.packets),
    ].join('\n');
  }
  if (result.stages) {
    const lines = [
      result.verb +
        ' ' +
        result.case +
        ' — ' +
        result.state +
        ' (' +
        result.id +
        ')',
    ];
    for (const row of result.stages) {
      lines.push(
        '  ' +
          row.label +
          ': ' +
          (row.ok ? 'passed' : 'failed') +
          (row.error ? ' — ' + row.error : ''),
      );
      if (row.label === 'packets' && row.result) {
        for (const step of row.result.steps) {
          let summary = '';
          if (step.name === 'ncaptool' && step.state === 'passed') {
            summary =
              ' (' +
              step.messages +
              ' UDP/ICMP records, ' +
              step.payloadBytes +
              ' payload bytes, UDP control ' +
              step.udpControl.messages +
              ' record)';
          }
          if (step.name === 'tshark' && step.frames) {
            const http = step.frames
              .flatMap((frame) => frame.split('\t').slice(3))
              .filter((field) =>
                /^(GET|POST|HEAD|PUT|DELETE|PATCH|OPTIONS|[1-5][0-9]{2})$/.test(
                  field,
                ),
              );
            summary =
              ' (' +
              step.frames.length +
              ' frames decoded' +
              (http.length ? ', HTTP ' + http.join(' → ') : '') +
              ')';
          }
          lines.push('    ' + step.name + ': ' + step.state + summary);
        }
        lines.push('    Capture: ' + row.result.capture);
      }
      for (const item of row.result?.results ?? []) {
        lines.push(
          '    ' +
            (item.id ?? item.harness) +
            ': ' +
            (item.status ?? (item.ok ? 'passed' : 'failed')) +
            (item.error ? ' — ' + item.error : ''),
        );
      }
    }
    if (result.receipt) lines.push(result.receipt);
    return lines.join('\n');
  }
  return JSON.stringify(result, null, 2);
}

export async function cli(args) {
  const abort = new AbortController();
  const cancel = () => abort.abort(new Error('Cancelled'));
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, cancel);
  try {
    if (args[0] === 'hand') {
      const { launchHand } = await import('./clients.mjs');
      return await launchHand(args.slice(1), { signal: abort.signal });
    }
    if (args[0] === 'mcp') {
      const { serve } = await import('./mcp.mjs');
      await serve();
      return 0;
    }
    const json = args.includes('--json');
    if (args[0] === 'tui') {
      const built = join(here, '../../dist/src/cli.js');
      const command =
        existsSync(built) &&
        existsSync(join(here, '../../dist/lanes/privacy/overlay.mjs'))
          ? built
          : join(here, '../../scripts/timmy-dev.mjs');
      const child = spawn(
        process.execPath,
        [command, 'repl', ...args.slice(1)],
        { stdio: 'inherit', env: process.env, signal: abort.signal },
      );
      return await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', (code, sig) => resolve(code ?? (sig ? 130 : 1)));
      });
    }
    const actions = args.filter((arg) => arg !== '--json');
    const result = await main(actions.length ? actions : ['run', 'rive'], {
      signal: abort.signal,
      progress: ({ id, stage }) =>
        process.stderr.write(id + ' ' + stage + '\n'),
    });
    await new Promise((resolve, reject) =>
      process.stdout.write(
        (json ? JSON.stringify(result) : formatResult(result)) + '\n',
        (error) => (error ? reject(error) : resolve()),
      ),
    );
    return result.ok === false ? 1 : 0;
  } catch (e) {
    process.stderr.write(e.message + '\n');
    return 1;
  } finally {
    for (const sig of ['SIGINT', 'SIGTERM'])
      process.removeListener(sig, cancel);
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  process.exitCode = await cli(process.argv.slice(2));
