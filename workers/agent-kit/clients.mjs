import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import { constants as osConstants, homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';

const execute = promisify(execFile);
const kit = fileURLToPath(new URL('kit.mjs', import.meta.url));
const cases = ['rive', 'studio', 'wheel'];
const list = ['jcode', 'pi', 'opencode', 'hermes', 'qwen', 'kimi', 'minds'];
const launcher = join(homedir(), '.local', 'bin', 'timmy-kit');
const viaInstalled = existsSync(launcher);
const kitBin = viaInstalled ? launcher : 'node';
const prefix = viaInstalled ? [] : [kit];
const server = { command: kitBin, args: [...prefix, 'mcp'] };
const actions = ['inspect', 'run', 'pack', 'team', 'contracts', 'packets'];
const kitArgs = (action, caseName) =>
  ['contracts', 'packets'].includes(action) ? [action] : [action, caseName];
const json = (obj) => JSON.stringify(obj, null, 2) + '\n';
const shell = (text) => "'" + text.replaceAll("'", "'\\''") + "'";
const source = (program) => '#!/bin/sh\nset -eu\n' + program + '\n';

async function privateDir(dir) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const info = await lstat(dir);
  if (!info.isDirectory() || info.mode & 0o077)
    throw new Error('Choose a private directory (mode 0700): ' + dir);
}

async function ownFile(file, content, mode = 0o600, ignoreQwenVersion = false) {
  try {
    await writeFile(file, content, { flag: 'wx', mode });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const info = await lstat(file);
    if (info.isFile() && !(info.mode & 0o077)) {
      const existing = await readFile(file, 'utf8');
      if (existing === content) return;
      if (file.endsWith('.json')) {
        try {
          const saved = JSON.parse(existing);
          if (ignoreQwenVersion && Number.isInteger(saved.$version))
            delete saved.$version;
          if (isDeepStrictEqual(saved, JSON.parse(content))) return;
        } catch {
          /* Preserve malformed or customized files. */
        }
      }
    }
    throw new Error(
      'Existing file differs; choose a fresh profile directory: ' + file,
    );
  }
}

async function findBin(name) {
  for (const part of (process.env.PATH || '')
    .split(delimiter)
    .filter(Boolean)) {
    const candidate = join(part, name);
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      /* Continue PATH lookup. */
    }
  }
  return null;
}

function piExtension() {
  return `import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile);
export default function register(pi) {
  pi.registerTool({
    name: 'read_case_catalog', label: 'Inspect Timmy case',
    description: 'Get the approved native operations for one local creative case.',
    parameters: { type: 'object', properties: { case: { type: 'string', enum: ['studio','rive','wheel'] } }, required: ['case'], additionalProperties: false },
    async execute(_id, args, signal) {
      if (!['studio','rive','wheel'].includes(args.case)) throw new Error('Unknown creative case.');
      const { stdout } = await exec(${JSON.stringify(kitBin)}, [...${JSON.stringify(prefix)}, 'inspect', args.case, '--json'], { signal, timeout: 30000, maxBuffer: 1048576 });
      return { content: [{ type: 'text', text: stdout.trim() }], details: {} };
    },
  });
  pi.registerTool({
    name: 'run_case_tools', label: 'Run Timmy tools', description: 'Run one named local tool pack or the fixture agent team.',
    parameters: { type: 'object', properties: { case: { type: 'string', enum: ['rive','studio','wheel'] }, action: { type: 'string', enum: ['run','pack','team','contracts','packets'] } }, required: ['case','action'], additionalProperties: false },
    async execute(_id, args, signal) {
      if (!['studio','rive','wheel'].includes(args.case) || !['run','pack','team','contracts','packets'].includes(args.action)) throw new Error('Unknown kit operation.');
      const argsv = ['contracts','packets'].includes(args.action) ? [args.action] : [args.action,args.case];
      const { stdout } = await exec(${JSON.stringify(kitBin)}, [...${JSON.stringify(prefix)},...argsv,'--json'], { signal, timeout: 600000, maxBuffer: 4194304 });
      const result = JSON.parse(stdout);
      return { content: [{ type: 'text', text: JSON.stringify({id:result.id,state:result.state,receipt:result.receipt}) }], details: {} };
    },
  });
}
`;
}

