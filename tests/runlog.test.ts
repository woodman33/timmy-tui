/**
 * Round R24 (the operator's order of 2026-12-09, 15:15: "a logs section with live logs"): the run log behind the app's Logs
 * page. The recorder writes a companion turn's steps to the store's event stream; the route reads them with the project's
 * receipts through the Workbench's own reader (src/workbench/logs-tab.ts readLogs).
 *
 * Real: the companion, its chat route and turn (src/agent's tool loop), the seal, the bus, the reader. FAKE, labelled:
 * the model, a scripted stand-in for Ollama (tests/fixtures/fake-ollama-chat.ts: no model behind it).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RUN_LOG, RUN_LOG_ROW, chainWords, chatRecorder, refOf } from '../src/companion/runlog.js';
import type { LogEvent } from '../src/workbench/logs-tab.js';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { startFakeOllama, textChunks, toolCallChunks, type FakeOllama } from './fixtures/fake-ollama-chat.js';

const MODEL = 'fake-qwen3:8b';

describe('the recorder: a turn’s steps in the log’s words', () => {
  it('names the turn, its model and each step; a NEEDS YOU is recorded without what it asked; the answer’s text is never written', () => {
    const wrote: Array<{ kind: string; payload: Record<string, unknown>; dir: string | undefined }> = [];
    const tap = chatRecorder({ write: (kind, payload, dir) => wrote.push({ kind, payload, dir }) })({ user: { id: 'operator', operator: true }, root: '/work/demo', env: {} });
    tap('route', { kind: 'local', label: 'Ollama', model: MODEL, where: 'this computer' });
    tap('turn', { id: 't1-abc', surface: 'companion' });
    tap('tool', { call: 'c1', name: 'session_send', status: 'asked', words: 'session_send: the model asked for it' });
    tap('needs-you', { id: 'ask-1', turn: 't1-abc', tool: 'session_send', words: 's_x: echo SECRET-TYPED-TEXT (types into a program running on this machine)', detail: 'SECRET-TYPED-TEXT' });
    tap('answer', { id: 'ask-1', tool: 'session_send', choice: 'once', by: 'person', words: 'session_send: allowed once' });
    tap('tool', { call: 'c1', name: 'session_send', status: 'ran' });
    tap('done', { status: 'answered', steps: 2, model: MODEL, receipt: 'sha256_94cab1ee0011223344', turn: 't1-abc' });
    tap('error', { words: 'The turn failed: boom.' });
    expect(wrote.map((w) => w.kind)).toEqual(['chat.turn.start', 'chat.tool', 'chat.needs_you', 'chat.answer', 'chat.tool', 'chat.turn.end', 'chat.error']);
    // every event names the turn and the surface, and is written to the project's store (no TIMMY_STORE in the user's environment)
    for (const w of wrote) expect([w.payload.turn, w.payload.surface, w.dir]).toEqual(['t1-abc', 'companion', '/work/demo']);
    expect(wrote[0].payload).toMatchObject({ model: MODEL, where: 'this computer', words: `turn started · ${MODEL} · this computer` });
    expect(wrote[2].payload).toMatchObject({ ask: 'ask-1', tool: 'session_send', words: 'NEEDS YOU: session_send waits for a person' });
    expect(wrote[3].payload).toMatchObject({ choice: 'once', by: 'person', words: 'session_send: allowed once' });
    expect(wrote[5].payload).toMatchObject({ status: 'answered', steps: 2, receipt: '94cab1ee0011', words: `turn answered · 2 steps · ${MODEL} · receipt 94cab1ee0011` });
    expect(JSON.stringify(wrote)).not.toContain('SECRET-TYPED-TEXT');
    // with TIMMY_STORE in the user's environment the events go to that store (the reader's rule)
    const stored: Array<string | undefined> = [];
    const other = chatRecorder({ write: (_k, _p, dir) => stored.push(dir) })({ user: { id: 'operator' }, root: '/work/demo', env: { TIMMY_STORE: '/somewhere' } });
    other('turn', { id: 't2' });
    expect(stored).toEqual([undefined]);
  });

  it('chainWords: verified only when the reading verified it; every other state says what it is', () => {
    const base = { count: 3, current: { epoch: 1, count: 3 }, epochs: 1, incidents: [], store: '.timmy/receipts/runs.jsonl' };
    expect(chainWords({ ...base, state: 'verified' }).words).toBe('chain verified: 3 receipts, in this reading');
    expect(chainWords({ ...base, state: 'empty', count: 0 }).words).toBe('no receipts yet');
    expect(chainWords({ ...base, state: 'broken', reason: 'a link does not match', brokenAt: '#2' }).words).toBe('chain does not verify at #2: a link does not match');
    expect(chainWords({ ...base, state: 'partial', incidents: [{ epoch: 1, reason: 'kept as evidence' }], current: { epoch: 2, count: 1 } }).words).toBe('epoch 2 verified: 1 receipt; epoch 1 does not verify: kept as evidence');
    expect(chainWords({ ...base, state: 'unreadable', reason: 'no such file' }).words).toBe('the store could not be read: no such file');
  });
});

describe('GET /api/master/log: a companion turn’s steps beside its sealed receipt (a FAKE model)', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO, TIMMY_STORE: process.env.TIMMY_STORE };
  let box = ''; let root = ''; let companion: CompanionServer; let ollama: FakeOllama; let origin = ''; let token = '';
  const auth = (): Record<string, string> => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
  const log = async (q = ''): Promise<any> => (await fetch(`${origin}${RUN_LOG}${q}`, { headers: auth() })).json();
  const until = async (ok: (l: any) => boolean, ms = 20_000): Promise<any> => {
    const end = Date.now() + ms; let last: any = null;
    while (Date.now() < end) { last = await log(); if (last.ok && ok(last)) return last; await new Promise((r) => setTimeout(r, 120)); }
    throw new Error(`the log never showed it: ${JSON.stringify(last?.events?.map((e: any) => e.tag))}`);
  };

  beforeAll(async () => {
    // as on a person's computer: no TIMMY_STORE, so the turn's receipt and its events are in the project's own store
    delete process.env.TIMMY_STORE;
    box = mkdtempSync(join(tmpdir(), 'r24-runlog-'));
    root = join(box, 'project');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), '# a project\n');
    ollama = await startFakeOllama({
      models: [{ name: MODEL, capabilities: ['completion', 'tools'] }],
      chat: [
        () => ({ chunks: toolCallChunks(MODEL, [{ name: 'list_project_files', arguments: {} }]) }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: ', 'README.md is here.']) }),
        () => ({ chunks: toolCallChunks(MODEL, [{ name: 'write_project_file', arguments: { path: 'notes.md', content: 'hello\n' } }]) }),
        () => ({ chunks: textChunks(MODEL, ['FAKE answer: written.']) }),
      ],
    });
    const home = process.env.TIMMY_HOME!;
    writeFileSync(join(home, 'setup.json'), JSON.stringify({ version: 1, by: 'test', answers: { chat: 'local', ollama: ollama.host } }));
    writeFileSync(join(home, 'providers.json'), JSON.stringify({ ollama_host: ollama.url }));
    const env = { TIMMY_HOME: home, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH };
    process.env.TIMMY_REPO = root;
    companion = await startCompanionServer(0, { chatEnv: env, workspace: { env } });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
    const chosen = await fetch(`${origin}/api/chat/choose`, { method: 'POST', headers: auth(), body: JSON.stringify({ source: 'ollama-local', model: MODEL }) });
    expect((await chosen.json()).ok, 'the FAKE model was chosen').toBe(true);
  }, 120_000);
  afterAll(async () => {
    await companion?.shutdown();
    await ollama?.close();
    for (const [k, v] of Object.entries(kept)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  it('before anything ran: no receipts yet, no rows; the token first', async () => {
    expect((await fetch(`${origin}${RUN_LOG}`)).status).toBe(401);
    const l = await log();
    expect(l).toMatchObject({ ok: true, project: { name: 'project' }, chain: { state: 'empty', words: 'no receipts yet' }, events: [], listed: 0 });
    expect(typeof l.sig).toBe('string');
    // the same reading asked for again reads nothing
    expect(await log(`?sig=${l.sig}`)).toEqual({ ok: true, same: true, sig: l.sig });
  });

  it('a turn with a tool: started, asked, ran, ended, with the sealed receipt on a verified chain; a row’s raw line on request', async () => {
    const r = await fetch(`${origin}/api/chat/turn`, { method: 'POST', headers: auth(), body: JSON.stringify({ message: 'what files are here?', project: { root } }) });
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('event: done');
    const l = await until((x) => x.events.some((e: any) => e.tag === 'chat.turn.end') && x.events.some((e: any) => e.source === 'receipt'));
    const steps = l.events.filter((e: any) => e.source === 'bus' && e.tag.startsWith('chat.'));
    expect(steps.map((e: any) => [e.tag, e.word])).toEqual([['chat.turn.start', ''], ['chat.tool', 'asked'], ['chat.tool', 'ran'], ['chat.turn.end', 'answered']]);
    expect(steps[0].summary).toBe(`turn started · ${MODEL} · this computer`);
    expect(steps[1].summary).toBe('list_project_files: the model asked for it');
    const ended = /^turn answered · (\d+ steps?) · fake-qwen3:8b · receipt ([0-9a-f]{12})$/.exec(steps[3].summary);
    expect(ended, steps[3].summary).not.toBeNull();
    const receipt = l.events.find((e: any) => e.source === 'receipt');
    expect(receipt).toMatchObject({ seq: 1, tone: expect.any(String), hash: expect.stringMatching(/^[0-9a-f]{12}$/) });
    // the step says what the sealed receipt says: the same count of steps, and the receipt's own id
    expect(receipt.summary).toContain(`chat.turn · companion · ${ended![1]} · ${MODEL}`);
    expect(ended![2]).toBe(receipt.hash);
    expect(l.chain).toMatchObject({ state: 'verified', words: 'chain verified: 1 receipt, in this reading', count: 1 });
    // rows come without their raw lines; one row's raw line is asked for by its key
    expect(l.events.every((e: any) => e.raw === undefined && typeof e.where === 'string' && e.where)).toBe(true);
    const row = await (await fetch(`${origin}${RUN_LOG_ROW}?key=${encodeURIComponent(steps[1].key)}`, { headers: auth() })).json();
    expect(row).toMatchObject({ ok: true, key: steps[1].key, where: steps[1].where });
    expect(JSON.parse(row.raw)).toMatchObject({ v: 1, kind: 'chat.tool', payload: { name: 'list_project_files', status: 'asked', surface: 'companion' } });
    expect((await fetch(`${origin}${RUN_LOG_ROW}?key=bus:999999`, { headers: auth() })).status).toBe(404);
    // round R24 (slice 2): each step says what it is about, from its own record, so a node of the board lists its own lines
    const turn = steps[0].ref.turn;
    expect(turn).toMatch(/^[\w-]{6,80}$/);
    expect(steps.map((e: any) => e.ref)).toEqual([
      { turn }, { turn, tool: 'list_project_files', call: steps[1].ref.call, status: 'asked' }, { turn, tool: 'list_project_files', call: steps[1].ref.call, status: 'ran' }, { turn, status: 'answered' },
    ]);
    // (a receipt that is not a session's names no session: it carries no ref)
    expect(receipt.ref).toBeUndefined();
    // nothing in the answer names this computer's home
    expect(JSON.stringify(l)).not.toContain(homedir());
    expect(JSON.stringify(l)).not.toContain(tmpdir());
  });

  it('a turn that needs a person: the log says it waits, then who answered; what was asked is not in the log', async () => {
    const turn = fetch(`${origin}/api/chat/turn`, { method: 'POST', headers: auth(), body: JSON.stringify({ message: 'write a note', project: { root } }) }).then((x) => x.text());
    const waiting = await until((x) => x.events.some((e: any) => e.tag === 'chat.needs_you'));
    const needs = waiting.events.find((e: any) => e.tag === 'chat.needs_you');
    expect(needs).toMatchObject({ summary: 'NEEDS YOU: write_project_file waits for a person', word: 'waits on you', tone: 'attention' });
    const raw = JSON.parse((await (await fetch(`${origin}${RUN_LOG_ROW}?key=${encodeURIComponent(needs.key)}`, { headers: auth() })).json()).raw);
    expect(Object.keys(raw.payload).sort()).toEqual(['ask', 'project_id', 'surface', 'tool', 'turn', 'words']);
    const answered = await fetch(`${origin}/api/chat/answer`, { method: 'POST', headers: auth(), body: JSON.stringify({ id: raw.payload.ask, choice: 'once' }) });
    expect((await answered.json()).ok).toBe(true);
    expect(await turn).toContain('event: done');
    const l = await until((x) => x.events.filter((e: any) => e.tag === 'chat.turn.end').length === 2);
    const second = l.events.filter((e: any) => e.source === 'bus' && e.tag.startsWith('chat.')).slice(4);
    expect(second.map((e: any) => [e.tag, e.word])).toEqual([
      ['chat.turn.start', ''], ['chat.tool', 'asked'], ['chat.needs_you', 'waits on you'], ['chat.answer', 'allowed once'], ['chat.tool', 'ran'], ['chat.turn.end', 'answered'],
    ]);
    expect(second[3].summary).toBe('write_project_file: allowed once');
    expect(l.chain).toMatchObject({ state: 'verified', count: 2 });
  });
});

describe('what a row is about, from its own record (round R24, slice 2)', () => {
  const event = (source: LogEvent['source'], tag: string, raw: unknown): LogEvent => ({ key: 'k', source, at: '2026-12-09T17:00:00Z', tag, summary: '', status: { word: '', tone: 'quiet' }, raw: { where: 'x', text: typeof raw === 'string' ? raw : JSON.stringify(raw) } });

  it('a chat step names its turn, tool, call and state; a NEEDS YOU and its answer name the ask', () => {
    expect(refOf(event('bus', 'chat.tool', { kind: 'chat.tool', payload: { turn: 't1', call: 'c1', name: 'session_send', status: 'ran', words: 'session_send ran' } }))).toEqual({ turn: 't1', tool: 'session_send', call: 'c1', status: 'ran' });
    expect(refOf(event('bus', 'chat.needs_you', { kind: 'chat.needs_you', payload: { turn: 't1', ask: 'ask-1', tool: 'session_send' } }))).toEqual({ turn: 't1', tool: 'session_send', call: 'ask-1' });
    expect(refOf(event('bus', 'chat.answer', { kind: 'chat.answer', payload: { turn: 't1', ask: 'ask-1', tool: 'session_send', choice: 'deny', by: 'nobody' } }))).toEqual({ turn: 't1', tool: 'session_send', call: 'ask-1', status: 'deny' });
  });

  it('a session receipt names its session, the event, who did it and its plan; any other receipt and any other event name nothing', () => {
    const session = { kind: 'session', via: 'timmy-session@1', status: 'ok', plan_hash: 'a'.repeat(32), sources: [{ session: 's_abc12345', event: 'send', by: 'agent' }] };
    expect(refOf(event('receipt', 'session', session))).toEqual({ session: 's_abc12345', event: 'send', by: 'agent', plan: 'a'.repeat(32), status: 'ok' });
    expect(refOf(event('receipt', 'session', { ...session, status: 'denied', sources: [{ session: null, event: 'open', by: 'person' }] }))).toEqual({ event: 'open', by: 'person', plan: 'a'.repeat(32), status: 'denied' });
    expect(refOf(event('receipt', 'chat', { kind: 'chat', via: 'timmy-chat@1', sources: [{ session: 's_abc12345' }] }))).toBeUndefined();
    expect(refOf(event('bus', 'approval.required', { kind: 'approval.required', payload: { turn: 't1' } }))).toBeUndefined();
    expect(refOf(event('job', 'job.start', { id: 'j1' }))).toBeUndefined();
  });

  it('a record that is not JSON, or whose fields are not plain short words, names nothing of them', () => {
    expect(refOf(event('bus', 'chat.tool', '{"kind":"chat.tool","payload":{"turn":"t1"'))).toBeUndefined();
    expect(refOf(event('bus', 'chat.tool', { payload: { turn: 'x'.repeat(200), name: 'a\u0007b', call: 7, status: ['ran'] } }))).toBeUndefined();
    expect(refOf(event('bus', 'chat.tool', { payload: 'not an object' }))).toBeUndefined();
  });
});

describe('the recorder keeps the home out of the store', () => {
  it('an error whose words name a file under the home is written with the home as ~', () => {
    const wrote: Array<Record<string, unknown>> = [];
    const tap = chatRecorder({ write: (_k, payload) => wrote.push(payload) })({ user: { id: 'operator', operator: true }, root: join(homedir(), 'work', 'demo'), env: { HOME: homedir() } });
    tap('error', { words: `The turn failed: ENOENT: no such file or directory, open '${join(homedir(), 'work', 'demo', 'x.txt')}'.` });
    expect(wrote).toHaveLength(1);
    expect(String(wrote[0].words)).not.toContain(homedir());
    expect(String(wrote[0].words)).toMatch(/open '~\/work\/demo\/x\.txt'/);
  });
});
