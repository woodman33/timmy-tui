import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AgentPassportVault,
  buildIsolatedAgentEnv,
  redactPassportSecrets,
  resolveAgentPassport,
} from '../src/utils/agent-passport.js';
import {
  parseInboxAgentFolder,
  processInboxDropAsync,
  startDropWatcher,
  type DropOutcome,
} from '../src/drop/index.js';
import {
  createOpenHandsPredictor,
  defaultIntentVerifier,
  parseIntentFile,
  parseIntentText,
  runIntentPipeline,
  type IntentDropOutcome,
} from '../src/taskforge/intent.js';
import { startCompanionServer, type CompanionServer } from '../src/companion/server.js';
import { RUN_LOG, RUN_LOG_STREAM, refOf, validateIngestEvent } from '../src/companion/runlog.js';
import { readLogs } from '../src/workbench/logs-tab.js';
import { verifyChain } from '../src/utils/receipts.js';
import {
  LIVE_NODES_MAX,
  LIVE_SPAWN_JITTER_MAX_MS,
  LIVE_SPAWN_JITTER_MIN_MS,
  liveAgentState,
  organicClusterPlace,
  spawnJitterMs,
} from '../companion/timmy-app/src/master-words.js';
import { createLiveSpawnQueue } from '../companion/timmy-app/src/pages/master-nodes.jsx';
import { getSharedRivePool, resetSharedRivePool } from '../companion/timmy-app/src/live-rive-pool.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, ms = 12_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (ok()) return;
    await sleep(40);
  }
  throw new Error(`timed out after ${ms} ms`);
}

