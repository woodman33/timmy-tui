/**
 * Round R22: the session contract. The spec is src/session/session.cue; src/session/contract.ts mirrors it. This file
 * fails when the two drift apart, checks the plan rules and the words a person reads before approving a plan, the model
 * routes, the harness table (read from Timmy's lane table) and the argument parser. REAL: the CUE file's text, and the
 * `cue` tool when it is installed (those two checks are skipped, by name, when it is not). Nothing here starts a program.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LANE_RUNNERS } from '../src/agent/lanes.js';
import { parseSessionArgs, SESSION_VERBS, sessionHelp } from '../src/session/cli.js';
import {
  CAPABILITIES, ENGINES, ENGINE_INFO, MODES, SESSION_ID, SESSION_SCHEMA, STATES, engineInfo, sessionPlanHash, type SessionPlan,
} from '../src/session/contract.js';
import { tmuxSocketOf, tmuxWord } from '../src/session/engines/tmux.js';
import { harnessProfile, harnessProfiles } from '../src/session/harnesses.js';
import { ENDPOINTS, endpointFor, parseRoute, routeEnv } from '../src/session/routes.js';
import { AGENTS } from '../src/code-agents/index.js';
import { createDefaultRuntimeRegistry } from '../src/runtime/profiles.js';
import { makePlan, planLines, shown } from '../src/session/service.js';

const REPO = path.resolve(__dirname, '..');
const CUE_FILE = path.join(REPO, 'src', 'session', 'session.cue');
const CUE = fs.readFileSync(CUE_FILE, 'utf8');
const roots: string[] = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
const project = (): string => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'session-contract-')); roots.push(r); return r; };

/** The quoted strings of one CUE definition, in order (a definition runs to the next empty line). */
function cueStrings(def: string): string[] {
  const start = CUE.indexOf(`\n#${def}:`);
  if (start < 0) throw new Error(`session.cue has no #${def}`);
  const body = CUE.slice(start + 1).split(/\n[ \t]*\n/)[0]!;
  return [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
}

const plan = (root: string, req: Parameters<typeof makePlan>[0], by: 'person' | 'agent' = 'person') => makePlan(req, root, { by });
const okPlan = (root: string, req: Parameters<typeof makePlan>[0], by: 'person' | 'agent' = 'person'): { plan: SessionPlan; hash: string } => {
  const made = plan(root, req, by);
  if ('error' in made) throw new Error(made.error);
  return made;
};

describe('the CUE spec and its TypeScript mirror say the same', () => {
  it('schema id, engines, capabilities, modes and states match word for word, in order', () => {
    expect(cueStrings('Schema')).toEqual([SESSION_SCHEMA]);
    expect(cueStrings('Engine')).toEqual([...ENGINES]);
    expect(cueStrings('Capability')).toEqual([...CAPABILITIES]);
    expect(cueStrings('Mode')).toEqual([...MODES]);
    expect(cueStrings('State')).toEqual([...STATES]);
  });

  it('every engine has one entry; only tmux is built, and a named-only engine declares nothing it cannot do', () => {
    expect(ENGINE_INFO.map((e) => e.id)).toEqual([...ENGINES]);
    expect(ENGINE_INFO.filter((e) => e.implemented).map((e) => e.id)).toEqual(['tmux']);
    for (const e of ENGINE_INFO) {
      if (!e.implemented) {
        expect(e.capabilities).toEqual([]);
        expect(e.about).toMatch(/^named only\./);
      }
      for (const c of e.capabilities) expect(CAPABILITIES).toContain(c);
    }
    // a terminal cannot know what a program is doing, hold an approval or report structured events: tmux claims none of them
    const tmux = engineInfo('tmux')!;
    for (const never of ['status', 'wait_status', 'structured_events', 'approvals', 'resume', 'children'] as const) expect(tmux.capabilities).not.toContain(never);
  });

  const cue = spawnSync('cue', ['version'], { encoding: 'utf8' }).status === 0;
  it.skipIf(!cue)('REAL cue: the schema vets, and accepts the plan and the record shape the code makes', () => {
    const root = project();
    const dir = project();
    expect(spawnSync('cue', ['vet', CUE_FILE], { encoding: 'utf8' }).status).toBe(0);
    const plans = [
      okPlan(root, { program: ['/bin/sh', '-c', 'echo hi'] }),
      okPlan(root, { harness: 'rig', route: 'ollama:hf.co/someone/some-model-GGUF:Q4_K_M', allowAgents: true, ttl: 30, maxSends: 5 }),
      okPlan(root, { program: ['x'], route: 'venice:any-model' }, 'agent'),
    ];
    for (const [i, made] of plans.entries()) {
      const file = path.join(dir, `plan-${i}.json`);
      fs.writeFileSync(file, JSON.stringify(made.plan));
      const r = spawnSync('cue', ['vet', '-d', '#Plan', CUE_FILE, file], { encoding: 'utf8' });
      expect(r.stderr + r.stdout).toBe('');
      expect(r.status).toBe(0);
    }
    const rec = {
      schema: SESSION_SCHEMA, id: 's_aaaaaaaa00000001', plan: plans[0]!.plan, plan_hash: plans[0]!.hash, opened_at: new Date(0).toISOString(), opened_by: 'person',
      state: 'open', sends: 0, engine_ref: { socket: 'timmy-s-aaaaaaaa00000001' }, receipts: { open: 'abcdef01' },
    };
    const file = path.join(dir, 'record.json');
    fs.writeFileSync(file, JSON.stringify(rec));
    expect(spawnSync('cue', ['vet', '-d', '#Record', CUE_FILE, file], { encoding: 'utf8' }).status).toBe(0);
  });

  it.skipIf(!cue)('REAL cue: the schema refuses what the code refuses', () => {
    const root = project();
    const dir = project();
    const good = okPlan(root, { program: ['x'] }).plan;
    const bad: Array<Record<string, unknown>> = [
      { ...good, engine: 'screen' }, { ...good, cwd: '../elsewhere' }, { ...good, cwd: '/abs' }, { ...good, cwd: 'a/../../b' },
      { ...good, ttl_minutes: 0 }, { ...good, ttl_minutes: 1441 }, { ...good, program: [] }, { ...good, mode: 'rw' }, { ...good, max_sends: -1 },
      { ...good, route: { endpoint: 'Ollama', model: 'x' } }, { ...good, route: { endpoint: 'ollama', model: '' } }, { ...good, harness: 'Rig' },
    ];
    for (const [i, b] of bad.entries()) {
      const file = path.join(dir, `bad-${i}.json`);
      fs.writeFileSync(file, JSON.stringify(b));
      expect(spawnSync('cue', ['vet', '-d', '#Plan', CUE_FILE, file], { encoding: 'utf8' }).status, JSON.stringify(b)).not.toBe(0);
    }
  });
});

describe('a plan: what an approval is bound to', () => {
  it('a person\'s plan is theirs alone by default; an agent\'s plan is always open to agents, with a clock and a send limit', () => {
    const root = project();
    const mine = okPlan(root, { program: ['/bin/sh'] }).plan;
    expect(mine).toEqual({ schema: SESSION_SCHEMA, engine: 'tmux', harness: null, program: ['/bin/sh'], cwd: '.', mode: 'write', route: null, ttl_minutes: 240, max_sends: 0, agents: false });
    const shared = okPlan(root, { program: ['/bin/sh'], allowAgents: true }).plan;
    expect(shared).toMatchObject({ agents: true, max_sends: 50, ttl_minutes: 240 });
    const theirs = okPlan(root, { program: ['/bin/sh'] }, 'agent').plan;
    expect(theirs).toMatchObject({ agents: true, max_sends: 50, ttl_minutes: 60 });
    expect(plan(root, { program: ['/bin/sh'], maxSends: 0 }, 'agent')).toEqual({ error: expect.stringMatching(/send limit/) });
  });

  it('the hash is the same for the same plan and different for any other', () => {
    const root = project();
    const a = okPlan(root, { program: ['sh', '-c', 'echo a'] });
    expect(okPlan(root, { program: ['sh', '-c', 'echo a'] }).hash).toBe(a.hash);
    expect(a.hash).toMatch(/^[0-9a-f]{32}$/);
    expect(sessionPlanHash(a.plan)).toBe(a.hash);
    const others = [
      okPlan(root, { program: ['sh', '-c', 'echo b'] }), okPlan(root, { program: ['sh', '-c', 'echo a'], route: 'ollama:m' }),
      okPlan(root, { program: ['sh', '-c', 'echo a'], allowAgents: true }), okPlan(root, { program: ['sh', '-c', 'echo a'], ttl: 5 }),
      okPlan(root, { program: ['sh', '-c', 'echo a'] }, 'agent'),
    ];
    expect(new Set([a.hash, ...others.map((o) => o.hash)]).size).toBe(others.length + 1);
  });

  it('a harness or a program, never both and never neither; an unknown harness is refused by name', () => {
    const root = project();
    expect(plan(root, {})).toEqual({ error: expect.stringMatching(/say what to open/) });
    expect(plan(root, { harness: 'rig', program: ['x'] })).toEqual({ error: expect.stringMatching(/not both/) });
    expect(plan(root, { harness: 'no-such-harness' })).toEqual({ error: expect.stringMatching(/no harness "no-such-harness"/) });
    expect(plan(root, { harness: 'Bad Id' })).toEqual({ error: expect.stringMatching(/lowercase/) });
    expect(okPlan(root, { harness: 'rig' }).plan).toMatchObject({ harness: 'rig', program: ['rig'] });
  });

  it('a program\'s first word cannot be read as an option or a variable by the `env` that starts it', () => {
    const root = project();
    expect(plan(root, { program: ['-i', 'sh'] })).toEqual({ error: expect.stringMatching(/dash/) });
    expect(plan(root, { program: ['A=b', 'sh'] })).toEqual({ error: expect.stringMatching(/= sign/) });
    expect(plan(root, { program: ['sh', '-c', 'A=b; echo -n'] })).toHaveProperty('plan');
    expect(plan(root, { program: Array.from({ length: 65 }, () => 'x') })).toEqual({ error: expect.stringMatching(/1 to 64 words/) });
    expect(plan(root, { program: ['x', 'a\u0000b'] })).toEqual({ error: expect.stringMatching(/1 to 64 words/) });
  });

  it('a session starts inside its project: a folder outside it is refused, a link out of it too', () => {
    const root = project();
    const outside = project();
    fs.mkdirSync(path.join(root, 'sub', 'deep'), { recursive: true });
    fs.symlinkSync(outside, path.join(root, 'way-out'));
    expect(okPlan(root, { program: ['x'], cwd: 'sub/deep' }).plan.cwd).toBe('sub/deep');
    expect(okPlan(root, { program: ['x'], cwd: path.join(root, 'sub') }).plan.cwd).toBe('sub');
    expect(okPlan(root, { program: ['x'], cwd: 'sub/..' }).plan.cwd).toBe('.');
    for (const cwd of ['..', outside, 'way-out', 'sub/../..']) expect(plan(root, { program: ['x'], cwd }), cwd).toEqual({ error: expect.stringMatching(/inside its project/) });
    expect(plan(root, { program: ['x'], cwd: 'no-such-folder' })).toEqual({ error: expect.stringMatching(/no such folder/) });
  });

  it('limits and modes outside the contract are refused, in words', () => {
    const root = project();
    expect(plan(root, { program: ['x'], ttl: 0 })).toEqual({ error: expect.stringMatching(/--ttl/) });
    expect(plan(root, { program: ['x'], ttl: 1441 })).toEqual({ error: expect.stringMatching(/--ttl/) });
    expect(plan(root, { program: ['x'], ttl: 1.5 })).toEqual({ error: expect.stringMatching(/--ttl/) });
    expect(plan(root, { program: ['x'], maxSends: 10001 })).toEqual({ error: expect.stringMatching(/--max-sends/) });
    expect(plan(root, { program: ['x'], mode: 'rw' })).toEqual({ error: expect.stringMatching(/--mode/) });
    expect(plan(root, { program: ['x'], engine: 'screen' })).toEqual({ error: expect.stringMatching(/no engine "screen"/) });
  });
});

describe('the words a person reads before approving', () => {
  it('a plain word is shown as it is; anything else is quoted with every hidden character written out', () => {
    expect(shown('/usr/bin/rig')).toBe('/usr/bin/rig');
    expect(shown('two words')).toBe('"two words"');
    expect(shown('')).toBe('""');
    // an escape sequence that would clear the line, a carriage return that would overwrite it, a right-to-left override
    expect(shown('ok\u001b[2K\rsomething else')).toBe('"ok\\u001b[2K\\rsomething else"');
    expect(shown('a‮b')).toBe('"a\\u202eb"');
    expect(shown('café')).toBe('"caf\\u00e9"');
    for (const hidden of ['\u001b', '\r', '\n', '‮', '​', ' ', '\u007f']) expect(shown(`x${hidden}y`)).not.toContain(hidden);
  });

  it('the plan lines carry the whole argv, the folder, the route and what agents may do, and no raw control character', () => {
    const root = project();
    const made = okPlan(root, { program: ['sh', '-c', 'echo "a b"\u001b[1A; true'], route: 'openrouter:vendor/model:free', allowAgents: true, ttl: 15, maxSends: 3 });
    const lines = planLines(made.plan, made.hash);
    const all = lines.join('\n');
    expect(lines[0]).toBe(`plan ${made.hash}`);
    expect(all).toContain('program  sh -c "echo \\"a b\\"\\u001b[1A; true"');
    expect(all).toContain('route    openrouter:vendor/model:free');
    expect(all).toContain('agents   may use it for 15 minutes, up to 3 sends');
    expect(all).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f]/);
    expect(planLines(okPlan(root, { harness: 'rig' }).plan, 'h').join('\n')).toMatch(/program {2}rig \(rig\)[\s\S]*route {4}none[\s\S]*agents {3}may not use it/);
  });
});

