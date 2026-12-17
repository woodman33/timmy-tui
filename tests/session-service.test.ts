/**
 * Round R22: the session service's rules, with a FAKE engine (tests/helpers/fake-session-engine.ts: no terminal, no
 * program). REAL: the plan, the approval check (an injected consumer stands for `timmy approve`'s store), the session
 * records on disk, the pending-plan list, and signed receipts in this test's own store. The real tmux engine is
 * exercised in tests/session-tmux.test.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { SESSION_REFUSED_EXIT, SESSION_SCHEMA, SESSION_VIA } from '../src/session/contract.js';
import {
  closeSession, interruptSession, keysToSession, listSessions, makePlan, openSession, pendingPlans, readSession, sendToSession,
  sessionsDir, showSession, waitSession, type SessionOpts,
} from '../src/session/service.js';
import { parseSessionArgs, sessionDo } from '../src/session/cli.js';
import { readChain, receiptsPath, verifyChain } from '../src/utils/receipts.js';
import { FakeSessionEngine } from './helpers/fake-session-engine.js';

const roots: string[] = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
const project = (): string => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'session-svc-')); roots.push(r); return r; };

const sealed = () => readChain('runs').filter((r) => r.kind === 'session');
const fact = (r: { sources?: unknown[] }): Record<string, unknown> => (r.sources?.[0] ?? {}) as Record<string, unknown>;
const TOKEN = 'FAKE-approval-token';
/** Stands for `timmy approve`: accepts TOKEN for one plan hash, once. */
const approvals = (hash: string) => {
  const seen: Array<[string, string]> = [];
  let used = false;
  const consume = (token: string, planHash: string) => {
    seen.push([token, planHash]);
    if (token !== TOKEN) return { ok: false, note: 'unknown approval token' };
    if (planHash !== hash) return { ok: false, note: 'approval is for a different plan' };
    if (used) return { ok: false, note: 'approval already used' };
    used = true;
    return { ok: true };
  };
  return { consume, seen };
};
const person = (engine: FakeSessionEngine, more: SessionOpts = {}): SessionOpts => ({ by: 'person', engine, env: {}, ...more });
const agent = (engine: FakeSessionEngine, more: SessionOpts = {}): SessionOpts => ({ by: 'agent', engine, env: {}, ...more });
const idOf = (said: { json: Record<string, unknown> }): string => String(said.json.id);

describe('opening', () => {
  it('a person opens a program: the engine gets its argv, an absolute folder and the session id; the record is private; one receipt', () => {
    const root = project();
    fs.mkdirSync(path.join(root, 'work'));
    const engine = new FakeSessionEngine();
    const said = openSession({ program: ['/bin/sh', '-c', 'echo hi'], cwd: 'work' }, root, person(engine));
    expect(said.code).toBe(0);
    const id = idOf(said);
    expect(id).toMatch(/^s_[a-z0-9]{8,24}$/);
    expect(engine.opened).toHaveLength(1);
    expect(engine.opened[0]!.program).toEqual(['/bin/sh', '-c', 'echo hi']);
    expect(engine.opened[0]!.cwd).toBe(path.join(fs.realpathSync(root), 'work'));
    expect(engine.opened[0]!.env.TIMMY_SESSION_ID).toBe(id);
    expect(said.lines.join('\n')).toMatch(/opened s_\w+ · tmux · sh · folder work/);
    expect(said.lines.join('\n')).toContain('FAKE attach timmy-s-');

    const file = path.join(sessionsDir(root), `${id}.json`);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ schema: SESSION_SCHEMA, id, state: 'open', opened_by: 'person', sends: 0, plan: { agents: false, cwd: 'work' } });

    const rs = sealed();
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ kind: 'session', status: 'ok', via: SESSION_VIA, policy: 'human-gated', plan_hash: said.json.plan_hash, project: path.basename(root) });
    expect(rs[0]!.subject).toBe(`session.open · ${id} · sh`);
    // the receipt names the program and hashes its argv; the argv itself is not in it
    expect(fact(rs[0]!)).toMatchObject({ session: id, event: 'open', by: 'person', engine: 'tmux', program: 'sh', words: 3, folder: 'work', agents: false, engine_version: 'FAKE engine 0' });
    expect(JSON.stringify(rs[0])).not.toContain('echo hi');
    expect(verifyChain('runs').ok).toBe(true);
  });

  it('a usage error opens nothing and seals nothing', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    expect(openSession({}, root, person(engine)).code).toBe(2);
    expect(openSession({ program: ['x'], cwd: '..' }, root, person(engine)).code).toBe(2);
    expect(engine.opened).toHaveLength(0);
    expect(sealed()).toHaveLength(0);
    expect(fs.existsSync(sessionsDir(root))).toBe(false);
  });

  it('an engine the contract only names is refused in words; read_only is refused by an engine that cannot enforce it', () => {
    const root = project();
    for (const engine of ['zellij', 'rmux', 'hc', 'acp', 'acpx', 'cloudroom', 'pi-durable']) {
      const said = openSession({ program: ['x'], engine }, root, { by: 'person', env: {} });
      expect(said.code, engine).toBe(1);
      expect(said.lines[0], engine).toMatch(/named in the contract and not built yet; this build opens sessions on tmux/);
    }
    const fake = new FakeSessionEngine();
    const ro = openSession({ program: ['x'], mode: 'read_only' }, root, person(fake));
    expect(ro.code).toBe(1);
    expect(ro.lines[0]).toMatch(/cannot enforce read_only, so it does not offer it/);
    expect(fake.opened).toHaveLength(0);
    expect(sealed()).toHaveLength(0);
  });

  it('an engine that is not available, or that fails to start the program, says so; a failed start is sealed as failed', () => {
    const root = project();
    const off = new FakeSessionEngine();
    off.on = false;
    expect(openSession({ program: ['x'] }, root, person(off))).toMatchObject({ code: 1, lines: ['the FAKE engine is off'] });
    expect(sealed()).toHaveLength(0);
    const broken = new FakeSessionEngine();
    broken.failOpen = 'FAKE: could not start';
    const said = openSession({ program: ['x'] }, root, person(broken));
    expect(said.code).toBe(1);
    expect(said.lines[0]).toBe('not opened: tmux said: FAKE: could not start');
    expect(sealed().map((r) => [r.status, r.error_class])).toEqual([['failed', 'exec']]);
    expect(listSessions(root, person(broken)).json.sessions).toEqual([]);
  });
});