function mindsHandoff() {
  return `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
const [mode,...rest]=process.argv.slice(2);
const sending=mode==='send';
if (!(sending || mode==='preview') || rest.length !== (sending ? 3 : 2)) throw new Error('Use preview ACTION CASE or send CONVERSATION_ALIAS ACTION CASE');
const [action,caseName]=rest.slice(-2);
if (!${JSON.stringify(actions)}.includes(action) || !${JSON.stringify(cases)}.includes(caseName)) throw new Error('Unknown kit operation.');
if (sending && !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,120}$/.test(rest[0])) throw new Error('Invalid conversation alias.');
const args=['contracts','packets'].includes(action)?[action]:[action,caseName];
const child=spawnSync(${JSON.stringify(kitBin)},[...${JSON.stringify(prefix)},...args,'--json'],{encoding:'utf8',timeout:600000,maxBuffer:4194304});
if(child.status!==0) throw new Error('Kit operation failed.');
const result=JSON.parse(child.stdout);
if(!result.ok) throw new Error('Kit operation did not complete.');
const message=JSON.stringify({source:'timmy-kit',action,case:caseName,state:result.state||'completed',id:result.id,tools:result.tools?.map(item=>item.name)});
if(sending) {
  const delivered=spawnSync('minds',['send',rest[0],'-'],{input:message,encoding:'utf8',timeout:35000});
  if(delivered.status!==0) throw new Error('Minds send failed.');
  console.log(JSON.stringify({ok:true,state:'sent',alias:rest[0]}));
} else console.log(message);
`;
}

