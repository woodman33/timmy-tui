/**
 * Round R23: the Master page's routes (src/companion/master.ts) on a real HTTP server, with REAL tmux (skipped, by name,
 * on a machine with none). The programs are /bin/sh: no harness and no model runs here, and every session this file
 * opens is closed (its own tmux server ended) in afterEach.
 *
 * What is checked: the state answers what a session can use without a path or a key's value; the operator opens, types
 * into, reads and closes a session through the session service (the receipts are the service's own); an account that is
 * not the operator is refused; an act that did not come from a page on this computer is refused and starts nothing; a
 * model route with no key starts nothing and names the missing variable; the project's skills are read from inside it.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MASTER_STATE, NOT_HERE, NOT_OPERATOR, SKILL_TEXT_MAX, fromThisComputer, mountMaster, projectSkills, readSkill, sessionReceipts, skillWords,
} from '../src/companion/master.js';
import { closeSession, listSessions, pendingPlans, proposeSession } from '../src/session/service.js';
import { readChain } from '../src/utils/receipts.js';
import { FakeSessionEngine } from './helpers/fake-session-engine.js';

const hasTmux = spawnSync('tmux', ['-V'], { encoding: 'utf8' }).status === 0;
const roots: string[] = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

function project(): string {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'master-routes-'));
  roots.push(r);
  fs.mkdirSync(path.join(r, 'skills', 'release-notes'), { recursive: true });
  fs.writeFileSync(path.join(r, 'skills', 'release-notes', 'SKILL.md'), '---\nname: Release notes\ndescription: "Write release notes from the merged changes."\n---\n\n# Release notes\n\nList the merged changes.\n');
  fs.mkdirSync(path.join(r, '.agents', 'skills', 'svix'), { recursive: true });
  fs.writeFileSync(path.join(r, '.agents', 'skills', 'svix', 'SKILL.md'), '# Svix\n\nSend webhooks with Svix.\n');
  fs.writeFileSync(path.join(r, 'skills-lock.json'), JSON.stringify({ version: 1, skills: { svix: { source: 'someone/application-skills', sourceType: 'github' }, 'only-locked': { source: 'someone/else' } } }));
  return r;
}

interface Served { origin: string; close: () => Promise<void> }
/** The routes on a server of their own: the guards pass everyone (the token and the session are the companion's to check). */
async function serve(root: string, o: { operator?: boolean; here?: boolean; env?: Record<string, string | undefined>; engine?: FakeSessionEngine } = {}): Promise<Served> {
  const app = express();
  const pass: express.RequestHandler = (_req, _res, next) => next();
  mountMaster(app, {
    withToken: pass, withUser: pass, json: express.json({ limit: '64kb' }),
    scopeOf: () => ({ principal: o.operator === false ? 'user:u1' : 'operator', operator: o.operator !== false, project: { name: path.basename(root), root }, env: { PATH: process.env.PATH, HOME: os.homedir(), ...(o.env ?? {}) } }),
    ...(o.here === undefined ? {} : { here: () => o.here! }),
    ...(o.engine ? { sessionOpts: { engine: o.engine } } : {}),
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((ok) => server.once('listening', ok));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((ok) => server.close(() => ok())) };
}
const post = async (s: Served, p: string, body: unknown = {}): Promise<{ status: number; body: any }> => {
  const r = await fetch(`${s.origin}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const get = async (s: Served, p: string): Promise<{ status: number; body: any; text: string }> => {
  const r = await fetch(`${s.origin}${p}`);
  const text = await r.text();
  return { status: r.status, body: JSON.parse(text), text };
};
/** Reads a session's screen until a pattern shows (the program is a real process: its output takes a moment). */
async function untilScreen(s: Served, id: string, pattern: RegExp, ms = 10_000): Promise<any> {
  const end = Date.now() + ms;
  for (;;) {
    const r = await get(s, `/api/master/sessions/${id}/screen?lines=60`);
    if (r.status === 200 && pattern.test(String(r.body.screen))) return r.body;
    if (Date.now() > end) throw new Error(`the screen never showed ${pattern}: ${JSON.stringify(r.body).slice(0, 300)}`);
    await new Promise((ok) => setTimeout(ok, 150));
  }
}

describe('the Master page’s words about a request and a skill (round R23)', () => {
  const req = (addr: string, host: string, headers: Record<string, string> = {}) => ({ socket: { remoteAddress: addr }, headers: { host, ...headers } }) as unknown as express.Request;

  it('a request is from this computer only when its socket, its address and its path all say so', () => {
    expect(fromThisComputer(req('127.0.0.1', '127.0.0.1:3001'))).toBe(true);
    expect(fromThisComputer(req('::1', 'localhost:3001'))).toBe(true);
    expect(fromThisComputer(req('::ffff:127.0.0.1', '[::1]:3001'))).toBe(true);
    // another machine; a name that is not this machine's; a tunnel or a proxy that carried it here
    expect(fromThisComputer(req('192.0.2.10', '127.0.0.1:3001'))).toBe(false);
    expect(fromThisComputer(req('127.0.0.1', 'timmy.example.com'))).toBe(false);
    expect(fromThisComputer(req('127.0.0.1', '127.0.0.1:3001', { 'x-forwarded-for': '203.0.113.9' }))).toBe(false);
    expect(fromThisComputer(req('127.0.0.1', 'localhost:3001', { 'cf-connecting-ip': '203.0.113.9' }))).toBe(false);
    expect(fromThisComputer(req('127.0.0.1', '127.0.0.1.example.com:3001'))).toBe(false);
  });

  it('a skill’s name and description: its front matter’s, else its first heading and first line', () => {
    expect(skillWords('---\nname: Release notes\ndescription: "Write them."\n---\n\n# Other\n', 'x')).toEqual({ title: 'Release notes', about: 'Write them.' });
    expect(skillWords('# Svix\n\nSend webhooks.\n', 'x')).toEqual({ title: 'Svix', about: 'Send webhooks.' });
    expect(skillWords('', 'folder-name')).toEqual({ title: 'folder-name', about: '' });
    expect(skillWords('# A\u001b[31mred\n', 'x').title).not.toMatch(/\u001b/);
  });

  it('the project’s skills: each folder with a SKILL.md, then the names only the lock file has; nothing from outside it', () => {
    const root = project();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'master-outside-'));
    roots.push(outside);
    fs.writeFileSync(path.join(outside, 'SKILL.md'), '# Outside\n\nNOT-OF-THIS-PROJECT\n');
    fs.mkdirSync(path.join(root, 'skills', 'linked'));
    fs.symlinkSync(path.join(outside, 'SKILL.md'), path.join(root, 'skills', 'linked', 'SKILL.md'));
    fs.mkdirSync(path.join(root, 'skills', 'empty-folder'));
    const rows = projectSkills(root);
    expect(rows.map((r) => [r.id, r.present, r.where, r.source])).toEqual([
      ['release-notes', true, 'skills/release-notes', null],
      ['svix', true, '.agents/skills/svix', 'someone/application-skills'],
      ['only-locked', false, null, 'someone/else'],
    ]);
    expect(rows[0]).toMatchObject({ title: 'Release notes', about: 'Write release notes from the merged changes.' });
    expect(rows[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(root);

    const read = readSkill(root, 'release-notes');
    expect(read).toMatchObject({ ok: true, id: 'release-notes', where: 'skills/release-notes', truncated: false });
    expect((read as { text: string }).text).toContain('List the merged changes.');
    expect(readSkill(root, 'linked')).toMatchObject({ ok: false });
    expect(readSkill(root, 'only-locked')).toEqual({ ok: false, error: expect.stringMatching(/no skill "only-locked" on this computer/) });
    expect(readSkill(root, '../etc')).toMatchObject({ ok: false });
    fs.writeFileSync(path.join(root, 'skills', 'release-notes', 'SKILL.md'), `# Long\n\n${'x'.repeat(SKILL_TEXT_MAX + 500)}`);
    const long = readSkill(root, 'release-notes') as { ok: true; text: string; truncated: boolean; bytes: number };
    expect([long.truncated, long.text.length, long.bytes > SKILL_TEXT_MAX]).toEqual([true, SKILL_TEXT_MAX, true]);
  });
});