describe('an agent opens only what a person approved', () => {
  it('with no token: refused (exit 20), sealed as denied, and the plan is kept for the person to read', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const said = openSession({ program: ['/bin/sh'] }, root, agent(engine));
    expect(said.code).toBe(SESSION_REFUSED_EXIT);
    expect(engine.opened).toHaveLength(0);
    const hash = String(said.json.plan_hash);
    expect(said.json.approve_command).toBe(`timmy approve ${hash}`);
    expect(said.lines.join('\n')).toMatch(/an agent needs an approval a person minted for this plan/);
    expect(sealed().map((r) => [r.status, r.error_class, r.plan_hash])).toEqual([['denied', 'approval', hash]]);
    expect(sealed()[0]!.decisions).toEqual([{ decision: 'session.open', effect: 'deny', tier: 'session', reason: 'an agent asked to open a session with no approval token' }]);
    const waiting = pendingPlans(root);
    expect(waiting.map((q) => q.plan_hash)).toEqual([hash]);
    expect(waiting[0]!.plan).toMatchObject({ program: ['/bin/sh'], agents: true, ttl_minutes: 60, max_sends: 50 });
    expect(fs.statSync(path.join(sessionsDir(root), 'plans', `${hash}.json`)).mode & 0o777).toBe(0o600);
  });

  it('with the person\'s token for this exact plan: opened, sealed with why, and the plan no longer waits', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const made = makePlan({ program: ['/bin/sh'], ttl: 10, maxSends: 2 }, root, { by: 'agent' });
    if ('error' in made) throw new Error(made.error);
    openSession({ program: ['/bin/sh'], ttl: 10, maxSends: 2 }, root, agent(engine)); // asked once, with no token
    expect(pendingPlans(root)).toHaveLength(1);
    const a = approvals(made.hash);
    const said = openSession({ program: ['/bin/sh'], ttl: 10, maxSends: 2, approval: TOKEN }, root, agent(engine, { consume: a.consume }));
    expect(said.code).toBe(0);
    expect(a.seen).toEqual([[TOKEN, made.hash]]);
    expect(engine.opened).toHaveLength(1);
    expect(pendingPlans(root)).toEqual([]);
    const rs = sealed();
    expect(rs.map((r) => r.status)).toEqual(['denied', 'ok']);
    expect(rs[1]!.decisions).toEqual([{ decision: 'session.open', effect: 'allow', tier: 'session', reason: 'a person approved this exact plan' }]);
    expect(fact(rs[1]!)).toMatchObject({ by: 'agent', agents: true });
    expect(showSession(idOf(said), root, agent(engine)).json).toMatchObject({ opened_by: 'agent', agents: true });
  });

  it('a token for another plan, a wrong token and a used token are each refused and open nothing', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const made = makePlan({ program: ['/bin/sh'] }, root, { by: 'agent' });
    if ('error' in made) throw new Error(made.error);
    const a = approvals(made.hash);
    // the same token, a different plan (one more word in the program)
    const other = openSession({ program: ['/bin/sh', '-x'], approval: TOKEN }, root, agent(engine, { consume: a.consume }));
    expect(other.code).toBe(SESSION_REFUSED_EXIT);
    expect(other.lines[0]).toMatch(/approval is for a different plan/);
    expect(openSession({ program: ['/bin/sh'], approval: 'guess' }, root, agent(engine, { consume: a.consume })).code).toBe(SESSION_REFUSED_EXIT);
    expect(engine.opened).toHaveLength(0);
    expect(openSession({ program: ['/bin/sh'], approval: TOKEN }, root, agent(engine, { consume: a.consume })).code).toBe(0);
    const again = openSession({ program: ['/bin/sh'], approval: TOKEN }, root, agent(engine, { consume: a.consume }));
    expect(again.code).toBe(SESSION_REFUSED_EXIT);
    expect(again.lines[0]).toMatch(/approval already used/);
    expect(engine.opened).toHaveLength(1);
    expect(sealed().map((r) => r.status)).toEqual(['denied', 'denied', 'ok', 'denied']);
  });

  it('a person at the CLI needs no token, and one they pass is not spent', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const a = approvals('none');
    expect(openSession({ program: ['x'], approval: TOKEN }, root, person(engine, { consume: a.consume })).code).toBe(0);
    expect(a.seen).toEqual([]);
  });

  it('a plan an agent asked for waits a day, and a file that no longer matches its hash is not listed', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const t0 = Date.parse('2026-12-07T10:00:00Z');
    const said = openSession({ program: ['x'] }, root, agent(engine, { now: () => t0 }));
    const hash = String(said.json.plan_hash);
    expect(pendingPlans(root, t0 + 23 * 3600_000).map((q) => q.plan_hash)).toEqual([hash]);
    const file = path.join(sessionsDir(root), 'plans', `${hash}.json`);
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...kept, plan: { ...kept.plan, program: ['something-else'] } }));
    expect(pendingPlans(root, t0)).toEqual([]);
    fs.writeFileSync(file, JSON.stringify(kept));
    expect(pendingPlans(root, t0 + 25 * 3600_000)).toEqual([]);
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe('who may use a session', () => {
  it('a session a person opened for themselves cannot be read, typed into, interrupted or closed by an agent', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'] }, root, person(engine)));
    engine.screen = 'a secret on the screen\n';
    const tries = [
      sendToSession(id, 'hello', true, root, agent(engine)), keysToSession(id, ['Enter'], root, agent(engine)), interruptSession(id, root, agent(engine)),
      readSession(id, 40, root, agent(engine)), closeSession(id, root, agent(engine)),
    ];
    for (const t of tries) {
      expect(t.code).toBe(SESSION_REFUSED_EXIT);
      expect(t.lines[0]).toMatch(/opened by a person for their own use/);
      expect(JSON.stringify(t.json)).not.toContain('a secret on the screen');
    }
    expect(engine.sent).toEqual([]);
    expect(engine.pressed).toEqual([]);
    expect(engine.interrupts).toBe(0);
    expect(engine.closes).toBe(0);
    // each refused act is sealed (a read changes nothing and seals nothing)
    expect(sealed().slice(1).map((r) => [fact(r).event, r.status, r.error_class])).toEqual([
      ['send', 'denied', 'session_person_only'], ['keys', 'denied', 'session_person_only'], ['interrupt', 'denied', 'session_person_only'], ['close', 'denied', 'session_person_only'],
    ]);
    // an agent still sees that it exists, and nothing of its screen
    expect(listSessions(root, agent(engine)).json.sessions).toMatchObject([{ id, agents: false }]);
    // the person is not limited by any of it
    expect(sendToSession(id, 'mine', true, root, person(engine)).code).toBe(0);
    expect(readSession(id, 40, root, person(engine)).json.screen).toContain('a secret on the screen');
  });

  it('--allow-agents: an agent types until the send limit, then is refused; interrupting, reading and closing are never refused', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'], allowAgents: true, maxSends: 2 }, root, person(engine)));
    expect(sendToSession(id, 'one', true, root, agent(engine)).json.sends).toBe(1);
    expect(keysToSession(id, ['Enter'], root, agent(engine)).json.sends).toBe(2);
    const third = sendToSession(id, 'three', true, root, agent(engine));
    expect(third.code).toBe(SESSION_REFUSED_EXIT);
    expect(third.lines[0]).toMatch(/its 2 approved sends are used/);
    expect(keysToSession(id, ['Enter'], root, agent(engine)).code).toBe(SESSION_REFUSED_EXIT);
    expect(engine.sent.map((s) => s.text)).toEqual(['one']);
    // a person's own typing is sealed and is not counted against the agents' limit
    expect(sendToSession(id, 'mine', true, root, person(engine)).json.sends).toBe(2);
    expect(interruptSession(id, root, agent(engine)).code).toBe(0);
    expect(readSession(id, 40, root, agent(engine)).code).toBe(0);
    expect(closeSession(id, root, agent(engine)).code).toBe(0);
    expect(engine.interrupts).toBe(1);
    expect(engine.closes).toBe(1);
  });

  it('after its minutes an agent can no longer type; it can still read, interrupt and close', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const t0 = Date.parse('2026-12-07T10:00:00Z');
    const id = idOf(openSession({ program: ['x'], allowAgents: true, ttl: 5 }, root, person(engine, { now: () => t0 })));
    expect(sendToSession(id, 'in time', true, root, agent(engine, { now: () => t0 + 5 * 60_000 })).code).toBe(0);
    const late = sendToSession(id, 'late', true, root, agent(engine, { now: () => t0 + 5 * 60_000 + 1 }));
    expect(late.code).toBe(SESSION_REFUSED_EXIT);
    expect(late.lines[0]).toMatch(/its 5 approved minutes are over/);
    expect(sealed().at(-1)).toMatchObject({ status: 'denied', error_class: 'session_ttl' });
    expect(readSession(id, 40, root, agent(engine, { now: () => t0 + 3600_000 })).code).toBe(0);
    expect(interruptSession(id, root, agent(engine, { now: () => t0 + 3600_000 })).code).toBe(0);
    expect(sendToSession(id, 'still mine', true, root, person(engine, { now: () => t0 + 3600_000 })).code).toBe(0);
    expect(closeSession(id, root, agent(engine, { now: () => t0 + 3600_000 })).code).toBe(0);
  });
});