describe('Agent Pass variable-only credential isolation', () => {
  it('mints $AGENT_PASS_<NAME> refs and scoped proxy tokens while stripping raw keys from spawned env', () => {
    const vault = new AgentPassportVault();
    const rawKey = ['sk', 'or', 'v1', 'supersecretkeyvalue1234567890'].join('-');
    const fakeEnv = {
      PATH: '/usr/bin:/bin',
      OPENROUTER_API_KEY: rawKey,
      CUSTOM_PROVIDER_API_KEY: 'custom-secret-abcdef123456',
      AWS_SECRET_ACCESS_KEY: 'aws-secret-must-not-leak',
      NPM_TOKEN: 'npm-token-must-not-leak',
      DB_PASSWORD: 'db-password-must-not-leak',
      UNRELATED_HOST_VAR: 'should-not-copy',
      SAFE_FLAG: 'enabled',
    };
    const passport = resolveAgentPassport('sam', fakeEnv, { vault, requestedKeys: ['CUSTOM_PROVIDER_API_KEY'], ttlMs: 60_000 });
    expect(passport.agentId).toBe('sam');
    expect(passport.envRefs.OPENROUTER_API_KEY).toBe('$AGENT_PASS_OPENROUTER_API_KEY');
    expect(passport.envRefs.CUSTOM_PROVIDER_API_KEY).toBe('$AGENT_PASS_CUSTOM_PROVIDER_API_KEY');
    expect(passport.proxyTokens.AGENT_PASS_OPENROUTER_API_KEY).toMatch(/^ap_tok_[0-9a-f]{32}$/);

    const isolated = buildIsolatedAgentEnv(passport, fakeEnv, ['SAFE_FLAG']);
    expect(isolated.OPENROUTER_API_KEY).toBeUndefined();
    expect(isolated.CUSTOM_PROVIDER_API_KEY).toBeUndefined();
    expect(isolated.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(isolated.NPM_TOKEN).toBeUndefined();
    expect(isolated.DB_PASSWORD).toBeUndefined();
    expect(isolated.UNRELATED_HOST_VAR).toBeUndefined();
    expect(isolated.PATH).toBe('/usr/bin:/bin');
    expect(isolated.SAFE_FLAG).toBe('enabled');
    expect(isolated.AGENT_PASS_ID).toBe(passport.passportId);
    expect(isolated.AGENT_PASS_OPENROUTER_API_KEY).toBe(passport.proxyTokens.AGENT_PASS_OPENROUTER_API_KEY);
    expect(JSON.stringify(isolated)).not.toContain(rawKey);
    expect(JSON.stringify(passport)).not.toContain(rawKey);
    expect(JSON.stringify(vault)).not.toContain(rawKey);

    // Trusted broker resolution enforces agent scoping and expiration.
    const tok = passport.proxyTokens.AGENT_PASS_OPENROUTER_API_KEY;
    expect(vault.resolve(tok, 'sam')?.value).toBe(rawKey);
    expect(vault.resolve(tok, 'other-agent')).toBeNull();
    expect(vault.resolve(tok, 'sam', Date.now() + 120_000)).toBeNull();

    // Redactor scrubs raw secrets from strings.
    const dirty = `prompt leaked ${rawKey} and Bearer abcdefghijklmnopqrstuvwxyz123456`;
    const clean = redactPassportSecrets(dirty, { env: fakeEnv, vault });
    expect(clean).not.toContain(rawKey);
    expect(clean).toContain('[REDACTED:AGENT_PASS]');
  });
});

describe('Folder-convention hot-drop (`inbox-<agentId>`) + Agent Pass token isolation', () => {
  let drop = '';
  let out = '';
  let receiptDir = '';

  beforeEach(() => {
    drop = mkdtempSync(join(tmpdir(), 'timmy-inbox-drop-'));
    out = mkdtempSync(join(tmpdir(), 'timmy-inbox-out-'));
    receiptDir = mkdtempSync(join(tmpdir(), 'timmy-inbox-store-'));
    process.env.TIMMY_DROP_ROOT = drop;
    process.env.TIMMY_OUT_ROOT = out;
  });

  afterEach(() => {
    for (const d of [drop, out, receiptDir]) rmSync(d, { recursive: true, force: true });
  });

  it('recognizes inbox-<agentId> folder names and rejects standard lanes', () => {
    expect(parseInboxAgentFolder('inbox-sam')).toBe('sam');
    expect(parseInboxAgentFolder('inbox-Depth')).toBe('depth');
    expect(parseInboxAgentFolder('inbox-agent_01')).toBe('agent_01');
    expect(parseInboxAgentFolder('observer')).toBeNull();
    expect(parseInboxAgentFolder('inbox-')).toBeNull();
  });

  it('spawns agent from inbox-sam with isolated env, emits agent.start/drop.result/agent.done, and never leaks raw keys', async () => {
    const vault = new AgentPassportVault();
    const rawKey = ['sk', 'or', 'v1', 'leakedtestkey9876543210abcd'].join('-');
    const fakeEnv = { OPENROUTER_API_KEY: rawKey, PATH: '/usr/bin' };
    mkdirSync(join(drop, 'inbox-sam'), { recursive: true });
    const file = join(drop, 'inbox-sam', 'task.txt');
    writeFileSync(file, `Analyze depth map using key ${rawKey}\n`, 'utf8');

    const capturedEvents: Array<{ kind: string; payload: Record<string, unknown> }> = [];
    let observedSpawnEnv: Record<string, string> | null = null;

    const result = await processInboxDropAsync(file, 'sam', drop, {
      receiptDir,
      env: fakeEnv,
      vault,
      onEvent: (ev) => capturedEvents.push({ kind: ev.kind, payload: ev.payload }),
      spawnAgent: (ctx) => {
        observedSpawnEnv = ctx.isolatedEnv;
        return { ok: true, summary: `sam processed ${ctx.relativePath} with ${ctx.passport.envRefs.OPENROUTER_API_KEY}` };
      },
    });

    expect(result.agentId).toBe('sam');
    expect(result.status).toBe('spawned');
    expect(result.passportId).toMatch(/^ap_pass_/);
    expect(result.credentialRefs?.OPENROUTER_API_KEY).toBe('$AGENT_PASS_OPENROUTER_API_KEY');
    expect(observedSpawnEnv).not.toBeNull();
    expect(observedSpawnEnv!.OPENROUTER_API_KEY).toBeUndefined();
    expect(observedSpawnEnv!.AGENT_PASS_OPENROUTER_API_KEY).toMatch(/^ap_tok_/);

    expect(capturedEvents.map((e) => e.kind)).toEqual(['drop.intake', 'agent.start', 'drop.result', 'agent.done']);
    expect(JSON.stringify(capturedEvents)).not.toContain(rawKey);

    const runsRaw = readFileSync(join(receiptDir, '.timmy', 'receipts', 'runs.jsonl'), 'utf8');
    expect(runsRaw).not.toContain(rawKey);
    expect(verifyChain('runs', receiptDir).ok).toBe(true);

    expect(result.out && existsSync(result.out)).toBe(true);
    const boardRaw = readFileSync(result.out!, 'utf8');
    expect(boardRaw).not.toContain(rawKey);
    expect(boardRaw).toContain('$AGENT_PASS_OPENROUTER_API_KEY');

    // Identical re-drop generates a fresh unique runId, and a failed spawn reports status 'spawn_failed'.
    const second = await processInboxDropAsync(file, 'sam', drop, {
      receiptDir,
      env: fakeEnv,
      vault,
      spawnAgent: () => ({ ok: false, error: 'agent exited 1' }),
    });
    expect(second.runId).not.toBe(result.runId);
    expect(second.status).toBe('spawn_failed');
  });
});

describe('POST /api/master/log + SSE broadcast + runtime drop watcher + TaskForge .intent pipeline', () => {
  const kept = { TIMMY_REPO: process.env.TIMMY_REPO, TIMMY_STORE: process.env.TIMMY_STORE, TIMMY_DROP_ROOT: process.env.TIMMY_DROP_ROOT, TIMMY_OUT_ROOT: process.env.TIMMY_OUT_ROOT };
  let box = '';
  let root = '';
  let drop = '';
  let out = '';
  let companion: CompanionServer;
  let origin = '';
  let token = '';
  const watchedOutcomes: DropOutcome[] = [];
  const watchedIntents: IntentDropOutcome[] = [];

  const auth = (): Record<string, string> => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

  beforeAll(async () => {
    delete process.env.TIMMY_STORE;
    box = mkdtempSync(join(tmpdir(), 'timmy-autospawn-srv-'));
    root = join(box, 'project');
    drop = join(box, 'drop');
    out = join(box, 'out');
    mkdirSync(root, { recursive: true });
    process.env.TIMMY_REPO = root;
    process.env.TIMMY_DROP_ROOT = drop;
    process.env.TIMMY_OUT_ROOT = out;

    const home = process.env.TIMMY_HOME!;
    const env = { TIMMY_HOME: home, TIMMY_SETTINGS_DIR: process.env.TIMMY_SETTINGS_DIR, PATH: process.env.PATH };
    companion = await startCompanionServer(0, {
      chatEnv: env,
      workspace: { env },
      dropWatcher: {
        enabled: true,
        dir: drop,
        settleMs: 120,
        ensureIntentsDir: true,
        onOutcome: (o) => watchedOutcomes.push(o),
        onIntentOutcome: (o) => watchedIntents.push(o),
      },
    });
    origin = `http://127.0.0.1:${companion.port}`;
    token = /#t=([0-9a-f]{64})$/.exec(companion.url)![1];
  }, 60_000);

  afterAll(async () => {
    await companion?.shutdown();
    for (const [k, v] of Object.entries(kept)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (box) rmSync(box, { recursive: true, force: true });
  });

  it('validates POST /api/master/log payloads and rejects malformed input with 400', async () => {
    expect(validateIngestEvent(null).ok).toBe(false);
    expect(validateIngestEvent({ v: 2, kind: 'agent.start', payload: {} }).ok).toBe(false);
    expect(validateIngestEvent({ v: 1, kind: '', payload: {} }).ok).toBe(false);
    expect(validateIngestEvent({ v: 1, kind: 'agent.start', ts: 'not-a-date', payload: {} }).ok).toBe(false);
    expect(validateIngestEvent({ v: 1, kind: 'agent.start', payload: ['bad'] }).ok).toBe(false);

    expect((await fetch(`${origin}${RUN_LOG}`, { method: 'POST', body: JSON.stringify({ v: 1, kind: 'agent.start' }) })).status).toBe(401);
    const badVer = await fetch(`${origin}${RUN_LOG}`, { method: 'POST', headers: auth(), body: JSON.stringify({ v: 2, kind: 'agent.start', payload: {} }) });
    expect(badVer.status).toBe(400);
    const badKind = await fetch(`${origin}${RUN_LOG}`, { method: 'POST', headers: auth(), body: JSON.stringify({ v: 1, kind: '   ', payload: {} }) });
    expect(badKind.status).toBe(400);
  });

  it('appends POST /api/master/log events to .timmy/receipts/runs.jsonl and broadcasts immediately over SSE', async () => {
    const ac = new AbortController();
    const received: Array<{ event: string; data: any }> = [];
    const sseRes = await fetch(`${origin}${RUN_LOG_STREAM}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
      signal: ac.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.body).not.toBeNull();

    const reader = sseRes.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let cut;
          while ((cut = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, cut);
            buf = buf.slice(cut + 2);
            let name = 'message';
            let dataStr = '';
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) name = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (dataStr) received.push({ event: name, data: JSON.parse(dataStr) });
          }
        }
      } catch { /* aborted on cleanup */ }
    })();

    await until(() => received.some((r) => r.event === 'ready'));

    const post1 = await fetch(`${origin}${RUN_LOG}`, {
      method: 'POST',
      headers: auth(),
      body: JSON.stringify({
        v: 1,
        ts: new Date().toISOString(),
        kind: 'agent.start',
        payload: { agentId: 'external-bot', runId: 'ext_run_1', folder: 'inbox-external-bot', status: 'working', words: 'external-bot started' },
      }),
    });
    expect(post1.status).toBe(201);
    const body1 = await post1.json() as any;
    expect(body1.ok).toBe(true);
    expect(body1.clients).toBeGreaterThanOrEqual(1);

    await until(() => received.some((r) => r.event === 'log' && r.data.kind === 'agent.start' && r.data.payload?.runId === 'ext_run_1'));

    const post2 = await fetch(`${origin}${RUN_LOG}`, {
      method: 'POST',
      headers: auth(),
      body: JSON.stringify({
        v: 1,
        ts: new Date().toISOString(),
        kind: 'agent.done',
        payload: { agentId: 'external-bot', runId: 'ext_run_1', status: 'ok', words: 'external-bot finished' },
      }),
    });
    expect(post2.status).toBe(201);
    await until(() => received.some((r) => r.event === 'log' && r.data.kind === 'agent.done' && r.data.payload?.runId === 'ext_run_1'));

    ac.abort();
    await pump;

    // Appended to .timmy/receipts/runs.jsonl and readable via GET /api/master/log with ref.
    const runsFile = join(root, '.timmy', 'receipts', 'runs.jsonl');
    expect(existsSync(runsFile)).toBe(true);
    const logRes = await (await fetch(`${origin}${RUN_LOG}`, { headers: auth() })).json() as any;
    expect(logRes.ok).toBe(true);
    const extRows = logRes.events.filter((e: any) => e.ref?.run === 'ext_run_1');
    expect(extRows.map((e: any) => e.tag)).toEqual(['agent.start', 'agent.done']);
    expect(verifyChain('runs', root).ok).toBe(true);
  });

  it('runtime drop watcher handles inbox-depth folder drop and intents/*.intent drop end-to-end', async () => {
    expect(companion.dropWatcherRoot).toBe(drop);
    expect(existsSync(join(drop, 'intents'))).toBe(true);

    // 1) Folder-convention drop: inbox-depth/probe.txt
    mkdirSync(join(drop, 'inbox-depth'), { recursive: true });
    writeFileSync(join(drop, 'inbox-depth', 'probe.txt'), 'estimate depth for room scan\n', 'utf8');
    await until(() => watchedOutcomes.some((o) => o.ok && o.result.agentId === 'depth'), 10_000);

    // 2) TaskForge .intent drop: intents/refactor-mesh.intent
    const intentYaml = [
      'id: refactor-mesh',
      'agent: mesh-coder',
      'goal: Refactor voxel mesh loader for deterministic bounds',
      'max_recodes: 1',
      'predictor: local',
      'verify:',
      '  checks:',
      '    - deterministic bounds',
    ].join('\n');
    writeFileSync(join(drop, 'intents', 'refactor-mesh.intent'), intentYaml, 'utf8');
    await until(() => watchedIntents.some((o) => o.ok && o.result.intentId === 'refactor-mesh'), 10_000);

    const intentOut = watchedIntents.find((o) => o.ok && o.result.intentId === 'refactor-mesh');
    expect(intentOut && intentOut.ok && intentOut.result.verified).toBe(true);

    // Confirm both inbox-depth and refactor-mesh emitted events visible in GET /api/master/log
    const logRes = await (await fetch(`${origin}${RUN_LOG}?max=400`, { headers: auth() })).json() as any;
    const tags = logRes.events.map((e: any) => `${e.tag}:${e.ref?.agent || ''}`);
    expect(tags).toContain('agent.start:depth');
    expect(tags).toContain('agent.done:depth');
    expect(tags).toContain('agent.start:mesh-coder');
    expect(tags).toContain('intent.predict:mesh-coder');
    expect(tags).toContain('intent.verify:mesh-coder');
    expect(tags).toContain('agent.done:mesh-coder');
  });
});

describe('TaskForge .intent parser & Predict-Verify-Recode loop (with OpenHands HTTP adapter)', () => {
  let tmp = '';
  let ohServer: Server | null = null;
  let ohPort = 0;
  let ohRequests: Array<{ headers: Record<string, string | string[] | undefined>; body: any }> = [];

  beforeEach(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'timmy-intent-pvr-'));
    ohRequests = [];
    ohServer = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += String(c); });
      req.on('end', () => {
        const parsed = body ? JSON.parse(body) : {};
        ohRequests.push({ headers: req.headers, body: parsed });
        const attempt = Number(parsed.attempt ?? 1);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          summary: `OpenHands attempt ${attempt}`,
          steps: [`analyze`, attempt === 1 ? 'draft-1' : 'recode-with-fix'],
          proposedOutput: attempt === 1 ? 'partial output missing token' : 'complete output with VERIFIED_TOKEN',
          confidence: attempt === 1 ? 0.6 : 0.96,
        }));
      });
    });
    await new Promise<void>((resolve) => ohServer!.listen(0, '127.0.0.1', () => resolve()));
    ohPort = (ohServer.address() as { port: number }).port;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => (ohServer ? ohServer.close(() => resolve()) : resolve()));
    ohServer = null;
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it('parses JSON, YAML, and frontmatter .intent files and rejects invalid contracts', () => {
    const j = parseIntentText(JSON.stringify({ id: 'j1', goal: 'Build widget', agent: 'builder', credentials: ['OPENROUTER_API_KEY'], max_recodes: 2 }));
    expect(j.ok).toBe(true);
    if (j.ok) expect(j.contract).toMatchObject({ id: 'j1', goal: 'Build widget', agent: 'builder', maxRecodes: 2 });

    const y = parseIntentText('goal: Fix shader\nagent: shader-bot\nverify:\n  expectContains:\n    - OK_SHADER\n');
    expect(y.ok).toBe(true);
    if (y.ok) expect(y.contract.verify.expectContains).toEqual(['OK_SHADER']);

    const fm = parseIntentText('---\nagent: writer\n---\nSummarize the architecture cleanly.\n');
    expect(fm.ok).toBe(true);
    if (fm.ok) expect(fm.contract.goal).toBe('Summarize the architecture cleanly.');

    const bad = parseIntentText(JSON.stringify({ agent: 'nobody' }));
    expect(bad.ok).toBe(false);

    // Reject symlinks in intents/
    const outside = join(tmp, 'secret.txt');
    const link = join(tmp, 'evil.intent');
    writeFileSync(outside, JSON.stringify({ goal: 'exfiltrate' }), 'utf8');
    symlinkSync(outside, link);
    const sym = parseIntentFile(link);
    expect(sym.ok).toBe(false);
    if (!sym.ok) expect(sym.errors[0]).toMatch(/symbolic link/i);

    // defaultIntentVerifier genuinely fails unaddressed declared checks
    const c = parseIntentText(JSON.stringify({ goal: 'Check bounds', verify: { checks: ['must mention Z_BOUNDS'] } }));
    expect(c.ok).toBe(true);
    if (c.ok) {
      const vFail = defaultIntentVerifier({
        contract: c.contract,
        attempt: 1,
        prediction: { mode: 'local-fallback', attempt: 1, summary: 's', steps: ['unrelated step'], proposedOutput: 'unrelated output', confidence: 0.5, recodeApplied: false },
      });
      expect(vFail.passed).toBe(false);
    }
  });

  it('fails honestly (agent.error) when predictor="openhands" has no endpoint or HTTP endpoint returns 500', async () => {
    const parsed = parseIntentText(JSON.stringify({ id: 'oh-fail', agent: 'oh-strict', goal: 'Need real OpenHands', predictor: 'openhands' }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const missingRes = await runIntentPipeline(parsed.contract, {
      dir: tmp,
      env: {},
      predictor: createOpenHandsPredictor({ env: {} }),
    });
    expect(missingRes.ok).toBe(false);
    expect(missingRes.events.map((e) => e.kind)).toContain('agent.error');

    const failServer = createServer((_req, res) => { res.writeHead(500); res.end('boom'); });
    await new Promise<void>((resolve) => failServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (failServer.address() as { port: number }).port;
    try {
      const errRes = await runIntentPipeline(parsed.contract, {
        dir: tmp,
        env: { OPENHANDS_API_URL: `http://127.0.0.1:${port}` },
        predictor: createOpenHandsPredictor({ env: { OPENHANDS_API_URL: `http://127.0.0.1:${port}` } }),
      });
      expect(errRes.ok).toBe(false);
      expect(errRes.error).toContain('HTTP 500');
      expect(errRes.events.map((e) => e.kind)).toContain('agent.error');
    } finally {
      await new Promise<void>((resolve) => failServer.close(() => resolve()));
    }
  });

  it('runs Predict -> Verify (fail) -> Recode -> Predict -> Verify (pass) via OpenHands HTTP adapter without leaking keys', async () => {
    const parsed = parseIntentText(JSON.stringify({
      id: 'oh-pvr-1',
      agent: 'oh-worker',
      goal: 'Produce verified patch',
      credentials: ['OPENHANDS_API_KEY'],
      max_recodes: 2,
      predictor: 'openhands',
      verify: { expectContains: ['VERIFIED_TOKEN'] },
    }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const rawOhKey = 'sk-oh-super-secret-openhands-999999';
    const vault = new AgentPassportVault();
    const env = { OPENHANDS_API_KEY: rawOhKey, OPENHANDS_API_URL: `http://127.0.0.1:${ohPort}` };

    const result = await runIntentPipeline(parsed.contract, {
      dir: tmp,
      outDir: join(tmp, 'out'),
      env,
      vault,
      predictor: createOpenHandsPredictor({ env }),
    });

    expect(result.ok).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.attempts).toBe(2);
    expect(result.recodes).toBe(1);
    expect(result.prediction?.mode).toBe('openhands-http');
    expect(result.events.map((e) => e.kind)).toEqual([
      'agent.start',
      'intent.predict',
      'intent.verify',
      'intent.recode',
      'intent.predict',
      'intent.verify',
      'agent.done',
    ]);

    // OpenHands HTTP endpoint received scoped Agent Pass token header, never raw secret in JSON body or logs.
    expect(ohRequests).toHaveLength(2);
    expect(String(ohRequests[0].headers['x-agent-pass-token'])).toMatch(/^ap_tok_/);
    expect(JSON.stringify(ohRequests)).not.toContain(rawOhKey);
    expect(JSON.stringify(result)).not.toContain(rawOhKey);
    expect(readFileSync(join(tmp, '.timmy', 'receipts', 'runs.jsonl'), 'utf8')).not.toContain(rawOhKey);
  });
});

describe('Master board LIVE nodes: 50-node cap, 100-300ms pop jitter, organic polar cluster & single shared offscreen Rive canvas', () => {
  afterEach(() => {
    resetSharedRivePool();
  });

  it('spawns up to 50 LIVE nodes from agent.start events and updates status on agent.done / agent.error', () => {
    expect(LIVE_NODES_MAX).toBe(50);

    const events: Array<{ v: 1; ts: string; kind: string; payload: Record<string, unknown> }> = [];
    for (let i = 1; i <= 55; i += 1) {
      events.push({
        v: 1,
        ts: new Date(Date.UTC(2026, 11, 13, 5, 0, i)).toISOString(),
        kind: 'agent.start',
        payload: { agentId: `agent-${i}`, runId: `run-${i}`, folder: `inbox-agent-${i}`, status: 'working' },
      });
    }
    events.push({
      v: 1,
      ts: new Date(Date.UTC(2026, 11, 13, 5, 2, 0)).toISOString(),
      kind: 'agent.done',
      payload: { agentId: 'agent-54', runId: 'run-54', status: 'ok', words: 'completed' },
    });
    events.push({
      v: 1,
      ts: new Date(Date.UTC(2026, 11, 13, 5, 2, 1)).toISOString(),
      kind: 'agent.error',
      payload: { agentId: 'agent-55', runId: 'run-55', error: 'boom' },
    });

    const live = liveAgentState([], events);
    expect(live).toHaveLength(50); // capped at 50 (no 12-node cap!)
    expect(live[0].runId).toBe('run-6');
    expect(live.find((x: any) => x.runId === 'run-54')).toMatchObject({ status: 'idle', phase: 'idle', stage: 'done' });
    expect(live.find((x: any) => x.runId === 'run-55')).toMatchObject({ status: 'failed', phase: 'failed', stage: 'error' });

    // Retained older SSE agent.start never rewinds a newer polled agent.done row
    const polledRows = [
      { source: 'bus', tag: 'agent.start', at: '2026-12-13T05:00:01Z', summary: 'started', word: 'working', ref: { agent: 'sam', run: 'run-r1', status: 'working' } },
      { source: 'bus', tag: 'agent.done', at: '2026-12-13T05:00:05Z', summary: 'done', word: 'ok', ref: { agent: 'sam', run: 'run-r1', status: 'ok' } },
    ];
    const staleSse = [
      { v: 1, ts: '2026-12-13T05:00:01Z', kind: 'agent.start', payload: { agentId: 'sam', runId: 'run-r1', status: 'working' } },
    ];
    const merged = liveAgentState(polledRows, staleSse);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ runId: 'run-r1', status: 'idle', phase: 'idle', stage: 'done' });
  });

  it('staggers spawns with 100-300ms random jitter and places 50 nodes organically without overlap or rigid grid', () => {
    for (let i = 0; i < 100; i += 1) {
      const ms = spawnJitterMs();
      expect(ms).toBeGreaterThanOrEqual(LIVE_SPAWN_JITTER_MIN_MS);
      expect(ms).toBeLessThanOrEqual(LIVE_SPAWN_JITTER_MAX_MS);
    }
    expect(spawnJitterMs(() => 0)).toBe(100);
    expect(spawnJitterMs(() => 0.99999)).toBe(300);

    // Place 50 LIVE nodes around gravity center (170, 250)
    const size = { w: 236, h: 122 };
    const center = { x: 170, y: 250 };
    const placed: Array<{ x: number; y: number; w: number; h: number }> = [{ x: 0, y: 0, w: 340, h: 500 }];
    let seed = 42;
    const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };

    for (let i = 0; i < 50; i += 1) {
      const pt = organicClusterPlace(placed, size, center, { index: i, rng, pad: 12 });
      placed.push({ x: pt.x, y: pt.y, w: size.w, h: size.h });
    }

    const liveBoxes = placed.slice(1);
    expect(liveBoxes).toHaveLength(50);

    // Verify no pairwise overlaps
    for (let i = 0; i < liveBoxes.length; i += 1) {
      for (let j = i + 1; j < liveBoxes.length; j += 1) {
        const a = liveBoxes[i];
        const b = liveBoxes[j];
        const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlap, `nodes ${i} and ${j} overlapped`).toBe(false);
      }
    }

    // Verify organic distribution (not a rigid grid: many distinct x and y coordinates across all 4 quadrants)
    const uniqueX = new Set(liveBoxes.map((b) => b.x));
    const uniqueY = new Set(liveBoxes.map((b) => b.y));
    expect(uniqueX.size).toBeGreaterThan(25);
    expect(uniqueY.size).toBeGreaterThan(25);
    expect(liveBoxes.some((b) => b.x < center.x && b.y < center.y)).toBe(true);
    expect(liveBoxes.some((b) => b.x > center.x && b.y > center.y)).toBe(true);
  });

  it('reuses a single shared offscreen Rive canvas with zero per-node WebGL contexts across 50 birth-to-idle transitions', async () => {
    const pool = getSharedRivePool();
    const cancels: Array<() => void> = [];
    for (let i = 0; i < 50; i += 1) {
      cancels.push(pool.triggerBirthToIdle('idle', 20));
    }
    await sleep(40);
    for (const c of cancels) c();

    const stats = pool.stats();
    expect(stats.canvasCount).toBeLessThanOrEqual(1);
    expect(stats.webglContexts).toBe(0);
    expect(stats.currentPhase).toBe('idle');
    expect(stats.transitions.some((t: any) => t.phase === 'birth' && t.pressed === true && t.state === 1)).toBe(true);
    expect(stats.transitions.some((t: any) => t.phase === 'idle' && t.pressed === false && t.state === 0)).toBe(true);
  });

  it('preserves same-millisecond stage ordering across rows, incomplete SSE, and bus line digit boundaries', () => {
    const ts = '2026-12-13T05:10:00.123Z';

    // 1. Incomplete SSE after disconnect (only attempt 1 predict) must not rewind newer same-ms polled rows
    const rowsWithoutAttempt = [
      { key: 'bus:9', source: 'bus', tag: 'agent.start', at: ts, summary: 'started', word: 'working', ref: { agent: 'coder', run: 'run-same-ms', status: 'working' } },
      { key: 'bus:10', source: 'bus', tag: 'intent.predict', at: ts, summary: 'pred 1', word: 'predicted', ref: { agent: 'coder', run: 'run-same-ms', status: 'predicted' } },
      { key: 'bus:11', source: 'bus', tag: 'intent.verify', at: ts, summary: 'ver 1 fail', word: 'failed', tone: 'failure', ref: { agent: 'coder', run: 'run-same-ms', status: 'failed' } },
      { key: 'bus:12', source: 'bus', tag: 'intent.recode', at: ts, summary: 'recode 2', word: 'working', ref: { agent: 'coder', run: 'run-same-ms', status: 'working' } },
      { key: 'bus:13', source: 'bus', tag: 'intent.predict', at: ts, summary: 'pred 2', word: 'predicted', ref: { agent: 'coder', run: 'run-same-ms', status: 'predicted' } },
    ];
    const incompleteSse = [
      { v: 1, ts, kind: 'agent.start', payload: { agentId: 'coder', runId: 'run-same-ms', status: 'working' } },
      { v: 1, ts, kind: 'intent.predict', payload: { agentId: 'coder', runId: 'run-same-ms', attempt: 1, status: 'predicted' } },
      { v: 1, ts, kind: 'intent.verify', payload: { agentId: 'coder', runId: 'run-same-ms', attempt: 1, passed: false, status: 'failed' } },
    ];
    const merged = liveAgentState(rowsWithoutAttempt, incompleteSse);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ runId: 'run-same-ms', stage: 'predict', status: 'working', summary: 'pred 2' });

    // 2. Single-attempt same-ms rows at verify vs incomplete SSE at predict must stay on verify/retrying
    const verifyRows = rowsWithoutAttempt.slice(0, 3);
    const predictOnlySse = incompleteSse.slice(0, 2);
    const verifyMerged = liveAgentState(verifyRows, predictOnlySse);
    expect(verifyMerged[0]).toMatchObject({ runId: 'run-same-ms', stage: 'verify', status: 'retrying' });

    // 3. readLogs + refOf preserve numeric bus:<line> order across 9 -> 10 boundary and propagate ref.attempt
    const dir = mkdtempSync(join(tmpdir(), 'timmy-same-ms-rows-'));
    try {
      const receiptsDir = join(dir, '.timmy', 'receipts');
      mkdirSync(receiptsDir, { recursive: true });
      const lines: string[] = [];
      // Pad 7 earlier lines so the run spans lines 8..13 (crossing 9 -> 10)
      for (let i = 1; i <= 7; i += 1) {
        lines.push(JSON.stringify({ v: 1, ts: '2026-12-13T05:09:00.000Z', kind: 'chat.turn.start', payload: { words: `pad-${i}` } }));
      }
      lines.push(
        JSON.stringify({ v: 1, ts, kind: 'agent.start', payload: { agentId: 'coder', runId: 'run-bus-digit', status: 'working', words: 'start' } }),
        JSON.stringify({ v: 1, ts, kind: 'intent.predict', payload: { agentId: 'coder', runId: 'run-bus-digit', attempt: 1, status: 'predicted', words: 'p1' } }),
        JSON.stringify({ v: 1, ts, kind: 'intent.verify', payload: { agentId: 'coder', runId: 'run-bus-digit', attempt: 1, passed: false, status: 'failed', words: 'v1' } }),
        JSON.stringify({ v: 1, ts, kind: 'intent.recode', payload: { agentId: 'coder', runId: 'run-bus-digit', attempt: 2, status: 'working', words: 'r2' } }),
        JSON.stringify({ v: 1, ts, kind: 'intent.predict', payload: { agentId: 'coder', runId: 'run-bus-digit', attempt: 2, status: 'predicted', words: 'p2' } }),
        JSON.stringify({ v: 1, ts, kind: 'intent.verify', payload: { agentId: 'coder', runId: 'run-bus-digit', attempt: 2, passed: true, status: 'verified', words: 'v2' } }),
      );
      writeFileSync(join(receiptsDir, 'runs.jsonl'), lines.join('\n') + '\n', 'utf8');

      const data = readLogs({ home: join(dir, 'home'), root: dir, env: { ...process.env, TIMMY_STORE: undefined } });
      const polled = data.events.slice().reverse().map((e) => ({
        key: e.key, source: e.source, at: e.at, tag: e.tag, summary: e.summary, word: e.status.word, tone: e.status.tone, ref: refOf(e),
      }));
      const runRows = polled.filter((r) => r.ref?.run === 'run-bus-digit');
      expect(runRows.map((r) => `${r.key}:${r.tag}:${r.ref?.attempt ?? ''}`)).toEqual([
        'bus:8:agent.start:',
        'bus:9:intent.predict:1',
        'bus:10:intent.verify:1',
        'bus:11:intent.recode:2',
        'bus:12:intent.predict:2',
        'bus:13:intent.verify:2',
      ]);
      const derived = liveAgentState(polled, []);
      expect(derived[0]).toMatchObject({ runId: 'run-bus-digit', stage: 'verify', status: 'working', summary: 'v2' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not delay replacement LIVE nodes behind cancelled pending spawns', () => {
    vi.useFakeTimers();
    try {
      const shapes = new Map<string, any>();
      const fakeEditor = {
        getCurrentPageShapes: () => [...shapes.values()],
        getShape: (id: string) => shapes.get(id) || null,
        getShapePageBounds: (id: string) => {
          const s = shapes.get(id);
          return s ? { x: s.x, y: s.y, w: s.props?.w ?? 236, h: s.props?.h ?? 122 } : null;
        },
        createShape: (s: any) => { shapes.set(s.id, s); },
        updateShape: (s: any) => {
          const prev = shapes.get(s.id);
          if (prev) shapes.set(s.id, { ...prev, props: { ...prev.props, ...s.props } });
        },
        deleteShape: (id: string) => { shapes.delete(id); },
        run: (fn: () => void) => fn(),
      };

      const spawned: string[] = [];
      const queue = createLiveSpawnQueue(fakeEditor, {
        rng: () => 0.5, // 200ms deterministic jitter
        onSpawn: (node: any) => { spawned.push(node.props.runId); },
      });

      // Burst 1: queue 50 pending nodes (would occupy ~10s of serialized slots if cancelled timers weren't reclaimed)
      const burst1 = Array.from({ length: 50 }, (_, i) => ({
        key: `old-${i + 1}`, runId: `old-${i + 1}`, agentId: `old-${i + 1}`, status: 'working', phase: 'working', stage: 'start',
      }));
      queue.sync(burst1);

      // Before the first timer fires, replace the entire 50-node window with 50 newer nodes
      vi.advanceTimersByTime(50);
      const burst2 = Array.from({ length: 50 }, (_, i) => ({
        key: `new-${i + 1}`, runId: `new-${i + 1}`, agentId: `new-${i + 1}`, status: 'working', phase: 'working', stage: 'start',
      }));
      queue.sync(burst2);

      // First replacement node spawns within <= 300ms (not delayed 5-15s behind cancelled burst1 slots)
      vi.advanceTimersByTime(250);
      expect(spawned[0]).toBe('new-1');
      expect(spawned.some((id) => id.startsWith('old-'))).toBe(false);

      // Dropping all remaining pending keys clears the timer cleanly
      queue.sync([]);
      vi.advanceTimersByTime(5000);
      expect(spawned).toEqual(['new-1']);

      queue.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