async function clientProfiles(base, ids = list) {
  const directory = join(
    resolve(
      base ||
        join(homedir(), '.local', 'share', 'timmy', 'agent-kit', 'clients'),
    ),
    'v2',
  );
  await privateDir(directory);
  const profiles = [];
  for (const id of ids) {
    const dir = join(directory, id);
    await privateDir(dir);
    let mode = 'native MCP';
    let file;
    let launch;
    let check;
    const inDir = 'cd ' + shell(dir) + '\n';
    const stdio = json({ mcpServers: { timmykit: server } });
    switch (id) {
      case 'jcode':
        mode = 'cockpit-only MCP';
        file = 'mcp.json';
        await ownFile(
          join(dir, file),
          json({
            servers: { timmykit: { ...server, type: 'stdio', env: {} } },
          }),
        );
        break;
      case 'pi':
        mode = 'native Pi tool';
        file = 'timmy-kit.mjs';
        await ownFile(join(dir, file), piExtension());
        launch =
          'export PI_CODING_AGENT_DIR=' +
          shell(dir) +
          '\nexec pi -ne -e ' +
          shell(join(dir, file)) +
          ' --no-session --tools read_case_catalog,run_case_tools "$@"';
        break;
      case 'opencode':
        file = 'opencode.json';
        await ownFile(
          join(dir, file),
          json({
            $schema: 'https://opencode.ai/config.json',
            mcp: {
              timmykit: {
                type: 'local',
                enabled: true,
                command: [server.command, ...server.args],
              },
            },
          }),
        );
        launch =
          ['CONFIG', 'DATA', 'STATE', 'CACHE']
            .map(
              (name) =>
                'export XDG_' +
                name +
                '_HOME=' +
                shell(join(dir, name.toLowerCase())),
            )
            .join('\n') +
          '\nexport OPENCODE_CONFIG_DIR=' +
          shell(dir) +
          ' OPENCODE_DISABLE_AUTOUPDATE=1 OPENCODE_DISABLE_CLAUDE_CODE=1 OPENCODE_DISABLE_EXTERNAL_SKILLS=1\nexec opencode "$@"';
        check = ['mcp', 'list'];
        break;
      case 'hermes':
        file = 'config.yaml';
        await ownFile(
          join(dir, file),
          'mcp_servers:\n  timmykit:\n    enabled: true\n    command: ' +
            JSON.stringify(server.command) +
            '\n    args: ' +
            JSON.stringify(server.args) +
            '\n',
        );
        launch = 'export HERMES_HOME=' + shell(dir) + '\nexec hermes "$@"';
        check = ['mcp', 'test', 'timmykit'];
        break;
      case 'qwen':
        file = 'settings.json';
        await ownFile(join(dir, file), stdio, 0o600, true);
        launch = 'export QWEN_HOME=' + shell(dir) + '\nexec qwen "$@"';
        check = ['mcp', 'list'];
        break;
      case 'kimi':
        file = 'mcp.json';
        await ownFile(join(dir, file), stdio);
        launch = 'export KIMI_CODE_HOME=' + shell(dir) + '\nexec kimi "$@"';
        check = ['doctor'];
        break;
      case 'minds':
        mode = 'local context handoff';
        file = 'catalog';
        await ownFile(
          join(dir, file),
          source(
            inDir +
              'exec ' +
              [kitBin, ...prefix].map(shell).join(' ') +
              ' inspect "${1:-rive}" --json',
          ),
          0o700,
        );
        await ownFile(join(dir, 'handoff.mjs'), mindsHandoff(), 0o700);
        break;
    }
    const launcherName =
      { qwen: 'launch-with-settings', opencode: 'launch-isolated' }[id] ||
      'launch';
    const launcher = launch && join(dir, launcherName);
    if (launcher) await ownFile(launcher, source(inDir + launch), 0o700);
    profiles.push({
      id,
      binary: await findBin(id),
      interface: mode,
      profile: join(dir, file),
      model: 'not exercised',
      ...(launcher ? { launcher } : {}),
      ...(check ? { check: [launcher, ...check] } : {}),
      ...(id === 'jcode'
        ? {
            cockpitEnv: { JCODE_HOME: dir },
            instruction:
              'Give this JCODE_HOME to the Jcode hand when starting its Timmy cockpit.',
          }
        : {}),
      ...(id === 'minds'
        ? {
            handoff: join(dir, 'handoff.mjs'),
            instruction:
              'Use handoff.mjs preview ACTION CASE for local output, or handoff.mjs send CONVERSATION_ALIAS ACTION CASE to deliver the summary to a chosen Minds conversation.',
          }
        : {}),
    });
  }
  return { ok: true, directory, profiles };
}

function checkCase(value = 'rive') {
  if (!cases.includes(value)) throw new Error('Choose rive, studio or wheel.');
  return value;
}
const validId = (value) =>
  typeof value === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,120}$/.test(value);

async function call(binary, args, signal, timeout = 35000) {
  const { stdout } = await execute(binary, args, {
    signal,
    timeout,
    maxBuffer: 2_000_000,
  });
  return stdout.trim() ? JSON.parse(stdout) : {};
}

function t3Workflow() {
  return `import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute = promisify(execFile);
T3.workflow("timmy-kit-operation", { version: 1, payload: Schema.Struct({ case: Schema.Literals(${JSON.stringify(cases)}), action: Schema.Literals(${JSON.stringify(actions)}) }) }, Effect.fn(function* (payload) {
  return yield* T3.step("run-kit", { returns: Schema.String }, Effect.tryPromise(async () => {
    const args = ["contracts","packets"].includes(payload.action) ? [payload.action] : [payload.action,payload.case];
    const { stdout } = await execute(${JSON.stringify(kitBin)}, [...${JSON.stringify(prefix)}, ...args, "--json"], {timeout:600000, maxBuffer:4194304});
    const result = JSON.parse(stdout);
    if (result.ok !== true) throw new Error("Timmy kit operation failed");
    return JSON.stringify({state:result.state || "completed", case:payload.case, action:payload.action, receipt:result.receipt});
  }));
}));
`;
}