describe('what is sealed, and what never is', () => {
  it('a send is sealed with the size and hash of its text, never the text; reads and waits seal nothing', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'] }, root, person(engine)));
    const TEXT = 'a prompt that must not be written anywhere: FAKE-SECRET-IN-TEXT';
    expect(sendToSession(id, TEXT, true, root, person(engine)).code).toBe(0);
    expect(engine.sent).toEqual([{ text: TEXT, enter: true }]);
    readSession(id, 10, root, person(engine));
    await waitSession(id, { quietMs: 100, timeoutS: 1 }, root, person(engine, { sleep: async () => {} }));
    const rs = sealed();
    expect(rs.map((r) => fact(r).event)).toEqual(['open', 'send']);
    expect(fact(rs[1]!)).toMatchObject({ bytes: Buffer.byteLength(TEXT), enter: true, text_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(fs.readFileSync(receiptsPath('runs'), 'utf8')).not.toContain('FAKE-SECRET-IN-TEXT');
    expect(fs.readFileSync(path.join(sessionsDir(root), `${id}.json`), 'utf8')).not.toContain('FAKE-SECRET-IN-TEXT');
    expect(verifyChain('runs').ok).toBe(true);
  });

  it('a route\'s key reaches the program\'s environment and nothing else: not the record, not a receipt, not what is printed', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const KEY = 'FAKE-openrouter-key-value';
    const said = openSession({ program: ['x'], route: 'openrouter:vendor/some-model' }, root, person(engine, { env: { OPENROUTER_API_KEY: KEY, OTHER: 'kept' } }));
    expect(said.code).toBe(0);
    const id = idOf(said);
    expect(engine.opened[0]!.env).toMatchObject({
      OPENAI_API_KEY: KEY, OPENAI_BASE_URL: 'https://openrouter.ai/api/v1', OPENAI_API_BASE: 'https://openrouter.ai/api/v1', OPENAI_MODEL: 'vendor/some-model',
      TIMMY_SESSION_ENDPOINT: 'openrouter', TIMMY_SESSION_MODEL: 'vendor/some-model', OTHER: 'kept',
    });
    const everything = [said.lines.join('\n'), JSON.stringify(said.json), fs.readFileSync(receiptsPath('runs'), 'utf8'), fs.readFileSync(path.join(sessionsDir(root), `${id}.json`), 'utf8'), JSON.stringify(showSession(id, root, person(engine)))].join('\n');
    expect(everything).not.toContain(KEY);
    expect(fact(sealed()[0]!)).toMatchObject({ route: { endpoint: 'openrouter', model: 'vendor/some-model' }, env_names: ['OPENAI_API_BASE', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL', 'TIMMY_SESSION_ENDPOINT', 'TIMMY_SESSION_MODEL'] });
    // harness and model are sealed apart: the model on the receipt's own field, the program in its facts
    expect(sealed()[0]).toMatchObject({ model_requested: 'vendor/some-model' });
    expect(said.lines.join('\n')).toMatch(/route openrouter:vendor\/some-model .*whether it reads them is the program's own behavior/);
  });

  it('a route\'s key is looked up in the saved keys too, and the program still gets its route\'s key only (round R26)', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const VENICE = 'FAKE-venice-key-saved-in-the-timmy-home'; const HF = 'FAKE-hf-token-saved-in-the-timmy-home'; const LICENCE = 'FAKE-tldraw-licence-saved';
    // `env`: what the person's shell set. `keys`: where a route's key is looked up (the saved keys, the environment's on top).
    const env = { PATH: process.env.PATH, OTHER: 'kept' };
    const keys = { ...env, VENICE_API_KEY: VENICE, HF_TOKEN: HF, TLDRAW_LICENSE_KEY: LICENCE, ROBOFLOW_API_KEY: 'FAKE-roboflow-saved' };
    const said = openSession({ program: ['x'], route: 'venice:some-model' }, root, person(engine, { env, keys }));
    expect(said.code).toBe(0);
    const given = engine.opened[0]!.env;
    expect(given).toMatchObject({ OPENAI_API_KEY: VENICE, OPENAI_BASE_URL: 'https://api.venice.ai/api/v1', TIMMY_SESSION_ENDPOINT: 'venice', OTHER: 'kept' });
    // the saved keys of other providers, the licence, and this route's key under its own name are not the program's to read
    for (const name of ['VENICE_API_KEY', 'HF_TOKEN', 'TLDRAW_LICENSE_KEY', 'ROBOFLOW_API_KEY']) expect(given[name], name).toBeUndefined();
    expect(JSON.stringify(given)).not.toContain(HF);
    expect(JSON.stringify(given)).not.toContain(LICENCE);
    // without the lookup, the environment alone is asked, as before
    const bare = openSession({ program: ['x'], route: 'venice:some-model' }, root, person(new FakeSessionEngine(), { env }));
    expect(bare).toMatchObject({ code: 1, json: { missing_env: 'VENICE_API_KEY' } });
  });

  it('a route whose key variable is empty starts nothing and names the variable', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const said = openSession({ program: ['x'], route: 'venice:m' }, root, person(engine));
    expect(said).toMatchObject({ code: 1, json: { missing_env: 'VENICE_API_KEY' } });
    expect(said.lines[0]).toBe('the venice route needs VENICE_API_KEY: save it (timmy keys, or the app\'s Models page) or set it in the environment Timmy runs in; nothing was started');
    expect(engine.opened).toHaveLength(0);
    expect(sealed()).toHaveLength(0);
    // a local endpoint needs no key
    expect(openSession({ program: ['x'], route: 'ollama:any-local-model' }, root, person(engine)).code).toBe(0);
    expect(engine.opened[0]!.env.OPENAI_BASE_URL).toBe('http://127.0.0.1:11434/v1');
  });

  it('a session whose record cannot be written is not left running: its terminal is ended and the failure is sealed', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    // a file where the sessions folder would be: the record cannot be written
    fs.mkdirSync(path.join(root, '.timmy'), { recursive: true });
    fs.writeFileSync(path.join(root, '.timmy', 'sessions'), 'not a folder');
    const said = openSession({ program: ['x'] }, root, person(engine));
    expect(said.code).toBe(1);
    expect(said.lines[0]).toMatch(/not opened: its record could not be written .*; the terminal that had started was ended/);
    expect(engine.opened).toHaveLength(1);
    expect(engine.closes).toBe(1);
    expect(sealed().map((r) => [r.status, r.error_class])).toEqual([['failed', 'exec']]);
  });

  it('a harness opened by name carries the note about a program\'s own first-run helpers', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const said = openSession({ harness: 'rig' }, root, person(engine));
    expect(said.code).toBe(0);
    expect(engine.opened[0]!.program).toEqual(['rig']);
    expect(said.lines.join('\n')).toMatch(/note: a program's own first run may install its own background helpers/);
    expect(sealed()[0]!.subject).toMatch(/· rig$/);
    expect(fact(sealed()[0]!)).toMatchObject({ harness: 'rig', program: 'rig' });
  });
});

describe('a session\'s life', () => {
  it('its program ending is seen on the next look: ended, with its status; typing is refused in words, its last screen stays readable', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'] }, root, person(engine)));
    engine.screen = 'last words\n';
    engine.exited = true;
    engine.exitStatus = 3;
    expect(showSession(id, root, person(engine)).json).toMatchObject({ state: 'ended', exit_status: 3 });
    const typed = sendToSession(id, 'too late', true, root, person(engine));
    expect(typed.code).toBe(1);
    expect(typed.lines[0]).toBe('not done: its program has ended (status 3); read its last screen, then close it');
    expect(readSession(id, 5, root, person(engine)).json).toMatchObject({ state: 'ended', exit_status: 3, screen: 'last words' });
    const closed = closeSession(id, root, person(engine));
    expect(closed.lines[0]).toMatch(/closed s_\w+ \(it was ended\)/);
    expect(sealed().at(-1)).toMatchObject({ status: 'ok', exit_code: 3 });
    expect(fact(sealed().at(-1)!)).toMatchObject({ event: 'close', was: 'ended', exit_status: 3, last_screen_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(closeSession(id, root, person(engine)).lines[0]).toMatch(/was already closed/);
    expect(engine.closes).toBe(1);
    expect(readSession(id, 5, root, person(engine)).code).toBe(1);
  });

  it('a terminal that is gone is said to be lost, not guessed at', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'] }, root, person(engine)));
    engine.held = false;
    expect(listSessions(root, person(engine)).json.sessions).toMatchObject([{ id, state: 'lost' }]);
    expect(sendToSession(id, 'x', true, root, person(engine)).lines[0]).toMatch(/its terminal is gone/);
    expect(readSession(id, 5, root, person(engine)).code).toBe(1);
    expect(closeSession(id, root, person(engine)).json).toMatchObject({ state: 'closed', was: 'lost' });
    expect(fact(sealed().at(-1)!)).toMatchObject({ was: 'lost', last_screen_sha256: null });
  });

  it('ls lists what is open, ended or lost, and a closed session for a day; --all lists every one', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const t0 = Date.parse('2026-12-07T10:00:00Z');
    const first = idOf(openSession({ program: ['x'] }, root, person(engine, { now: () => t0 })));
    closeSession(first, root, person(engine, { now: () => t0 + 60_000 }));
    engine.held = true;
    const second = idOf(openSession({ program: ['y'] }, root, person(engine, { now: () => t0 + 120_000 })));
    const soon = listSessions(root, person(engine, { now: () => t0 + 3600_000 }));
    expect(soon.json).toMatchObject({ not_listed: 0, sessions: [{ id: first, state: 'closed' }, { id: second, state: 'open' }] });
    const later = listSessions(root, person(engine, { now: () => t0 + 25 * 3600_000 }));
    expect(later.json).toMatchObject({ not_listed: 1, sessions: [{ id: second, state: 'open' }] });
    expect(later.lines.at(-1)).toBe('1 closed more than a day ago is not listed (timmy session ls --all)');
    const all = listSessions(root, person(engine, { now: () => t0 + 25 * 3600_000 }), true);
    expect((all.json.sessions as Array<{ id: string }>).map((r) => r.id)).toEqual([first, second]);
    expect(all.json.not_listed).toBe(0);
  });

  it('an id that is not this project\'s is not found; an id that is not an id reads no file', () => {
    const root = project();
    const engine = new FakeSessionEngine();
    expect(showSession('s_notthisproject1', root, person(engine))).toMatchObject({ code: 1 });
    fs.mkdirSync(sessionsDir(root), { recursive: true });
    fs.writeFileSync(path.join(root, '.timmy', 'outside.json'), JSON.stringify({ schema: SESSION_SCHEMA, id: '../outside' }));
    expect(showSession('../outside', root, person(engine)).code).toBe(1);
    expect(readSession('../outside', 5, root, person(engine)).code).toBe(1);
  });
});

