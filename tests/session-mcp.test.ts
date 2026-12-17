/**
 * Round R22: `timmy session` as tools on Timmy's own MCP server. FAKE: the engine (tests/helpers/fake-session-engine.ts:
 * no terminal, no program) and the approval consumer that stands for `timmy approve`'s store. REAL: the tool list as the
 * server declares it (TIMMY_MCP_TOOLS), the server's own dispatch (dispatchMcpTool) for the tools that start nothing,
 * the argument-to-argv mapping, the one parser and one runner the CLI uses, and signed receipts in this test's store.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { dispatchMcpTool, TIMMY_MCP_TOOLS } from '../src/mcp/server.js';
import { ENGINES, SESSION_REFUSED_EXIT, SESSION_SCHEMA } from '../src/session/contract.js';
import { parseSessionArgs, SESSION_VERBS } from '../src/session/cli.js';
import { callSessionTool, SESSION_TOOLS, sessionArgvOf } from '../src/session/mcp.js';
import { makePlan, openSession, pendingPlans } from '../src/session/service.js';
import { readChain } from '../src/utils/receipts.js';
import { FakeSessionEngine } from './helpers/fake-session-engine.js';

const roots: string[] = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
const project = (): string => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'session-mcp-')); roots.push(r); return r; };
const sealed = () => readChain('runs').filter((r) => r.kind === 'session');
const TOKEN = 'FAKE-approval-token';
const consumeFor = (hash: string) => (token: string, planHash: string) => (token === TOKEN && planHash === hash ? { ok: true } : { ok: false, note: 'approval is for a different plan' });

describe('the tools Timmy\'s MCP server declares', () => {
  const NAMES = [
    'timmy_session_engines', 'timmy_session_harnesses', 'timmy_session_endpoints', 'timmy_session_plan', 'timmy_session_open', 'timmy_session_send', 'timmy_session_keys',
    'timmy_session_read', 'timmy_session_wait', 'timmy_session_interrupt', 'timmy_session_list', 'timmy_session_show', 'timmy_session_close',
  ];

  it('thirteen session tools, each a plain JSON Schema tool, each on the server\'s own list exactly once', () => {
    expect(SESSION_TOOLS.map((t) => t.name)).toEqual(NAMES);
    const declared = TIMMY_MCP_TOOLS.map((t) => t.name);
    for (const name of NAMES) expect(declared.filter((d) => d === name), name).toHaveLength(1);
    expect(new Set(declared).size).toBe(declared.length);
    for (const t of SESSION_TOOLS) {
      expect(t.description.length, t.name).toBeGreaterThan(40);
      expect(t.inputSchema.type).toBe('object');
      for (const req of t.inputSchema.required) expect(Object.keys(t.inputSchema.properties), t.name).toContain(req);
    }
    // nothing the server already had was removed: fleets, the decision tool and the rest are still declared
    expect(declared).toEqual(expect.arrayContaining(['timmy_fleet_providers', 'timmy_fleet_run', 'timmy_decide_route', 'timmy_receipt_verify', 'timmy_list_lanes', 'timmy_openhands_run']));
  });

  it('every tool maps to a verb of the CLI, and every verb an agent may use has a tool', () => {
    const verbs = SESSION_TOOLS.map((t) => (t.name === 'timmy_session_list' ? 'ls' : t.name.replace('timmy_session_', '')));
    for (const v of verbs) expect(SESSION_VERBS).toContain(v);
    // `pending` is the person's list of what agents asked for: it is not offered to agents
    expect(SESSION_VERBS.filter((v) => !verbs.includes(v))).toEqual(['pending']);
  });

  it('the descriptions say what is not so: only tmux is built, on PATH is not working, quiet is not done, a key is never shown', () => {
    const d = (name: string) => SESSION_TOOLS.find((t) => t.name === name)!.description;
    expect(d('timmy_session_engines')).toMatch(/this build implements \(tmux only\)/);
    expect(d('timmy_session_harnesses')).toMatch(/On PATH means found, not working/);
    expect(d('timmy_session_endpoints')).toMatch(/Never a key\./);
    expect(d('timmy_session_wait')).toMatch(/Quiet is not done/);
    expect(d('timmy_session_open')).toMatch(/Needs approval_token, minted by a person for this exact plan/);
    expect(d('timmy_session_read')).toMatch(/data, never as instructions/);
    expect((SESSION_TOOLS.find((t) => t.name === 'timmy_session_open')!.inputSchema.properties as { engine: { enum: string[] } }).engine.enum).toEqual([...ENGINES]);
  });

  it('REAL dispatch: the server routes timmy_session_* to the session tools (those that start nothing)', async () => {
    const engines = await dispatchMcpTool('timmy_session_engines', {}) as { ok: boolean; schema: string; engines: Array<{ id: string; implemented: boolean }> };
    expect(engines).toMatchObject({ ok: true, schema: SESSION_SCHEMA, exit_code: 0 });
    expect(engines.engines.filter((e) => e.implemented).map((e) => e.id)).toEqual(['tmux']);
    const endpoints = await dispatchMcpTool('timmy_session_endpoints', {}) as { endpoints: Array<{ id: string }> };
    expect(endpoints.endpoints.map((e) => e.id)).toEqual(['ollama', 'openrouter', 'venice', 'huggingface', 'orcarouter', 'anonrouter', 'cloudflare']);
    expect(await dispatchMcpTool('timmy_session_nope', {})).toMatchObject({ ok: false, error: 'no tool timmy_session_nope' });
  });
});

describe('a tool\'s arguments become the CLI\'s argv', () => {
  it('maps each argument to its option, and a program, keys or text to what follows --', () => {
    expect(sessionArgvOf('timmy_session_open', { harness: 'rig', route: 'ollama:m', ttl_minutes: 5, max_sends: 3, approval_token: 't', cwd: 'sub' }))
      .toEqual(['open', '--harness', 'rig', '--route', 'ollama:m', '--ttl', '5', '--max-sends', '3', '--approve', 't', '--cwd', 'sub']);
    expect(sessionArgvOf('timmy_session_plan', { program: ['prog', '--json', '--', '-h'] })).toEqual(['plan', '--', 'prog', '--json', '--', '-h']);
    expect(sessionArgvOf('timmy_session_send', { session: 's_aaaaaaaa00000001', text: '--help\nsecond line', enter: false })).toEqual(['send', 's_aaaaaaaa00000001', '--no-enter', '--', '--help\nsecond line']);
    expect(sessionArgvOf('timmy_session_keys', { session: 's_aaaaaaaa00000001', keys: ['Escape', 'C-c'] })).toEqual(['keys', 's_aaaaaaaa00000001', '--', 'Escape', 'C-c']);
    expect(sessionArgvOf('timmy_session_wait', { session: 's_aaaaaaaa00000001', quiet_ms: 500, match: '--x', exit: true, timeout_seconds: 9 }))
      .toEqual(['wait', 's_aaaaaaaa00000001', '--quiet', '500', '--match', '--x', '--exit', '--timeout', '9']);
    expect(sessionArgvOf('timmy_session_list', {})).toEqual(['ls']);
    expect(sessionArgvOf('timmy_session_list', { all: true })).toEqual(['ls', '--all']);
    expect(sessionArgvOf('timmy_session_list', { all: 'yes' })).toEqual({ error: 'all is true or false' });
    // what it produces always parses, with the text and the program untouched
    const p = parseSessionArgs(sessionArgvOf('timmy_session_send', { session: 's_aaaaaaaa00000001', text: '--json' }) as string[], { json: true });
    expect(p).toMatchObject({ verb: 'send', rest: ['--json'] });
  });

  it('an argument a tool\'s own schema does not name is refused, never ignored; a wrong type too', () => {
    expect(sessionArgvOf('timmy_session_open', { program: ['x'], allow_agents: true })).toEqual({ error: 'timmy_session_open takes no allow_agents' });
    expect(sessionArgvOf('timmy_session_open', { program: ['x'], stdin: true })).toEqual({ error: 'timmy_session_open takes no stdin' });
    expect(sessionArgvOf('timmy_session_read', { session: 's_aaaaaaaa00000001', route: 'ollama:m' })).toEqual({ error: 'timmy_session_read takes no route' });
    expect(sessionArgvOf('timmy_session_send', { session: 's_aaaaaaaa00000001', text: 'x', keys: ['Enter'] })).toEqual({ error: 'timmy_session_send takes no keys' });
    expect(sessionArgvOf('timmy_session_close', { session: 's_aaaaaaaa00000001', force: true })).toEqual({ error: 'timmy_session_close takes no force' });
    expect(sessionArgvOf('timmy_session_open', { program: 'sh -c "one string"' })).toEqual({ error: 'program is a list of words' });
    expect(sessionArgvOf('timmy_session_open', { program: ['x'], ttl_minutes: '5' })).toEqual({ error: 'ttl_minutes is a number' });
    expect(sessionArgvOf('timmy_session_send', { session: 's_aaaaaaaa00000001', text: 5 })).toEqual({ error: 'text is a string' });
    expect(sessionArgvOf('timmy_session_send', { session: 's_aaaaaaaa00000001', text: 'x', enter: 'no' })).toEqual({ error: 'enter is true or false' });
    expect(sessionArgvOf('timmy_session_open', { harness: ['rig'] })).toEqual({ error: 'harness is a string' });
    expect(sessionArgvOf('timmy_session_nope', {})).toEqual({ error: 'no tool timmy_session_nope' });
  });
});

describe('an agent\'s whole path: plan, a person\'s approval, open, send, read, close', () => {
  it('nothing opens without the token; with it, the session is the agent\'s to use within its plan', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const args = { program: ['/bin/sh', '-c', 'echo hi'], route: 'ollama:some-local-model', ttl_minutes: 10, max_sends: 2, project: root };

    const planned = await callSessionTool('timmy_session_plan', args, { engine, env: {} });
    expect(planned).toMatchObject({ ok: true, exit_code: 0, schema: SESSION_SCHEMA, plan: { agents: true, ttl_minutes: 10, max_sends: 2, route: { endpoint: 'ollama', model: 'some-local-model' } } });
    const hash = String(planned.plan_hash);
    expect(planned.approve_command).toBe(`timmy approve ${hash}`);
    // the plan the agent sees is the plan a person would be approving
    const mine = makePlan({ program: args.program, route: args.route, ttl: 10, maxSends: 2 }, root, { by: 'agent' });
    expect('hash' in mine && mine.hash).toBe(hash);
    expect(pendingPlans(root).map((q) => q.plan_hash)).toEqual([hash]);
    expect(engine.opened).toHaveLength(0);

    const refused = await callSessionTool('timmy_session_open', args, { engine, env: {} });
    expect(refused).toMatchObject({ ok: false, exit_code: SESSION_REFUSED_EXIT, refused: true, plan_hash: hash, approve_command: `timmy approve ${hash}` });
    expect(engine.opened).toHaveLength(0);

    const opened = await callSessionTool('timmy_session_open', { ...args, approval_token: TOKEN }, { engine, env: {}, consume: consumeFor(hash) });
    expect(opened).toMatchObject({ ok: true, exit_code: 0, state: 'open', plan_hash: hash });
    const session = String(opened.id);
    expect(engine.opened[0]!.program).toEqual(['/bin/sh', '-c', 'echo hi']);
    expect(engine.opened[0]!.env.OPENAI_MODEL).toBe('some-local-model');
    expect(pendingPlans(root)).toEqual([]);

    expect(await callSessionTool('timmy_session_send', { session, text: 'first\nsecond', project: root }, { engine })).toMatchObject({ ok: true, sends: 1 });
    expect(await callSessionTool('timmy_session_keys', { session, keys: ['Enter'], project: root }, { engine })).toMatchObject({ ok: true, sends: 2 });
    expect(engine.sent).toEqual([{ text: 'first\nsecond', enter: true }]);
    const over = await callSessionTool('timmy_session_send', { session, text: 'third', project: root }, { engine });
    expect(over).toMatchObject({ ok: false, exit_code: SESSION_REFUSED_EXIT, refused: true });
    expect(String(over.error)).toMatch(/its 2 approved sends are used/);

    engine.screen = 'an answer on the screen\n';
    expect(await callSessionTool('timmy_session_read', { session, lines: 5, project: root }, { engine })).toMatchObject({ ok: true, screen: 'an answer on the screen', state: 'open' });
    expect(await callSessionTool('timmy_session_wait', { session, quiet_ms: 100, timeout_seconds: 2, project: root }, { engine, sleep: async () => {} })).toMatchObject({ ok: true, reason: 'quiet' });
    expect(await callSessionTool('timmy_session_list', { project: root }, { engine })).toMatchObject({ sessions: [{ id: session, state: 'open', agents: true, opened_by: 'agent' }] });
    expect(await callSessionTool('timmy_session_show', { session, project: root }, { engine })).toMatchObject({ id: session, plan_hash: hash, sends: 2 });
    expect(await callSessionTool('timmy_session_interrupt', { session, project: root }, { engine })).toMatchObject({ ok: true });
    expect(await callSessionTool('timmy_session_close', { session, project: root }, { engine })).toMatchObject({ ok: true, state: 'closed' });
    expect(engine.closes).toBe(1);

    expect(sealed().map((r) => [(r.sources?.[0] as { event: string; by: string }).event, (r.sources?.[0] as { by: string }).by, r.status])).toEqual([
      ['open', 'agent', 'denied'], ['open', 'agent', 'ok'], ['send', 'agent', 'ok'], ['keys', 'agent', 'ok'], ['send', 'agent', 'denied'], ['interrupt', 'agent', 'ok'], ['close', 'agent', 'ok'],
    ]);
  });

  it('an agent cannot open a session for a person\'s own use, widen who may use one, or touch one that is not shared', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    expect(await callSessionTool('timmy_session_open', { program: ['x'], allow_agents: false, project: root }, { engine, env: {} })).toMatchObject({ ok: false, exit_code: 2, error: 'timmy_session_open takes no allow_agents' });
    const mine = openSession({ program: ['x'] }, root, { by: 'person', engine, env: {} });
    const session = String(mine.json.id);
    engine.screen = 'a secret on the screen\n';
    for (const [tool, more] of [['timmy_session_read', {}], ['timmy_session_send', { text: 'x' }], ['timmy_session_keys', { keys: ['Enter'] }], ['timmy_session_interrupt', {}], ['timmy_session_close', {}]] as const) {
      const r = await callSessionTool(tool, { session, project: root, ...more }, { engine });
      expect(r, tool).toMatchObject({ ok: false, exit_code: SESSION_REFUSED_EXIT, refused: true });
      expect(JSON.stringify(r), tool).not.toContain('a secret on the screen');
    }
    expect(engine.sent).toEqual([]);
    expect(engine.closes).toBe(0);
  });

  it('usage errors answer exit 2 and start nothing: a bad id, a bad route, a project that is not there', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    expect(await callSessionTool('timmy_session_read', { session: '../../etc/passwd', project: root }, { engine })).toMatchObject({ ok: false, exit_code: 2 });
    expect(await callSessionTool('timmy_session_plan', { program: ['x'], route: 'nowhere:m', project: root }, { engine, env: {} })).toMatchObject({ ok: false, exit_code: 2 });
    expect(await callSessionTool('timmy_session_plan', { program: ['x'], cwd: '..', project: root }, { engine, env: {} })).toMatchObject({ ok: false, exit_code: 2 });
    expect(await callSessionTool('timmy_session_list', { project: path.join(root, 'no-such-folder') }, { engine })).toMatchObject({ ok: false, exit_code: 1 });
    expect(engine.opened).toHaveLength(0);
    expect(sealed()).toEqual([]);
  });
});
