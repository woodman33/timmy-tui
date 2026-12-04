import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const quote = (text) => "'" + text.replaceAll("'", "'\\''") + "'";
const app = '/Applications/Cloudroom.app/Contents';
const timeout = 610_000;

async function freePorts(count) {
  const listeners = [];
  try {
    for (let i = 0; i < count; i++) {
      const server = createServer();
      await new Promise((ok, fail) =>
        server.once('error', fail).listen(0, '127.0.0.1', ok),
      );
      listeners.push(server);
    }
    return listeners.map((server) => server.address().port);
  } finally {
    await Promise.all(
      listeners.map((server) => new Promise((ok) => server.close(ok))),
    );
  }
}

async function request(command, args, env, signal, limit = 15_000) {
  try {
    const { stdout } = await execute(command, args, {
      env,
      signal,
      timeout: limit,
      maxBuffer: 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (error) {
    signal.throwIfAborted();
    const first = String(error.stderr || '')
      .trim()
      .split('\n')[0];
    const detail =
      first && !/token|secret|bearer|password|api.?key|https?:\/\//i.test(first)
        ? first.replace(/\b[\w-]{24,}\b/g, '[id]').slice(0, 180)
        : 'CLI exit ' + (error.code ?? 'unknown');
    throw new Error(args.slice(0, 2).join(' ') + ' failed. ' + detail);
  }
}

function start(command, args, env, cwd) {
  const proc = spawn(command, args, {
    env,
    cwd,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  for (const stream of [proc.stdout, proc.stderr])
    stream.on('data', (chunk) => {
      logs = (logs + chunk).slice(-12_000);
    });
  let failure;
  proc.once('error', (error) => {
    failure = error;
  });
  return {
    check() {
      if (failure)
        throw new Error(
          'Host startup failed: ' + (failure.code || failure.message),
        );
      if (proc.exitCode !== null || proc.signalCode) {
        const codes = [
          ...new Set(
            logs.match(
              /\b(?:EADDRINUSE|ECONNREFUSED|EACCES|EPERM|ENOENT|EMFILE|ENFILE|ENOSPC|EAGAIN|SQLITE_[A-Z_]+)\b/g,
            ) || [],
          ),
        ];
        throw new Error(
          'Host exited before the operation completed (' +
            [proc.signalCode || proc.exitCode, ...codes].join(', ') +
            ').',
        );
      }
    },
    async stop() {
      if (!proc.pid) return;
      const live = () => proc.exitCode === null && !proc.signalCode;
      function terminate(signal) {
        // The child was created in a new process group. Some macOS helper groups refuse signals.
        try {
          process.kill(-proc.pid, signal);
        } catch (error) {
          if (error.code !== 'ESRCH' && error.code !== 'EPERM') throw error;
          if (live())
            try {
              proc.kill(signal);
            } catch (fallback) {
              if (fallback.code !== 'ESRCH' && fallback.code !== 'EPERM')
                throw fallback;
            }
        }
      }
      if (!live()) return;
      try {
        proc.kill('SIGTERM');
      } catch {
        terminate('SIGTERM');
      }
      for (let i = 0; i < 25 && live(); i++) await sleep(100);
      if (live()) terminate('SIGKILL');
    },
  };
}

async function ready(probe, server, signal) {
  const end = Date.now() + 65_000;
  let lastError;
  do {
    signal.throwIfAborted();
    server.check();
    try {
      if (await probe()) return;
    } catch (error) {
      signal.throwIfAborted();
      lastError = error;
    }
    await sleep(300, undefined, { signal });
  } while (Date.now() < end);
  throw new Error(
    'The local host did not become ready within 65 seconds.' +
      (lastError ? ' ' + lastError.message : ''),
  );
}

// Only the kit process gets the caller's tool paths. The native host runs with a private HOME.
function operationScript(kit, args, out, scratch, store, marker) {
  const env = {
    HOME: homedir(),
    PATH: process.env.PATH || '/usr/bin:/bin',
    TMPDIR: scratch,
    TIMMY_KIT_RUNS: store,
  };
  for (const key of [
    'LANG',
    'USER',
    'XDG_CONFIG_HOME',
    'TIMMY_KIT_PYTHON',
    'TIMMY_KIT_LOCAL_MODEL',
    'TIMMY_OAPI_REPO',
    'TIMMY_SHERLOCK_BIN',
    'TIMMY_MCPC_BIN',
    'TIMMY_MCPSNOOP_BIN',
    'TIMMY_MODEL_STUDIO',
    'JAVA_HOME',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const envArgs = Object.entries(env).map(([key, value]) => key + '=' + value);
  return (
    '#!/bin/sh\nset -u\ncd ' +
    quote(process.cwd()) +
    ' || exit 1\n/usr/bin/env -i ' +
    [...envArgs, ...kit, ...args, '--json'].map(quote).join(' ') +
    ' > ' +
    quote(out) +
    ' &\n' +
    'kid=$!\ntrap \'kill -TERM "$kid" 2>/dev/null || true; wait "$kid" 2>/dev/null; exit 143\' TERM INT HUP\n' +
    'trap \'rm -f "$marker"\' EXIT\nmarker=' +
    quote(marker) +
    '\nprintf "%s %s\\n" "$$" "$kid" > "$marker"\n' +
    'wait "$kid"\nexit $?\n'
  );
}

async function stopOperation(script, marker) {
  let entry;
  try {
    entry = await readFile(marker, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const pair = /^(\d+) (\d+)\n$/.exec(entry);
  if (!pair) return;
  const [shellPid, childPid] = pair.slice(1).map(Number);
  // Validate the exact temporary wrapper and parent relation before signaling a recorded PID.
  async function isOurs() {
    try {
      const shell = await execute('/bin/ps', [
        '-p',
        String(shellPid),
        '-o',
        'command=',
      ]);
      const child = await execute('/bin/ps', [
        '-p',
        String(childPid),
        '-o',
        'ppid=',
      ]);
      return (
        shell.stdout.trim().endsWith(script) &&
        Number(child.stdout.trim()) === shellPid
      );
    } catch {
      return false;
    }
  }
  if (!(await isOurs())) return;
  try {
    process.kill(childPid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
  for (let i = 0; i < 40 && existsSync(marker); i++) await sleep(100);
  if (existsSync(marker) && (await isOurs())) {
    try {
      process.kill(childPid, 'SIGKILL');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

function workflow(script) {
  return `import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
T3.workflow("timmy-kit-local", { version: 1, payload: Schema.Struct({}) }, Effect.fn(function* () {
  return yield* T3.step("run-operation", { returns: Schema.String }, Effect.tryPromise(async () => {
    await promisify(execFile)(${JSON.stringify(script)}, [], {timeout:${timeout}, maxBuffer:1048576});
    return "completed";
  }));
}));\n`;
}

async function withT3(ctx, cli) {
  if (!cli)
    throw new Error('Install the T3 command-line launcher to use t3-local.');
  const defs = join(ctx.dir, 'workflows'),
    user = join(ctx.dir, 'userdata');
  await mkdir(defs, { mode: 0o700 });
  await mkdir(user, { mode: 0o700 });
  await writeFile(join(user, 'settings.json'), '{"workflowsEnabled":true}', {
    mode: 0o600,
  });
  await writeFile(join(defs, 'timmy-kit-local.ts'), workflow(ctx.script), {
    mode: 0o600,
  });
  const [port] = await freePorts(1);
  const env = { ...ctx.env, T3CODE_HOME: ctx.dir, T3CODE_WORKFLOWS: defs };
  const server = start(
    cli,
    [
      'serve',
      '--mode',
      'desktop',
      '--port',
      String(port),
      '--host',
      '127.0.0.1',
      '--no-browser',
      '--base-dir',
      ctx.dir,
      ctx.dir,
    ],
    env,
    ctx.dir,
  );
  const invoke = (...args) =>
    request(cli, ['workflow', ...args, '--json'], env, ctx.signal);
  try {
    // The workflow CLI can bootstrap another server if called before this one has opened its socket.
    await ready(
      async () => {
        const response = await fetch('http://127.0.0.1:' + port + '/health', {
          signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(1500)]),
          redirect: 'manual',
        });
        await response.body?.cancel();
        return existsSync(join(user, 'server-runtime.json'));
      },
      server,
      ctx.signal,
    );
    let submitted;
    await ready(
      async () => {
        submitted = await invoke(
          'start',
          'timmy-kit-local',
          '--key',
          ctx.id,
          '--input',
          '{}',
        );
        return Boolean(submitted);
      },
      server,
      ctx.signal,
    );
    const runId = submitted.run?.runId ?? submitted.run?.id;
    if (typeof runId !== 'string' || !runId)
      throw new Error('T3 did not return a workflow run ID.');
    while (true) {
      const { run } = await invoke('show', runId);
      if ((run?.runId ?? run?.id) !== runId)
        throw new Error('T3 returned a different workflow run ID.');
      if (!['running', 'waiting'].includes(run.status)) {
        return {
          nativeId: runId,
          nativeState: run.status,
          passed: run.status === 'completed',
        };
      }
      server.check();
      await sleep(350, undefined, { signal: ctx.signal });
    }
  } finally {
    try {
      await ctx.stopOperation();
    } finally {
      await server.stop();
    }
  }
}

async function withCloudroom(ctx, cli, standalone) {
  if (!cli) throw new Error('Install room-cli to use cloudroom-local.');
  const electron = join(app, 'MacOS/Cloudroom');
  const command = standalone || electron;
  if (!existsSync(command))
    throw new Error(
      'Install Cloudroom.app or the bb-app server launcher to use cloudroom-local.',
    );
  const [port, daemonPort] = await freePorts(2);
  const data = join(ctx.dir, 'data');
  await mkdir(data, { mode: 0o700 });
  const env = {
    ...ctx.env,
    ROOM_DATA_DIR: data,
    ROOM_SERVER_URL: 'http://127.0.0.1:' + port,
    ROOM_HOST_DAEMON_PORT: String(daemonPort),
    BB_TELEMETRY: 'false',
  };
  const prefix = standalone
    ? []
    : [join(app, 'Resources/app.asar/node_modules/bb-app/dist/bb-app.js')];
  const serviceEnv = standalone ? env : { ...env, ELECTRON_RUN_AS_NODE: '1' };
  const server = start(
    command,
    [
      ...prefix,
      '--data-dir',
      data,
      '--server-bind-host',
      '127.0.0.1',
      '--server-port',
      String(port),
      '--host-daemon-port',
      String(daemonPort),
    ],
    serviceEnv,
    ctx.dir,
  );
  try {
    let machine;
    await ready(
      async () => {
        const rows = await request(
          cli,
          ['machine', 'list', '--json'],
          env,
          ctx.signal,
          4_000,
        );
        // A fresh data directory has exactly one execution machine, registered by this launcher.
        if (Array.isArray(rows) && rows.length === 1) machine = rows[0].id;
        return Boolean(machine);
      },
      server,
      ctx.signal,
    );
    const term = await request(
      cli,
      [
        'terminal',
        'create',
        '--machine',
        machine,
        '--cwd',
        ctx.dir,
        '--title',
        'Timmy local operation',
        '--command',
        quote(ctx.script),
        '--json',
      ],
      env,
      ctx.signal,
    );
    if (typeof term.id !== 'string' || !term.id)
      throw new Error('Cloudroom did not return a terminal ID.');
    await request(
      cli,
      [
        'terminal',
        'wait',
        term.id,
        '--exit',
        '--from-start',
        '--timeout',
        '610',
        '--json',
      ],
      env,
      ctx.signal,
      timeout + 10_000,
    );
    const finished = await request(
      cli,
      ['terminal', 'show', term.id, '--json'],
      env,
      ctx.signal,
    );
    return {
      nativeId: term.id,
      nativeState: finished.status,
      passed: finished.exitCode === 0,
    };
  } finally {
    try {
      await ctx.stopOperation();
    } finally {
      await server.stop();
    }
  }
}

export async function runLocalHost({
  host,
  caseName,
  action,
  args,
  kit,
  t3,
  room,
  standalone,
  signal,
  progress,
}) {
  const id = randomUUID();
  const store = resolve(
    process.env.TIMMY_KIT_RUNS ||
      join(process.cwd(), '.timmy', 'private', 'agent-kit', 'runs'),
  );
  await mkdir(store, { recursive: true, mode: 0o700 });
  const receipt = join(store, id + '.json');
  // MCPC and native hosts create Unix sockets below this path. macOS limits socket names to 104 bytes.
  const base =
    process.platform === 'darwin' && tmpdir().length > 35 ? '/tmp' : tmpdir();
  const dir = await mkdtemp(join(base, 'timmy-local-host-'));
  const result = {
    id,
    verb: 'host',
    host,
    case: caseName,
    action,
    pid: process.pid,
    state: 'running',
    started: new Date().toISOString(),
    receipt,
  };
  async function save() {
    const temporary = receipt + '.tmp';
    await writeFile(temporary, JSON.stringify(result, null, 2) + '\n', {
      mode: 0o600,
    });
    await rename(temporary, receipt);
  }
  try {
    await save();
    progress?.({ id, stage: 'host' });
    signal?.throwIfAborted();
    const home = join(dir, 'home'),
      scratch = join(dir, 'tmp'),
      script = join(dir, 'operation'),
      output = join(dir, 'result.json'),
      marker = join(dir, 'operation.pid');
    await Promise.all([home, scratch].map((p) => mkdir(p, { mode: 0o700 })));
    await writeFile(
      script,
      operationScript(kit, args, output, scratch, store, marker),
      { mode: 0o700 },
    );
    const deadline = AbortSignal.timeout(timeout + 90_000);
    const effective = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const ctx = {
      id,
      dir,
      script,
      signal: effective,
      stopOperation: () => stopOperation(script, marker),
      env: {
        HOME: home,
        TMPDIR: scratch,
        PATH: process.env.PATH || '/usr/bin:/bin',
        SHELL: '/bin/sh',
        NODE_ENV: 'production',
      },
    };
    const hostRun =
      host === 't3-local'
        ? await withT3(ctx, t3)
        : await withCloudroom(ctx, room, standalone);
    result.nativeId = hostRun.nativeId;
    result.nativeState = hostRun.nativeState;
    if ((await stat(output)).size > 16 * 1024 * 1024)
      throw new Error('Kit output exceeded the host result limit.');
    const kitResult = JSON.parse(await readFile(output, 'utf8'));
    result.ok = hostRun.passed && kitResult.ok === true;
    result.state = result.ok ? 'completed' : 'failed';
    if (kitResult.id) result.kitRunId = kitResult.id;
    if (kitResult.receipt) result.kitReceipt = kitResult.receipt;
    if (Array.isArray(kitResult.tools))
      result.operations = kitResult.tools.map((item) => item.name).slice(0, 32);
    if (Array.isArray(kitResult.stages))
      result.stages = kitResult.stages
        .map(({ label, ok }) => ({ label, ok }))
        .slice(0, 16);
  } catch (error) {
    result.ok = false;
    result.state = signal?.aborted ? 'cancelled' : 'failed';
    result.detail =
      error.code === 'ENOENT'
        ? 'A required local executable or result was unavailable.'
        : String(error.message).split('\n')[0].slice(0, 240);
  } finally {
    await rm(dir, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
    result.finished = new Date().toISOString();
    await save();
  }
  return result;
}