describe('waiting', () => {
  /** A clock the test moves, and a sleep that moves it and lets the test change the screen. */
  const clock = (engine: FakeSessionEngine, steps: Array<(e: FakeSessionEngine) => void> = []) => {
    let t = 1_000_000;
    let i = 0;
    return { now: () => t, sleep: async (ms: number) => { t += ms; steps[i]?.(engine); i += 1; } };
  };

  it('quiet: returns once the screen has stopped changing for the asked time, not before', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'] }, root, person(engine)));
    const c = clock(engine, [(e) => { e.screen += 'a\n'; }, (e) => { e.screen += 'b\n'; }, (e) => { e.screen += 'c\n'; }]);
    const said = await waitSession(id, { quietMs: 600, timeoutS: 30 }, root, person(engine, c));
    expect(said.code).toBe(0);
    expect(said.json).toMatchObject({ reason: 'quiet', state: 'open' });
    // three changes 200 ms apart, then 600 ms with none
    expect(said.json.waited_ms).toBe(1200);
    expect(said.lines[0]).toMatch(/quiet for 600 ms/);
  });

  it('a pattern: returns when it shows, even while the screen keeps changing', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'] }, root, person(engine)));
    const c = clock(engine, [(e) => { e.screen += 'working\n'; }, (e) => { e.screen += 'ready> \n'; }, (e) => { e.screen += 'more\n'; }]);
    const said = await waitSession(id, { match: 'ready>$', timeoutS: 30 }, root, person(engine, c));
    expect(said.json).toMatchObject({ reason: 'match', waited_ms: 400 });
    expect(await waitSession(id, { match: '(', timeoutS: 1 }, root, person(engine, c))).toMatchObject({ code: 2 });
  });

  it('the program ending ends every wait, with its status, and the session is then ended', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'] }, root, person(engine)));
    const c = clock(engine, [() => {}, (e) => { e.exited = true; e.exitStatus = 0; }]);
    const said = await waitSession(id, { exit: true, timeoutS: 30 }, root, person(engine, c));
    expect(said).toMatchObject({ code: 0, json: { reason: 'exit', exit_status: 0, state: 'ended' } });
    expect(showSession(id, root, person(engine)).json.state).toBe('ended');
  });

  it('not yet: a wait that runs out says so and is not a success; bad limits are usage errors', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const id = idOf(openSession({ program: ['x'] }, root, person(engine)));
    const c = clock(engine, Array.from({ length: 50 }, () => (e: FakeSessionEngine) => { e.screen += '.\n'; }));
    const said = await waitSession(id, { quietMs: 5000, timeoutS: 2 }, root, person(engine, c));
    expect(said).toMatchObject({ code: 1, json: { ok: false, reason: 'timeout', waited_ms: 2000 } });
    expect(said.lines[0]).toMatch(/not yet after 2 s/);
    for (const w of [{ timeoutS: 0 }, { timeoutS: 601 }, { quietMs: 50 }, { quietMs: 60_001 }, { match: '' }, { match: 'x'.repeat(201) }]) {
      expect((await waitSession(id, w, root, person(engine, c))).code, JSON.stringify(w)).toBe(2);
    }
  });
});