describe.skipIf(!hasTmux)('the Master page’s routes, with real tmux (round R23)', () => {
  let root = '';
  let served: Served;
  const opened: string[] = [];
  // a project of its own for every test: a session one test closed is still listed in its project for a day
  beforeEach(() => { root = project(); });
  afterEach(async () => {
    for (const id of opened.splice(0)) closeSession(id, root, { by: 'person' });
    await served?.close();
  });

  it('the state says what a session can use: engines, harnesses, model routes; a key is set or not, never shown', async () => {
    const SECRET = 'FAKE-orcarouter-key-for-this-test';
    served = await serve(root, { env: { ORCAROUTER_API_KEY: SECRET, CLOUDFLARE_ACCOUNT_ID: 'acct-fake-123' } });
    const r = await get(served, MASTER_STATE);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, operator: true, here: true, sessions: [], pending: [] });
    expect(r.body.engines.find((e: any) => e.id === 'tmux')).toMatchObject({ implemented: true, available: true, version: expect.stringMatching(/^tmux /) });
    // an engine named in the contract and not built says so; it is never offered as available
    for (const id of ['zellij', 'rmux', 'hc', 'acp', 'acpx', 'cloudroom', 'pi-durable']) expect(r.body.engines.find((e: any) => e.id === id), id).toMatchObject({ implemented: false, available: false });
    const harness = (id: string) => r.body.harnesses.find((h: any) => h.id === id);
    expect(harness('rig')).toMatchObject({ program: 'rig', evidence: 'repository' });
    expect(harness('opencode')).toMatchObject({ evidence: 'lane-table' });
    // round R23: the names read from Timmy's own code-agent table and runtime profiles
    expect(['qwen', 'claude', 'codex'].map((id) => [id, harness(id)?.evidence, harness(id)?.program])).toEqual([['qwen', 'code-agents', 'qwen'], ['claude', 'code-agents', 'claude'], ['codex', 'code-agents', 'codex']]);
    expect(['kimi', 'kilo', 'cursor', 'crush'].map((id) => [id, harness(id)?.evidence, harness(id)?.program])).toEqual([['kimi', 'runtime-profile', 'kimi'], ['kilo', 'runtime-profile', 'kilo'], ['cursor', 'runtime-profile', 'cursor-agent'], ['crush', 'runtime-profile', 'crush']]);
    for (const h of r.body.harnesses) expect(typeof h.found, h.id).toBe('boolean');
    const endpoint = (id: string) => r.body.endpoints.find((e: any) => e.id === id);
    expect(r.body.endpoints.map((e: any) => e.id)).toEqual(['ollama', 'openrouter', 'venice', 'huggingface', 'orcarouter', 'anonrouter', 'cloudflare']);
    expect(endpoint('orcarouter')).toMatchObject({ base_url: 'https://api.orcarouter.ai/v1', key_env: 'ORCAROUTER_API_KEY', key_set: true, local: false });
    // an account's id goes into the address only for the program: every listing keeps the placeholder
    expect(endpoint('cloudflare')).toMatchObject({ base_url: 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1', key_env: 'CLOUDFLARE_API_TOKEN', key_set: false, url_env: 'CLOUDFLARE_ACCOUNT_ID', url_env_set: true });
    expect(r.text).not.toContain(SECRET);
    expect(r.text).not.toContain('acct-fake-123');
    expect(r.text).not.toContain(os.homedir());
    expect(r.body.skills.map((s: any) => s.id)).toEqual(['release-notes', 'svix', 'only-locked']);
  });

  it('a limit that is not a whole number, or agents that is not true or false, is refused and opens nothing (never read as the default)', async () => {
    served = await serve(root);
    for (const bad of [{ ttl: '5' }, { ttl: 2.5 }, { maxSends: 'many' }, { maxSends: null }, { agents: 'yes' }, { agents: 1 }]) {
      const r = await post(served, '/api/master/sessions', { program: ['/bin/sh'], ...bad });
      expect([r.status, r.body.ok, typeof r.body.error], JSON.stringify(bad)).toEqual([400, false, 'string']);
      expect(r.body.error).toMatch(/^Not opened: /);
    }
    expect((await get(served, MASTER_STATE)).body.sessions).toEqual([]);
  });

  it('the operator opens a shell, types into it, reads its screen and closes it; each act is the session service’s, sealed', async () => {
    served = await serve(root);
    const made = await post(served, '/api/master/sessions', { program: ['/bin/sh'], agents: true, maxSends: 4, ttl: 30 });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ ok: true, state: 'open', plan: { engine: 'tmux', program: ['/bin/sh'], agents: true, max_sends: 4, ttl_minutes: 30, mode: 'write' } });
    const id = made.body.id as string;
    opened.push(id);
    expect(made.body.words).toMatch(new RegExp(`opened ${id} · tmux · sh`));

    const typed = await post(served, `/api/master/sessions/${id}/send`, { text: 'echo master-$((20+3))' });
    expect(typed.status).toBe(200);
    const screen = await untilScreen(served, id, /master-23/);
    expect(screen).toMatchObject({ ok: true, id, state: 'open', screen_sha256: expect.stringMatching(/^[0-9a-f]{64}$/), observed_by: expect.stringMatching(/this companion/) });
    expect(typeof screen.quiet_ms).toBe('number');
    expect(Date.parse(screen.changed_at)).toBeGreaterThan(0);
    // the same screen read again is the same observation: it changed when it was first seen, and is quiet since
    const again = (await get(served, `/api/master/sessions/${id}/screen?lines=60`)).body;
    expect([again.screen_sha256, again.changed_at]).toEqual([screen.screen_sha256, screen.changed_at]);
    // the screen is the terminal's own text: its hash is the hash of what is sent, and a path on it is not rewritten
    expect(createHash('sha256').update(again.screen as string).digest('hex')).toBe(again.screen_sha256);
    await post(served, `/api/master/sessions/${id}/send`, { text: `echo home-is-${os.homedir()}-end` });
    const homed = await untilScreen(served, id, /home-is-.*-end\n/);
    expect(homed.screen).toContain(`home-is-${os.homedir()}-end`);
    expect(createHash('sha256').update(homed.screen as string).digest('hex')).toBe(homed.screen_sha256);

    const state = (await get(served, MASTER_STATE)).body;
    expect(state.sessions).toEqual([expect.objectContaining({ id, state: 'open', engine: 'tmux', program: 'sh', agents: true, max_sends: 4, ttl_minutes: 30, opened_by: 'person', sends: 0, attach: expect.stringContaining('tmux -L timmy-s-') })]);

    expect((await post(served, `/api/master/sessions/${id}/keys`, { keys: ['Enter'] })).status).toBe(200);
    expect((await post(served, `/api/master/sessions/${id}/interrupt`)).status).toBe(200);
    const closed = await post(served, `/api/master/sessions/${id}/close`);
    expect(closed.body).toMatchObject({ ok: true, state: 'closed', was: 'open' });
    expect((await post(served, `/api/master/sessions/${id}/send`, { text: 'echo late' })).status).toBe(409);
    // its terminal is gone: its screen answers that state and no screen (a fact, not a failed request)
    const gone = await get(served, `/api/master/sessions/${id}/screen`);
    expect([gone.status, gone.body]).toEqual([200, expect.objectContaining({ ok: true, id, state: 'closed', screen: null, words: expect.stringMatching(/it is closed/) })]);

    // the receipts are the service's: open, the two sends, keys, interrupt, close, by a person; a send holds a size and a hash
    const rows = sessionReceipts(root);
    expect(rows.map((r) => [r.event, r.by, r.status, r.session])).toEqual([['open', 'person', 'ok', id], ['send', 'person', 'ok', id], ['send', 'person', 'ok', id], ['keys', 'person', 'ok', id], ['interrupt', 'person', 'ok', id], ['close', 'person', 'ok', id]]);
    expect((await get(served, MASTER_STATE)).body.receipts.map((r: any) => r.event)).toEqual(['open', 'send', 'send', 'keys', 'interrupt', 'close']);
    const chain = JSON.stringify(readChain('runs'));
    expect(chain).not.toContain('echo master-');
    expect(chain).toMatch(/"text_sha256":"[0-9a-f]{64}"/);
  });

  it('what a request does not name is refused in words, and a session this project has not is not found', async () => {
    served = await serve(root);
    expect((await post(served, '/api/master/sessions', {})).status).toBe(400);
    expect((await post(served, '/api/master/sessions', { harness: 'rig', program: ['x'] })).body.error).toMatch(/not both/);
    expect((await post(served, '/api/master/sessions', { program: 'sh -c ls' })).status).toBe(400);
    expect((await post(served, '/api/master/sessions', { harness: 'no-such-harness' })).body.error).toMatch(/no harness "no-such-harness"/);
    // a harness whose program is not on this machine starts nothing and says so
    const absent = await post(served, '/api/master/sessions', { program: ['timmy-no-such-program-r23'] });
    expect([absent.status, absent.body.ok]).toEqual([409, false]);
    expect(absent.body.words).toMatch(/nothing was started/);
    expect((await get(served, '/api/master/sessions/s_nosuchsession1/screen')).status).toBe(409);
    expect((await get(served, '/api/master/sessions/not-an-id/screen')).status).toBe(400);
    expect((await post(served, '/api/master/sessions/s_nosuchsession1/send', { text: 5 })).status).toBe(400);
    expect(listSessions(root, { by: 'person' }).json.sessions).toEqual([]);
  });

  it('a model route with no key starts nothing and names the variable; with one, the program is pointed at the route and the key is on no receipt', async () => {
    served = await serve(root);
    const noKey = await post(served, '/api/master/sessions', { program: ['/bin/sh'], route: 'orcarouter:orcarouter/auto' });
    expect([noKey.status, noKey.body.missing_env]).toEqual([409, 'ORCAROUTER_API_KEY']);
    const noAccount = await post(served, '/api/master/sessions', { program: ['/bin/sh'], route: 'cloudflare:@cf/meta/llama-3.1-8b-instruct' });
    expect([noAccount.status, noAccount.body.missing_env]).toEqual([409, 'CLOUDFLARE_ACCOUNT_ID']);
    expect((await post(served, '/api/master/sessions', { program: ['/bin/sh'], route: 'nowhere:m' })).body.error).toMatch(/no endpoint "nowhere"/);
    await served.close();

    const SECRET = 'FAKE-cloudflare-token-for-this-test';
    served = await serve(root, { env: { CLOUDFLARE_API_TOKEN: SECRET, CLOUDFLARE_ACCOUNT_ID: 'acctfake123' } });
    // an id that is not an id is never put into an address
    const odd = await serve(root, { env: { CLOUDFLARE_API_TOKEN: SECRET, CLOUDFLARE_ACCOUNT_ID: 'x/../y' } });
    expect((await post(odd, '/api/master/sessions', { program: ['/bin/sh'], route: 'cloudflare:@cf/m' })).body.missing_env).toBe('CLOUDFLARE_ACCOUNT_ID');
    await odd.close();
    const made = await post(served, '/api/master/sessions', { program: ['/bin/sh'], route: 'cloudflare:@cf/meta/llama-3.1-8b-instruct' });
    expect(made.status).toBe(200);
    const id = made.body.id as string;
    opened.push(id);
    expect(made.body.env_names).toEqual(['OPENAI_API_BASE', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL', 'TIMMY_SESSION_ENDPOINT', 'TIMMY_SESSION_MODEL']);
    await post(served, `/api/master/sessions/${id}/send`, { text: 'echo "base=$OPENAI_BASE_URL model=$OPENAI_MODEL"' });
    const screen = await untilScreen(served, id, /base=https/);
    expect(screen.screen).toContain('base=https://api.cloudflare.com/client/v4/accounts/acctfake123/ai/v1 model=@cf/meta/llama-3.1-8b-instruct');
    const answers = JSON.stringify([made.body, (await get(served, MASTER_STATE)).body, readChain('runs')]);
    expect(answers).not.toContain(SECRET);
    expect(answers).not.toContain('acctfake123');
  });

  it('an account that is not the operator reads the project’s skills and nothing of a session', async () => {
    served = await serve(root, { operator: false });
    const state = await get(served, MASTER_STATE);
    expect(state.body).toMatchObject({ ok: true, operator: false, sessionsRefused: NOT_OPERATOR, sessions: [], harnesses: [], engines: [], endpoints: [], receipts: [] });
    expect(state.body.skills.map((s: any) => s.id)).toContain('release-notes');
    const refused = await post(served, '/api/master/sessions', { program: ['/bin/sh'] });
    expect([refused.status, refused.body.error]).toEqual([403, NOT_OPERATOR]);
    expect((await get(served, '/api/master/sessions/s_abcdefgh12/screen')).status).toBe(403);
    expect((await post(served, '/api/master/sessions/s_abcdefgh12/close')).status).toBe(403);
    expect(listSessions(root, { by: 'person' }).json.sessions).toEqual([]);
  });

  it('an act that did not come from a page on this computer starts, types and ends nothing; what is open can still be read', async () => {
    const local = await serve(root);
    const made = await post(local, '/api/master/sessions', { program: ['/bin/sh'] });
    const id = made.body.id as string;
    opened.push(id);
    await local.close();

    served = await serve(root, { here: false });
    expect((await get(served, MASTER_STATE)).body).toMatchObject({ operator: true, here: false });
    for (const [p, body] of [['/api/master/sessions', { program: ['/bin/sh'] }], [`/api/master/sessions/${id}/send`, { text: 'echo from-elsewhere' }], [`/api/master/sessions/${id}/keys`, { keys: ['Enter'] }], [`/api/master/sessions/${id}/interrupt`, {}], [`/api/master/sessions/${id}/close`, {}]] as const) {
      const r = await post(served, p, body);
      expect([p, r.status, r.body.error]).toEqual([p, 403, NOT_HERE]);
    }
    const screen = await get(served, `/api/master/sessions/${id}/screen`);
    expect([screen.status, screen.body.state]).toEqual([200, 'open']);
    expect(String(screen.body.screen)).not.toContain('from-elsewhere');
    expect((listSessions(root, { by: 'person' }).json.sessions as any[]).map((s) => [s.id, s.state])).toEqual([[id, 'open']]);
  });

  it('a request that says a proxy carried it is not from this computer, on the real check', async () => {
    served = await serve(root);
    const r = await fetch(`${served.origin}/api/master/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9' }, body: JSON.stringify({ program: ['/bin/sh'] }) });
    expect([r.status, (await r.json()).error]).toEqual([403, NOT_HERE]);
    expect(listSessions(root, { by: 'person' }).json.sessions).toEqual([]);
  });
});

describe('a plan an agent asked for, on the Master page’s routes (round R24, slice 2; a FAKE engine: no terminal, no program)', () => {
  let served: Served;
  afterEach(async () => { await served?.close(); });
  const ask = (root: string, engine: FakeSessionEngine, req: Record<string, unknown> = {}): string => {
    const said = proposeSession({ harness: 'pi', ttl: 12, maxSends: 3, note: 'to run the tests', ...req }, root, { by: 'agent', engine, env: {} });
    expect(said.code, said.lines.join('\n')).toBe(0);
    return String(said.json.plan_hash);
  };

  it('the state lists it with the service’s own lines, the asker’s words beside them and its parts; never a path of this computer', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const hash = ask(root, engine, { route: 'ollama:qwen3' });
    served = await serve(root, { engine });
    const state = await get(served, MASTER_STATE);
    expect(state.body.pending).toHaveLength(1);
    expect(state.body.pending[0]).toMatchObject({
      plan_hash: hash, harness: 'pi', program: 'pi', route: { endpoint: 'ollama', model: 'qwen3' }, folder: '.', mode: 'write', ttl_minutes: 12, max_sends: 3,
      note: 'to run the tests', approve: `timmy approve ${hash}`,
    });
    expect(state.body.pending[0].lines).toEqual([
      `plan ${hash}`, '  engine   tmux', '  program  pi (pi)', '  folder   .', '  mode     write', '  route    ollama:qwen3', '  agents   may use it for 12 minutes, up to 3 sends',
    ]);
    expect(state.text).not.toContain(root);
    expect(state.body.sessions).toEqual([]);
    expect(engine.opened).toHaveLength(0);
  });

  it('a plan for a program by its words (an agent on Timmy’s MCP planned it) names the program with every hidden character written out', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const said = proposeSession({ program: ['/opt/tools/ev\u202Eil\u0007name', '--flag'] }, root, { by: 'agent', engine, env: {} });
    expect(said.code, said.lines.join('\n')).toBe(0);
    served = await serve(root, { engine });
    const state = await get(served, MASTER_STATE);
    expect(state.body.pending[0]).toMatchObject({ harness: null, program: '"ev\\u202eil\\u0007name"' });
    expect(state.text).not.toMatch(/[\u202e\u0007]/);
  });

  it('Open is the operator’s own act: the session starts once, its row carries the plan’s hash, and the plan no longer waits', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const hash = ask(root, engine);
    served = await serve(root, { engine });
    const opened = await post(served, `/api/master/plans/${hash}/open`);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    expect(opened.body).toMatchObject({ ok: true, state: 'open', plan_hash: hash, asked_by: 'agent' });
    expect(opened.body.words).toMatch(/opened s_\w+ · tmux · pi/);
    expect(engine.opened).toHaveLength(1);
    const state = (await get(served, MASTER_STATE)).body;
    expect(state.pending).toEqual([]);
    expect(state.sessions).toHaveLength(1);
    expect(state.sessions[0]).toMatchObject({ id: opened.body.id, harness: 'pi', agents: true, plan_hash: hash, opened_by: 'person', ttl_minutes: 12, max_sends: 3 });
    // the plan is gone: a second press opens nothing more
    const again = await post(served, `/api/master/plans/${hash}/open`);
    expect([again.status, again.body.ok]).toEqual([409, false]);
    expect(engine.opened).toHaveLength(1);
  });

  it('Dismiss answers no: nothing starts, the plan no longer waits, and the log node’s receipts list the refusal', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const hash = ask(root, engine);
    served = await serve(root, { engine });
    const gone = await post(served, `/api/master/plans/${hash}/dismiss`);
    expect([gone.status, gone.body.state]).toEqual([200, 'dismissed']);
    expect(gone.body.words).toMatch(new RegExp(`^dismissed plan ${hash} · pi · nothing was started · receipt \\w{8}$`));
    expect(engine.opened).toHaveLength(0);
    const state = (await get(served, MASTER_STATE)).body;
    expect(state.pending).toEqual([]);
    expect(state.receipts.at(-1)).toMatchObject({ event: 'open', by: 'person', status: 'denied', session: null });
  });

  it('a plan is opened and dismissed only by the operator, from a page on this computer; a name that is no hash is refused', async () => {
    const root = project();
    const engine = new FakeSessionEngine();
    const hash = ask(root, engine);
    served = await serve(root, { engine, here: false });
    for (const verb of ['open', 'dismiss']) {
      const r = await post(served, `/api/master/plans/${hash}/${verb}`);
      expect([verb, r.status, r.body.error]).toEqual([verb, 403, NOT_HERE]);
    }
    await served.close();
    served = await serve(root, { engine, operator: false });
    for (const verb of ['open', 'dismiss']) {
      const r = await post(served, `/api/master/plans/${hash}/${verb}`);
      expect([verb, r.status, r.body.error]).toEqual([verb, 403, NOT_OPERATOR]);
    }
    // (an account that is not the operator is told nothing of the plans either)
    expect((await get(served, MASTER_STATE)).body.pending).toEqual([]);
    await served.close();
    served = await serve(root, { engine });
    for (const bad of ['nope', 'F'.repeat(32), `${hash}0`]) expect((await post(served, `/api/master/plans/${bad}/open`)).status).toBe(400);
    expect((await post(served, `/api/master/plans/${'0'.repeat(32)}/open`)).status).toBe(409);
    expect(engine.opened).toHaveLength(0);
    expect(pendingPlans(root)).toHaveLength(1);
  });
});