describe('model routes', () => {
  it('a route is <endpoint>:<model>; the model id keeps its own colons and slashes', () => {
    expect(parseRoute('ollama:hf.co/someone/model-GGUF:Q4_K_M')).toEqual({ endpoint: 'ollama', model: 'hf.co/someone/model-GGUF:Q4_K_M' });
    expect(parseRoute('huggingface:org/model:provider')).toEqual({ endpoint: 'huggingface', model: 'org/model:provider' });
    expect(parseRoute('nowhere:m')).toEqual({ error: expect.stringMatching(/no endpoint "nowhere".*ollama, openrouter, venice, huggingface/) });
    for (const bad of ['ollama', 'ollama:', ':model', '']) expect(parseRoute(bad), bad).toHaveProperty('error');
    expect(parseRoute('ollama:a\u001bb')).toEqual({ error: expect.stringMatching(/control characters/) });
    expect(parseRoute(`ollama:${'m'.repeat(201)}`)).toHaveProperty('error');
  });

  it('the seven endpoints, each with the name of its key variable and never a key', () => {
    expect(ENDPOINTS.map((e) => [e.id, e.baseUrl, e.keyEnv])).toEqual([
      ['ollama', 'http://127.0.0.1:11434/v1', null],
      ['openrouter', 'https://openrouter.ai/api/v1', 'OPENROUTER_API_KEY'],
      ['venice', 'https://api.venice.ai/api/v1', 'VENICE_API_KEY'],
      ['huggingface', 'https://router.huggingface.co/v1', 'HF_TOKEN'],
      // round R23 (named and not contacted: no key was entered)
      ['orcarouter', 'https://api.orcarouter.ai/v1', 'ORCAROUTER_API_KEY'],
      // round R26 (the address AnonRouter's own documentation gives; named and not contacted: no key was entered)
      ['anonrouter', 'https://api.anonrouter.ai/v1', 'ANONROUTER_API_KEY'],
      ['cloudflare', 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1', 'CLOUDFLARE_API_TOKEN'],
    ]);
  });

  it('an address with an account id in it: the id is put in only for the program, never without one, never anything but an id', () => {
    const SECRET = 'FAKE-token-value-for-this-test';
    const route = { endpoint: 'cloudflare', model: '@cf/meta/llama-3.1-8b-instruct' };
    expect(endpointFor('cloudflare', { CLOUDFLARE_ACCOUNT_ID: 'acctfake123' })!.baseUrl).toContain('{CLOUDFLARE_ACCOUNT_ID}');
    const r = routeEnv(route, { CLOUDFLARE_API_TOKEN: SECRET, CLOUDFLARE_ACCOUNT_ID: 'acctfake123' });
    expect(r.env).toMatchObject({ OPENAI_BASE_URL: 'https://api.cloudflare.com/client/v4/accounts/acctfake123/ai/v1', OPENAI_MODEL: '@cf/meta/llama-3.1-8b-instruct', OPENAI_API_KEY: SECRET, TIMMY_SESSION_ENDPOINT: 'cloudflare' });
    expect(JSON.stringify(r.names)).not.toContain('acctfake123');
    expect(routeEnv(route, { CLOUDFLARE_API_TOKEN: SECRET })).toEqual({ env: {}, names: [], missingKey: 'CLOUDFLARE_ACCOUNT_ID' });
    for (const bad of ['', 'a/b', '../x', 'a b', 'x'.repeat(65), 'id?token=1']) expect(routeEnv(route, { CLOUDFLARE_API_TOKEN: SECRET, CLOUDFLARE_ACCOUNT_ID: bad }), bad).toMatchObject({ missingKey: 'CLOUDFLARE_ACCOUNT_ID' });
    expect(routeEnv(route, { CLOUDFLARE_ACCOUNT_ID: 'acctfake123' })).toMatchObject({ missingKey: 'CLOUDFLARE_API_TOKEN' });
    expect(routeEnv({ endpoint: 'orcarouter', model: 'orcarouter/auto' }, { ORCAROUTER_API_KEY: SECRET }).env).toMatchObject({ OPENAI_BASE_URL: 'https://api.orcarouter.ai/v1', OPENAI_MODEL: 'orcarouter/auto' });
  });

  it('a route sets the OpenAI-compatible variables; a key travels only as a value, its name is what is recorded', () => {
    const SECRET = 'FAKE-key-value-for-this-test';
    const r = routeEnv({ endpoint: 'venice', model: 'some-model' }, { VENICE_API_KEY: SECRET });
    expect(r.env).toEqual({
      OPENAI_BASE_URL: 'https://api.venice.ai/api/v1', OPENAI_API_BASE: 'https://api.venice.ai/api/v1', OPENAI_MODEL: 'some-model',
      OPENAI_API_KEY: SECRET, TIMMY_SESSION_ENDPOINT: 'venice', TIMMY_SESSION_MODEL: 'some-model',
    });
    expect(r.names).toEqual(['OPENAI_API_BASE', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL', 'TIMMY_SESSION_ENDPOINT', 'TIMMY_SESSION_MODEL']);
    expect(JSON.stringify(r.names)).not.toContain(SECRET);
  });

  it('an endpoint whose key variable is empty starts nothing: the route answers which variable is missing', () => {
    expect(routeEnv({ endpoint: 'openrouter', model: 'm' }, {})).toEqual({ env: {}, names: [], missingKey: 'OPENROUTER_API_KEY' });
    expect(routeEnv({ endpoint: 'huggingface', model: 'm' }, { HF_TOKEN: '' })).toMatchObject({ missingKey: 'HF_TOKEN' });
    // a local server needs none: the word it gets is not a secret
    expect(routeEnv({ endpoint: 'ollama', model: 'm' }, {}).env.OPENAI_API_KEY).toBe('local');
  });

  it('an endpoint can be pointed at another machine by its own variable, and only by a real URL', () => {
    expect(endpointFor('ollama', { TIMMY_SESSION_ENDPOINT_OLLAMA_URL: 'http://other-machine.example:11434/v1/' })!.baseUrl).toBe('http://other-machine.example:11434/v1');
    expect(endpointFor('ollama', { TIMMY_SESSION_ENDPOINT_OLLAMA_URL: 'not a url' })!.baseUrl).toBe('http://127.0.0.1:11434/v1');
    expect(endpointFor('nowhere', {})).toBeUndefined();
  });
});

describe('harnesses: read from Timmy\'s lane table, plus rig', () => {
  it('every coding agent of the lane table is startable by its lane id with the lane\'s own program', () => {
    const rows = harnessProfiles();
    for (const id of ['opencode', 'hermes', 'pi', 'jcode', 'minds', 'aichat', 'deepagents', 'openhands']) {
      const h = rows.find((r) => r.id === id);
      expect(h, id).toBeDefined();
      expect(h!.program).toEqual([LANE_RUNNERS[id]!.cmd]);
      expect(h!.evidence).toBe('lane-table');
    }
    // engines and API lanes of the lane table are not programs to type into
    for (const id of ['blender', 'godot', 'retool', 'langsmith']) expect(rows.find((r) => r.id === id)).toBeUndefined();
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });

  it('round R23: the code agents and the runtime profiles are startable by name, each with the program its own table records', () => {
    const rows = harnessProfiles();
    for (const id of ['qwen', 'claude', 'codex'] as const) expect(rows.find((r) => r.id === id), id).toMatchObject({ program: [AGENTS[id].bin], label: AGENTS[id].title, evidence: 'code-agents' });
    const profiles = createDefaultRuntimeRegistry().list() as Array<{ id: string; command?: string }>;
    for (const [profile, id] of [['kimi-code', 'kimi'], ['kilo-code', 'kilo'], ['cursor-local', 'cursor'], ['crush', 'crush']] as const) {
      expect(rows.find((r) => r.id === id), id).toMatchObject({ program: [profiles.find((p) => p.id === profile)!.command], evidence: 'runtime-profile' });
    }
    // a profile that is not started as a program (an SDK or a remote one) is not a session to type into
    for (const id of ['cline', 'cursor-cloud', 'devin', 'openrouter-agents']) expect(rows.find((r) => r.id === id), id).toBeUndefined();
    // the lane table's entry wins where two tables name one program, and no entry claims to have been run
    expect(rows.find((r) => r.id === 'opencode')!.evidence).toBe('lane-table');
    for (const r of rows) expect(r.about, r.id).not.toMatch(/exercised|verified|works\b/i);
  });

  it('rig is named with where its entry came from, and says nothing of being exercised', () => {
    expect(harnessProfile('rig')).toMatchObject({ id: 'rig', program: ['rig'], evidence: 'repository' });
    expect(harnessProfile('rig')!.about).toMatch(/0xPlaygrounds\/rig/);
    expect(harnessProfile('rig')!.about).not.toMatch(/exercised|verified|works/i);
  });
});

describe('the tmux engine\'s own names', () => {
  it('a session\'s tmux server is its own socket, never the default one', () => {
    expect(tmuxSocketOf('s_aaaaaaaa00000001')).toBe('timmy-s-aaaaaaaa00000001');
    expect(SESSION_ID.test('s_aaaaaaaa00000001')).toBe(true);
    for (const bad of ['s_', 's_short', 'S_aaaaaaaa00000001', 's_has-dash-in-it', '../s_aaaaaaaa00000001', 's_aaaaaaaa00000001;x']) expect(SESSION_ID.test(bad), bad).toBe(false);
  });

  it('a word that ends in a semicolon is given to tmux so that it reaches the program as it was', () => {
    expect(tmuxWord('plain')).toBe('plain');
    expect(tmuxWord('a;b')).toBe('a;b');
    expect(tmuxWord('a;')).toBe('a\\;');
    expect(tmuxWord(';')).toBe('\\;');
    expect(tmuxWord('a\\;')).toBe('a\\\\;');
  });
});

describe('timmy session: the parser', () => {
  const p = (...argv: string[]) => parseSessionArgs(argv);

  it('every verb is in the help, and an unknown one is refused', () => {
    for (const v of SESSION_VERBS) expect(sessionHelp()).toContain(`timmy session ${v}`);
    expect(p('nope')).toEqual({ error: expect.stringMatching(/No verb "nope"/) });
    expect(p()).toMatchObject({ help: true });
    expect(p('open', '--help')).toMatchObject({ help: true, verb: 'open' });
  });

  it('what follows -- is taken word for word: a program\'s own options are never Timmy\'s', () => {
    const r = p('open', '--route', 'ollama:m', '--', 'prog', '--json', '--out', 'x', '--', '-h');
    expect(r).toMatchObject({ verb: 'open', rest: ['prog', '--json', '--out', 'x', '--', '-h'], json: false, help: false });
    expect((r as { flags: Map<string, unknown> }).flags.get('route')).toBe('ollama:m');
    expect(p('send', 's_aaaaaaaa00000001', '--', '--help')).toMatchObject({ verb: 'send', id: 's_aaaaaaaa00000001', rest: ['--help'], help: false });
  });

  it('an option a verb does not take is refused, never ignored', () => {
    expect(p('read', 's_aaaaaaaa00000001', '--route', 'ollama:m')).toEqual({ error: expect.stringMatching(/read takes no --route/) });
    expect(p('ls', '--allow-agents')).toEqual({ error: expect.stringMatching(/ls takes no --allow-agents/) });
    expect(p('send', 's_aaaaaaaa00000001', '--approve', 't')).toEqual({ error: expect.stringMatching(/send takes no --approve/) });
    expect(p('open', '--nope')).toEqual({ error: expect.stringMatching(/No option --nope/) });
    expect(p('open', '-x')).toEqual({ error: expect.stringMatching(/No option -x/) });
    expect(p('open', '--route')).toEqual({ error: expect.stringMatching(/--route needs a value/) });
    expect(p('open', '--allow-agents=yes')).toEqual({ error: expect.stringMatching(/takes no value/) });
    expect(p('close', 's_aaaaaaaa00000001', '--', 'x')).toEqual({ error: expect.stringMatching(/takes nothing after --/) });
  });

  it('a verb that acts on a session needs a real session id', () => {
    for (const v of ['send', 'keys', 'read', 'wait', 'interrupt', 'show', 'close']) {
      expect(p(v), v).toEqual({ error: expect.stringMatching(/needs a session id/) });
      expect(p(v, '../../etc/passwd'), v).toEqual({ error: expect.stringMatching(/No option|is not a session id/) });
      expect(p(v, 'f0123abcd'), v).toEqual({ error: expect.stringMatching(/is not a session id/) });
    }
    expect(p('open', 'prog')).toEqual({ error: expect.stringMatching(/A program goes after --/) });
    expect(p('ls', 'extra')).toEqual({ error: expect.stringMatching(/Unexpected: extra/) });
    expect(p('send', 's_aaaaaaaa00000001', 'a', '--', 'b')).toEqual({ error: expect.stringMatching(/not both/) });
  });
});