describe('timmy session, the verbs (one runner for the CLI and the MCP tools)', () => {
  const run = async (root: string, opts: SessionOpts & { stdin?: () => string }, ...argv: string[]) => {
    const p = parseSessionArgs(argv);
    if ('error' in p) throw new Error(p.error);
    return sessionDo(p, root, opts);
  };

  it('plan starts nothing; open, send, keys, read, ls, show and close go through the same service', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const planned = await run(root, person(engine), 'plan', '--route', 'ollama:m', '--', 'prog', '--json');
    expect(planned.code).toBe(0);
    expect(planned.lines.join('\n')).toMatch(/program {2}prog --json[\s\S]*Nothing started/);
    expect(engine.opened).toHaveLength(0);
    const opened = await run(root, person(engine), 'open', '--route', 'ollama:m', '--', 'prog', '--json');
    expect(opened.json.plan_hash).toBe(planned.json.plan_hash);
    expect(engine.opened[0]!.program).toEqual(['prog', '--json']);
    const id = idOf(opened);
    expect((await run(root, person(engine), 'send', id, 'two', 'words')).code).toBe(0);
    expect((await run(root, person(engine), 'send', id, '--no-enter', '--', '--starts-with-a-dash')).code).toBe(0);
    expect((await run(root, person(engine, { stdin: () => 'line one\nline two\n' } as SessionOpts), 'send', id, '--stdin')).code).toBe(0);
    expect(engine.sent).toEqual([{ text: 'two words', enter: true }, { text: '--starts-with-a-dash', enter: false }, { text: 'line one\nline two', enter: true }]);
    expect((await run(root, person(engine), 'keys', id, 'Escape', 'C-c')).code).toBe(0);
    expect(engine.pressed).toEqual([['Escape', 'C-c']]);
    expect((await run(root, person(engine), 'read', id, '--lines', '2')).json.lines).toBe(2);
    expect((await run(root, person(engine), 'ls')).lines[0]).toMatch(new RegExp(`^${id}  open    tmux  prog  ollama:m  person only$`));
    expect((await run(root, person(engine), 'show', id)).lines.join('\n')).toMatch(/route {4}ollama:m/);
    expect((await run(root, person(engine), 'interrupt', id)).code).toBe(0);
    expect((await run(root, person(engine), 'close', id)).code).toBe(0);
    expect(sealed().map((r) => fact(r).event)).toEqual(['open', 'send', 'send', 'send', 'keys', 'interrupt', 'close']);
  });

  it('engines, harnesses and endpoints describe; they start nothing and print no key', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const KEY = 'FAKE-venice-key-value';
    const env = { PATH: '', VENICE_API_KEY: KEY };
    const engines = await run(root, person(engine, { env }), 'engines');
    expect(engines.lines[0]).toMatch(/^tmux {8}built · available \(FAKE engine 0\) · send, keys, read, wait_quiet, wait_match, wait_exit, interrupt, attach$/);
    expect(engines.lines.slice(1).every((l) => / named only · /.test(l))).toBe(true);
    const harnesses = await run(root, person(engine, { env }), 'harnesses');
    expect((harnesses.json.harnesses as Array<{ id: string; on_path: boolean }>).every((h) => h.on_path === false)).toBe(true);
    expect(harnesses.lines.at(-1)).toMatch(/On PATH means the program was found, not that it works/);
    const endpoints = await run(root, person(engine, { env }), 'endpoints');
    expect(endpoints.json.endpoints).toMatchObject([
      { id: 'ollama', key_env: null, key_set: null }, { id: 'openrouter', key_set: false }, { id: 'venice', key_env: 'VENICE_API_KEY', key_set: true }, { id: 'huggingface', key_set: false },
      // round R23: an id that goes into the address is named and said to be set or not, and the listed address keeps its placeholder
      { id: 'orcarouter', key_env: 'ORCAROUTER_API_KEY', key_set: false },
      { id: 'anonrouter', key_env: 'ANONROUTER_API_KEY', key_set: false },
      { id: 'cloudflare', key_env: 'CLOUDFLARE_API_TOKEN', key_set: false, url_env: 'CLOUDFLARE_ACCOUNT_ID', url_env_set: false, base_url: 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1' },
    ]);
    expect(JSON.stringify([engines, harnesses, endpoints])).not.toContain(KEY);
    expect(engine.opened).toHaveLength(0);
    expect(sealed()).toHaveLength(0);
  });

  it('pending lists what agents asked for, with the command that approves each', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    expect((await run(root, person(engine), 'pending')).lines).toEqual(['no plans are waiting for approval in this project']);
    const asked = await run(root, agent(engine), 'plan', '--', 'prog', 'arg with space');
    expect(asked.json.approve_command).toBe(`timmy approve ${asked.json.plan_hash}`);
    const list = await run(root, person(engine), 'pending');
    expect(list.lines.join('\n')).toContain(`plan ${asked.json.plan_hash}`);
    expect(list.lines.join('\n')).toContain('program  prog "arg with space"');
    expect(list.lines.join('\n')).toContain(`approve with: timmy approve ${asked.json.plan_hash}`);
    // a person's own plan is not a request: it is not kept
    await run(root, person(engine), 'plan', '--', 'mine');
    expect((await run(root, person(engine), 'pending')).json.pending).toHaveLength(1);
  });

  it('ls --all is the same list with the old closed ones; an engine that cannot tell says a plan is startable', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    expect((await run(root, person(engine), 'ls', '--all')).json).toMatchObject({ sessions: [], not_listed: 0 });
    // the FAKE engine has no way to look for a program, so it claims nothing about one
    expect((await run(root, person(engine), 'plan', '--', 'whatever')).json).toMatchObject({ startable: true });
  });
});
