/**
 * Round R22: sessions end to end, every part REAL (skipped, by name, on a machine with no tmux): Timmy's MCP server run
 * as a script and spoken to over stdio, `timmy approve` and `timmy session` run as the shipped CLI entry in child
 * processes, the approval store on disk, a real tmux server per session, and signed receipts verified by the server's
 * own tool. The one program is a /bin/sh one-liner: no harness and no model runs here. The person's approval is minted
 * by this test standing in for the person: a scripted demonstration of the gate, not a person's decision.
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { SESSION_REFUSED_EXIT } from '../src/session/contract.js';
import { tmuxSocketOf } from '../src/session/engines/tmux.js';

const REPO = path.resolve(__dirname, '..');
const LOADER = pathToFileURL(path.join(REPO, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
const CLI = path.join(REPO, 'src', 'cli.ts');
const BIN = path.join(REPO, 'timmy.ts');
const SERVER = path.join(REPO, 'src', 'mcp', 'server.ts');
const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const ECHO = 'printf "ready> "; IFS= read -r line; printf "got:[%s]\\n" "$line"; IFS= read -r _; exit 7';

const roots: string[] = [];
const servers: ChildProcessWithoutNullStreams[] = [];
const sockets: string[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.kill('SIGTERM');
  // whatever a failed test left open: each session's own tmux server, by its own socket
  for (const socket of sockets.splice(0)) spawnSync('tmux', ['-L', socket, '-f', '/dev/null', 'kill-server'], { stdio: 'ignore' });
});
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

function project(): { root: string; env: NodeJS.ProcessEnv } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-e2e-'));
  roots.push(root);
  return { root, env: { ...process.env, TIMMY_STORE: path.join(root, 'store'), TIMMY_LOGS_OPEN: '0' } };
}

/** Timmy's MCP server as a script, in the project folder, spoken to over stdio. */
function mcpServer(root: string, env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, ['--import', LOADER, SERVER], { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'] });
  servers.push(child);
  let buf = '';
  const waiting = new Map<number, (msg: { result: { content: Array<{ text: string }>; isError?: boolean } }) => void>();
  child.stdout.on('data', (d) => {
    buf += d;
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try { const msg = JSON.parse(line); waiting.get(msg.id)?.(msg); waiting.delete(msg.id); } catch { /* not a message */ }
    }
  });
  let next = 1;
  const rpc = (method: string, params: unknown) => new Promise<{ result: { content: Array<{ text: string }>; isError?: boolean } }>((ok, fail) => {
    const id = next++;
    const t = setTimeout(() => fail(new Error(`no answer to ${method}`)), 45_000);
    waiting.set(id, (msg) => { clearTimeout(t); ok(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const tool = async (name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const msg = await rpc('tools/call', { name, arguments: args });
    expect(msg.result.isError, msg.result.content[0]!.text).toBeUndefined();
    return JSON.parse(msg.result.content[0]!.text) as Record<string, unknown>;
  };
  return { rpc, tool };
}

/** The shipped CLI entry in a child process, in the project folder: what a person types. */
const timmy = (root: string, env: NodeJS.ProcessEnv, ...argv: string[]) =>
  spawnSync(process.execPath, ['--import', LOADER, CLI, ...argv], { cwd: root, env, encoding: 'utf8', timeout: 60_000 });

describe('the shipped bin passes a session\'s words on whole', () => {
  /** The bin's routing decision for argv, without booting or spawning (TIMMY_BIN_DRY_RUN=1), as tests/bin-verbs.test.ts reads it. */
  const route = (...argv: string[]): Record<string, unknown> => {
    const r = spawnSync(process.execPath, ['--import', LOADER, BIN, ...argv], { cwd: REPO, encoding: 'utf8', timeout: 60_000, env: { ...process.env, TIMMY_BIN_DRY_RUN: '1' } });
    return JSON.parse(r.stdout.trim().split('\n').pop() ?? '{}') as Record<string, unknown>;
  };

  it('what follows -- is the program\'s own: its -v, --version, --json and --out reach the CLI untouched', () => {
    const open = ['session', 'open', '--', 'some-program', '-v', '--version', '--json', '--out', 'x'];
    expect(route(...open)).toMatchObject({ forward: 'src/cli', argv: open });
    const send = ['session', 'send', 's_aaaaaaaa00000001', '--', '-v'];
    expect(route(...send)).toMatchObject({ forward: 'src/cli', argv: send });
    expect(route('--json', 'session', 'ls')).toMatchObject({ forward: 'src/cli', argv: ['--json', 'session', 'ls'] });
  }, 120_000);

  it('before --, -v and --version still ask for Timmy\'s own version, as they did', () => {
    expect(route('-v')).toMatchObject({ native: 'version' });
    expect(route('--version')).toMatchObject({ native: 'version' });
    expect(route('fleet', 'status', '-v')).toMatchObject({ native: 'version' });
    expect(route('session', 'ls', '--version', '--', 'x')).toMatchObject({ native: 'version' });
  }, 120_000);
});

describe.skipIf(!hasTmux)('sessions end to end: MCP over stdio, a person\'s approval, real tmux', () => {
  it('an agent plans, is refused, is approved by `timmy approve`, drives the session, and every act is on a chain that verifies', async () => {
    const { root, env } = project();
    const mcp = mcpServer(root, env);
    await mcp.rpc('initialize', {});
    const args = { program: ['/bin/sh', '-c', ECHO], ttl_minutes: 5, max_sends: 4 };

    // 1. the agent asks what would open; nothing starts
    const planned = await mcp.tool('timmy_session_plan', args);
    expect(planned).toMatchObject({ ok: true, plan: { engine: 'tmux', agents: true, ttl_minutes: 5, max_sends: 4 } });
    const hash = String(planned.plan_hash);

    // 2. with no token it is refused, and the person can read the plan before approving it
    expect(await mcp.tool('timmy_session_open', args)).toMatchObject({ ok: false, exit_code: SESSION_REFUSED_EXIT, refused: true });
    const pending = timmy(root, env, 'session', 'pending');
    expect(pending.status).toBe(0);
    expect(pending.stdout).toContain(`plan ${hash}`);
    expect(pending.stdout).toContain('program  /bin/sh -c "printf \\"ready> \\"; IFS= read -r line;');
    expect(pending.stdout).toContain(`approve with: timmy approve ${hash}`);

    // 3. the person approves this exact plan (minted here by the test, standing in for the person)
    const approved = timmy(root, env, 'approve', hash);
    expect(approved.status).toBe(0);
    const token = /^approval (\S+) · plan /.exec(approved.stdout)?.[1];
    expect(token).toBeTruthy();

    // 4. a token is for one plan: a different program with the same token opens nothing
    expect(await mcp.tool('timmy_session_open', { ...args, program: ['/bin/sh', '-c', 'echo something else; sleep 600'], approval_token: token })).toMatchObject({ ok: false, exit_code: SESSION_REFUSED_EXIT });

    // 5. the approved plan opens, on a tmux server of its own
    const opened = await mcp.tool('timmy_session_open', { ...args, approval_token: token });
    expect(opened).toMatchObject({ ok: true, state: 'open', plan_hash: hash });
    const session = String(opened.id);
    sockets.push(tmuxSocketOf(session));
    expect(opened.attach).toBe(`tmux -L ${tmuxSocketOf(session)} attach -t main`);
    expect(spawnSync('tmux', ['-L', tmuxSocketOf(session), '-f', '/dev/null', 'list-sessions', '-F', '#{session_name}'], { encoding: 'utf8' }).stdout.trim()).toBe('main');

    // 6. one token, one use
    expect(await mcp.tool('timmy_session_open', { ...args, approval_token: token })).toMatchObject({ ok: false, exit_code: SESSION_REFUSED_EXIT });

    // 7. the agent drives it: wait for the prompt, type, wait for the answer, read
    expect(await mcp.tool('timmy_session_wait', { session, match: 'ready>$', timeout_seconds: 15 })).toMatchObject({ ok: true, reason: 'match' });
    expect(await mcp.tool('timmy_session_send', { session, text: 'typed over MCP; with a semicolon;' })).toMatchObject({ ok: true, sends: 1 });
    expect(await mcp.tool('timmy_session_wait', { session, match: 'got:\\[.*\\]$', timeout_seconds: 15 })).toMatchObject({ ok: true, reason: 'match' });
    const read = await mcp.tool('timmy_session_read', { session, lines: 5 });
    expect(String(read.screen).split('\n').at(-1)).toBe('got:[typed over MCP; with a semicolon;]');

    // 8. the person sees the same session from the CLI, and may use it too
    const ls = timmy(root, env, '--json', 'session', 'ls');
    expect(JSON.parse(ls.stdout)).toMatchObject({ ok: true, exit_code: 0, sessions: [{ id: session, state: 'open', opened_by: 'agent', agents: true, sends: 1 }] });
    const shown = timmy(root, env, 'session', 'read', session, '--lines', '1');
    expect(shown.stdout.trim()).toBe('got:[typed over MCP; with a semicolon;]');
    expect(timmy(root, env, 'session', 'pending').stdout.trim()).toBe('no plans are waiting for approval in this project');

    // 9. it ends when its program ends; the status is the program's own
    expect(await mcp.tool('timmy_session_keys', { session, keys: ['Enter'] })).toMatchObject({ ok: true, sends: 2 });
    expect(await mcp.tool('timmy_session_wait', { session, exit: true, timeout_seconds: 15 })).toMatchObject({ ok: true, reason: 'exit', exit_status: 7, state: 'ended' });
    expect(await mcp.tool('timmy_session_close', { session })).toMatchObject({ ok: true, state: 'closed', was: 'ended' });
    expect(spawnSync('tmux', ['-L', tmuxSocketOf(session), '-f', '/dev/null', 'list-sessions'], { encoding: 'utf8' }).status).not.toBe(0);

    // 10. what was sealed: each act and each refusal, in order, on a chain the server's own tool verifies
    const lines = fs.readFileSync(path.join(root, 'store', 'runs.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { kind?: string; status?: string; sources?: Array<{ event: string; by: string }> });
    const acts = lines.filter((r) => r.kind === 'session').map((r) => `${r.sources![0]!.event}:${r.sources![0]!.by}:${r.status}`);
    expect(acts).toEqual(['open:agent:denied', 'open:agent:denied', 'open:agent:ok', 'open:agent:denied', 'send:agent:ok', 'keys:agent:ok', 'close:agent:ok']);
    expect(await mcp.tool('timmy_receipt_verify', { stream: 'runs' })).toMatchObject({ ok: true });
    // the text that was typed is in no receipt and in no session record
    const disk = [fs.readFileSync(path.join(root, 'store', 'runs.jsonl'), 'utf8'), ...fs.readdirSync(path.join(root, '.timmy', 'sessions')).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(root, '.timmy', 'sessions', f), 'utf8'))].join('\n');
    expect(disk).not.toContain('typed over MCP');
  }, 120_000);

  it('the CLI: a person opens with no approval; what follows -- reaches the program untouched; help and usage errors answer as documented', async () => {
    const { root, env } = project();
    const help = timmy(root, env, 'session', '--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('timmy session open  [options] (--harness <id> | -- <program…>)');
    expect(timmy(root, env, 'session').stdout).toContain('timmy session engines');

    // --json and --out after -- are the program's own words, not Timmy's options
    const planned = timmy(root, env, 'session', 'plan', '--json', '--', 'some-program', '--json', '--out', 'dir');
    expect(planned.status).toBe(0);
    expect(JSON.parse(planned.stdout)).toMatchObject({ ok: true, exit_code: 0, plan: { program: ['some-program', '--json', '--out', 'dir'], agents: false } });

    const opened = timmy(root, env, 'session', 'open', '--json', '--', '/bin/sh', '-c', 'echo "args: $*"; exec sleep 600', 'sh', '--json', '--out', 'x');
    expect(opened.status, opened.stderr).toBe(0);
    const session = String(JSON.parse(opened.stdout).id);
    sockets.push(tmuxSocketOf(session));
    expect(timmy(root, env, 'session', 'wait', session, '--match', '^args:', '--timeout', '15').status).toBe(0);
    expect(timmy(root, env, 'session', 'read', session, '--lines', '1').stdout.trim()).toBe('args: --json --out x');
    expect(timmy(root, env, 'session', 'show', session).stdout).toMatch(/agents {3}may not use it/);

    // usage errors: exit 2, on stderr; a wait that runs out: exit 1; an unknown session: exit 1
    const bad = timmy(root, env, 'session', 'read', session, '--route', 'ollama:m');
    expect([bad.status, bad.stdout]).toEqual([2, '']);
    expect(bad.stderr).toMatch(/read takes no --route/);
    expect(timmy(root, env, 'session', 'wait', session, '--match', 'never-shown', '--timeout', '1').status).toBe(1);
    expect(timmy(root, env, 'session', 'show', 's_notthisproject1').status).toBe(1);

    const closed = timmy(root, env, 'session', 'close', session);
    expect(closed.status).toBe(0);
    expect(closed.stdout).toMatch(new RegExp(`^closed ${session} \\(it was open\\) · receipt [0-9a-f]{8}$`, 'm'));
    expect(JSON.parse(timmy(root, env, '--json', 'session', 'ls').stdout).sessions).toMatchObject([{ id: session, state: 'closed' }]);
  }, 120_000);
});