function hostError(host, error) {
  const detail =
    error.stderr?.toString().trim().split('\n').slice(0, 2).join(' ') ||
    error.message;
  return {
    ok: false,
    host,
    state: 'unavailable',
    detail: detail.slice(0, 400),
  };
}

async function hostDispatch(
  [host, target, chosen, fourth, ...extra],
  signal,
  progress,
) {
  if (host === 't3-local' || host === 'cloudroom-local') {
    if (fourth !== undefined || extra.length)
      throw new Error('Use host ' + host + ' [CASE] [ACTION].');
    const caseName = checkCase(target);
    const action = chosen || 'inspect';
    if (!actions.includes(action)) throw new Error('Unknown kit action.');
    const { runLocalHost } = await import('./local-hosts.mjs');
    const [t3, room, standalone] = await Promise.all(
      ['t3', 'room-cli', 'bb-app'].map(findBin),
    );
    return runLocalHost({
      host,
      caseName,
      action,
      args: kitArgs(action, caseName),
      kit: [kitBin, ...prefix],
      t3,
      room,
      standalone,
      signal,
      progress,
    });
  }
  const machineScope = host === 'cloudroom-machine';
  if (
    extra.length &&
    !(machineScope && extra.length === 2 && extra[0] === '--cwd')
  )
    throw new Error('Unexpected host arguments.');
  const machineCwd = extra[1] ?? process.cwd();
  if (
    machineScope &&
    (!isAbsolute(machineCwd) ||
      /[\r\n\0]/.test(machineCwd) ||
      machineCwd.length > 4096)
  )
    throw new Error(
      'Choose an absolute directory on the selected Cloudroom machine.',
    );
  if (host === 't3') {
    const caseName = checkCase(target);
    const action = chosen || 'inspect';
    if (!actions.includes(action)) throw new Error('Unknown kit action.');
    if (fourth !== undefined && !validId(fourth))
      throw new Error('Invalid run key.');
    const key = fourth || randomUUID();
    const defs =
      process.env.T3CODE_WORKFLOWS ||
      join(process.env.T3CODE_HOME || join(homedir(), '.t3'), 'workflows');
    await mkdir(defs, { recursive: true, mode: 0o700 });
    const definition = join(defs, 'timmy-kit-operation.ts');
    await ownFile(definition, t3Workflow());
    try {
      const run = await call(
        't3',
        [
          'workflow',
          'start',
          'timmy-kit-operation',
          '--key',
          key,
          '--input',
          JSON.stringify({ case: caseName, action }),
          '--json',
        ],
        signal,
      );
      const runId = run.runId ?? run.run?.runId ?? run.run?.id ?? run.id;
      return {
        ok: true,
        host,
        state: 'submitted',
        key,
        definition,
        ...(validId(runId) ? { runId } : {}),
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return { ...hostError(host, error), definition, key };
    }
  }
  if (
    !['cloudroom', 'cloudroom-machine', 'herdr'].includes(host) ||
    !validId(target)
  )
    throw new Error(
      'Use host herdr PANE, host cloudroom ENV, host cloudroom-machine MACHINE, or host t3 [CASE] [ACTION] [RUN_KEY].',
    );
  const caseName = checkCase(chosen);
  const action = fourth || 'inspect';
  if (!actions.includes(action)) throw new Error('Unknown kit action.');
  const cmd = 'timmy-kit ' + kitArgs(action, caseName).join(' ') + ' --json';
  try {
    if (host === 'cloudroom' || machineScope) {
      // Resolve the installed kit on the target machine; local home paths do not cross environments.
      const scope = machineScope
        ? ['--machine', target, '--cwd', machineCwd]
        : ['--environment', target];
      const term = await call(
        'room-cli',
        [
          'terminal',
          'create',
          ...scope,
          '--title',
          'Timmy kit ' + action,
          '--command',
          cmd,
          '--json',
        ],
        signal,
      );
      const terminalId = term.terminalId ?? term.terminal?.id ?? term.id;
      return {
        ok: true,
        host,
        state: 'submitted',
        ...(machineScope
          ? { machine: target, cwd: machineCwd }
          : { environment: target }),
        ...(validId(terminalId) ? { terminalId } : {}),
      };
    }
    if (process.env.HERDR_ENV !== '1')
      return {
        ok: false,
        host,
        state: 'unavailable',
        detail:
          'Run this command from the Herdr session containing the selected pane.',
      };
    const split = await call(
      'herdr',
      ['pane', 'split', target, '--direction', 'right', '--no-focus'],
      signal,
    );
    const pane =
      typeof split.result?.pane === 'string'
        ? split.result.pane
        : (split.result?.pane?.id ?? split.result?.pane?.pane_id);
    if (!validId(pane) || pane === target)
      throw new Error('Herdr returned no fresh pane ID.');
    const admitted = await call('herdr', ['pane', 'run', pane, cmd], signal);
    if (admitted.ok === false || admitted.error)
      throw new Error('Herdr refused the command.');
    return { ok: true, host, state: 'submitted', pane };
  } catch (error) {
    if (signal?.aborted) throw error;
    return hostError(host, error);
  }
}

export async function clientCommand(
  [verb, ...args],
  { signal, progress } = {},
) {
  signal?.throwIfAborted();
  if (verb === 'clients' && args.length <= 1) return clientProfiles(args[0]);
  if (verb === 'host') return hostDispatch(args, signal, progress);
  throw new Error(
    'Use clients [PRIVATE_FOLDER] or host herdr|cloudroom|cloudroom-machine|t3.',
  );
}

export async function launchHand(
  [name, ...nativeArgs],
  { signal, privateFolder } = {},
) {
  signal?.throwIfAborted();
  if (name === 'jcode')
    throw new Error(
      'Start the Jcode hand in its Timmy cockpit with the JCODE_HOME reported by timmy-kit clients.',
    );
  if (!list.includes(name))
    throw new Error('Choose pi, opencode, hermes, qwen, kimi or minds.');
  const {
    profiles: [profile],
  } = await clientProfiles(privateFolder, [name]);
  const dir = dirname(profile.profile);
  const env = { ...process.env };
  const args = [...nativeArgs];
  const binary = name === 'minds' ? process.execPath : profile.binary;
  if (!binary) throw new Error(name + ' is unavailable on PATH.');
  switch (name) {
    case 'pi':
      env.PI_CODING_AGENT_DIR = dir;
      args.unshift(
        '-ne',
        '-e',
        profile.profile,
        '--no-session',
        '--tools',
        'read_case_catalog,run_case_tools',
      );
      break;
    case 'opencode':
      env.OPENCODE_CONFIG_DIR = dir;
      env.OPENCODE_DISABLE_AUTOUPDATE = '1';
      env.OPENCODE_DISABLE_CLAUDE_CODE = '1';
      env.OPENCODE_DISABLE_EXTERNAL_SKILLS = '1';
      for (const type of ['CONFIG', 'DATA', 'STATE', 'CACHE'])
        env['XDG_' + type + '_HOME'] = join(dir, type.toLowerCase());
      break;
    case 'hermes':
      env.HERMES_HOME = dir;
      break;
    case 'qwen':
      env.QWEN_HOME = dir;
      break;
    case 'kimi':
      env.KIMI_CODE_HOME = dir;
      break;
    case 'minds':
      args.unshift(profile.handoff);
      break;
  }
  return new Promise((resolveExit, reject) => {
    const child = spawn(binary, args, { env, signal, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (code, killedBy) =>
      resolveExit(code ?? 128 + (osConstants.signals[killedBy] || 0)),
    );
  });
}
