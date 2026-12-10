/**
 * Round R23: the chat agent's session tools (src/agent/session-tools.ts) against REAL tmux (skipped, by name, on a
 * machine with none), and their NEEDS YOU rules (src/repl/approvals.ts). The tools are the session service called as an
 * agent, so what is checked here is that nothing is decided in the tool: a session a person kept for themselves is
 * neither listed nor readable nor typed into; a shared one is used within the sends its plan approved; an agent cannot
 * open one. The programs are /bin/sh: no harness and no model runs here.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SESSION_TOOL_NAMES, createSessionTools } from '../src/agent/session-tools.js';
import { approvalNeeded } from '../src/repl/approvals.js';
import { closeSession, openSession, readSession } from '../src/session/service.js';
import { readChain } from '../src/utils/receipts.js';

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const roots: string[] = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

type Exec = (args: Record<string, unknown>) => Promise<Record<string, any>>;
const callerOf = (root: string) => {
  const tools = createSessionTools({ root: () => root });
  return (name: string, args: Record<string, unknown> = {}) => ((tools.find((t) => t.function.name === name)!.function as unknown as { execute: Exec }).execute(args));
};

describe('the session tools ask before a screen leaves or a program is typed into (round R23)', () => {
  it('the tools, by name (session_propose, round R24 slice 2, has its own file: tests/session-plans.test.ts)', () => {
    expect(createSessionTools({ root: () => os.tmpdir() }).map((t) => t.function.name)).toEqual([...SESSION_TOOL_NAMES]);
  });

  it('a list and a wait return facts and do not ask; a read and a send ask, and may be allowed for the session', () => {
    expect(approvalNeeded('session_list', {})).toBeNull();
    expect(approvalNeeded('session_wait', { id: 's_abc12345' })).toBeNull();
    const read = approvalNeeded('session_read', { id: 's_abc12345' })!;
    expect(read).toMatchObject({ reason: expect.stringMatching(/sends the screen .* to the model/), summary: 's_abc12345' });
    expect(read.session).toBeUndefined();
    const send = approvalNeeded('session_send', { id: 's_abc12345', text: 'run the tests' })!;
    expect(send).toMatchObject({ reason: expect.stringMatching(/types into a program running on this machine/), summary: 's_abc12345: run the tests' });
  });

  it('the box shows which session and the whole text, cleaned: nothing typed is hidden behind a first line or an escape', () => {
    const long = `first line\nrm -rf build\u001b[2K\n${'x'.repeat(200)}`;
    const need = approvalNeeded('session_send', { id: 's_abc12345', text: long, enter: false })!;
    expect(need.summary).toMatch(/^s_abc12345: first line rm -rf build/);
    expect(need.summary).toMatch(/\(no Enter\)$/);
    expect(need.detail).toContain('session: s_abc12345');
    expect(need.detail).toContain('rm -rf build');
    expect(need.detail).toContain('enter: no');
    expect(need.detail).not.toContain('\u001b');
  });
});

describe.skipIf(!hasTmux)('the session tools are the session service called as an agent, with real tmux (round R23)', () => {
  let root = '';
  const opened: string[] = [];
  const open = (req: Record<string, unknown>): string => {
    const r = openSession({ program: ['/bin/sh'], ...req }, root, { by: 'person', env: { PATH: process.env.PATH } });
    expect(r.code, r.lines.join('\n')).toBe(0);
    opened.push(r.json.id as string);
    return r.json.id as string;
  };
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-tools-')); roots.push(root); });
  afterEach(() => { for (const id of opened.splice(0)) closeSession(id, root, { by: 'person' }); });

  it('a session a person kept is counted and not listed, read or typed into; the refusal is sealed', async () => {
    const mine = open({});
    const call = callerOf(root);
    const listed = await call('session_list');
    expect(listed).toMatchObject({ ok: true, sessions: [], person_only: 1, how_to_open: expect.stringMatching(/Master page/) });
    expect(JSON.stringify(listed)).not.toContain(mine);
    expect(await call('session_read', { id: mine })).toMatchObject({ ok: false, words: expect.stringMatching(/opened by a person for their own use/) });
    const sent = await call('session_send', { id: mine, text: 'echo agent-was-here' });
    expect(sent).toMatchObject({ ok: false, error: expect.stringMatching(/their own use/), receipt: expect.stringMatching(/^[0-9a-f]{8}$/) });
    expect(await call('session_wait', { id: mine, timeout_s: 1 })).toMatchObject({ ok: false });
    await new Promise((ok) => setTimeout(ok, 400));
    expect(String(readSession(mine, 40, root, { by: 'person' }).json.screen)).not.toContain('agent-was-here');
    const denied = readChain('runs').filter((r) => (r as unknown as { status?: string }).status === 'denied');
    expect(denied).toHaveLength(1);
  });

  it('a shared session is listed, typed into, waited on and read; each send counts, and the plan’s limit refuses the next', async () => {
    const shared = open({ allowAgents: true, maxSends: 2, ttl: 30 });
    const call = callerOf(root);
    const listed = await call('session_list');
    expect(listed.sessions).toEqual([expect.objectContaining({ id: shared, state: 'open', agents: true, program: 'sh', sends: 0 })]);

    expect(await call('session_send', { id: shared, text: 'echo tools-$((40+2))' })).toMatchObject({ ok: true, sends: 1 });
    expect(await call('session_wait', { id: shared, quiet_ms: 400, timeout_s: 10 })).toMatchObject({ ok: true, reason: 'quiet' });
    // the wait takes no pattern: what a screen says is asked of a person (session_read), never answered bit by bit unasked
    const waitTool = createSessionTools({ root: () => root }).find((t) => t.function.name === 'session_wait')!.function as unknown as { inputSchema: { safeParse(v: unknown): { success: boolean; data?: Record<string, unknown> } } };
    const parsed = waitTool.inputSchema.safeParse({ id: shared, match: 'tools-42' });
    expect(Object.keys(parsed.data ?? {})).not.toContain('match');
    const read = await call('session_read', { id: shared, lines: 20 });
    expect(read).toMatchObject({ ok: true, state: 'open' });
    expect(String(read.screen)).toContain('tools-42');

    expect(await call('session_send', { id: shared, text: 'echo second', enter: false })).toMatchObject({ ok: true, sends: 2 });
    const third = await call('session_send', { id: shared, text: 'echo third' });
    expect(third).toMatchObject({ ok: false, error: expect.stringMatching(/2 approved sends are used/) });
    // reading does not count against the sends
    expect(await call('session_read', { id: shared })).toMatchObject({ ok: true });

    const chain = readChain('runs') as unknown as Array<{ status: string; sources: Array<{ event: string; by: string }> }>;
    expect(chain.map((r) => [r.sources[0]!.event, r.sources[0]!.by, r.status])).toEqual([['open', 'person', 'ok'], ['send', 'agent', 'ok'], ['send', 'agent', 'ok'], ['send', 'agent', 'denied']]);
    expect(JSON.stringify(chain)).not.toContain('tools-$');
  });

  it('there is no tool that opens a session: a model’s words never start a program', () => {
    expect(SESSION_TOOL_NAMES.some((n) => /open|start|close|keys|interrupt/.test(n))).toBe(false);
  });
});
